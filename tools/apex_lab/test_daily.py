import unittest
from daily import parse, day, assess

HEADER = 'Date,Open,High,Low,Close,Volume,Series\n'
A = '2021-01-01,10,12,9,11,500,EQ\n'
B = '2021-01-04,11,12,10,11,400,EQ\n'


class DailyTests(unittest.TestCase):
    def test_dates(self):
        d = parse(HEADER+A+B, 'test')
        self.assertEqual(day(d['bars'][1]), '2021-01-04')
        with self.assertRaises(ValueError):
            assess(d, [])

    def test_bad_rows(self):
        for row in (A,B.replace('EQ','BE'),B.replace('01-04','01-14')):
            with self.subTest(row=row), self.assertRaises(ValueError):
                parse(HEADER+A+row,'test')
