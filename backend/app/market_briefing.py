"""Read-only educational market briefing built from completed, dated observations."""

from contextlib import closing, contextmanager
from datetime import date, datetime, time, timedelta, timezone
import json
from math import isfinite
import os
from pathlib import Path
import sqlite3
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, field_validator

from backend.app.market_data.session_engine import IST_TZ

UTC = timezone.utc
INSTRUMENTS = {
    "NIFTY 50": ("Nifty 50", "NSE", "index", "points", IST_TZ, "india"),
    "NIFTYBEES": ("Nippon India ETF Nifty 50 BeES", "NSE", "ETF", "INR", IST_TZ, "india"),
    "BTC/USD": ("Bitcoin / US dollar", "Kraken", "spot", "USD", UTC, "kraken"),
}
SOURCES = {
    "india": {"name": "Dated India data import", "url": "https://www.nseindia.com/static/market-data/nse-data-policy"},
    "kraken": {"name": "Kraken public OHLC", "url": "https://docs.kraken.com/api-reference/market-data/get-ohlc-data"},
    "news": {"name": "Official announcement import", "url": "https://www.rbi.org.in/Scripts/rss.aspx"},
    "rbi": {"name": "RBI press releases", "url": "https://rbi.org.in/pressreleases_rss.xml"},
}


def regular_india_close(session):
    return datetime.combine(session, time(15, 30), IST_TZ)


class Evidence(BaseModel):
    source: str = Field(min_length=1, max_length=120)
    url: str = Field(max_length=1000)

    @field_validator("url")
    @classmethod
    def public_link(cls, value: str) -> str:
        url = urlsplit(value)
        if url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError("Use a public HTTPS evidence link")
        return value


