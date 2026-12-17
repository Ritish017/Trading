import unittest
from lab import run, simulate, consensus, validate

def sample():
    return dict(market='equity', symbol='FIXTURE', source='SYNTHETIC TEST ONLY',
                currency='INR', unit=1, capital=100000, cost_bps=10,
                bars=[dict(time=1700000100 + 900*i, open=100+i, high=102+i,
                           low=98+i, close=101+i, volume=100+i) for i in range(65)])


class Tests(unittest.TestCase):
    def test_registry(self):
        d = sample()
        for m in ('crypto','commodity','equity'):
            d['market'] = m
            self.assertEqual(run(d)['mode'], 'OFFLINE_SIMULATION')

    def test_quorum(self):
        self.assertFalse(consensus({i:('trend',1) for i in range(5)})[0])
        self.assertFalse(consensus({i:(i,1 if i<3 else -1) for i in range(4)})[0])

    def test_execution(self):
        d = sample()
        decisions = [{i:(i,1) for i in range(3)}, {i:(i,-1) for i in range(2)}]+[{}]*63
        a = simulate(d, decisions, 1)
        self.assertEqual([f['price'] for f in a['fills']], [101,102])
        self.assertLess(simulate(d, decisions, 2)['net_pct'], a['net_pct'])

    def test_rejections(self):
        for k,v in [('time',0),('time',sample()['bars'][0]['time']),('volume',0),
                    ('low',1000),('open',float('nan'))]:
            d = sample()
            d['bars'][1][k] = v
            with self.assertRaises(ValueError):
                validate(d)

    def test_halt(self):
        d = sample()
        d['bars'][2].update(low=50,close=50)
        a = simulate(d,[{i:(i,1) for i in range(3)}]*65,1)
        self.assertTrue(a['halted'])
        self.assertEqual(a['closed'],1)
        self.assertEqual(a['open_qty'],0)


if __name__ == '__main__':
    unittest.main()
