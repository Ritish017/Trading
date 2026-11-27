/**
 * ============================================================================
 * Crypto Labs - High-Fidelity Synthetic Market Data Simulator
 * ============================================================================
 * Implements:
 * 1. Geometric Brownian Motion (GBM) with Itô drift correction for continuous prices.
 * 2. Ornstein-Uhlenbeck (OU) mean-reverting process for spreads and funding rates.
 * 3. Intra-bar micro-tick OHLCV candle builder with volume-volatility correlation.
 * 4. Deterministic Mulberry32 PRNG seed mode for automated unit & E2E testing.
 * 5. Order book depth ladders, Poisson trade streams, and whale detection.
 * 6. Multi-chain DEX pools registry covering Ethereum, Solana, Base, Arbitrum, BSC, Polygon.
 */

import type {
  OHLCV,
  MarketTicker,
  LiquidityPool,
  OrderBook,
  OrderBookLevel,
  RecentTrade,
  Timeframe,
  SupportedChain,
} from '../types/market';

// ─── Default Asset Base Configurations ─────────────────────────────────────────

export interface AssetConfig {
  symbol: string;
  name: string;
  basePrice: number;
  drift: number;         // mu per step
  volatility: number;    // sigma per step
  spreadMeanBps: number; // OU long-term spread mean in bps
  spreadTheta: number;   // OU mean-reversion speed
  spreadSigma: number;   // OU spread volatility
  baseVolume24h: number;
}

export const DEFAULT_ASSET_CONFIGS: Record<string, AssetConfig> = {
  'BTC/USDT': {
    symbol: 'BTC/USDT',
    name: 'Bitcoin',
    basePrice: 91240.0,
    drift: 0.00002,
    volatility: 0.0015,
    spreadMeanBps: 2.5,
    spreadTheta: 0.15,
    spreadSigma: 0.5,
    baseVolume24h: 38_500_000_000,
  },
  'ETH/USDT': {
    symbol: 'ETH/USDT',
    name: 'Ethereum',
    basePrice: 3180.0,
    drift: 0.00003,
    volatility: 0.0022,
    spreadMeanBps: 3.5,
    spreadTheta: 0.15,
    spreadSigma: 0.7,
    baseVolume24h: 18_200_000_000,
  },
  'SOL/USDC': {
    symbol: 'SOL/USDC',
    name: 'Solana',
    basePrice: 214.5,
    drift: 0.00005,
    volatility: 0.0035,
    spreadMeanBps: 4.8,
    spreadTheta: 0.20,
    spreadSigma: 1.2,
    baseVolume24h: 7_900_000_000,
  },
  'SOL/USDT': {
    symbol: 'SOL/USDT',
    name: 'Solana',
    basePrice: 214.5,
    drift: 0.00005,
    volatility: 0.0035,
    spreadMeanBps: 4.8,
    spreadTheta: 0.20,
    spreadSigma: 1.2,
    baseVolume24h: 7_900_000_000,
  },
  'BNB/USDT': {
    symbol: 'BNB/USDT',
    name: 'BNB Chain',
    basePrice: 642.8,
    drift: 0.00001,
    volatility: 0.0020,
    spreadMeanBps: 3.8,
    spreadTheta: 0.18,
    spreadSigma: 0.8,
    baseVolume24h: 1_850_000_000,
  },
  'ARB/USDT': {
    symbol: 'ARB/USDT',
    name: 'Arbitrum',
    basePrice: 0.72,
    drift: 0.00002,
    volatility: 0.0045,
    spreadMeanBps: 6.5,
    spreadTheta: 0.25,
    spreadSigma: 1.8,
    baseVolume24h: 480_000_000,
  },
  'POL/USDT': {
    symbol: 'POL/USDT',
    name: 'Polygon',
    basePrice: 0.52,
    drift: -0.00001,
    volatility: 0.0040,
    spreadMeanBps: 5.5,
    spreadTheta: 0.22,
    spreadSigma: 1.5,
    baseVolume24h: 320_000_000,
  },
  'MATIC/USDT': {
    symbol: 'MATIC/USDT',
    name: 'Polygon',
    basePrice: 0.52,
    drift: -0.00001,
    volatility: 0.0040,
    spreadMeanBps: 5.5,
    spreadTheta: 0.22,
    spreadSigma: 1.5,
    baseVolume24h: 320_000_000,
  },
};

// ─── Deterministic PRNG Engine ─────────────────────────────────────────────────

export class SimulatorPRNG {
  private s: number;
  private readonly isDeterministic: boolean;

