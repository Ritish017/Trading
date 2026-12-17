import unittest
from unittest.mock import patch
from test_lab import sample
from execution import replay_depth, sweep, blackout, news_index

T = (1700000100+65*900)*1000


def fixture():
    d = sample()
    d.update(contract=dict(kind='call', id='TEST',underlying='FIXTURE',tick=.01,
                           multiplier=10,max_lots=5,strike=150,exit_ms=T+2000,expiry_ms=T+8000),
             news=[],news_heartbeats_ms=[T],books=[])
    for i in range(6):
        t = T+i*600
        d['books'].append(dict(sequence=i+1,instrument='TEST',exchange_ms=t,received_ms=t,
                               bids=[[9999,5]],asks=[[10000,2],[10001,1],[10005,9]]))
    return d


def signal(side):
    return {str(i):(str(i),side) for i in range(3)}


class Execution(unittest.TestCase):
    def replay(self,d,side=1):
        with patch('execution.votes',return_value=signal(side)):
            return replay_depth(d)

    def test_partial_and_expiry(self):
        a=self.replay(fixture())
        self.assertEqual([f['lots'] for f in a['base']['fills']],[3,3])
        self.assertTrue(a['base']['complete'])
        self.assertLess(a['stress']['marked_net'],a['base']['marked_net'])
        self.assertEqual(a['base']['fills'][0]['ms'],T+600)

    def test_news(self):
        d=fixture()
        d['news']=[dict(symbol='*',headline='TEST',impact='high',source='fixture',
                        published_ms=T-10000,received_ms=T+300)]
        self.assertIsNone(blackout(news_index(d),T))
        self.assertFalse(self.replay(d)['base']['fills'])
        d['news'][0]['received_ms']=T+1000
        self.assertEqual(len(self.replay(d)['base']['fills']),2)

    def test_stale_news(self):
        d=fixture()
        d['news_heartbeats_ms']=[T-301000]
        self.assertIn('NEWS_STALE',self.replay(d)['base']['blocks'])

    def test_put(self):
        d=fixture()
        d['contract']['kind']='put'
        self.assertFalse(self.replay(d)['base']['fills'])
        self.assertTrue(self.replay(d,-1)['base']['fills'])

    def test_future_margin(self):
        d=fixture()
        d['contract']['kind']='future'
        for b in d['books']:
            b['margin_per_lot']=20000
        self.assertFalse(self.replay(d)['base']['fills'])
        for b in d['books']:
            b['margin_per_lot']=4000
        self.assertEqual(self.replay(d)['base']['fills'][0]['lots'],2)

    def test_invalid_book(self):
        for key,value in [('sequence',5),('instrument','WRONG'),('exchange_ms',T-5000),
                          ('bids',[[10001,2]]),('asks',[[10000,-1]])]:
            d=fixture()
            d['books'][1][key]=value
            with self.assertRaises(ValueError):
                self.replay(d)

    def test_pending(self):
        d=fixture()
        d['books']=d['books'][:-1]
        self.assertTrue(self.replay(d)['base']['exit_unresolved'])

    def test_empty_depth_at_limit(self):
        self.assertEqual(sweep([[101,8]],4,100,1),(0,0))

    def test_real_registry(self):
        self.assertEqual(replay_depth(fixture())['snapshots'],6)


class NewsCapture(unittest.TestCase):
    def test_rbi(self):
        import sqlite3
        from rbi import capture, attach
        raw=b'<rss><channel><item><link>https://rbi.org.in/test</link><title>Fixture</title><pubDate>Mon, 13 Nov 2023 01:00:00 GMT</pubDate></item></channel></rss>'
        db=sqlite3.connect(':memory:')
        capture(db,raw,T)
        capture(db,raw,T+100)
        d=fixture()
        attach(d,db)
        self.assertEqual(len(d['news']),1)
        self.assertEqual(d['news'][0]['received_ms'],T)
        self.assertEqual(d['news_heartbeats_ms'],[T,T+100])
        with self.assertRaises(ValueError):
            capture(db,b'<rss/>',T+200)
        db.close()
if __name__ == '__main__': unittest.main()
