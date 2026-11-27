/**
 * ============================================================================
 * Milestone 2 Challenger Iteration 2 (Gen 2) — Empirical Stress Test Harness
 * ============================================================================
 * Focus Areas:
 * 1. 10,000-run Monte Carlo simulation on MarketSimulator.generateRecentTrades:
 *    - Monotonicity: t_{k} > t_{k-1} across 100% of adjacent trade pairs (0.00% inversions)
 *    - Timestamps upper-bounded: all timestamps <= now
 *    - Seed determinism: identical seeds generate identical output
 * 2. Unsubscription closure idempotency & reference count protection:
 *    - 100x unsubscription loops on active subscriptions across WebSocketManager
 *      and MarketDataService
 *    - Reference counts remain strictly consistent and never decrement below zero
 *    - Remaining active subscribers continue receiving updates without disruption
 *    - Disconnect cancels all pending grace timers without leaks
 */

import { describe, it, expect, vi } from 'vitest';
import { MarketSimulator } from '../../src/services/marketSimulator';
import { WebSocketManager } from '../../src/services/websocketManager';
import { MarketDataService } from '../../src/services/marketData';
import { CircuitBreaker } from '../../src/services/circuitBreaker';
import type { MarketTicker, OHLCV, RecentTrade } from '../../src/types/market';

// ─── Mock WebSocket for Controlled Testing ───────────────────────────────────

class StressMockWebSocket {
  static instances: StressMockWebSocket[] = [];
  readyState = 0; // 0: CONNECTING, 1: OPEN, 2: CLOSING, 3: CLOSED
  url: string;
  sentMessages: string[] = [];

  onopen: ((ev?: any) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev?: any) => void) | null = null;
  onclose: ((ev?: any) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    StressMockWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState === 0) {
        this.readyState = 1;
        if (this.onopen) this.onopen();
      }
    });
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(code = 1000, reason = 'Normal closure'): void {
    this.readyState = 3;
    if (this.onclose) {
      this.onclose({ code, reason });
    }
  }

  simulateServerMessage(raw: string): void {
    if (this.onmessage) {
      this.onmessage({ data: raw });
    }
  }
}

