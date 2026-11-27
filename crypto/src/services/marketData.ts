/**
 * ============================================================================
 * Crypto Labs - Unified Market Data Integration Service
 * ============================================================================
 * Orchestrates:
 * 1. WebSocket Streaming Engine (Binance & Bybit live feeds)
 * 2. Multi-Chain REST Adapters (DexScreener, DexPaprika, DefiLlama)
 * 3. 4-Tier Graceful Degradation Circuit Breaker
 * 4. High-Fidelity Synthetic Market Simulator (Offline Resilience)
 *
 * Implements canonical MarketDataService from PROJECT.md
 */

import type {
  OHLCV,
  MarketTicker,
  LiquidityPool,
  OrderBook,
  RecentTrade,
  Timeframe,
  ConnectionState,
  DataSourceId,
  SupportedChain,
  MarketDataService as IMarketDataService,
} from '../types/market';

import { wsManager, WebSocketManager, toExchangeSymbol } from './websocketManager';
import { restAdapters, RestAdaptersRegistry, safeFloat } from './restAdapters';
import { circuitBreaker, CircuitBreaker, SourceHealth } from './circuitBreaker';
import { marketSimulator, MarketSimulator } from './marketSimulator';

export type { SourceHealth };
export type TickerCallback = (ticker: MarketTicker) => void;
type CandleSource = "Exchange WebSocket" | "Simulator";
export type CandleCallback = (candle: OHLCV, source: CandleSource) => void;

export interface MarketDataServiceOptions {
  simulator?: MarketSimulator;
  circuitBreaker?: CircuitBreaker;
  ws?: WebSocketManager;
  rest?: RestAdaptersRegistry;
  detectInitialState?: boolean;
}

export class MarketDataService implements IMarketDataService {
  private ws: WebSocketManager;
  private rest: RestAdaptersRegistry;
  private breaker: CircuitBreaker;
  private simulator: MarketSimulator;

  // Subscription Registry
  private tickerSubscribers = new Map<string, Set<TickerCallback>>();
  private candleSubscribers = new Map<string, Set<CandleCallback>>();

  // Active Streaming Teardown Handles
  private activeWsTickerSubs = new Map<string, () => void>();
  private activeWsCandleSubs = new Map<string, () => void>();
  private activeSimStreams = new Map<string, () => void>();
  private pollingTimers = new Map<string, ReturnType<typeof setInterval>>();

  // In-Memory Snapshot Cache
  private cachedTickers = new Map<string, MarketTicker>();
  private cachedCandles = new Map<string, OHLCV[]>();
  private cachedPools = new Map<string, LiquidityPool[]>();

  // State change unsubscription
  private breakerUnsub?: () => void;
  private wsStateUnsub?: () => void;

  constructor(
    customSimulatorOrOptions?: MarketSimulator | MarketDataServiceOptions,
    customBreaker?: CircuitBreaker,
    customWs?: WebSocketManager,
    customRest?: RestAdaptersRegistry
  ) {
    const isOptions =
      customSimulatorOrOptions !== undefined &&
      !(customSimulatorOrOptions instanceof MarketSimulator) &&
      typeof customSimulatorOrOptions === 'object';

    const options: MarketDataServiceOptions = isOptions
      ? (customSimulatorOrOptions as MarketDataServiceOptions)
      : {};

    const simulator = isOptions ? options.simulator : (customSimulatorOrOptions as MarketSimulator | undefined);
    const breaker = isOptions ? options.circuitBreaker : customBreaker;
    const ws = isOptions ? options.ws : customWs;
    const rest = isOptions ? options.rest : customRest;

    this.simulator = simulator || marketSimulator;
    this.breaker = breaker || circuitBreaker;
    this.ws = ws || wsManager;
    this.rest = rest || restAdapters;

    // Preserve injected breaker's state:
    // Only auto-detect if no injected breaker was provided OR if explicitly requested
    const shouldDetectInitial = options.detectInitialState !== undefined
      ? options.detectInitialState
      : !breaker;

    if (shouldDetectInitial) {
      this.detectInitialState();
    }
    this.bindCircuitBreakerEvents();
  }

