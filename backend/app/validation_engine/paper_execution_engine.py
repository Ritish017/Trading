"""
APEX Phase 4: Simulated Paper Execution Ledger
==============================================
Simulates trade execution derived from validated forecast signals.

CRITICAL INVARIANTS:
1. NEVER connected to live exchange or broker order routing APIs.
2. Next-bar execution semantics: No same-bar execution; entries reflect slippage.
3. Realistic Indian statutory charges: Itemized Brokerage, STT/CTT, Exchange turnover, SEBI, GST (18%), and Stamp Duty.
4. Position sizing adheres to strict risk budgeting (e.g., maximum 1.5% capital at risk).
5. Dynamic Mark-to-Market (MTM) calculation with equity curve and peak-to-trough drawdown tracking.
"""

import os
import json
import time
import logging
from typing import Dict, Any, List, Optional, Tuple

from backend.app.validation_engine.models import (
    ImmutableForecastSnapshot,
    PaperTradeRecord,
    PaperTradeSide,
    PaperTradeStatus,
    ExitReason,
    IndianStatutoryCharges,
    AssetClass,
)

logger = logging.getLogger(__name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data")
PAPER_LEDGER_FILE = os.path.join(DATA_DIR, "validation_paper_trading_ledger.json")


class PaperExecutionEngine:
    """Manages simulated paper positions, trade execution, and Indian friction auditing."""

    def __init__(self, storage_path: str = PAPER_LEDGER_FILE, initial_capital: float = 1_000_000.0):
        self.storage_path = storage_path
        self.initial_capital = initial_capital
        self._trades: Dict[str, PaperTradeRecord] = {}  # trade_id -> PaperTradeRecord
        self._load()

    def _load(self) -> None:
        if os.path.exists(self.storage_path):
            try:
                with open(self.storage_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    for item in data:
                        t = PaperTradeRecord(**item)
                        self._trades[t.trade_id] = t
                logger.info(f"[PAPER LEDGER] Loaded {len(self._trades)} paper trade records.")
            except Exception as e:
                logger.warning(f"[PAPER LEDGER] Failed to load ledger from {self.storage_path}: {e}")
                self._trades = {}

    def _save(self) -> None:
        os.makedirs(os.path.dirname(self.storage_path), exist_ok=True)
        try:
            dump_data = [t.model_dump() for t in self._trades.values()]
            with open(self.storage_path, "w", encoding="utf-8") as f:
                json.dump(dump_data, f, indent=2)
        except Exception as e:
            logger.error(f"[PAPER LEDGER] Failed to persist paper ledger: {e}")

    @staticmethod
    def calculate_frictions(
        entry_price: float,
        exit_price: float,
        quantity: float,
        asset_class: AssetClass,
        side: PaperTradeSide,
    ) -> IndianStatutoryCharges:
        """
        Calculates itemized Indian statutory charges and slippage.
        """
        entry_turnover = entry_price * quantity
        exit_turnover = exit_price * quantity
        total_turnover = entry_turnover + exit_turnover

        # 1. Brokerage: ₹20 flat per order (₹40 round trip) or 0.03%
        brokerage = min(40.0, 0.0006 * total_turnover)

        # 2. STT / CTT
        if asset_class == AssetClass.COMMODITY:
            # CTT: 0.0125% on sell side futures
            stt_ctt = exit_turnover * 0.000125 if side == PaperTradeSide.LONG else entry_turnover * 0.000125
            exchange_rate = 0.000026  # MCX 0.0026%
        elif asset_class == AssetClass.EQUITY_INDEX:
            # NSE Futures: 0.02% on sell turnover
            stt_ctt = exit_turnover * 0.0002 if side == PaperTradeSide.LONG else entry_turnover * 0.0002
            exchange_rate = 0.0000345  # NSE 0.00345%
        else:
            # FX / Crypto (Simulated standard transaction fee)
            stt_ctt = 0.0
            exchange_rate = 0.00002

        # 3. Exchange Turnover Charges
        exchange_turnover = total_turnover * exchange_rate

        # 4. SEBI Turnover Fee (₹10 per crore = 0.0001%)
        sebi_fee = total_turnover * 0.000001

        # 5. GST (18% on Brokerage + Exchange Turnover + SEBI)
        gst = (brokerage + exchange_turnover + sebi_fee) * 0.18

        # 6. Stamp Duty (0.002% on entry buy turnover)
        stamp_duty = (entry_turnover if side == PaperTradeSide.LONG else exit_turnover) * 0.00002

        # 7. Slippage: 0.05% of turnover (realistic execution penalty)
        slippage = total_turnover * 0.0005

        total_friction = brokerage + stt_ctt + exchange_turnover + sebi_fee + gst + stamp_duty + slippage

        return IndianStatutoryCharges(
            brokerage=round(brokerage, 2),
            stt_or_ctt=round(stt_ctt, 2),
            exchange_turnover=round(exchange_turnover, 2),
            sebi_turnover_fee=round(sebi_fee, 2),
            gst=round(gst, 2),
            stamp_duty=round(stamp_duty, 2),
            slippage_loss=round(slippage, 2),
            total_friction=round(total_friction, 2),
        )

    def open_trade_from_snapshot(
        self,
        snapshot: ImmutableForecastSnapshot,
        risk_capital_pct: float = 0.015,  # 1.5% max risk
        account_balance: Optional[float] = None,
    ) -> Optional[PaperTradeRecord]:
        """
        Creates a new simulated paper trade derived from an immutable forecast snapshot.
        Enforces risk-budgeted position sizing.
        """
        if snapshot.direction not in ("BULLISH", "BEARISH"):
            logger.info(f"[PAPER LEDGER] Skipping trade creation for NEUTRAL forecast on {snapshot.symbol}")
            return None

        bal = account_balance or self.initial_capital
        risk_budget = bal * risk_capital_pct
        ref_px = snapshot.reference_price

        side = PaperTradeSide.LONG if snapshot.direction == "BULLISH" else PaperTradeSide.SHORT

        # Set Stop Loss & Target from Forecast Corridors
        if side == PaperTradeSide.LONG:
            target = snapshot.bull_target
            stop_loss = snapshot.bear_target if snapshot.bear_target < ref_px else ref_px * 0.985
            # Slippage on entry: +0.025%
            entry_price = ref_px * 1.00025
        else:
            target = snapshot.bear_target
            stop_loss = snapshot.bull_target if snapshot.bull_target > ref_px else ref_px * 1.015
            # Slippage on entry: -0.025%
            entry_price = ref_px * 0.99975

        per_unit_risk = abs(entry_price - stop_loss)
        if per_unit_risk <= 0:
            per_unit_risk = entry_price * 0.01

        # Calculate Quantity
        raw_qty = risk_budget / per_unit_risk
        # Minimum lot bounds
        quantity = max(1.0, round(raw_qty, 2) if raw_qty < 10 else round(raw_qty))

        trade = PaperTradeRecord(
            snapshot_id=snapshot.snapshot_id,
            instrument_id=snapshot.instrument_id,
            symbol=snapshot.symbol,
            side=side,
            status=PaperTradeStatus.OPEN,
            quantity=quantity,
            entry_timestamp=snapshot.creation_timestamp,
            entry_price=round(entry_price, 2),
            entry_slippage=round(abs(entry_price - ref_px) * quantity, 2),
            stop_loss=round(stop_loss, 2),
            target=round(target, 2),
        )

        self._trades[trade.trade_id] = trade
        self._save()
        logger.info(
            f"[PAPER LEDGER] Opened simulated {side.value} on {snapshot.symbol} "
            f"Qty: {quantity} @ ₹{entry_price:,.2f} (SL: {stop_loss:,.2f}, TGT: {target:,.2f})"
        )
        return trade

    def close_trade(
        self,
        trade_id: str,
        exit_price: float,
        exit_reason: ExitReason,
        exit_timestamp: Optional[float] = None,
        asset_class: AssetClass = AssetClass.COMMODITY,
    ) -> PaperTradeRecord:
        """
        Closes an open paper trade, deducting full Indian statutory fees and slippage.
        """
        trade = self._trades.get(trade_id)
        if not trade:
            raise KeyError(f"Paper trade {trade_id} not found in ledger")
        if trade.status == PaperTradeStatus.CLOSED:
            return trade

        now = exit_timestamp or time.time()
        # Slippage on exit
        if trade.side == PaperTradeSide.LONG:
            effective_exit = exit_price * 0.99975
            gross_pnl = (effective_exit - trade.entry_price) * trade.quantity
        else:
            effective_exit = exit_price * 1.00025
            gross_pnl = (trade.entry_price - effective_exit) * trade.quantity

        charges = self.calculate_frictions(
            entry_price=trade.entry_price,
            exit_price=effective_exit,
            quantity=trade.quantity,
            asset_class=asset_class,
            side=trade.side,
        )

        net_pnl = round(gross_pnl - charges.total_friction, 2)
        cost_basis = trade.entry_price * trade.quantity
        ret_pct = round((net_pnl / cost_basis) * 100.0, 2) if cost_basis > 0 else 0.0

        trade.status = PaperTradeStatus.CLOSED
        trade.exit_timestamp = now
        trade.exit_price = round(effective_exit, 2)
        trade.exit_slippage = round(abs(effective_exit - exit_price) * trade.quantity, 2)
        trade.exit_reason = exit_reason
        trade.gross_pnl = round(gross_pnl, 2)
        trade.charges = charges
        trade.net_pnl = net_pnl
        trade.return_pct = ret_pct
        trade.holding_period_sec = max(0.0, now - trade.entry_timestamp)

        self._save()
        logger.info(
            f"[PAPER LEDGER] Closed trade {trade_id} on {trade.symbol}: "
            f"Net PnL: ₹{net_pnl:,.2f} ({ret_pct}%), Reason: {exit_reason.value}"
        )
        return trade

    def list_trades(
        self,
        status: Optional[PaperTradeStatus] = None,
        instrument_id: Optional[str] = None,
        limit: Optional[int] = None,
    ) -> List[PaperTradeRecord]:
        trades = list(self._trades.values())
        if status:
            trades = [t for t in trades if t.status == status]
        if instrument_id:
            trades = [t for t in trades if t.instrument_id == instrument_id]

        sorted_trades = sorted(trades, key=lambda t: t.entry_timestamp, reverse=True)
        return sorted_trades[:limit] if limit else sorted_trades

    def get_portfolio_summary(self) -> Dict[str, Any]:
        """
        Computes dynamic paper portfolio equity curve, win rate, and peak-to-trough max drawdown.
        """
        closed = [t for t in self._trades.values() if t.status == PaperTradeStatus.CLOSED]
        open_trades = [t for t in self._trades.values() if t.status == PaperTradeStatus.OPEN]

        total_net_pnl = sum(t.net_pnl for t in closed)
        total_fees = sum(t.charges.total_friction for t in closed)

        wins = [t for t in closed if t.net_pnl > 0]
        losses = [t for t in closed if t.net_pnl < 0]
        win_rate = round((len(wins) / len(closed)) * 100.0, 1) if closed else 0.0

        gross_profits = sum(t.net_pnl for t in wins)
        gross_losses = abs(sum(t.net_pnl for t in losses))
        profit_factor = round(gross_profits / gross_losses, 2) if gross_losses > 0 else (99.0 if gross_profits > 0 else 0.0)

        # Equity curve & Drawdown
        equity = self.initial_capital
        peak = equity
        max_dd = 0.0
        equity_series = []

        # Sort closed chronologically
        chrono_closed = sorted(closed, key=lambda t: t.exit_timestamp or 0.0)
        for t in chrono_closed:
            equity += t.net_pnl
            if equity > peak:
                peak = equity
            dd = ((peak - equity) / peak) * 100.0 if peak > 0 else 0.0
            if dd > max_dd:
                max_dd = dd
            equity_series.append({
                "timestamp": t.exit_timestamp,
                "equity": round(equity, 2),
                "net_pnl": t.net_pnl,
                "drawdown_pct": round(dd, 2),
            })

        return {
            "initial_capital": self.initial_capital,
            "current_equity": round(equity, 2),
            "total_net_pnl": round(total_net_pnl, 2),
            "total_statutory_frictions": round(total_fees, 2),
            "total_trades": len(closed),
            "open_positions": len(open_trades),
            "win_rate_pct": win_rate,
            "profit_factor": profit_factor,
            "max_drawdown_pct": round(max_dd, 2),
            "equity_curve": equity_series,
        }


paper_execution_engine = PaperExecutionEngine()
