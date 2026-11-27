"""A standalone public-data, long-only spot paper worker."""

import json
import logging
import math
import os
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import httpx

from backend.app.paper_trading.pause import paper_entries_paused

SYMBOLS = {"BTC/USD": "XBTUSD", "ETH/USD": "ETHUSD"}
INTERVAL = 3600
log = logging.getLogger(__name__)


def completed_kraken_candles(payload, now):
    if payload.get("error") or not isinstance(payload.get("result"), dict):
        raise ValueError("Kraken did not return OHLC data")
    streams = [value for key, value in payload["result"].items() if key != "last"]
    if len(streams) != 1 or len(streams[0]) < 22:
        raise ValueError("Insufficient Kraken candles")
    bars = [(int(row[0]), float(row[4])) for row in streams[0][:-1]]
    bars = bars[-21:]
    if any(not math.isfinite(price) or price <= 0 for _, price in bars):
        raise ValueError("Invalid candle price")
    if any(b[0] - a[0] != INTERVAL for a, b in zip(bars, bars[1:])):
        raise ValueError("Non-contiguous candles")
    age = now - (bars[-1][0] + INTERVAL)
    if not 0 <= age <= INTERVAL + 120:
        raise ValueError("Stale or incomplete candles")
    return bars


def observe(db, symbol, bars, quote, config, paused):
    """Commit at most one decision per symbol and completed bar, with its simulated fill."""
    if not math.isfinite(quote) or quote <= 0:
        raise ValueError("Invalid spot quote")
    bar_at, close = bars[-1]
    average = sum(price for _, price in bars[:-1]) / 20
    fee = config["fee_bps"] / 10000
    slip = config["slippage_bps"] / 10000
    budget = config["capital_usd"]
    with db:
        db.execute("BEGIN IMMEDIATE")
        last = db.execute("SELECT MAX(bar_at) FROM decisions WHERE symbol=?", (symbol,)).fetchone()[0]
        if last is not None and bar_at <= last:
            return "ALREADY_RECORDED"
        fills = db.execute(
            "SELECT side, quantity, cash_delta FROM decisions WHERE symbol=? AND quantity>0 ORDER BY bar_at",
            (symbol,),
        ).fetchall()
        quantity = sum(qty if side == "BUY" else -qty for side, qty, _ in fills)
        cash = budget + sum(delta for _, _, delta in fills)
        marked_equity = cash + quantity * quote
        previous_peak = db.execute("SELECT peak FROM equity_peaks WHERE symbol=?", (symbol,)).fetchone()
        peak = max(previous_peak[0] if previous_peak else budget, marked_equity)
        db.execute("INSERT INTO equity_peaks VALUES (?, ?) ON CONFLICT(symbol) DO UPDATE SET peak=excluded.peak",
                   (symbol, peak))
        halted = (peak - marked_equity) / peak >= config.get("max_drawdown_fraction", 0.10)
        side, price, qty, delta = "", None, 0.0, 0.0
        reason = "NO_SIGNAL"
        approved = symbol in config.get("validated_symbols", [])
        if quantity > 0 and close < average:
            side, price, qty, reason = "SELL", quote * (1 - slip), quantity, "BELOW_20_BAR_MEAN"
            delta = price * qty * (1 - fee)
        elif quantity <= 0 and close > average:
            reason = "PAUSED" if paused else "DRAWDOWN_LIMIT" if halted else "AWAITING_VALIDATION"
            if not paused and not halted and approved and cash > 0:
                side, price, reason = "BUY", quote * (1 + slip), "ABOVE_20_BAR_MEAN"
                allocation = min(budget * config["max_position_fraction"], cash)
                qty = allocation / (price * (1 + fee))
                delta = -allocation
        db.execute(
            "INSERT INTO decisions VALUES (?,?,?,?,?,?,?,?,?)",
            (symbol, bar_at, side, qty, price, delta, reason, close, average),
        )
        return reason


def open_ledger(path):
    db = sqlite3.connect(path, timeout=15)
    db.execute(
        """CREATE TABLE IF NOT EXISTS decisions (
        symbol TEXT, bar_at INTEGER, side TEXT, quantity REAL, price REAL, cash_delta REAL,
        reason TEXT, candle_close REAL, reference_mean REAL, PRIMARY KEY(symbol, bar_at)
        )"""
    )
    db.execute("CREATE TABLE IF NOT EXISTS equity_peaks (symbol TEXT PRIMARY KEY, peak REAL NOT NULL)")
    return db


