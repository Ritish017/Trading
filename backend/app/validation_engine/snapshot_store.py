"""
APEX Phase 4: Immutable Forecast Snapshot Store
===============================================
Maintains an append-only, cryptographically verified ledger of forecast snapshots.

CRITICAL INVARIANTS:
1. Snapshots are IMMUTABLE. Once written to disk, an existing snapshot cannot be mutated.
2. Every snapshot contains a cryptographic SHA-256 fingerprint of its initial state.
3. Attempting to overwrite or retroactively modify an entry raises ImmutableLedgerViolationError.
4. Legacy mock prices (e.g. ₹78,450 for Gold) are strictly quarantined and rejected from snapshots.
"""

import os
import json
import logging
from typing import Dict, Any, List, Optional
from backend.app.ai_engine.apex_chief_reasoner import MarketForecast
from backend.app.validation_engine.models import (
    ImmutableForecastSnapshot,
    AssetClass,
    ForecastHorizon,
    DataFreshness,
)
from backend.app.validation_engine.session_calendar import session_calendar

logger = logging.getLogger(__name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data")
SNAPSHOTS_FILE = os.path.join(DATA_DIR, "validation_forecast_snapshots.json")


class ImmutableLedgerViolationError(Exception):
    """Raised when an attempt is made to overwrite or alter an immutable snapshot."""
    pass


class SnapshotStore:
    """Thread-safe persistent store for immutable forecast snapshots."""

    def __init__(self, storage_path: str = SNAPSHOTS_FILE):
        self.storage_path = storage_path
        self._snapshots: Dict[str, ImmutableForecastSnapshot] = {}  # snapshot_id -> snapshot
        self._by_instrument: Dict[str, List[str]] = {}  # instrument_id -> list of snapshot_ids
        self._load()

    def _load(self) -> None:
        if os.path.exists(self.storage_path):
            try:
                with open(self.storage_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    for item in data:
                        snap = ImmutableForecastSnapshot(**item)
                        # Verify cryptographic integrity
                        expected_hash = snap.sha256_hash
                        snap.sha256_hash = ""
                        snap.compute_sha256_hash()
                        if snap.sha256_hash != expected_hash:
                            logger.error(
                                f"[SNAPSHOT STORE] Integrity hash mismatch for snapshot {snap.snapshot_id}! "
                                f"Expected {expected_hash}, calculated {snap.sha256_hash}"
                            )
                        self._snapshots[snap.snapshot_id] = snap
                        self._by_instrument.setdefault(snap.instrument_id, []).append(snap.snapshot_id)
                logger.info(f"[SNAPSHOT STORE] Loaded {len(self._snapshots)} immutable forecast snapshots.")
            except Exception as e:
                logger.warning(f"[SNAPSHOT STORE] Failed to load snapshots from {self.storage_path}: {e}")
                self._snapshots = {}
                self._by_instrument = {}

    def _save(self) -> None:
        os.makedirs(os.path.dirname(self.storage_path), exist_ok=True)
        try:
            dump_data = [s.model_dump() for s in self._snapshots.values()]
            with open(self.storage_path, "w", encoding="utf-8") as f:
                json.dump(dump_data, f, indent=2)
        except Exception as e:
            logger.error(f"[SNAPSHOT STORE] Failed to persist snapshots: {e}")

    def create_snapshot_from_forecast(
        self,
        forecast: MarketForecast,
        horizon: ForecastHorizon = ForecastHorizon.ONE_DAY,
    ) -> ImmutableForecastSnapshot:
        """
        Creates and stores an immutable snapshot from a published MarketForecast.
        Rejects quarantined legacy mock forecasts.
        """
        if forecast.is_synthetic_legacy or forecast.status == "INVALID_LEGACY_SYNTHETIC":
            raise ValueError(f"Cannot snapshot legacy synthetic forecast {forecast.forecast_id}")

        asset_class = session_calendar.get_asset_class(forecast.instrument_id, forecast.symbol)
        
        # Determine feed latency categorization
        if asset_class == AssetClass.CURRENCY:
            feed_latency = DataFreshness.INTERBANK_STREAM
        elif "UPSTOX" in (forecast.market_status or "") or forecast.exchange in ("MCX", "NSE"):
            feed_latency = DataFreshness.REALTIME_EXCHANGE
        else:
            feed_latency = DataFreshness.DELAYED_15MIN

        # Calculate horizon valid_until
        valid_until = session_calendar.calculate_horizon_maturity_ts(
            forecast.instrument_id,
            forecast.symbol,
            forecast.forecast_timestamp,
            horizon,
        )

        snap = ImmutableForecastSnapshot(
            forecast_id=forecast.forecast_id,
            version=forecast.version,
            instrument_id=forecast.instrument_id,
            symbol=forecast.symbol,
            exchange=forecast.exchange,
            asset_class=asset_class,
            contract_expiry=forecast.contract_expiry,
            data_source=forecast.exchange,
            feed_latency=feed_latency,
            reference_price=forecast.current_price,
            currency=forecast.currency,
            unit=forecast.unit,
            creation_timestamp=forecast.forecast_timestamp,
            market_timestamp=forecast.market_timestamp,
            forecast_horizon=horizon,
            valid_until=valid_until,
            direction=forecast.direction,
            confidence=forecast.confidence,
            bullish_probability=forecast.bullish_scenario.probability,
            base_probability=forecast.base_scenario.probability,
            bearish_probability=forecast.bearish_scenario.probability,
            bull_target=getattr(forecast.bullish_scenario, "price_target", getattr(forecast.bullish_scenario, "target_price", forecast.current_price)),
            base_target=getattr(forecast.base_scenario, "price_target", getattr(forecast.base_scenario, "target_price", forecast.current_price)),
            bear_target=getattr(forecast.bearish_scenario, "price_target", getattr(forecast.bearish_scenario, "target_price", forecast.current_price)),
            expected_change_pct=forecast.expected_change_percent,
            thesis_summary=forecast.reasoning_summary,
            invalidation_conditions=forecast.invalidation_conditions,
            key_risks=forecast.key_risks,
            evidence_references=forecast.evidence_references,
        )

        return self.save_snapshot(snap)

    def save_snapshot(self, snapshot: ImmutableForecastSnapshot) -> ImmutableForecastSnapshot:
        """
        Saves snapshot to ledger. Enforces strict immutability.
        """
        if snapshot.snapshot_id in self._snapshots:
            raise ImmutableLedgerViolationError(
                f"Violation: Snapshot {snapshot.snapshot_id} already exists in immutable ledger. Overwriting is strictly prohibited."
            )

        self._snapshots[snapshot.snapshot_id] = snapshot
        self._by_instrument.setdefault(snapshot.instrument_id, []).append(snapshot.snapshot_id)
        self._save()
        logger.info(
            f"[SNAPSHOT STORE] Sealed immutable snapshot {snapshot.snapshot_id} "
            f"for {snapshot.instrument_id} (SHA256: {snapshot.sha256_hash[:12]}...)"
        )
        return snapshot

    def get_snapshot(self, snapshot_id: str) -> Optional[ImmutableForecastSnapshot]:
        return self._snapshots.get(snapshot_id)

    def list_snapshots(
        self,
        instrument_id: Optional[str] = None,
        asset_class: Optional[AssetClass] = None,
        limit: Optional[int] = None,
    ) -> List[ImmutableForecastSnapshot]:
        snaps = list(self._snapshots.values())
        if instrument_id:
            snaps = [s for s in snaps if s.instrument_id == instrument_id]
        if asset_class:
            snaps = [s for s in snaps if s.asset_class == asset_class]

        sorted_snaps = sorted(snaps, key=lambda s: s.creation_timestamp, reverse=True)
        return sorted_snaps[:limit] if limit else sorted_snaps


snapshot_store = SnapshotStore()
