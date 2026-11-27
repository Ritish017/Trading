/**
 * ============================================================================
 * Crypto Labs - Milestone 2 Comprehensive Unit & Integration Test Suite
 * ============================================================================
 * Covers:
 * 1. WebSocketManager & Feed Adapters (Binance & Bybit feeds, states, reconnects, refCount, throttling)
 * 2. REST Adapters & In-Memory TTL Cache (DexScreener, DexPaprika, DefiLlama normalization & failover)
 * 3. 4-Tier Circuit Breaker (Transitions, source health tracking, simulation hooks)
 * 4. High-Fidelity Synthetic Market Simulator (GBM, OU, OHLCV geometry, deterministic seed, order book, whales)
 * 5. Unified MarketDataService (Contract compliance, multi-source orchestration, failover resilience)
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  WebSocketManager,
  BinanceFeedAdapter,
  BybitFeedAdapter,
  toUnifiedSymbol,
  toExchangeSymbol,
} from './websocketManager';
import {
  SimpleTTLCache,
  safeFloat,
  normalizeChain,
  DexScreenerAdapter,
  DexPaprikaAdapter,
  DefiLlamaAdapter,
  RestAdaptersRegistry,
} from './restAdapters';
import { CircuitBreaker } from './circuitBreaker';
import { MarketSimulator, SimulatorPRNG } from './marketSimulator';
import { MarketDataService } from './marketData';
import type { Timeframe, SupportedChain } from '../types/market';

// ─── Mock WebSocket Implementation for Testing ──────────────────────────────

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  readyState = 0; // 0: CONNECTING, 1: OPEN, 2: CLOSING, 3: CLOSED
  url: string;
  sentMessages: string[] = [];

  onopen: ((ev: any) => void) | null = null;
  onmessage: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;
  onclose: ((ev: any) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sentMessages.push(data);
  }

  close(code = 1000, reason = 'Normal Closure') {
    this.readyState = 3;
    if (this.onclose) this.onclose({ code, reason } as any);
  }

  simulateOpen() {
    this.readyState = 1;
    if (this.onopen) this.onopen({} as any);
  }

  simulateMessage(data: string) {
    if (this.onmessage) this.onmessage({ data } as any);
  }

  simulateError(error: any = new Error('Socket Error')) {
    if (this.onerror) this.onerror(error);
    this.close(1006, 'Abnormal Closure');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. WebSocketManager & Adapters Test Suite
// ─────────────────────────────────────────────────────────────────────────────

describe('1. WebSocketManager & Feed Adapters (websocketManager.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe('Connection State Machine & Transitions', () => {
    it('initializes in DISCONNECTED state', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      expect(manager.getConnectionState()).toBe('DISCONNECTED');
      expect(manager.isConnected()).toBe(false);
    });

    it('transitions DISCONNECTED -> CONNECTING -> CONNECTED', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      expect(manager.getConnectionState()).toBe('CONNECTING');

      const ws = MockWebSocket.instances[0];
      expect(ws).toBeDefined();
      ws.simulateOpen();

      expect(manager.getConnectionState()).toBe('CONNECTED');
      expect(manager.isConnected()).toBe(true);
    });

    it('transitions to RECONNECTING upon socket error and attempts reconnect', () => {
      const manager = new WebSocketManager({
        baseReconnectDelayMs: 1000,
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      ws.simulateError();
      expect(manager.getConnectionState()).toBe('RECONNECTING');

      // Fast-forward backoff delay (1000ms + up to 1000ms jitter)
      vi.advanceTimersByTime(2500);
      expect(MockWebSocket.instances.length).toBeGreaterThanOrEqual(2);
    });

    it('transitions to FAILED after maxReconnectAttempts are exhausted across feeds', () => {
      const manager = new WebSocketManager({
        maxReconnectAttempts: 2,
        baseReconnectDelayMs: 100,
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();

      // Trigger Binance failures -> fallback to Bybit -> Bybit failures -> FAILED
      for (let i = 0; i < 6; i++) {
        const lastWs = MockWebSocket.instances[MockWebSocket.instances.length - 1];
        if (lastWs && lastWs.readyState !== 3) {
          lastWs.simulateError();
        }
        vi.advanceTimersByTime(2000);
      }

      expect(manager.getConnectionState()).toBe('FAILED');
    });

    it('resets reconnectAttempts after staying connected for 5s', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      vi.advanceTimersByTime(5500); // Exceeds 5000ms healthy threshold
      expect(manager.getConnectionState()).toBe('CONNECTED');
    });

    it('allows clean disconnect and state listeners', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      const states: string[] = [];
      const unsub = manager.onStateChange((state) => states.push(state));

      manager.connect();
      MockWebSocket.instances[0].simulateOpen();
      manager.disconnect();

      expect(states).toContain('CONNECTING');
      expect(states).toContain('CONNECTED');
      expect(states).toContain('DISCONNECTED');
      expect(manager.getConnectionState()).toBe('DISCONNECTED');
      unsub();
    });

    it('supports switching feeds between Binance and Bybit', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      expect(manager.getActiveFeed()).toBe('binance');

      manager.switchFeed('bybit');
      expect(manager.getActiveFeed()).toBe('bybit');
      expect(MockWebSocket.instances[1].url).toContain('bybit.com');
    });
  });

  describe('Normalization Accuracy', () => {
    it('normalizes Binance 24hrTicker into MarketTicker with zero NaN leakage', () => {
      const adapter = new BinanceFeedAdapter();
      const raw = JSON.stringify({
        e: '24hrTicker',
        E: 1700000000000,
        s: 'BTCUSDT',
        c: '91250.50',
        P: '2.45',
        h: '92000.00',
        l: '90000.00',
        q: '150000000.00',
      });

      const parsed = adapter.parseMessage(raw);
      expect(parsed?.type).toBe('ticker');
      expect(parsed?.ticker?.symbol).toBe('BTC/USDT');
      expect(parsed?.ticker?.price).toBe(91250.5);
      expect(parsed?.ticker?.change24h).toBe(2.45);
      expect(parsed?.ticker?.volume24h).toBe(150000000);
      expect(Number.isFinite(parsed?.ticker?.price)).toBe(true);
    });

    it('normalizes Bybit V5 ticker into MarketTicker with ratio to percentage conversion', () => {
      const adapter = new BybitFeedAdapter();
      const raw = JSON.stringify({
        topic: 'tickers.BTCUSDT',
        ts: 1700000000000,
        data: {
          symbol: 'BTCUSDT',
          lastPrice: '91250.5',
          price24hPcnt: '0.0245', // 2.45%
          highPrice24h: '92000.0',
          lowPrice24h: '90000.0',
          turnover24h: '150000000.0',
        },
      });

      const parsed = adapter.parseMessage(raw);
      expect(parsed?.type).toBe('ticker');
      expect(parsed?.ticker?.symbol).toBe('BTC/USDT');
      expect(parsed?.ticker?.price).toBe(91250.5);
      expect(parsed?.ticker?.change24h).toBeCloseTo(2.45, 2);
    });

    it('normalizes Binance kline into OHLCV with time in seconds', () => {
      const adapter = new BinanceFeedAdapter();
      const raw = JSON.stringify({
        e: 'kline',
        s: 'ETHUSDT',
        k: {
          t: 1700000000000,
          o: '3150.00',
          h: '3180.00',
          l: '3140.00',
          c: '3175.50',
          v: '450.25',
          i: '1m',
        },
      });

      const parsed = adapter.parseMessage(raw);
      expect(parsed?.type).toBe('kline');
      expect(parsed?.candle?.time).toBe(1700000000); // Standardized seconds
      expect(parsed?.candle?.open).toBe(3150.0);
      expect(parsed?.candle?.close).toBe(3175.5);
    });

    it('normalizes Bybit kline into OHLCV with time in seconds', () => {
      const adapter = new BybitFeedAdapter();
      const raw = JSON.stringify({
        topic: 'kline.60.BTCUSDT',
        data: [
          {
            start: 1700003600000,
            open: '91000.0',
            high: '91500.0',
            low: '90800.0',
            close: '91200.0',
            volume: '120.5',
          },
        ],
      });

      const parsed = adapter.parseMessage(raw);
      expect(parsed?.type).toBe('kline');
      expect(parsed?.interval).toBe('1h');
      expect(parsed?.candle?.time).toBe(1700003600);
      expect(parsed?.candle?.close).toBe(91200.0);
    });

    it('bidirectionally maps symbols accurately', () => {
      expect(toExchangeSymbol('BTC/USDT')).toBe('BTCUSDT');
      expect(toExchangeSymbol('ETH/USDT')).toBe('ETHUSDT');
      expect(toUnifiedSymbol('BTCUSDT')).toBe('BTC/USDT');
      expect(toUnifiedSymbol('ETHUSDT')).toBe('ETH/USDT');
    });
  });

  describe('Subscription Reference Counting & Grace Period', () => {
    it('sends wire SUBSCRIBE on first subscriber and omits wire message on second subscriber', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      const cb1 = vi.fn();
      const cb2 = vi.fn();

      const unsub1 = manager.subscribeTicker('BTC/USDT', cb1);
      expect(ws.sentMessages.length).toBe(1);
      expect(ws.sentMessages[0]).toContain('btcusdt@ticker');

      const unsub2 = manager.subscribeTicker('BTC/USDT', cb2);
      expect(ws.sentMessages.length).toBe(1); // No redundant wire message sent
      expect(manager.getSubscriptionCount()).toBe(1);

      unsub1();
      expect(ws.sentMessages.length).toBe(1);

      unsub2(); // refCount -> 0, grace timer started
      vi.advanceTimersByTime(2600); // 2500ms grace period expires
      expect(ws.sentMessages.length).toBe(2);
      expect(ws.sentMessages[1]).toContain('UNSUBSCRIBE');
    });

    it('cancels grace unsubscription if re-subscribed within 2500ms grace window', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      const cb1 = vi.fn();
      const unsub1 = manager.subscribeTicker('ETH/USDT', cb1);
      unsub1(); // refCount -> 0, grace timer armed

      vi.advanceTimersByTime(1200); // 1200ms elapsed (< 2500ms)

      // Re-mount / re-subscribe
      const cb2 = vi.fn();
      manager.subscribeTicker('ETH/USDT', cb2);

      vi.advanceTimersByTime(2000); // original 2500ms passed
      expect(ws.sentMessages.filter((m) => m.includes('UNSUBSCRIBE'))).toHaveLength(0);
    });

    it('manages candle kline subscriptions and wire payloads', () => {
      const manager = new WebSocketManager({
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      const unsub = manager.subscribeCandles('BTC/USDT', '15m', vi.fn());
      expect(ws.sentMessages.some((m) => m.includes('btcusdt@kline_15m'))).toBe(true);

      unsub();
      vi.advanceTimersByTime(2600);
      expect(ws.sentMessages.some((m) => m.includes('UNSUBSCRIBE'))).toBe(true);
    });
  });

  describe('Render-Safe Batching & Throttling Buffer (100ms)', () => {
    it('coalesces rapid ticks into 1 tick dispatch every 100ms for buffered subscribers', () => {
      const manager = new WebSocketManager({
        batchIntervalMs: 100,
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      const callback = vi.fn();
      manager.subscribeTicker('BTC/USDT', callback);

      // Dispatch 15 incoming ticks within a 50ms interval
      for (let i = 0; i < 15; i++) {
        ws.simulateMessage(
          JSON.stringify({
            e: '24hrTicker',
            s: 'BTCUSDT',
            c: String(91000 + i * 10),
            P: '2.0',
            h: '92000',
            l: '90000',
            q: '5000000',
            E: Date.now(),
          })
        );
      }

      // Callbacks should not have fired yet before 100ms tick
      expect(callback).not.toHaveBeenCalled();

      // Advance timer by 100ms
      vi.advanceTimersByTime(100);

      // Exactly 1 coalesced dispatch received with the latest value (91000 + 14 * 10 = 91140)
      expect(callback).toHaveBeenCalledTimes(1);
      expect(callback.mock.calls[0][0].price).toBe(91140);
    });

    it('immediately bypasses buffer when immediate: true option is supplied', () => {
      const manager = new WebSocketManager({
        batchIntervalMs: 100,
        webSocketFactory: (url) => new MockWebSocket(url) as any,
      });
      manager.connect();
      const ws = MockWebSocket.instances[0];
      ws.simulateOpen();

      const immediateCb = vi.fn();
      manager.subscribeTicker('SOL/USDT', immediateCb, { immediate: true });

      ws.simulateMessage(
        JSON.stringify({
          e: '24hrTicker',
          s: 'SOLUSDT',
          c: '215.5',
          P: '1.2',
          h: '220',
          l: '210',
          q: '1000000',
          E: Date.now(),
        })
      );

      // Dispatched instantaneously without waiting for 100ms flush
      expect(immediateCb).toHaveBeenCalledTimes(1);
      expect(immediateCb.mock.calls[0][0].price).toBe(215.5);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. REST Adapters & In-Memory TTL Cache Test Suite
// ─────────────────────────────────────────────────────────────────────────────

describe('2. REST Adapters & In-Memory Cache (restAdapters.ts)', () => {
  describe('SimpleTTLCache', () => {
    it('stores and retrieves cached items before expiration', () => {
      const cache = new SimpleTTLCache();
      cache.set('test:key', { value: 123 }, 500);

      expect(cache.get('test:key')).toEqual({ value: 123 });
    });

    it('expires and removes items after TTL elapses', () => {
      vi.useFakeTimers();
      const cache = new SimpleTTLCache();
      cache.set('test:expiring', 'foo', 200);

      expect(cache.get('test:expiring')).toBe('foo');
      vi.advanceTimersByTime(250);
      expect(cache.get('test:expiring')).toBeNull();
      vi.useRealTimers();
    });

    it('clears all cached items on clear()', () => {
      const cache = new SimpleTTLCache();
      cache.set('k1', 'v1', 10000);
      cache.set('k2', 'v2', 10000);
      cache.clear();

      expect(cache.get('k1')).toBeNull();
      expect(cache.get('k2')).toBeNull();
    });
  });

  describe('Utility Sanitizers', () => {
    it('safeFloat gracefully handles strings, numbers, NaN, null, and undefined', () => {
      expect(safeFloat('123.45')).toBe(123.45);
      expect(safeFloat(99.9)).toBe(99.9);
      expect(safeFloat(NaN, 10)).toBe(10);
      expect(safeFloat(null, 5)).toBe(5);
      expect(safeFloat(undefined, 0)).toBe(0);
      expect(safeFloat('invalid_str', 0)).toBe(0);
      expect(safeFloat(Infinity, 0)).toBe(0);
    });

    it('normalizeChain maps multi-chain variants to SupportedChain', () => {
      expect(normalizeChain('solana')).toBe('solana');
      expect(normalizeChain('SOL')).toBe('solana');
      expect(normalizeChain('base')).toBe('base');
      expect(normalizeChain('arbitrum')).toBe('arbitrum');
      expect(normalizeChain('bsc')).toBe('bsc');
      expect(normalizeChain('binance')).toBe('bsc');
      expect(normalizeChain('polygon')).toBe('polygon');
      expect(normalizeChain('matic')).toBe('polygon');
      expect(normalizeChain('ethereum')).toBe('ethereum');
      expect(normalizeChain('unknown_chain')).toBe('ethereum');
    });
  });

  describe('DexScreenerAdapter', () => {
    it('normalizes raw pair payloads into LiquidityPool model', async () => {
      const adapter = new DexScreenerAdapter();
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          pairs: [
            {
              chainId: 'base',
              dexId: 'aerodrome',
              pairAddress: '0x868eed6bad4bd368cd053b766f84cc727697589a',
              baseToken: { address: '0x1', name: 'Solana', symbol: 'SOL' },
              quoteToken: { address: '0x2', name: 'USD Coin', symbol: 'USDC' },
              priceUsd: '214.50',
              liquidity: { usd: 15000000 },
              volume: { h24: 8500000 },
            },
          ],
        }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const pools = await adapter.searchPairs('SOL');
      expect(pools).toHaveLength(1);
      const p = pools[0];
      expect(p.chain).toBe('base');
      expect(p.dex).toBe('Aerodrome');
      expect(p.name).toBe('SOL/USDC');
      expect(p.priceUsd).toBe(214.5);
      expect(p.liquidityUsd).toBe(15000000);
      expect(p.volume24h).toBe(8500000);

      vi.unstubAllGlobals();
    });

    it('throws error when DexScreener returns HTTP failure', async () => {
      const adapter = new DexScreenerAdapter();
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

      await expect(adapter.searchPairs('FAIL')).rejects.toThrow('DexScreener search failed: HTTP 500');
      vi.unstubAllGlobals();
    });
  });

  describe('DexPaprikaAdapter', () => {
    it('normalizes DexPaprika OHLCV candles with ascending chronological timestamps', async () => {
      const adapter = new DexPaprikaAdapter('https://mock.dexpaprika.com');
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          {
            time_open: '2026-11-08T05:00:00Z',
            time_close: '2026-11-08T06:00:00Z',
            open: 3100.5,
            high: 3150.0,
            low: 3090.0,
            close: 3140.0,
            volume: 25000,
          },
          {
            time_open: '2026-11-08T06:00:00Z',
            time_close: '2026-11-08T07:00:00Z',
            open: 3140.0,
            high: 3180.0,
            low: 3130.0,
            close: 3175.0,
            volume: 32000,
          },
        ],
      });
      vi.stubGlobal('fetch', mockFetch);

      const candles = await adapter.getPoolOHLCV('ethereum', '0xpool', '1h', 2);
      expect(candles).toHaveLength(2);
      expect(candles[0].time).toBeLessThan(candles[1].time);
      expect(candles[0].close).toBe(3140.0);
      expect(candles[1].close).toBe(3175.0);

      vi.unstubAllGlobals();
    });
  });

  describe('DefiLlamaAdapter', () => {
    it('fetches multi-chain TVL summary', async () => {
      const adapter = new DefiLlamaAdapter();
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => [
            { name: 'Ethereum', tvl: 65000000000 },
            { name: 'Solana', tvl: 8500000000 },
            { name: 'Arbitrum', tvl: 3200000000 },
          ],
        })
      );

      const chains = await adapter.getChainsTVL();
      expect(chains.length).toBeGreaterThanOrEqual(3);
      expect(chains.find((c) => c.chain === 'ethereum')?.tvlUsd).toBe(65000000000);

      vi.unstubAllGlobals();
    });
  });

  describe('RestAdaptersRegistry Failover', () => {
    it('falls back to DexPaprika when DexScreener throws error', async () => {
      const registry = new RestAdaptersRegistry();
      vi.spyOn(registry.dexScreener, 'searchPairs').mockRejectedValue(new Error('DexScreener Down'));
      vi.spyOn(registry.dexPaprika, 'searchTopPools').mockResolvedValue([
        {
          id: 'eth:0xfallback',
          chain: 'ethereum',
          dex: 'Uniswap V3',
          name: 'ETH/USDT',
          baseToken: 'ETH',
          quoteToken: 'USDT',
          priceUsd: 3180,
          liquidityUsd: 20000000,
          volume24h: 5000000,
        },
      ]);

      const pools = await registry.fetchTopPoolsWithFailover('ethereum');
      expect(pools).toHaveLength(1);
      expect(pools[0].id).toBe('eth:0xfallback');
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. 4-Tier Circuit Breaker Test Suite
// ─────────────────────────────────────────────────────────────────────────────

describe('3. 4-Tier Circuit Breaker (circuitBreaker.ts)', () => {
  let breaker: CircuitBreaker;

  beforeEach(() => {
    breaker = new CircuitBreaker();
  });

  it('initializes in Tier 1: LIVE_WEBSOCKET state', () => {
    expect(breaker.getConnectionState()).toBe('LIVE_WEBSOCKET');
    expect(breaker.getTier()).toBe(1);
  });

  it('degrades to Tier 2: REST_POLLING on first failure', () => {
    breaker.recordFailure('binance_ws', 'Network drop');
    expect(breaker.getConnectionState()).toBe('REST_POLLING');
    expect(breaker.getTier()).toBe(2);
  });

  it('degrades to Tier 3: DEGRADED_FALLBACK on second failure', () => {
    breaker.recordFailure('binance_ws', 'Error 1');
    breaker.recordFailure('dexscreener', 'HTTP 429');
    expect(breaker.getConnectionState()).toBe('DEGRADED_FALLBACK');
    expect(breaker.getTier()).toBe(3);
  });

  it('degrades to Tier 4: OFFLINE_SIMULATION on 3 or more failures', () => {
    breaker.recordFailure('binance_ws');
    breaker.recordFailure('dexscreener');
    breaker.recordFailure('dexpaprika');
    expect(breaker.getConnectionState()).toBe('OFFLINE_SIMULATION');
    expect(breaker.getTier()).toBe(4);
  });

  it('recovers cleanly to LIVE_WEBSOCKET when primary stream succeeds', () => {
    breaker.simulateDisconnect();
    breaker.simulateDisconnect();
    breaker.simulateDisconnect();
    expect(breaker.getConnectionState()).toBe('OFFLINE_SIMULATION');

    breaker.recordSuccess('binance_ws');
    expect(breaker.getConnectionState()).toBe('LIVE_WEBSOCKET');
    expect(breaker.getTier()).toBe(1);
  });

  it('supports test simulation hooks simulateDisconnect and simulateReconnect', () => {
    breaker.simulateDisconnect();
    expect(breaker.getConnectionState()).toBe('REST_POLLING');

    breaker.simulateDisconnect();
    expect(breaker.getConnectionState()).toBe('DEGRADED_FALLBACK');

    breaker.simulateDisconnect();
    expect(breaker.getConnectionState()).toBe('OFFLINE_SIMULATION');

    breaker.simulateReconnect();
    expect(breaker.getConnectionState()).toBe('LIVE_WEBSOCKET');
  });

  it('notifies subscribers via subscribe and onStateChange', () => {
    const subscriberEvents: string[] = [];
    const changeEvents: Array<{ state: string; prev: string }> = [];

    const unsub1 = breaker.subscribe('state', (state) => subscriberEvents.push(state));
    const unsub2 = breaker.onStateChange((state, prev) => changeEvents.push({ state, prev }));

    breaker.simulateDisconnect();
    expect(subscriberEvents).toContain('REST_POLLING');
    expect(changeEvents[0]).toEqual({ state: 'REST_POLLING', prev: 'LIVE_WEBSOCKET' });

    unsub1();
    unsub2();
  });

  it('tracks individual source health accurately', () => {
    breaker.recordFailure('defillama', 'Timeout');
    let health = breaker.getSourceHealth('defillama') as any;
    expect(health.state).toBe('degraded');
    expect(health.failureCount).toBe(1);

    breaker.recordFailure('defillama', 'Timeout 2');
    breaker.recordFailure('defillama', 'Timeout 3');
    health = breaker.getSourceHealth('defillama') as any;
    expect(health.state).toBe('down');
    expect(health.failureCount).toBe(3);

    breaker.recordSuccess('defillama');
    health = breaker.getSourceHealth('defillama') as any;
    expect(health.state).toBe('ok');
    expect(health.failureCount).toBe(0);
  });

  it('executeWithCircuit wraps task execution and records success/failure', async () => {
    const successResult = await breaker.executeWithCircuit('dexscreener', async () => 'data_ok');
    expect(successResult).toBe('data_ok');

    await expect(
      breaker.executeWithCircuit('dexscreener', async () => {
        throw new Error('Task Failed');
      })
    ).rejects.toThrow('Task Failed');

    const health = breaker.getSourceHealth('dexscreener') as any;
    expect(health.failureCount).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. High-Fidelity Synthetic Market Simulator Test Suite
// ─────────────────────────────────────────────────────────────────────────────

describe('4. High-Fidelity Market Simulator (marketSimulator.ts)', () => {
  let sim: MarketSimulator;

  beforeEach(() => {
    sim = new MarketSimulator(42);
  });

  afterEach(() => {
    sim.stopAllStreaming();
  });

  describe('Deterministic PRNG Seeding', () => {
    it('produces identical candle series with matching seeds', () => {
      const simA = new MarketSimulator(1337);
      const simB = new MarketSimulator(1337);

      const candlesA = simA.generateCandles('BTC/USDT', '1h', 40);
      const candlesB = simB.generateCandles('BTC/USDT', '1h', 40);

      expect(candlesA).toEqual(candlesB);
    });

    it('produces divergent paths with different seeds', () => {
      const simA = new MarketSimulator(101);
      const simB = new MarketSimulator(202);

      const candlesA = simA.generateCandles('ETH/USDT', '1h', 20);
      const candlesB = simB.generateCandles('ETH/USDT', '1h', 20);

      expect(candlesA).not.toEqual(candlesB);
    });
  });

  describe('Geometric Brownian Motion (GBM) Mathematical Invariants', () => {
    it('guarantees strictly positive prices under high volatility and drift', () => {
      let price = 50.0;
      for (let i = 0; i < 500; i++) {
        price = sim.stepGBM(price, -0.01, 0.08, 1.0);
        expect(price).toBeGreaterThan(0);
        expect(Number.isFinite(price)).toBe(true);
      }
    });

    it('SimulatorPRNG normal distribution produces zero mean and unit variance', () => {
      const prng = new SimulatorPRNG(999);
      const samples: number[] = [];
      const N = 2000;
      for (let i = 0; i < N; i++) {
        samples.push(prng.normal(0, 1));
      }
      const mean = samples.reduce((a, b) => a + b, 0) / N;
      const variance = samples.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / N;

      expect(mean).toBeCloseTo(0, 1);
      expect(variance).toBeCloseTo(1, 1);
    });
  });

  describe('Ornstein-Uhlenbeck (OU) Mean Reversion', () => {
    it('pulls perturbed spread back toward equilibrium mean', () => {
      const targetMean = 3.5;
      let spread = 30.0; // High initial spread perturbation
      for (let i = 0; i < 150; i++) {
        spread = sim.stepOU(spread, targetMean, 0.2, 0.5, 1.0);
      }
      expect(spread).toBeLessThan(8.0);
      expect(spread).toBeGreaterThan(0.1);
    });
  });

  describe('OHLCV Candlestick Geometry Invariants', () => {
    it('enforces High >= Open, High >= Close, Low <= Open, Low <= Close, Volume > 0', () => {
      const timeframes: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
      for (const tf of timeframes) {
        const candles = sim.generateCandles('BTC/USDT', tf, 50);
        expect(candles).toHaveLength(50);

        for (const c of candles) {
          expect(c.high).toBeGreaterThanOrEqual(c.open);
          expect(c.high).toBeGreaterThanOrEqual(c.close);
          expect(c.high).toBeGreaterThanOrEqual(c.low);
          expect(c.low).toBeLessThanOrEqual(c.open);
          expect(c.low).toBeLessThanOrEqual(c.close);
          expect(c.volume).toBeGreaterThan(0);
        }
      }
    });

    it('enforces strictly increasing chronological timestamps', () => {
      const candles = sim.generateCandles('SOL/USDC', '1h', 30);
      for (let i = 1; i < candles.length; i++) {
        expect(candles[i].time - candles[i - 1].time).toBe(3600);
      }
    });
  });

  describe('Order Book & Whale Classification', () => {
    it('produces positive spread and correctly sorted depth ladders', () => {
      const book = sim.generateOrderBook('BTC/USDT', 15);
      expect(book.bids).toHaveLength(15);
      expect(book.asks).toHaveLength(15);

      const bestBid = book.bids[0].price;
      const bestAsk = book.asks[0].price;
      expect(bestAsk).toBeGreaterThan(bestBid);
      expect(book.spread).toBeCloseTo(bestAsk - bestBid, 4);
      expect(book.spreadBps).toBeGreaterThan(0);

      // Bids sorted descending
      for (let i = 1; i < book.bids.length; i++) {
        expect(book.bids[i].price).toBeLessThan(book.bids[i - 1].price);
        expect(book.bids[i].total).toBeGreaterThan(book.bids[i - 1].total);
      }

      // Asks sorted ascending
      for (let i = 1; i < book.asks.length; i++) {
        expect(book.asks[i].price).toBeGreaterThan(book.asks[i - 1].price);
        expect(book.asks[i].total).toBeGreaterThan(book.asks[i - 1].total);
      }
    });

    it('accurately tags whale transactions >= $25,000 USD', () => {
      const trades = sim.generateRecentTrades('BTC/USDT', 50);
      expect(trades).toHaveLength(50);

      for (const t of trades) {
        const notional = t.price * t.size;
        expect(t.isWhale).toBe(notional >= 25000);
      }
    });

    it('generates rich pools across all 6 supported chains', () => {
      const chains: SupportedChain[] = ['ethereum', 'solana', 'base', 'arbitrum', 'bsc', 'polygon'];
      for (const chain of chains) {
        const pools = sim.generateTopPools(chain);
        expect(pools.length).toBeGreaterThanOrEqual(4);
        for (const p of pools) {
          expect(p.chain).toBe(chain);
          expect(p.liquidityUsd).toBeGreaterThan(0);
          expect(p.volume24h).toBeGreaterThan(0);
        }
      }
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Unified MarketDataService Integration Test Suite
// ─────────────────────────────────────────────────────────────────────────────

describe('5. Unified MarketDataService (marketData.ts)', () => {
  let service: MarketDataService;
  let sim: MarketSimulator;
  let breaker: CircuitBreaker;

  beforeEach(() => {
    sim = new MarketSimulator(555);
    breaker = new CircuitBreaker();
    service = new MarketDataService(sim, breaker);
  });

  afterEach(() => {
    service.destroy();
  });

  it('initializes with a valid connection state matching CircuitBreaker', () => {
    expect(service.getConnectionState()).toBe('LIVE_WEBSOCKET');
  });

  it('manages state transitions and degrades through all 4 circuit tiers', () => {
    service.setConnectionState('REST_POLLING');
    expect(service.getConnectionState()).toBe('REST_POLLING');

    service.setConnectionState('DEGRADED_FALLBACK');
    expect(service.getConnectionState()).toBe('DEGRADED_FALLBACK');

    service.setConnectionState('OFFLINE_SIMULATION');
    expect(service.getConnectionState()).toBe('OFFLINE_SIMULATION');

    service.setConnectionState('LIVE_WEBSOCKET');
    expect(service.getConnectionState()).toBe('LIVE_WEBSOCKET');
  });

  it('subscribeTicker emits immediate cached snapshot and cleans up on unsubscription', () => {
    let callCountA = 0;
    let callCountB = 0;

    const unsubA = service.subscribeTicker('BTC/USDT', () => callCountA++);
    const unsubB = service.subscribeTicker('BTC/USDT', () => callCountB++);

    expect(callCountA).toBeGreaterThanOrEqual(1);
    expect(callCountB).toBeGreaterThanOrEqual(1);

    unsubA();
    unsubB();
  });

  it('subscribeCandles provides clean subscription and teardown', () => {
    const unsub = service.subscribeCandles('ETH/USDT', '1h', (candle) => {
      expect(candle.open).toBeGreaterThan(0);
    });

    expect(typeof unsub).toBe('function');
    unsub();
  });

  it('fetchHistoricalCandles returns valid OHLCV series falling back to simulator', async () => {
    service.setConnectionState('OFFLINE_SIMULATION');
    const candles = await service.fetchHistoricalCandles('BTC/USDT', '1h', 50);

    expect(candles).toHaveLength(50);
    expect(candles[0].time).toBeLessThan(candles[candles.length - 1].time);
    expect(candles[0].open).toBeGreaterThan(0);
  });

  it('fetchTopPools returns pools falling back to simulator in offline mode', async () => {
    service.setConnectionState('OFFLINE_SIMULATION');
    const pools = await service.fetchTopPools('base');

    expect(pools.length).toBeGreaterThan(0);
    expect(pools[0].chain).toBe('base');
    expect(pools[0].liquidityUsd).toBeGreaterThan(0);
  });

  it('fetchOrderBook and fetchRecentTrades return valid microstructure data', async () => {
    const book = await service.fetchOrderBook('BTC/USDT');
    expect(book.bids.length).toBeGreaterThan(0);
    expect(book.asks.length).toBeGreaterThan(0);
    expect(book.spread).toBeGreaterThan(0);

    const trades = await service.fetchRecentTrades('BTC/USDT', 10);
    expect(trades).toHaveLength(10);
  });

  it('records source failure and success telemetry through CircuitBreaker', () => {
    service.recordSourceFailure('binance_ws', 'Socket reset');
    const health = service.getSourceHealth('binance_ws') as any;
    expect(health.failureCount).toBe(1);

    service.recordSourceSuccess('binance_ws');
    const recovered = service.getSourceHealth('binance_ws') as any;
    expect(recovered.failureCount).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Iteration 2 Adversarial Remediations & Regression Hardening
// ─────────────────────────────────────────────────────────────────────────────

describe('6. Iteration 2 Adversarial Remediations & Regression Hardening', () => {

  // Test Case 1: Monotonicity of Recent Trades Timestamps
  it('MarketSimulator.generateRecentTrades produces strictly monotonic timestamps across 150+ iterations', () => {
    const sim = new MarketSimulator(12345);
    const testSymbols = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'ARB/USDT', 'BNB/USDT'];
    let totalComparisons = 0;
    let timestampInversions = 0;

    for (let iter = 0; iter < 150; iter++) {
      const symbol = testSymbols[iter % testSymbols.length];
      const count = 10 + (iter % 30);
      const trades = sim.generateRecentTrades(symbol, count);

      expect(trades).toHaveLength(count);

      for (let i = 1; i < trades.length; i++) {
        totalComparisons++;
        // Strictly monotonic chronological ordering: t_{k} > t_{k-1}
        if (trades[i].time <= trades[i - 1].time) {
          timestampInversions++;
        }
      }
    }

    expect(totalComparisons).toBeGreaterThan(2500);
    expect(timestampInversions).toBe(0);
  });

  // Test Case 2: Sanitization of Infinity and -Infinity Strings in WebSocketManager and MarketDataService
  it('WebSocketManager and MarketDataService sanitize Infinity and -Infinity wire values into finite fallbacks', async () => {
    const binance = new BinanceFeedAdapter();
    const bybit = new BybitFeedAdapter();

    // 1. BinanceFeedAdapter sanitizes hostile Infinity / -Infinity strings
    const binanceRaw = JSON.stringify({
      e: '24hrTicker',
      s: 'BTCUSDT',
      c: '92000.5',
      P: 'Infinity',
      h: 'Infinity',
      l: '-Infinity',
      q: 'Infinity',
      E: 1700000000000,
    });

    const parsedBin = binance.parseMessage(binanceRaw);
    expect(parsedBin?.type).toBe('ticker');
    const binTicker = parsedBin?.ticker!;
    expect(Number.isFinite(binTicker.price)).toBe(true);
    expect(binTicker.price).toBe(92000.5);
    expect(Number.isFinite(binTicker.change24h)).toBe(true);
    expect(binTicker.change24h).toBe(0);
    expect(Number.isFinite(binTicker.high24h)).toBe(true);
    expect(binTicker.high24h).toBe(92000.5);
    expect(Number.isFinite(binTicker.low24h)).toBe(true);
    expect(binTicker.low24h).toBe(92000.5);
    expect(Number.isFinite(binTicker.volume24h)).toBe(true);
    expect(binTicker.volume24h).toBe(0);

    // 2. BybitFeedAdapter sanitizes hostile Infinity / -Infinity strings
    const bybitRaw = JSON.stringify({
      topic: 'tickers.BTCUSDT',
      data: {
        symbol: 'BTCUSDT',
        lastPrice: '92000.5',
        price24hPcnt: 'Infinity',
        highPrice24h: 'Infinity',
        lowPrice24h: '-Infinity',
        turnover24h: 'Infinity',
      },
      ts: 1700000000000,
    });

    const parsedByb = bybit.parseMessage(bybitRaw);
    expect(parsedByb?.type).toBe('ticker');
    const bybTicker = parsedByb?.ticker!;
    expect(Number.isFinite(bybTicker.change24h)).toBe(true);
    expect(bybTicker.change24h).toBe(0);
    expect(Number.isFinite(bybTicker.high24h)).toBe(true);
    expect(bybTicker.high24h).toBe(92000.5);
    expect(Number.isFinite(bybTicker.low24h)).toBe(true);
    expect(bybTicker.low24h).toBe(92000.5);
    expect(Number.isFinite(bybTicker.volume24h)).toBe(true);
    expect(bybTicker.volume24h).toBe(0);

    // 3. MarketDataService sanitizes hostile Infinity values from REST payloads
    const sim = new MarketSimulator();
    const breaker = new CircuitBreaker();
    breaker.setConnectionState('LIVE_WEBSOCKET');
    const service = new MarketDataService(sim, breaker);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        [1700000000000, 'Infinity', 'Infinity', '-Infinity', '3150.0', 'Infinity'],
      ],
    }));

    const candles = await service.fetchHistoricalCandles('ETH/USDT', '1h', 1);
    expect(candles).toHaveLength(1);
    const c = candles[0];
    expect(Number.isFinite(c.open)).toBe(true);
    expect(Number.isFinite(c.high)).toBe(true);
    expect(Number.isFinite(c.low)).toBe(true);
    expect(Number.isFinite(c.close)).toBe(true);
    expect(Number.isFinite(c.volume)).toBe(true);

    vi.unstubAllGlobals();
    service.destroy();
  });

  // Test Case 3: WebSocketManager.disconnect() clears all pending entry.graceTimer handles
  it('WebSocketManager.disconnect() properly clears all pending entry.graceTimer handles', () => {
    vi.useFakeTimers();
    const manager = new WebSocketManager({
      unsubGracePeriodMs: 2500,
      webSocketFactory: (url) => new MockWebSocket(url) as any,
    });
    manager.connect();
    const ws = MockWebSocket.instances[0];
    ws.simulateOpen();

    const cb = vi.fn();
    const unsub = manager.subscribeTicker('BTC/USDT', cb);

    // Trigger grace period timer
    unsub();

    const subscriptions = (manager as any).subscriptions as Map<string, any>;
    const entry = subscriptions.get('ticker:BTC/USDT');
    expect(entry).toBeDefined();
    expect(entry.graceTimer).not.toBeNull();

    // Disconnect must immediately clear and nullify the graceTimer handle
    manager.disconnect();
    expect(entry.graceTimer).toBeNull();

    // Advancing past grace window must not emit delayed wire messages
    vi.advanceTimersByTime(3000);
    const unsubWireMsgs = ws.sentMessages.filter((m) => m.includes('UNSUBSCRIBE'));
    expect(unsubWireMsgs).toHaveLength(0);

    vi.useRealTimers();
  });

  // Test Case 4: Idempotent Unsubscription Handlers
  it('unsubscription functions returned by subscribeTicker and subscribeCandles are idempotent', () => {
    const sim = new MarketSimulator();
    const breaker = new CircuitBreaker();
    const ws = new WebSocketManager({
      webSocketFactory: (url) => new MockWebSocket(url) as any,
    });
    const service = new MarketDataService(sim, breaker, ws);

    // 1. WebSocketManager multi-subscriber reference count protection
    ws.connect();
    const wsSocket = MockWebSocket.instances[0];
    if (wsSocket) wsSocket.simulateOpen();

    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const unsub1 = ws.subscribeTicker('BTC/USDT', cb1);
    const unsub2 = ws.subscribeTicker('BTC/USDT', cb2);

    const wsEntry = (ws as any).subscriptions.get('ticker:BTC/USDT');
    expect(wsEntry.refCount).toBe(2);

    // Calling unsub1 multiple times should only decrement refCount once
    unsub1();
    expect(wsEntry.refCount).toBe(1);
    unsub1();
    unsub1();
    expect(wsEntry.refCount).toBe(1);

    // Remaining listener still intact
    expect(wsEntry.callbacks.size).toBe(1);

    unsub2();
    expect(wsEntry.refCount).toBe(0);
    unsub2();
    expect(wsEntry.refCount).toBe(0);

    // 2. MarketDataService unsubscription idempotency
    const srvTickerCb = vi.fn();
    const srvTickerUnsub = service.subscribeTicker('SOL/USDT', srvTickerCb);

    expect(() => {
      srvTickerUnsub();
      srvTickerUnsub();
      srvTickerUnsub();
    }).not.toThrow();

    const srvCandleCb = vi.fn();
    const srvCandleUnsub = service.subscribeCandles('SOL/USDT', '1h', srvCandleCb);

    expect(() => {
      srvCandleUnsub();
      srvCandleUnsub();
      srvCandleUnsub();
    }).not.toThrow();

    service.destroy();
    ws.disconnect();
  });

  // Test Case 5: Preserving Custom Circuit Breaker Initial State in MarketDataService Constructor
  it('MarketDataService with a pre-configured customBreaker does not override the breaker initial state', () => {
    const sim = new MarketSimulator();

    // 1. Pre-configured OFFLINE_SIMULATION state preserved
    const breakerOffline = new CircuitBreaker();
    breakerOffline.setConnectionState('OFFLINE_SIMULATION');
    const serviceOffline = new MarketDataService(sim, breakerOffline);
    expect(serviceOffline.getConnectionState()).toBe('OFFLINE_SIMULATION');
    serviceOffline.destroy();

    // 2. Pre-configured REST_POLLING state preserved
    const breakerPolling = new CircuitBreaker();
    breakerPolling.setConnectionState('REST_POLLING');
    const servicePolling = new MarketDataService(sim, breakerPolling);
    expect(servicePolling.getConnectionState()).toBe('REST_POLLING');
    servicePolling.destroy();

    // 3. Pre-configured DEGRADED_FALLBACK state preserved
    const breakerDegraded = new CircuitBreaker();
    breakerDegraded.setConnectionState('DEGRADED_FALLBACK');
    const serviceDegraded = new MarketDataService(sim, breakerDegraded);
    expect(serviceDegraded.getConnectionState()).toBe('DEGRADED_FALLBACK');
    serviceDegraded.destroy();

    // 4. Options object signature preserves injected breaker state
    const breakerOpt = new CircuitBreaker();
    breakerOpt.setConnectionState('OFFLINE_SIMULATION');
    const serviceOpt = new MarketDataService({
      simulator: sim,
      circuitBreaker: breakerOpt,
    });
    expect(serviceOpt.getConnectionState()).toBe('OFFLINE_SIMULATION');
    serviceOpt.destroy();

    // 5. Explicit detectInitialState: true overrides injected state if requested
    const breakerForce = new CircuitBreaker();
    breakerForce.setConnectionState('OFFLINE_SIMULATION');
    const serviceForce = new MarketDataService({
      simulator: sim,
      circuitBreaker: breakerForce,
      detectInitialState: true,
    });
    expect(serviceForce.getConnectionState()).toBe('LIVE_WEBSOCKET');
    serviceForce.destroy();

    // 6. Default constructor without injected breaker performs online detection
    const defaultService = new MarketDataService(sim);
    expect(defaultService.getConnectionState()).toBe('LIVE_WEBSOCKET');
    defaultService.destroy();
  });
});