def validated_symbols(path, requested):
    """Require both operator approval and measured, independent evaluation windows."""
    verified = []
    for symbol in requested:
        report_path = path.parent / ("validation-" + symbol.replace("/", "-") + ".json")
        try:
            packet = json.loads(report_path.read_text(encoding="utf-8"))
            if packet["symbol"] != symbol or not packet["source"].strip() or not packet["dataset_sha256"]:
                continue
            windows = packet["windows"]
            if len(windows) < 3 or any(b["from"] <= a["through"] for a, b in zip(windows, windows[1:])):
                continue
            rules = [next(row for row in window["results"] if
                          row["strategy"] == "mean" and row["lookback"] == 20 and row["cost_multiple"] == 2)
                     for window in windows]
            if (sum(row["closed_trades"] for row in rules) >= 30
                    and all(0 <= row["drawdown_pct"] <= 10 for row in rules)
                    and all(math.isfinite(row["return_pct"]) for row in rules)
                    and sum(row["return_pct"] for row in rules) > 0):
                verified.append(symbol)
        except (OSError, ValueError, TypeError, KeyError, StopIteration):
            log.warning("Crypto strategy validation evidence missing or invalid for %s", symbol)
    return verified


def read_config(path):
    config = json.loads(path.read_text(encoding="utf-8"))
    keys = {"capital_usd": (0, 1_000_000), "max_position_fraction": (0, 1),
            "fee_bps": (-1, 1000), "slippage_bps": (-1, 1000)}
    for key, (minimum, maximum) in keys.items():
        value = config[key]
        if type(value) not in (int, float) or not minimum < value <= maximum or value < 0:
            raise ValueError(f"Invalid {key}")
    drawdown = config.get("max_drawdown_fraction", 0.10)
    if type(drawdown) not in (int, float) or not 0 < drawdown <= 1:
        raise ValueError("Invalid max_drawdown_fraction")
    approved = config.get("validated_symbols", [])
    if not isinstance(approved, list) or any(symbol not in SYMBOLS for symbol in approved):
        raise ValueError("Invalid validated_symbols")
    config["validated_symbols"] = validated_symbols(path, approved)
    return config


def cycle(client, db, config, directory):
    statuses = {}
    for symbol, pair in SYMBOLS.items():
        try:
            response = client.get("/0/public/OHLC", params={"pair": pair, "interval": 60})
            response.raise_for_status()
            bars = completed_kraken_candles(response.json(), time.time())
            response = client.get("/0/public/Ticker", params={"pair": pair})
            response.raise_for_status()
            payload = response.json()
            if payload.get("error") or len(payload["result"]) != 1:
                raise ValueError("Kraken did not return a spot quote")
            quote = float(next(iter(payload["result"].values()))["c"][0])
            paused = paper_entries_paused("crypto", directory)
            statuses[symbol] = observe(db, symbol, bars, quote, config, paused)
        except (httpx.HTTPError, ValueError, KeyError, TypeError, sqlite3.Error):
            statuses[symbol] = "DEGRADED"
            log.exception("Crypto cycle failed for %s", symbol)
    path = directory / "heartbeat.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"updated_at": time.time(), "mode": "PAPER", "symbols": statuses}), encoding="utf-8")
    tmp.replace(path)
    return any(status != "DEGRADED" for status in statuses.values())


def main():
    if any(os.getenv(key, "").lower() in ("true", "1", "yes", "on")
           for key in ("REAL_TRADING_ENABLED", "LIVE_TRADING")):
        raise RuntimeError("Paper worker requires paper-only configuration")
    directory = Path(os.environ["APEX_CRYPTO_STATE_DIR"])
    directory.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO)
    delay = 60
    with closing(open_ledger(directory / "paper.sqlite3")) as db:
        with httpx.Client(base_url="https://api.kraken.com", timeout=8) as client:
            while True:
                config = read_config(directory / "config.json")
                healthy = cycle(client, db, config, directory)
                delay = 60 if healthy else min(600, delay * 2)
                time.sleep(delay)


if __name__ == "__main__":
    main()
