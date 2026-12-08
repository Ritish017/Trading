"""Populate the educational briefing store without brokerage credentials or orders."""

import argparse
import asyncio
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import json
import logging
from math import isfinite
from pathlib import Path
import time
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

import httpx

from backend.app.market_briefing import (
    Announcement, Breadth, IndiaSession, Listing, ListingSnapshot, Observation, SOURCES,
    open_store, path_from_env, pg_store_records, postgres_url_from_env,
    record, record_source, regular_india_close, revisions, store_observations,
)
from backend.app.market_data.session_engine import IST_TZ

KRAKEN_OHLC = "https://api.kraken.com/0/public/OHLC"
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"
LOG = logging.getLogger(__name__)
MAX_RSS_BYTES = 1_000_000
BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "application/json,application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.8",
}
INDIA_PUBLIC_SYMBOLS = (
    ("NIFTY 50", "%5ENSEI", "https://finance.yahoo.com/quote/%5ENSEI"),
    ("NIFTYBEES", "NIFTYBEES.NS", "https://finance.yahoo.com/quote/NIFTYBEES.NS"),
)


def kraken_daily(payload):
    if payload["error"]:
        raise ValueError("Kraken reported an OHLC error")
    result = payload["result"]
    rows = result.get("XXBTZUSD")
    if rows is None or set(result) != {"last", "XXBTZUSD"} or len(rows) < 2:
        raise ValueError("Expected Kraken XBT/USD daily data")
    bars = []
    previous = -1
    for row in rows[:-1]:
        start = row[0]
        if not isinstance(start, int) or start <= previous or start % 86400 != 0:
            raise ValueError("Invalid or out-of-order Kraken UTC session")
        bars.append(Observation(symbol="BTC/USD", session=datetime.fromtimestamp(start, timezone.utc).date(),
                                close=row[4], source="Kraken", url=SOURCES["kraken"]["url"],
                                quality="provider_reported", basis="unadjusted"))
        previous = start
    return bars


def yahoo_india_daily(symbol, payload, evidence_url, now):
    result = (payload.get("chart") or {}).get("result") or []
    if not result:
        raise ValueError(f"Missing Yahoo chart result for {symbol}")
    series = result[0]
    timestamps = series.get("timestamp") or []
    quotes = ((series.get("indicators") or {}).get("quote") or [{}])[0]
    closes = quotes.get("close") or []
    if len(timestamps) != len(closes):
        raise ValueError(f"Mismatched Yahoo timestamp/close series for {symbol}")
    seen_dates = set()
    bars = []
    for ts, close in zip(timestamps, closes):
        if close is None or not isfinite(float(close)) or float(close) <= 0:
            continue
        session_date = datetime.fromtimestamp(int(ts), IST_TZ).date()
        if session_date in seen_dates:
            continue
        obs = Observation(
            symbol=symbol,
            session=session_date,
            close=round(float(close), 4),
            source="Yahoo Finance NSE daily chart",
            url=evidence_url,
            quality="provider_reported",
            basis="unadjusted",
        )
        if obs.completed_at <= now:
            seen_dates.add(session_date)
            bars.append(obs)
    if not bars:
        raise ValueError(f"No completed Yahoo sessions available for {symbol}")
    return bars


def parse_rbi_rss(text: str, feed_url: str, received: datetime) -> list[Announcement]:
    if "<!DOCTYPE" in text.upper() or "<!ENTITY" in text.upper():
        raise ValueError("RBI RSS must not declare entities")
    channel = ElementTree.fromstring(text).find("channel")
    if channel is None:
        raise ValueError("RBI RSS channel missing")
    items = []
    for item in channel.findall("item"):
        link = urlsplit(urljoin(feed_url, item.findtext("link", "")))
        if link.hostname not in {"rbi.org.in", "www.rbi.org.in"} or not link.path:
            continue
        published = parsedate_to_datetime(item.findtext("pubDate", "").strip())
        if published.tzinfo is None:
            published = published.replace(tzinfo=IST_TZ)
        value = Announcement(
            title=item.findtext("title", "").strip(),
            published_at=published,
            source="Reserve Bank of India",
            url=link._replace(scheme="https", fragment="").geturl(),
        )
        if value.published_at <= received:
            items.append(value)
    if channel.findall("item") and not items:
        raise ValueError("RBI RSS contained no usable entries")
    return list({item.url: item for item in items}.values())


