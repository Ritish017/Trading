import unittest
import lab
from backend.app.expiry_lab import Scenario, analyze
from backend.app.spot_snapshots import parse

def scenario(*args, fee=0):
    return analyze(Scenario(spot=100, expiry="2027-01-01", multiplier=10, fee_bps=fee,
                   legs=[dict(option_type=t, strike=k, qty=q, premium=p) for t,k,q,p in args]))


class PayoffTests(unittest.TestCase):
    def test_vertical(self):
        r=scenario(('call',100,1,5),('call',110,-1,2),fee=100)
        self.assertAlmostEqual(r['breakevens'][0],103.07)
        self.assertEqual((r['best'],r['worst']),(69.3,-30.7))
        self.assertFalse(r['live_allowed'])

    def test_call_tail(self):
        r=scenario(('call',100,-1,30))
        self.assertTrue(r['unbounded_loss'])
        self.assertIsNone(r['worst'])
        self.assertEqual(r['breakevens'],[130])

    def test_condor(self):
        r=scenario(('put',90,1,1),('put',95,-1,2),('call',105,-1,2),('call',110,1,1))
        self.assertEqual(r['breakevens'],[93,107])
        self.assertEqual(r['worst'],-30)

    def test_flat(self):
        self.assertEqual(scenario(('call',100,1,5),('call',100,-1,5))['flat_intervals'],[(0,None)])

    def test_invalid(self):
        for leg in [('put',100,0,1),('put',100,1,float('nan')),('call',0,1,5),('call',100,True,5)]:
            with self.assertRaises(ValueError):scenario(leg)

    def test_completed_crypto(self):
        rows=[[i*900,2,4,1,3] for i in range(98)]
        rows[-1][4]=4
        d=dict(result=dict(pair=rows,last=1))
        self.assertEqual(parse(d,97*900+1)['price'],3)
        with self.assertRaises(ValueError):parse(d,99*900)
        rows[15][0]+=900
        with self.assertRaises(ValueError):parse(d,97*900)
