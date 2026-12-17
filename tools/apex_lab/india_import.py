"""Convert authorized Upstox V3 15-minute NSE cash equity responses."""
import argparse
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
from lab import validate

IST = timezone(timedelta(hours=5,minutes=30))


def convert(payload, instrument, costs):
    if not instrument.startswith('NSE_EQ|INE') or len(instrument.split('|')[-1]) != 12:
        raise ValueError('Use a single NSE equity ISIN key')
    if payload.get('status') != 'success':
        raise ValueError('Upstox request failed')
    bars = []
    for row in payload['data']['candles']:
        dt = datetime.fromisoformat(row[0])
        if dt.tzinfo is None or dt.microsecond or dt.second:
            raise ValueError('Timestamp must carry an offset and minute precision')
        dt = dt.astimezone(IST)
        if not 555 <= dt.hour*60+dt.minute < 930 or dt.weekday()>=5:
            raise ValueError('Only regular weekday sessions supported')
        bars.append(dict(time=int(dt.timestamp()),open=row[1],high=row[2],low=row[3],
                         close=row[4],volume=row[5]))
    bars.sort(key=lambda b:b['time'])
    for prev,cur in zip(bars,bars[1:]):
        a,b=[datetime.fromtimestamp(x['time'],IST) for x in (prev,cur)]
        if a.date()!=b.date():
            if (a.hour,a.minute,b.hour,b.minute)!=(15,15,9,15):
                raise ValueError('Incomplete session transition')
            cur['session_start']=True
    data=dict(symbol=instrument,market='equity',currency='INR',source='Upstox V3 operator export',
              unit=1,capital=100000,cost_bps=costs,bars=bars)
    validate(data)
    return data


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('instrument')
    parser.add_argument('cost_bps',type=float)
    parser.add_argument('output',type=Path)
    args=parser.parse_args()
    data=convert(json.loads(args.export.read_bytes()),args.instrument,args.cost_bps)
    with args.output.open('x') as stream:
        json.dump(data,stream,allow_nan=False)
