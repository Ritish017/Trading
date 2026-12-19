"""Single-expiry, cash-settled index option scenarios. No broker actions."""
from typing import Literal
from datetime import date
import math
import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from .vibe_payoff import OptionLeg, expiry_payoff


class Inputs(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Leg(Inputs):
    option_type: Literal["call", "put"]
    strike: float = Field(gt=0, le=1e7)
    qty: int = Field(ge=-100, le=100, multiple_of=1)
    premium: float = Field(gt=0, le=1e7)


class Scenario(Inputs):
    expiry: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    spot: float = Field(gt=0, le=1e7)
    multiplier: int = Field(ge=1, le=100000)
    fee_bps: float = Field(ge=0, le=10000)
    legs: list[Leg] = Field(min_length=1, max_length=8)


def analyze(s: Scenario) -> dict:
    date.fromisoformat(s.expiry)
    legs = [OptionLeg(**l.model_dump()) for l in s.legs]
    strikes = [l.strike for l in legs]
    low = min(s.spot, *strikes) * .96
    high = max(s.spot, *strikes) * 1.04
    def solve(grid):
        return expiry_payoff(legs, grid, entry_spot=s.spot, time_to_expiry=0,
                             commission_rate=s.fee_bps / 10000, multiplier=s.multiplier)
    summary = solve(np.array([s.spot]))
    roots = summary.breakevens
    grid = np.unique([*np.linspace(low, high, 121), *strikes, s.spot,
                      *(x for x in roots if low <= x <= high)])
    r = solve(grid)
    def money(x):
        return round(float(x), 4) if math.isfinite(x) else None
    return dict(mode="RESEARCH_ONLY", live_allowed=False, expiry=s.expiry,
                entry_cost=money(r.entry_cost), fees=money(r.entry_commission),
                best=money(r.max_profit), worst=money(r.max_loss),
                unbounded_loss=bool(r.loss_unbounded), unbounded_gain=bool(r.profit_unbounded),
                breakevens=roots, flat_intervals=r.breakeven_intervals,
                curve=[[float(x), money(y)] for x, y in zip(grid, r.payoff)])
