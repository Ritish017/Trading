/**
 * ============================================================================
 * Milestone 2 Iteration 2 Challenger 1 — Adversarial Stress Test Suite
 * ============================================================================
 * 1. 10,000-Run Monte Carlo Simulation on MarketSimulator.generateRecentTrades:
 *    - Invariant: t_k > t_{k-1} holds 100% of the time (0.00% inversions)
 *    - Invariant: All timestamps <= now (no future timestamps)
 *    - Invariant: Delta spacing between adjacent trades >= 1000ms
 *    - Invariant: Seed determinism (identical seeds produce byte-identical trade series under fixed clock)
 *    - Invariant: Multi-asset entropy divergence (different seeds produce distinct series)
 *    - Invariant: Whale classification consistency ($25k notional threshold on rounded size)
 * 2. Unsubscription Closures & Reference Count Stress:
 *    - 100x redundant unsubscription closure invocations on MarketDataService
 *    - 100x redundant unsubscription closure invocations on WebSocketManager
 *    - RefCount and callback Set non-corruption across sibling subscribers
 *    - Grace period timer lifecycle and cancellation upon re-subscription or disconnect
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MarketSimulator } from '../../src/services/marketSimulator';
import { MarketDataService } from '../../src/services/marketData';
import { WebSocketManager } from '../../src/services/websocketManager';
import { CircuitBreaker } from '../../src/services/circuitBreaker';
import type { MarketTicker, OHLCV } from '../../src/types/market';

// Simple MockWebSocket for wire testing
class MockWebSocket {
  public url: string;
  public readyState = 0; // CONNECTING
  public sentMessages: string[] = [];
  public onopen: (() => void) | null = null;
  public onmessage: ((event: { data: string }) => void) | null = null;
  public onclose: ((event: { code: number; reason: string }) => void) | null = null;
  public onerror: ((error: any) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string) {
    this.sentMessages.push(data);
  }

  close(code = 1000, reason = 'Normal Closure') {
    this.readyState = 3; // CLOSED
    if (this.onclose) this.onclose({ code, reason });
  }

  simulateServerMessage(jsonString: string) {
    if (this.onmessage) {
      this.onmessage({ data: jsonString });
    }
  }
}

describe('M2 Iteration 2 Challenger 1: Adversarial Stress Suite', () => {

  describe('1. 10,000-Run Monte Carlo Simulation on MarketSimulator.generateRecentTrades', () => {
    it('guarantees 100% strictly ascending timestamps across 10,000 runs and >= 190,000 trade pairs (0.00% inversions)', () => {
      const sim = new MarketSimulator(1337);
      const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'AVAX/USDT', 'BNB/USDT'];
      const limits = [5, 10, 20, 30, 50];

      let totalRuns = 0;
      let totalPairsCompared = 0;
      let timestampInversions = 0;
      let timestampEqualities = 0;
      let futureTimestamps = 0;
      let minDeltaObserved = Number.POSITIVE_INFINITY;
      let maxDeltaObserved = 0;
      let invalidWhaleFlags = 0;
      let nonPositivePrices = 0;
      let nonPositiveSizes = 0;

      const startTime = Date.now();

      for (let run = 0; run < 10000; run++) {
        const symbol = symbols[run % symbols.length];
        const limit = limits[run % limits.length];
        const callTime = Date.now();

        const trades = sim.generateRecentTrades(symbol, limit);
        totalRuns++;

        expect(trades).toHaveLength(limit);

        for (let i = 0; i < trades.length; i++) {
          const trade = trades[i];

          // Invariant: all timestamps <= now (+ slight tolerance for tick execution)
          if (trade.time > callTime + 100) {
            futureTimestamps++;
          }

          // Invariant: strictly positive finite prices and sizes
          if (!Number.isFinite(trade.price) || trade.price <= 0) {
            nonPositivePrices++;
          }
          if (!Number.isFinite(trade.size) || trade.size <= 0) {
            nonPositiveSizes++;
          }

          // Invariant: Whale flag evaluated on (price * size) >= 25000
          const notional = trade.price * trade.size;
          const expectedWhale = notional >= 25000;
          if (trade.isWhale !== expectedWhale) {
            invalidWhaleFlags++;
          }

          // Invariant: Adjacent trade pair ordering
          if (i > 0) {
            totalPairsCompared++;
            const prevTrade = trades[i - 1];
            const delta = trade.time - prevTrade.time;

            if (trade.time < prevTrade.time) {
              timestampInversions++;
            } else if (trade.time === prevTrade.time) {
              timestampEqualities++;
            }

            if (delta < minDeltaObserved) minDeltaObserved = delta;
            if (delta > maxDeltaObserved) maxDeltaObserved = delta;
          }
        }
      }

      const elapsedMs = Date.now() - startTime;
      console.log(`[Monte Carlo 10,000 Runs] Verified ${totalPairsCompared.toLocaleString()} pairs in ${elapsedMs}ms`);
      console.log(`[Monte Carlo 10,000 Runs] Inversions: ${timestampInversions}, Equalities: ${timestampEqualities}, Future: ${futureTimestamps}`);
      console.log(`[Monte Carlo 10,000 Runs] Min Delta: ${minDeltaObserved}ms, Max Delta: ${maxDeltaObserved}ms`);

      expect(timestampInversions).toBe(0);
      expect(timestampEqualities).toBe(0);
      expect(futureTimestamps).toBe(0);
      expect(minDeltaObserved).toBeGreaterThanOrEqual(1000);
      expect(invalidWhaleFlags).toBe(0);
      expect(nonPositivePrices).toBe(0);
      expect(nonPositiveSizes).toBe(0);
      expect(totalPairsCompared).toBeGreaterThanOrEqual(190000);
    });

    it('verifies seed determinism: identical seeds produce byte-identical trade output under fixed clock', () => {
      const fixedTime = 1794125000000;
      vi.useFakeTimers();
      vi.setSystemTime(fixedTime);

      try {
        const testSeeds = [42, 1337, 77777, 999999];
        const assets = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'];

        for (const seed of testSeeds) {
          const simA = new MarketSimulator(seed);
          const simB = new MarketSimulator(seed);

          for (const asset of assets) {
            const tradesA = simA.generateRecentTrades(asset, 25);
            const tradesB = simB.generateRecentTrades(asset, 25);

            expect(tradesA).toHaveLength(25);
            expect(tradesB).toHaveLength(25);

            // Deep equality check: byte-for-byte identical
            expect(tradesA).toEqual(tradesB);

            for (let i = 0; i < 25; i++) {
              expect(tradesA[i].id).toBe(tradesB[i].id);
              expect(tradesA[i].time).toBe(tradesB[i].time);
              expect(tradesA[i].price).toBe(tradesB[i].price);
              expect(tradesA[i].size).toBe(tradesB[i].size);
              expect(tradesA[i].side).toBe(tradesB[i].side);
              expect(tradesA[i].isWhale).toBe(tradesB[i].isWhale);
            }
          }
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it('verifies non-trivial entropy: different seeds generate diverging trade sequences', () => {
      const sim1 = new MarketSimulator(101);
      const sim2 = new MarketSimulator(202);

      const trades1 = sim1.generateRecentTrades('BTC/USDT', 20);
      const trades2 = sim2.generateRecentTrades('BTC/USDT', 20);

      expect(trades1).not.toEqual(trades2);
    });
  });

  describe('2. Unsubscription Closures & Reference Count Stress Testing', () => {
    it('MarketDataService.subscribeTicker: calling unsubscribe 100 times does not corrupt sibling subscribers or active stream', () => {
      const service = new MarketDataService({
        detectInitialState: false,
        customBreaker: new CircuitBreaker({ initialState: 'OFFLINE_SIMULATION' }),
      });

      const subscriberCounters = [0, 0, 0, 0, 0];
      const teardowns: (() => void)[] = [];

      // Register 5 concurrent subscribers to BTC/USDT
      for (let i = 0; i < 5; i++) {
        const idx = i;
        const unsub = service.subscribeTicker('BTC/USDT', () => {
          subscriberCounters[idx]++;
        });
        teardowns.push(unsub);
      }

      // Initial synthetic tick received by all 5
      expect(subscriberCounters).toEqual([1, 1, 1, 1, 1]);

      // Subscriber 0 invokes its unsubscribe teardown closure 100 times consecutively
      for (let call = 0; call < 100; call++) {
        teardowns[0]();
      }

      // Broadcast an update to BTC/USDT
      const tick1: MarketTicker = {
        symbol: 'BTC/USDT',
        price: 95000,
        change24h: 3.5,
        high24h: 96000,
        low24h: 94000,
        volume24h: 2000000,
        timestamp: Date.now(),
      };
      service.broadcastTicker('BTC/USDT', tick1);

      // Subscriber 0 must NOT receive tick; subscribers 1..4 must receive tick
      expect(subscriberCounters[0]).toBe(1);
      for (let i = 1; i < 5; i++) {
        expect(subscriberCounters[i]).toBe(2);
      }

      // Subscriber 1 invokes unsubscribe 100 times
      for (let call = 0; call < 100; call++) {
        teardowns[1]();
      }

      // Broadcast second update
      service.broadcastTicker('BTC/USDT', { ...tick1, price: 95100 });

      expect(subscriberCounters[0]).toBe(1);
      expect(subscriberCounters[1]).toBe(2);
      expect(subscriberCounters[2]).toBe(3);
      expect(subscriberCounters[3]).toBe(3);
      expect(subscriberCounters[4]).toBe(3);

      // Unsubscribe remaining subscribers (2, 3, 4) with 100 calls each
      for (let i = 2; i < 5; i++) {
        for (let call = 0; call < 100; call++) {
          teardowns[i]();
        }
      }

      // Broadcast third update: no subscriber should receive it
      service.broadcastTicker('BTC/USDT', { ...tick1, price: 95200 });

      expect(subscriberCounters[0]).toBe(1);
      expect(subscriberCounters[1]).toBe(2);
      expect(subscriberCounters[2]).toBe(3);
      expect(subscriberCounters[3]).toBe(3);
      expect(subscriberCounters[4]).toBe(3);
    });

    it('MarketDataService.subscribeCandles: calling unsubscribe 100 times maintains sibling integrity', () => {
      const service = new MarketDataService({
        detectInitialState: false,
        customBreaker: new CircuitBreaker({ initialState: 'OFFLINE_SIMULATION' }),
      });

      const candleCounts = [0, 0, 0];
      const unsubs: (() => void)[] = [];

      for (let i = 0; i < 3; i++) {
        const idx = i;
        const unsub = service.subscribeCandles('ETH/USDT', '1m', () => {
          candleCounts[idx]++;
        });
        unsubs.push(unsub);
      }

      const sampleCandle: OHLCV = {
        time: Math.floor(Date.now() / 1000),
        open: 3000,
        high: 3050,
        low: 2990,
        close: 3020,
        volume: 500,
      };

      // Broadcast first candle
      service.broadcastCandle('ETH/USDT:1m', sampleCandle);
      expect(candleCounts).toEqual([1, 1, 1]);

      // Subscriber 0 calls unsub 100 times
      for (let c = 0; c < 100; c++) {
        unsubs[0]();
      }

      // Broadcast second candle
      service.broadcastCandle('ETH/USDT:1m', { ...sampleCandle, close: 3030 });
      expect(candleCounts[0]).toBe(1);
      expect(candleCounts[1]).toBe(2);
      expect(candleCounts[2]).toBe(2);

      // Unsubscribe remaining 1 and 2
      for (let c = 0; c < 100; c++) {
        unsubs[1]();
        unsubs[2]();
      }

      // Broadcast third candle: none receive
      service.broadcastCandle('ETH/USDT:1m', { ...sampleCandle, close: 3040 });
      expect(candleCounts).toEqual([1, 2, 2]);
    });

    it('WebSocketManager: refCount remains strictly bounded and does not underflow upon 100x redundant unsubscriptions', () => {
      const ws = new WebSocketManager({ unsubGracePeriodMs: 100 });
      const symbol = 'BTC/USDT';
      const key = `ticker:${symbol}`;

      const unsubs: (() => void)[] = [];

      // Add 4 subscribers
      for (let i = 0; i < 4; i++) {
        const unsub = ws.subscribeTicker(symbol, () => {});
        unsubs.push(unsub);
      }

      const subscriptions = (ws as any).subscriptions as Map<string, any>;
      const entry = subscriptions.get(key);
      expect(entry).toBeDefined();
      expect(entry!.refCount).toBe(4);
      expect(entry!.callbacks.size).toBe(4);

      // Sub 0 unsubs 100 times
      for (let c = 0; c < 100; c++) {
        unsubs[0]();
      }
      expect(entry!.refCount).toBe(3);
      expect(entry!.callbacks.size).toBe(3);
      expect(entry!.graceTimer).toBeNull();

      // Sub 1 unsubs 100 times
      for (let c = 0; c < 100; c++) {
        unsubs[1]();
      }
      expect(entry!.refCount).toBe(2);
      expect(entry!.callbacks.size).toBe(2);
      expect(entry!.graceTimer).toBeNull();

      // Sub 2 unsubs 100 times
      for (let c = 0; c < 100; c++) {
        unsubs[2]();
      }
      expect(entry!.refCount).toBe(1);
      expect(entry!.callbacks.size).toBe(1);
      expect(entry!.graceTimer).toBeNull();

      // Sub 3 unsubs 100 times
      for (let c = 0; c < 100; c++) {
        unsubs[3]();
      }
      expect(entry!.refCount).toBe(0);
      expect(entry!.callbacks.size).toBe(0);
      expect(entry!.graceTimer).not.toBeNull();

      // Sub 3 calls unsub another 100 times while grace timer is active
      const originalGraceTimer = entry!.graceTimer;
      for (let c = 0; c < 100; c++) {
        unsubs[3]();
      }
      expect(entry!.refCount).toBe(0);
      expect(entry!.callbacks.size).toBe(0);
      // Grace timer must remain intact, not multiplied or corrupted
      expect(entry!.graceTimer).toBe(originalGraceTimer);

      // Disconnect clears grace timer cleanly
      ws.disconnect();
      expect(entry!.graceTimer).toBeNull();
    });

    it('WebSocketManager: re-subscription during grace period cancels graceTimer and restores refCount', () => {
      const ws = new WebSocketManager({ unsubGracePeriodMs: 500 });
      const symbol = 'SOL/USDT';
      const key = `ticker:${symbol}`;

      const unsub1 = ws.subscribeTicker(symbol, () => {});
      const subscriptions = (ws as any).subscriptions as Map<string, any>;
      const entry = subscriptions.get(key)!;
      expect(entry.refCount).toBe(1);

      // Unsub 50 times
      for (let i = 0; i < 50; i++) unsub1();
      expect(entry.refCount).toBe(0);
      expect(entry.graceTimer).not.toBeNull();

      // New subscriber arrives before grace period elapses
      const unsub2 = ws.subscribeTicker(symbol, () => {});
      expect(entry.refCount).toBe(1);
      expect(entry.graceTimer).toBeNull(); // Cancelled!

      // Teardown
      unsub2();
      ws.disconnect();
    });

    it('WebSocketManager: 1,000 rapid churn cycles with randomized redundant unsubscriptions execute cleanly', () => {
      const ws = new WebSocketManager({ unsubGracePeriodMs: 50 });
      const symbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'AVAX/USDT'];

      for (let cycle = 0; cycle < 1000; cycle++) {
        const sym = symbols[cycle % symbols.length];
        const unsubs: (() => void)[] = [];

        // Subscribe 1 to 5 listeners
        const count = 1 + (cycle % 5);
        for (let i = 0; i < count; i++) {
          unsubs.push(ws.subscribeTicker(sym, () => {}));
        }

        // Randomly unsubscribe all, calling each teardown between 1 and 10 times
        for (const teardown of unsubs) {
          const redundantCalls = 1 + (cycle % 10);
          for (let r = 0; r < redundantCalls; r++) {
            teardown();
          }
        }
      }

      ws.disconnect();
    });
  });

});
