"""Read-only exchange directories and single-instrument research snapshots."""
import asyncio
from .market_quality import book
import gzip
import json
import math
import re
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from typing import Literal

import httpx
from fastapi import APIRouter, Response, HTTPException

router = APIRouter()
KEY = re.compile(r"(NSE|BSE)_EQ\|IN[AEF][A-Z0-9]{9}")
cache = {}
locks = {}
IST = timezone(timedelta(hours=5, minutes=30))


def directory(rows, exchange):
    result = {}
    for item in rows:
        k = item.get("instrument_key", "")
        if not KEY.fullmatch(k) or not k.startswith(exchange + "_EQ|"):
            continue
        symbol = item.get("trading_symbol") or ""
        name = item.get("name") or symbol
        kind = item.get("instrument_type") or ""
        if not symbol:
            continue
        etf = "ETF" in (name+" "+kind).upper() or symbol.upper().endswith("BEES")
        result[k] = [k, name, exchange, symbol, "ETF" if etf else kind, str(item.get("exchange_token",""))]
    return sorted(result.values(), key=lambda x:x[3])


@router.get("/api/listings/{exchange}")
async def listings(exchange: Literal["NSE","BSE"], response: Response):
    async with locks.setdefault(exchange, asyncio.Lock()):
        if exchange not in cache or time.monotonic()-cache[exchange][0] > 14400:
            try:
                url = "https://assets.upstox.com/market-quote/instruments/exchange/"+exchange+".json.gz"
                async with httpx.AsyncClient(timeout=20) as client:
                    r = await client.get(url)
                    r.raise_for_status()
                data = gzip.decompress(r.content) if r.content[:2] == b'\x1f\x8b' else r.content
                values = directory(json.loads(data),exchange)
                if not values:
                    raise ValueError()
                cache[exchange] = (time.monotonic(), values)
            except Exception:
                raise HTTPException(503, "Exchange directory unavailable")
    response.headers["Cache-Control"] = "public, max-age=900, s-maxage=14400"
    return cache[exchange][1]


def epoch(value):
    dt = datetime.fromisoformat(value)
    return (dt if dt.tzinfo else dt.replace(tzinfo=IST)).timestamp()


def snapshot(payload, key):
    for v in payload["data"].values():
        if (v.get("instrument_token") or v.get("instrument_key")) != key:
            continue
        price = float(v["last_price"])
        ts = v.get("last_trade_time")
        if not ts: continue
        try:
            ts = float(ts)
            if ts > 1e11:
                ts /= 1000
        except ValueError:
            ts = epoch(ts)
        if not (0 < price < math.inf and 0 < ts <= time.time()):
            continue
        prev = price-float(v["net_change"]) if v.get("net_change") is not None else 0
        return dict(source="Upstox",book=book(v.get("depth")),price=price,asof=ts,change=(price/prev-1)*100 if prev>0 else None)
    return {}


@router.get("/api/listing-detail")
async def detail(key: str, response: Response):
    if not KEY.fullmatch(key):
        raise HTTPException(422,"Invalid equity key")
    from backend.app.config import settings
    token = (settings.get_upstox_token or "").strip().strip(chr(34)+chr(39)).removeprefix("Bearer ")
    if not token.strip():
        raise HTTPException(503,"Market data authentication unavailable")
    today = datetime.now(IST).date()
    code = quote(key,safe="")
    async with httpx.AsyncClient(base_url="https://api.upstox.com",timeout=9,
            headers={"Authorization":"Bearer "+token,"Accept":"application/json"}) as client:
        async def request(path):
            try:
                r = await client.get(path)
                r.raise_for_status()
                return r.json()
            except Exception:
                return {}
        data, past, session = await asyncio.gather(
            request("/v2/market-quote/quotes?instrument_key="+code),
            request(f"/v3/historical-candle/{code}/minutes/5/{today}/{today-timedelta(days=7)}"),
            request(f"/v3/historical-candle/intraday/{code}/minutes/5"))
    try:
        out = snapshot(data,key)
    except (KeyError,TypeError,ValueError,AttributeError):
        out = {}
    bars = {}
    for payload in (past,session):
        for row in (payload.get("data") or {}).get("candles",[]) or []:
            try:
                t = epoch(row[0])
                o,h,l,c = map(float,row[1:5])
                if 0 < l <= min(o,c) <= max(o,c) <= h < math.inf and t+300 <= time.time():
                    bars[t] = dict(time=t,open=o,high=h,low=l,close=c,source="UPSTOX")
            except (TypeError,ValueError,IndexError):
                continue
    out["bars"] = [bars[t] for t in sorted(bars)[-75:]]
    response.headers["Cache-Control"] = "public, max-age=15, s-maxage=30"
    return out
