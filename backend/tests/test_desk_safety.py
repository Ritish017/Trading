import ast
import asyncio
import math
import random
import unittest
from pathlib import Path
from backend.app.market_quality import book,TickGate
from backend.app.listings import epoch,snapshot
from backend.app.signal_engine.position_sizing_engine import position_sizing_engine as size,SignalEngineConfig
from backend.app.risk_engine.risk import RiskEngine
from backend.app.mcp.apex_mcp_server import handle_tool_call,TOOLS


class Guard(unittest.TestCase):
    def test_sizing(self):
        for cash,lot in [(0,1),(100,1),(100000,500),(100000,0),(math.nan,1)]:
            self.assertIsNone(size.compute('LONG',100,97,SignalEngineConfig(),lot,cash))

    def test_sizes(self):
        r=random.Random(123)
        cfg=SignalEngineConfig()
        for i in range(5000):
            cash=r.randint(100,500000)
            entry=r.randint(10,5000)
            lot=r.choice([1,5,20,50])
            stop=entry*r.uniform(.85,.999)
            v=size.compute("LONG",entry,stop,cfg,lot,cash)
            if v:
                self.assertTrue(v.quantity>0 and v.quantity%lot==0)
                self.assertLessEqual(v.quantity*entry,cash*.10)
                self.assertLessEqual(v.quantity*(entry-stop+entry*.003),cash*.0025)

    def test_limits(self):
        signal=dict(symbol='X',position_size=dict(maximum_loss=100,capital_required=3000))
        check=RiskEngine().validate_signal_risk
        self.assertTrue(check(signal,dict(capital=100000)).passed)
        for k,v in [('capital',0),('daily_pnl',-1000),('weekly_pnl',-2000),('consecutive_losses',3),('net_worth',0),('open_positions_count',3)]:
            self.assertFalse(check(signal,{'capital':100000,k:v}).passed)
        self.assertFalse(check(signal,{}).passed)

    def test_book(self):
        d={'buy':[dict(price=99,quantity=30)],'sell':[dict(price=101,quantity=10)]}
        self.assertEqual(book(d)['weightedMid'],100.5)
        self.assertEqual(book(d)['bidShare'],75)
        d['buy'][0]['price']=102
        self.assertIsNone(book(d))
        self.assertIsNone(book({}))

    def test_tick(self):
        gate=TickGate()
        for ts,ok in [(None,False),(math.nan,False),(1,False),(110,False),(99,True),(99,False),(98,False),(100,True)]:
            self.assertEqual(gate.trade('X',ts,50,100,100) is not None,ok)
        self.assertEqual(gate.metrics(111)['recent_keys'],0)

    def test_missing_time(self):
        self.assertEqual(snapshot({'data':{'a':{'instrument_token':'X','last_price':5,'timestamp':123}}},'X'),{})
    def test_timezone(self):
        self.assertEqual(epoch('2026-01-01T09:15:00'),epoch('2026-01-01T03:45:00+00:00'))
    def test_read_only(self):
        self.assertEqual([x['name'] for x in TOOLS],['get_option_chain'])
        with self.assertRaises(ValueError):
            asyncio.run(handle_tool_call('toggle_auto_trade',{}))
    def test_routes(self):
        tree=ast.parse((Path(__file__).parents[1]/'app/main.py').read_text())
        checked=set()
        for f in ast.walk(tree):
            if not isinstance(f,(ast.AsyncFunctionDef,ast.FunctionDef)):continue
            for d in f.decorator_list:
                if isinstance(d,ast.Call) and d.args and isinstance(d.args[0],ast.Constant):
                    path=str(d.args[0].value)
                    if path.startswith('/api/nifty-bot/') or path in ['/api/ai/set-key','/api/paper/copilot','/api/paper/challenge']:
                        self.assertIn('Depends(require_primary)',ast.unparse(d))
                        checked.add(path)
        self.assertGreaterEqual(len(checked),10)
