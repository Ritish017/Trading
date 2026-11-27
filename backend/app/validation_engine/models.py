"""
APEX Phase 4: Out-of-Sample Forecast Validation & Paper Trading Models
======================================================================
Defines canonical, immutable contracts for:
1. Immutable Forecast Snapshots (with cryptographic SHA-256 fingerprint)
2. Blind Forward Evaluation Outcomes (1H, 4H, 1D, 3D, 5D horizons)
3. Simulated Paper Execution Ledger (itemized Indian statutory fees, slippage, P&L)
4. Quantitative Performance Analytics (Brier Score, MAE, RMSE, ECE calibration)
5. LLM Dialectical Reasoning Post-Mortem (Evidence utility, overconfidence delta)
6. Multi-Asset Exchange Session Calendars
"""

import hashlib
import json
import time
import uuid
from enum import Enum
from typing import Dict, Any, List, Optional, Tuple
from pydantic import BaseModel, Field, model_validator


class AssetClass(str, Enum):
    COMMODITY = "COMMODITY"
    EQUITY_INDEX = "EQUITY_INDEX"
    CURRENCY = "CURRENCY"
    CRYPTO = "CRYPTO"


class ForecastHorizon(str, Enum):
    ONE_HOUR = "1H"
    FOUR_HOUR = "4H"
    ONE_DAY = "1D"
    THREE_DAY = "3D"
    FIVE_DAY = "5D"


class DirectionalOutcome(str, Enum):
    CORRECT = "CORRECT"
    INCORRECT = "INCORRECT"
    NEUTRAL_WITHIN_BAND = "NEUTRAL_WITHIN_BAND"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class PaperTradeSide(str, Enum):
    LONG = "LONG"
    SHORT = "SHORT"


class PaperTradeStatus(str, Enum):
    OPEN = "OPEN"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


class ExitReason(str, Enum):
    TARGET_HIT = "TARGET_HIT"
    STOP_LOSS_HIT = "STOP_LOSS_HIT"
    HORIZON_EXPIRY = "HORIZON_EXPIRY"
    INVALIDATION_BREACHED = "INVALIDATION_BREACHED"
    MANUAL_CLOSE = "MANUAL_CLOSE"


class DataFreshness(str, Enum):
    REALTIME_EXCHANGE = "REALTIME_EXCHANGE"
    INTERBANK_STREAM = "INTERBANK_STREAM"
    DELAYED_15MIN = "DELAYED_15MIN"
    POINT_IN_TIME_PERIODIC = "POINT_IN_TIME_PERIODIC"


class ImmutableForecastSnapshot(BaseModel):
    """
    Cryptographically sealed, append-only snapshot of a published market forecast.
    NEVER modified or overwritten once published.
    """
    snapshot_id: str = Field(default_factory=lambda: f"snap_{uuid.uuid4().hex[:12]}")
    forecast_id: str
    version: int = 1
    instrument_id: str
    symbol: str
    exchange: str
    asset_class: AssetClass
    contract_expiry: Optional[str] = None
    data_source: str
    feed_latency: DataFreshness = DataFreshness.REALTIME_EXCHANGE
    reference_price: float
    currency: str = "INR"
    unit: str = "UNIT"
    creation_timestamp: float = Field(default_factory=time.time)
    market_timestamp: float = Field(default_factory=time.time)
    forecast_horizon: ForecastHorizon = ForecastHorizon.ONE_DAY
    valid_until: float

    # Core predictions
    direction: str  # BULLISH, BEARISH, NEUTRAL_CONSOLIDATION
    confidence: float  # 0.0 to 1.0
    bullish_probability: float
    base_probability: float
    bearish_probability: float
    bull_target: float
    base_target: float
    bear_target: float
    expected_change_pct: float

    # Qualitative thesis & invalidations
    thesis_summary: str
    invalidation_conditions: List[str] = Field(default_factory=list)
    key_risks: List[str] = Field(default_factory=list)
    evidence_references: List[Dict[str, Any]] = Field(default_factory=list)

    # Cryptographic integrity fingerprint
    sha256_hash: str = ""

    @model_validator(mode="after")
    def compute_sha256_hash(self) -> "ImmutableForecastSnapshot":
        if not self.sha256_hash:
            canonical_repr = (
                f"{self.forecast_id}:{self.version}:{self.instrument_id}:{self.symbol}:"
                f"{self.reference_price}:{self.creation_timestamp}:{self.direction}:"
                f"{self.confidence}:{self.bullish_probability}:{self.base_probability}:"
                f"{self.bearish_probability}:{self.bull_target}:{self.base_target}:{self.bear_target}"
            )
            self.sha256_hash = hashlib.sha256(canonical_repr.encode("utf-8")).hexdigest()
        return self


