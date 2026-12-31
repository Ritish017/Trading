"""
Signal Intelligence Engine — Position Sizing Engine
=====================================================
Computes risk-based position sizing for qualified signals.

Methods supported:
1. FIXED_RISK  — Risk a fixed percentage of capital per trade (default)
2. PERCENTAGE  — Allocate fixed % of capital
3. FIXED_QTY   — Fixed number of shares (for manual override)

Risk-based sizing formula (method=FIXED_RISK):
  max_risk_amount = capital * (risk_per_trade_pct / 100)
  risk_per_share  = entry_price - stop_price (LONG) or stop_price - entry_price (SHORT)
  quantity        = floor(max_risk_amount / risk_per_share)
  capital_required = quantity * entry_price
  maximum_loss    = quantity * risk_per_share

Constraints:
- Quantity must be ≥ 1 share
- Capital required must be ≤ available capital
- For F&O, quantity must be rounded to lot_size multiples
- Maximum loss must be ≤ risk_per_trade_pct * capital
"""
import logging
import math
from typing import Any, Dict, Optional

from backend.app.signal_engine.models import (
    PositionSizing,
    SignalEngineConfig,
)

logger = logging.getLogger(__name__)


class PositionSizingEngine:
    """
    Risk-based position sizing for APEX signals.

    Invariants:
    - Never sizes a position that would lose more than risk_per_trade_pct of capital
    - Returns explicit PositionSizing with all components shown
    - Never returns negative quantity or capital
    """

    def compute(
        self,
        direction: str,
        entry_price: float,
        stop_price: float,
        config: SignalEngineConfig,
        lot_size: Optional[int] = None,
        available_capital: Optional[float] = None,
    ) -> Optional[PositionSizing]:
        """
        Compute position sizing for a signal.
        Returns PositionSizing or None if sizing cannot be computed.
        """
        capital = config.capital if available_capital is None else available_capital
        lot = 1 if lot_size is None else lot_size
        pct, exposure = config.risk_per_trade_pct, config.max_portfolio_exposure_pct
        if type(lot) is not int or lot < 1 or direction not in ("LONG", "SHORT"):
            return None
        if not all(isinstance(n, (int,float)) and math.isfinite(n) and n > 0
                   for n in (capital, entry_price, stop_price, pct, exposure)):
            return None
        distance = (entry_price-stop_price) * (1 if direction=="LONG" else -1)
        if distance <= 0 or exposure > 100 or pct > 100:
            return None
        # Paper model only. Reserve 20 bps for friction and 10 bps for gaps.
        risk_per_share = distance + entry_price * 0.003
        pct = min(pct, 0.25)
        max_risk_amount = capital * pct / 100
        limit = capital * min(0.10, exposure / 300)
        raw = min(max_risk_amount / risk_per_share, limit / entry_price)
        if not math.isfinite(raw):
            return None
        quantity = math.floor(raw / lot) * lot
        capital_required = quantity * entry_price
        maximum_loss = quantity * risk_per_share
        if not quantity or maximum_loss > max_risk_amount or capital_required > limit:
            return None
        sizing_notes = "Paper estimate includes 30 bps reserve. Actual losses may exceed it."

        return PositionSizing(
            method="FIXED_RISK",
            capital=round(capital, 2),
            risk_per_trade_pct=pct,
            max_risk_amount=round(max_risk_amount, 2),
            entry_price=round(entry_price, 2),
            stop_price=round(stop_price, 2),
            risk_per_share=round(risk_per_share, 2),
            quantity=quantity,
            capital_required=capital_required,
            maximum_loss=maximum_loss,
            sizing_notes=sizing_notes,
            lot_size=lot_size,
        )


# Module-level singleton
position_sizing_engine = PositionSizingEngine()
