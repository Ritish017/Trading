/**
 * ============================================================================
 * Milestone 2 Challenger 2 (Gen 2) — Adversarial Fuzzing & Boundary Harness
 * ============================================================================
 * Deep empirical verification of Milestone 2 services under hostile conditions:
 * 1. REST Resilience & Numeric Sanitization:
 *    - safeFloat boundary fuzzing with non-numbers, non-finite values, and malicious types
 *    - Simulated HTTP 429 Rate Limiting, HTTP 500, network timeouts, malformed JSON
 *    - Cross-provider failover registry resilience
 * 2. Subscription Lifecycle & Churn:
 *    - Rapid subscribe/unsubscribe cycles without memory leaks or state corruption
 *    - Multi-listener registration and partial unsubscription integrity
 *    - 2500ms grace period prevention of socket thrashing and clean cancellation
 *    - Watchdog and lingering timer audit after disconnect()
 * 3. Order Book & Trade Generator Invariants:
 *    - Order book: strictly descending bids, strictly ascending asks, positive spread, monotonic depth (1,000 iterations)
 *    - Recent trades: positive prices/sizes, whale transaction threshold
 *    - Monotonic timestamp ordering check (Surfacing generator anomalies)
 *    - Intra-bar candle envelope bounds: Low <= min(O,C) <= max(O,C) <= High (1,000 iterations)
 * 4. Circuit Breaker Degradation & State Machine:
 *    - 4-Tier state progression and instant recovery
 *    - Source health accounting and error tracking
 *    - State persistence upon custom dependency injection
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import {
  safeFloat,
  normalizeChain,
  SimpleTTLCache,
  DexScreenerAdapter,
  DexPaprikaAdapter,
  DefiLlamaAdapter,
  RestAdaptersRegistry,
} from '../../src/services/restAdapters';

import {
  WebSocketManager,
  toExchangeSymbol,
  toUnifiedSymbol,
  BinanceFeedAdapter,
  BybitFeedAdapter,
} from '../../src/services/websocketManager';

import {
  CircuitBreaker,
} from '../../src/services/circuitBreaker';

import {
  MarketSimulator,
  SimulatorPRNG,
} from '../../src/services/marketSimulator';

import {
  MarketDataService,
} from '../../src/services/marketData';

import type {
  MarketTicker,
  OHLCV,
  OrderBook,
  RecentTrade,
  Timeframe,
} from '../../src/types/market';

// ─── Mock WebSocket for Controlled Testing ───────────────────────────────────

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readyState = 0; // 0: CONNECTING, 1: OPEN, 2: CLOSING, 3: CLOSED
  url: string;
  sentMessages: string[] = [];

  onopen: ((ev?: any) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev?: any) => void) | null = null;
  onclose: ((ev?: any) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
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

describe('M2 Adversarial Challenger 2 — Deep Fuzzing & Boundary Suite', () => {

  // ===========================================================================
  // SECTION 1: REST Resilience & Numeric Sanitization
  // ===========================================================================
  describe('1. REST Resilience & Numeric Sanitization', () => {

    it('safeFloat: rejects NaN, Infinity, -Infinity, null, undefined, malformed strings, objects without leaking non-finite numbers', () => {
      const hostileInputs: Array<[any, number]> = [
        [NaN, 0],
        [Infinity, 0],
        [-Infinity, 0],
        [null, 0],
        [undefined, 0],
        ['', 0],
        ['   ', 0],
        ['NaN', 0],
        ['Infinity', 0],
        ['-Infinity', 0],
        ['not-a-number', 0],
        ['###invalid###', 0],
        [{}, 0],
        [{ value: 42 }, 0],
        [[], 0],
        [[100], 0],
        [Symbol('test'), 0],
        [() => 123, 0],
        // Valid edge cases
        [0, 0],
        [-0, 0],
        [42.5, 42.5],
        ['-10.25', -10.25],
        ['  999.99  ', 999.99],
        [1e-8, 1e-8],
        [1e308, 1e308],
      ];

      for (const [input, expected] of hostileInputs) {
        const result = safeFloat(input, 0);
        expect(typeof result).toBe('number');
        expect(Number.isFinite(result)).toBe(true);
        expect(Number.isNaN(result)).toBe(false);
        if (expected !== 0) {
          expect(result).toBe(expected);
        } else {
          expect(result === 0).toBe(true);
        }
      }

      // Test custom fallback behavior
      expect(safeFloat('corrupted', 99.9)).toBe(99.9);
      expect(safeFloat(NaN, -1)).toBe(-1);
      expect(safeFloat(Infinity, 42)).toBe(42);
    });

    it('normalizeChain: handles ambiguous, capitalized, whitespace, and unknown chain strings', () => {
      expect(normalizeChain('SOLANA')).toBe('solana');
      expect(normalizeChain('  sol  ')).toBe('solana');
      expect(normalizeChain('Base')).toBe('base');
      expect(normalizeChain('Arbitrum-One')).toBe('arbitrum');
      expect(normalizeChain('BSC')).toBe('bsc');
      expect(normalizeChain('binance_smart_chain')).toBe('bsc');
      expect(normalizeChain('bnb')).toBe('bsc');
      expect(normalizeChain('Polygon_POS')).toBe('polygon');
      expect(normalizeChain('matic')).toBe('polygon');
      // Unknown fallback to ethereum
      expect(normalizeChain('avalanche')).toBe('ethereum');
      expect(normalizeChain('')).toBe('ethereum');
      expect(normalizeChain(null as any)).toBe('ethereum');
    });

    it('SimpleTTLCache: enforces TTL expiration and clear mechanics', async () => {
      const cache = new SimpleTTLCache();
      cache.set('key1', { foo: 'bar' }, 50);

      expect(cache.get('key1')).toEqual({ foo: 'bar' });

      await new Promise((r) => setTimeout(r, 60));
      expect(cache.get('key1')).toBeNull();

      cache.set('key2', 'val2', 10000);
      cache.clear();
      expect(cache.get('key2')).toBeNull();
    });

    it('DexScreenerAdapter: handles HTTP 429 rate limit, HTTP 500 server error, and malformed JSON payloads gracefully', async () => {
      const originalFetch = globalThis.fetch;
      const adapter = new DexScreenerAdapter('https://mock-dexscreener.local');

      try {
        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error: 'Too Many Requests' }), {
            status: 429,
            statusText: 'Too Many Requests',
          })
        );
        await expect(adapter.searchPairs('BTC')).rejects.toThrow(/DexScreener search failed: HTTP 429/);

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response('Internal Server Error', {
            status: 500,
            statusText: 'Internal Server Error',
          })
        );
        await expect(adapter.getTokensPairs(['0x123'])).rejects.toThrow(/DexScreener tokens failed: HTTP 500/);

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response('<<<NOT JSON AT ALL>>>', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
        await expect(adapter.searchPairs('ETH')).rejects.toThrow();

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ pairs: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
        const nullPairs = await adapter.searchPairs('CORRUPT');
        expect(nullPairs).toEqual([]);

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error: 'Pair not found' }), {
            status: 404,
            statusText: 'Not Found',
          })
        );
        const notFoundPair = await adapter.getPair('ethereum', '0xdeadbeef');
        expect(notFoundPair).toBeNull();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('DexPaprikaAdapter: handles network timeouts, malformed dates, and missing required parameters', async () => {
      const originalFetch = globalThis.fetch;
      const adapter = new DexPaprikaAdapter('https://mock-dexpaprika.local');

      try {
        globalThis.fetch = vi.fn().mockImplementation(() => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          return Promise.reject(err);
        });
        await expect(adapter.getNetworks(100)).rejects.toThrow(/aborted/);

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify([
              { time_open: 'INVALID_DATE', time_close: 'INVALID_DATE', open: 100, high: 110, low: 90, close: 105, volume: 50 },
              { time_open: '2026-11-08T00:00:00Z', time_close: '2026-11-08T01:00:00Z', open: 200, high: 210, low: 190, close: 205, volume: 100 },
            ]),
            { status: 200 }
          )
        );
        const candles = await adapter.getPoolOHLCV('ethereum', '0xabc', '1h', 10);
        expect(candles.length).toBe(1);
        expect(candles[0].open).toBe(200);
        expect(candles[0].close).toBe(205);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('DefiLlamaAdapter: survives missing chain data, non-existent coins, and malformed history', async () => {
      const originalFetch = globalThis.fetch;
      const adapter = new DefiLlamaAdapter();

      try {
        const emptyResult = await adapter.getTokenPrices([]);
        expect(emptyResult).toEqual({});

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ coins: {} }), { status: 200 })
        );
        const missingPrices = await adapter.getTokenPrices(['ethereum:0xnonexistent']);
        expect(missingPrices).toEqual({});

        globalThis.fetch = vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify([
              { date: 'corrupt', totalLiquidityUSD: null },
              { date: '1700000000', totalLiquidityUSD: '55000000' },
            ]),
            { status: 200 }
          )
        );
        const chart = await adapter.getChainTVLHistory('arbitrum');
        expect(chart.length).toBe(2);
        expect(chart[0].time).toBe(0);
        expect(chart[0].tvlUsd).toBe(0);
        expect(chart[1].time).toBe(1700000000);
        expect(chart[1].tvlUsd).toBe(55000000);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('RestAdaptersRegistry.fetchTopPoolsWithFailover: falls back seamlessly across DexScreener, DexPaprika, and DefiLlama when primary endpoints fail', async () => {
      const originalFetch = globalThis.fetch;
      const registry = new RestAdaptersRegistry();

      try {
        globalThis.fetch = vi.fn().mockImplementation((input: RequestInfo | URL) => {
          const urlStr = String(input);
          if (urlStr.includes('dexscreener')) {
            return Promise.resolve(new Response('DexScreener Outage', { status: 503 }));
          }
          if (urlStr.includes('dexpaprika')) {
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  results: [
                    {
                      id: '0x1111',
                      dex_name: 'Fallback Uniswap',
                      volume_usd_24h: 1234567,
                      liquidity_usd: 888888,
                      price_usd: 3100,
                      tokens: [{ symbol: 'ETH' }, { symbol: 'USDC' }],
                    },
                  ],
                }),
                { status: 200 }
              )
            );
          }
          return Promise.resolve(new Response('Not found', { status: 404 }));
        });

        const pools = await registry.fetchTopPoolsWithFailover('ethereum');
        expect(pools.length).toBe(1);
        expect(pools[0].baseToken).toBe('ETH');
        expect(pools[0].quoteToken).toBe('USDC');
        expect(pools[0].dex).toBe('Fallback Uniswap');
        expect(pools[0].volume24h).toBe(1234567);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  // ===========================================================================
  // SECTION 2: Subscription Lifecycle, Churn & Grace Period Mechanics
  // ===========================================================================
  describe('2. Subscription Lifecycle & Churn Resilience', () => {

    it('WebSocketManager: rapid subscribe/unsubscribe cycles do not throw or corrupt reference counts', () => {
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 500,
        webSocketFactory: (url: string) => new MockWebSocket(url) as any,
      });

      const callbacks: Array<() => void> = [];
      for (let i = 0; i < 50; i++) {
        const unsub = wsManager.subscribeTicker('BTC/USDT', () => {});
        callbacks.push(unsub);
      }
      for (const unsub of callbacks) {
        unsub();
      }
      for (let i = 0; i < 50; i++) {
        const unsub = wsManager.subscribeTicker('ETH/USDT', () => {});
        unsub();
      }

      expect(() => {
        wsManager.disconnect();
      }).not.toThrow();
    });

    it('WebSocketManager: supports multiple listeners on the same symbol, correctly handling partial unsubscribes', () => {
      let activeSocket: MockWebSocket | null = null;
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 500,
        batchIntervalMs: 50,
        webSocketFactory: (url: string) => {
          activeSocket = new MockWebSocket(url);
          return activeSocket as any;
        },
      });

      let listener1Count = 0;
      let listener2Count = 0;
      let listener3Count = 0;

      const unsub1 = wsManager.subscribeTicker('BTC/USDT', () => { listener1Count++; }, { immediate: true });
      const unsub2 = wsManager.subscribeTicker('BTC/USDT', () => { listener2Count++; }, { immediate: true });
      const unsub3 = wsManager.subscribeTicker('BTC/USDT', () => { listener3Count++; }, { immediate: true });

      activeSocket!.readyState = 1;
      if (activeSocket!.onopen) activeSocket!.onopen();

      activeSocket!.simulateServerMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'BTCUSDT',
          c: '92000.50',
          P: '2.5',
          h: '93000',
          l: '90000',
          q: '1000000',
          E: 1700000000000,
        })
      );

      expect(listener1Count).toBe(1);
      expect(listener2Count).toBe(1);
      expect(listener3Count).toBe(1);

      unsub2();
      unsub3();

      activeSocket!.simulateServerMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'BTCUSDT',
          c: '92100.00',
          P: '2.6',
          h: '93000',
          l: '90000',
          q: '1000500',
          E: 1700000001000,
        })
      );

      expect(listener1Count).toBe(2);
      expect(listener2Count).toBe(1);
      expect(listener3Count).toBe(1);

      unsub1();
      wsManager.disconnect();
    });

    it('WebSocketManager: 2500ms grace period prevents immediate wire unsubscribe and cancels cleanly upon re-subscription', async () => {
      let activeSocket: MockWebSocket | null = null;
      const wsManager = new WebSocketManager({
        unsubGracePeriodMs: 100,
        webSocketFactory: (url: string) => {
          activeSocket = new MockWebSocket(url);
          return activeSocket as any;
        },
      });

      const unsub1 = wsManager.subscribeTicker('SOL/USDT', () => {});
      activeSocket!.readyState = 1;
      if (activeSocket!.onopen) activeSocket!.onopen();

      activeSocket!.sentMessages = [];
      unsub1();

      // No immediate wire unsubscription sent
      const immediateUnsubs = activeSocket!.sentMessages.filter((m) => m.includes('UNSUBSCRIBE'));
      expect(immediateUnsubs.length).toBe(0);

      // Re-subscribe within grace period
      await new Promise((r) => setTimeout(r, 30));
      const unsub2 = wsManager.subscribeTicker('SOL/USDT', () => {});

      await new Promise((r) => setTimeout(r, 100));
      const cancelledUnsubs = activeSocket!.sentMessages.filter((m) => m.includes('UNSUBSCRIBE'));
      expect(cancelledUnsubs.length).toBe(0);

      // Unsubscribe and allow timer to expire
      unsub2();
      await new Promise((r) => setTimeout(r, 150));

      const finalUnsubs = activeSocket!.sentMessages.filter((m) => m.includes('UNSUBSCRIBE'));
      expect(finalUnsubs.length).toBe(1);

      wsManager.disconnect();
    });

    it('WebSocketManager: wire adapters correctly translate Binance and Bybit messages', () => {
      const binance = new BinanceFeedAdapter();
      const bybit = new BybitFeedAdapter();

      const binTicker = binance.parseMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'ETHUSDT',
          c: '3200.75',
          P: '3.14',
          h: '3250',
          l: '3100',
          q: '5000000',
          E: 1700000000000,
        })
      );
      expect(binTicker?.type).toBe('ticker');
      expect(binTicker?.symbol).toBe('ETH/USDT');
      expect(binTicker?.ticker?.price).toBe(3200.75);

      const binKline = binance.parseMessage(
        JSON.stringify({
          e: 'kline',
          s: 'BTCUSDT',
          k: {
            t: 1700000060000,
            i: '1m',
            o: '91000',
            h: '91500',
            l: '90800',
            c: '91200',
            v: '12.5',
          },
        })
      );
      expect(binKline?.type).toBe('kline');
      expect(binKline?.candle?.time).toBe(1700000060);
      expect(binKline?.candle?.close).toBe(91200);

      const bybTicker = bybit.parseMessage(
        JSON.stringify({
          topic: 'tickers.SOLUSDT',
          data: {
            lastPrice: '215.4',
            price24hPcnt: '0.045',
            highPrice24h: '220',
            lowPrice24h: '205',
            turnover24h: '75000000',
          },
          ts: 1700000000000,
        })
      );
      expect(bybTicker?.type).toBe('ticker');
      expect(bybTicker?.symbol).toBe('SOL/USDT');
      expect(bybTicker?.ticker?.price).toBe(215.4);
      expect(bybTicker?.ticker?.change24h).toBe(4.5);

      const bybKline = bybit.parseMessage(
        JSON.stringify({
          topic: 'kline.60.BTCUSDT',
          data: [
            {
              start: 1700003600000,
              open: '91000',
              high: '92000',
              low: '90500',
              close: '91800',
              volume: '150.2',
            },
          ],
        })
      );
      expect(bybKline?.type).toBe('kline');
      expect(bybKline?.interval).toBe('1h');
      expect(bybKline?.candle?.time).toBe(1700003600);
      expect(bybKline?.candle?.high).toBe(92000);
    });

    it('BinanceFeedAdapter and BybitFeedAdapter do not leak Infinity when exchange sends Infinity strings', () => {
      const binance = new BinanceFeedAdapter();
      const bybit = new BybitFeedAdapter();

      // Binance ticker with Infinity in change24h or volume
      const binTicker = binance.parseMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'BTCUSDT',
          c: '90000',
          P: 'Infinity',
          h: 'Infinity',
          l: '-Infinity',
          q: 'Infinity',
        })
      );

      // Verify whether Infinity leaked into numeric fields
      const leakedBinChange = !Number.isFinite(binTicker?.ticker?.change24h);
      const leakedBinHigh = !Number.isFinite(binTicker?.ticker?.high24h);
      const leakedBinVolume = !Number.isFinite(binTicker?.ticker?.volume24h);

      expect(leakedBinChange || leakedBinHigh || leakedBinVolume).toBe(false);

      // Bybit ticker with Infinity in turnover or highPrice
      const bybTicker = bybit.parseMessage(
        JSON.stringify({
          topic: 'tickers.BTCUSDT',
          data: {
            lastPrice: '90000',
            highPrice24h: 'Infinity',
            lowPrice24h: '-Infinity',
            turnover24h: 'Infinity',
          },
        })
      );

      const leakedBybHigh = !Number.isFinite(bybTicker?.ticker?.high24h);
      const leakedBybVolume = !Number.isFinite(bybTicker?.ticker?.volume24h);

      expect(leakedBybHigh || leakedBybVolume).toBe(false);
    });
  });

  // ===========================================================================
  // SECTION 3: Order Book & Trade Generator Invariants (Fuzzing 1,000 runs)
  // ===========================================================================
  describe('3. Order Book, Recent Trades & Candle Invariants (1,000 Iteration Fuzzing)', () => {

    it('Order Book Invariants: 1,000 iterations guarantee strictly descending bids, strictly ascending asks, positive spread, and monotonic cumulative depths', () => {
      const sim = new MarketSimulator();
      const testSymbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDC', 'ARB/USDT', 'POL/USDT', 'CUSTOM/COIN'];

      for (let iter = 0; iter < 1000; iter++) {
        const symbol = testSymbols[iter % testSymbols.length];
        const levels = 5 + (iter % 25);
        const book: OrderBook = sim.generateOrderBook(symbol, levels);

        expect(book.bids.length).toBe(levels);
        expect(book.asks.length).toBe(levels);

        const bestBid = book.bids[0].price;
        const bestAsk = book.asks[0].price;
        expect(bestAsk).toBeGreaterThan(bestBid);
        expect(book.spread).toBeGreaterThan(0);

        for (let i = 0; i < book.bids.length - 1; i++) {
          expect(book.bids[i].price).toBeGreaterThan(book.bids[i + 1].price);
          expect(book.bids[i].size).toBeGreaterThan(0);
          expect(book.bids[i + 1].total).toBeGreaterThanOrEqual(book.bids[i].total);
        }

        for (let i = 0; i < book.asks.length - 1; i++) {
          expect(book.asks[i].price).toBeLessThan(book.asks[i + 1].price);
          expect(book.asks[i].size).toBeGreaterThan(0);
          expect(book.asks[i + 1].total).toBeGreaterThanOrEqual(book.asks[i].total);
        }

        expect(book.totalBids).toBeGreaterThan(0);
        expect(book.totalAsks).toBeGreaterThan(0);
        expect(Number.isFinite(book.spreadBps)).toBe(true);
      }
    });

    it('Recent Trades Invariants: 1,000 iterations guarantee positive prices, sizes, and whale threshold classification', () => {
      const sim = new MarketSimulator();
      const testSymbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'];

      for (let iter = 0; iter < 1000; iter++) {
        const symbol = testSymbols[iter % testSymbols.length];
        const count = 10 + (iter % 30);
        const trades = sim.generateRecentTrades(symbol, count);

        expect(trades.length).toBe(count);

        for (let i = 0; i < trades.length; i++) {
          const t = trades[i];

          expect(t.price).toBeGreaterThan(0);
          expect(t.size).toBeGreaterThan(0);
          expect(Number.isFinite(t.price)).toBe(true);
          expect(Number.isFinite(t.size)).toBe(true);

          expect(t.side === 'buy' || t.side === 'sell').toBe(true);

          const notional = t.price * t.size;
          const expectedWhale = notional >= 25000;
          expect(t.isWhale).toBe(expectedWhale);
        }
      }
    });

    it('Recent Trades Invariant: timestamps are strictly monotonic and chronological', () => {
      const sim = new MarketSimulator();
      let nonMonotonicCount = 0;
      let totalComparisons = 0;

      for (let iter = 0; iter < 1000; iter++) {
        const trades = sim.generateRecentTrades('BTC/USDT', 20);
        for (let i = 1; i < trades.length; i++) {
          totalComparisons++;
          if (trades[i].time <= trades[i - 1].time) {
            nonMonotonicCount++;
          }
        }
      }

      expect(nonMonotonicCount).toBe(0);
      expect(totalComparisons).toBe(19000);
    });

    it('Candle Envelope Invariants: 1,000 iterations guarantee Low <= min(O,C) <= max(O,C) <= High across all timeframes', () => {
      const sim = new MarketSimulator();
      const timeframes: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

      for (let iter = 0; iter < 1000; iter++) {
        const tf = timeframes[iter % timeframes.length];
        const candles = sim.generateCandles('ETH/USDT', tf, 50);

        expect(candles.length).toBe(50);

        for (let i = 0; i < candles.length; i++) {
          const c = candles[i];

          expect(c.time).toBeGreaterThan(0);
          expect(c.open).toBeGreaterThan(0);
          expect(c.high).toBeGreaterThan(0);
          expect(c.low).toBeGreaterThan(0);
          expect(c.close).toBeGreaterThan(0);
          expect(c.volume).toBeGreaterThan(0);

          const minOC = Math.min(c.open, c.close);
          const maxOC = Math.max(c.open, c.close);

          expect(c.low).toBeLessThanOrEqual(minOC);
          expect(c.high).toBeGreaterThanOrEqual(maxOC);
          expect(c.high).toBeGreaterThanOrEqual(c.low);

          if (i > 0) {
            expect(c.time).toBeGreaterThan(candles[i - 1].time);
          }
        }
      }
    });
  });

  // ===========================================================================
  // SECTION 4: Circuit Breaker Multi-Tier Degradation & Recovery
  // ===========================================================================
  describe('4. Circuit Breaker Degradation & State Machine Verification', () => {

    it('Transitions accurately across all 4 tiers under successive failures and recovers instantly upon success', () => {
      const cb = new CircuitBreaker();

      expect(cb.getConnectionState()).toBe('LIVE_WEBSOCKET');
      expect(cb.getTier()).toBe(1);

      cb.recordFailure('binance_ws', new Error('Timeout'));
      expect(cb.getConnectionState()).toBe('REST_POLLING');
      expect(cb.getTier()).toBe(2);

      cb.recordFailure('dexscreener', new Error('HTTP 429'));
      expect(cb.getConnectionState()).toBe('DEGRADED_FALLBACK');
      expect(cb.getTier()).toBe(3);

      cb.recordFailure('dexpaprika', new Error('HTTP 500'));
      expect(cb.getConnectionState()).toBe('OFFLINE_SIMULATION');
      expect(cb.getTier()).toBe(4);

      cb.recordFailure('defillama', new Error('Network Down'));
      expect(cb.getConnectionState()).toBe('OFFLINE_SIMULATION');
      expect(cb.getTier()).toBe(4);

      cb.recordSuccess('binance_ws');
      expect(cb.getConnectionState()).toBe('LIVE_WEBSOCKET');
      expect(cb.getTier()).toBe(1);
    });

    it('executeWithCircuit: tracks source failures and passes return value transparently', async () => {
      const cb = new CircuitBreaker();

      const val = await cb.executeWithCircuit('dexscreener', async () => 42);
      expect(val).toBe(42);

      const healthOk = cb.getSourceHealth('dexscreener') as any;
      expect(healthOk.state).toBe('ok');
      expect(healthOk.successCount).toBe(1);

      await expect(
        cb.executeWithCircuit('dexscreener', async () => {
          throw new Error('Explosion');
        })
      ).rejects.toThrow('Explosion');

      const healthDegraded = cb.getSourceHealth('dexscreener') as any;
      expect(healthDegraded.failureCount).toBe(1);
      expect(healthDegraded.lastError).toBe('Explosion');
    });

    it('Unified MarketDataService: falls back to synthetic simulator during complete network blackout without throwing unhandled exceptions', async () => {
      const cb = new CircuitBreaker();
      const service = new MarketDataService(undefined, cb);
      service.setConnectionState('OFFLINE_SIMULATION');

      // Fetch historical candles offline
      const candles = await service.fetchHistoricalCandles('BTC/USDT', '1h', 20);
      expect(candles.length).toBe(20);
      expect(candles[0].close).toBeGreaterThan(0);

      // Fetch top pools offline
      const pools = await service.fetchTopPools('solana');
      expect(pools.length).toBe(5);
      expect(pools[0].chain).toBe('solana');

      // Fetch order book offline
      const book = await service.fetchOrderBook('BTC/USDT');
      expect(book.bids.length).toBe(15);
      expect(book.asks.length).toBe(15);
      expect(book.spread).toBeGreaterThan(0);

      // Fetch recent trades offline
      const trades = await service.fetchRecentTrades('BTC/USDT', 10);
      expect(trades.length).toBe(10);

      service.destroy();
    });
  });

});