  constructor(seed?: number) {
    if (seed !== undefined && seed !== null) {
      this.s = seed | 0;
      this.isDeterministic = true;
    } else {
      this.s = Math.floor(Math.random() * 0x7fffffff);
      this.isDeterministic = false;
    }
  }

  /**
   * Generates uniform float in [0, 1).
   */
  public next(): number {
    if (!this.isDeterministic) {
      return Math.random();
    }
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Generates standard normal variate Z ~ N(mean, stdDev^2) via Box-Muller transform.
   */
  public normal(mean = 0, stdDev = 1): number {
    const u1 = Math.max(1e-15, this.next());
    const u2 = this.next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * stdDev;
  }
}

// ─── Timeframe Helpers ─────────────────────────────────────────────────────────

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

// ─── MarketSimulator Class ─────────────────────────────────────────────────────

export class MarketSimulator {
  private prng: SimulatorPRNG;
  private currentPrices: Map<string, number> = new Map();
  private currentSpreads: Map<string, number> = new Map();
  private activeIntervals: Map<string, ReturnType<typeof setInterval>> = new Map();
  private configs: Map<string, AssetConfig> = new Map();

  constructor(seed?: number) {
    this.prng = new SimulatorPRNG(seed);
    this.initializeConfigs();
  }

  public setSeed(seed?: number): void {
    this.prng = new SimulatorPRNG(seed);
  }

  private initializeConfigs(): void {
    for (const [sym, cfg] of Object.entries(DEFAULT_ASSET_CONFIGS)) {
      this.configs.set(sym, { ...cfg });
      this.currentPrices.set(sym, cfg.basePrice);
      this.currentSpreads.set(sym, cfg.spreadMeanBps);
    }
  }

  public getAssetConfig(symbol: string): AssetConfig {
    const found = this.configs.get(symbol);
    if (found) return found;
    // Dynamic fallback config for unknown symbols
    const base = 100.0;
    return {
      symbol,
      name: symbol.split('/')[0] || 'Unknown Token',
      basePrice: base,
      drift: 0.00001,
      volatility: 0.003,
      spreadMeanBps: 5.0,
      spreadTheta: 0.2,
      spreadSigma: 1.0,
      baseVolume24h: 50_000_000,
    };
  }

  // ─── Mathematical Step Functions ───────────────────────────────────────────

  /**
   * Geometric Brownian Motion step:
   * S_{t+dt} = S_t * exp( (mu - 0.5 * sigma^2)*dt + sigma * sqrt(dt) * Z )
   */
  public stepGBM(currentPrice: number, drift: number, volatility: number, dt = 1.0): number {
    const z = this.prng.normal(0, 1);
    const itoDrift = (drift - 0.5 * Math.pow(volatility, 2)) * dt;
    const diffusion = volatility * Math.sqrt(dt) * z;
    const nextPrice = currentPrice * Math.exp(itoDrift + diffusion);
    // Guard against negative or near-zero prices
    return Math.max(1e-8, nextPrice);
  }

  /**
   * Ornstein-Uhlenbeck mean-reverting step:
   * dX_t = theta * (mu - X_t) * dt + sigma * dW_t
   */
  public stepOU(currentVal: number, mean: number, theta: number, sigma: number, dt = 1.0): number {
    const z = this.prng.normal(0, 1);
    const meanReversion = theta * (mean - currentVal) * dt;
    const diffusion = sigma * Math.sqrt(dt) * z;
    const nextVal = currentVal + meanReversion + diffusion;
    return Math.max(0.1, nextVal); // Bounded strictly positive
  }

  // ─── Candle & OHLCV Generation ─────────────────────────────────────────────