class ForwardEvaluation(BaseModel):
    """
    Strict out-of-sample forward evaluation against realized exchange data.
    """
    evaluation_id: str = Field(default_factory=lambda: f"eval_{uuid.uuid4().hex[:12]}")
    snapshot_id: str
    forecast_id: str
    instrument_id: str
    symbol: str
    horizon: ForecastHorizon
    evaluated_at: float = Field(default_factory=time.time)
    reference_price: float
    realized_price: float
    realized_return_pct: float
    expected_return_pct: float
    absolute_error: float
    percentage_error: float
    directional_outcome: DirectionalOutcome
    target_hit: bool
    brier_score_contribution: float

    # Invalidation trigger monitoring
    invalidation_triggered: bool = False
    invalidation_reason: Optional[str] = None

    # Calibrated probabilities vs binary outcome
    actual_direction_binary: int  # 1 if aligned with forecast, 0 otherwise
    forecast_confidence: float


class IndianStatutoryCharges(BaseModel):
    """Itemized Indian statutory charges for transparent simulated friction auditing."""
    brokerage: float = 20.0  # Flat ₹20 or 0.05%
    stt_or_ctt: float = 0.0  # STT for Equity / CTT for Commodity
    exchange_turnover: float = 0.0  # 0.00345% NSE / 0.0026% MCX
    sebi_turnover_fee: float = 0.0  # ₹10 per crore (0.0001%)
    gst: float = 0.0  # 18% on (Brokerage + Exchange Turnover + SEBI)
    stamp_duty: float = 0.0  # 0.015% Delivery / 0.003% Intraday
    slippage_loss: float = 0.0  # Dynamic slippage based on ATR or tick size
    total_friction: float = 0.0


class PaperTradeRecord(BaseModel):
    """
    Execution record in the simulated paper trading ledger.
    Never connected to live market orders.
    """
    trade_id: str = Field(default_factory=lambda: f"pt_{uuid.uuid4().hex[:12]}")
    snapshot_id: str
    instrument_id: str
    symbol: str
    side: PaperTradeSide
    status: PaperTradeStatus = PaperTradeStatus.OPEN
    quantity: float
    entry_timestamp: float
    entry_price: float
    entry_slippage: float
    stop_loss: float
    target: float
    exit_timestamp: Optional[float] = None
    exit_price: Optional[float] = None
    exit_slippage: float = 0.0
    exit_reason: Optional[ExitReason] = None
    gross_pnl: float = 0.0
    charges: IndianStatutoryCharges = Field(default_factory=IndianStatutoryCharges)
    net_pnl: float = 0.0
    return_pct: float = 0.0
    holding_period_sec: float = 0.0


class PerformanceCalibrationMetrics(BaseModel):
    """
    Statistical performance and calibration analytics across evaluated predictions.
    """
    sample_size: int
    directional_accuracy_pct: Optional[float] = None
    mean_absolute_error_pct: Optional[float] = None
    root_mean_squared_error_pct: Optional[float] = None
    brier_score: Optional[float] = None  # Lower is better (0.0 = perfect calibration)
    expected_calibration_error: Optional[float] = None  # ECE
    win_rate_pct: Optional[float] = None
    profit_factor: Optional[float] = None
    sharpe_ratio: Optional[float] = None
    max_drawdown_pct: Optional[float] = None
    overconfidence_delta_pct: Optional[float] = None  # Avg Confidence - Directional Accuracy
    status: str = "INSUFFICIENT_DATA"  # INSUFFICIENT_DATA (<10), MIN_GATE_MET (>=10), ADEQUATE (>=30)


class ReasoningPostMortem(BaseModel):
    """Forensic review comparing LLM forecast thesis with realized price action."""
    audit_id: str = Field(default_factory=lambda: f"rpm_{uuid.uuid4().hex[:10]}")
    forecast_id: str
    instrument_id: str
    directional_result: DirectionalOutcome
    supporting_evidence_utility: List[Dict[str, Any]] = Field(default_factory=list)
    missed_catalysts: List[str] = Field(default_factory=list)
    failed_assumptions: List[str] = Field(default_factory=list)
    invalidation_respected: bool = True
    overconfidence_flag: bool = False
    lessons_learned: str = ""
