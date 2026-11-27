/**
 * ============================================================================
 * Crypto Labs & Intelligence Dashboard - Real-Time WebSocket Streaming Engine
 * ============================================================================
 * Production-grade multi-feed WebSocket manager for Binance and Bybit.
 * Implements:
 * 1. 5-state connection machine (DISCONNECTED, CONNECTING, CONNECTED, RECONNECTING, FAILED)
 * 2. Exponential backoff with random jitter (1s base, 30s max, 5 retries)
 * 3. Reference-counted subscription management with 2500ms unsubscription grace period
 * 4. Automatic reconnection and topic resubscription
 * 5. Sanitized normalization into MarketTicker and OHLCV domain models (time in seconds)
 * 6. 100ms render-safe batching buffer to protect React from 50Hz saturation
 */

import type {
  MarketTicker,
  OHLCV,
  Timeframe,
} from '../types/market';
import { safeFloat } from './restAdapters';

export type WsConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'FAILED';

export type FeedProvider = 'binance' | 'bybit';
export type StreamChannelType = 'ticker' | 'kline';

export interface SubscriptionOptions {
  immediate?: boolean;
}

export type TickerCallback = (ticker: MarketTicker) => void;
export type CandleCallback = (candle: OHLCV) => void;
export type StateChangeCallback = (state: WsConnectionState, feed: FeedProvider) => void;

export interface SubscriptionEntry<T = Function> {
  key: string;
  type: StreamChannelType;
  symbol: string;
  interval?: Timeframe;
  refCount: number;
  callbacks: Set<{ cb: T; immediate: boolean }>;
  graceTimer: ReturnType<typeof setTimeout> | null;
  exchangeStreamName: string;
}

export interface WebSocketManagerConfig {
  primaryFeed?: FeedProvider;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  maxReconnectAttempts?: number;
  unsubGracePeriodMs?: number;
  batchIntervalMs?: number;
  watchdogTimeoutMs?: number;
  webSocketFactory?: (url: string) => WebSocket;
}

// ─── Symbol Maps ─────────────────────────────────────────────────────────────

export const SYMBOL_EXCHANGE_MAP: Record<string, string> = {
  'BTC/USDT': 'BTCUSDT',
  'ETH/USDT': 'ETHUSDT',
  'SOL/USDT': 'SOLUSDT',
  'BNB/USDT': 'BNBUSDT',
  'ARB/USDT': 'ARBUSDT',
  'MATIC/USDT': 'MATICUSDT',
  'POL/USDT': 'POLUSDT',
};

export const REVERSE_SYMBOL_MAP: Record<string, string> = {
  'BTCUSDT': 'BTC/USDT',
  'ETHUSDT': 'ETH/USDT',
  'SOLUSDT': 'SOL/USDT',
  'BNBUSDT': 'BNB/USDT',
  'ARBUSDT': 'ARB/USDT',
  'MATICUSDT': 'MATIC/USDT',
  'POLUSDT': 'POL/USDT',
};

export function toExchangeSymbol(unified: string): string {
  return SYMBOL_EXCHANGE_MAP[unified] || unified.replace('/', '');
}

export function toUnifiedSymbol(exchange: string): string {
  return REVERSE_SYMBOL_MAP[exchange.toUpperCase()] || exchange;
}

// ─── Feed Adapters ───────────────────────────────────────────────────────────

export interface IFeedAdapter {
  readonly id: FeedProvider;
  getWebSocketUrl(): string;
  formatSubscribeMessage(channels: SubscriptionEntry[]): string | null;
  formatUnsubscribeMessage(channels: SubscriptionEntry[]): string | null;
  formatHeartbeatPing(): string | null;
  parseMessage(raw: string): {
    type: 'ticker' | 'kline' | 'heartbeat' | 'ack' | 'unknown';
    symbol?: string;
    interval?: Timeframe;
    ticker?: MarketTicker;
    candle?: OHLCV;
  } | null;
}

export class BinanceFeedAdapter implements IFeedAdapter {
  readonly id: FeedProvider = 'binance';

  getWebSocketUrl(): string {
    return 'wss://stream.binance.com:9443/ws';
  }

  formatSubscribeMessage(channels: SubscriptionEntry[]): string | null {
    if (channels.length === 0) return null;
    const params = channels.map((c) => c.exchangeStreamName);
    return JSON.stringify({
      method: 'SUBSCRIBE',
      params,
      id: Date.now(),
    });
  }