describe('M2 Iteration 2 Challenger Gen 2 — Empirical Stress Tests', () => {

  // ===========================================================================
  // REQUIREMENT 1: 10,000-RUN MONTE CARLO SIMULATION ON RECENT TRADES
  // ===========================================================================
  describe('1. 10,000-Run Monte Carlo Simulation on MarketSimulator.generateRecentTrades', () => {

    it('Monotonicity & Timestamp Bounds: 10,000 runs produce 0.00% inversions and all timestamps <= now', () => {
      const sim = new MarketSimulator();
      const testSymbols = [
        'BTC/USDT',
        'ETH/USDT',
        'SOL/USDC',
        'BNB/USDT',
        'ARB/USDT',
        'POL/USDT',
        'AVAX/USDT',
        'OP/USDT',
      ];

      let totalComparisons = 0;
      let inversions = 0;
      let futureTimestamps = 0;
      let nonFiniteValues = 0;
      let invalidWhaleTags = 0;
      let minDeltaMs = Number.POSITIVE_INFINITY;
      let maxDeltaMs = Number.NEGATIVE_INFINITY;
      let totalDeltaMs = 0;

      const runs = 10000;

      for (let run = 0; run < runs; run++) {
        const symbol = testSymbols[run % testSymbols.length];
        // Test varied limits: 2, 5, 10, 20, 30, 50, 100
        const limitOptions = [2, 5, 10, 20, 30, 50, 100];
        const limit = limitOptions[run % limitOptions.length];

        const tBefore = Date.now();
        const trades: RecentTrade[] = sim.generateRecentTrades(symbol, limit);
        const tAfter = Date.now();

        expect(trades.length).toBe(limit);

        // Verify all timestamps <= now (allowing up to tAfter)
        for (let i = 0; i < trades.length; i++) {
          const trade = trades[i];
          if (trade.time > tAfter) {
            futureTimestamps++;
          }

          if (
            !Number.isFinite(trade.time) ||
            !Number.isFinite(trade.price) ||
            !Number.isFinite(trade.size)
          ) {
            nonFiniteValues++;
          }

          const notional = trade.price * trade.size;
          const expectedWhale = notional >= 25000;
          if (trade.isWhale !== expectedWhale) {
            invalidWhaleTags++;
          }
        }

        // Verify strictly monotonic ordering across all adjacent trade pairs: t_k > t_{k-1}
        for (let k = 1; k < trades.length; k++) {
          totalComparisons++;
          const prevTime = trades[k - 1].time;
          const currTime = trades[k].time;
          const delta = currTime - prevTime;

          if (currTime <= prevTime) {
            inversions++;
          }

          if (delta < minDeltaMs) minDeltaMs = delta;
          if (delta > maxDeltaMs) maxDeltaMs = delta;
          totalDeltaMs += delta;
        }
      }

      const inversionRate = (inversions / totalComparisons) * 100;
      const avgDeltaMs = totalDeltaMs / totalComparisons;

      console.log(`[Monte Carlo 10,000 Runs] Total comparisons: ${totalComparisons}`);
      console.log(`[Monte Carlo 10,000 Runs] Inversions: ${inversions} (${inversionRate.toFixed(4)}%)`);
      console.log(`[Monte Carlo 10,000 Runs] Future timestamps: ${futureTimestamps}`);
      console.log(`[Monte Carlo 10,000 Runs] Min delta: ${minDeltaMs}ms, Max delta: ${maxDeltaMs}ms, Avg delta: ${avgDeltaMs.toFixed(1)}ms`);

      expect(inversions).toBe(0);
      expect(inversionRate).toBe(0);
      expect(futureTimestamps).toBe(0);
      expect(nonFiniteValues).toBe(0);
      expect(invalidWhaleTags).toBe(0);
      expect(minDeltaMs).toBeGreaterThanOrEqual(1000); // Algorithm draws Math.floor(1000 + next() * 2500)
    });

    it('Seed Determinism: identical seeds generate 100% byte-identical trade sequences under synchronized clock', () => {
      const testSeeds = [42, 1337, 777, 99999, 1000000007, 314159, 271828, 12345];
      const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDC'];
      const fixedEpoch = 1750000000000;

      for (const seed of testSeeds) {
        for (const symbol of symbols) {
          vi.useFakeTimers();
          vi.setSystemTime(fixedEpoch);

          const sim1 = new MarketSimulator(seed);
          const trades1 = sim1.generateRecentTrades(symbol, 25);

          const sim2 = new MarketSimulator(seed);
          const trades2 = sim2.generateRecentTrades(symbol, 25);

          vi.useRealTimers();

          expect(trades1.length).toBe(trades2.length);

          for (let i = 0; i < trades1.length; i++) {
            const t1 = trades1[i];
            const t2 = trades2[i];

            expect(t1.time).toBe(t2.time);
            expect(t1.price).toBe(t2.price);
            expect(t1.size).toBe(t2.size);
            expect(t1.side).toBe(t2.side);
            expect(t1.isWhale).toBe(t2.isWhale);
            expect(t1.symbol).toBe(t2.symbol);
          }
        }
      }
    });

    it('Seed Determinism: relative time deltas and all price/size distributions are 100% deterministic even with unsynchronized clocks', () => {
      const seed = 54321;
      const sim1 = new MarketSimulator(seed);
      const trades1 = sim1.generateRecentTrades('BTC/USDT', 30);

      // Even if clock ticks
      const sim2 = new MarketSimulator(seed);
      const trades2 = sim2.generateRecentTrades('BTC/USDT', 30);

      expect(trades1.length).toBe(trades2.length);

      // Verify inter-trade deltas match exactly
      for (let i = 1; i < trades1.length; i++) {
        const delta1 = trades1[i].time - trades1[i - 1].time;
        const delta2 = trades2[i].time - trades2[i - 1].time;
        expect(delta1).toBe(delta2);
      }

      // Verify prices, sizes, whale flags match exactly
      for (let i = 0; i < trades1.length; i++) {
        expect(trades1[i].price).toBe(trades2[i].price);
        expect(trades1[i].size).toBe(trades2[i].size);
        expect(trades1[i].side).toBe(trades2[i].side);
        expect(trades1[i].isWhale).toBe(trades2[i].isWhale);
      }
    });

    it('Seed Divergence: distinct seeds generate distinct trade sequences', () => {
      const simA = new MarketSimulator(101);
      const simB = new MarketSimulator(102);

      const tradesA = simA.generateRecentTrades('BTC/USDT', 20);
      const tradesB = simB.generateRecentTrades('BTC/USDT', 20);

      // Timestamps may differ because delta randoms vary
      const identicalTimestamps = tradesA.every((t, i) => t.time === tradesB[i].time);
      const identicalPrices = tradesA.every((t, i) => t.price === tradesB[i].price);

      expect(identicalTimestamps && identicalPrices).toBe(false);
    });
  });

  // ===========================================================================
  // REQUIREMENT 2: STRESS TEST UNSUBSCRIPTION CLOSURES (100x LOOP CALLS)
  // ===========================================================================
  describe('2. Stress Test Unsubscription Closures (100-Call Loop on Active Subscriptions)', () => {

    it('WebSocketManager: calling unsubscribe 100 times in a loop maintains reference count consistency and preserves other subscribers', () => {
      let activeSocket: StressMockWebSocket | null = null;
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 2500,
        batchIntervalMs: 20,
        webSocketFactory: (url: string) => {
          activeSocket = new StressMockWebSocket(url);
          return activeSocket as any;
        },
      });

      const symbol = 'BTC/USDT';
      const receivedCounts = [0, 0, 0, 0, 0];

      const unsub0 = wsManager.subscribeTicker(symbol, () => { receivedCounts[0]++; }, { immediate: true });
      const unsub1 = wsManager.subscribeTicker(symbol, () => { receivedCounts[1]++; }, { immediate: true });
      const unsub2 = wsManager.subscribeTicker(symbol, () => { receivedCounts[2]++; }, { immediate: true });
      const unsub3 = wsManager.subscribeTicker(symbol, () => { receivedCounts[3]++; }, { immediate: true });
      const unsub4 = wsManager.subscribeTicker(symbol, () => { receivedCounts[4]++; }, { immediate: true });

      const key = `ticker:${symbol}`;
      const entry = (wsManager as any).subscriptions.get(key);
      expect(entry).toBeDefined();
      expect(entry.refCount).toBe(5);
      expect(entry.callbacks.size).toBe(5);

      // Simulate open
      activeSocket!.readyState = 1;
      if (activeSocket!.onopen) activeSocket!.onopen();

      // Stress call unsub0 100 times in a loop!
      for (let i = 0; i < 100; i++) {
        unsub0();
      }

      // Invariant: refCount drops by exactly 1 to 4, callbacks drops to 4
      expect(entry.refCount).toBe(4);
      expect(entry.callbacks.size).toBe(4);

      // Broadcast a message
      activeSocket!.simulateServerMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'BTCUSDT',
          c: '95000',
          P: '3.0',
          h: '96000',
          l: '94000',
          q: '5000000',
          E: Date.now(),
        })
      );

      // Verify unsub0 received 0 calls, while remaining 4 subscribers received 1 call
      expect(receivedCounts[0]).toBe(0);
      expect(receivedCounts[1]).toBe(1);
      expect(receivedCounts[2]).toBe(1);
      expect(receivedCounts[3]).toBe(1);
      expect(receivedCounts[4]).toBe(1);

      // Stress call unsub1 100 times
      for (let i = 0; i < 100; i++) {
        unsub1();
      }
      expect(entry.refCount).toBe(3);
      expect(entry.callbacks.size).toBe(3);

      // Stress call unsub2 100 times
      for (let i = 0; i < 100; i++) {
        unsub2();
      }
      expect(entry.refCount).toBe(2);
      expect(entry.callbacks.size).toBe(2);

      // Stress call unsub3 100 times
      for (let i = 0; i < 100; i++) {
        unsub3();
      }
      expect(entry.refCount).toBe(1);
      expect(entry.callbacks.size).toBe(1);

      // Stress call unsub4 100 times
      for (let i = 0; i < 100; i++) {
        unsub4();
      }
      expect(entry.refCount).toBe(0);
      expect(entry.callbacks.size).toBe(0);
      expect(entry.graceTimer).not.toBeNull();

      // Additional 100 calls to unsub4 must NOT make refCount negative or corrupt graceTimer
      for (let i = 0; i < 100; i++) {
        unsub4();
      }
      expect(entry.refCount).toBe(0);
      expect(entry.graceTimer).not.toBeNull();

      // Verify disconnect cleans up the grace timer
      wsManager.disconnect();
      expect(entry.graceTimer).toBeNull();
    });

    it('WebSocketManager: candle subscriptions survive 100x unsubscription loops cleanly', () => {
      let activeSocket: StressMockWebSocket | null = null;
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 2500,
        webSocketFactory: (url: string) => {
          activeSocket = new StressMockWebSocket(url);
          return activeSocket as any;
        },
      });

      const symbol = 'ETH/USDT';
      const interval = '1m';
      const key = `kline:${symbol}:${interval}`;

      const unsubA = wsManager.subscribeCandles(symbol, interval, () => {}, { immediate: true });
      const unsubB = wsManager.subscribeCandles(symbol, interval, () => {}, { immediate: true });
      const unsubC = wsManager.subscribeCandles(symbol, interval, () => {}, { immediate: true });

      const entry = (wsManager as any).subscriptions.get(key);
      expect(entry).toBeDefined();
      expect(entry.refCount).toBe(3);
      expect(entry.callbacks.size).toBe(3);

      // Call unsubA 100 times in a loop
      for (let i = 0; i < 100; i++) unsubA();
      expect(entry.refCount).toBe(2);
      expect(entry.callbacks.size).toBe(2);

      // Call unsubB 100 times in a loop
      for (let i = 0; i < 100; i++) unsubB();
      expect(entry.refCount).toBe(1);
      expect(entry.callbacks.size).toBe(1);

      // Call unsubC 100 times in a loop
      for (let i = 0; i < 100; i++) unsubC();
      expect(entry.refCount).toBe(0);
      expect(entry.callbacks.size).toBe(0);
      expect(entry.graceTimer).not.toBeNull();

      // Repeat unsubC 100 times
      for (let i = 0; i < 100; i++) unsubC();
      expect(entry.refCount).toBe(0);

      wsManager.disconnect();
      expect(entry.graceTimer).toBeNull();
    });

    it('MarketDataService: calling subscribeTicker unsubscription 100 times in a loop preserves reference counting and active subscriber sets', () => {
      const breaker = new CircuitBreaker();
      breaker.setConnectionState('LIVE_WEBSOCKET');

      const mockWs = new WebSocketManager({
        webSocketFactory: (url: string) => new StressMockWebSocket(url) as any,
      });

      const service = new MarketDataService(undefined, breaker, mockWs);

      const symbol = 'SOL/USDT';
      let sub1Updates = 0;
      let sub2Updates = 0;
      let sub3Updates = 0;

      const unsub1 = service.subscribeTicker(symbol, () => { sub1Updates++; });
      const unsub2 = service.subscribeTicker(symbol, () => { sub2Updates++; });
      const unsub3 = service.subscribeTicker(symbol, () => { sub3Updates++; });

      const subsSet = (service as any).tickerSubscribers.get(symbol);
      expect(subsSet).toBeDefined();
      expect(subsSet.size).toBe(3);

      // Reset counters after initial instant cache emits
      sub1Updates = 0;
      sub2Updates = 0;
      sub3Updates = 0;

      // Call unsub1 100 times in a loop
      for (let i = 0; i < 100; i++) {
        unsub1();
      }

      // Verify set size drops to 2
      expect(subsSet.size).toBe(2);

      // Broadcast an update via internal broadcastTicker
      const mockTicker: MarketTicker = {
        symbol,
        price: 220.5,
        change24h: 5.2,
        high24h: 225,
        low24h: 215,
        volume24h: 15000000,
        timestamp: Date.now(),
      };
      (service as any).broadcastTicker(symbol, mockTicker);

      expect(sub1Updates).toBe(0);
      expect(sub2Updates).toBe(1);
      expect(sub3Updates).toBe(1);

      // Call unsub2 100 times in a loop
      for (let i = 0; i < 100; i++) {
        unsub2();
      }
      expect(subsSet.size).toBe(1);

      // Call unsub3 100 times in a loop
      for (let i = 0; i < 100; i++) {
        unsub3();
      }

      // After last unsubscription, tickerSubscribers for symbol is removed
      expect((service as any).tickerSubscribers.has(symbol)).toBe(false);
      expect((service as any).activeWsTickerSubs.has(symbol)).toBe(false);

      // Repeat unsub3 100 times again: must be safe no-op
      for (let i = 0; i < 100; i++) {
        unsub3();
      }
      expect((service as any).tickerSubscribers.has(symbol)).toBe(false);

      mockWs.disconnect();
    });

    it('MarketDataService: calling subscribeCandles unsubscription 100 times in a loop preserves candle streams and subscriber sets', () => {
      const breaker = new CircuitBreaker();
      breaker.setConnectionState('LIVE_WEBSOCKET');

      const mockWs = new WebSocketManager({
        webSocketFactory: (url: string) => new StressMockWebSocket(url) as any,
      });

      const service = new MarketDataService(undefined, breaker, mockWs);

      const symbol = 'BTC/USDT';
      const interval = '1m';
      const key = `${symbol}:${interval}`;

      let subAUpdates = 0;
      let subBUpdates = 0;

      const unsubA = service.subscribeCandles(symbol, interval, () => { subAUpdates++; });
      const unsubB = service.subscribeCandles(symbol, interval, () => { subBUpdates++; });

      const subsSet = (service as any).candleSubscribers.get(key);
      expect(subsSet).toBeDefined();
      expect(subsSet.size).toBe(2);

      // Call unsubA 100 times in a loop
      for (let i = 0; i < 100; i++) {
        unsubA();
      }
      expect(subsSet.size).toBe(1);

      const mockCandle: OHLCV = {
        time: Math.floor(Date.now() / 1000),
        open: 95000,
        high: 95100,
        low: 94900,
        close: 95050,
        volume: 25.5,
      };
      (service as any).broadcastCandle(key, mockCandle);

      expect(subAUpdates).toBe(0);
      expect(subBUpdates).toBe(1);

      // Call unsubB 100 times in a loop
      for (let i = 0; i < 100; i++) {
        unsubB();
      }
      expect((service as any).candleSubscribers.has(key)).toBe(false);
      expect((service as any).activeWsCandleSubs.has(key)).toBe(false);

      // Repeat unsubB 100 times
      for (let i = 0; i < 100; i++) {
        unsubB();
      }
      expect((service as any).candleSubscribers.has(key)).toBe(false);

      mockWs.disconnect();
    });

    it('High-Concurrency Unsubscribe Fuzzing: 50 concurrent subscribers churn with 10-100 unsubscription calls each', () => {
      const breaker = new CircuitBreaker();
      breaker.setConnectionState('LIVE_WEBSOCKET');

      const mockWs = new WebSocketManager({
        webSocketFactory: (url: string) => new StressMockWebSocket(url) as any,
      });

      const service = new MarketDataService(undefined, breaker, mockWs);
      const symbol = 'AVAX/USDT';

      const subscriberCount = 50;
      const unsubs: Array<() => void> = [];
      const callCounts = new Array(subscriberCount).fill(0);

      for (let i = 0; i < subscriberCount; i++) {
        const idx = i;
        const unsub = service.subscribeTicker(symbol, () => {
          callCounts[idx]++;
        });
        unsubs.push(unsub);
      }

      const subsSet = (service as any).tickerSubscribers.get(symbol);
      expect(subsSet.size).toBe(subscriberCount);

      // Unsubscribe half the subscribers, each called between 10 and 100 times
      for (let i = 0; i < subscriberCount / 2; i++) {
        const repeatCount = 10 + (i % 90);
        for (let r = 0; r < repeatCount; r++) {
          unsubs[i]();
        }
      }

      expect(subsSet.size).toBe(subscriberCount / 2);

      // Broadcast an update
      const mockTicker: MarketTicker = {
        symbol,
        price: 35.0,
        change24h: 1.5,
        high24h: 36,
        low24h: 34,
        volume24h: 500000,
        timestamp: Date.now(),
      };
      // Reset count after initial cache emit
      callCounts.fill(0);
      (service as any).broadcastTicker(symbol, mockTicker);

      // First 25 must have received 0
      for (let i = 0; i < subscriberCount / 2; i++) {
        expect(callCounts[i]).toBe(0);
      }
      // Remaining 25 must have received 1
      for (let i = subscriberCount / 2; i < subscriberCount; i++) {
        expect(callCounts[i]).toBe(1);
      }

      // Unsubscribe the remaining half, each called 100 times
      for (let i = subscriberCount / 2; i < subscriberCount; i++) {
        for (let r = 0; r < 100; r++) {
          unsubs[i]();
        }
      }

      // Set should be completely deleted
      expect((service as any).tickerSubscribers.has(symbol)).toBe(false);
      expect((service as any).activeWsTickerSubs.has(symbol)).toBe(false);

      mockWs.disconnect();
    });
  });
});
