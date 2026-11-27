"""
APEX Phase 4 Unit & Integration Test Suite
==========================================
Verifies:
1. Forecast Snapshot Immutability & SHA-256 Cryptographic Fingerprint
2. Rejection of Legacy Synthetic Mock Forecasts
3. Multi-Asset Exchange Session Calendars (MCX, NSE, Crypto)
4. Strict No-Lookahead Forward Evaluation (1H, 4H, 1D, 3D, 5D)
5. Simulated Paper Trading Execution with Itemized Indian Frictions (STT, GST, SEBI, Slippage)
6. Dynamic Paper Portfolio Equity Curve & Max Drawdown
7. Statistical Analytics: Directional Accuracy, MAE, RMSE, Brier Score, and Calibration
8. Sample Size Gating (INSUFFICIENT_DATA when sample < 10)
9. LLM Dialectical Reasoning Post-Mortem & Overconfidence Flagging
10. Consecutive Session Tracking & Permanent Live Trading Lock
11. Independent Currency & Macro Provenance Verification
"""

import time
import pytest
from backend.app.ai_engine.apex_chief_reasoner import (
    MarketForecast,
    ScenarioDetail,
)
from backend.app.validation_engine.models import (
    ImmutableForecastSnapshot,
    ForwardEvaluation,
    DirectionalOutcome,
    ForecastHorizon,
    AssetClass,
    PaperTradeSide,
    PaperTradeStatus,
    ExitReason,
    DataFreshness,
)
from backend.app.validation_engine.session_calendar import session_calendar, SessionCalendar
from backend.app.validation_engine.snapshot_store import (
    SnapshotStore,
    ImmutableLedgerViolationError,
)
from backend.app.validation_engine.forward_validator import ForwardValidationEngine
from backend.app.validation_engine.paper_execution_engine import PaperExecutionEngine
from backend.app.validation_engine.analytics_engine import AnalyticsEngine
from backend.app.validation_engine.reasoning_evaluator import ReasoningEvaluator
from backend.app.validation_engine.session_tracker import ValidationGateKeeper
from backend.app.ai_engine.tools_service import tools_service


def _build_mock_forecast(
    symbol: str = "GOLD",
    curr_price: float = 138000.0,
    direction: str = "BULLISH",
    confidence: float = 0.75,
    is_legacy: bool = False,
) -> MarketForecast:
    """Helper fixture to create realistic MarketForecast instances."""
    return MarketForecast(
        forecast_id="fc_test_01",
        version=1,
        instrument_id=f"{symbol}_MCX" if symbol in ("GOLD", "SILVER") else symbol,
        symbol=symbol,
        current_price=curr_price,
        currency="INR",
        unit="10g" if "GOLD" in symbol else "UNIT",
        exchange="MCX" if symbol in ("GOLD", "SILVER") else "NSE",
        valid_until=time.time() + 86400.0,
        direction=direction,
        confidence=confidence,
        bullish_scenario=ScenarioDetail(
            probability=0.60 if direction == "BULLISH" else 0.20,
            price_target=round(curr_price * 1.03, 2),
            expected_change_pct=3.0,
            supporting_evidence=["Strong festive physical demand", "Positive MACD histogram"],
        ),
        base_scenario=ScenarioDetail(
            probability=0.25,
            price_target=curr_price,
            expected_change_pct=0.0,
            supporting_evidence=["Consolidation around 20-day moving average"],
        ),
        bearish_scenario=ScenarioDetail(
            probability=0.15 if direction == "BULLISH" else 0.55,
            price_target=round(curr_price * 0.97, 2),
            expected_change_pct=-3.0,
            supporting_evidence=["Dollar index firming", "Profit taking"],
        ),
        price_range={"lower": curr_price * 0.95, "upper": curr_price * 1.05},
        expected_change_percent=3.0 if direction == "BULLISH" else -3.0,
        volatility_assessment="MODERATE",
        self_challenge_critique="Fed rate pause could stall momentum.",
        invalidation_conditions=["Breakdown below ₹133,000"],
        key_risks=["Geopolitical de-escalation"],
        evidence_references=[
            {"source": "UPSTOX_EXCHANGE_GATEWAY", "statement": "LTP verified at ₹138,000"},
            {"source": "RBI_STATUTORY_BULLETIN", "statement": "Repo rate steady at 6.50%"},
        ],
        reasoning_summary="Technical breakout supported by macro stability.",
        is_synthetic_legacy=is_legacy,
    )


