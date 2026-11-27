/**
 * ============================================================================
 * Crypto Labs - Market Data Aggregation & Streaming Service (Milestone 2)
 * ============================================================================
 * Multi-source aggregation engine with graceful degradation circuit breaker.
 *
 * Priority Sources:
 *   1. Binance WebSocket (CEX live ticker/klines - 0 auth needed)
 *   2. DexPaprika REST (DEX pools, OHLCV, indicators via /api/dexpaprika proxy)
 *   3. DexScreener REST (token pairs via /api/dexscreener proxy)
 *   4. GeckoTerminal REST (pool OHLCV via /api/geckoterminal proxy)
 *   5. DefiLlama REST (TVL/fees - direct CORS-safe)
 *   6. Offline simulation (guaranteed fallback with realistic synthetic data)
 */

import type {
  OHLCV,
  MarketTicker,
  LiquidityPool,
  OrderBook,
  OrderBookLevel,
  RecentTrade,
  Timeframe,
  ConnectionState,
  DataSourceId,
  SupportedChain,
  MarketDataService as IMarketDataService,
} from '../types/market';

// ─── Binance Symbol Map ───────────────────────────────────────────────────────
const BINANCE_SYMBOL_MAP: Record<string, string> = {
  'BTC/USDT': 'BTCUSDT',
  'ETH/USDT': 'ETHUSDT',
  'SOL/USDT': 'SOLUSDT',
  'BNB/USDT': 'BNBUSDT',
  'ARB/USDT': 'ARBUSDT',
  'MATIC/USDT': 'MATICUSDT',
};

// ─── Interval Map ─────────────────────────────────────────────────────────────
const BINANCE_INTERVAL_MAP: Record<Timeframe, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

