/**
 * ============================================================================
 * Crypto Labs & Intelligence Dashboard - Core Market Domain Types
 * ============================================================================
 * Defines the unified interfaces and domain models for cryptocurrency analytics,
 * DEX liquidity microstructure, order books, trades, and technical indicators.
 */

/**
 * Supported multi-chain blockchain networks.
 */
export type SupportedChain =
  | 'ethereum'
  | 'solana'
  | 'base'
  | 'arbitrum'
  | 'bsc'
  | 'polygon';

/**
 * Supported candlestick timeframes for interactive technical charting.
 */
export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

/**
 * Connection states managed by the multi-tier graceful degradation circuit breaker.
 */
export type ConnectionState =
  | 'LIVE_WEBSOCKET'
  | 'REST_POLLING'
  | 'DEGRADED_FALLBACK'
  | 'OFFLINE_SIMULATION';

/**
 * Unique identifiers for data ingestion sources and fallback feeds.
 */
export type DataSourceId =
  | 'binance_ws'
  | 'bybit_ws'
  | 'dexscreener'
  | 'dexpaprika'
  | 'geckoterminal'
  | 'defillama'
  | 'simulation';

/**
 * Standard OHLCV (Open, High, Low, Close, Volume) candlestick representation.
 * Aligned with TradingView Lightweight Charts requirements (time in seconds).
 */
export interface OHLCV {
  time: number;  // Unix timestamp in seconds
  open: number;  // Opening price
  high: number;  // Period high price
  low: number;   // Period low price
  close: number; // Closing price
  volume: number;// Trading volume within period
}

/**
 * 24-hour rolling market ticker snapshot.
 */
export interface MarketTicker {
  source?: "Exchange WebSocket" | "Simulator";
  symbol: string;         // e.g. "BTC/USDT", "SOL/USDC"
  price: number;          // Current spot price in USD
  change24h: number;      // 24h percentage change (e.g. +3.45 or -1.20)
  high24h: number;        // Highest price in the last 24 hours
  low24h: number;         // Lowest price in the last 24 hours
  volume24h: number;      // 24h trading volume in USD
  timestamp: number;      // Epoch timestamp in milliseconds
}

/**
 * Decentralized Exchange (DEX) liquidity pool microstructure model.
 */
export interface LiquidityPool {
  id: string;             // Unique pool address or composite ID (e.g., 'solana:raydium:...')
  chain: SupportedChain | string; // Hosting blockchain network
  dex: string;            // DEX protocol name (e.g., "Uniswap V3", "Raydium CLMM", "Aerodrome")
  name: string;           // Pair name (e.g., "SOL/USDC", "WETH/USDT")
  baseToken: string;      // Base asset symbol or contract address
  quoteToken: string;     // Quote asset symbol or contract address
  priceUsd: number;       // Current pool execution price in USD
  liquidityUsd: number;   // Total Value Locked (TVL) in USD
  volume24h: number;      // 24h trading volume across this specific pool
  feeTier?: number;       // Pool fee tier as decimal fraction (e.g., 0.003 for 0.30%)
  url?: string;           // Direct block explorer or DEX analytical link
}

/**
 * Single price level in the Order Book depth ladder.
 */
export interface OrderBookLevel {
  price: number; // Price level
  size: number;  // Available liquidity/size in base token
  total: number; // Cumulative depth up to this price level
}

/**
 * Real-time Order Book depth ladder snapshot.
 */
export interface OrderBook {
  bids: OrderBookLevel[]; // Buy orders sorted descending by price
  asks: OrderBookLevel[]; // Sell orders sorted ascending by price
  totalBids: number;      // Cumulative bid depth volume
  totalAsks: number;      // Cumulative ask depth volume
  spread?: number;        // asks[0].price - bids[0].price
  spreadBps?: number;     // Spread in basis points: (spread / midPrice) * 10,000
  timestamp?: number;     // Snapshot epoch timestamp in milliseconds
}

/**
 * Real-time trade execution record with whale transaction classification.
 */
export interface RecentTrade {
  id: string;             // Unique trade hash or transaction ID
  time: number;           // Execution timestamp in milliseconds or seconds
  price: number;          // Executed price in USD
  size: number;           // Executed amount in base asset units
  side: 'buy' | 'sell';   // Trade aggression direction
  isWhale: boolean;       // True if trade value >= $25,000 USD
}

/**
 * Relative Strength Index (RSI) calculation output.
 */
export interface RSIResult {
  time: number;  // Unix timestamp in seconds
  value: number; // RSI oscillator value bounded [0, 100]
}

/**
 * Moving Average Convergence Divergence (MACD) calculation output.
 */
export interface MACDResult {
  time: number;       // Unix timestamp in seconds
  macd: number;       // MACD Line (Fast EMA - Slow EMA)
  signal: number;     // Signal Line (9-period EMA of MACD Line)
  histogram: number;  // MACD Line - Signal Line
  fastEma?: number;   // Optional 12-period Fast EMA
  slowEma?: number;   // Optional 26-period Slow EMA
}

/**
 * Bollinger Bands calculation output.
 */
export interface BollingerBandsResult {
  time: number;      // Unix timestamp in seconds
  upper: number;     // Upper Band: Middle + (multiplier * stdDev)
  middle: number;    // Middle Band: 20-period SMA
  lower: number;     // Lower Band: Middle - (multiplier * stdDev)
  bandwidth: number; // Bandwidth %: ((Upper - Lower) / Middle) * 100
  percentB: number;  // %B: (Close - Lower) / (Upper - Lower)
}

/**
 * Volume Weighted Average Price (VWAP) calculation output.
 */
export interface VWAPResult {
  time: number;  // Unix timestamp in seconds
  value: number; // Cumulative (TypicalPrice * Volume) / Cumulative Volume
}

/**
 * Compact token summary model used by the Watchlist, Ticker Tape, and Screener.
 */
export interface TokenSummary {
  symbol: string;
  name: string;
  price: number;
  change24h: number;
  volume24h: number;
  chain: SupportedChain | string;
  sparkline?: number[];
  logoUrl?: string;
}

/**
 * Abstract interface contract for the Market Data Engine.
 */
export interface MarketDataService {
  subscribeTicker(symbol: string, callback: (ticker: MarketTicker) => void): () => void;
  subscribeCandles(symbol: string, interval: Timeframe, callback: (candle: OHLCV) => void): () => void;
  fetchHistoricalCandles(symbol: string, interval: Timeframe, limit?: number): Promise<OHLCV[]>;
  fetchTopPools(chain?: SupportedChain): Promise<LiquidityPool[]>;
  getConnectionState(): ConnectionState;
}

