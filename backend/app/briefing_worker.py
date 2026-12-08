"""Populate the educational briefing store without brokerage credentials or orders."""

import argparse
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import json
import logging
from pathlib import Path
import time
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree

import httpx

from backend.app.market_briefing import (
    Announcement, Breadth, IndiaSession, Listing, ListingSnapshot, Observation, SOURCES,
    open_store, path_from_env, record, record_source, regular_india_close, revisions, store_observations,
)
from backend.app.market_data.session_engine import IST_TZ

KRAKEN_OHLC = "https://api.kraken.com/0/public/OHLC"
LOG = logging.getLogger(__name__)
MAX_RSS_BYTES = 1_000_000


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


def collect_kraken(path, client, now=lambda: datetime.now(timezone.utc)):
    try:
        response = client.get(KRAKEN_OHLC, params={"pair": "XBTUSD", "interval": 1440})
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
        with client.stream("GET", feed) as response:
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > MAX_RSS_BYTES:
                    raise ValueError("RBI RSS response exceeded size limit")
        text = body.decode("utf-8-sig")
        if "<!DOCTYPE" in text.upper() or "<!ENTITY" in text.upper():
            raise ValueError("RBI RSS must not declare entities")
        channel = ElementTree.fromstring(text).find("channel")
        if channel is None:
            raise ValueError("RBI RSS channel missing")
        received = now()
        items = []
        for item in channel.findall("item"):
            link = urlsplit(urljoin(feed, item.findtext("link", "")))
            if link.hostname not in {"rbi.org.in", "www.rbi.org.in"} or not link.path:
                continue
            published = parsedate_to_datetime(item.findtext("pubDate", ""))
            value = Announcement(title=item.findtext("title", "").strip(), published_at=published,
                                 source="Reserve Bank of India", url=link._replace(scheme="https", fragment="").geturl())
            if value.published_at <= received:
                items.append(value)
        if channel.findall("item") and not items:
            raise ValueError("RBI RSS contained no usable entries")
        with open_store(path, write=True) as db:
            for value in {item.url: item for item in items}.values():
                record(db, "news", value.url, value, received)
            record_source(db, "rbi", received, "ready")
        return True
    except (httpx.HTTPError, ValueError, TypeError, ElementTree.ParseError) as exc:
        LOG.warning("RBI RSS collection failed (%s)", type(exc).__name__)
        with open_store(path, write=True) as db:
            record_source(db, "rbi", now(), "degraded")
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("import", "refresh", "watch"))
    parser.add_argument("--file", type=Path)
    parser.add_argument("--with-rbi", action="store_true")
    args = parser.parse_args()
    path = path_from_env()
    if path is None:
        parser.error("Set APEX_BRIEFING_DB to a writable persistent SQLite path")
    if args.action == "import":
        if args.file is None:
            parser.error("The import action requires --file")
        import_packet(path, json.loads(args.file.read_text(encoding="utf-8-sig")), datetime.now(timezone.utc))
        return
    logging.basicConfig(level=logging.INFO)
    with httpx.Client(timeout=12) as client:
        delay = 900
        while True:
            healthy = collect_kraken(path, client)
            if args.with_rbi:
                healthy = collect_rbi(path, client) and healthy
            if args.action == "refresh":
                raise SystemExit(0 if healthy else 1)
            delay = 900 if healthy else min(3600, delay * 2)
            time.sleep(delay)


if __name__ == "__main__":
    main()