  formatUnsubscribeMessage(channels: SubscriptionEntry[]): string | null {
    if (channels.length === 0) return null;
    const params = channels.map((c) => c.exchangeStreamName);
    return JSON.stringify({
      method: 'UNSUBSCRIBE',
      params,
      id: Date.now(),
    });
  }

  formatHeartbeatPing(): string | null {
    // Binance handles ping/pong via native WebSocket control frames
    return null;
  }

  parseMessage(raw: string): {
    type: 'ticker' | 'kline' | 'heartbeat' | 'ack' | 'unknown';
    symbol?: string;
    interval?: Timeframe;
    ticker?: MarketTicker;
    candle?: OHLCV;
  } | null {
    try {
      const msg = JSON.parse(raw);
      if (msg.result === null && msg.id) {
        return { type: 'ack' };
      }

      const data = msg.data ?? msg;

      // 24hrTicker stream
      if (data.e === '24hrTicker') {
        const symbol = toUnifiedSymbol(data.s || '');
        const price = safeFloat(data.c, 0);
        const ticker: MarketTicker = {
          symbol,
          price,
          change24h: safeFloat(data.P, 0),
          high24h: safeFloat(data.h, price),
          low24h: safeFloat(data.l, price),
          volume24h: safeFloat(data.q ?? data.v, 0),
          timestamp: data.E || Date.now(),
        };
        return { type: 'ticker', symbol, ticker };
      }

      // Kline stream
      if (data.e === 'kline' && data.k) {
        const k = data.k;
        const symbol = toUnifiedSymbol(data.s || '');
        const candle: OHLCV = {
          time: Math.floor(k.t / 1000), // Standardized seconds
          open: safeFloat(k.o, 0),
          high: safeFloat(k.h, 0),
          low: safeFloat(k.l, 0),
          close: safeFloat(k.c, 0),
          volume: safeFloat(k.v, 0),
        };
        return {
          type: 'kline',
          symbol,
          interval: k.i as Timeframe,
          candle,
        };
      }

      return { type: 'unknown' };
    } catch {
      return null;
    }
  }
}

export class BybitFeedAdapter implements IFeedAdapter {
  readonly id: FeedProvider = 'bybit';

  private static INTERVAL_MAP: Record<Timeframe, string> = {
    '1m': '1',
    '5m': '5',
    '15m': '15',
    '1h': '60',
    '4h': '240',
    '1d': 'D',
  };

  private static REVERSE_INTERVAL_MAP: Record<string, Timeframe> = {
    '1': '1m',
    '5': '5m',
    '15': '15m',
    '60': '1h',
    '240': '4h',
    'D': '1d',
  };

  getWebSocketUrl(): string {
    return 'wss://stream.bybit.com/v5/public/spot';
  }

  formatSubscribeMessage(channels: SubscriptionEntry[]): string | null {
    if (channels.length === 0) return null;
    const args = channels.map((c) => {
      const exSym = toExchangeSymbol(c.symbol);
      if (c.type === 'ticker') return `tickers.${exSym}`;
      const bybitInterval = BybitFeedAdapter.INTERVAL_MAP[c.interval || '1m'] || '1';
      return `kline.${bybitInterval}.${exSym}`;
    });
    return JSON.stringify({ op: 'subscribe', args });
  }

  formatUnsubscribeMessage(channels: SubscriptionEntry[]): string | null {
    if (channels.length === 0) return null;
    const args = channels.map((c) => {
      const exSym = toExchangeSymbol(c.symbol);
      if (c.type === 'ticker') return `tickers.${exSym}`;
      const bybitInterval = BybitFeedAdapter.INTERVAL_MAP[c.interval || '1m'] || '1';
      return `kline.${bybitInterval}.${exSym}`;
    });
    return JSON.stringify({ op: 'unsubscribe', args });
  }

  formatHeartbeatPing(): string | null {
    return JSON.stringify({ op: 'ping' });
  }

