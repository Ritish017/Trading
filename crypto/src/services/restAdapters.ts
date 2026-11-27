/**
 * ============================================================================
 * Crypto Labs - Multi-Chain REST Adapters (Milestone 2)
 * ============================================================================
 * High-performance REST adapters for multi-chain DEX and DeFi data aggregation:
 * - DexScreener: Real-time pools, search, and token metrics (Direct CORS)
 * - DexPaprika: Network metrics, top pools search, and 7-day OHLCV (Proxied)
 * - DefiLlama: Ecosystem TVL, chain benchmarks, and token prices (Direct CORS)
 * Includes in-memory TTL caching and timeout protection.
 */

import type {
  OHLCV,
  LiquidityPool,
  SupportedChain,
  Timeframe,
} from '../types/market';

// ─── Cache & Network Configuration ──────────────────────────────────────────

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

export class SimpleTTLCache {
  private store = new Map<string, CacheEntry<any>>();

  get<T>(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.data as T;
  }

  set<T>(key: string, data: T, ttlMs: number): void {
    this.store.set(key, { data, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }
}

export const adapterCache = new SimpleTTLCache();

// Safe float parser preventing NaN, null, and non-finite numbers
export function safeFloat(val: unknown, fallback = 0): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

// Map chain identifiers across protocols to SupportedChain
export function normalizeChain(raw: string): SupportedChain {
  const lower = (raw || '').toLowerCase().trim();
  if (lower.includes('sol') || lower === 'solana') return 'solana';
  if (lower.includes('base')) return 'base';
  if (lower.includes('bsc') || lower.includes('binance') || lower === 'bnb') return 'bsc';
  if (lower.includes('arb') || lower === 'arbitrum') return 'arbitrum';
  if (lower.includes('poly') || lower.includes('matic') || lower === 'polygon') return 'polygon';
  return 'ethereum';
}

// ─── 1. DexScreener Adapter ──────────────────────────────────────────────────

export interface DexScreenerPair {
  chainId: string;
  dexId: string;
  url?: string;
  pairAddress: string;
  baseToken: { address: string; name: string; symbol: string };
  quoteToken: { address: string; name: string; symbol: string };
  priceNative?: string;
  priceUsd?: string;
  txns?: {
    m5?: { buys: number; sells: number };
    h1?: { buys: number; sells: number };
    h6?: { buys: number; sells: number };
    h24?: { buys: number; sells: number };
  };
  volume?: { h24?: number; h6?: number; h1?: number; m5?: number };
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  liquidity?: { usd?: number; base?: number; quote?: number };
  fdv?: number;
  marketCap?: number;
}

export class DexScreenerAdapter {
  private baseUrl: string;

  constructor(customBase?: string) {
    this.baseUrl = customBase || 'https://api.dexscreener.com';
  }

  async searchPairs(query: string, timeoutMs = 7000): Promise<LiquidityPool[]> {
    const cacheKey = `dexscreener:search:${query.toLowerCase()}`;
    const cached = adapterCache.get<LiquidityPool[]>(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/latest/dex/search?q=${encodeURIComponent(query)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`DexScreener search failed: HTTP ${res.status}`);
      }

      const json = (await res.json()) as { pairs?: DexScreenerPair[] };
      const pairs = Array.isArray(json.pairs) ? json.pairs : [];
      const pools = pairs.map((p) => this.normalizePair(p));

      adapterCache.set(cacheKey, pools, 15000); // 15s cache
      return pools;
    } finally {
      clearTimeout(timer);
    }
  }

  async getTokensPairs(tokenAddresses: string[], timeoutMs = 7000): Promise<LiquidityPool[]> {
    if (tokenAddresses.length === 0) return [];
    const addressesParam = tokenAddresses.slice(0, 30).join(',');
    const cacheKey = `dexscreener:tokens:${addressesParam}`;
    const cached = adapterCache.get<LiquidityPool[]>(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/latest/dex/tokens/${addressesParam}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`DexScreener tokens failed: HTTP ${res.status}`);
      }

      const json = (await res.json()) as { pairs?: DexScreenerPair[] };
      const pairs = Array.isArray(json.pairs) ? json.pairs : [];
      const pools = pairs.map((p) => this.normalizePair(p));

      adapterCache.set(cacheKey, pools, 15000);
      return pools;
    } finally {
      clearTimeout(timer);
    }
  }

  async getPair(chainId: string, pairAddress: string, timeoutMs = 6000): Promise<LiquidityPool | null> {
    const cacheKey = `dexscreener:pair:${chainId}:${pairAddress}`;
    const cached = adapterCache.get<LiquidityPool>(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/latest/dex/pairs/${chainId}/${pairAddress}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        if (res.status === 404) return null;
        throw new Error(`DexScreener pair failed: HTTP ${res.status}`);
      }

      const json = (await res.json()) as { pair?: DexScreenerPair; pairs?: DexScreenerPair[] };
      const pair = json.pair || (json.pairs && json.pairs[0]);
      if (!pair) return null;

      const pool = this.normalizePair(pair);
      adapterCache.set(cacheKey, pool, 15000);
      return pool;
    } finally {
      clearTimeout(timer);
    }
  }

  private normalizePair(p: DexScreenerPair): LiquidityPool {
    const chain = normalizeChain(p.chainId);
    const baseSym = p.baseToken?.symbol || 'UNKNOWN';
    const quoteSym = p.quoteToken?.symbol || 'USDC';
    const dexName = this.formatDexName(p.dexId || '');

    return {
      id: `${chain}:${(p.pairAddress || '').toLowerCase()}`,
      chain,
      dex: dexName,
      name: `${baseSym}/${quoteSym}`,
      baseToken: baseSym,
      quoteToken: quoteSym,
      priceUsd: safeFloat(p.priceUsd),
      liquidityUsd: safeFloat(p.liquidity?.usd),
      volume24h: safeFloat(p.volume?.h24),
      feeTier: this.inferFeeTier(p.dexId || ''),
      url: p.url,
    };
  }

  private formatDexName(dexId: string): string {
    const map: Record<string, string> = {
      uniswap: 'Uniswap V3',
      aero: 'Aerodrome',
      aerodrome: 'Aerodrome',
      raydium: 'Raydium',
      orca: 'Orca Whirlpool',
      pancakeswap: 'PancakeSwap V3',
      camelot: 'Camelot V3',
      quickswap: 'QuickSwap V3',
      curve: 'Curve',
    };
    return map[dexId.toLowerCase()] || dexId.toUpperCase() || 'DEX';
  }

  private inferFeeTier(dexId: string): number | undefined {
    const lower = dexId.toLowerCase();
    if (lower.includes('30') || lower.includes('03')) return 0.003;
    if (lower.includes('05')) return 0.0005;
    if (lower.includes('100') || lower.includes('1')) return 0.01;
    return 0.003;
  }
}

