"""Public USD spot candles. No keys, accounts, or order operations."""
import asyncio
import math
import time
import httpx
from fastapi import APIRouter, Response

router = APIRouter()
PAIRS = {"BTC": "XBTUSD", "ETH": "ETHUSD", "SOL": "SOLUSD"}


def parse(payload, now):
    if payload.get("error"):
        raise ValueError("Exchange error")
    rows, = [v for k, v in payload["result"].items() if k != "last"]
    candles = []
    for row in rows[-98:]:
        t = int(row[0])
        o, h, l, c = map(float, row[1:5])
        if not all(math.isfinite(n) and n > 0 for n in (o,h,l,c)) or not l <= min(o,c) <= max(o,c) <= h:
            raise ValueError("Invalid OHLC")
        if t % 900 or (candles and t != candles[-1]["time"] + 900):
            raise ValueError("Discontinuous bars")
        candles.append(dict(time=t,open=o,high=h,low=l,close=c))
    # The final row is in progress. Compare closes exactly 24 hours apart.
    if len(candles) < 98 or not 0 <= now - candles[-1]["time"] < 900:
        raise ValueError("Stale or incomplete history")
    last, start = candles[-2], candles[-98]
    return dict(source="Kraken", price=last["close"], asof=last["time"]+900,
                change=100*(last["close"]/start["close"]-1), bars=candles[-97:-1])


@router.get("/api/research/crypto-spot")
async def snapshots(response: Response):
    response.headers["Cache-Control"] = "public, max-age=15, s-maxage=60"
    async with httpx.AsyncClient(timeout=7) as client:
        async def fetch(pair):
            try:
                r = await client.get("https://api.kraken.com/0/public/OHLC",
                                     params={"pair":pair, "interval":15})
                r.raise_for_status()
                return parse(r.json(), time.time())
            except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError, OverflowError):
                return {"status":"UNAVAILABLE"}
        return dict(zip(PAIRS, await asyncio.gather(*(fetch(p) for p in PAIRS.values()))))
