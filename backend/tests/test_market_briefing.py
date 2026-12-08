from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, Response
import httpx
import pytest

from backend.app.briefing_worker import collect_kraken, collect_rbi, import_packet, kraken_daily
from backend.app.market_briefing import get_briefing, open_store


T0 = datetime(2025, 1, 7, 12, tzinfo=timezone.utc)
URL = "https://www.nseindia.com/"


def price(symbol, session, close):
    return dict(symbol=symbol, session=session, close=close, source="Test market file", url=URL,
                quality="fixture", basis="unadjusted")


def packet():
    return {
        "prices": [price(symbol, session, close) for symbol, closes in (
            ("NIFTY 50", (100, 101)), ("NIFTYBEES", (200, 204))
        ) for session, close in zip(("2025-01-06", "2025-01-07"), closes)],
        "listings": [{"venue": "NSE", "symbol": "NIFTYBEES", "listing_id": "fixture-nse-etf",
                      "name": "Nippon India ETF Nifty 50 BeES", "kind": "ETF", "as_of": "2025-01-07",
                      "source": "Test instrument file", "url": URL}],
        "sessions": [{"session": "2025-01-08", "closes_at": None, "source": "Test schedule", "url": URL},
                     {"session": "2025-01-09", "closes_at": "2025-01-09T15:30:00+05:30",
                      "source": "Test schedule", "url": URL}],
        "news": [{"title": "Example announcement", "source": "Test filing", "url": URL,
                  "published_at": "2025-01-07T10:00:00Z"}],
    }


def kraken(*closes):
    midnight = datetime(2025, 1, 6, tzinfo=timezone.utc)
    return {"error": [], "result": {"last": 1, "XXBTZUSD": [
        [int((midnight + timedelta(days=i)).timestamp()), close, close, close, close, 0, 1, 1]
        for i, close in enumerate(closes)
    ]}}


def load(path, data, now):
    with httpx.Client(transport=httpx.MockTransport(
        lambda _: httpx.Response(200, json=data) if data else httpx.Response(503)
    )) as client:
        return collect_kraken(path, client, lambda: now)


@pytest.fixture
def briefing_app(tmp_path, monkeypatch):
    path = tmp_path / "briefing.sqlite"
    monkeypatch.setenv("APEX_BRIEFING_DB", str(path))
    return path


def test_no_data_is_explicit_and_get_does_not_create_file(briefing_app):
    path = briefing_app
    result = get_briefing(Response())
    assert {item["status"] for item in result["markets"]} == {"unavailable"}
    assert result["scenarios"] == [] and not path.exists()
    for invalid in (T0.replace(tzinfo=None), datetime(2099, 1, 1, tzinfo=timezone.utc)):
        with pytest.raises(HTTPException) as exc:
            get_briefing(Response(), invalid)
        assert exc.value.status_code == 422


def test_import_correction_and_holiday_replay(briefing_app):
    path = briefing_app
    import_packet(path, packet(), T0)
    data = get_briefing(Response(), T0)
    assert data["markets"][0]["change_pct"] == pytest.approx(1)
    assert data["markets"][0]["next_close"].isoformat() == "2025-01-09T15:30:00+05:30"
    assert data["etf_comparison"]["difference_pp"] == pytest.approx(1)
    assert data["listings"][0]["symbol"] == "NIFTYBEES"
    corrected = packet()
    corrected["news"][0]["title"] = "Revised announcement"
    corrected["prices"][1]["close"] = 102
    import_packet(path, corrected, T0 + timedelta(days=1))
    assert get_briefing(Response(), T0) == data
    latest = get_briefing(Response())
    assert latest["markets"][0]["latest"]["close"] == 102
    assert latest["markets"][0]["status"] == "stale"
    assert latest["news"][0]["title"] == "Revised announcement"


def test_kraken_finality_outage_restart_and_scenario_grading(briefing_app):
    path = briefing_app
    assert kraken_daily(kraken(100, 900)) == kraken_daily(kraken(100, 1))
    assert load(path, kraken(100, 900), T0)
    assert load(path, kraken(100, 800), T0 + timedelta(minutes=15))
    with open_store(path) as db:
        assert db.execute("SELECT COUNT(*) FROM revisions").fetchone()[0] == 1
    first = get_briefing(Response(), T0)
    assert first["scenarios"][0]["status"] == "pending"
    assert not load(path, None, T0 + timedelta(hours=1))
    failed = get_briefing(Response())
    assert failed["sources"]["kraken"]["status"] == "degraded"
    assert failed["markets"][2]["latest"]["close"] == 100
    assert load(path, kraken(100, 106, 900), T0 + timedelta(days=1))
    assert load(path, kraken(101, 107, 900), T0 + timedelta(days=1, minutes=15))
    graded = get_briefing(Response())
    score = next(score for score in graded["scenarios"] if score["target"] == "2025-01-07")
    assert (score["reference"], score["actual"], score["absolute_error"]) == (100, 106, 6)
    assert graded["markets"][2]["latest"]["close"] == 107