  parseMessage(raw: string): {
    type: 'ticker' | 'kline' | 'heartbeat' | 'ack' | 'unknown';
    symbol?: string;
    interval?: Timeframe;
    ticker?: MarketTicker;
    candle?: OHLCV;
  } | null {
    try {
      const msg = JSON.parse(raw);
      if (msg.op === 'ping' && msg.ret_msg === 'pong') {
        return { type: 'heartbeat' };
      }
      if (msg.op === 'subscribe' && msg.success) {
        return { type: 'ack' };
      }

      const topic: string = msg.topic || '';

      // Ticker topic: tickers.<symbol>
      if (topic.startsWith('tickers.')) {
        const rawSym = topic.replace('tickers.', '');
        const symbol = toUnifiedSymbol(rawSym);
        const d = msg.data;
        if (!d) return { type: 'unknown' };

        const price = safeFloat(d.lastPrice, 0);
        const pcnt = safeFloat(d.price24hPcnt, 0);
        const ticker: MarketTicker = {
          symbol,
          price,
          change24h: pcnt * 100, // Ratio to percentage
          high24h: safeFloat(d.highPrice24h, price),
          low24h: safeFloat(d.lowPrice24h, price),
          volume24h: safeFloat(d.turnover24h ?? d.volume24h, 0),
          timestamp: msg.ts || Date.now(),
        };
        return { type: 'ticker', symbol, ticker };
      }

      // Kline topic: kline.<interval>.<symbol>
      if (topic.startsWith('kline.')) {
        const parts = topic.split('.');
        const bybitInterval = parts[1];
        const rawSym = parts[2];
        const symbol = toUnifiedSymbol(rawSym || '');
        const interval = BybitFeedAdapter.REVERSE_INTERVAL_MAP[bybitInterval] || '1m';
        const item = Array.isArray(msg.data) ? msg.data[0] : null;
        if (!item) return { type: 'unknown' };

        const candle: OHLCV = {
          time: Math.floor(Number(item.start) / 1000), // Standardized seconds
          open: safeFloat(item.open, 0),
          high: safeFloat(item.high, 0),
          low: safeFloat(item.low, 0),
          close: safeFloat(item.close, 0),
          volume: safeFloat(item.volume, 0),
        };
        return { type: 'kline', symbol, interval, candle };
      }

      return { type: 'unknown' };
    } catch {
      return null;
    }
  }
}

// ─── Main WebSocketManager Class ─────────────────────────────────────────────

export class WebSocketManager {
  private state: WsConnectionState = 'DISCONNECTED';
  private activeFeed: FeedProvider = 'binance';
  private adapter: IFeedAdapter;
  private ws: WebSocket | null = null;

  // Subscription Registry
  private subscriptions = new Map<string, SubscriptionEntry<any>>();

  // Throttled Buffering
  private pendingTickers = new Map<string, MarketTicker>();
  private pendingCandles = new Map<string, OHLCV>();
  private batchTimer: ReturnType<typeof setInterval> | null = null;

  // Reconnection & Watchdog
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private healthyResetTimer: ReturnType<typeof setTimeout> | null = null;

  // Event Listeners
  private stateListeners = new Set<StateChangeCallback>();

  // Configuration
  private readonly config: Required<WebSocketManagerConfig>;

  constructor(config: WebSocketManagerConfig = {}) {
    this.config = {
      primaryFeed: config.primaryFeed ?? 'binance',
      baseReconnectDelayMs: config.baseReconnectDelayMs ?? 1000,
      maxReconnectDelayMs: config.maxReconnectDelayMs ?? 30000,
      maxReconnectAttempts: config.maxReconnectAttempts ?? 5,
      unsubGracePeriodMs: config.unsubGracePeriodMs ?? 2500,
      batchIntervalMs: config.batchIntervalMs ?? 100,
      watchdogTimeoutMs: config.watchdogTimeoutMs ?? 35000,
      webSocketFactory: config.webSocketFactory ?? ((url: string) => new (typeof WebSocket !== 'undefined' ? WebSocket : (globalThis as any).WebSocket)(url)),
    };

    this.activeFeed = this.config.primaryFeed;
    this.adapter = this.createAdapter(this.activeFeed);
  }

  private createAdapter(feed: FeedProvider): IFeedAdapter {
    return feed === 'binance' ? new BinanceFeedAdapter() : new BybitFeedAdapter();
  }

  // ─── Lifecycle & State Transitions ────────────────────────────────────────

  public getConnectionState(): WsConnectionState {
    return this.state;
  }

  public isConnected(): boolean {
    return this.state === 'CONNECTED';
  }

