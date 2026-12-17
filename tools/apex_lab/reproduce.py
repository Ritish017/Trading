"""Reproduce the Binance spot screen with public historical candles only."""
import json
from urllib.request import urlopen
from evaluation import evaluate

END = 1797465600000


def dataset(symbol, end=END):
    url = ('https://api.binance.com/api/v3/klines?interval=15m&limit=1000'
           f'&symbol={symbol}&endTime={end-1}')
    with urlopen(url, timeout=20) as response:
        rows = json.load(response)
    if len(rows) != 1000 or rows[-1][6] != end-1:
        raise ValueError('Incomplete historical sample')
    bars = [dict(time=r[0]//1000,open=float(r[1]),high=float(r[2]),low=float(r[3]),
                 close=float(r[4]),volume=float(r[5])) for r in rows]
    return dict(source='Binance spot', symbol=symbol, market='crypto', capital=10000,
                currency='USDT', cost_bps=15, unit=.00001, bars=bars)


if __name__ == '__main__':
    print(json.dumps([evaluate(dataset(s)) for s in ('BTCUSDT','ETHUSDT')],
                     indent=2, allow_nan=False))
