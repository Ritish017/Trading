"""Read-only educational market briefing built from completed, dated observations."""

from contextlib import closing, contextmanager
from datetime import date, datetime, time, timedelta, timezone
import asyncio
import json
import logging
from math import isfinite
import os
from pathlib import Path
import sqlite3
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text

from backend.app.market_data.session_engine import IST_TZ

LOG = logging.getLogger(__name__)
UTC = timezone.utc
_REFRESH_LOCK: asyncio.Lock | None = None
AUTO_REFRESH_TTL_SECONDS = 900
INSTRUMENTS = {
    "NIFTY 50": ("Nifty 50", "NSE", "index", "points", IST_TZ, "india"),
    "NIFTYBEES": ("Nippon India ETF Nifty 50 BeES", "NSE", "ETF", "INR", IST_TZ, "india"),
    "BTC/USD": ("Bitcoin / US dollar", "Kraken", "spot", "USD", UTC, "kraken"),
}
SOURCES = {
    "india": {"name": "Yahoo Finance NSE daily chart & imports", "url": "https://www.nseindia.com/static/market-data/nse-data-policy"},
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


def postgres_url_from_env() -> str | None:
    raw = (os.getenv("DATABASE_URL") or "").strip()
    lower = raw.lower()
    if lower.startswith(("postgres://", "postgresql://", "postgresql+")):
        return raw
    return None


def runtime_sqlite_path() -> Path | None:
    explicit = path_from_env()
    if explicit is not None:
        return explicit
    if postgres_url_from_env():
        return None
    if os.getenv("VERCEL"):
        return Path("/tmp/apex-briefing.db")
    return Path("scratch/market-briefing.db")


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


def _etf_pair_change(values, symbol):
    bars = sorted((item for item in values if item["symbol"] == symbol), key=lambda item: item["session"])
    return bars


def etf_comparison(markets, values=None):
    index, fund = markets[:2]
    if values is not None:
        idx_bars = {row["session"]: row for row in _etf_pair_change(values, "NIFTY 50")}
        etf_bars = {row["session"]: row for row in _etf_pair_change(values, "NIFTYBEES")}
        common_sessions = sorted(set(idx_bars) & set(etf_bars))
        for pos in range(len(common_sessions) - 1, 0, -1):
            cur_s, prev_s = common_sessions[pos], common_sessions[pos - 1]
            i_cur, i_prev = idx_bars[cur_s], idx_bars[prev_s]
            f_cur, f_prev = etf_bars[cur_s], etf_bars[prev_s]
            if f_cur.get("basis") == "unspecified" or i_cur.get("basis") != f_cur.get("basis"):
                continue
            if i_prev.get("basis") != f_prev.get("basis") or i_cur.get("quality") != f_cur.get("quality") or i_prev.get("quality") != f_prev.get("quality"):
                continue
            if comparable(i_cur, i_prev) and comparable(f_cur, f_prev):
                idx_pct = (i_cur["close"] / i_prev["close"] - 1) * 100
                etf_pct = (f_cur["close"] / f_prev["close"] - 1) * 100
                if isfinite(idx_pct) and isfinite(etf_pct):
                    return {"from": prev_s, "to": cur_s, "etf_pct": etf_pct,
                            "index_pct": idx_pct, "difference_pp": etf_pct - idx_pct}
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


def scenario_results_from_rows(rows, clock):
    """Grade a frozen previous-close baseline against the first published next UTC close."""
    first = {}
    for row in rows:
        raw = json.loads(row["payload"]) if isinstance(row["payload"], str) else row["payload"]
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


def scenario_results(db, clock):
    """Grade a frozen previous-close baseline against the first published next UTC close."""
    if db is None:
        return []
    rows = db.execute("""
        SELECT payload, received FROM revisions
        WHERE kind='price' AND key LIKE 'BTC/USD|%' AND received<=?
        ORDER BY received
    """, (timestamp(clock),))
    return scenario_results_from_rows(rows, clock)


def comparable(first, second):
    return all(first.get(field) == second.get(field) for field in ("quality", "source", "url", "basis"))


def assemble_briefing(values, news, listings, india_sessions, breadth, listing_snapshots, statuses, scenarios, clock, replay=False):
    markets = [card(symbol, values, clock, india_sessions) for symbol in INSTRUMENTS]
    if breadth:
        latest = breadth[0]
        breadth = [row for row in breadth if (row["universe"], row["quality"], row["source"]) ==
                   (latest["universe"], latest["quality"], latest["source"])]
    return {"as_of": clock.isoformat(), "replay": replay,
            "markets": markets, "etf_comparison": etf_comparison(markets, values), "breadth": breadth[:2],
            "coverage": coverage_from_snapshots(listings, listing_snapshots),
            "news": news, "listings": listings, "scenarios": scenarios,
            "sources": {key: dict(value, **statuses.get(key, {"status": "unavailable"}))
                        for key, value in SOURCES.items()}}


def briefing(db, clock, replay=False):
    values = revisions(db, "price", clock)
    news = sorted(revisions(db, "news", clock), key=lambda item: item["published_at"], reverse=True)[:30]
    listings = sorted(revisions(db, "listing", clock), key=lambda item: (item["symbol"], item["venue"]))
    india_sessions = revisions(db, "session", clock)
    breadth = sorted(revisions(db, "breadth", clock), key=lambda item: (item["session"], item["universe"]), reverse=True)
    listing_snapshots = revisions(db, "listing_snapshot", clock)
    statuses = {} if db is None or replay else {
        row["source"]: {"status": row["status"], "checked_at": iso_time(row["checked_at"]),
                        "success_at": iso_time(row["success_at"]) if row["success_at"] is not None else None}
        for row in db.execute("SELECT * FROM source_status WHERE checked_at<=?", (timestamp(clock),))
    }
    return assemble_briefing(values, news, listings, india_sessions, breadth, listing_snapshots,
                             statuses, scenario_results(db, clock), clock, replay=replay)


async def ensure_pg_schema():
    from backend.app.database.connection import engine
    async with engine.begin() as conn:
        await conn.execute(text("""
            CREATE TABLE IF NOT EXISTS briefing_revisions (
                kind TEXT NOT NULL,
                key TEXT NOT NULL,
                received BIGINT NOT NULL,
                payload TEXT NOT NULL,
                PRIMARY KEY (kind, key, received)
            )
        """))
        await conn.execute(text("""
            CREATE TABLE IF NOT EXISTS briefing_source_status (
                source TEXT PRIMARY KEY,
                checked_at BIGINT NOT NULL,
                success_at BIGINT,
                status TEXT NOT NULL
            )
        """))


async def pg_revisions(conn, kind: str, cutoff: datetime):
    res = await conn.execute(text("""
        SELECT item.payload, item.received FROM briefing_revisions AS item
        JOIN (
            SELECT key, MAX(received) AS received FROM briefing_revisions
            WHERE kind = :kind AND received <= :cutoff GROUP BY key
        ) AS latest
          ON item.key = latest.key AND item.received = latest.received
        WHERE item.kind = :kind
    """), {"kind": kind, "cutoff": timestamp(cutoff)})
    return [dict(json.loads(row[0]), received_at=iso_time(row[1])) for row in res.fetchall()]


async def pg_briefing(clock: datetime, replay: bool = False):
    from backend.app.database.connection import engine
    await ensure_pg_schema()
    async with engine.connect() as conn:
        values = await pg_revisions(conn, "price", clock)
        news = sorted(await pg_revisions(conn, "news", clock), key=lambda item: item["published_at"], reverse=True)[:30]
        listings = sorted(await pg_revisions(conn, "listing", clock), key=lambda item: (item["symbol"], item["venue"]))
        india_sessions = await pg_revisions(conn, "session", clock)
        breadth = sorted(await pg_revisions(conn, "breadth", clock), key=lambda item: (item["session"], item["universe"]), reverse=True)
        listing_snapshots = await pg_revisions(conn, "listing_snapshot", clock)
        statuses = {}
        if not replay:
            s_res = await conn.execute(text("""
                SELECT source, checked_at, success_at, status FROM briefing_source_status WHERE checked_at <= :cutoff
            """), {"cutoff": timestamp(clock)})
            statuses = {
                row[0]: {"status": row[3], "checked_at": iso_time(row[1]),
                         "success_at": iso_time(row[2]) if row[2] is not None else None}
                for row in s_res.fetchall()
            }
        b_res = await conn.execute(text("""
            SELECT payload, received FROM briefing_revisions
            WHERE kind = 'price' AND key LIKE 'BTC/USD|%' AND received <= :cutoff
            ORDER BY received
        """), {"cutoff": timestamp(clock)})
        scenarios = scenario_results_from_rows([{"payload": r[0], "received": r[1]} for r in b_res.fetchall()], clock)
        return assemble_briefing(values, news, listings, india_sessions, breadth, listing_snapshots,
                                 statuses, scenarios, clock, replay=replay)


async def pg_store_records(records_list: list[tuple[str, str, BaseModel, datetime]],
                           status_updates: list[tuple[str, datetime, str]]):
    from backend.app.database.connection import engine
    await ensure_pg_schema()
    async with engine.begin() as conn:
        for kind, key, value, now_dt in records_list:
            payload = value.model_dump_json()
            res = await conn.execute(text("""
                SELECT received, payload FROM briefing_revisions
                WHERE kind = :kind AND key = :key ORDER BY received DESC LIMIT 1
            """), {"kind": kind, "key": key})
            last = res.fetchone()
            if last and last[1] == payload:
                continue
            rec_ts = timestamp(now_dt)
            if last and rec_ts <= last[0]:
                rec_ts = last[0] + 1
            await conn.execute(text("""
                INSERT INTO briefing_revisions (kind, key, received, payload) VALUES (:kind, :key, :received, :payload)
            """), {"kind": kind, "key": key, "received": rec_ts, "payload": payload})
        for source, now_dt, status in status_updates:
            stamp = timestamp(now_dt)
            await conn.execute(text("""
                INSERT INTO briefing_source_status (source, checked_at, success_at, status)
                VALUES (:source, :checked_at, :success_at, :status)
                ON CONFLICT (source) DO UPDATE SET
                    checked_at = EXCLUDED.checked_at,
                    status = EXCLUDED.status,
                    success_at = COALESCE(EXCLUDED.success_at, briefing_source_status.success_at)
                WHERE EXCLUDED.checked_at >= briefing_source_status.checked_at
            """), {"source": source, "checked_at": stamp, "success_at": stamp if status == "ready" else None, "status": status})


def _store_stale(data: dict, clock: datetime) -> bool:
    for key in ("kraken", "india"):
        src = data.get("sources", {}).get(key, {})
        checked_at = src.get("checked_at")
        if not checked_at:
            return True
        try:
            delta = (clock - datetime.fromisoformat(checked_at)).total_seconds()
            if delta >= AUTO_REFRESH_TTL_SECONDS:
                return True
        except ValueError:
            return True
    return False


def _get_refresh_lock() -> asyncio.Lock:
    global _REFRESH_LOCK
    if _REFRESH_LOCK is None:
        _REFRESH_LOCK = asyncio.Lock()
    return _REFRESH_LOCK


async def _run_public_refresh(sqlite_path: Path | None, use_postgres: bool) -> dict[str, bool]:
    from backend.app.briefing_worker import collect_all_public_async
    return await collect_all_public_async(sqlite_path=sqlite_path, use_postgres=use_postgres)


router = APIRouter()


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


@router.get("/api/market-briefing")
async def market_briefing_endpoint(response: Response, as_of: datetime | None = None):
    response.headers["Cache-Control"] = "no-store"
    now = datetime.now(UTC)
    if as_of is not None and (as_of.utcoffset() is None or as_of > now):
        raise HTTPException(422, "Use a timezone-aware replay time in the past")
    clock = as_of or now
    replay = as_of is not None
    explicit_sqlite = path_from_env()
    pg_url = postgres_url_from_env() if explicit_sqlite is None else None
    auto_refresh_env = os.getenv("APEX_BRIEFING_AUTO_REFRESH")
    allow_auto = (auto_refresh_env == "1") or (
        auto_refresh_env != "0" and (pg_url is not None or explicit_sqlite is None or bool(os.getenv("VERCEL")))
    )

    if pg_url:
        try:
            data = await pg_briefing(clock, replay=replay)
            if not replay and allow_auto and _store_stale(data, now):
                async with _get_refresh_lock():
                    data = await pg_briefing(now, replay=False)
                    if _store_stale(data, now):
                        await _run_public_refresh(sqlite_path=None, use_postgres=True)
                        data = await pg_briefing(now, replay=False)
            return data
        except Exception as exc:
            LOG.warning("Postgres briefing query failed (%s)", type(exc).__name__)
            raise HTTPException(503, "Briefing data is temporarily unavailable") from exc

    sqlite_path = runtime_sqlite_path()
    if not replay and allow_auto and sqlite_path is not None:
        current = None
        if sqlite_path.is_file():
            try:
                with open_store(sqlite_path) as db:
                    db.execute("BEGIN")
                    current = briefing(db, now, False)
            except sqlite3.Error as exc:
                raise HTTPException(503, "Briefing data is temporarily unavailable") from exc
        if current is None or _store_stale(current, now):
            async with _get_refresh_lock():
                sqlite_path.parent.mkdir(parents=True, exist_ok=True)
                await _run_public_refresh(sqlite_path=sqlite_path, use_postgres=False)

    if sqlite_path is None or not sqlite_path.is_file():
        return briefing(None, clock, replay)
    try:
        with open_store(sqlite_path) as db:
            db.execute("BEGIN")
            return briefing(db, clock, replay)
    except sqlite3.Error as exc:
        raise HTTPException(503, "Briefing data is temporarily unavailable") from exc


@router.post("/api/market-briefing/refresh")
async def refresh_market_briefing(response: Response):
    response.headers["Cache-Control"] = "no-store"
    now = datetime.now(UTC)
    explicit_sqlite = path_from_env()
    pg_url = postgres_url_from_env() if explicit_sqlite is None else None

    if pg_url:
        try:
            async with _get_refresh_lock():
                sources_updated = await _run_public_refresh(sqlite_path=None, use_postgres=True)
                data = await pg_briefing(now, replay=False)
            return {"refreshed_at": now.isoformat(), "sources_updated": sources_updated, "briefing": data}
        except Exception as exc:
            LOG.warning("Postgres briefing refresh failed (%s)", type(exc).__name__)
            raise HTTPException(503, "Briefing refresh failed") from exc

    sqlite_path = runtime_sqlite_path()
    if sqlite_path is None:
        raise HTTPException(503, "No writable briefing store configured")
    sqlite_path.parent.mkdir(parents=True, exist_ok=True)
    async with _get_refresh_lock():
        sources_updated = await _run_public_refresh(sqlite_path=sqlite_path, use_postgres=False)
    with open_store(sqlite_path) as db:
        db.execute("BEGIN")
        data = briefing(db, now, False)
    return {"refreshed_at": now.isoformat(), "sources_updated": sources_updated, "briefing": data}