  /**
   * Generates a realistic historical OHLCV candle series using intra-bar GBM micro-steps.
   */
  public generateCandles(
    symbol: string,
    interval: Timeframe = '1h',
    limit = 200,
    endTimestamp?: number
  ): OHLCV[] {
    const config = this.getAssetConfig(symbol);
    const intervalSec = TIMEFRAME_SECONDS[interval] || 3600;
    const nowSec = endTimestamp ?? Math.floor(Date.now() / 1000);
    const alignedEnd = Math.floor(nowSec / intervalSec) * intervalSec;
    const startSec = alignedEnd - (limit - 1) * intervalSec;

    // Scale volatility by interval square-root (sigma_bar = sigma_base * sqrt(dt_ratio))
    const barVolRatio = Math.sqrt(intervalSec / 60);
    const barVolatility = config.volatility * barVolRatio;

    const candles: OHLCV[] = [];
    let price = config.basePrice;

    // Warm-up drift to randomize start price realistically
    for (let w = 0; w < 50; w++) {
      price = this.stepGBM(price, config.drift, config.volatility * 0.5, 1.0);
    }

    const microStepsPerBar = 20;

    for (let i = 0; i < limit; i++) {
      const candleTime = startSec + i * intervalSec;
      const open = price;
      let high = open;
      let low = open;

      const subDt = 1.0 / microStepsPerBar;
      const subVol = barVolatility / Math.sqrt(microStepsPerBar);

      // Simulate intra-bar path
      for (let s = 0; s < microStepsPerBar; s++) {
        price = this.stepGBM(price, config.drift * subDt, subVol, subDt);
        if (price > high) high = price;
        if (price < low) low = price;
      }

      const close = price;

      // Volatility-driven volume formula
      const returnPct = Math.abs(close - open) / open;
      const rangePct = (high - low) / open;
      const volMultiplier = 1 + rangePct * 15 + returnPct * 10;
      const noise = Math.exp(this.prng.normal(0, 0.25));
      const baseBarVolume = (config.baseVolume24h / (86400 / intervalSec)) / open;
      const volume = Math.max(0.1, baseBarVolume * volMultiplier * noise);

      candles.push({
        time: candleTime,
        open: Number(open.toFixed(open > 10 ? 2 : 6)),
        high: Number(high.toFixed(high > 10 ? 2 : 6)),
        low: Number(low.toFixed(low > 10 ? 2 : 6)),
        close: Number(close.toFixed(close > 10 ? 2 : 6)),
        volume: Number(volume.toFixed(2)),
      });
    }

    this.currentPrices.set(symbol, price);
    return candles;
  }

  // ─── Ticker Snapshot ────────────────────────────────────────────────────────

  public generateTicker(symbol: string): MarketTicker {
    const config = this.getAssetConfig(symbol);
    const currentPrice = this.currentPrices.get(symbol) ?? config.basePrice;

    // Apply instantaneous tick step
    const nextPrice = this.stepGBM(currentPrice, config.drift, config.volatility * 0.2, 0.1);
    this.currentPrices.set(symbol, nextPrice);

    const change24h = ((nextPrice - config.basePrice) / config.basePrice) * 100;
    const high24h = Math.max(nextPrice, config.basePrice * 1.025);
    const low24h = Math.min(nextPrice, config.basePrice * 0.975);
    const volume24h = config.baseVolume24h * (1 + (this.prng.next() - 0.5) * 0.05);

    return {
      symbol,
      price: Number(nextPrice.toFixed(nextPrice > 10 ? 2 : 6)),
      change24h: Number(change24h.toFixed(2)),
      high24h: Number(high24h.toFixed(nextPrice > 10 ? 2 : 6)),
      low24h: Number(low24h.toFixed(nextPrice > 10 ? 2 : 6)),
      volume24h: Number(volume24h.toFixed(0)),
      timestamp: Date.now(),
    };
  }

  // ─── Order Book Depth Ladder ────────────────────────────────────────────────

  public generateOrderBook(symbol: string, levels = 15): OrderBook {
    const config = this.getAssetConfig(symbol);
    const midPrice = this.currentPrices.get(symbol) ?? config.basePrice;

    // Step OU spread
    const prevSpread = this.currentSpreads.get(symbol) ?? config.spreadMeanBps;
    const spreadBps = this.stepOU(
      prevSpread,
      config.spreadMeanBps,
      config.spreadTheta,
      config.spreadSigma,
      1.0
    );
    this.currentSpreads.set(symbol, spreadBps);

    const halfSpread = (midPrice * spreadBps) / 20000;
    const bestBid = midPrice - halfSpread;
    const bestAsk = midPrice + halfSpread;

    const bids: OrderBookLevel[] = [];
    const asks: OrderBookLevel[] = [];
    let totalBids = 0;
    let totalAsks = 0;

    for (let i = 0; i < levels; i++) {
      // Geometric widening per depth level
      const bidPrice = bestBid * (1 - 0.00035 * (i + 1));
      const askPrice = bestAsk * (1 + 0.00035 * (i + 1));

      // Liquidity depth growth with log-normal randomness
      const baseSize = (config.baseVolume24h / 86400 / midPrice) * 0.15;
      const depthMultiplier = 1 + 0.12 * i;
      const bidSize = baseSize * depthMultiplier * (0.7 + this.prng.next() * 0.6);
      const askSize = baseSize * depthMultiplier * (0.7 + this.prng.next() * 0.6);

      totalBids += bidSize;
      totalAsks += askSize;

      bids.push({
        price: Number(bidPrice.toFixed(bidPrice > 10 ? 2 : 6)),
        size: Number(bidSize.toFixed(4)),
        total: Number(totalBids.toFixed(4)),
      });

      asks.push({
        price: Number(askPrice.toFixed(askPrice > 10 ? 2 : 6)),
        size: Number(askSize.toFixed(4)),
        total: Number(totalAsks.toFixed(4)),
      });
    }

    const spread = asks[0].price - bids[0].price;

    return {
      bids,
      asks,
      totalBids: Number(totalBids.toFixed(4)),
      totalAsks: Number(totalAsks.toFixed(4)),
      spread: Number(spread.toFixed(4)),
      spreadBps: Number(spreadBps.toFixed(2)),
      timestamp: Date.now(),
    };
  }

