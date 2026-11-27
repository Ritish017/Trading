/**
 * ============================================================================
 * Milestone 2 Challenger 2 (Iteration 2) — Re-Verification of 4 Remediations
 * ============================================================================
 * Adversarial empirical tests verifying the 4 defect fixes:
 * 1. Timestamp Monotonicity: Recent trades monotonic ordering and nonMonotonicCount === 0
 * 2. Hostile Numeric Parsing: 'Infinity', '-Infinity', 'NaN', null, undefined strings
 *    in WebSocket (Binance/Bybit) and MarketData (candles, book, trades)
 * 3. Grace Timer Cleanup: WebSocketManager.disconnect() cancels all entry.graceTimer handles
 * 4. Injected CircuitBreaker State Preservation: new MarketDataService(undefined, customBreaker)
 */

import { describe, it, expect, vi } from 'vitest';
import { MarketSimulator } from '../../src/services/marketSimulator';
import {
  WebSocketManager,
  BinanceFeedAdapter,
  BybitFeedAdapter,
} from '../../src/services/websocketManager';
import { CircuitBreaker } from '../../src/services/circuitBreaker';
import { MarketDataService } from '../../src/services/marketData';
import { safeFloat } from '../../src/services/restAdapters';
import type { ConnectionState, OHLCV, MarketTicker } from '../../src/types/market';

