import asyncio
import json
from contextlib import closing

import httpx
import pandas as pd
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from backend.app.backtesting.event_driven import EventDrivenBacktester, StrategyHypothesis
from backend.app.crypto_paper_worker import completed_kraken_candles, observe, open_ledger, read_config
from backend.app.database.connection import Base
from backend.app.database.repositories.paper_repository import PaperRepository
from backend.app.paper_trading import ledger
from backend.app.paper_trading.engine import PaperOrderRequest


def simulate(close=100.0, gap=None, stop=1.0, target=1000):
    bars = pd.DataFrame([dict(open=100., high=100.1, low=99.9, close=100.,
                              buy_signal=i == 4, timestamp=i+100) for i in range(25)])
    bars.loc[5, ["high", "low", "close"]] = [1000., 99.4, close]
    if gap is not None:
        bars.loc[5, ["high", "low"]] = [100.1, 99.9]
        bars.loc[6, ["open", "high", "low", "close"]] = [gap, gap+0.1, gap-0.1, gap]
    return EventDrivenBacktester().run_backtest(
        bars, hypothesis=StrategyHypothesis("TEST", stop_atr_multiple=stop,
            target_atr_multiple=target, brokerage_per_trade=0, slippage_pct=0,
        ),
    )["trades"][0]


def test_stop_cannot_depend_on_later_close():
    for close in (100., 1000.):
        result = simulate(close=close)
        assert result["exit_reason"] == "STOP_LOSS"
        assert result["exit_price"] == 99.5


def test_stop_gap_and_ambiguous_intrabar():
    assert simulate(gap=90)["exit_price"] == 90
    assert simulate(target=1)["exit_reason"] == "STOP_LOSS"


def test_crypto_decision_survives_restart(tmp_path):
    path = tmp_path / "paper.sqlite"
    config = dict(capital_usd=1000, max_position_fraction=.1, fee_bps=10,
                  slippage_bps=10, validated_symbols=["BTC/USD"])
    bars = [(i*3600, 100.0) for i in range(21)]
    bars[-1] = (72000, 110.)
    with closing(open_ledger(path)) as db:
        assert observe(db, "BTC/USD", bars, 110, config, False) == "ABOVE_20_BAR_MEAN"
    with closing(open_ledger(path)) as db:
        assert observe(db, "BTC/USD", bars, 115, config, False) == "ALREADY_RECORDED"
        assert observe(db, "BTC/USD", bars[1:]+[(75600, 90.)], 90, config, True) == "BELOW_20_BAR_MEAN"
        assert db.execute("SELECT side FROM decisions ORDER BY bar_at").fetchall() == [("BUY",), ("SELL",)]


def test_crypto_feed_rejects_stale_data():
    rows = [[i*3600, 100, 100, 100, 100] for i in range(25)]
    packet = {"error": [], "result": {"XBTUSD": rows, "last": 24*3600}}
    assert completed_kraken_candles(packet, 24*3600)[-1][0] == 23*3600
    with pytest.raises(ValueError, match="Stale"):
        completed_kraken_candles(packet, 26*3600)


def test_crypto_requires_validation_evidence(tmp_path):
    path = tmp_path / "config.json"
    path.write_text(json.dumps(dict(capital_usd=1000, max_position_fraction=.1, fee_bps=40,
                                   slippage_bps=10, validated_symbols=["BTC/USD"])), encoding="utf-8")
    assert read_config(path)["validated_symbols"] == []
    row = dict(strategy="mean", lookback=20, cost_multiple=2, closed_trades=10,
               return_pct=1, drawdown_pct=5)
    (tmp_path / "validation-BTC-USD.json").write_text(json.dumps(dict(
        symbol="BTC/USD", source="Fixture", dataset_sha256="test",
        windows=[{"from": 2*i, "through": 2*i+1, "results": [row]} for i in range(3)],
    )), encoding="utf-8")
    assert read_config(path)["validated_symbols"] == ["BTC/USD"]