  // ─── Recent Trades Stream ───────────────────────────────────────────────────

  public generateRecentTrades(symbol: string, limit = 20): RecentTrade[] {
    if (limit <= 0) return [];

    const config = this.getAssetConfig(symbol);
    const midPrice = this.currentPrices.get(symbol) ?? config.basePrice;
    const now = Date.now();
    const trades: RecentTrade[] = [];

    // Pre-calculate strictly ascending timestamps ending at 'now'
    // Guarantees: t_0 < t_1 < ... < t_{limit-1} <= now with t_k - t_{k-1} >= 1000ms
    const timestamps = new Array<number>(limit);
    let t = now;
    timestamps[limit - 1] = t;
    for (let i = limit - 2; i >= 0; i--) {
      t -= Math.floor(1000 + this.prng.next() * 2500);
      timestamps[i] = t;
    }

    for (let i = 0; i < limit; i++) {
      const time = timestamps[i];
      const priceOffset = this.prng.normal(0, 1) * config.volatility * 0.2 * midPrice;
      const price = Number((midPrice + priceOffset).toFixed(midPrice > 10 ? 2 : 6));

      // Log-normal trade size with fat-tail whale probabilities
      const isFatTail = this.prng.next() < 0.08;
      const sizeBase = (config.baseVolume24h / 86400 / midPrice) * 0.05;
      const rawSize = isFatTail
        ? sizeBase * (15 + this.prng.next() * 30)
        : sizeBase * (0.2 + this.prng.next() * 2.0);
      const size = Number(rawSize.toFixed(4));

      const notionalUsd = price * size;
      const isWhale = notionalUsd >= 25000;

      trades.push({
        id: `sim-${symbol.replace('/', '')}-${time}-${i}`,
        time,
        price,
        size,
        side: this.prng.next() >= 0.5 ? 'buy' : 'sell',
        isWhale,
      });
    }

    return trades;
  }

  // ─── Multi-Chain DEX Pools Registry ─────────────────────────────────────────

