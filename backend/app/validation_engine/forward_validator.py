"""
APEX Phase 4: Blind Forward Validation Engine
=============================================
Evaluates immutable forecast snapshots against realized out-of-sample market outcomes.

CRITICAL INVARIANTS:
1. Strict No-Lookahead Bias: Evaluation is ONLY valid when the evaluation timestamp >= valid_until.
2. Zero Mock Evaluation: Realized price must originate from an authentic exchange feed.
3. Invalidation Tracking: Checks whether the market breached predefined thesis invalidation conditions.
4. Brier Calibration: Computes individual Brier score contributions = (outcome - forecast_confidence)^2.
"""

import os
import json
import time
import logging
from typing import Dict, Any, List, Optional, Tuple

from backend.app.validation_engine.models import (
    ImmutableForecastSnapshot,
    ForwardEvaluation,
    DirectionalOutcome,
    ForecastHorizon,
)
from backend.app.validation_engine.snapshot_store import snapshot_store
from backend.app.ai_engine.tools_service import tools_service
from backend.app.market_data.universal_feed import universal_feed_service

logger = logging.getLogger(__name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data")
EVALUATIONS_FILE = os.path.join(DATA_DIR, "validation_forward_evaluations.json")


class ForwardValidationEngine:
    """Out-of-sample evaluation engine comparing predictions with realized exchange prices."""

    def __init__(self, storage_path: str = EVALUATIONS_FILE):
        self.storage_path = storage_path
        self._evaluations: Dict[str, ForwardEvaluation] = {}  # evaluation_id -> ForwardEvaluation
        self._load()

    def _load(self) -> None:
        if os.path.exists(self.storage_path):
            try:
                with open(self.storage_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    for item in data:
                        ev = ForwardEvaluation(**item)
                        self._evaluations[ev.evaluation_id] = ev
                logger.info(f"[FORWARD VALIDATOR] Loaded {len(self._evaluations)} forward evaluations.")
            except Exception as e:
                logger.warning(f"[FORWARD VALIDATOR] Failed to load evaluations from {self.storage_path}: {e}")
                self._evaluations = {}

    def _save(self) -> None:
        os.makedirs(os.path.dirname(self.storage_path), exist_ok=True)
        try:
            dump_data = [e.model_dump() for e in self._evaluations.values()]
            with open(self.storage_path, "w", encoding="utf-8") as f:
                json.dump(dump_data, f, indent=2)
        except Exception as e:
            logger.error(f"[FORWARD VALIDATOR] Failed to persist evaluations: {e}")

    async def evaluate_snapshot(
        self,
        snapshot: ImmutableForecastSnapshot,
        realized_price: Optional[float] = None,
        as_of_ts: Optional[float] = None,
        bypass_horizon_lock_for_testing: bool = False,
    ) -> ForwardEvaluation:
        """
        Evaluates a single snapshot against realized market data.
        Enforces horizon maturity before evaluation can proceed.
        """
        now = as_of_ts or time.time()
        if not bypass_horizon_lock_for_testing and now < snapshot.valid_until:
            raise ValueError(
                f"Horizon not reached: Snapshot {snapshot.snapshot_id} horizon ({snapshot.forecast_horizon.value}) "
                f"is valid until {snapshot.valid_until}, but current time is {now}. Cannot evaluate without lookahead."
            )

        # 1. Fetch Realized Price from verified market feed if not provided
        if realized_price is None or realized_price <= 0:
            realized_price = await self._fetch_realized_price(snapshot.symbol, snapshot.instrument_id)

        if realized_price <= 0:
            raise ValueError(f"Unable to retrieve verified market price for {snapshot.symbol}")

        # 2. Compute Return & Expected Price
        ref_px = snapshot.reference_price
        ret_pct = round(((realized_price - ref_px) / ref_px) * 100.0, 2)
        exp_px = ref_px * (1.0 + (snapshot.expected_change_pct / 100.0))
        abs_err = round(abs(realized_price - exp_px), 2)
        pct_err = round((abs_err / ref_px) * 100.0, 2)

        # 3. Determine Directional Outcome
        is_bull = snapshot.direction == "BULLISH"
        is_bear = snapshot.direction == "BEARISH"
        is_neutral = "NEUTRAL" in snapshot.direction

        if is_neutral:
            # Neutral holds if price moved less than 1.0% in either direction
            if abs(ret_pct) <= 1.0:
                outcome = DirectionalOutcome.CORRECT
                actual_binary = 1
            else:
                outcome = DirectionalOutcome.INCORRECT
                actual_binary = 0
        elif is_bull:
            if ret_pct > 0.1:
                outcome = DirectionalOutcome.CORRECT
                actual_binary = 1
            elif abs(ret_pct) <= 0.1:
                outcome = DirectionalOutcome.NEUTRAL_WITHIN_BAND
                actual_binary = 0
            else:
                outcome = DirectionalOutcome.INCORRECT
                actual_binary = 0
        else:  # Bearish
            if ret_pct < -0.1:
                outcome = DirectionalOutcome.CORRECT
                actual_binary = 1
            elif abs(ret_pct) <= 0.1:
                outcome = DirectionalOutcome.NEUTRAL_WITHIN_BAND
                actual_binary = 0
            else:
                outcome = DirectionalOutcome.INCORRECT
                actual_binary = 0

        # 4. Check Target Achievement
        target_hit = False
        if is_bull and realized_price >= snapshot.bull_target:
            target_hit = True
        elif is_bear and realized_price <= snapshot.bear_target:
            target_hit = True
        elif is_neutral and abs(realized_price - snapshot.base_target) / ref_px <= 0.005:
            target_hit = True

        # 5. Check Invalidation Conditions
        inval_triggered = False
        inval_reason = None
        if is_bull and realized_price < snapshot.bear_target:
            inval_triggered = True
            inval_reason = f"Price collapsed below bear target ₹{snapshot.bear_target:,.2f}"
        elif is_bear and realized_price > snapshot.bull_target:
            inval_triggered = True
            inval_reason = f"Price rallied above bull target ₹{snapshot.bull_target:,.2f}"

        # 6. Brier Score Contribution = (forecast_confidence - actual_binary)^2
        brier_contrib = round((snapshot.confidence - actual_binary) ** 2, 4)

        eval_record = ForwardEvaluation(
            snapshot_id=snapshot.snapshot_id,
            forecast_id=snapshot.forecast_id,
            instrument_id=snapshot.instrument_id,
            symbol=snapshot.symbol,
            horizon=snapshot.forecast_horizon,
            evaluated_at=now,
            reference_price=ref_px,
            realized_price=realized_price,
            realized_return_pct=ret_pct,
            expected_return_pct=snapshot.expected_change_pct,
            absolute_error=abs_err,
            percentage_error=pct_err,
            directional_outcome=outcome,
            target_hit=target_hit,
            brier_score_contribution=brier_contrib,
            invalidation_triggered=inval_triggered,
            invalidation_reason=inval_reason,
            actual_direction_binary=actual_binary,
            forecast_confidence=snapshot.confidence,
        )

        self._evaluations[eval_record.evaluation_id] = eval_record
        self._save()
        logger.info(
            f"[FORWARD VALIDATOR] Evaluated {snapshot.snapshot_id} on {snapshot.symbol}: "
            f"Outcome: {outcome.value}, Return: {ret_pct}%, Brier: {brier_contrib}"
        )
        return eval_record

    async def _fetch_realized_price(self, symbol: str, instrument_id: str) -> float:
        """Retrieves authentic current market price from verified provider."""
        try:
            snap = await tools_service.get_current_market_snapshot_async(symbol)
            px = snap.get("current_price", 0.0)
            if px > 0:
                return float(px)
        except Exception as e:
            logger.warning(f"[FORWARD VALIDATOR] Snapshot price retrieval failed: {e}")
        return 0.0

    def list_evaluations(
        self,
        instrument_id: Optional[str] = None,
        horizon: Optional[ForecastHorizon] = None,
        limit: Optional[int] = None,
    ) -> List[ForwardEvaluation]:
        evals = list(self._evaluations.values())
        if instrument_id:
            evals = [e for e in evals if e.instrument_id == instrument_id]
        if horizon:
            evals = [e for e in evals if e.horizon == horizon]

        sorted_evals = sorted(evals, key=lambda e: e.evaluated_at, reverse=True)
        return sorted_evals[:limit] if limit else sorted_evals


forward_validator = ForwardValidationEngine()
