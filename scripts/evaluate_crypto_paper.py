"""Evaluate frozen hourly UTC CSV data with independent chronological windows.

Input columns: timestamp (Unix seconds), open, close. Use only completed spot bars.
"""

import argparse
import csv
from hashlib import sha256
from pathlib import Path
import json
import math


def read_bars(path):
    with open(path, newline="", encoding="utf-8") as file:
        bars = [(int(row["timestamp"]), float(row["open"]), float(row["close"]))
                for row in csv.DictReader(file)]
    if any(not math.isfinite(v) or v <= 0 for _, o, c in bars for v in (o, c)):
        raise ValueError("Prices must be finite and positive")
    if any(b[0] - a[0] != 3600 for a, b in zip(bars, bars[1:])):
        raise ValueError("Expected ascending, gap-free hourly candles")
    return bars


def evaluate(bars, start, end, strategy, lookback, fee, slip):
    cash, position, peak, drawdown, turnover, exits = 1.0, 0.0, 1.0, 0.0, 0.0, 0
    for i in range(start, end):
        _, opening, closing = bars[i]
        if strategy == "cash":
            buy = sell = False
        elif strategy == "hold":
            buy, sell = i == start, False
        else:
            signal = bars[i-1][2]
            earlier = [bar[2] for bar in bars[i-lookback-1:i-1]]
            mean = sum(earlier) / lookback
            buy = signal > (max(earlier) if strategy == "breakout" else mean)
            sell = signal < mean
        if buy and cash > 0:
            net = cash / (1 + fee)
            position = net / (opening * (1 + slip))
            turnover += net
            cash = 0
        if position > 0 and (sell or i == end - 1):
            net = position * (opening if sell else closing) * (1 - slip)
            cash = net * (1 - fee)
            turnover += net
            exits += 1
            position = 0
        equity = cash + position * closing
        peak = max(peak, equity)
        drawdown = max(drawdown, 1 - equity / peak)
    return {"return_pct": round(100 * (cash - 1), 4), "drawdown_pct": round(100 * drawdown, 4),
            "turnover": round(turnover, 4), "closed_trades": exits}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv")
    parser.add_argument("--symbol", default="")
    parser.add_argument("--source", default="")
    parser.add_argument("--window", type=int, default=720)
    parser.add_argument("--fee-bps", type=float, default=40)
    parser.add_argument("--slippage-bps", type=float, default=10)
    args = parser.parse_args()
    if args.window < 2 or not all(math.isfinite(v) and 0 <= v <= 1000
                                 for v in (args.fee_bps, args.slippage_bps)):
        parser.error("Use positive window length and finite costs in the range 0–1000 bps")
    bars = read_bars(args.csv)
    start = max(26, len(bars) // 2)
    if len(bars) - start < 2 * args.window:
        parser.error("Input must include at least two complete test windows after the initial half")
    results = []
    for left in range(start, len(bars) - args.window + 1, args.window):
        right = left + args.window
        rows = []
        for strategy, lookbacks in (("mean", (15, 20, 25)), ("breakout", (20,)), ("hold", (20,)), ("cash", (20,))):
            for lookback in lookbacks:
                for costs in (1, 2):
                    metrics = evaluate(bars, left, right, strategy, lookback,
                                       args.fee_bps * costs / 10000, args.slippage_bps * costs / 10000)
                    rows.append({"strategy": strategy, "lookback": lookback, "cost_multiple": costs, **metrics})
        results.append({"from": bars[left][0], "through": bars[right-1][0], "results": rows})
    print(json.dumps({"method": "chronological fixed-rule walk-forward, independent test windows",
                      "symbol": args.symbol, "source": args.source,
                      "dataset_sha256": sha256(Path(args.csv).read_bytes()).hexdigest(),
                      "windows": results}, indent=2))


if __name__ == "__main__":
    main()
