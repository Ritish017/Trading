"""Isolated 15-minute paper replay. No credentials, broker routes or network."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from backend.app.strategy_engine.registry import registry_manager
from backend.app.strategy_engine.dependency_engine import dependency_engine

ROOT = Path(__file__).resolve().parents[2]
INBOX = ROOT / 'scratch' / 'apex-lab'
MARKETS = ('equity', 'crypto', 'commodity')


def votes(bars, timeframe='15m'):
    features = dependency_engine.compute_context(bars, timeframe=timeframe).feature_vector
    result = {}
    for s in registry_manager.list_enabled():
        if len(bars) < s.min_candles or timeframe not in s.requirements.supported_timeframes:
            continue
        def passes(rules):
            return bool(rules) and all(r.condition_fn(features) == True for r in rules)
        long, short = passes(s.entry_rules), passes(s.short_entry_rules)
        if long != short:
            result[s.strategy_id] = (s.category.value, 1 if long else -1)
    return result


def consensus(signals):
    families = {family for family, side in signals.values() if side == 1}
    against = {family for family, side in signals.values() if side == -1}
    return len(families) >= 3 and not against, len(against) >= 2


def validate(data):
    if data['market'] not in MARKETS or not all(isinstance(data[k], str) and data[k].strip()
                                               for k in ('symbol', 'source', 'currency')):
        raise ValueError('Missing market or metadata')
    bars = data['bars']
    if not 2 <= len(bars) <= 1500:
        raise ValueError('Use 2–1500 bars')
    for key in ('capital', 'unit', 'cost_bps'):
        v = data[key]
        if type(v) not in (int, float) or not math.isfinite(v) or v <= 0:
            raise ValueError(key)
    if data['cost_bps'] >= 1000:
        raise ValueError('Cost out of range')
    prev = None
    for b in bars:
        t = b['time']
        if type(t) is not int or t <= 0 or t % 900 or t + 900 > time.time():
            raise ValueError('Expected completed UTC quarter-hour bars')
        if prev is not None and t - prev != 900:
            if t <= prev or b.get('session_start') is not True or data['market'] == 'crypto':
                raise ValueError('Gap or replayed bar')
        prev = t
        o, h, l, c, v = [b[k] for k in ('open','high','low','close','volume')]
        if not all(type(x) in (int,float) and math.isfinite(x) and x > 0 for x in (o,h,l,c,v)):
            raise ValueError('Bad OHLCV')
        if not l <= min(o,c) <= max(o,c) <= h:
            raise ValueError('Inconsistent OHLC')


def trend_features(bars):
    """Causal EMA(200) and Wilder-style ATR(14), initialized at the first bar."""
    ema, atr = [], []
    prev = avg = bars[0]['close']
    vol = bars[0]['high'] - bars[0]['low']
    for b in bars:
        avg += (b['close'] - avg)*2/201
        tr = max(b['high'], prev) - min(b['low'], prev)
        vol += (tr-vol)/14
        ema.append(avg)
        atr.append(vol)
        prev = b['close']
    return ema, atr


def simulate(data, decisions, stress, decide=consensus, *, trend=False, delay=0):
    cost = data['cost_bps'] * stress / 10000
    cash = peak = data['capital']
    qty = drawdown = 0
    halted = False
    fills = []
    if trend:
        ema, atr = trend_features(data['bars'])
    for i, b in enumerate(data['bars']):
        j = i - 1 - delay
        buy, sell = decide(decisions[j]) if j >= 0 else (False, False)
        reason = 'opposition'
        if trend and j >= 0:
            close = data['bars'][j]['close']
            buy = buy and j >= 199 and close > ema[j]
            if qty and j >= entered:
                high_close = max(high_close, close)
                stop = max(stop, high_close - 3*atr[j])
                if close <= stop or j-entered+1 >= 24:
                    sell = True
                    reason = 'trail' if close <= stop else 'time'
        price = b['open']
        if qty and (sell or halted):
            cash += qty * price * (1-cost)
            fills.append(dict(time=b['time'], side='SELL', price=price, qty=qty,
                              net=cash-before, reason='drawdown' if halted else reason))
            qty = 0
        elif buy and not qty and not halted:
            unit = data['unit']
            qty = math.floor(cash * 0.1 / (price * unit * (1+cost))) * unit
            if qty:
                if trend:
                    entered, high_close, stop = i, price, price - 3*atr[j]
                before = cash
                cash -= price * qty * (1+cost)
                fills.append(dict(time=b['time'], side='BUY', price=price, qty=qty,
                                  evidence=sorted(decisions[j]) if isinstance(decisions[j], dict) else []))
        equity = cash + qty * b['close'] * (1-cost)
        peak = max(peak, equity)
        drawdown = max(drawdown, 1-equity/peak)
        halted |= drawdown >= .02
    return dict(net_pct=100*(equity/data['capital']-1), max_drawdown_pct=100*drawdown,
                closed=len(fills)//2, open_qty=qty, halted=halted, fills=fills)


def run(data):
    if "contract" in data or "books" in data:
        from execution import replay_depth
        return replay_depth(data)
    validate(data)
    bars = data['bars']
    decisions = [votes(bars[max(0,i-249):i+1]) if i >= 19 else {} for i in range(len(bars))]
    return dict(mode='OFFLINE_SIMULATION', source=data['source'], symbol=data['symbol'],
                market=data['market'], currency=data['currency'], last_bar=bars[-1]['time'],
                last_votes=decisions[-1], base=simulate(data, decisions, 1),
                double_cost=simulate(data, decisions, 2),
                buy_hold_gross_pct=100*(bars[-1]['close']/bars[0]['open']-1))


def refresh():
    INBOX.mkdir(parents=True, exist_ok=True)
    for path in sorted(INBOX.glob('*.bars.json')):
        target = path.with_suffix('.report')
        try:
            raw = path.read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            if target.exists() and b'"books"' not in raw and json.loads(target.read_text()).get('sha256') == digest:
                continue
            result = dict(run(json.loads(raw)), sha256=digest)
        except Exception as error:
            result = dict(mode='REJECTED', error=type(error).__name__)
        tmp = target.with_suffix('.tmp')
        tmp.write_text(json.dumps(result, allow_nan=False))
        os.replace(tmp, target)
        print(path.name, result['mode'], flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--watch', action='store_true')
    args = parser.parse_args()
    while True:
        refresh()
        if not args.watch:
            break
        time.sleep(30)
