"""Daily NSE spot screening. CSV input only, no execution credentials."""
import csv
import hashlib
import io
import json
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from lab import votes, validate, simulate, registry_manager
from evaluation import hold

IST = timezone(timedelta(hours=5, minutes=30))
SNAPSHOT = '747177e52eebf0c12e1f0e4fff4f3fde6fad36b7'
SYMBOLS = ('niftybees','goldbees','reliance','infy','sbin')


def parse(text, symbol):
    bars = []
    for row in csv.DictReader(io.StringIO(text)):
        dt = date.fromisoformat(row['Date'])
        if not date(2021,1,1) <= dt <= date(2026,12,4):
            continue
        if row['Series'] != 'EQ':
            raise ValueError('Expected cash series')
        t = int(datetime(dt.year,dt.month,dt.day,9,15,tzinfo=IST).timestamp())
        if bars and not 0 < t-bars[-1]['time'] <= 7*86400:
            raise ValueError('Unexpected session gap or duplicate')
        bars.append(dict(time=t,session_start=True,**{k.lower():float(row[k])
                         for k in ('Open','High','Low','Close','Volume')}))
    d = dict(source='EOD2 '+SNAPSHOT, symbol=symbol, market='equity', currency='INR',
             capital=100000, unit=1, cost_bps=15, bars=bars)
    validate(d)
    return d


def day(bar):
    return datetime.fromtimestamp(bar['time'],IST).date().isoformat()


def decisions(bars):
    return [votes(bars[max(0,i-249):i+1], '1D') if i>=199 else {}
            for i in range(len(bars))]


def assess(d, signals):
    bars = d['bars']
    if len(signals)!=len(bars):
        raise ValueError('Unaligned decisions')
    start = next(i for i,b in enumerate(bars) if day(b)>='2022-01-01')
    if start < 200:
        raise ValueError('Need warm-up')
    signals = [{}]*(start-1)+signals[start-1:]
    out = dict(symbol=d['symbol'], first=day(bars[start]), last=day(bars[-1]),
               n=len(bars)-start, warmup=start,
               digest=hashlib.sha256(json.dumps(bars,sort_keys=True).encode()).hexdigest())
    for label,stress,delay in [('base',1,0),('double',2,0),('slow',2,1)]:
        case=dict(hold_pct=hold(dict(d,bars=bars[start:]),stress),cash_pct=0)
        for name in ('original','trend'):
            result=simulate(d,signals,stress,trend=name=='trend',delay=delay)
            fills=result.pop('fills')
            result['wins']=sum(f.get('net',0)>0 for f in fills)
            result['last_fill']=datetime.fromtimestamp(fills[-1]['time'],IST).date().isoformat() if fills else None
            case[name]=result
        out[label]=case
    return out


def screen(directory):
    reports=[]
    dates=None
    for symbol in SYMBOLS:
        d=parse((directory/(symbol+'.csv')).read_text(encoding='utf-8-sig'),symbol)
        current=[b['time'] for b in d['bars']]
        if dates is not None and current!=dates:
            raise ValueError('Different session histories')
        dates=current
        reports.append(assess(d,decisions(d['bars'])))
    return dict(mode='DAILY_SCREEN_ONLY',live_allowed=False,snapshot=SNAPSHOT,
                strategies=[s.strategy_id for s in registry_manager.list_enabled()
                            if '1D' in s.requirements.supported_timeframes],
                cost_bps_per_side=15,capital_inr_per_symbol=100000,results=reports)


if __name__=='__main__':
    import sys
    print(json.dumps(screen(Path(sys.argv[1])),indent=2,allow_nan=False))