# ---------------------------------------------------------------------------
# 1. Snapshot Immutability & SHA-256 Fingerprint
# ---------------------------------------------------------------------------

def test_forecast_snapshot_immutability_and_sha256(tmp_path):
    store_file = str(tmp_path / "test_snapshots.json")
    store = SnapshotStore(storage_path=store_file)

    fc = _build_mock_forecast(symbol="GOLD", curr_price=138000.0)
    snap = store.create_snapshot_from_forecast(fc, horizon=ForecastHorizon.ONE_DAY)

    assert snap.snapshot_id.startswith("snap_")
    assert len(snap.sha256_hash) == 64
    assert snap.reference_price == 138000.0
    assert snap.direction == "BULLISH"
    assert snap.asset_class == AssetClass.COMMODITY

    # Invariant: Attempting to save the same snapshot again raises ImmutableLedgerViolationError
    with pytest.raises(ImmutableLedgerViolationError):
        store.save_snapshot(snap)


def test_quarantine_legacy_mock_prices_from_snapshots(tmp_path):
    store_file = str(tmp_path / "test_snapshots.json")
    store = SnapshotStore(storage_path=store_file)

    legacy_fc = _build_mock_forecast(symbol="GOLD", curr_price=78450.0, is_legacy=True)
    with pytest.raises(ValueError, match="Cannot snapshot legacy synthetic"):
        store.create_snapshot_from_forecast(legacy_fc)


# ---------------------------------------------------------------------------
# 2. Multi-Asset Session Calendars & Horizons
# ---------------------------------------------------------------------------

def test_multi_asset_session_calendar_and_horizons():
    # Asset Class Classification
    assert session_calendar.get_asset_class("GOLD_MCX", "GOLD") == AssetClass.COMMODITY
    assert session_calendar.get_asset_class("NIFTY50_NSE", "NIFTY50") == AssetClass.EQUITY_INDEX
    assert session_calendar.get_asset_class("USDINR_NSE", "USDINR=X") == AssetClass.CURRENCY
    assert session_calendar.get_asset_class("BTCUSD", "BTC-USD") == AssetClass.CRYPTO

    # Horizon calculation
    base_ts = 1795080000.0  # Epoch timestamp
    h1 = session_calendar.calculate_horizon_maturity_ts("GOLD_MCX", "GOLD", base_ts, ForecastHorizon.ONE_HOUR)
    assert h1 == base_ts + 3600.0

    h4 = session_calendar.calculate_horizon_maturity_ts("GOLD_MCX", "GOLD", base_ts, ForecastHorizon.FOUR_HOUR)
    assert h4 == base_ts + (4 * 3600.0)

    # Crypto 1D advances exactly 86400s
    h1d_crypto = session_calendar.calculate_horizon_maturity_ts("BTCUSD", "BTC-USD", base_ts, ForecastHorizon.ONE_DAY)
    assert h1d_crypto == base_ts + 86400.0


# ---------------------------------------------------------------------------
# 3. Blind Forward Validation Engine
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_forward_validation_no_lookahead_lock(tmp_path):
    store_file = str(tmp_path / "test_snapshots.json")
    eval_file = str(tmp_path / "test_evals.json")
    store = SnapshotStore(storage_path=store_file)
    validator = ForwardValidationEngine(storage_path=eval_file)

    fc = _build_mock_forecast(symbol="GOLD", curr_price=138000.0, direction="BULLISH", confidence=0.80)
    snap = store.create_snapshot_from_forecast(fc, horizon=ForecastHorizon.ONE_DAY)

    # 1. Attempting to evaluate BEFORE horizon reaches maturity raises lookahead error
    with pytest.raises(ValueError, match="Cannot evaluate without lookahead"):
        await validator.evaluate_snapshot(snap, realized_price=140000.0, as_of_ts=snap.creation_timestamp + 10.0)

    # 2. Evaluation with bypass for testing or at maturity
    eval_record = await validator.evaluate_snapshot(
        snap,
        realized_price=141000.0,
        bypass_horizon_lock_for_testing=True,
    )
    assert eval_record.directional_outcome == DirectionalOutcome.CORRECT
    assert eval_record.realized_return_pct > 0
    assert eval_record.actual_direction_binary == 1
    # Brier score contribution: (0.80 - 1.0)^2 = 0.04
    assert pytest.approx(eval_record.brier_score_contribution, rel=1e-2) == 0.04


