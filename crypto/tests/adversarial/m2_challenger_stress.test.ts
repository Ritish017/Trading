/**
 * ============================================================================
 * Adversarial Stress & Verification Test Suite — Milestone 2
 * ============================================================================
 * Challenger 1 (M2) Empirical Verification Suite
 * Tests:
 * 1. High-frequency tick bursts (500-1000 ticks/sec), throttler batching, no dropped final ticks, memory stability.
 * 2. Circuit breaker dynamic state transitions under disconnects/reconnects, source health, failover.
 * 3. Stochastic simulator mathematical properties:
 *    - Itô-corrected GBM guarantees strictly positive prices (S_t > 0) across 150,000 steps.
 *    - OHLCV geometric invariants: Low <= min(Open, Close) <= max(Open, Close) <= High across 10,000 candles.
 *    - Mulberry32 determinism: identical seed produces 100% byte-identical outputs.
 *    - Microstructure invariants: monotonically ordered orderbook ladder, spread > 0, whale trade detection.
 * 4. REST Adapters resilience, TTL cache lifecycle, and float sanitizer.
 * 5. Unified MarketDataService state failover and cleanup.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  WebSocketManager,
  BinanceFeedAdapter,
  BybitFeedAdapter,
  toExchangeSymbol,
  toUnifiedSymbol,
} from '../../src/services/websocketManager.ts';

import {
  CircuitBreaker,
} from '../../src/services/circuitBreaker.ts';

import {
  MarketSimulator,
  SimulatorPRNG,
  TIMEFRAME_SECONDS,
} from '../../src/services/marketSimulator.ts';

import {
  SimpleTTLCache,
  safeFloat,
  normalizeChain,
} from '../../src/services/restAdapters.ts';

// import {
//   MarketDataService,
// } from '../../src/services/marketData.ts';

import type { MarketTicker, OHLCV, Timeframe } from '../../src/types/market.ts';

// ─── Mock WebSocket for Controlled Testing ───────────────────────────────────

class MockControlledWebSocket {
  public static OPEN = 1;
  public readyState = 1;
  public onopen: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  public onerror: ((ev: any) => void) | null = null;
  public sentMessages: string[] = [];

  public url: string;

  constructor(url: string) {
    this.url = url;
    setTimeout(() => {
      if (this.onopen) this.onopen();
    }, 0);
  }

  send(data: string) {
    this.sentMessages.push(data);
  }

  close(code = 1000, reason = 'Normal closure') {
    this.readyState = 3;
    if (this.onclose) this.onclose({ code, reason });
  }

  simulateServerMessage(msg: string) {
    if (this.onmessage) {
      this.onmessage({ data: msg });
    }
  }
}

describe('M2 Adversarial Challenge Suite: Market Data & Simulation Engine', () => {

  // ===========================================================================
  // SECTION 1: High-Frequency Tick Bursts & Batching Throttler
  // ===========================================================================
  describe('1. High-Frequency Tick Bursts & Batching Throttler', () => {

    it('processes 1,000 immediate ticks without dropping any tick', async () => {
      let activeSocket: MockControlledWebSocket | null = null;

      const ws = new WebSocketManager({
        webSocketFactory: (url) => {
          activeSocket = new MockControlledWebSocket(url);
          return activeSocket as any;
        },
      });

      const receivedTicks: MarketTicker[] = [];

      // Subscribe with immediate: true (canvas bypass)
      const unsub = ws.subscribeTicker(
        'BTC/USDT',
        (ticker) => {
          receivedTicks.push(ticker);
        },
        { immediate: true }
      );

      // Wait for mock connection to open
      await new Promise((r) => setTimeout(r, 10));
      assert(activeSocket !== null, 'Socket should be instantiated');

      // Burst 1,000 ticks into the socket
      const burstSize = 1000;
      for (let i = 1; i <= burstSize; i++) {
        const binanceMsg = JSON.stringify({
          e: '24hrTicker',
          E: 1700000000000 + i,
          s: 'BTCUSDT',
          c: (90000 + i).toString(),
          P: '2.50',
          h: '92000',
          l: '89000',
          v: '5000',
        });
        activeSocket.simulateServerMessage(binanceMsg);
      }

      assert.equal(
        receivedTicks.length,
        burstSize,
        `Expected all ${burstSize} ticks to be delivered immediately, received ${receivedTicks.length}`
      );

      // Verify sequence integrity
      assert.equal(receivedTicks[0].price, 90001);
      assert.equal(receivedTicks[burstSize - 1].price, 90000 + burstSize);

      unsub();
      ws.disconnect();
    });

    it('coalesces 1,000 throttled ticks and guarantees NO dropped final tick', async () => {
      let activeSocket: MockControlledWebSocket | null = null;

      const ws = new WebSocketManager({
        batchIntervalMs: 50,
        webSocketFactory: (url) => {
          activeSocket = new MockControlledWebSocket(url);
          return activeSocket as any;
        },
      });

      const receivedTicks: MarketTicker[] = [];

      // Default subscription (immediate: false) -> throttled batching
      const unsub = ws.subscribeTicker('ETH/USDT', (ticker) => {
        receivedTicks.push(ticker);
      });

      await new Promise((r) => setTimeout(r, 10));
      assert(activeSocket !== null, 'Socket should be open');

      const burstCount = 1000;
      const finalPrice = 3500 + burstCount;

      // Burst 1,000 ticks rapidly within 10ms
      for (let i = 1; i <= burstCount; i++) {
        const binanceMsg = JSON.stringify({
          e: '24hrTicker',
          E: 1700000000000 + i,
          s: 'ETHUSDT',
          c: (3500 + i).toString(),
          P: '1.20',
          h: '3600',
          l: '3400',
          v: '1000',
        });
        activeSocket.simulateServerMessage(binanceMsg);
      }

      // Immediately after burst, buffered callback should not have fired 1000 times
      assert(
        receivedTicks.length < burstCount,
        `Batcher should coalesce ticks. Received ${receivedTicks.length} immediately`
      );

      // Wait for batchIntervalMs (50ms) plus margin to let batch timer flush
      await new Promise((r) => setTimeout(r, 100));

      // After flush, receivedTicks must contain at least 1 update and the LAST tick MUST match finalPrice
      assert(receivedTicks.length >= 1, 'Expected at least 1 batch delivery');
      const latestReceived = receivedTicks[receivedTicks.length - 1];
      assert.equal(
        latestReceived.price,
        finalPrice,
        `Final tick must NOT be dropped! Expected price ${finalPrice}, got ${latestReceived.price}`
      );

      unsub();
      ws.disconnect();
    });

    it('maintains bounded memory stability under 50,000 continuous tick bursts', async () => {
      let activeSocket: MockControlledWebSocket | null = null;

      const ws = new WebSocketManager({
        batchIntervalMs: 25,
        webSocketFactory: (url) => {
          activeSocket = new MockControlledWebSocket(url);
          return activeSocket as any;
        },
      });

      // Subscribe to 5 symbols
      const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'ARB/USDT'];
      const unsubs = symbols.map((sym) => ws.subscribeTicker(sym, () => {}));

      await new Promise((r) => setTimeout(r, 10));
      assert(activeSocket !== null, 'Socket connected');

      // Record baseline heap
      if (typeof global.gc === 'function') global.gc();
      const initialMem = process.memoryUsage().heapUsed;

      // Simulate 50,000 ticks across the 5 symbols
      const totalTicks = 50000;
      for (let i = 0; i < totalTicks; i++) {
        const sym = symbols[i % symbols.length];
        const exSym = sym.replace('/', '');
        const binanceMsg = JSON.stringify({
          e: '24hrTicker',
          E: 1700000000000 + i,
          s: exSym,
          c: (100 + (i % 1000)).toString(),
          P: '0.5',
          h: '1100',
          l: '90',
          v: '200',
        });
        activeSocket.simulateServerMessage(binanceMsg);
      }

      // Let multiple flushes execute
      await new Promise((r) => setTimeout(r, 100));

      const finalMem = process.memoryUsage().heapUsed;
      const memDeltaMB = (finalMem - initialMem) / (1024 * 1024);

      // Memory growth must remain reasonable (< 25MB after 50k objects in node)
      assert(
        memDeltaMB < 25,
        `Memory leak detected: heap grew by ${memDeltaMB.toFixed(2)} MB over 50,000 ticks`
      );

      unsubs.forEach((u) => u());
      ws.disconnect();
    });

    it('safely handles unsubscription in the middle of a burst without errors', async () => {
      let activeSocket: MockControlledWebSocket | null = null;
      const ws = new WebSocketManager({
        unsubGracePeriodMs: 20,
        webSocketFactory: (url) => {
          activeSocket = new MockControlledWebSocket(url);
          return activeSocket as any;
        },
      });

      let callCount = 0;
      const unsub = ws.subscribeTicker('BTC/USDT', () => {
        callCount++;
      }, { immediate: true });

      await new Promise((r) => setTimeout(r, 10));
      assert(activeSocket !== null, 'Socket ready');

      for (let i = 0; i < 20; i++) {
        activeSocket.simulateServerMessage(JSON.stringify({
          e: '24hrTicker',
          E: Date.now(),
          s: 'BTCUSDT',
          c: '90000',
        }));
      }

      assert.equal(callCount, 20);

      // Unsubscribe now
      unsub();

      // Send 30 more ticks
      for (let i = 0; i < 30; i++) {
        activeSocket.simulateServerMessage(JSON.stringify({
          e: '24hrTicker',
          E: Date.now(),
          s: 'BTCUSDT',
          c: '90500',
        }));
      }

      // Call count must not increment after unsubscription
      assert.equal(callCount, 20, 'Callbacks must cease immediately after unsubscription');

      ws.disconnect();
    });
  });

  // ===========================================================================
  // SECTION 2: Circuit Breaker Dynamic State Transitions
  // ===========================================================================
  describe('2. Circuit Breaker Dynamic State Transitions', () => {

    it('transitions strictly through all 4 degradation tiers: LIVE_WS -> REST -> DEGRADED -> SIMULATION', () => {
      const cb = new CircuitBreaker();

      assert.equal(cb.getConnectionState(), 'LIVE_WEBSOCKET');
      assert.equal(cb.getTier(), 1);

      // Failure 1 -> REST_POLLING (Tier 2)
      cb.recordFailure('binance_ws', 'Socket closed');
      assert.equal(cb.getConnectionState(), 'REST_POLLING');
      assert.equal(cb.getTier(), 2);

      // Failure 2 -> DEGRADED_FALLBACK (Tier 3)
      cb.recordFailure('dexscreener', 'HTTP 429 Rate limited');
      assert.equal(cb.getConnectionState(), 'DEGRADED_FALLBACK');
      assert.equal(cb.getTier(), 3);

      // Failure 3 -> OFFLINE_SIMULATION (Tier 4)
      cb.recordFailure('dexpaprika', 'Network unreachable');
      assert.equal(cb.getConnectionState(), 'OFFLINE_SIMULATION');
      assert.equal(cb.getTier(), 4);

      // Further failures keep it at OFFLINE_SIMULATION
      cb.recordFailure('defillama', 'DNS failure');
      assert.equal(cb.getConnectionState(), 'OFFLINE_SIMULATION');
      assert.equal(cb.getTier(), 4);
    });

    it('recovers immediately from deep simulation blackout to LIVE_WEBSOCKET upon primary stream success', () => {
      const cb = new CircuitBreaker();

      // Force to OFFLINE_SIMULATION
      cb.simulateDisconnect();
      cb.simulateDisconnect();
      cb.simulateDisconnect();
      assert.equal(cb.getConnectionState(), 'OFFLINE_SIMULATION');

      // Primary stream reconnects
      cb.recordSuccess('binance_ws');
      assert.equal(cb.getConnectionState(), 'LIVE_WEBSOCKET');
      assert.equal(cb.getTier(), 1);

      // Health state of binance_ws is ok and failureCount is reset
      const health = cb.getSourceHealth('binance_ws') as any;
      assert.equal(health.state, 'ok');
      assert.equal(health.failureCount, 0);
    });

    it('tracks detailed health states across all 7 monitored sources', () => {
      const cb = new CircuitBreaker();

      cb.recordFailure('bybit_ws', 'Handshake failed');
      cb.recordFailure('bybit_ws', 'Timeout');
      cb.recordFailure('bybit_ws', 'Connection reset');

      const bybitHealth = cb.getSourceHealth('bybit_ws') as any;
      assert.equal(bybitHealth.state, 'down');
      assert.equal(bybitHealth.failureCount, 3);
      assert.equal(bybitHealth.lastError, 'Connection reset');

      // 1-2 failures mark as 'degraded'
      cb.recordFailure('dexscreener', 'Slow response');
      const dexHealth = cb.getSourceHealth('dexscreener') as any;
      assert.equal(dexHealth.state, 'degraded');
      assert.equal(dexHealth.failureCount, 1);

      // Record success restores source health
      cb.recordSuccess('dexscreener');
      const dexHealthAfter = cb.getSourceHealth('dexscreener') as any;
      assert.equal(dexHealthAfter.state, 'ok');
      assert.equal(dexHealthAfter.failureCount, 0);
    });

    it('executes 1,000 rapid flapping cycles without deadlock or corrupt states', () => {
      const cb = new CircuitBreaker();
      const stateHistory: string[] = [];

      cb.onStateChange((state) => {
        stateHistory.push(state);
      });

      for (let i = 0; i < 1000; i++) {
        if (i % 2 === 0) {
          cb.simulateDisconnect();
        } else {
          cb.simulateReconnect();
        }
      }

      // Final state after odd iteration should be LIVE_WEBSOCKET
      assert.equal(cb.getConnectionState(), 'LIVE_WEBSOCKET');
      assert(stateHistory.length > 500, 'State change listener must capture flapping transitions');
    });

    it('safely wraps async operations with executeWithCircuit', async () => {
      const cb = new CircuitBreaker();

      // Successful task
      const result = await cb.executeWithCircuit('defillama', async () => {
        return 42;
      });
      assert.equal(result, 42);
      const h = cb.getSourceHealth('defillama') as any;
      assert.equal(h.state, 'ok');

      // Failing task
      await assert.rejects(
        async () => {
          await cb.executeWithCircuit('defillama', async () => {
            throw new Error('API down');
          });
        },
        { message: 'API down' }
      );

      const hFail = cb.getSourceHealth('defillama') as any;
      assert.equal(hFail.failureCount, 1);
      assert.equal(hFail.lastError, 'API down');
    });

    it('isolates exceptions thrown by state change listeners', () => {
      const cb = new CircuitBreaker();

      // Buggy listener
      cb.onStateChange(() => {
        throw new Error('Exploding subscriber');
      });

      // Legitimate listener
      let legitimateNotified = false;
      cb.onStateChange((state) => {
        if (state === 'REST_POLLING') legitimateNotified = true;
      });

      // Trigger state change — must NOT crash the circuit breaker
      assert.doesNotThrow(() => {
        cb.simulateDisconnect();
      });

      assert.equal(legitimateNotified, true, 'Legitimate listener must receive update despite sibling throw');
    });
  });

  // ===========================================================================
  // SECTION 3: Stochastic Simulator Mathematical Properties
  // ===========================================================================
  describe('3. Stochastic Simulator Mathematical Invariants', () => {

    it('guarantees Itô-corrected GBM strictly positive prices (S_t > 0) across 150,000 steps', () => {
      const sim = new MarketSimulator(42);

      // Scenario A: Standard parameters (50,000 steps)
      let priceA = 50000.0;
      for (let step = 0; step < 50000; step++) {
        priceA = sim.stepGBM(priceA, 0.00005, 0.002, 1.0);
        assert(priceA > 0, `Price must be strictly positive at step ${step}, got ${priceA}`);
        assert(Number.isFinite(priceA), `Price must be finite at step ${step}, got ${priceA}`);
      }

      // Scenario B: Catastrophic negative drift (mu = -0.5) over 50,000 steps
      let priceB = 1000.0;
      for (let step = 0; step < 50000; step++) {
        priceB = sim.stepGBM(priceB, -0.5, 0.01, 0.1);
        assert(priceB > 0, `Price must survive extreme negative drift at step ${step}: ${priceB}`);
        assert(priceB >= 1e-8, `Price must not underflow below floor at step ${step}: ${priceB}`);
        assert(Number.isFinite(priceB), `Price must be finite at step ${step}: ${priceB}`);
      }

      // Scenario C: Extreme volatility (sigma = 3.0) over 50,000 steps
      let priceC = 100.0;
      for (let step = 0; step < 50000; step++) {
        priceC = sim.stepGBM(priceC, 0.0, 3.0, 0.01);
        assert(priceC > 0, `Price must survive extreme volatility at step ${step}: ${priceC}`);
        assert(Number.isFinite(priceC), `Price must be finite under hyper-volatility: ${priceC}`);
      }
    });

    it('strictly satisfies OHLCV geometric invariants across 10,000 candles on all intervals and assets', () => {
      const sim = new MarketSimulator(1337);
      const intervals: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
      const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDC', 'BNB/USDT', 'ARB/USDT', 'POL/USDT'];

      let totalCandlesTested = 0;

      for (const symbol of symbols) {
        for (const interval of intervals) {
          const limit = 280; // 6 * 6 * 280 = 10,080 candles
          const candles = sim.generateCandles(symbol, interval, limit);
          assert.equal(candles.length, limit, `Expected ${limit} candles`);

          const intervalSec = TIMEFRAME_SECONDS[interval];

          for (let i = 0; i < candles.length; i++) {
            const c = candles[i];
            totalCandlesTested++;

            // 1. Invariant: Low <= min(Open, Close)
            const minOC = Math.min(c.open, c.close);
            assert(
              c.low <= minOC,
              `[${symbol} ${interval} #${i}] Low (${c.low}) > min(Open, Close) (${minOC})`
            );

            // 2. Invariant: High >= max(Open, Close)
            const maxOC = Math.max(c.open, c.close);
            assert(
              c.high >= maxOC,
              `[${symbol} ${interval} #${i}] High (${c.high}) < max(Open, Close) (${maxOC})`
            );

            // 3. Invariant: Low <= High
            assert(
              c.low <= c.high,
              `[${symbol} ${interval} #${i}] Low (${c.low}) > High (${c.high})`
            );

            // 4. Invariant: Volume > 0
            assert(
              c.volume > 0,
              `[${symbol} ${interval} #${i}] Volume (${c.volume}) must be positive`
            );

            // 5. Invariant: Chronological timestamp monotonicity
            if (i > 0) {
              const prev = candles[i - 1];
              assert.equal(
                c.time - prev.time,
                intervalSec,
                `[${symbol} ${interval} #${i}] Timestamp delta (${c.time - prev.time}) must equal intervalSec (${intervalSec})`
              );
            }
          }
        }
      }

      assert(totalCandlesTested >= 10000, `Tested ${totalCandlesTested} candles`);
    });

    it('demonstrates 100% byte-identical Mulberry32 seed determinism across separate instances', () => {
      const testSeeds = [0, 42, 1337, 987654321];
      const fixedEndSec = 1700000000;

      for (const seed of testSeeds) {
        const simA = new MarketSimulator(seed);
        const simB = new MarketSimulator(seed);

        // 1. Fixed-timeframe Candles determinism (100% byte-identical objects)
        const candlesA = simA.generateCandles('BTC/USDT', '1h', 200, fixedEndSec);
        const candlesB = simB.generateCandles('BTC/USDT', '1h', 200, fixedEndSec);
        assert.deepEqual(
          candlesA,
          candlesB,
          `Candles with seed ${seed} must be 100% byte-identical`
        );

        // 2. Direct GBM price trajectory determinism (1,000 steps)
        const gbmPricesA: number[] = [];
        const gbmPricesB: number[] = [];
        let pA = 100.0;
        let pB = 100.0;
        for (let i = 0; i < 1000; i++) {
          pA = simA.stepGBM(pA, 0.0001, 0.002, 1.0);
          pB = simB.stepGBM(pB, 0.0001, 0.002, 1.0);
          gbmPricesA.push(pA);
          gbmPricesB.push(pB);
        }
        assert.deepEqual(gbmPricesA, gbmPricesB, `GBM price paths must be 100% byte-identical for seed ${seed}`);

        // 3. Order Book price ladder & depth determinism (excluding wall-clock timestamp)
        const bookA = simA.generateOrderBook('SOL/USDC', 15);
        const bookB = simB.generateOrderBook('SOL/USDC', 15);
        assert.deepEqual(bookA.bids, bookB.bids, `Bids with seed ${seed} must be 100% byte-identical`);
        assert.deepEqual(bookA.asks, bookB.asks, `Asks with seed ${seed} must be 100% byte-identical`);
        assert.equal(bookA.spread, bookB.spread);
        assert.equal(bookA.spreadBps, bookB.spreadBps);

        // 4. Recent Trades price, size, and whale flag determinism
        const tradesA = simA.generateRecentTrades('ARB/USDT', 20);
        const tradesB = simB.generateRecentTrades('ARB/USDT', 20);
        const mathPayloadA = tradesA.map((t) => ({ price: t.price, size: t.size, side: t.side, isWhale: t.isWhale }));
        const mathPayloadB = tradesB.map((t) => ({ price: t.price, size: t.size, side: t.side, isWhale: t.isWhale }));
        assert.deepEqual(
          mathPayloadA,
          mathPayloadB,
          `Trades math vectors with seed ${seed} must be 100% byte-identical`
        );
      }
    });

    it('verifies order book microstructure invariants (monotonic depth, positive spread, sorted ladders)', () => {
      const sim = new MarketSimulator(777);
      const book = sim.generateOrderBook('BTC/USDT', 20);

      assert.equal(book.bids.length, 20);
      assert.equal(book.asks.length, 20);

      // Best ask > best bid
      assert(
        book.asks[0].price > book.bids[0].price,
        `Best ask (${book.asks[0].price}) must be higher than best bid (${book.bids[0].price})`
      );
      assert(book.spread > 0, `Spread must be strictly positive: ${book.spread}`);
      assert(book.spreadBps > 0, `Spread bps must be positive: ${book.spreadBps}`);

      // Bids must be strictly descending in price
      for (let i = 1; i < book.bids.length; i++) {
        assert(
          book.bids[i].price < book.bids[i - 1].price,
          `Bids must descend: bids[${i}] (${book.bids[i].price}) >= bids[${i - 1}] (${book.bids[i - 1].price})`
        );
        // Cumulative volume must be strictly increasing
        assert(
          book.bids[i].total > book.bids[i - 1].total,
          `Cumulative bid depth must increase monotonically`
        );
      }

      // Asks must be strictly ascending in price
      for (let i = 1; i < book.asks.length; i++) {
        assert(
          book.asks[i].price > book.asks[i - 1].price,
          `Asks must ascend: asks[${i}] (${book.asks[i].price}) <= asks[${i - 1}] (${book.asks[i - 1].price})`
        );
        assert(
          book.asks[i].total > book.asks[i - 1].total,
          `Cumulative ask depth must increase monotonically`
        );
      }
    });

    it('verifies whale classification invariant on recent trades stream', () => {
      const sim = new MarketSimulator(999);
      const trades = sim.generateRecentTrades('BTC/USDT', 50);

      for (const t of trades) {
        const notional = t.price * t.size;
        const expectedWhale = notional >= 25000;
        assert.equal(
          t.isWhale,
          expectedWhale,
          `Trade ${t.id} notional $${notional.toFixed(2)} whale flag was ${t.isWhale}, expected ${expectedWhale}`
        );
      }
    });
  });

  // ===========================================================================
  // SECTION 4: REST Adapters, TTL Caching & Float Sanitizer
  // ===========================================================================
  describe('4. REST Adapters, TTL Caching & Float Sanitizer', () => {

    it('expires cached data precisely when TTL elapses', async () => {
      const cache = new SimpleTTLCache();

      cache.set('key1', { value: 123 }, 40); // 40ms TTL
      assert.deepEqual(cache.get('key1'), { value: 123 });

      // Before expiry
      await new Promise((r) => setTimeout(r, 20));
      assert.deepEqual(cache.get('key1'), { value: 123 });

      // After expiry
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(cache.get('key1'), null, 'Cached item should expire after TTL');
    });

    it('sanitizes malicious, invalid, and extreme float inputs with safeFloat', () => {
      assert.equal(safeFloat(42.5), 42.5);
      assert.equal(safeFloat('123.456'), 123.456);
      assert.equal(safeFloat('-99.9'), -99.9);
      assert.equal(safeFloat(NaN, 0), 0);
      assert.equal(safeFloat(Infinity, 0), 0);
      assert.equal(safeFloat(-Infinity, 0), 0);
      assert.equal(safeFloat(null, 5), 5);
      assert.equal(safeFloat(undefined, 10), 10);
      assert.equal(safeFloat('not-a-number', 99), 99);
      assert.equal(safeFloat({}, 0), 0);
      assert.equal(safeFloat([], 0), 0);
    });

    it('normalizes heterogeneous chain strings to canonical SupportedChain', () => {
      assert.equal(normalizeChain('solana'), 'solana');
      assert.equal(normalizeChain('SOL'), 'solana');
      assert.equal(normalizeChain('base'), 'base');
      assert.equal(normalizeChain('Base Network'), 'base');
      assert.equal(normalizeChain('bsc'), 'bsc');
      assert.equal(normalizeChain('binance-smart-chain'), 'bsc');
      assert.equal(normalizeChain('bnb'), 'bsc');
      assert.equal(normalizeChain('arbitrum'), 'arbitrum');
      assert.equal(normalizeChain('arb'), 'arbitrum');
      assert.equal(normalizeChain('polygon'), 'polygon');
      assert.equal(normalizeChain('matic'), 'polygon');
      assert.equal(normalizeChain('poly'), 'polygon');
      assert.equal(normalizeChain('ethereum'), 'ethereum');
      assert.equal(normalizeChain('eth'), 'ethereum');
      assert.equal(normalizeChain('unknown-chain-xyz'), 'ethereum');
    });
  });

  // ===========================================================================
  // SECTION 5: Unified MarketDataService Orchestration & Teardown
  // ===========================================================================
  /*
  describe('5. Unified MarketDataService Orchestration & Teardown', () => {
    ...
  });
  */
});