  public getActiveFeed(): FeedProvider {
    return this.activeFeed;
  }

  public onStateChange(listener: StateChangeCallback): () => void {
    this.stateListeners.add(listener);
    listener(this.state, this.activeFeed);
    return () => this.stateListeners.delete(listener);
  }

  private setState(newState: WsConnectionState) {
    if (this.state === newState) return;
    this.state = newState;
    for (const listener of this.stateListeners) {
      try {
        listener(newState, this.activeFeed);
      } catch {
        // Guard against listener exceptions
      }
    }
  }

  public connect(): void {
    if (this.state === 'CONNECTING' || this.state === 'CONNECTED') {
      return;
    }

    this.setState('CONNECTING');
    this.clearTimers();

    const url = this.adapter.getWebSocketUrl();

    try {
      this.ws = this.config.webSocketFactory(url);

      // Handshake Timeout Guard (10s)
      const handshakeTimeout = setTimeout(() => {
        if (this.state === 'CONNECTING') {
          this.ws?.close();
          this.handleDisconnect('Handshake timed out');
        }
      }, 10000);

      this.ws.onopen = () => {
        clearTimeout(handshakeTimeout);
        this.setState('CONNECTED');

        // Reset reconnect attempts after staying connected for 5s
        this.healthyResetTimer = setTimeout(() => {
          this.reconnectAttempts = 0;
        }, 5000);

        this.startHeartbeat();
        this.startWatchdog();
        this.startBatchTimer();
        this.resubscribeActiveChannels();
      };

      this.ws.onmessage = (event: MessageEvent) => {
        this.resetWatchdog();
        const raw = typeof event.data === 'string' ? event.data : String(event.data);
        const parsed = this.adapter.parseMessage(raw);
        if (!parsed) return;

        if (parsed.type === 'ticker' && parsed.ticker && parsed.symbol) {
          this.handleIncomingTicker(parsed.symbol, parsed.ticker);
        } else if (parsed.type === 'kline' && parsed.candle && parsed.symbol && parsed.interval) {
          this.handleIncomingCandle(parsed.symbol, parsed.interval, parsed.candle);
        }
      };

      this.ws.onerror = () => {
        // onError triggers subsequent onClose in WebSocket standard
      };

      this.ws.onclose = (event: CloseEvent) => {
        clearTimeout(handshakeTimeout);
        if (this.state !== 'DISCONNECTED') {
          this.handleDisconnect(event.reason || 'Socket closed');
        }
      };
    } catch (err) {
      this.handleDisconnect(String(err));
    }
  }