def _next_nse_weekday_close(now: datetime) -> IndiaSession:
    ist_now = now.astimezone(IST_TZ)
    candidate_date = ist_now.date()
    if datetime.combine(candidate_date, regular_india_close(candidate_date).time(), IST_TZ) <= ist_now:
        candidate_date = candidate_date + timedelta(days=1)
    while candidate_date.weekday() >= 5:
        candidate_date = candidate_date + timedelta(days=1)
    return IndiaSession(
        session=candidate_date,
        closes_at=regular_india_close(candidate_date),
        source="NSE regular weekday schedule",
        url=SOURCES["india"]["url"],
    )


def _filter_india_sessions(rows: list[Observation], session_schedule: dict) -> list[Observation]:
    filtered = []
    for obs in rows:
        schedule = session_schedule.get(obs.session)
        if schedule is not None:
            if schedule.closes_at is None:
                continue
            obs = obs.model_copy(update={"scheduled_close": schedule.closes_at.astimezone(IST_TZ)})
        filtered.append(obs)
    return filtered


def collect_india_public(path, client, now=lambda: datetime.now(timezone.utc)):
    all_rows = []
    try:
        received = now()
        for symbol, yahoo_sym, evidence_url in INDIA_PUBLIC_SYMBOLS:
            resp = client.get(
                YAHOO_CHART.format(symbol=yahoo_sym),
                params={"range": "1mo", "interval": "1d"},
                headers=BROWSER_HEADERS,
            )
            resp.raise_for_status()
            all_rows.extend(yahoo_india_daily(symbol, resp.json(), evidence_url, received))
        with open_store(path, write=True) as db:
            schedule_map = {
                v.session: v for v in (IndiaSession.model_validate(row) for row in revisions(db, "session", received))
            }
            filtered = _filter_india_sessions(all_rows, schedule_map)
            store_observations(db, filtered, received)
            next_sess = _next_nse_weekday_close(received)
            if next_sess.session not in schedule_map:
                record(db, "session", next_sess.session.isoformat(), next_sess, received)
            record_source(db, "india", received, "ready")
        return True
    except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError, OverflowError) as exc:
        LOG.warning("India public close collection failed (%s)", type(exc).__name__)
        with open_store(path, write=True) as db:
            record_source(db, "india", now(), "degraded")
        return False


def collect_kraken(path, client, now=lambda: datetime.now(timezone.utc)):
    try:
        response = client.get(KRAKEN_OHLC, params={"pair": "XBTUSD", "interval": 1440}, headers=BROWSER_HEADERS)
        response.raise_for_status()
        rows = kraken_daily(response.json())
        received = now()
        with open_store(path, write=True) as db:
            store_observations(db, rows, received)
            record_source(db, "kraken", received, "ready")
        return True
    except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError, OverflowError) as exc:
        LOG.warning("Kraken OHLC collection failed (%s)", type(exc).__name__)
        with open_store(path, write=True) as db:
            record_source(db, "kraken", now(), "degraded")
        return False