// ─── 2. DexPaprika Adapter ───────────────────────────────────────────────────

export interface DexPaprikaNetwork {
  id: string;
  name?: string;
  display_name?: string;
  volume_usd_24h?: number;
  txns_24h?: number;
  pools_count?: number;
}

export interface DexPaprikaPoolRaw {
  id: string;
  dex_id?: string;
  dex_name?: string;
  chain?: string;
  volume_usd_24h?: number;
  transactions_24h?: number;
  price_usd?: number;
  fee?: number;
  liquidity_usd?: number;
  tokens?: Array<{ id: string; chain: string; symbol?: string }>;
}

export interface DexPaprikaOHLCVRaw {
  time_open: string;
  time_close: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export class DexPaprikaAdapter {
  private baseUrl: string;

  constructor(customBase?: string) {
    if (customBase) {
      this.baseUrl = customBase;
    } else {
      const isBrowser = typeof window !== 'undefined';
      this.baseUrl = isBrowser ? '/api/dexpaprika' : 'https://api.dexpaprika.com';
    }
  }

  async getNetworks(timeoutMs = 6000): Promise<DexPaprikaNetwork[]> {
    const cacheKey = 'dexpaprika:networks';
    const cached = adapterCache.get<DexPaprikaNetwork[]>(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.baseUrl}/networks`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DexPaprika networks failed: HTTP ${res.status}`);

      const networks = (await res.json()) as DexPaprikaNetwork[];
      adapterCache.set(cacheKey, networks, 60000); // 1 min cache
      return networks;
    } finally {
      clearTimeout(timer);
    }
  }

  async searchTopPools(network = 'ethereum', limit = 10, timeoutMs = 8000): Promise<LiquidityPool[]> {
    const cacheKey = `dexpaprika:pools:${network}:${limit}`;
    const cached = adapterCache.get<LiquidityPool[]>(cacheKey);
    if (cached) return cached;

    const url = `${this.baseUrl}/networks/${network}/pools/search?order_by=volume_usd_24h&sort=desc&limit=${limit}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DexPaprika pools failed: HTTP ${res.status}`);

      const json = (await res.json()) as { results?: DexPaprikaPoolRaw[] };
      const rawList = Array.isArray(json.results) ? json.results : [];

      const pools: LiquidityPool[] = rawList.map((p) => {
        const baseSym = p.tokens?.[0]?.symbol || 'TOKEN0';
        const quoteSym = p.tokens?.[1]?.symbol || 'TOKEN1';
        return {
          id: `${network}:${p.id}`,
          chain: normalizeChain(network),
          dex: p.dex_name || p.dex_id || 'DexPaprika DEX',
          name: `${baseSym}/${quoteSym}`,
          baseToken: baseSym,
          quoteToken: quoteSym,
          priceUsd: safeFloat(p.price_usd),
          liquidityUsd: safeFloat(p.liquidity_usd),
          volume24h: safeFloat(p.volume_usd_24h),
          feeTier: p.fee,
        };
      });

      adapterCache.set(cacheKey, pools, 15000);
      return pools;
    } finally {
      clearTimeout(timer);
    }
  }

  async getPoolOHLCV(
    network: string,
    poolAddress: string,
    interval: Timeframe = '1h',
    limit = 48,
    timeoutMs = 8000
  ): Promise<OHLCV[]> {
    const cacheKey = `dexpaprika:ohlcv:${network}:${poolAddress}:${interval}:${limit}`;
    const cached = adapterCache.get<OHLCV[]>(cacheKey);
    if (cached) return cached;

    const intervalMap: Record<Timeframe, string> = {
      '1m': '10m',  // DexPaprika keyless min interval is 10m
      '5m': '10m',
      '15m': '15m',
      '1h': '1h',
      '4h': '6h',
      '1d': '24h',
    };
    const paprikaInterval = intervalMap[interval] || '1h';

    // Calculate required start duration (start param is REQUIRED)
    const hoursNeeded = Math.min(168, Math.max(24, Math.ceil((limit * this.intervalMinutes(paprikaInterval)) / 60)));
    const url = `${this.baseUrl}/networks/${network}/pools/${poolAddress}/ohlcv?start=-${hoursNeeded}h&interval=${paprikaInterval}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DexPaprika OHLCV failed: HTTP ${res.status}`);

      const rawList = (await res.json()) as DexPaprikaOHLCVRaw[];
      if (!Array.isArray(rawList)) return [];

      const candles: OHLCV[] = rawList
        .map((item) => ({
          time: Math.floor(new Date(item.time_open).getTime() / 1000),
          open: safeFloat(item.open),
          high: safeFloat(item.high),
          low: safeFloat(item.low),
          close: safeFloat(item.close),
          volume: safeFloat(item.volume),
        }))
        .filter((c) => Number.isFinite(c.time) && c.time > 0)
        .sort((a, b) => a.time - b.time); // Chronological order ascending

      adapterCache.set(cacheKey, candles, 30000);
      return candles;
    } finally {
      clearTimeout(timer);
    }
  }

  private intervalMinutes(interval: string): number {
    if (interval.endsWith('m')) return parseInt(interval, 10);
    if (interval.endsWith('h')) return parseInt(interval, 10) * 60;
    if (interval.endsWith('d')) return parseInt(interval, 10) * 1440;
    return 60;
  }
}