// ─── Synthetic Data Generators ────────────────────────────────────────────────
function generateSyntheticCandles(basePrice: number, count: number, intervalSeconds: number): OHLCV[] {
  const candles: OHLCV[] = [];
  const now = Math.floor(Date.now() / 1000);
  let price = basePrice;

  for (let i = count - 1; i >= 0; i--) {
    const time = now - i * intervalSeconds;
    const volatility = basePrice * 0.012; // 1.2% per bar max move
    const change = (Math.random() - 0.49) * volatility;
    const open = price;
    const close = Math.max(0.0001, price + change);
    const high = Math.max(open, close) + Math.random() * volatility * 0.5;
    const low = Math.min(open, close) - Math.random() * volatility * 0.5;
    const volume = basePrice * (500 + Math.random() * 2000);
    candles.push({ time, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

function syntheticTicker(symbol: string, basePrices: Record<string, number>): MarketTicker {
  const base = basePrices[symbol] ?? 100;
  const fuzz = 1 + (Math.random() - 0.5) * 0.002;
  const change = (Math.random() - 0.47) * 4;
  return {
    symbol,
    price: base * fuzz,
    change24h: change,
    high24h: base * 1.025,
    low24h: base * 0.975,
    volume24h: base * 1_000_000 * (0.5 + Math.random()),
    timestamp: Date.now(),
  };
}

function generateOrderBook(midPrice: number, levels = 12): OrderBook {
  const bids: OrderBookLevel[] = [];
  const asks: OrderBookLevel[] = [];
  let bidTotal = 0;
  let askTotal = 0;

  for (let i = 0; i < levels; i++) {
    const bidPrice = midPrice - (i + 1) * midPrice * 0.0003;
    const askPrice = midPrice + (i + 1) * midPrice * 0.0003;
    const bidSize = Math.random() * 5 + 0.1;
    const askSize = Math.random() * 5 + 0.1;
    bidTotal += bidSize;
    askTotal += askSize;
    bids.push({ price: bidPrice, size: bidSize, total: bidTotal });
    asks.push({ price: askPrice, size: askSize, total: askTotal });
  }

  const spread = asks[0].price - bids[0].price;
  const midPriceCalc = (asks[0].price + bids[0].price) / 2;
  return {
    bids,
    asks,
    totalBids: bidTotal,
    totalAsks: askTotal,
    spread,
    spreadBps: (spread / midPriceCalc) * 10_000,
    timestamp: Date.now(),
  };
}

// ─── Base Prices (seed values for simulation) ─────────────────────────────────
const BASE_PRICES: Record<string, number> = {
  'BTC/USDT': 91_240,
  'ETH/USDT': 3_180,
  'SOL/USDT': 214,
  'BNB/USDT': 643,
  'ARB/USDT': 0.72,
  'MATIC/USDT': 0.52,
};

// ─── Circuit Breaker / Connection State ──────────────────────────────────────
interface SourceHealth {
  id: DataSourceId;
  state: 'ok' | 'degraded' | 'down';
  failureCount: number;
  lastError?: string;
}

type TickerCallback = (ticker: MarketTicker) => void;
type CandleCallback = (candle: OHLCV) => void;

export class MarketDataService implements IMarketDataService {
  private connectionState: ConnectionState = 'OFFLINE_SIMULATION';
  private ws: WebSocket | null = null;
  private wsStreams = new Set<string>();
  private tickerSubs = new Map<string, Set<TickerCallback>>();
  private candleSubs = new Map<string, Set<CandleCallback>>();
  private simulationIntervals = new Map<string, ReturnType<typeof setInterval>>();
  private sourceHealth: Map<DataSourceId, SourceHealth> = new Map();

  private simulatedPrices: Record<string, number> = { ...BASE_PRICES };

  constructor() {
    this.initializeSources();
    this.connectBinanceWs();
  }

  // ─── Source Health Registry ──────────────────────────────────────────────
  private initializeSources() {
    const sources: DataSourceId[] = ['binance_ws', 'dexpaprika', 'dexscreener', 'geckoterminal', 'defillama', 'simulation'];
    for (const id of sources) {
      this.sourceHealth.set(id, { id, state: 'ok', failureCount: 0 });
    }
  }

  private markSourceDown(id: DataSourceId, error: string) {
    const h = this.sourceHealth.get(id);
    if (h) {
      h.failureCount++;
      h.lastError = error;
      h.state = h.failureCount >= 3 ? 'down' : 'degraded';
      this.sourceHealth.set(id, h);
    }
  }

  // ─── Binance WebSocket ───────────────────────────────────────────────────
  private connectBinanceWs() {
    try {
      const streamSymbols = Object.values(BINANCE_SYMBOL_MAP)
        .map((s) => `${s.toLowerCase()}@ticker`)
        .join('/');
      this.ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streamSymbols}`);

      this.ws.onopen = () => {
        this.connectionState = 'LIVE_WEBSOCKET';
        const h = this.sourceHealth.get('binance_ws')!;
        h.state = 'ok';
        h.failureCount = 0;
        this.sourceHealth.set('binance_ws', h);
        this.stopSimulation();
      };

      this.ws.onmessage = (ev: MessageEvent) => {
        try {
          const msg = JSON.parse(ev.data as string);
          const data = msg.data ?? msg;
          if (!data?.s) return;
          const symbol = this.binanceSymbolToDisplay(data.s);
          if (!symbol) return;
          const price = parseFloat(data.c ?? data.p ?? '0');
          const change = parseFloat(data.P ?? '0');
          this.simulatedPrices[symbol] = price;
          const ticker: MarketTicker = {
            symbol,
            price,
            change24h: change,
            high24h: parseFloat(data.h ?? '0'),
            low24h: parseFloat(data.l ?? '0'),
            volume24h: parseFloat(data.q ?? '0'),
            timestamp: Date.now(),
          };
          this.emitTicker(symbol, ticker);
        } catch {
          // Ignore parse errors
        }
      };

      this.ws.onerror = () => {
        this.markSourceDown('binance_ws', 'WebSocket error');
        this.fallbackToSimulation();
      };

      this.ws.onclose = () => {
        this.markSourceDown('binance_ws', 'WebSocket closed');
        this.fallbackToSimulation();
        // Reconnect after 5s
        setTimeout(() => this.connectBinanceWs(), 5_000);
      };
    } catch {
      this.markSourceDown('binance_ws', 'Failed to construct WebSocket');
      this.fallbackToSimulation();
    }
  }

  private binanceSymbolToDisplay(raw: string): string | undefined {
    for (const [display, binance] of Object.entries(BINANCE_SYMBOL_MAP)) {
      if (binance === raw) return display;
    }
  }

  // ─── Simulation Fallback ─────────────────────────────────────────────────
  private fallbackToSimulation() {
    if (this.connectionState !== 'LIVE_WEBSOCKET') return;
    this.connectionState = 'DEGRADED_FALLBACK';
    this.startSimulation();
  }

  private startSimulation() {
    if (this.connectionState === 'LIVE_WEBSOCKET') return;
    this.connectionState = this.connectionState === 'DEGRADED_FALLBACK' ? 'DEGRADED_FALLBACK' : 'OFFLINE_SIMULATION';

    for (const symbol of Object.keys(BASE_PRICES)) {
      if (this.simulationIntervals.has(symbol)) continue;
      const id = setInterval(() => {
        const prevPrice = this.simulatedPrices[symbol] ?? BASE_PRICES[symbol];
        const newPrice = prevPrice * (1 + (Math.random() - 0.5) * 0.001);
        this.simulatedPrices[symbol] = newPrice;
        const change = ((newPrice - BASE_PRICES[symbol]) / BASE_PRICES[symbol]) * 100;
        const ticker = syntheticTicker(symbol, { [symbol]: newPrice });
        ticker.change24h = change;
        this.emitTicker(symbol, ticker);
      }, 1_200);
      this.simulationIntervals.set(symbol, id);
    }
  }

  private stopSimulation() {
    for (const id of this.simulationIntervals.values()) clearInterval(id);
    this.simulationIntervals.clear();
  }

  // ─── Event Emitters ──────────────────────────────────────────────────────
  private emitTicker(symbol: string, ticker: MarketTicker) {
    const subs = this.tickerSubs.get(symbol);
    if (subs) for (const cb of subs) cb(ticker);
  }

  private emitCandle(key: string, candle: OHLCV) {
    const subs = this.candleSubs.get(key);
    if (subs) for (const cb of subs) cb(candle);
  }

  // ─── Public API ──────────────────────────────────────────────────────────
  subscribeTicker(symbol: string, callback: TickerCallback): () => void {
    if (!this.tickerSubs.has(symbol)) this.tickerSubs.set(symbol, new Set());
    this.tickerSubs.get(symbol)!.add(callback);
    // Start simulation if WS not connected
    if (this.connectionState !== 'LIVE_WEBSOCKET') this.startSimulation();
    return () => this.tickerSubs.get(symbol)?.delete(callback);
  }

  subscribeCandles(symbol: string, interval: Timeframe, callback: CandleCallback): () => void {
    const key = `${symbol}:${interval}`;
    if (!this.candleSubs.has(key)) this.candleSubs.set(key, new Set());
    this.candleSubs.get(key)!.add(callback);

    // Try to subscribe to Binance kline stream
    const binanceSym = BINANCE_SYMBOL_MAP[symbol];
    if (binanceSym && this.ws && this.ws.readyState === WebSocket.OPEN) {
      const streamName = `${binanceSym.toLowerCase()}@kline_${BINANCE_INTERVAL_MAP[interval]}`;
      if (!this.wsStreams.has(streamName)) {
        this.wsStreams.add(streamName);
        this.ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: [streamName], id: Date.now() }));
      }
    } else {
      // Simulate candle updates
      const simId = setInterval(() => {
        const basePrice = this.simulatedPrices[symbol] ?? BASE_PRICES[symbol] ?? 100;
        const intervalSeconds = this.getIntervalSeconds(interval);
        const now = Math.floor(Date.now() / 1000);
        const fuzz = 1 + (Math.random() - 0.5) * 0.008;
        const close = basePrice * fuzz;
        const candle: OHLCV = {
          time: now - (now % intervalSeconds),
          open: basePrice,
          high: Math.max(basePrice, close) * (1 + Math.random() * 0.003),
          low: Math.min(basePrice, close) * (1 - Math.random() * 0.003),
          close,
          volume: basePrice * (100 + Math.random() * 500),
        };
        this.emitCandle(key, candle);
      }, 2_000);
      return () => {
        clearInterval(simId);
        this.candleSubs.get(key)?.delete(callback);
      };
    }

    return () => this.candleSubs.get(key)?.delete(callback);
  }

  async fetchHistoricalCandles(symbol: string, interval: Timeframe, limit = 200): Promise<OHLCV[]> {
    // 1. Try Binance REST
    try {
      const binanceSym = BINANCE_SYMBOL_MAP[symbol];
      if (binanceSym) {
        const url = `https://api.binance.com/api/v3/klines?symbol=${binanceSym}&interval=${BINANCE_INTERVAL_MAP[interval]}&limit=${limit}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6_000) });
        if (res.ok) {
          const raw = await res.json() as number[][];
          return raw.map((k) => ({
            time: Math.floor(k[0] / 1000),
            open: parseFloat(String(k[1])),
            high: parseFloat(String(k[2])),
            low: parseFloat(String(k[3])),
            close: parseFloat(String(k[4])),
            volume: parseFloat(String(k[5])),
          }));
        }
      }
    } catch (e) {
      this.markSourceDown('binance_ws', String(e));
    }

    // 2. Try DexPaprika via proxy (for DEX pairs)
    try {
      const pool = this.getDexPaprikaPool(symbol);
      if (pool) {
        const url = `/api/dexpaprika/networks/${pool.chain}/pools/${pool.address}/ohlcv?start=-${this.intervalToHours(interval, limit)}h&interval=${interval}&limit=${limit}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
        if (res.ok) {
          const json = await res.json() as { ohlcv?: number[][] };
          if (Array.isArray(json.ohlcv)) {
            return json.ohlcv.map((k: number[]) => ({
              time: k[0],
              open: k[1],
              high: k[2],
              low: k[3],
              close: k[4],
              volume: k[5],
            }));
          }
        }
      }
    } catch (e) {
      this.markSourceDown('dexpaprika', String(e));
    }

    // 3. Synthetic fallback
    const basePrice = BASE_PRICES[symbol] ?? 100;
    return generateSyntheticCandles(basePrice, limit, this.getIntervalSeconds(interval));
  }

  async fetchTopPools(chain?: SupportedChain): Promise<LiquidityPool[]> {
    // 1. Try DexPaprika via proxy
    try {
      const networkId = chain ?? 'ethereum';
      const url = `/api/dexpaprika/networks/${networkId}/pools?order_by=volume_usd_24h&sort=desc&limit=10`;
      const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const json = await res.json() as { results?: DexPaprikaPool[] };
        if (Array.isArray(json.results)) {
          return json.results.slice(0, 10).map(this.mapDexPaprikaPool.bind(this, networkId));
        }
      }
    } catch (e) {
      this.markSourceDown('dexpaprika', String(e));
    }

    // 2. Try GeckoTerminal via proxy
    try {
      const gt_chain = chain === 'polygon' ? 'polygon_pos' : chain ?? 'eth';
      const url = `/api/geckoterminal/networks/${gt_chain}/pools?page=1`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json;version=20230203' },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) {
        const json = await res.json() as { data?: GeckoPool[] };
        if (Array.isArray(json.data)) {
          return json.data.slice(0, 10).map(this.mapGeckoPool.bind(this));
        }
      }
    } catch (e) {
      this.markSourceDown('geckoterminal', String(e));
    }

    // 3. Synthetic pools
    return this.syntheticPools(chain ?? 'ethereum');
  }

  async fetchOrderBook(symbol: string): Promise<OrderBook> {
    try {
      const binanceSym = BINANCE_SYMBOL_MAP[symbol];
      if (binanceSym) {
        const url = `https://api.binance.com/api/v3/depth?symbol=${binanceSym}&limit=12`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
        if (res.ok) {
          const json = await res.json() as { bids: string[][]; asks: string[][] };
          const mapLevels = (arr: string[][]): OrderBookLevel[] => {
            let total = 0;
            return arr.map(([p, s]) => {
              const size = parseFloat(s);
              total += size;
              return { price: parseFloat(p), size, total };
            });
          };
          const bids = mapLevels(json.bids);
          const asks = mapLevels(json.asks);
          const spread = asks[0].price - bids[0].price;
          const mid = (asks[0].price + bids[0].price) / 2;
          return { bids, asks, totalBids: bids[bids.length - 1].total, totalAsks: asks[asks.length - 1].total, spread, spreadBps: (spread / mid) * 10_000, timestamp: Date.now() };
        }
      }
    } catch { /* fall through */ }
    return generateOrderBook(this.simulatedPrices[symbol] ?? BASE_PRICES[symbol] ?? 100);
  }

  async fetchRecentTrades(symbol: string, limit = 20): Promise<RecentTrade[]> {
    try {
      const binanceSym = BINANCE_SYMBOL_MAP[symbol];
      if (binanceSym) {
        const url = `https://api.binance.com/api/v3/trades?symbol=${binanceSym}&limit=${limit}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
        if (res.ok) {
          const json = await res.json() as BinanceTrade[];
          return json.map((t) => ({
            id: String(t.id),
            time: t.time,
            price: parseFloat(t.price),
            size: parseFloat(t.qty),
            side: t.isBuyerMaker ? 'sell' : 'buy',
            isWhale: parseFloat(t.price) * parseFloat(t.qty) >= 25_000,
          }));
        }
      }
    } catch { /* fall through */ }
    // Synthetic trades
    const basePrice = this.simulatedPrices[symbol] ?? BASE_PRICES[symbol] ?? 100;
    return Array.from({ length: limit }, (_, i) => {
      const price = basePrice * (1 + (Math.random() - 0.5) * 0.001);
      const size = Math.random() * 2;
      return {
        id: `sim-${Date.now()}-${i}`,
        time: Date.now() - i * 1500,
        price,
        size,
        side: Math.random() > 0.5 ? 'buy' : 'sell',
        isWhale: price * size >= 25_000,
      };
    });
  }

  async fetchDefiLlamaProtocols(): Promise<DefiLlamaProtocol[]> {
    try {
      const res = await fetch('https://api.llama.fi/overview/dexs?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyVolume', { signal: AbortSignal.timeout(8_000) });
      if (res.ok) {
        const json = await res.json() as { protocols?: DefiLlamaProtocol[] };
        return (json.protocols ?? []).slice(0, 15);
      }
    } catch (e) {
      this.markSourceDown('defillama', String(e));
    }
    return [];
  }

  getConnectionState(): ConnectionState {
    return this.connectionState;
  }

  getSourceHealth(): SourceHealth[] {
    return Array.from(this.sourceHealth.values());
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────
  private getIntervalSeconds(interval: Timeframe): number {
    const map: Record<Timeframe, number> = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
    return map[interval];
  }

  private intervalToHours(interval: Timeframe, limit: number): number {
    return Math.ceil((this.getIntervalSeconds(interval) * limit) / 3600);
  }

  private getDexPaprikaPool(symbol: string): { chain: string; address: string } | undefined {
    const knownPools: Record<string, { chain: string; address: string }> = {
      'ETH/USDT': { chain: 'ethereum', address: '0x0d4a11d5eeaac28ec3f61d100daf4d40471f1852' },
      'BTC/USDT': { chain: 'ethereum', address: '0xcbcdf9626bc03e24f779434178a73a0b4bad62ed' },
    };
    return knownPools[symbol];
  }

  private mapDexPaprikaPool(networkId: string, p: DexPaprikaPool): LiquidityPool {
    const name = p.tokens?.map((t: { symbol: string }) => t.symbol).join('/') ?? p.name ?? 'Unknown';
    return {
      id: `${networkId}:${p.id}`,
      chain: networkId,
      dex: p.dex_id ?? 'Unknown DEX',
      name,
      baseToken: p.tokens?.[0]?.symbol ?? '',
      quoteToken: p.tokens?.[1]?.symbol ?? '',
      priceUsd: p.price_usd ?? 0,
      liquidityUsd: p.liquidity_usd ?? 0,
      volume24h: p.volume_usd_24h ?? 0,
      feeTier: p.fee ?? undefined,
    };
  }

  private mapGeckoPool(p: GeckoPool): LiquidityPool {
    const attrs = p.attributes ?? {};
    return {
      id: p.id ?? '',
      chain: p.relationships?.network?.data?.id ?? 'unknown',
      dex: p.relationships?.dex?.data?.id ?? 'unknown',
      name: attrs.name ?? '',
      baseToken: attrs.base_token_symbol ?? '',
      quoteToken: attrs.quote_token_symbol ?? '',
      priceUsd: parseFloat(attrs.base_token_price_usd ?? '0'),
      liquidityUsd: parseFloat(attrs.reserve_in_usd ?? '0'),
      volume24h: parseFloat(attrs.volume_usd?.h24 ?? '0'),
    };
  }

  private syntheticPools(chain: string): LiquidityPool[] {
    const dexMap: Record<string, string[]> = {
      ethereum: ['Uniswap V3', 'Curve', 'Balancer'],
      solana: ['Raydium CLMM', 'Orca Whirlpool', 'Meteora DLMM'],
      base: ['Aerodrome', 'Uniswap V3 Base', 'BaseSwap'],
      arbitrum: ['Camelot V3', 'GMX', 'Uniswap V3 Arb'],
      bsc: ['PancakeSwap V3', 'Thena', 'ApeSwap'],
      polygon: ['QuickSwap V3', 'Uniswap V3 Polygon', 'Gamma'],
    };
    const dexes = dexMap[chain] ?? ['Unknown DEX'];
    const pairs = [
      ['WETH', 'USDC'], ['WBTC', 'USDC'], ['SOL', 'USDC'],
      ['ETH', 'USDT'], ['ARB', 'ETH'], ['MATIC', 'USDC'],
      ['BNB', 'USDT'], ['LINK', 'ETH'], ['UNI', 'ETH'],
      ['AAVE', 'USDC'],
    ];

    return pairs.slice(0, 8).map(([base, quote], i) => ({
      id: `sim-${chain}-${i}`,
      chain,
      dex: dexes[i % dexes.length],
      name: `${base}/${quote}`,
      baseToken: base,
      quoteToken: quote,
      priceUsd: BASE_PRICES[`${base}/USDT`] ?? (Math.random() * 500 + 1),
      liquidityUsd: Math.random() * 20_000_000 + 1_000_000,
      volume24h: Math.random() * 5_000_000 + 100_000,
      feeTier: [0.0005, 0.001, 0.003, 0.01][i % 4],
    }));
  }

  destroy() {
    this.ws?.close();
    this.stopSimulation();
  }
}

// ─── Type Stubs for external API responses ───────────────────────────────────
interface DexPaprikaPool {
  id: string;
  name?: string;
  dex_id?: string;
  price_usd?: number;
  liquidity_usd?: number;
  volume_usd_24h?: number;
  fee?: number;
  tokens?: { symbol: string }[];
}
interface GeckoPool {
  id?: string;
  attributes?: {
    name?: string;
    base_token_symbol?: string;
    quote_token_symbol?: string;
    base_token_price_usd?: string;
    reserve_in_usd?: string;
    volume_usd?: { h24?: string };
  };
  relationships?: {
    dex?: { data?: { id?: string } };
    network?: { data?: { id?: string } };
  };
}
interface BinanceTrade {
  id: number;
  price: string;
  qty: string;
  time: number;
  isBuyerMaker: boolean;
}
interface DefiLlamaProtocol {
  name: string;
  total24h?: number;
  total7d?: number;
  tvl?: number;
}

// Singleton export
export const marketDataService = new MarketDataService();