def import_packet(path, packet, now):
    prices = [Observation.model_validate(raw) for raw in packet.get("prices", [])]
    if any(value.quality == "provider_reported" for value in prices):
        raise ValueError("File-imported prices must be labelled imported or fixture")
    listings = [Listing.model_validate(raw) for raw in packet.get("listings", [])]
    news = [Announcement.model_validate(raw) for raw in packet.get("news", [])]
    sessions = [IndiaSession.model_validate(raw) for raw in packet.get("sessions", [])]
    breadth = [Breadth.model_validate(raw) for raw in packet.get("breadth", [])]
    snapshots = [ListingSnapshot.model_validate(raw) for raw in packet.get("listing_snapshots", [])]
    if any(value.as_of > now.date() for value in [*listings, *snapshots]) or any(value.published_at > now for value in news):
        raise ValueError("Listing and announcement dates must be at or before receipt")
    with open_store(path, write=True) as db:
        session_schedule = {value.session: value for value in (
            IndiaSession.model_validate(row) for row in revisions(db, "session", now)
        )}
        session_schedule.update({value.session: value for value in sessions})
        for value in sessions:
            if value.closes_at is not None and value.closes_at.astimezone(IST_TZ).date() != value.session:
                raise ValueError("India close time must be on the stated India session date")
        for index, value in enumerate(prices):
            schedule = session_schedule.get(value.session) if value.symbol != "BTC/USD" else None
            if schedule is None:
                continue
            if schedule.closes_at is None:
                raise ValueError("India data cannot be imported for a known market holiday")
            prices[index] = value.model_copy(update={"scheduled_close": schedule.closes_at.astimezone(IST_TZ)})
        store_observations(db, prices, now)
        for value in listings:
            record(db, "listing", f"{value.venue}|{value.listing_id}", value, now)
        for value in snapshots:
            record(db, "listing_snapshot", f"{value.venue}|{value.kind}", value, now)
        for value in news:
            record(db, "news", value.url, value, now)
        for value in sessions:
            record(db, "session", value.session.isoformat(), value, now)
        for value in breadth:
            if value.advanced + value.declined + value.unchanged > value.eligible:
                raise ValueError("Breadth totals exceed the eligible universe")
            schedule = session_schedule.get(value.session)
            closes_at = schedule.closes_at if schedule is not None else regular_india_close(value.session)
            if closes_at is None or closes_at > now:
                raise ValueError("Breadth requires a completed India session")
            record(db, "breadth", f"{value.universe}|{value.session}", value, now)
        if breadth or sessions or listings or snapshots or any(value.symbol != "BTC/USD" for value in prices):
            record_source(db, "india", now, "ready")
        if news:
            record_source(db, "news", now, "ready")


def collect_rbi(path, client, now=lambda: datetime.now(timezone.utc)):
    feed = SOURCES["rbi"]["url"]
    try:
        with client.stream("GET", feed, headers=BROWSER_HEADERS, follow_redirects=True) as response:
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > MAX_RSS_BYTES:
                    raise ValueError("RBI RSS response exceeded size limit")
        received = now()
        items = parse_rbi_rss(body.decode("utf-8-sig"), feed, received)
        with open_store(path, write=True) as db:
            for value in items:
                record(db, "news", value.url, value, received)
            record_source(db, "rbi", received, "ready")
        return True
    except (httpx.HTTPError, ValueError, TypeError, ElementTree.ParseError) as exc:
        LOG.warning("RBI RSS collection failed (%s)", type(exc).__name__)
        with open_store(path, write=True) as db:
            record_source(db, "rbi", now(), "degraded")
        return False