// ─── 3. DefiLlama Adapter ────────────────────────────────────────────────────

export interface DefiLlamaChainRaw {
  name: string;
  tvl: number;
  tokenSymbol?: string | null;
  chainId?: number | null;
}

export interface DefiLlamaCoinPrice {
  price: number;
  symbol: string;
  timestamp: number;
  confidence: number;
  decimals?: number;
}

export class DefiLlamaAdapter {
  private llamaApi = 'https://api.llama.fi';
  private coinsApi = 'https://coins.llama.fi';

  async getChainsTVL(timeoutMs = 7000): Promise<Array<{ chain: SupportedChain; name: string; tvlUsd: number }>> {
    const cacheKey = 'defillama:chains';
    const cached = adapterCache.get<any[]>(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.llamaApi}/v2/chains`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DefiLlama chains failed: HTTP ${res.status}`);

      const allChains = (await res.json()) as DefiLlamaChainRaw[];
      const targetNames = ['Ethereum', 'Solana', 'Base', 'Arbitrum', 'Binance', 'Polygon'];

      const filtered = allChains
        .filter((c) => targetNames.includes(c.name))
        .map((c) => ({
          chain: normalizeChain(c.name),
          name: c.name,
          tvlUsd: safeFloat(c.tvl),
        }));

      adapterCache.set(cacheKey, filtered, 60000); // 1 min cache
      return filtered;
    } finally {
      clearTimeout(timer);
    }
  }

  async getTokenPrices(
    coinIdentifiers: string[],
    timeoutMs = 6000
  ): Promise<Record<string, DefiLlamaCoinPrice>> {
    if (coinIdentifiers.length === 0) return {};
    const param = coinIdentifiers.join(',');
    const cacheKey = `defillama:prices:${param}`;
    const cached = adapterCache.get<Record<string, DefiLlamaCoinPrice>>(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.coinsApi}/prices/current/${param}`, {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DefiLlama prices failed: HTTP ${res.status}`);

      const json = (await res.json()) as { coins?: Record<string, DefiLlamaCoinPrice> };
      const prices = json.coins || {};

      adapterCache.set(cacheKey, prices, 15000);
      return prices;
    } finally {
      clearTimeout(timer);
    }
  }

  async getChainTVLHistory(chain: string, timeoutMs = 8000): Promise<Array<{ time: number; tvlUsd: number }>> {
    const cacheKey = `defillama:chart:${chain.toLowerCase()}`;
    const cached = adapterCache.get<any[]>(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.llamaApi}/charts/${chain}`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`DefiLlama chart failed: HTTP ${res.status}`);

      const points = (await res.json()) as Array<{ date: string; totalLiquidityUSD: number }>;
      const normalized = (points || []).map((p) => ({
        time: safeFloat(p.date),
        tvlUsd: safeFloat(p.totalLiquidityUSD),
      }));

      adapterCache.set(cacheKey, normalized, 120000); // 2 min cache
      return normalized;
    } finally {
      clearTimeout(timer);
    }
  }
}

// ─── 4. Unified Rest Adapters Registry ───────────────────────────────────────

export class RestAdaptersRegistry {
  public dexScreener: DexScreenerAdapter;
  public dexPaprika: DexPaprikaAdapter;
  public defiLlama: DefiLlamaAdapter;

  constructor(customBases?: { dexScreener?: string; dexPaprika?: string }) {
    this.dexScreener = new DexScreenerAdapter(customBases?.dexScreener);
    this.dexPaprika = new DexPaprikaAdapter(customBases?.dexPaprika);
    this.defiLlama = new DefiLlamaAdapter();
  }

  /**
   * Resilient Top Pools Lookup with Provider Failover
   * Attempts DexScreener first -> Falls back to DexPaprika
   */
  async fetchTopPoolsWithFailover(chain: SupportedChain = 'ethereum'): Promise<LiquidityPool[]> {
    try {
      const screenerPools = await this.dexScreener.searchPairs(chain);
      if (screenerPools.length > 0) return screenerPools.slice(0, 10);
    } catch {
      // Fall through to DexPaprika
    }

    try {
      const paprikaPools = await this.dexPaprika.searchTopPools(chain, 10);
      if (paprikaPools.length > 0) return paprikaPools;
    } catch {
      // Fall through
    }

    return [];
  }
}

export const restAdapters = new RestAdaptersRegistry();