def test_batch_rolls_back_if_price_is_not_yet_completed(briefing_app):
    path = briefing_app
    bad = packet()
    bad["prices"].append(price("NIFTYBEES", "2025-01-09", 206))
    with pytest.raises(ValueError, match="not completed"):
        import_packet(path, bad, T0)
    assert not get_briefing(Response())["listings"]
    with open_store(path) as db:
        assert db.execute("SELECT COUNT(*) FROM revisions").fetchone()[0] == 0
    bad["prices"][-1] = price("NIFTYBEES", "2025-01-08", 206)
    with pytest.raises(ValueError, match="known market holiday"):
        import_packet(path, bad, T0)


def test_news_replay_uses_arrival_time_and_displays_collection_failure(briefing_app):
    path = briefing_app
    body = """<rss><channel><item><title>Fixture press release</title>
      <link>https://rbi.org.in/release</link><pubDate>Tue, 07 Jan 2025 03:00:00 GMT</pubDate>
      </item></channel></rss>"""
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, text=body))) as client:
        assert collect_rbi(path, client, lambda: T0)
    assert get_briefing(Response(), T0 - timedelta(seconds=1))["news"] == []
    assert get_briefing(Response(), T0)["news"][0]["title"] == "Fixture press release"
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(503))) as client:
        assert not collect_rbi(path, client, lambda: T0 + timedelta(minutes=15))
    current = get_briefing(Response())
    assert current["sources"]["rbi"]["status"] == "degraded"
    assert len(current["news"]) == 1


def test_breadth_counts_missing_separately(briefing_app):
    path = briefing_app
    sample = {"session": "2025-01-07", "universe": "Example universe", "eligible": 200,
              "advanced": 60, "declined": 129, "unchanged": 10, "source": "Test", "url": URL,
              "quality": "fixture"}
    import_packet(path, {"breadth": [sample]}, T0)
    row = get_briefing(Response(), T0)["breadth"][0]
    assert row["eligible"] - row["advanced"] - row["declined"] - row["unchanged"] == 1
    with pytest.raises(ValueError, match="exceed"):
        import_packet(path, {"breadth": [dict(sample, declined=132)]}, T0 + timedelta(minutes=1))


def test_catalog_coverage_identifies_duplicates_and_missing_venue_ids(briefing_app):
    path = briefing_app
    data = packet()
    data["listing_snapshots"] = [{"venue": "NSE", "kind": "ETF", "as_of": "2025-01-07",
                                  "listing_ids": ["fixture-nse-etf", "fixture-nse-etf", "unmatched"],
                                  "source": "Test instrument roster", "url": URL}]
    data["listings"].append(dict(data["listings"][0], venue="BSE", listing_id="unmatched"))
    import_packet(path, data, T0)
    coverage = get_briefing(Response(), T0)["coverage"][0]
    assert (coverage["expected"], coverage["matched"], coverage["missing"], coverage["duplicate"]) == (2, 1, 1, 1)


def test_trend_baseline_uses_only_observations_received_at_origin(briefing_app):
    path = briefing_app
    assert load(path, kraken(100, 104, 102, 300), T0 + timedelta(days=2))
    before = get_briefing(Response(), T0 + timedelta(days=2))["scenarios"]
    assert before[0]["trend_reference"] == 100
    assert load(path, kraken(1000, 999, 102, 101, 300), T0 + timedelta(days=3))
    after = get_briefing(Response(), T0 + timedelta(days=3))["scenarios"]
    score = next(item for item in after if item["target"] == "2025-01-09")
    assert score["trend_reference"] == 100 and score["trend_error"] == 1
    assert get_briefing(Response(), T0 + timedelta(days=2))["scenarios"] == before