  public generateTopPools(chain?: SupportedChain): LiquidityPool[] {
    const targetChain = chain || 'ethereum';

    const DEX_BY_CHAIN: Record<SupportedChain, string[]> = {
      ethereum: ['Uniswap V3', 'Curve', 'Balancer', 'SushiSwap'],
      solana: ['Raydium CLMM', 'Orca Whirlpool', 'Meteora DLMM', 'Lifinity'],
      base: ['Aerodrome', 'Uniswap V3 Base', 'BaseSwap', 'Seamless'],
      arbitrum: ['Camelot V3', 'Uniswap V3 Arb', 'Trader Joe', 'GMX'],
      bsc: ['PancakeSwap V3', 'Thena', 'BiSwap', 'ApeSwap'],
      polygon: ['QuickSwap V3', 'Uniswap V3 Polygon', 'Retro', 'Balancer'],
    };

    const TOKENS_BY_CHAIN: Record<SupportedChain, Array<[string, string, number]>> = {
      ethereum: [
        ['WETH', 'USDC', 3180.0],
        ['WBTC', 'USDT', 91240.0],
        ['LINK', 'WETH', 18.5],
        ['UNI', 'USDC', 9.2],
        ['AAVE', 'WETH', 185.0],
      ],
      solana: [
        ['SOL', 'USDC', 214.5],
        ['JUP', 'SOL', 1.15],
        ['RAY', 'SOL', 4.8],
        ['BONK', 'USDC', 0.000035],
        ['WIF', 'SOL', 3.10],
      ],
      base: [
        ['WETH', 'USDC', 3180.0],
        ['AERO', 'USDC', 1.35],
        ['VIRTUAL', 'WETH', 1.42],
        ['BRETT', 'USDC', 0.16],
        ['DEGEN', 'WETH', 0.012],
      ],
      arbitrum: [
        ['ARB', 'USDC', 0.72],
        ['WETH', 'USDT', 3180.0],
        ['GMX', 'WETH', 28.5],
        ['PENDLE', 'USDC', 5.4],
        ['RDNT', 'WETH', 0.06],
      ],
      bsc: [
        ['WBNB', 'USDT', 642.8],
        ['CAKE', 'USDT', 2.35],
        ['BTCB', 'USDT', 91240.0],
        ['THE', 'WBNB', 1.85],
        ['XVS', 'USDT', 9.4],
      ],
      polygon: [
        ['POL', 'USDC', 0.52],
        ['WETH', 'USDT', 3180.0],
        ['QUICK', 'USDC', 0.05],
        ['SAND', 'USDT', 0.42],
        ['MANA', 'USDC', 0.38],
      ],
    };

    const dexes = DEX_BY_CHAIN[targetChain] || ['Uniswap V3'];
    const pairs = TOKENS_BY_CHAIN[targetChain] || TOKENS_BY_CHAIN.ethereum;
    const feeTiers = [0.0001, 0.0005, 0.003, 0.01];

    return pairs.map(([base, quote, basePrice], idx) => {
      const dex = dexes[idx % dexes.length];
      const feeTier = feeTiers[idx % feeTiers.length];
      const liquidityUsd = 5_000_000 + (this.prng.next() * 35_000_000);
      const volume24h = liquidityUsd * (0.2 + this.prng.next() * 0.8);
      const priceFuzz = basePrice * (1 + (this.prng.next() - 0.5) * 0.008);

      return {
        id: `sim-${targetChain}-${dex.toLowerCase().replace(/\s+/g, '-')}-${base}-${quote}`,
        chain: targetChain,
        dex,
        name: `${base}/${quote}`,
        baseToken: base,
        quoteToken: quote,
        priceUsd: Number(priceFuzz.toFixed(priceFuzz > 10 ? 2 : 6)),
        liquidityUsd: Math.round(liquidityUsd),
        volume24h: Math.round(volume24h),
        feeTier,
        url: `https://etherscan.io/address/0xsim${idx}`,
      };
    });
  }

  // ─── Real-Time Live Streaming Simulation Loop ───────────────────────────────

  /**
   * Starts a deterministic background tick stream simulating live WebSocket feeds.
   * Emits continuous tickers and live forming OHLCV bar updates.
   */
  public startStreaming(
    symbol: string,
    interval: Timeframe = '1m',
    callbacks: {
      onTicker?: (ticker: MarketTicker) => void;
      onCandle?: (candle: OHLCV) => void;
    },
    tickFrequencyMs = 500
  ): () => void {
    const key = `${symbol}:${interval}`;
    const intervalSec = TIMEFRAME_SECONDS[interval] || 60;

    let currentBarStart = Math.floor(Math.floor(Date.now() / 1000) / intervalSec) * intervalSec;
    const initialTicker = this.generateTicker(symbol);
    let openPrice = initialTicker.price;
    let highPrice = openPrice;
    let lowPrice = openPrice;
    let closePrice = openPrice;
    let barVolume = 0;

    const timer = setInterval(() => {
      const ticker = this.generateTicker(symbol);
      closePrice = ticker.price;
      if (closePrice > highPrice) highPrice = closePrice;
      if (closePrice < lowPrice) lowPrice = closePrice;
      barVolume += (ticker.volume24h / 86400) * (tickFrequencyMs / 1000);

      if (callbacks.onTicker) {
        callbacks.onTicker(ticker);
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const barEpoch = Math.floor(nowSec / intervalSec) * intervalSec;

      if (barEpoch > currentBarStart) {
        // Bar closed, advance to next
        currentBarStart = barEpoch;
        openPrice = closePrice;
        highPrice = closePrice;
        lowPrice = closePrice;
        barVolume = 0;
      }

      if (callbacks.onCandle) {
        callbacks.onCandle({
          time: currentBarStart,
          open: openPrice,
          high: highPrice,
          low: lowPrice,
          close: closePrice,
          volume: Number(barVolume.toFixed(2)),
        });
      }
    }, tickFrequencyMs);

    this.activeIntervals.set(key, timer);

    return () => {
      clearInterval(timer);
      this.activeIntervals.delete(key);
    };
  }

  public stopAllStreaming(): void {
    for (const timer of this.activeIntervals.values()) {
      clearInterval(timer);
    }
    this.activeIntervals.clear();
  }
}

// Default export singleton
export const marketSimulator = new MarketSimulator();
