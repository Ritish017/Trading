"""End-to-end backend verification against real public market feeds (read-only)."""

from datetime import datetime, timezone
from math import isfinite

from fastapi import Response
import httpx
import pytest

from backend.app.briefing_worker import collect_all_public_async
from backend.app.market_briefing import get_briefing


@pytest.mark.asyncio
async def test_real_public_feeds_e2e_persistence_and_provenance(tmp_path, monkeypatch):
    """Fetch real Kraken, Yahoo India (^NSEI/NIFTYBEES.NS), and RBI RSS feeds into SQLite and read via get_briefing."""
    db_path = tmp_path / "real_e2e_briefing.db"
    monkeypatch.setenv("APEX_BRIEFING_DB", str(db_path))

    outcomes = await collect_all_public_async(sqlite_path=db_path, use_postgres=False)
    assert outcomes["kraken"] is True, "Real Kraken public BTC/USD OHLC collection failed"
    assert outcomes["india"] is True, "Real Yahoo Finance NSE (^NSEI / NIFTYBEES.NS) collection failed"

    data = get_briefing(Response())
    by_sym = {m["symbol"]: m for m in data["markets"]}

    for sym in ("BTC/USD", "NIFTY 50", "NIFTYBEES"):
        card = by_sym[sym]
        assert card["latest"] is not None, f"Missing completed close for {sym}"
        assert card["latest"]["close"] > 0 and isfinite(card["latest"]["close"])
        assert card["latest"]["quality"] == "provider_reported"
        assert card["latest"]["url"].startswith("https://")
        assert datetime.fromisoformat(card["latest"]["completed_at"]) <= datetime.now(timezone.utc)

    assert data["sources"]["kraken"]["status"] == "ready"
    assert data["sources"]["india"]["status"] == "ready"
    # RBI WAF may transiently return 418 across rapid runs; either ready+items or degraded must be accurately reported
    assert data["sources"]["rbi"]["status"] in {"ready", "degraded"}
    if data["sources"]["rbi"]["status"] == "ready":
        assert len(data["news"]) >= 1

    # Also verify Yahoo Finance equity intraday 5m read-only endpoint for RELIANCE.NS
    with httpx.Client(timeout=12, headers={"User-Agent": "Mozilla/5.0"}) as client:
        resp = client.get(
            "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS",
            params={"range": "5d", "interval": "5m"},
        )
        assert resp.status_code == 200
        chart = resp.json()["chart"]["result"][0]
        closes = [c for c in chart["indicators"]["quote"][0]["close"] if c is not None]
        assert len(closes) >= 3
        assert all(isfinite(c) and c > 0 for c in closes)