# ---------------------------------------------------------------------------
# 4. Simulated Paper Trading & Itemized Frictions
# ---------------------------------------------------------------------------

def test_paper_trading_execution_and_indian_frictions(tmp_path):
    store_file = str(tmp_path / "test_snapshots.json")
    ledger_file = str(tmp_path / "test_ledger.json")
    store = SnapshotStore(storage_path=store_file)
    paper = PaperExecutionEngine(storage_path=ledger_file, initial_capital=1_000_000.0)

    fc = _build_mock_forecast(symbol="GOLD", curr_price=138000.0, direction="BULLISH")
    snap = store.create_snapshot_from_forecast(fc, horizon=ForecastHorizon.ONE_DAY)

    trade = paper.open_trade_from_snapshot(snap, risk_capital_pct=0.015)
    assert trade is not None
    assert trade.side == PaperTradeSide.LONG
    assert trade.status == PaperTradeStatus.OPEN
    assert trade.quantity > 0
    assert trade.entry_price > snap.reference_price  # Entry reflects slippage

    # Close trade at target
    closed = paper.close_trade(
        trade_id=trade.trade_id,
        exit_price=142140.0,
        exit_reason=ExitReason.TARGET_HIT,
        asset_class=AssetClass.COMMODITY,
    )
    assert closed.status == PaperTradeStatus.CLOSED
    assert closed.exit_price > 0
    assert closed.charges.total_friction > 0
    assert closed.charges.stt_or_ctt > 0
    assert closed.charges.gst > 0
    assert closed.charges.brokerage > 0
    assert closed.net_pnl == pytest.approx(closed.gross_pnl - closed.charges.total_friction, abs=0.05)


def test_paper_portfolio_equity_curve_and_drawdown(tmp_path):
    ledger_file = str(tmp_path / "test_ledger_eq.json")
    paper = PaperExecutionEngine(storage_path=ledger_file, initial_capital=100_000.0)

    # Calculate portfolio summary on initial ledger
    summary = paper.get_portfolio_summary()
    assert summary["initial_capital"] == 100_000.0
    assert summary["current_equity"] == 100_000.0
    assert summary["max_drawdown_pct"] == 0.0


# ---------------------------------------------------------------------------
# 5. Performance Analytics & Calibration
# ---------------------------------------------------------------------------

def test_quantitative_analytics_sample_size_gating():
    # When sample size < 10, metrics MUST return INSUFFICIENT_DATA
    metrics = AnalyticsEngine.compute_metrics(evaluations=[], min_sample_threshold=10)
    assert metrics.status == "INSUFFICIENT_DATA"
    assert metrics.directional_accuracy_pct is None
    assert metrics.brier_score is None

    # Synthesize 12 evaluations
    evals = []
    for i in range(12):
        evals.append(ForwardEvaluation(
            snapshot_id=f"snap_{i}",
            forecast_id=f"fc_{i}",
            instrument_id="GOLD_MCX",
            symbol="GOLD",
            horizon=ForecastHorizon.ONE_DAY,
            reference_price=138000.0,
            realized_price=140000.0 if i < 9 else 135000.0,
            realized_return_pct=1.45 if i < 9 else -2.17,
            expected_return_pct=2.0,
            absolute_error=1000.0,
            percentage_error=0.72,
            directional_outcome=DirectionalOutcome.CORRECT if i < 9 else DirectionalOutcome.INCORRECT,
            target_hit=(i < 6),
            brier_score_contribution=0.04 if i < 9 else 0.64,
            actual_direction_binary=1 if i < 9 else 0,
            forecast_confidence=0.80,
        ))

    metrics_adequate = AnalyticsEngine.compute_metrics(evaluations=evals, min_sample_threshold=10)
    assert metrics_adequate.status == "MIN_GATE_MET"
    assert metrics_adequate.directional_accuracy_pct == 75.0  # 9 / 12 = 75%
    assert metrics_adequate.brier_score is not None
    assert metrics_adequate.expected_calibration_error is not None
    assert metrics_adequate.overconfidence_delta_pct == pytest.approx(5.0, abs=0.1)  # 80% - 75% = 5%


# ---------------------------------------------------------------------------
# 6. LLM Dialectical Reasoning Post-Mortem
# ---------------------------------------------------------------------------

