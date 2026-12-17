import unittest
from evaluation import evaluate, screen, hold
from test_lab import sample


class EvaluationTests(unittest.TestCase):
    def setUp(self):
        self.data = sample()
        b = self.data['bars'][0]
        self.data['bars'] = [dict(b, time=b['time']+900*i,close=100) for i in range(400)]

    def test_flat_cost_drag(self):
        self.assertLess(hold(self.data,2),hold(self.data,1))
        self.assertLess(hold(self.data,1),0)

    def test_windows(self):
        r = screen(self.data,[{}]*400)
        self.assertEqual(r['disposition'],'HOLD')
        self.assertFalse(r['live_allowed'])
        self.assertEqual(len(r['direction_only_diagnostics']),20)
        a,b,c=r['windows']
        self.assertEqual(a['end'],b['start'])
        self.assertEqual(b['end'],c['start'])
        self.assertEqual(c['end'],r['end'])

    def test_delayed_fill(self):
        signals = [{} for _ in range(400)]
        signals[-2] = {str(i):(str(i),1) for i in range(3)}
        r=screen(self.data,signals)
        self.assertGreater(r['base']['open_qty'],0)
        self.assertEqual(r['delayed_double_cost']['open_qty'],0)
        self.assertIn('RESIDUAL_INVENTORY',r['flags'])

    def test_contract_rejected(self):
        with self.assertRaises(ValueError):
            evaluate(dict(self.data,contract={}))