class Observation(Evidence):
    symbol: Literal["NIFTY 50", "NIFTYBEES", "BTC/USD"]
    session: date
    close: float = Field(gt=0, allow_inf_nan=False)
    quality: Literal["provider_reported", "imported", "fixture"] = "imported"
    basis: Literal["unadjusted", "adjusted", "unspecified"] = "unspecified"
    scheduled_close: datetime | None = None

    @field_validator("scheduled_close")
    @classmethod
    def aware_close(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Scheduled close must include a timezone")
        return value

    @property
    def completed_at(self) -> datetime:
        zone = INSTRUMENTS[self.symbol][4]
        if zone == UTC:
            return datetime.combine(self.session + timedelta(days=1), time.min, UTC)
        return self.scheduled_close or regular_india_close(self.session)


class Listing(Evidence):
    venue: Literal["NSE", "BSE"]
    listing_id: str = Field(min_length=1, max_length=80)
    symbol: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=160)
    kind: Literal["ETF", "index", "equity", "REIT", "InvIT", "fund", "bond", "derivative", "commodity"]
    status: Literal["active", "suspended", "delisted"] = "active"
    isin: str | None = Field(default=None, pattern=r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
    issuer: str | None = Field(default=None, max_length=120)
    benchmark: str | None = Field(default=None, max_length=120)
    as_of: date


class ListingSnapshot(Evidence):
    venue: Literal["NSE", "BSE"]
    kind: Literal["ETF", "index", "equity", "REIT", "InvIT", "fund", "bond", "derivative", "commodity"]
    as_of: date
    listing_ids: list[str] = Field(max_length=30_000)


class Announcement(Evidence):
    title: str = Field(min_length=1, max_length=300)
    published_at: datetime

    @field_validator("published_at")
    @classmethod
    def aware_publication(cls, value: datetime) -> datetime:
        if value.utcoffset() is None:
            raise ValueError("Publication time must include a timezone")
        return value.astimezone(UTC)


class IndiaSession(Evidence):
    session: date
    closes_at: datetime | None = None

    @field_validator("closes_at")
    @classmethod
    def validate_close(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("Scheduled close must include a timezone")
        return value


class Breadth(Evidence):
    session: date
    universe: str = Field(min_length=1, max_length=120)
    eligible: int = Field(gt=0, le=100_000)
    advanced: int = Field(ge=0)
    declined: int = Field(ge=0)
    unchanged: int = Field(ge=0)
    quality: Literal["imported", "fixture"] = "imported"


def path_from_env() -> Path | None:
    path = os.getenv("APEX_BRIEFING_DB")
    return Path(path) if path else None


@contextmanager
def open_store(path: Path, *, write=False):
    uri = path.resolve().as_uri() + ("?mode=rwc" if write else "?mode=ro")
    with closing(sqlite3.connect(uri, uri=True)) as db, db:
        db.row_factory = sqlite3.Row
        if write:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS revisions (
                    kind TEXT NOT NULL, key TEXT NOT NULL, received INTEGER NOT NULL, payload TEXT NOT NULL,
                    PRIMARY KEY (kind, key, received)
                );
                CREATE TABLE IF NOT EXISTS source_status (
                    source TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, success_at INTEGER, status TEXT NOT NULL
                );
            """)
            db.execute("BEGIN IMMEDIATE")
        yield db


def record(db, kind, key, value, now):
    payload = value.model_dump_json()
    last = db.execute(
        "SELECT received, payload FROM revisions WHERE kind=? AND key=? ORDER BY received DESC LIMIT 1",
        (kind, key),
    ).fetchone()
    if last and last["payload"] == payload:
        return
    received = timestamp(now)
    if last and received <= last["received"]:
        raise ValueError("A revised observation needs a strictly later receipt time")
    db.execute("INSERT INTO revisions VALUES (?, ?, ?, ?)", (kind, key, received, payload))


def timestamp(dt):
    return int(dt.timestamp() * 1_000_000)


def iso_time(value):
    return datetime.fromtimestamp(value / 1_000_000, UTC).isoformat()


def record_source(db, source, now, status):
    stamp = timestamp(now)
    db.execute("""
        INSERT INTO source_status VALUES (?, ?, ?, ?)
        ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at, status=excluded.status,
        success_at=COALESCE(excluded.success_at, source_status.success_at)
        WHERE excluded.checked_at >= source_status.checked_at
    """, (source, stamp, stamp if status == "ready" else None, status))


def store_observations(db, values, now):
    for obs in values:
        if obs.completed_at > now:
            raise ValueError("The session has not completed")
        record(db, "price", f"{obs.symbol}|{obs.session}", obs, now)


def revisions(db, kind, cutoff):
    if db is None:
        return []
    rows = db.execute("""
        SELECT item.payload, item.received FROM revisions AS item
        JOIN (
            SELECT key, MAX(received) AS received FROM revisions
            WHERE kind=? AND received<=? GROUP BY key
        ) AS latest USING (key, received)
        WHERE item.kind=?
    """, (kind, timestamp(cutoff), kind))
    return [dict(json.loads(row["payload"]), received_at=iso_time(row["received"])) for row in rows]


def coverage_from_snapshots(listings, snapshots):
    results = []
    for snapshot in sorted(snapshots, key=lambda item: (item["venue"], item["kind"])):
        available = {
            row["listing_id"] for row in listings
            if row["venue"] == snapshot["venue"] and row["kind"] == snapshot["kind"]
            and row["status"] != "delisted"
        }
        expected = set(snapshot["listing_ids"])
        results.append({key: value for key, value in snapshot.items() if key != "listing_ids"} | {
            "expected": len(expected), "matched": len(expected & available), "missing": len(expected - available),
            "duplicate": len(snapshot["listing_ids"]) - len(expected),
        })
    return results


def card(symbol, values, clock, india_sessions):
    name, venue, kind, unit, zone, source = INSTRUMENTS[symbol]
    bars = sorted((item for item in values if item["symbol"] == symbol), key=lambda item: item["session"])
    result = {"symbol": symbol, "name": name, "venue": venue, "kind": kind, "unit": unit,
              "source_key": source, "latest": None, "previous": None, "change_pct": None, "status": "unavailable"}
    if zone == UTC:
        result["next_close"] = datetime.combine(clock.astimezone(UTC).date() + timedelta(days=1), time.min, UTC)
    else:
        closes = [datetime.fromisoformat(row["closes_at"]) for row in india_sessions if row["closes_at"]]
        future = min((row for row in india_sessions if row["closes_at"] and
                      datetime.fromisoformat(row["closes_at"]) > clock),
                     key=lambda row: datetime.fromisoformat(row["closes_at"]), default=None)
        result["next_close"] = datetime.fromisoformat(future["closes_at"]) if future else None
        result["schedule_evidence"] = future
    if not bars:
        return result
    latest = bars[-1]
    previous = bars[-2] if len(bars) > 1 else None
    completed = Observation.model_validate(latest).completed_at
    threshold = timedelta(days=1) if zone == UTC else timedelta(days=4)
    missed_session = zone != UTC and any(completed < close <= clock for close in closes)
    result.update(latest=dict(latest, completed_at=completed.isoformat()),
                  status="stale" if missed_session or clock - completed >= threshold else "recent")
    if previous:
        prev_closed = Observation.model_validate(previous).completed_at
        result["previous"] = dict(previous, completed_at=prev_closed.isoformat())
        consecutive_crypto = zone != UTC or completed - prev_closed == timedelta(days=1)
        if comparable(latest, previous) and consecutive_crypto:
            change = (latest["close"] / previous["close"] - 1) * 100
            if abs(change) < float("inf"):
                result["change_pct"] = change
    return result


def etf_comparison(markets):
    index, fund = markets[:2]
    if index["change_pct"] is None or fund["change_pct"] is None:
        return None
    for period in ("latest", "previous"):
        if any(index[period][key] != fund[period][key] for key in ("session", "quality", "basis")):
            return None
    if fund["latest"]["basis"] == "unspecified":
        return None
    return {"from": fund["previous"]["session"], "to": fund["latest"]["session"],
            "etf_pct": fund["change_pct"], "index_pct": index["change_pct"],
            "difference_pp": fund["change_pct"] - index["change_pct"]}


def scenario_results(db, clock):
    """Grade a frozen previous-close baseline against the first published next UTC close."""
    if db is None:
        return []
    rows = db.execute("""
        SELECT payload, received FROM revisions
        WHERE kind='price' AND key LIKE 'BTC/USD|%' AND received<=?
        ORDER BY received
    """, (timestamp(clock),))
    first = {}
    for row in rows:
        raw = json.loads(row["payload"])
        first.setdefault(raw["session"], (raw, row["received"]))
    scores = []
    for day, (raw, received) in sorted(first.items(), reverse=True):
        session = date.fromisoformat(day)
        target = (session + timedelta(days=1)).isoformat()
        target_close = datetime.combine(date.fromisoformat(target) + timedelta(days=1), time.min, UTC)
        if received >= timestamp(target_close) or raw["quality"] == "fixture":
            continue
        result = first.get(target)
        actual = result[0]["close"] if result and comparable(result[0], raw) else None
        prior = first.get((session - timedelta(days=1)).isoformat())
        trend = None
        if prior and prior[1] <= received and comparable(prior[0], raw):
            reference = raw["close"] + (raw["close"] - prior[0]["close"])
            if isfinite(reference) and reference > 0:
                trend = reference
        scores.append({"origin_at": iso_time(received), "target": target, "target_close": target_close.isoformat(),
                       "reference": raw["close"], "source": raw["source"], "url": raw["url"],
                       "actual": actual, "absolute_error": abs(actual - raw["close"]) if actual is not None else None,
                       "trend_reference": trend,
                       "trend_error": abs(actual - trend) if actual is not None and trend is not None else None,
                       "status": "graded" if actual is not None else "awaiting_data" if clock >= target_close else "pending"})
        if len(scores) == 10:
            break
    return scores


def comparable(first, second):
    return all(first.get(field) == second.get(field) for field in ("quality", "source", "url", "basis"))


def briefing(db, clock, replay=False):
    values = revisions(db, "price", clock)
    news = sorted(revisions(db, "news", clock), key=lambda item: item["published_at"], reverse=True)[:30]
    listings = sorted(revisions(db, "listing", clock), key=lambda item: (item["symbol"], item["venue"]))
    india_sessions = revisions(db, "session", clock)
    markets = [card(symbol, values, clock, india_sessions) for symbol in INSTRUMENTS]
    breadth = sorted(revisions(db, "breadth", clock), key=lambda item: (item["session"], item["universe"]), reverse=True)
    if breadth:
        latest = breadth[0]
        breadth = [row for row in breadth if (row["universe"], row["quality"], row["source"]) ==
                   (latest["universe"], latest["quality"], latest["source"])]
    statuses = {} if db is None or replay else {
        row["source"]: {"status": row["status"], "checked_at": iso_time(row["checked_at"]),
                        "success_at": iso_time(row["success_at"]) if row["success_at"] is not None else None}
        for row in db.execute("SELECT * FROM source_status WHERE checked_at<=?", (timestamp(clock),))
    }
    return {"as_of": clock.isoformat(), "replay": replay,
            "markets": markets, "etf_comparison": etf_comparison(markets), "breadth": breadth[:2],
            "coverage": coverage_from_snapshots(listings, revisions(db, "listing_snapshot", clock)),
            "news": news, "listings": listings, "scenarios": scenario_results(db, clock),
            "sources": {key: dict(value, **statuses.get(key, {"status": "unavailable"}))
                        for key, value in SOURCES.items()}}


router = APIRouter()


@router.get("/api/market-briefing")
def get_briefing(response: Response, as_of: datetime | None = None):
    response.headers["Cache-Control"] = "no-store"
    now = datetime.now(UTC)
    if as_of is not None and (as_of.utcoffset() is None or as_of > now):
        raise HTTPException(422, "Use a timezone-aware replay time in the past")
    clock = as_of or now
    path = path_from_env()
    if not path or not path.is_file():
        return briefing(None, clock, as_of is not None)
    try:
        with open_store(path) as db:
            db.execute("BEGIN")
            return briefing(db, clock, as_of is not None)
    except sqlite3.Error as exc:
        raise HTTPException(503, "Briefing data is temporarily unavailable") from exc
