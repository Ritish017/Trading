"""Fixed-policy paired comparisons. Independent starting capital per block."""
import argparse
import hashlib
import json
from pathlib import Path
from statistics import mean
from lab import validate, votes, simulate
from evaluation import hold


def compare(data, decisions=None):
    if 'contract' in data or 'books' in data or data['market'] not in ('equity','crypto'):
        raise ValueError('Spot equities and crypto only')
    validate(data)
    bars = data['bars']
    if len(bars) < 400:
        raise ValueError('Require at least 400 candles')
    if decisions is None:
        decisions = [votes(bars[max(0,i-249):i+1]) if i>=19 else {} for i in range(len(bars))]
    if len(decisions) != len(bars):
        raise ValueError('Mismatched history')
    # Give both policies identical warm-up and execution dates.
    decisions = [{}]*199 + decisions[199:]
    result = dict(symbol=data['symbol'], first=bars[0]['time'], trading_from=bars[200]['time'],
                  end=bars[-1]['time']+900, source=data['source'], currency=data['currency'],
                  capital=data['capital'], cost_bps=data['cost_bps'], bars=len(bars),
                  digest=hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest())
    for scenario, stress, delay in [('gross',0,0),('base',1,0),('expensive',2,0),('slow',2,1)]:
        record = dict(hold=hold(dict(data,bars=bars[200:]),stress),cash=0)
        for name in ('original','trend'):
            r = simulate(data,decisions,stress,trend=name=='trend',delay=delay)
            sells = [f for f in r.pop('fills') if f['side']=='SELL']
            r['wins'] = sum(f['net']>0 for f in sells)
            r['exit_reasons'] = {key:sum(f['reason']==key for f in sells)
                                 for key in ('time','trail','drawdown','opposition')}
            record[name] = r
        result[scenario] = record
    return result


def aggregate(rows):
    rows = sorted(rows,key=lambda r:r['first'])
    if not rows or any(a['end']>b['first'] for a,b in zip(rows,rows[1:])):
        raise ValueError('Missing or overlapping blocks')
    if len({(r['symbol'],r['currency'],r['capital'],r['source'],r['cost_bps'],r['bars']) for r in rows})!=1:
        raise ValueError('Inconsistent experiments')
    summary = {}
    for key in ('gross','base','expensive','slow'):
        cases = [r[key] for r in rows]
        summary[key] = dict(hold_pct=mean(c['hold'] for c in cases))
        for strategy in ('original','trend'):
            runs = [c[strategy] for c in cases]
            summary[key][strategy] = dict(mean_pct=mean(r['net_pct'] for r in runs),
                positive=sum(r['net_pct']>0 for r in runs),
                closed=sum(r['closed'] for r in runs),wins=sum(r['wins'] for r in runs),
                residual_blocks=sum(r['open_qty']>0 for r in runs),
                worst_drawdown=max(r['max_drawdown_pct'] for r in runs))
    return dict(mode='RETROSPECTIVE_ONLY', live_allowed=False,summary=summary,blocks=rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('paths',nargs='+',type=Path)
    print(json.dumps(aggregate([compare(json.loads(p.read_bytes())) for p in parser.parse_args().paths]),
                     indent=2, allow_nan=False))
