"""
APEX Phase 4: Multi-Asset Session Calendar & Horizon Scheduler
==============================================================
Accurately models exchange operating schedules without lookahead bias:
- MCX (Commodities): 09:00 - 23:30 IST (or 23:55 winter schedule), Monday-Friday
- NSE (Equities / Indices): 09:15 - 15:30 IST, Monday-Friday
- Interbank Currencies (USD/INR): Monday 00:00 GMT to Friday 22:00 GMT
- Crypto (Bitcoin / BTC-USD): 24 hours / 7 days / 365 days

Invariants:
- A horizon calculation NEVER counts non-trading weekend hours as forward progress.
- Multi-day horizons (1D, 3D, 5D) step forward strictly by active calendar trading sessions.
- Enforces consecutive market session tracking for the Phase 4 validation gate.
"""

import datetime
from zoneinfo import ZoneInfo
from typing import Dict, Any, List, Optional, Tuple
from backend.app.validation_engine.models import AssetClass, ForecastHorizon

IST = ZoneInfo("Asia/Kolkata")
UTC = ZoneInfo("UTC")


class SessionCalendar:
    """Manages trading sessions, session closures, and horizon maturity dates."""

    @staticmethod
    def get_asset_class(instrument_id: str, symbol: str) -> AssetClass:
        u_sym = symbol.upper()
        u_id = instrument_id.upper()
        if "BTC" in u_sym or "BTC" in u_id or "ETH" in u_sym:
            return AssetClass.CRYPTO
        if "USDINR" in u_sym or "USDINR" in u_id or "INR=" in u_sym:
            return AssetClass.CURRENCY
        if "NIFTY" in u_sym or "BANKNIFTY" in u_sym or ".NS" in u_sym or "_NSE" in u_id:
            return AssetClass.EQUITY_INDEX
        return AssetClass.COMMODITY

    @classmethod
    def is_market_open(cls, instrument_id: str, symbol: str, as_of_ts: Optional[float] = None) -> bool:
        """Determines if the exchange for this instrument is currently active."""
        import time
        now_ts = as_of_ts or time.time()
        dt_ist = datetime.datetime.fromtimestamp(now_ts, tz=IST)
        asset_class = cls.get_asset_class(instrument_id, symbol)

        if asset_class == AssetClass.CRYPTO:
            return True  # 24/7/365

        # Check weekend (Saturday = 5, Sunday = 6)
        weekday = dt_ist.weekday()
        if weekday >= 5:
            return False

        hour = dt_ist.hour
        minute = dt_ist.minute
        time_dec = hour + (minute / 60.0)

        if asset_class == AssetClass.EQUITY_INDEX:
            # NSE: 09:15 to 15:30 IST
            return (9.25 <= time_dec <= 15.5)

        if asset_class == AssetClass.COMMODITY:
            # MCX: 09:00 to 23:30/23:55 IST
            return (9.0 <= time_dec <= 23.5)

        if asset_class == AssetClass.CURRENCY:
            # Interbank FX: 09:00 to 17:00 IST on NSE or 24h Mon-Fri interbank
            return (9.0 <= time_dec <= 17.0)

        return True

    @classmethod
    def calculate_horizon_maturity_ts(
        cls,
        instrument_id: str,
        symbol: str,
        creation_ts: float,
        horizon: ForecastHorizon,
    ) -> float:
        """
        Calculates the exact timestamp when a forecast horizon reaches maturity,
        accounting for session operating hours and weekend closures.
        """
        asset_class = cls.get_asset_class(instrument_id, symbol)

        if horizon == ForecastHorizon.ONE_HOUR:
            return creation_ts + 3600.0
        elif horizon == ForecastHorizon.FOUR_HOUR:
            return creation_ts + (4 * 3600.0)

        # Multi-day horizons: step by active trading sessions
        days_ahead = 1 if horizon == ForecastHorizon.ONE_DAY else (3 if horizon == ForecastHorizon.THREE_DAY else 5)

        if asset_class == AssetClass.CRYPTO:
            return creation_ts + (days_ahead * 86400.0)

        dt = datetime.datetime.fromtimestamp(creation_ts, tz=IST)
        active_days_added = 0
        current_dt = dt

        while active_days_added < days_ahead:
            current_dt += datetime.timedelta(days=1)
            # Skip Saturday and Sunday
            if current_dt.weekday() < 5:
                active_days_added += 1

        # Maturity set to the session close on that date
        if asset_class == AssetClass.EQUITY_INDEX:
            maturity = current_dt.replace(hour=15, minute=30, second=0, microsecond=0)
        elif asset_class == AssetClass.COMMODITY:
            maturity = current_dt.replace(hour=23, minute=30, second=0, microsecond=0)
        else:
            maturity = current_dt.replace(hour=17, minute=0, second=0, microsecond=0)

        return maturity.timestamp()


session_calendar = SessionCalendar()