@pytest.mark.asyncio
async def test_durable_ledger_concurrency_and_failure(tmp_path, monkeypatch):
    db = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'orders.sqlite'}")
    async with db.begin() as tx:
        await tx.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(ledger, "AsyncSessionLocal", async_sessionmaker(db, expire_on_commit=False))
    order = PaperOrderRequest(symbol="TEST", quantity=3, productType="CNC", price=100, side="BUY",
                              idempotency_key="retry")
    try:
        first, retry = await asyncio.gather(
            ledger.place_durable_order(order, "A", 10000), ledger.place_durable_order(order, "A", 10000),
        )
        assert first["order_id"] == retry["order_id"]
        assert first.get("is_idempotent_replay") or retry.get("is_idempotent_replay")
        batch = await ledger.place_durable_orders(
            [order.model_copy(update={"idempotency_key":"batch-good"}),
             order.model_copy(update={"idempotency_key":"batch-bad","quantity":99999})], "C", 10000)
        assert batch[0]["status"] == "REJECTED"
        async with ledger.paper_account("C", 10000) as (_, _, engine):
            assert not engine.positions
        other = await ledger.place_durable_order(order, "B", 20000)
        assert other["order_id"] != first["order_id"]
        pos_id = first["position"]["id"]
        await ledger.close_durable_position(pos_id, 105, "A", 10000, close_quantity=1)
        async with ledger.paper_account("A", 10000) as (_, _, engine):
            assert engine.positions[pos_id]["quantity"] == 2
            assert len(engine.closed_trades) == 1
        with monkeypatch.context() as patch:
            async def fail(*args, **kwargs):
                raise RuntimeError("fixture persistence failure")
            patch.setattr(PaperRepository, "record_trade_execution_atomic", fail)
            with pytest.raises(RuntimeError, match="persistence"):
                await ledger.place_durable_order(order.model_copy(update={"idempotency_key":"second"}), "A", 10000)
        async with ledger.paper_account("A", 10000) as (_, _, engine):
            assert len(engine.positions) == 1
        async with ledger.paper_account("B", 20000) as (_, _, engine):
            assert engine.positions[other["position"]["id"]]["quantity"] == 3
    finally:
        await db.dispose()


@pytest.mark.asyncio
async def test_paper_order_http_commit_and_auth(tmp_path, monkeypatch):
    from backend.app import main
    db = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'api.sqlite'}")
    async with db.begin() as tx:
        await tx.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(ledger, "AsyncSessionLocal", async_sessionmaker(db, expire_on_commit=False))
    monkeypatch.setattr(main, "_initialized", True)
    monkeypatch.setattr(main.settings, "api_auth_token", "test-account-token")
    monkeypatch.setattr(main.trader_profile_mgr, "record_trade", lambda _: None)
    payload = {"symbol":"TEST", "quantity":1, "productType":"CNC", "price":100,
               "side":"BUY", "idempotency_key":"api-retry"}
    headers = {"X-API-Key":"test-account-token"}
    monkeypatch.setenv("APEX_PAPER_CONTROL_DIR", str(tmp_path))
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test") as client:
            assert (await client.post("/api/paper/order", json=payload)).status_code == 401
            assert (await client.post("/api/ai/strategy-hypothesis", json={"query":"test"})).status_code == 401
            assert (await client.get("/api/instabox/status")).status_code == 401
            control = await client.post("/api/paper/automation", json={"market":"crypto", "paused":True}, headers=headers)
            assert control.json()["crypto"] is True and (tmp_path / "pause-crypto").exists()
            control = await client.post("/api/paper/automation", json={"market":"crypto", "paused":False}, headers=headers)
            assert control.json()["crypto"] is False and not (tmp_path / "pause-crypto").exists()
            order = await client.post("/api/paper/order", json=payload, headers=headers)
            assert order.status_code == 200
            assert order.json()["status"] == "FILLED"
            portfolio = await client.get("/api/paper/positions", headers=headers)
            assert portfolio.json()["positions"][0]["id"] == order.json()["position"]["id"]
            async def unavailable(*args, **kwargs):
                raise RuntimeError("fixture storage failure")
            monkeypatch.setattr(PaperRepository, "record_trade_execution_atomic", unavailable)
            update = await client.post("/api/paper/order", json={**payload, "idempotency_key":"retry-2"}, headers=headers)
            assert update.status_code == 503
    finally:
        await db.dispose()