  private detectInitialState(): void {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.breaker.setConnectionState('OFFLINE_SIMULATION');
    } else {
      this.breaker.setConnectionState('LIVE_WEBSOCKET');
    }
  }

  private bindCircuitBreakerEvents(): void {
    this.breakerUnsub = this.breaker.onStateChange((state, prevState) => {
      this.handleStateTransition(prevState, state);
    });

    this.wsStateUnsub = this.ws.onStateChange((wsState) => {
      if (wsState === 'CONNECTED') {
        this.breaker.recordSuccess('binance_ws');
      } else if (wsState === 'FAILED') {
        this.breaker.recordFailure('binance_ws', 'WebSocket connection failed');
      }
    });
  }

  // ─── Connection State & Health Management ──────────────────────────────────

  public getConnectionState(): ConnectionState {
    return this.breaker.getConnectionState();
  }

  public setConnectionState(state: ConnectionState): void {
    this.breaker.setConnectionState(state);
  }

  public getSourceHealth(source?: DataSourceId): SourceHealth | SourceHealth[] {
    return this.breaker.getSourceHealth(source);
  }

  public recordSourceSuccess(source: DataSourceId): void {
    this.breaker.recordSuccess(source);
  }

  public recordSourceFailure(source: DataSourceId, error?: unknown): void {
    this.breaker.recordFailure(source, error);
  }

  private handleStateTransition(_prev: ConnectionState, current: ConnectionState): void {
    if (current === 'LIVE_WEBSOCKET') {
      // Stop synthetic streams, engage live WebSockets
      this.stopSimulationFeeds();
      this.syncLiveSubscriptions();
    } else {
      // Disconnect or suspend WS streams, engage synthetic/polling feeds
      this.stopLiveSubscriptions();
      this.ensureSimulationFeeds();
    }
  }

  private syncLiveSubscriptions(): void {
    // Re-bind tickers to WebSocketManager
    for (const [symbol, subs] of this.tickerSubscribers.entries()) {
      if (subs.size > 0 && !this.activeWsTickerSubs.has(symbol)) {
        const unsub = this.ws.subscribeTicker(symbol, (ticker) => {
          this.broadcastTicker(symbol, { ...ticker, source: "Exchange WebSocket" });
        });
        this.activeWsTickerSubs.set(symbol, unsub);
      }
    }

    // Re-bind candles to WebSocketManager
    for (const [key, subs] of this.candleSubscribers.entries()) {
      if (subs.size > 0 && !this.activeWsCandleSubs.has(key)) {
        const [symbol, interval] = key.split(':') as [string, Timeframe];
        const unsub = this.ws.subscribeCandles(symbol, interval, (candle) => {
          this.broadcastCandle(key, candle, "Exchange WebSocket");
        });
        this.activeWsCandleSubs.set(key, unsub);
      }
    }
  }

  private stopLiveSubscriptions(): void {
    for (const unsub of this.activeWsTickerSubs.values()) unsub();
    this.activeWsTickerSubs.clear();
    for (const unsub of this.activeWsCandleSubs.values()) unsub();
    this.activeWsCandleSubs.clear();
  }

  private ensureSimulationFeeds(): void {
    for (const [symbol, subs] of this.tickerSubscribers.entries()) {
      if (subs.size > 0 && !this.activeSimStreams.has(`ticker:${symbol}`)) {
        const teardown = this.simulator.startStreaming(
          symbol,
          '1m',
          {
            onTicker: (ticker) => this.broadcastTicker(symbol, { ...ticker, source: "Simulator" }),
          },
          800
        );
        this.activeSimStreams.set(`ticker:${symbol}`, teardown);
      }
    }

    for (const [key, subs] of this.candleSubscribers.entries()) {
      if (subs.size > 0 && !this.activeSimStreams.has(`candle:${key}`)) {
        const [symbol, interval] = key.split(':') as [string, Timeframe];
        const teardown = this.simulator.startStreaming(
          symbol,
          interval,
          {
            onCandle: (candle) => this.broadcastCandle(key, candle, "Simulator"),
          },
          1000
        );
        this.activeSimStreams.set(`candle:${key}`, teardown);
      }
    }
  }

  private stopSimulationFeeds(): void {
    for (const stop of this.activeSimStreams.values()) stop();
    this.activeSimStreams.clear();
  }

  // ─── Subscriptions ─────────────────────────────────────────────────────────

  public subscribeTicker(symbol: string, callback: TickerCallback): () => void {
    if (!this.tickerSubscribers.has(symbol)) {
      this.tickerSubscribers.set(symbol, new Set());
    }
    const subs = this.tickerSubscribers.get(symbol)!;
    subs.add(callback);

    // Emit cached or immediate synthetic ticker for instant UI rendering
    const cached = this.cachedTickers.get(symbol);
    if (cached) {
      callback(cached);
    } else {
      const initial = this.simulator.generateTicker(symbol);
      this.cachedTickers.set(symbol, initial);
      callback(initial);
    }

    // Connect to appropriate stream
    const isLive = this.breaker.getConnectionState() === 'LIVE_WEBSOCKET';
    if (isLive) {
      if (!this.activeWsTickerSubs.has(symbol)) {
        const unsub = this.ws.subscribeTicker(symbol, (ticker) => {
          this.broadcastTicker(symbol, { ...ticker, source: "Exchange WebSocket" });
        });
        this.activeWsTickerSubs.set(symbol, unsub);
      }
    } else {
      const simKey = `ticker:${symbol}`;
      if (!this.activeSimStreams.has(simKey)) {
        const teardown = this.simulator.startStreaming(
          symbol,
          '1m',
          {
            onTicker: (ticker) => this.broadcastTicker(symbol, { ...ticker, source: "Simulator" }),
          },
          800
        );
        this.activeSimStreams.set(simKey, teardown);
      }
    }

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      subs.delete(callback);
      if (subs.size === 0) {
        this.tickerSubscribers.delete(symbol);
        const wsUnsub = this.activeWsTickerSubs.get(symbol);
        if (wsUnsub) {
          wsUnsub();
          this.activeWsTickerSubs.delete(symbol);
        }
        const simStop = this.activeSimStreams.get(`ticker:${symbol}`);
        if (simStop) {
          simStop();
          this.activeSimStreams.delete(`ticker:${symbol}`);
        }
      }
    };
  }

  public subscribeCandles(symbol: string, interval: Timeframe, callback: CandleCallback): () => void {
    const key = `${symbol}:${interval}`;
    if (!this.candleSubscribers.has(key)) {
      this.candleSubscribers.set(key, new Set());
    }
    const subs = this.candleSubscribers.get(key)!;
    subs.add(callback);

    const isLive = this.breaker.getConnectionState() === 'LIVE_WEBSOCKET';
    if (isLive) {
      if (!this.activeWsCandleSubs.has(key)) {
        const unsub = this.ws.subscribeCandles(symbol, interval, (candle) => {
          this.broadcastCandle(key, candle, "Exchange WebSocket");
        });
        this.activeWsCandleSubs.set(key, unsub);
      }
    } else {
      const simKey = `candle:${key}`;
      if (!this.activeSimStreams.has(simKey)) {
        const teardown = this.simulator.startStreaming(
          symbol,
          interval,
          {
            onCandle: (candle) => this.broadcastCandle(key, candle, "Simulator"),
          },
          1000
        );
        this.activeSimStreams.set(simKey, teardown);
      }
    }

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      subs.delete(callback);
      if (subs.size === 0) {
        this.candleSubscribers.delete(key);
        const wsUnsub = this.activeWsCandleSubs.get(key);
        if (wsUnsub) {
          wsUnsub();
          this.activeWsCandleSubs.delete(key);
        }
        const simStop = this.activeSimStreams.get(`candle:${key}`);
        if (simStop) {
          simStop();
          this.activeSimStreams.delete(`candle:${key}`);
        }
      }
    };
  }

  private broadcastTicker(symbol: string, ticker: MarketTicker): void {
    this.cachedTickers.set(symbol, ticker);
    const subs = this.tickerSubscribers.get(symbol);
    if (subs) {
      for (const cb of subs) {
        try {
          cb(ticker);
        } catch {
          // Boundary protection against subscriber errors
        }
      }
    }
  }

  private broadcastCandle(key: string, candle: OHLCV, source: CandleSource): void {
    const subs = this.candleSubscribers.get(key);
    if (subs) {
      for (const cb of subs) {
        try {
          cb(candle, source);
        } catch {
          // Boundary protection against subscriber errors
        }
      }
    }
  }

  // ─── Historical & Query APIs ───────────────────────────────────────────────

  public async fetchHistoricalCandles(
    symbol: string,
    interval: Timeframe,
    limit = 200
  ): Promise<OHLCV[]> {
    return (await this.fetchHistoricalSeries(symbol, interval, limit)).candles;
  }

  public async fetchHistoricalSeries(symbol: string, interval: Timeframe, limit = 200) {
    const cacheKey = `${symbol}:${interval}:${limit}`;

    // 1. If not strictly offline simulated, try external REST fetch
    if (this.breaker.getConnectionState() !== 'OFFLINE_SIMULATION') {
      try {
        const binanceSym = toExchangeSymbol(symbol);
        const intervalMap: Record<Timeframe, string> = {
          '1m': '1m',
          '5m': '5m',
          '15m': '15m',
          '1h': '1h',
          '4h': '4h',
          '1d': '1d',
        };
        const url = `https://api.binance.com/api/v3/klines?symbol=${binanceSym}&interval=${intervalMap[interval] || '1h'}&limit=${limit}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (res.ok) {
          const raw = (await res.json()) as number[][];
          const candles: OHLCV[] = raw.map((k) => ({
            time: Math.floor(k[0] / 1000), // Seconds
            open: safeFloat(k[1], 0),
            high: safeFloat(k[2], 0),
            low: safeFloat(k[3], 0),
            close: safeFloat(k[4], 0),
            volume: safeFloat(k[5], 0),
          }));
          this.cachedCandles.set(cacheKey, candles);
          this.breaker.recordSuccess('binance_ws');
          return { candles, source: "Binance spot REST" };
        } else {
          this.breaker.recordFailure('binance_ws', `HTTP ${res.status}`);
        }
      } catch (err) {
        this.breaker.recordFailure('binance_ws', err);
      }
    }

    // 2. Fallback to cache if present and sufficient
    const cached = this.cachedCandles.get(cacheKey);
    if (cached && cached.length >= limit) {
      return { candles: cached, source: "Cached Binance spot REST" };
    }

    // 3. Fallback to High-Fidelity Simulator
    const simCandles = this.simulator.generateCandles(symbol, interval, limit);
    return { candles: simCandles, source: "Simulated history" };
  }

  public async fetchTopPools(chain?: SupportedChain): Promise<LiquidityPool[]> {
    const targetChain = chain || 'ethereum';

    // 1. Try external DEX REST via restAdapters if not offline
    if (this.breaker.getConnectionState() !== 'OFFLINE_SIMULATION') {
      try {
        const pools = await this.rest.fetchTopPoolsWithFailover(targetChain);
        if (pools.length > 0) {
          this.cachedPools.set(targetChain, pools);
          this.breaker.recordSuccess('dexscreener');
          return pools;
        }
      } catch (err) {
        this.breaker.recordFailure('dexscreener', err);
      }
    }

    // 2. Cached fallback
    const cached = this.cachedPools.get(targetChain);
    if (cached && cached.length > 0) {
      return cached;
    }

    // 3. High-Fidelity Simulator fallback
    const simPools = this.simulator.generateTopPools(targetChain);
    this.cachedPools.set(targetChain, simPools);
    return simPools;
  }

  public async fetchOrderBook(symbol: string): Promise<OrderBook> {
    if (this.breaker.getConnectionState() !== 'OFFLINE_SIMULATION') {
      try {
        const binanceSym = toExchangeSymbol(symbol);
        const url = `https://api.binance.com/api/v3/depth?symbol=${binanceSym}&limit=15`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (res.ok) {
          const json = (await res.json()) as { bids: string[][]; asks: string[][] };
          let totalBids = 0;
          let totalAsks = 0;
          const bids = (json.bids || []).map(([p, s]) => {
            const size = safeFloat(s, 0);
            totalBids += size;
            return { price: safeFloat(p, 0), size, total: totalBids };
          });
          const asks = (json.asks || []).map(([p, s]) => {
            const size = safeFloat(s, 0);
            totalAsks += size;
            return { price: safeFloat(p, 0), size, total: totalAsks };
          });
          if (bids.length > 0 && asks.length > 0) {
            const spread = asks[0].price - bids[0].price;
            const mid = (asks[0].price + bids[0].price) / 2;
            return {
              bids,
              asks,
              totalBids,
              totalAsks,
              spread,
              spreadBps: mid > 0 ? (spread / mid) * 10000 : 0,
              timestamp: Date.now(),
            };
          }
        }
      } catch {
        // Fall through to simulator
      }
    }
    return this.simulator.generateOrderBook(symbol, 15);
  }

  public async fetchRecentTrades(symbol: string, limit = 20): Promise<RecentTrade[]> {
    if (this.breaker.getConnectionState() !== 'OFFLINE_SIMULATION') {
      try {
        const binanceSym = toExchangeSymbol(symbol);
        const url = `https://api.binance.com/api/v3/trades?symbol=${binanceSym}&limit=${limit}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (res.ok) {
          const json = (await res.json()) as Array<{ id: number; price: string; qty: string; time: number; isBuyerMaker: boolean }>;
          if (Array.isArray(json) && json.length > 0) {
            return json.map((t) => {
              const price = safeFloat(t.price, 0);
              const size = safeFloat(t.qty, 0);
              return {
                id: String(t.id),
                time: t.time,
                price,
                size,
                side: t.isBuyerMaker ? 'sell' : 'buy',
                isWhale: price * size >= 25000,
              };
            });
          }
        }
      } catch {
        // Fall through to simulator
      }
    }
    return this.simulator.generateRecentTrades(symbol, limit);
  }

  public destroy(): void {
    if (this.breakerUnsub) this.breakerUnsub();
    if (this.wsStateUnsub) this.wsStateUnsub();

    this.stopLiveSubscriptions();
    this.stopSimulationFeeds();

    for (const timer of this.pollingTimers.values()) {
      clearInterval(timer);
    }
    this.pollingTimers.clear();

    this.simulator.stopAllStreaming();
    this.tickerSubscribers.clear();
    this.candleSubscribers.clear();
  }
}

// Named alias for interoperability
export { MarketDataService as MarketDataServiceImpl };

// Singleton export
export const marketDataService = new MarketDataService();
