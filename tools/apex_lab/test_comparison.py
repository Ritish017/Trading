import unittest
from comparison import aggregate,compare
from lab import simulate,trend_features
from test_lab import sample
from india_import import convert


class ComparisonTests(unittest.TestCase):
    def setUp(self):
        self.d=sample()
        b=self.d['bars'][0]
        self.d['bars']=[dict(b,time=b['time']+900*i,open=100+i,close=101+i,
                             high=102+i,low=98+i) for i in range(400)]
        self.signals=[{} for _ in range(400)]
        self.signals[199]={str(i):(str(i),1) for i in range(3)}

    def test_causal(self):
        ema,atr=trend_features(self.d['bars'])
        self.assertEqual((ema[:250],atr[:250]),trend_features(self.d['bars'][:250]))

    def test_time_exit(self):
        r=simulate(self.d,self.signals,1,trend=True)
        self.assertEqual(r['fills'][1]['reason'],'time')
        self.assertEqual(r['fills'][1]['time'],self.d['bars'][224]['time'])

    def test_trail(self):
        self.d['bars'][201].update(close=250,low=240)
        r=simulate(self.d,self.signals,1,trend=True)
        self.assertEqual(r['fills'][1]['reason'],'trail')
        self.assertEqual(r['fills'][1]['price'],302)

    def test_no_duplicates(self):
        result=compare(self.d,self.signals)
        with self.assertRaises(ValueError):
            aggregate([result,result])

    def test_import(self):
        rows=[[f'2026-11-02T09:{m}:00+05:30',100,103,98,102,100,0] for m in [30,15]]
        payload=dict(status='success',data=dict(candles=rows))
        key='NSE_EQ|INE002A01018'
        self.assertEqual(len(convert(payload,key,15)['bars']),2)
        with self.assertRaises(ValueError):
            convert(payload,'NSE_FO|TEST',15)
        rows[0][0]='2026-11-02T09:45:00+05:30'
        with self.assertRaises(ValueError):
            convert(payload,key,15)
