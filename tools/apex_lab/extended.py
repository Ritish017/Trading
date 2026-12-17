"""Run twelve fixed historical experiments with public spot data."""
import json
from comparison import compare, aggregate
from reproduce import dataset

if __name__ == '__main__':
    for symbol in ('BTCUSDT','ETHUSDT'):
        rows = [compare(dataset(symbol,1796565600000-i*900000000)) for i in range(6)]
        with open(symbol+'.rerun.json','w') as stream:
            json.dump(aggregate(rows),stream,indent=2,allow_nan=False)
