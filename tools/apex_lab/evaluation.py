"""Reproducible historical screening. This module has no order routing."""
import argparse
import hashlib
import json
import math
from pathlib import Path

from lab import simulate, validate, votes, registry_manager


def hold(data, stress):
    bars = data['bars']
    cash, unit = data['capital'], data['unit']
    cost = data['cost_bps'] * stress / 10000
    entry = bars[0]['open'] * (1 + cost)
    qty = math.floor(.1 * cash / (entry * unit)) * unit
    return 100 * qty * (bars[-1]['close'] * (1 - cost) - entry) / cash


def metrics(data, decisions, stress=1):
    result = simulate(data, decisions, stress)
    outcomes = [f['net'] for f in result.pop('fills') if f['side'] == 'SELL']
    result.update(wins=sum(x > 0 for x in outcomes), realized=sum(outcomes),
                  net_cash=data['capital'] * result['net_pct'] / 100,
                  matched_hold_pct=hold(data, stress))
    return result


def screen(data, decisions):
    bars = data['bars']
    n = len(bars)
    if n < 400 or len(decisions) != n:
        raise ValueError('Need at least 400 aligned bars')
    windows = []
    for i in range(3):
        start = 250 + (n-250)*i//3
        end = 250 + (n-250)*(i+1)//3
        sub = dict(data, bars=bars[start:end])
        windows.append(dict(start=bars[start]['time'], end=bars[end-1]['time']+900,
                            base=metrics(sub, decisions[start:end]),
                            stress=metrics(sub, decisions[start:end], 2)))
    base = metrics(data, decisions)
    stress = metrics(data, decisions, 2)
    delayed = metrics(data, [{}]+decisions[:-1], 2)
    flags = []
    if base['closed'] < 250:
        flags.append('SMALL_SAMPLE')
    if any(x['net_pct'] <= 0 for x in (base, stress, delayed)):
        flags.append('NONPOSITIVE_RETURN')
    if any(x['net_pct'] <= x['matched_hold_pct'] for x in (base, stress, delayed)):
        flags.append('FAILED_MATCHED_HOLD')
    if any(w['stress']['net_pct'] <= 0 for w in windows):
        flags.append('WEAK_WINDOW')
    if any(x['halted'] for x in (base, stress, delayed)):
        flags.append('DRAWDOWN_HALT')
    if any(x['open_qty'] for x in (base, stress, delayed)):
        flags.append('RESIDUAL_INVENTORY')
    single = {}
    for strategy in registry_manager.list_enabled():
        key = strategy.strategy_id
        sides = [d.get(key, (None,0))[1] for d in decisions]
        # Reuse the exact simulator with an explicit single-rule decision function.
        solo = simulate(data, sides, 1, decide=lambda v: (v == 1, v == -1))
        single[key] = {k:solo[k] for k in ('net_pct','closed','open_qty','max_drawdown_pct')}
    return dict(mode='HISTORICAL_ONLY', symbol=data['symbol'], source=data['source'],
                currency=data['currency'], capital=data['capital'], bars=n, cost_bps=data['cost_bps'],
                start=bars[0]['time'], end=bars[-1]['time']+900, cash_pct=0,
                base=base, double_cost=stress, delayed_double_cost=delayed, windows=windows,
                direction_only_diagnostics=single, flags=flags,
                disposition='HOLD' if flags else 'REVIEW_ONLY', live_allowed=False)


def evaluate(data):
    if 'books' in data or 'contract' in data:
        raise ValueError('Use depth replay for derivatives')
    validate(data)
    bars = data['bars']
    decisions = [votes(bars[max(0,i-249):i+1]) if i >= 19 else {} for i in range(len(bars))]
    report = screen(data, decisions)
    report['input_sha256'] = hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('dataset', type=Path)
    print(json.dumps(evaluate(json.loads(parser.parse_args().dataset.read_bytes())),
                     indent=2, allow_nan=False))