def test_rbi_naive_ist_pubdate_and_418_retains_prior_news(briefing_app):
    from backend.app.briefing_worker import collect_rbi
    path = briefing_app
    # Real rbi.org.in feeds emit RFC 2822 timestamps without timezone offset (IST)
    rbi_xml = """<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
      <item>
        <title>RBI VRR Auction Notice</title>
        <link>https://www.rbi.org.in/scripts/BS_PressReleaseDisplay.aspx?prid=64145</link>
        <pubDate>Tue, 07 Jan 2025 17:00:00</pubDate>
      </item>
    </channel></rss>"""
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(200, text=rbi_xml))) as client:
        assert collect_rbi(path, client, lambda: T0)
    before = get_briefing(Response(), T0)
    assert len(before["news"]) == 1
    assert before["news"][0]["published_at"] == "2025-01-07T11:30:00Z"
    assert get_briefing(Response())["sources"]["rbi"]["status"] == "ready"
    with httpx.Client(transport=httpx.MockTransport(lambda _: httpx.Response(418, text="Unauthorised Access"))) as client:
        assert not collect_rbi(path, client, lambda: T0 + timedelta(minutes=15))
    after = get_briefing(Response())
    assert after["sources"]["rbi"]["status"] == "degraded"
    assert len(after["news"]) == 1


def test_collect_india_public_filters_holidays_nulls_and_computes_overlapping_etf_diff(briefing_app):
    from backend.app.briefing_worker import collect_india_public
    path = briefing_app
    # Mark Jan 08 as a closed holiday before collection
    import_packet(path, {"sessions": [{"session": "2025-01-08", "closes_at": None, "source": "NSE", "url": URL}]}, T0)
    # Use timestamps at 09:15 IST (03:45 UTC): Jan 06, Jan 07, Jan 08 (holiday), Jan 09 (not closed at T0+2d 05:00Z)
    ts_list = [1736135100, 1736221500, 1736307900, 1736394300]
    nsei_payload = {"chart": {"result": [{"timestamp": ts_list, "indicators": {"quote": [{"close": [24000.0, 24240.0, 24300.0, 24500.0]}]}}]}}
    bees_payload = {"chart": {"result": [{"timestamp": ts_list, "indicators": {"quote": [{"close": [260.0, 265.2, 266.0, None]}]}}]}}

    def handler(req):
        sym = str(req.url)
        if "%5ENSEI" in sym or "^NSEI" in sym:
            return httpx.Response(200, json=nsei_payload)
        return httpx.Response(200, json=bees_payload)

    check_time = datetime(2025, 1, 9, 5, 0, tzinfo=timezone.utc)  # 10:30 IST on Jan 09 (Jan 09 not completed yet)
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        assert collect_india_public(path, client, lambda: check_time)

    result = get_briefing(Response())
    nifty_sessions = {m["symbol"]: m for m in result["markets"]}
    assert nifty_sessions["NIFTY 50"]["latest"]["session"] == "2025-01-07"
    assert nifty_sessions["NIFTY 50"]["latest"]["close"] == pytest.approx(24240.0)
    assert nifty_sessions["NIFTYBEES"]["latest"]["close"] == pytest.approx(265.2)
    assert result["etf_comparison"] is not None
    assert result["etf_comparison"]["from"] == "2025-01-06"
    assert result["etf_comparison"]["to"] == "2025-01-07"
    assert result["etf_comparison"]["index_pct"] == pytest.approx(1.0)
    assert result["etf_comparison"]["etf_pct"] == pytest.approx(2.0)
    assert result["etf_comparison"]["difference_pp"] == pytest.approx(1.0)


@pytest.mark.asyncio
async def test_market_briefing_http_refresh_and_replay_e2e(briefing_app, monkeypatch):
    from httpx import ASGITransport, AsyncClient
    from backend.app.main import app

    monkeypatch.setenv("APEX_BRIEFING_AUTO_REFRESH", "0")
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        empty_res = await client.get("/api/market-briefing")
        assert empty_res.status_code == 200
        assert {m["status"] for m in empty_res.json()["markets"]} == {"unavailable"}

        bad_res = await client.get("/api/market-briefing?as_of=2099-01-01T00:00:00Z")
        assert bad_res.status_code == 422

        import backend.app.market_briefing as mb
        async def fake_refresh(sqlite_path=None, use_postgres=False):
            import_packet(briefing_app, packet(), T0)
            return {"kraken": True, "india": True, "rbi": True}

        monkeypatch.setattr(mb, "_run_public_refresh", fake_refresh)
        ref = await client.post("/api/market-briefing/refresh")
        assert ref.status_code == 200
        body = ref.json()
        assert body["sources_updated"] == {"kraken": True, "india": True, "rbi": True}
        assert body["briefing"]["markets"][0]["latest"]["close"] == 101.0

        replay = await client.get("/api/market-briefing", params={"as_of": T0.isoformat()})
        assert replay.status_code == 200
        assert replay.json()["replay"] is True
        assert replay.json()["markets"][0]["latest"]["close"] == 101.0
