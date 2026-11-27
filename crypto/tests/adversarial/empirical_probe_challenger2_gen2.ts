/**
 * Independent Empirical Stress Probe for M2 Iteration 2 (Challenger 2 Gen 2)
 *
 * Verifies all 4 defect remediations with zero assumptions:
 * 1. Timestamp Monotonicity (Backward Cumulative Delta Anchor) across 20,000 runs
 * 2. Non-finite string parsing ('Infinity', '-Infinity', 'NaN', null, undefined) in WS and MarketData
 * 3. WebSocketManager.disconnect() grace timer cancellation without timer leaks
 * 4. MarketDataService custom CircuitBreaker connection state preservation
 */

import { MarketSimulator } from '../../src/services/marketSimulator';
import {
  WebSocketManager,
  BinanceFeedAdapter,
  BybitFeedAdapter,
} from '../../src/services/websocketManager';
import { CircuitBreaker } from '../../src/services/circuitBreaker';
import { MarketDataService } from '../../src/services/marketData';
import { safeFloat } from '../../src/services/restAdapters';
import type { ConnectionState } from '../../src/types/market';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
}

async function runEmpiricalProbe() {
  console.log('================================================================');
  console.log('M2 ITERATION 2 — EMPIRICAL CHALLENGER 2 GEN 2 VERIFICATION PROBE');
  console.log('================================================================');

  // --------------------------------------------------------------------------
  // TEST 1: Recent Trades Monotonicity Stress (20,000 Runs)
  // --------------------------------------------------------------------------
  console.log('\n--- 1. Testing Trade Timestamp Monotonicity (20,000 Monte Carlo Runs) ---');
  const sim = new MarketSimulator();
  let nonMonotonicCount = 0;
  let totalComparisons = 0;
  let minDelta = Infinity;
  let maxDelta = -Infinity;
  let futureTradeCount = 0;
  const startTime = Date.now();

  for (let run = 0; run < 20000; run++) {
    const limit = 10 + (run % 40); // 10 to 49 trades per batch
    const now = Date.now();
    const trades = sim.generateRecentTrades('BTC/USDT', limit);
    assert(trades.length === limit, `Expected ${limit} trades, got ${trades.length}`);

    // Verify last trade is at or before current time
    if (trades[trades.length - 1].time > now + 100) {
      futureTradeCount++;
    }

    for (let i = 1; i < trades.length; i++) {
      totalComparisons++;
      const prev = trades[i - 1].time;
      const curr = trades[i].time;
      if (curr <= prev) {
        nonMonotonicCount++;
      }
      const delta = curr - prev;
      if (delta < minDelta) minDelta = delta;
      if (delta > maxDelta) maxDelta = delta;
    }

    // Verify whale classification
    for (const t of trades) {
      assert(Number.isFinite(t.price) && t.price > 0, `Invalid price ${t.price}`);
      assert(Number.isFinite(t.size) && t.size > 0, `Invalid size ${t.size}`);
      const notional = t.price * t.size;
      const expectedWhale = notional >= 25000;
      assert(t.isWhale === expectedWhale, `Whale classification mismatch for trade ${JSON.stringify(t)}`);
    }
  }

  const elapsedMs = Date.now() - startTime;
  console.log(`[Result 1] Runs: 20,000 in ${elapsedMs}ms`);
  console.log(`[Result 1] Total Comparisons: ${totalComparisons}`);
  console.log(`[Result 1] nonMonotonicCount: ${nonMonotonicCount} (MUST BE 0)`);
  console.log(`[Result 1] Min Delta: ${minDelta}ms (Expected >= 1000ms)`);
  console.log(`[Result 1] Max Delta: ${maxDelta}ms (Expected <= 3500ms)`);
  console.log(`[Result 1] Future Trade Count: ${futureTradeCount} (Expected 0)`);

  assert(nonMonotonicCount === 0, `nonMonotonicCount is ${nonMonotonicCount}, expected 0`);
  assert(minDelta >= 1000, `minDelta is ${minDelta}, expected >= 1000`);
  assert(maxDelta <= 3500, `maxDelta is ${maxDelta}, expected <= 3500`);
  assert(futureTradeCount === 0, `futureTradeCount is ${futureTradeCount}, expected 0`);

  // Boundary limits
  assert(sim.generateRecentTrades('BTC/USDT', 0).length === 0, 'limit=0 should return []');
  assert(sim.generateRecentTrades('BTC/USDT', -5).length === 0, 'limit=-5 should return []');
  assert(sim.generateRecentTrades('BTC/USDT', 1).length === 1, 'limit=1 should return 1 trade');

  console.log('✅ TEST 1 PASSED: Timestamp monotonicity verified with 100% strict ordering.');

  // --------------------------------------------------------------------------
  // TEST 2: Hostile Input Parsing ('Infinity', '-Infinity', 'NaN', null, undefined)
  // --------------------------------------------------------------------------
  console.log('\n--- 2. Testing Hostile Input Parsing in WebSockets & MarketData ---');

  const hostileValues = [
    'Infinity',
    '-Infinity',
    'NaN',
    null,
    undefined,
    'undefined',
    'null',
    NaN,
    Infinity,
    -Infinity,
    '',
    '   ',
    '--999.0',
    'invalid_string',
    '1e309',
    '-1e309',
    {},
    [],
  ];

  // 2a. safeFloat standalone verification
  for (const h of hostileValues) {
    const res = safeFloat(h as any, 42);
    assert(Number.isFinite(res), `safeFloat failed for ${String(h)}: got ${res}`);
  }

  // 2b. BinanceFeedAdapter 24hrTicker
  const binAdapter = new BinanceFeedAdapter();
  for (const h of hostileValues) {
    const raw = JSON.stringify({
      e: '24hrTicker',
      s: 'BTCUSDT',
      c: h,
      P: h,
      h: h,
      l: h,
      q: h,
      v: h,
      E: 1700000000000,
    });
    const parsed = binAdapter.parseMessage(raw);
    assert(parsed !== null && parsed.type === 'ticker', 'Binance parseMessage failed');
    const t = parsed!.ticker!;
    assert(Number.isFinite(t.price), `Binance ticker price not finite: ${t.price}`);
    assert(Number.isFinite(t.change24h), `Binance ticker change24h not finite: ${t.change24h}`);
    assert(Number.isFinite(t.high24h), `Binance ticker high24h not finite: ${t.high24h}`);
    assert(Number.isFinite(t.low24h), `Binance ticker low24h not finite: ${t.low24h}`);
    assert(Number.isFinite(t.volume24h), `Binance ticker volume24h not finite: ${t.volume24h}`);
  }

  // 2c. BinanceFeedAdapter kline
  for (const h of hostileValues) {
    const raw = JSON.stringify({
      e: 'kline',
      s: 'BTCUSDT',
      k: {
        t: 1700000000000,
        i: '1m',
        o: h,
        h: h,
        l: h,
        c: h,
        v: h,
      },
    });
    const parsed = binAdapter.parseMessage(raw);
    assert(parsed !== null && parsed.type === 'kline', 'Binance kline parseMessage failed');
    const c = parsed!.candle!;
    assert(Number.isFinite(c.open), `Binance candle open not finite: ${c.open}`);
    assert(Number.isFinite(c.high), `Binance candle high not finite: ${c.high}`);
    assert(Number.isFinite(c.low), `Binance candle low not finite: ${c.low}`);
    assert(Number.isFinite(c.close), `Binance candle close not finite: ${c.close}`);
    assert(Number.isFinite(c.volume), `Binance candle volume not finite: ${c.volume}`);
  }

  // 2d. BybitFeedAdapter tickers
  const bybAdapter = new BybitFeedAdapter();
  for (const h of hostileValues) {
    const raw = JSON.stringify({
      topic: 'tickers.BTCUSDT',
      data: {
        lastPrice: h,
        price24hPcnt: h,
        highPrice24h: h,
        lowPrice24h: h,
        turnover24h: h,
        volume24h: h,
      },
      ts: 1700000000000,
    });
    const parsed = bybAdapter.parseMessage(raw);
    assert(parsed !== null && parsed.type === 'ticker', 'Bybit ticker parseMessage failed');
    const t = parsed!.ticker!;
    assert(Number.isFinite(t.price), `Bybit ticker price not finite: ${t.price}`);
    assert(Number.isFinite(t.change24h), `Bybit ticker change24h not finite: ${t.change24h}`);
    assert(Number.isFinite(t.high24h), `Bybit ticker high24h not finite: ${t.high24h}`);
    assert(Number.isFinite(t.low24h), `Bybit ticker low24h not finite: ${t.low24h}`);
    assert(Number.isFinite(t.volume24h), `Bybit ticker volume24h not finite: ${t.volume24h}`);
  }

  // 2e. BybitFeedAdapter kline
  for (const h of hostileValues) {
    const raw = JSON.stringify({
      topic: 'kline.60.BTCUSDT',
      data: [
        {
          start: 1700000000000,
          open: h,
          high: h,
          low: h,
          close: h,
          volume: h,
        },
      ],
    });
    const parsed = bybAdapter.parseMessage(raw);
    assert(parsed !== null && parsed.type === 'kline', 'Bybit kline parseMessage failed');
    const c = parsed!.candle!;
    assert(Number.isFinite(c.open), `Bybit candle open not finite: ${c.open}`);
    assert(Number.isFinite(c.high), `Bybit candle high not finite: ${c.high}`);
    assert(Number.isFinite(c.low), `Bybit candle low not finite: ${c.low}`);
    assert(Number.isFinite(c.close), `Bybit candle close not finite: ${c.close}`);
    assert(Number.isFinite(c.volume), `Bybit candle volume not finite: ${c.volume}`);
  }

  // 2f. MarketDataService REST mocking with non-finite payloads
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string) => {
      if (url.includes('klines')) {
        return new Response(
          JSON.stringify([
            [1700000000000, 'Infinity', '-Infinity', 'NaN', 'null', 'undefined'],
            [1700000060000, '95000', '96000', '94000', '95500', '10.5'],
          ]),
          { status: 200 }
        );
      }
      if (url.includes('depth')) {
        return new Response(
          JSON.stringify({
            bids: [['Infinity', 'Infinity'], ['NaN', '-Infinity']],
            asks: [['-Infinity', 'NaN'], ['null', 'undefined']],
          }),
          { status: 200 }
        );
      }
      if (url.includes('trades')) {
        return new Response(
          JSON.stringify([
            { id: 1, price: 'Infinity', qty: '-Infinity', time: 1700000000000, isBuyerMaker: true },
            { id: 2, price: 'NaN', qty: 'null', time: 1700000001000, isBuyerMaker: false },
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any;

    const cb = new CircuitBreaker();
    const service = new MarketDataService(undefined, cb);
    service.setConnectionState('LIVE_WEBSOCKET');

    const candles = await service.fetchHistoricalCandles('BTC/USDT', '1m', 2);
    for (const c of candles) {
      assert(Number.isFinite(c.open), `Candle open not finite: ${c.open}`);
      assert(Number.isFinite(c.high), `Candle high not finite: ${c.high}`);
      assert(Number.isFinite(c.low), `Candle low not finite: ${c.low}`);
      assert(Number.isFinite(c.close), `Candle close not finite: ${c.close}`);
      assert(Number.isFinite(c.volume), `Candle volume not finite: ${c.volume}`);
    }

    const book = await service.fetchOrderBook('BTC/USDT');
    for (const b of book.bids) {
      assert(Number.isFinite(b.price), `Book bid price not finite: ${b.price}`);
      assert(Number.isFinite(b.size), `Book bid size not finite: ${b.size}`);
      assert(Number.isFinite(b.total), `Book bid total not finite: ${b.total}`);
    }
    for (const a of book.asks) {
      assert(Number.isFinite(a.price), `Book ask price not finite: ${a.price}`);
      assert(Number.isFinite(a.size), `Book ask size not finite: ${a.size}`);
      assert(Number.isFinite(a.total), `Book ask total not finite: ${a.total}`);
    }

    const trades = await service.fetchRecentTrades('BTC/USDT', 2);
    for (const t of trades) {
      assert(Number.isFinite(t.price), `Trade price not finite: ${t.price}`);
      assert(Number.isFinite(t.size), `Trade size not finite: ${t.size}`);
    }

    service.destroy();
  } finally {
    globalThis.fetch = origFetch;
  }

  console.log('✅ TEST 2 PASSED: 100% of non-finite and hostile inputs sanitized safely.');

  // --------------------------------------------------------------------------
  // TEST 3: WebSocketManager.disconnect() Grace Timer Cleanup
  // --------------------------------------------------------------------------
  console.log('\n--- 3. Testing WebSocketManager.disconnect() Grace Timer Cleanup ---');

  class DummyWS {
    readyState = 1;
    send() {}
    close() { this.readyState = 3; }
  }

  const ws = new WebSocketManager({
    unsubGracePeriodMs: 200,
    webSocketFactory: () => new DummyWS() as any,
  });

  const unsubs = [
    ws.subscribeTicker('BTC/USDT', () => {}),
    ws.subscribeTicker('ETH/USDT', () => {}),
    ws.subscribeTicker('SOL/USDT', () => {}),
    ws.subscribeCandles('BTC/USDT', '1h', () => {}),
    ws.subscribeCandles('ETH/USDT', '1m', () => {}),
  ];

  // Trigger unsubscriptions to arm grace timers
  for (const unsub of unsubs) {
    unsub();
  }

  const subs = (ws as any).subscriptions;
  assert(subs.size === 5, `Expected 5 subscriptions, got ${subs.size}`);

  // Verify all 5 have active grace timers
  let armedTimers = 0;
  for (const entry of subs.values()) {
    if (entry.graceTimer !== null) armedTimers++;
  }
  assert(armedTimers === 5, `Expected 5 armed grace timers, got ${armedTimers}`);
  console.log(`[Result 3] Armed grace timers before disconnect: ${armedTimers} / 5`);

  // Disconnect
  ws.disconnect();

  // Verify all grace timers were set to null
  let remainingTimers = 0;
  for (const entry of subs.values()) {
    if (entry.graceTimer !== null) remainingTimers++;
  }
  assert(remainingTimers === 0, `Expected 0 remaining grace timers after disconnect, got ${remainingTimers}`);
  console.log(`[Result 3] Remaining grace timers immediately after disconnect: ${remainingTimers} / 5`);

  // Wait 350ms (longer than the 200ms grace period)
  await new Promise((r) => setTimeout(r, 350));

  // Verify no delayed deletion occurred
  assert(subs.size === 5, `Subscriptions size changed after timeout! Expected 5, got ${subs.size}`);
  console.log(`[Result 3] Subscriptions size 350ms post-disconnect: ${subs.size} (No rogue background deletion)`);

  // Verify unsubscription idempotency
  let duplicateCallsWithoutThrow = 0;
  for (let i = 0; i < 20; i++) {
    unsubs[0]();
    duplicateCallsWithoutThrow++;
  }
  assert(duplicateCallsWithoutThrow === 20, 'Idempotent unsub threw error');
  console.log('✅ TEST 3 PASSED: WebSocketManager.disconnect() clears all grace timers with zero leakage.');

  // --------------------------------------------------------------------------
  // TEST 4: MarketDataService Preserves Injected CircuitBreaker State
  // --------------------------------------------------------------------------
  console.log('\n--- 4. Testing MarketDataService Injected CircuitBreaker Preservation ---');

  const states: ConnectionState[] = [
    'OFFLINE_SIMULATION',
    'REST_POLLING',
    'DEGRADED_FALLBACK',
    'LIVE_WEBSOCKET',
  ];

  for (const state of states) {
    const cb = new CircuitBreaker();
    cb.setConnectionState(state);

    // Positional argument injection
    const s1 = new MarketDataService(undefined, cb);
    assert(s1.getConnectionState() === state, `Positional injection failed for ${state}: got ${s1.getConnectionState()}`);
    assert(cb.getConnectionState() === state, `cb state altered for ${state}: got ${cb.getConnectionState()}`);
    s1.destroy();

    // Options object injection
    const cbOpt = new CircuitBreaker();
    cbOpt.setConnectionState(state);
    const s2 = new MarketDataService({ circuitBreaker: cbOpt });
    assert(s2.getConnectionState() === state, `Options injection failed for ${state}: got ${s2.getConnectionState()}`);
    assert(cbOpt.getConnectionState() === state, `cbOpt state altered for ${state}: got ${cbOpt.getConnectionState()}`);
    s2.destroy();

    console.log(`[Result 4] Preserved state '${state}' across positional and options constructors.`);
  }

  // Verify online / offline detection when navigator.onLine is explicitly defined
  Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true });
  const onlineService = new MarketDataService();
  assert(onlineService.getConnectionState() === 'LIVE_WEBSOCKET', `Online state unexpected: ${onlineService.getConnectionState()}`);
  onlineService.destroy();

  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
  const offlineService = new MarketDataService();
  assert(offlineService.getConnectionState() === 'OFFLINE_SIMULATION', `Offline state unexpected: ${offlineService.getConnectionState()}`);
  offlineService.destroy();

  console.log('✅ TEST 4 PASSED: Injected CircuitBreaker state preserved accurately in all scenarios.');

  console.log('\n================================================================');
  console.log('ALL 4 DEFECT REMEDIATIONS CONFIRMED 100% EMPIRICALLY VERIFIED');
  console.log('================================================================\n');
}

runEmpiricalProbe().catch((err) => {
  console.error('Fatal probe error:', err);
  process.exit(1);
});