async def collect_all_public_async(sqlite_path: Path | None = None, use_postgres: bool = False) -> dict[str, bool]:
    """Fetch public Kraken, Yahoo India, and RBI sources concurrently into SQLite or Postgres."""
    now_dt = datetime.now(timezone.utc)
    records_list = []
    status_updates = []
    outcomes = {"kraken": False, "india": False, "rbi": False}

    async with httpx.AsyncClient(timeout=6.0, headers=BROWSER_HEADERS, follow_redirects=True) as client:
        async def _fetch_kraken():
            try:
                resp = await client.get(KRAKEN_OHLC, params={"pair": "XBTUSD", "interval": 1440})
                resp.raise_for_status()
                rows = kraken_daily(resp.json())
                ts = datetime.now(timezone.utc)
                for obs in rows:
                    records_list.append(("price", f"{obs.symbol}|{obs.session}", obs, ts))
                status_updates.append(("kraken", ts, "ready"))
                outcomes["kraken"] = True
            except Exception as exc:
                LOG.warning("Async Kraken collection failed (%s)", type(exc).__name__)
                status_updates.append(("kraken", datetime.now(timezone.utc), "degraded"))

        async def _fetch_india():
            try:
                rows = []
                ts = datetime.now(timezone.utc)
                for symbol, yahoo_sym, evidence_url in INDIA_PUBLIC_SYMBOLS:
                    resp = await client.get(YAHOO_CHART.format(symbol=yahoo_sym), params={"range": "1mo", "interval": "1d"})
                    resp.raise_for_status()
                    rows.extend(yahoo_india_daily(symbol, resp.json(), evidence_url, ts))
                for obs in rows:
                    records_list.append(("price", f"{obs.symbol}|{obs.session}", obs, ts))
                next_sess = _next_nse_weekday_close(ts)
                records_list.append(("session", next_sess.session.isoformat(), next_sess, ts))
                status_updates.append(("india", ts, "ready"))
                outcomes["india"] = True
            except Exception as exc:
                LOG.warning("Async India public collection failed (%s)", type(exc).__name__)
                status_updates.append(("india", datetime.now(timezone.utc), "degraded"))

        async def _fetch_rbi():
            try:
                resp = await client.get(SOURCES["rbi"]["url"])
                resp.raise_for_status()
                if len(resp.content) > MAX_RSS_BYTES:
                    raise ValueError("RBI RSS response exceeded size limit")
                ts = datetime.now(timezone.utc)
                items = parse_rbi_rss(resp.content.decode("utf-8-sig"), SOURCES["rbi"]["url"], ts)
                for item in items:
                    records_list.append(("news", item.url, item, ts))
                status_updates.append(("rbi", ts, "ready"))
                outcomes["rbi"] = True
            except Exception as exc:
                LOG.warning("Async RBI RSS collection failed (%s)", type(exc).__name__)
                status_updates.append(("rbi", datetime.now(timezone.utc), "degraded"))

        await asyncio.gather(_fetch_kraken(), _fetch_india(), _fetch_rbi())

    if use_postgres:
        await pg_store_records(records_list, status_updates)
    elif sqlite_path is not None:
        with open_store(sqlite_path, write=True) as db:
            schedule_map = {
                v.session: v for v in (IndiaSession.model_validate(row) for row in revisions(db, "session", now_dt))
            }
            for kind, key, value, rec_dt in records_list:
                if kind == "price":
                    if value.completed_at > rec_dt:
                        continue
                    if value.symbol != "BTC/USD":
                        sched = schedule_map.get(value.session)
                        if sched is not None:
                            if sched.closes_at is None:
                                continue
                            value = value.model_copy(update={"scheduled_close": sched.closes_at.astimezone(IST_TZ)})
                elif kind == "session" and value.session in schedule_map:
                    continue
                record(db, kind, key, value, rec_dt)
            for source, rec_dt, status in status_updates:
                record_source(db, source, rec_dt, status)
    return outcomes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("import", "refresh", "watch"))
    parser.add_argument("--file", type=Path)
    parser.add_argument("--with-rbi", action="store_true")
    args = parser.parse_args()
    pg_url = postgres_url_from_env()
    path = path_from_env()
    if path is None and not pg_url:
        parser.error("Set APEX_BRIEFING_DB or DATABASE_URL to a persistent briefing store")
    if args.action == "import":
        if args.file is None:
            parser.error("The import action requires --file")
        import_packet(path, json.loads(args.file.read_text(encoding="utf-8-sig")), datetime.now(timezone.utc))
        return
    logging.basicConfig(level=logging.INFO)
    if pg_url:
        while True:
            res = asyncio.run(collect_all_public_async(use_postgres=True))
            healthy = res["kraken"] and res["india"] and (not args.with_rbi or res["rbi"])
            if args.action == "refresh":
                raise SystemExit(0 if healthy else 1)
            time.sleep(900 if healthy else 1800)
    with httpx.Client(timeout=12, headers=BROWSER_HEADERS, follow_redirects=True) as client:
        delay = 900
        while True:
            healthy = collect_kraken(path, client)
            healthy = collect_india_public(path, client) and healthy
            if args.with_rbi:
                healthy = collect_rbi(path, client) and healthy
            if args.action == "refresh":
                raise SystemExit(0 if healthy else 1)
            delay = 900 if healthy else min(3600, delay * 2)
            time.sleep(delay)


if __name__ == "__main__":
    main()
