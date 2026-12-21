"""Public spot observations for a finite, anchored paper experiment."""
import json
import os
import time
from urllib.request import urlopen
from lab import INBOX, validate, refresh


def collect(pair):
    path = INBOX / (pair + '.bars.json')
    url = 'https://api.kraken.com/0/public/OHLC?interval=15&pair=' + pair
    with urlopen(url, timeout=12) as response:
        payload = json.load(response)
    if payload['error']:
        raise ValueError(payload['error'])
    rows = payload['result'][{'XBTUSD':'XXBTZUSD','ETHUSD':'XETHZUSD'}[pair]]
    bars = [dict(time=int(r[0]), open=float(r[1]), high=float(r[2]), low=float(r[3]),
                 close=float(r[4]), volume=float(r[6])) for r in rows[:-1]]
    if len(bars)<60 or not 0 <= time.time()-bars[-1]['time']-900 < 960:
        raise ValueError('Stale or insufficient data')
    data = dict(market='crypto', symbol=pair, source=url, currency='USD', unit=0.00001,
                capital=10000, cost_bps=50, bars=bars[-100:])
    if path.exists():
        old = json.loads(path.read_bytes())
        if any(old[k] != data[k] for k in data if k != 'bars'):
            raise ValueError('Experiment settings changed')
        latest = old['bars'][-1]
        if latest not in bars:
            raise ValueError('History changed or discontinuous')
        data['bars'] = old['bars'] + [b for b in bars if b['time'] > latest['time']]
    validate(data)
    tmp = path.with_suffix('.part')
    tmp.write_text(json.dumps(data))
    os.replace(tmp,path)


if __name__ == '__main__':
    INBOX.mkdir(parents=True,exist_ok=True)
    while True:
        for pair in ('XBTUSD','ETHUSD'):
            try:
                collect(pair)
            except Exception as error:
                print(pair, 'feed unavailable', type(error).__name__, flush=True)
            time.sleep(2)
        refresh()
        time.sleep(300)