describe('M2 Iteration 2 Challenger 2 — 4 Core Defect Re-Verification', () => {

  // --------------------------------------------------------------------------
  // Defect 1: Timestamp Monotonicity in MarketSimulator.generateRecentTrades
  // --------------------------------------------------------------------------
  describe('1. Trade Timestamp Monotonicity & Inversion Rate', () => {
    it('guarantees strictly monotonic timestamps (t_k > t_{k-1}) and nonMonotonicCount === 0 across 2,000 iterations (38,000 adjacent comparisons)', () => {
      const sim = new MarketSimulator();
      let nonMonotonicCount = 0;
      let totalComparisons = 0;

      for (let iter = 0; iter < 2000; iter++) {
        const trades = sim.generateRecentTrades('BTC/USDT', 20);
        expect(trades.length).toBe(20);

        for (let j = 1; j < trades.length; j++) {
          totalComparisons++;
          if (trades[j].time <= trades[j - 1].time) {
            nonMonotonicCount++;
          }
          // Also verify minimum delta is at least 1000ms
          const delta = trades[j].time - trades[j - 1].time;
          expect(delta).toBeGreaterThanOrEqual(1000);
        }
      }

      expect(totalComparisons).toBe(38000);
      expect(nonMonotonicCount).toBe(0);
    });

    it('verifies whale classification is based on rounded trade size and not unrounded float noise', () => {
      const sim = new MarketSimulator();
      const trades = sim.generateRecentTrades('ETH/USDT', 100);

      for (const t of trades) {
        expect(Number.isFinite(t.price)).toBe(true);
        expect(Number.isFinite(t.size)).toBe(true);
        expect(t.price).toBeGreaterThan(0);
        expect(t.size).toBeGreaterThan(0);

        // Size must have at most 4 decimal places
        const sizeStr = t.size.toString();
        const decPart = sizeStr.includes('.') ? sizeStr.split('.')[1] : '';
        expect(decPart.length).toBeLessThanOrEqual(4);

        const notional = t.price * t.size;
        expect(t.isWhale).toBe(notional >= 25000);
      }
    });
  });

  // --------------------------------------------------------------------------
  // Defect 2: Hostile Input Parsing ('Infinity', '-Infinity', 'NaN', null, undefined)
  // --------------------------------------------------------------------------
  describe('2. Hostile Numeric Parsing in WebSocket & MarketData', () => {
    const hostileInputs = [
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
      {},
      [],
    ];

    it('BinanceFeedAdapter sanitizes hostile inputs for 24hrTicker without leaking non-finite numbers', () => {
      const adapter = new BinanceFeedAdapter();

      for (const hostile of hostileInputs) {
        const payload = JSON.stringify({
          e: '24hrTicker',
          s: 'BTCUSDT',
          c: hostile,
          P: hostile,
          h: hostile,
          l: hostile,
          q: hostile,
          v: hostile,
          E: 1700000000000,
        });

        const res = adapter.parseMessage(payload);
        expect(res).not.toBeNull();
        expect(res?.type).toBe('ticker');

        const ticker = res?.ticker!;
        expect(Number.isFinite(ticker.price)).toBe(true);
        expect(Number.isFinite(ticker.change24h)).toBe(true);
        expect(Number.isFinite(ticker.high24h)).toBe(true);
        expect(Number.isFinite(ticker.low24h)).toBe(true);
        expect(Number.isFinite(ticker.volume24h)).toBe(true);
      }
    });

    it('BinanceFeedAdapter sanitizes hostile inputs for kline without leaking non-finite numbers', () => {
      const adapter = new BinanceFeedAdapter();

      for (const hostile of hostileInputs) {
        const payload = JSON.stringify({
          e: 'kline',
          s: 'BTCUSDT',
          k: {
            t: 1700000000000,
            i: '1m',
            o: hostile,
            h: hostile,
            l: hostile,
            c: hostile,
            v: hostile,
          },
        });

        const res = adapter.parseMessage(payload);
        expect(res).not.toBeNull();
        expect(res?.type).toBe('kline');

        const candle = res?.candle!;
        expect(Number.isFinite(candle.open)).toBe(true);
        expect(Number.isFinite(candle.high)).toBe(true);
        expect(Number.isFinite(candle.low)).toBe(true);
        expect(Number.isFinite(candle.close)).toBe(true);
        expect(Number.isFinite(candle.volume)).toBe(true);
      }
    });

    it('BybitFeedAdapter sanitizes hostile inputs for tickers without leaking non-finite numbers', () => {
      const adapter = new BybitFeedAdapter();

      for (const hostile of hostileInputs) {
        const payload = JSON.stringify({
          topic: 'tickers.BTCUSDT',
          data: {
            lastPrice: hostile,
            price24hPcnt: hostile,
            highPrice24h: hostile,
            lowPrice24h: hostile,
            turnover24h: hostile,
            volume24h: hostile,
          },
          ts: 1700000000000,
        });

        const res = adapter.parseMessage(payload);
        expect(res).not.toBeNull();
        expect(res?.type).toBe('ticker');

        const ticker = res?.ticker!;
        expect(Number.isFinite(ticker.price)).toBe(true);
        expect(Number.isFinite(ticker.change24h)).toBe(true);
        expect(Number.isFinite(ticker.high24h)).toBe(true);
        expect(Number.isFinite(ticker.low24h)).toBe(true);
        expect(Number.isFinite(ticker.volume24h)).toBe(true);
      }
    });

    it('BybitFeedAdapter sanitizes hostile inputs for klines without leaking non-finite numbers', () => {
      const adapter = new BybitFeedAdapter();

      for (const hostile of hostileInputs) {
        const payload = JSON.stringify({
          topic: 'kline.60.BTCUSDT',
          data: [
            {
              start: 1700000000000,
              open: hostile,
              high: hostile,
              low: hostile,
              close: hostile,
              volume: hostile,
            },
          ],
        });

        const res = adapter.parseMessage(payload);
        expect(res).not.toBeNull();
        expect(res?.type).toBe('kline');

        const candle = res?.candle!;
        expect(Number.isFinite(candle.open)).toBe(true);
        expect(Number.isFinite(candle.high)).toBe(true);
        expect(Number.isFinite(candle.low)).toBe(true);
        expect(Number.isFinite(candle.close)).toBe(true);
        expect(Number.isFinite(candle.volume)).toBe(true);
      }
    });

    it('MarketDataService safeFloat parses raw Binance REST returns with hostile non-finite strings safely', async () => {
      const origFetch = globalThis.fetch;
      try {
        // Mock Binance klines returning Infinity strings
        globalThis.fetch = vi.fn().mockImplementation((url: string) => {
          if (url.includes('klines')) {
            return Promise.resolve(
              new Response(
                JSON.stringify([
                  [1700000000000, 'Infinity', '-Infinity', 'NaN', '95000', 'Infinity'],
                  [1700000060000, '95000', '96000', '94000', '95500', '10.5'],
                ]),
                { status: 200 }
              )
            );
          }
          if (url.includes('depth')) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  bids: [['Infinity', 'Infinity'], ['95000', '1.5']],
                  asks: [['-Infinity', 'NaN'], ['96000', '2.0']],
                }),
                { status: 200 }
              )
            );
          }
          if (url.includes('trades')) {
            return Promise.resolve(
              new Response(
                JSON.stringify([
                  { id: 1, price: 'Infinity', qty: '-Infinity', time: 1700000000000, isBuyerMaker: true },
                ]),
                { status: 200 }
              )
            );
          }
          return Promise.reject(new Error('Unknown url'));
        });

        const breaker = new CircuitBreaker();
        const service = new MarketDataService(undefined, breaker);
        service.setConnectionState('LIVE_WEBSOCKET');

        // Test candles
        const candles = await service.fetchHistoricalCandles('BTC/USDT', '1m', 2);
        expect(candles.length).toBe(2);
        for (const c of candles) {
          expect(Number.isFinite(c.open)).toBe(true);
          expect(Number.isFinite(c.high)).toBe(true);
          expect(Number.isFinite(c.low)).toBe(true);
          expect(Number.isFinite(c.close)).toBe(true);
          expect(Number.isFinite(c.volume)).toBe(true);
        }

        // Test depth
        const book = await service.fetchOrderBook('BTC/USDT');
        for (const b of book.bids) {
          expect(Number.isFinite(b.price)).toBe(true);
          expect(Number.isFinite(b.size)).toBe(true);
          expect(Number.isFinite(b.total)).toBe(true);
        }
        for (const a of book.asks) {
          expect(Number.isFinite(a.price)).toBe(true);
          expect(Number.isFinite(a.size)).toBe(true);
          expect(Number.isFinite(a.total)).toBe(true);
        }

        // Test trades
        const trades = await service.fetchRecentTrades('BTC/USDT', 1);
        for (const t of trades) {
          expect(Number.isFinite(t.price)).toBe(true);
          expect(Number.isFinite(t.size)).toBe(true);
        }

        service.destroy();
      } finally {
        globalThis.fetch = origFetch;
      }
    });
  });

  // --------------------------------------------------------------------------
  // Defect 3: WebSocketManager.disconnect() Cancels All entry.graceTimer Handles
  // --------------------------------------------------------------------------
  describe('3. WebSocketManager.disconnect() Grace Timer Cleanup', () => {
    class MockWS {
      readyState = 1;
      sent: string[] = [];
      send(data: string) { this.sent.push(data); }
      close() { this.readyState = 3; }
    }

    it('cancels all pending graceTimer handles on disconnect() without leaving lingering timers or mutating state', async () => {
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 200,
        webSocketFactory: () => new MockWS() as any,
      });

      // Subscribe to 5 distinct channels
      const unsub1 = wsManager.subscribeTicker('BTC/USDT', () => {});
      const unsub2 = wsManager.subscribeTicker('ETH/USDT', () => {});
      const unsub3 = wsManager.subscribeTicker('SOL/USDT', () => {});
      const unsub4 = wsManager.subscribeCandles('BTC/USDT', '1h', () => {});
      const unsub5 = wsManager.subscribeCandles('ETH/USDT', '1m', () => {});

      // Call unsubs so all 5 are put into graceTimer pending state
      unsub1();
      unsub2();
      unsub3();
      unsub4();
      unsub5();

      const subsBefore = (wsManager as any).subscriptions;
      expect(subsBefore.size).toBe(5);

      // Verify that all 5 entries have an active graceTimer
      for (const entry of subsBefore.values()) {
        expect(entry.graceTimer).not.toBeNull();
      }

      // Now immediately invoke disconnect()
      wsManager.disconnect();

      // Verify that all graceTimers were cleared and set to null
      for (const entry of subsBefore.values()) {
        expect(entry.graceTimer).toBeNull();
      }

      // Wait 350ms, longer than the 200ms graceTimer period
      await new Promise((r) => setTimeout(r, 350));

      // After timeout, because timers were cancelled, subscriptions map is NOT deleted by delayed callbacks
      expect((wsManager as any).subscriptions.size).toBe(5);
      expect(wsManager.getConnectionState()).toBe('DISCONNECTED');
    });

    it('guarantees unsubscription callbacks are idempotent and do not corrupt reference count on duplicate calls', () => {
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 500,
        webSocketFactory: () => new MockWS() as any,
      });

      let cb1Calls = 0;
      let cb2Calls = 0;
      const cb1 = () => { cb1Calls++; };
      const cb2 = () => { cb2Calls++; };

      const unsub1 = wsManager.subscribeTicker('BTC/USDT', cb1);
      const unsub2 = wsManager.subscribeTicker('BTC/USDT', cb2);

      const entry = (wsManager as any).subscriptions.get('ticker:BTC/USDT');
      expect(entry.refCount).toBe(2);

      // Call unsub1 5 times
      unsub1();
      unsub1();
      unsub1();
      unsub1();
      unsub1();

      // The subscription for BTC/USDT must still have refCount = 1 because cb2 is still active!
      expect(entry.refCount).toBe(1);
      expect(entry.graceTimer).toBeNull();

      // Call unsub2 twice
      unsub2();
      unsub2();
      expect(entry.refCount).toBe(0);
      expect(entry.graceTimer).not.toBeNull();

      wsManager.disconnect();
      expect(entry.graceTimer).toBeNull();
    });
  });

  // --------------------------------------------------------------------------
  // Defect 4: Preserving Injected CircuitBreaker State in MarketDataService
  // --------------------------------------------------------------------------
  describe('4. Injected CircuitBreaker Connection State Preservation', () => {
    const statesToTest: ConnectionState[] = [
      'OFFLINE_SIMULATION',
      'REST_POLLING',
      'DEGRADED_FALLBACK',
      'LIVE_WEBSOCKET',
    ];

    for (const testState of statesToTest) {
      it(`preserves injected breaker connection state '${testState}' without resetting to default`, () => {
        const customBreaker = new CircuitBreaker();
        customBreaker.setConnectionState(testState);

        // Instantiate MarketDataService passing customBreaker
        const service = new MarketDataService(undefined, customBreaker);

        // Connection state must match the pre-configured state of the injected breaker
        expect(service.getConnectionState()).toBe(testState);
        expect(customBreaker.getConnectionState()).toBe(testState);

        service.destroy();
      });
    }

    it('preserves injected breaker connection state when using options object format', () => {
      const customBreaker = new CircuitBreaker();
      customBreaker.setConnectionState('OFFLINE_SIMULATION');

      const service = new MarketDataService({
        circuitBreaker: customBreaker,
      });

      expect(service.getConnectionState()).toBe('OFFLINE_SIMULATION');
      expect(customBreaker.getConnectionState()).toBe('OFFLINE_SIMULATION');

      service.destroy();
    });

    it('detects initial state only when no custom breaker is supplied', () => {
      const defaultService = new MarketDataService();
      // Should default to LIVE_WEBSOCKET when navigator is not offline
      expect(defaultService.getConnectionState()).toBe('LIVE_WEBSOCKET');
      defaultService.destroy();
    });
  });

});