def test_llm_reasoning_evaluator_post_mortem(tmp_path):
    store_file = str(tmp_path / "test_snapshots.json")
    store = SnapshotStore(storage_path=store_file)
    fc = _build_mock_forecast(symbol="GOLD", curr_price=138000.0, direction="BULLISH", confidence=0.85)
    snap = store.create_snapshot_from_forecast(fc)

    # 1. Correct Outcome Evaluation
    correct_eval = ForwardEvaluation(
        snapshot_id=snap.snapshot_id,
        forecast_id=snap.forecast_id,
        instrument_id=snap.instrument_id,
        symbol=snap.symbol,
        horizon=ForecastHorizon.ONE_DAY,
        reference_price=138000.0,
        realized_price=141000.0,
        realized_return_pct=2.17,
        expected_return_pct=3.0,
        absolute_error=1140.0,
        percentage_error=0.82,
        directional_outcome=DirectionalOutcome.CORRECT,
        target_hit=True,
        brier_score_contribution=0.0225,
        actual_direction_binary=1,
        forecast_confidence=0.85,
    )
    pm_correct = ReasoningEvaluator.evaluate_reasoning(snap, correct_eval)
    assert pm_correct.directional_result == DirectionalOutcome.CORRECT
    assert pm_correct.overconfidence_flag is False

    # 2. Reversal Outcome Evaluation (Triggers Overconfidence Flag)
    reversal_eval = ForwardEvaluation(
        snapshot_id=snap.snapshot_id,
        forecast_id=snap.forecast_id,
        instrument_id=snap.instrument_id,
        symbol=snap.symbol,
        horizon=ForecastHorizon.ONE_DAY,
        reference_price=138000.0,
        realized_price=133000.0,
        realized_return_pct=-3.62,
        expected_return_pct=3.0,
        absolute_error=9140.0,
        percentage_error=6.62,
        directional_outcome=DirectionalOutcome.INCORRECT,
        target_hit=False,
        brier_score_contribution=0.7225,
        invalidation_triggered=True,
        invalidation_reason="Price collapsed below bear target",
        actual_direction_binary=0,
        forecast_confidence=0.85,
    )
    pm_reversal = ReasoningEvaluator.evaluate_reasoning(snap, reversal_eval)
    assert pm_reversal.directional_result == DirectionalOutcome.INCORRECT
    assert pm_reversal.overconfidence_flag is True
    assert any("Overconfidence violation" in f for f in pm_reversal.failed_assumptions)


# ---------------------------------------------------------------------------
# 7. Consecutive Session Tracking & Live Trading Lock
# ---------------------------------------------------------------------------

def test_validation_gate_keeper_5_sessions_and_live_lock(tmp_path):
    gate_file = str(tmp_path / "test_gate.json")
    gk = ValidationGateKeeper(storage_path=gate_file)

    status = gk.get_gate_status()
    # Invariant: live trading remains locked
    assert status["live_trading_locked"] is True
    assert status["required_consecutive_sessions"] == 5

    # Record 5 consecutive sessions
    for i in range(1, 6):
        gk.record_session(f"2026-11-{15 + i}")

    updated_status = gk.get_gate_status()
    assert updated_status["consecutive_sessions_tracked"] >= 5
    assert updated_status["session_gate_cleared"] is True
    # Even when cleared, live trading lock is preserved
    assert updated_status["live_trading_locked"] is True


# ---------------------------------------------------------------------------
# 8. Forensic Verification Challenges: USDINR & Macro
# ---------------------------------------------------------------------------

def test_forensic_currency_and_macro_verification():
    # 1. USDINR Currency Verification
    fx = tools_service.get_currency_data("USDINR")
    assert fx["status"] == "AVAILABLE"
    assert fx["exchange"] == "CCY/INTERBANK"
    assert fx["feed_latency"] == "INTERBANK_STREAM"
    assert "YAHOO_FINANCE_FX_STREAM" in fx["provider_reference"]
    assert fx["rate"] > 80.0

    # 2. RBI Statutory Indicators Verification
    macro = tools_service.get_economic_indicators("INDIA")
    assert macro["status"] == "AVAILABLE"
    assert macro["provenance"] == "RESERVE_BANK_OF_INDIA_OFFICIAL"
    assert macro["rbi_repo_rate"] == 6.50
    assert macro["cpi_inflation_pct"] == 5.49
    assert macro["publication_date"] == "2024-10-09"
    assert macro["as_of_date"] == "2024-10-09"
    assert macro["is_point_in_time"] is True
    assert macro["feed_latency"] == "POINT_IN_TIME_PERIODIC"