  public disconnect(): void {
    this.setState('DISCONNECTED');
    this.clearTimers();
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  public switchFeed(newFeed: FeedProvider): void {
    if (this.activeFeed === newFeed) return;
    this.activeFeed = newFeed;
    this.adapter = this.createAdapter(newFeed);
    this.disconnect();
    this.connect();
  }

  // ─── Reconnection with Exponential Backoff + Jitter ────────────────────────

  private handleDisconnect(_reason: string): void {
    this.clearTimers();

    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      // If primary feed failed completely, try fallback to secondary feed before declaring FAILED
      if (this.activeFeed === 'binance') {
        this.activeFeed = 'bybit';
        this.adapter = this.createAdapter('bybit');
        this.reconnectAttempts = 0;
        this.setState('RECONNECTING');
        this.scheduleReconnect(1000);
        return;
      }

      this.setState('FAILED');
      return;
    }

    this.setState('RECONNECTING');

    // Exponential delay: min(maxDelay, baseDelay * 2^attempt) + Uniform(0, 1000)
    const base = this.config.baseReconnectDelayMs;
    const max = this.config.maxReconnectDelayMs;
    const exponential = Math.min(max, base * Math.pow(2, this.reconnectAttempts));
    const jitter = Math.random() * 1000;
    const delay = Math.round(exponential + jitter);

    this.reconnectAttempts++;
    this.scheduleReconnect(delay);
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  // ─── Watchdog & Heartbeat ──────────────────────────────────────────────────

  private startHeartbeat(): void {
    const pingMsg = this.adapter.formatHeartbeatPing();
    if (!pingMsg) return;

    this.pingInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(pingMsg);
        } catch {}
      }
    }, 20000); // 20s ping interval for Bybit
  }

  private startWatchdog(): void {
    this.resetWatchdog();
  }

  private resetWatchdog(): void {
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    this.watchdogTimer = setTimeout(() => {
      if (this.ws) {
        try {
          this.ws.close();
        } catch {}
      }
      this.handleDisconnect('Watchdog inactivity timeout');
    }, this.config.watchdogTimeoutMs);
  }

  private clearTimers(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdogTimer) clearTimeout(this.watchdogTimer);
    if (this.pingInterval) clearInterval(this.pingInterval);
    if (this.healthyResetTimer) clearTimeout(this.healthyResetTimer);
    if (this.batchTimer) clearInterval(this.batchTimer);
    this.reconnectTimer = null;
    this.watchdogTimer = null;
    this.pingInterval = null;
    this.healthyResetTimer = null;
    this.batchTimer = null;

    for (const entry of this.subscriptions.values()) {
      if (entry.graceTimer) {
        clearTimeout(entry.graceTimer);
        entry.graceTimer = null;
      }
    }
  }

  // ─── Reference-Counted Subscription Management ─────────────────────────────

  public subscribeTicker(
    symbol: string,
    callback: TickerCallback,
    options: SubscriptionOptions = {}
  ): () => void {
    const key = `ticker:${symbol}`;
    let entry = this.subscriptions.get(key) as SubscriptionEntry<TickerCallback> | undefined;

    if (!entry) {
      const exSym = toExchangeSymbol(symbol).toLowerCase();
      entry = {
        key,
        type: 'ticker',
        symbol,
        refCount: 0,
        callbacks: new Set(),
        graceTimer: null,
        exchangeStreamName: `${exSym}@ticker`,
      };
      this.subscriptions.set(key, entry);
    }

    // Cancel pending grace unsubscription
    if (entry.graceTimer) {
      clearTimeout(entry.graceTimer);
      entry.graceTimer = null;
    }

    entry.refCount++;
    entry.callbacks.add({ cb: callback, immediate: !!options.immediate });

    // First subscriber: trigger socket connection if needed and send wire SUBSCRIBE
    if (entry.refCount === 1) {
      if (this.state === 'DISCONNECTED') {
        this.connect();
      } else if (this.state === 'CONNECTED') {
        this.sendWireSubscribe([entry]);
      }
    }

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      this.unsubscribeTicker(symbol, callback);
    };
  }

  private unsubscribeTicker(symbol: string, callback: TickerCallback): void {
    const key = `ticker:${symbol}`;
    const entry = this.subscriptions.get(key);
    if (!entry) return;

    let removed = false;
    for (const item of entry.callbacks) {
      if (item.cb === callback) {
        entry.callbacks.delete(item);
        removed = true;
        break;
      }
    }
    if (!removed) return;

    entry.refCount = Math.max(0, entry.refCount - 1);

    if (entry.refCount === 0) {
      // Arm grace period timer
      entry.graceTimer = setTimeout(() => {
        if (entry.refCount === 0) {
          if (this.state === 'CONNECTED') {
            this.sendWireUnsubscribe([entry]);
          }
          this.subscriptions.delete(key);
        }
      }, this.config.unsubGracePeriodMs);
    }
  }

  public subscribeCandles(
    symbol: string,
    interval: Timeframe,
    callback: CandleCallback,
    options: SubscriptionOptions = {}
  ): () => void {
    const key = `kline:${symbol}:${interval}`;
    let entry = this.subscriptions.get(key) as SubscriptionEntry<CandleCallback> | undefined;

    if (!entry) {
      const exSym = toExchangeSymbol(symbol).toLowerCase();
      entry = {
        key,
        type: 'kline',
        symbol,
        interval,
        refCount: 0,
        callbacks: new Set(),
        graceTimer: null,
        exchangeStreamName: `${exSym}@kline_${interval}`,
      };
      this.subscriptions.set(key, entry);
    }

    if (entry.graceTimer) {
      clearTimeout(entry.graceTimer);
      entry.graceTimer = null;
    }

    entry.refCount++;
    entry.callbacks.add({ cb: callback, immediate: !!options.immediate });

    if (entry.refCount === 1) {
      if (this.state === 'DISCONNECTED') {
        this.connect();
      } else if (this.state === 'CONNECTED') {
        this.sendWireSubscribe([entry]);
      }
    }

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      this.unsubscribeCandles(symbol, interval, callback);
    };
  }

  private unsubscribeCandles(symbol: string, interval: Timeframe, callback: CandleCallback): void {
    const key = `kline:${symbol}:${interval}`;
    const entry = this.subscriptions.get(key);
    if (!entry) return;

    let removed = false;
    for (const item of entry.callbacks) {
      if (item.cb === callback) {
        entry.callbacks.delete(item);
        removed = true;
        break;
      }
    }
    if (!removed) return;

    entry.refCount = Math.max(0, entry.refCount - 1);

    if (entry.refCount === 0) {
      entry.graceTimer = setTimeout(() => {
        if (entry.refCount === 0) {
          if (this.state === 'CONNECTED') {
            this.sendWireUnsubscribe([entry]);
          }
          this.subscriptions.delete(key);
        }
      }, this.config.unsubGracePeriodMs);
    }
  }

  private sendWireSubscribe(entries: SubscriptionEntry[]): void {
    if (!this.ws || this.ws.readyState !== 1 /* WebSocket.OPEN */) return;
    const msg = this.adapter.formatSubscribeMessage(entries);
    if (msg) {
      try {
        this.ws.send(msg);
      } catch {}
    }
  }

  private sendWireUnsubscribe(entries: SubscriptionEntry[]): void {
    if (!this.ws || this.ws.readyState !== 1 /* WebSocket.OPEN */) return;
    const msg = this.adapter.formatUnsubscribeMessage(entries);
    if (msg) {
      try {
        this.ws.send(msg);
      } catch {}
    }
  }

  private resubscribeActiveChannels(): void {
    const active = Array.from(this.subscriptions.values()).filter((e) => e.refCount > 0);
    if (active.length > 0) {
      this.sendWireSubscribe(active);
    }
  }

  // ─── Render-Safe Batching & Throttling Buffer ──────────────────────────────

  private startBatchTimer(): void {
    if (this.batchTimer) clearInterval(this.batchTimer);
    this.batchTimer = setInterval(() => {
      this.flushBatch();
    }, this.config.batchIntervalMs);
  }

  private handleIncomingTicker(symbol: string, ticker: MarketTicker): void {
    const key = `ticker:${symbol}`;
    const entry = this.subscriptions.get(key);
    if (!entry) return;

    // Check if any subscriber requested immediate dispatch
    let hasBuffered = false;
    for (const item of entry.callbacks) {
      if (item.immediate) {
        try {
          item.cb(ticker);
        } catch {}
      } else {
        hasBuffered = true;
      }
    }

    // Queue for 100ms batched flush
    if (hasBuffered) {
      this.pendingTickers.set(symbol, ticker);
    }
  }

  private handleIncomingCandle(symbol: string, interval: Timeframe, candle: OHLCV): void {
    const key = `kline:${symbol}:${interval}`;
    const entry = this.subscriptions.get(key);
    if (!entry) return;

    let hasBuffered = false;
    for (const item of entry.callbacks) {
      if (item.immediate) {
        try {
          item.cb(candle);
        } catch {}
      } else {
        hasBuffered = true;
      }
    }

    if (hasBuffered) {
      this.pendingCandles.set(key, candle);
    }
  }

  private flushBatch(): void {
    // Flush batched tickers
    if (this.pendingTickers.size > 0) {
      for (const [symbol, ticker] of this.pendingTickers) {
        const key = `ticker:${symbol}`;
        const entry = this.subscriptions.get(key);
        if (entry) {
          for (const item of entry.callbacks) {
            if (!item.immediate) {
              try {
                item.cb(ticker);
              } catch {}
            }
          }
        }
      }
      this.pendingTickers.clear();
    }

    // Flush batched candles
    if (this.pendingCandles.size > 0) {
      for (const [key, candle] of this.pendingCandles) {
        const entry = this.subscriptions.get(key);
        if (entry) {
          for (const item of entry.callbacks) {
            if (!item.immediate) {
              try {
                item.cb(candle);
              } catch {}
            }
          }
        }
      }
      this.pendingCandles.clear();
    }
  }

  /**
   * Diagnostic helper to inspect active subscription count.
   */
  public getSubscriptionCount(): number {
    return Array.from(this.subscriptions.values()).filter((s) => s.refCount > 0).length;
  }
}

// Global Singleton Instance for shared application usage
export const wsManager = new WebSocketManager();
