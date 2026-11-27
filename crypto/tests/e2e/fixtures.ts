/**
 * Comprehensive Test Fixtures & Ground-Truth Verification Vectors
 * For Crypto Labs & Intelligence Dashboard Opaque-Box E2E Tests
 * Ground truth derived directly from reference program calc_verification.cjs
 */

import type { OHLCV } from './harness.ts';

export interface GroundTruthRow {
  idx: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  rsi: number | null;
  macd: number | null;
  signal: number | null;
  histogram: number | null;
  bbMid: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  bbBw: number | null;
  bbPctB: number | null;
  vwap: number;
}

/**
 * 35-Candle Realistic Crypto Market Dataset
 */
export const REFERENCE_CANDLES: OHLCV[] = [
  { time: 1700000000, open: 2000.0, high: 2050.0, low: 1980.0, close: 2040.0, volume: 100 },
  { time: 1700003600, open: 2040.0, high: 2080.0, low: 2020.0, close: 2070.0, volume: 150 },
  { time: 1700007200, open: 2070.0, high: 2090.0, low: 2050.0, close: 2060.0, volume: 120 },
  { time: 1700010800, open: 2060.0, high: 2065.0, low: 2000.0, close: 2010.0, volume: 180 },
  { time: 1700014400, open: 2010.0, high: 2030.0, low: 1990.0, close: 2000.0, volume: 110 },
  { time: 1700018000, open: 2000.0, high: 2045.0, low: 1995.0, close: 2035.0, volume: 140 },
  { time: 1700021600, open: 2035.0, high: 2075.0, low: 2030.0, close: 2070.0, volume: 160 },
  { time: 1700025200, open: 2070.0, high: 2100.0, low: 2060.0, close: 2090.0, volume: 200 },
  { time: 1700028800, open: 2090.0, high: 2120.0, low: 2080.0, close: 2110.0, volume: 220 },
  { time: 1700032400, open: 2110.0, high: 2115.0, low: 2070.0, close: 2080.0, volume: 130 },
  { time: 1700036000, open: 2080.0, high: 2095.0, low: 2050.0, close: 2060.0, volume: 115 },
  { time: 1700039600, open: 2060.0, high: 2075.0, low: 2040.0, close: 2050.0, volume: 95 },
  { time: 1700043200, open: 2050.0, high: 2100.0, low: 2045.0, close: 2095.0, volume: 175 },
  { time: 1700046800, open: 2095.0, high: 2130.0, low: 2090.0, close: 2125.0, volume: 250 },
  { time: 1700050400, open: 2125.0, high: 2150.0, low: 2110.0, close: 2140.0, volume: 210 },
  { time: 1700054000, open: 2140.0, high: 2160.0, low: 2120.0, close: 2130.0, volume: 190 },
  { time: 1700057600, open: 2130.0, high: 2135.0, low: 2090.0, close: 2100.0, volume: 160 },
  { time: 1700061200, open: 2100.0, high: 2110.0, low: 2070.0, close: 2085.0, volume: 140 },
  { time: 1700064800, open: 2085.0, high: 2105.0, low: 2060.0, close: 2075.0, volume: 125 },
  { time: 1700068400, open: 2075.0, high: 2115.0, low: 2070.0, close: 2110.0, volume: 165 },
  { time: 1700072000, open: 2110.0, high: 2140.0, low: 2100.0, close: 2135.0, volume: 195 },
  { time: 1700075600, open: 2135.0, high: 2170.0, low: 2130.0, close: 2165.0, volume: 230 },
  { time: 1700079200, open: 2165.0, high: 2190.0, low: 2150.0, close: 2180.0, volume: 280 },
  { time: 1700082800, open: 2180.0, high: 2185.0, low: 2140.0, close: 2150.0, volume: 200 },
  { time: 1700086400, open: 2150.0, high: 2160.0, low: 2110.0, close: 2120.0, volume: 170 },
  { time: 1700090000, open: 2120.0, high: 2135.0, low: 2095.0, close: 2105.0, volume: 150 },
  { time: 1700093600, open: 2105.0, high: 2125.0, low: 2080.0, close: 2090.0, volume: 140 },
  { time: 1700097200, open: 2090.0, high: 2110.0, low: 2065.0, close: 2070.0, volume: 160 },
  { time: 1700100800, open: 2070.0, high: 2085.0, low: 2040.0, close: 2050.0, volume: 185 },
  { time: 1700104400, open: 2050.0, high: 2070.0, low: 2030.0, close: 2040.0, volume: 175 },
  { time: 1700108000, open: 2040.0, high: 2080.0, low: 2035.0, close: 2075.0, volume: 190 },
  { time: 1700111600, open: 2075.0, high: 2100.0, low: 2060.0, close: 2095.0, volume: 210 },
  { time: 1700115200, open: 2095.0, high: 2120.0, low: 2085.0, close: 2115.0, volume: 225 },
  { time: 1700118800, open: 2115.0, high: 2145.0, low: 2105.0, close: 2140.0, volume: 240 },
  { time: 1700122400, open: 2140.0, high: 2165.0, low: 2125.0, close: 2155.0, volume: 260 }
];

/**
 * Exact Ground Truth Output Matrix from calc_verification.cjs
 */
export const GROUND_TRUTH_DATA: GroundTruthRow[] = [
  { idx: 0, time: 1700000000, open: 2000, high: 2050, low: 1980, close: 2040, volume: 100, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2023.33 },
  { idx: 1, time: 1700003600, open: 2040, high: 2080, low: 2020, close: 2070, volume: 150, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2043.33 },
  { idx: 2, time: 1700007200, open: 2070, high: 2090, low: 2050, close: 2060, volume: 120, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2050.90 },
  { idx: 3, time: 1700010800, open: 2060, high: 2065, low: 2000, close: 2010, volume: 180, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2042.42 },
  { idx: 4, time: 1700014400, open: 2010, high: 2030, low: 1990, close: 2000, volume: 110, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2036.46 },
  { idx: 5, time: 1700018000, open: 2000, high: 2045, low: 1995, close: 2035, volume: 140, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2034.46 },
  { idx: 6, time: 1700021600, open: 2035, high: 2075, low: 2030, close: 2070, volume: 160, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2038.44 },
  { idx: 7, time: 1700025200, open: 2070, high: 2100, low: 2060, close: 2090, volume: 200, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2046.18 },
  { idx: 8, time: 1700028800, open: 2090, high: 2120, low: 2080, close: 2110, volume: 220, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2055.29 },
  { idx: 9, time: 1700032400, open: 2110, high: 2115, low: 2070, close: 2080, volume: 130, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2058.13 },
  { idx: 10, time: 1700036000, open: 2080, high: 2095, low: 2050, close: 2060, volume: 115, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2058.86 },
  { idx: 11, time: 1700039600, open: 2060, high: 2075, low: 2040, close: 2050, volume: 95, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2058.64 },
  { idx: 12, time: 1700043200, open: 2050, high: 2100, low: 2045, close: 2095, volume: 175, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2060.62 },
  { idx: 13, time: 1700046800, open: 2095, high: 2130, low: 2090, close: 2125, volume: 250, rsi: null, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2066.95 },
  { idx: 14, time: 1700050400, open: 2125, high: 2150, low: 2110, close: 2140, volume: 210, rsi: 63.89, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2072.87 },
  { idx: 15, time: 1700054000, open: 2140, high: 2160, low: 2120, close: 2130, volume: 190, rsi: 62.03, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2077.64 },
  { idx: 16, time: 1700057600, open: 2130, high: 2135, low: 2090, close: 2100, volume: 160, rsi: 56.71, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2079.45 },
  { idx: 17, time: 1700061200, open: 2100, high: 2110, low: 2070, close: 2085, volume: 140, rsi: 54.21, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2079.89 },
  { idx: 18, time: 1700064800, open: 2085, high: 2105, low: 2060, close: 2075, volume: 125, rsi: 52.54, macd: null, signal: null, histogram: null, bbMid: null, bbUpper: null, bbLower: null, bbBw: null, bbPctB: null, vwap: 2079.89 },
  { idx: 19, time: 1700068400, open: 2075, high: 2115, low: 2070, close: 2110, volume: 165, rsi: 57.47, macd: null, signal: null, histogram: null, bbMid: 2076.75, bbUpper: 2150.66, bbLower: 2002.84, bbBw: 7.12, bbPctB: 0.7249, vwap: 2080.86 },
  { idx: 20, time: 1700072000, open: 2110, high: 2140, low: 2100, close: 2135, volume: 195, rsi: 60.61, macd: null, signal: null, histogram: null, bbMid: 2081.50, bbUpper: 2157.53, bbLower: 2005.47, bbBw: 7.30, bbPctB: 0.8518, vwap: 2083.45 },
  { idx: 21, time: 1700075600, open: 2135, high: 2170, low: 2130, close: 2165, volume: 230, rsi: 64.05, macd: null, signal: null, histogram: null, bbMid: 2086.25, bbUpper: 2170.27, bbLower: 2002.23, bbBw: 8.05, bbPctB: 0.9687, vwap: 2088.07 },
  { idx: 22, time: 1700079200, open: 2165, high: 2190, low: 2150, close: 2180, volume: 280, rsi: 65.66, macd: null, signal: null, histogram: null, bbMid: 2092.25, bbUpper: 2184.63, bbLower: 1999.87, bbBw: 8.83, bbPctB: 0.9749, vwap: 2094.29 },
  { idx: 23, time: 1700082800, open: 2180, high: 2185, low: 2140, close: 2150, volume: 200, rsi: 59.88, macd: null, signal: null, histogram: null, bbMid: 2099.25, bbUpper: 2186.73, bbLower: 2011.77, bbBw: 8.33, bbPctB: 0.7901, vwap: 2097.46 },
  { idx: 24, time: 1700086400, open: 2150, high: 2160, low: 2110, close: 2120, volume: 170, rsi: 54.69, macd: null, signal: null, histogram: null, bbMid: 2105.25, bbUpper: 2180.25, bbLower: 2030.25, bbBw: 7.12, bbPctB: 0.5983, vwap: 2098.77 },
  { idx: 25, time: 1700090000, open: 2120, high: 2135, low: 2095, close: 2105, volume: 150, rsi: 52.25, macd: 28.70, signal: null, histogram: null, bbMid: 2108.75, bbUpper: 2176.49, bbLower: 2041.01, bbBw: 6.42, bbPctB: 0.4723, vwap: 2099.22 },
  { idx: 26, time: 1700093600, open: 2105, high: 2125, low: 2080, close: 2090, volume: 140, rsi: 49.86, macd: 24.13, signal: null, histogram: null, bbMid: 2109.75, bbUpper: 2175.74, bbLower: 2043.76, bbBw: 6.26, bbPctB: 0.3504, vwap: 2099.19 },
  { idx: 27, time: 1700097200, open: 2090, high: 2110, low: 2065, close: 2070, volume: 160, rsi: 46.78, macd: 18.68, signal: null, histogram: null, bbMid: 2108.75, bbUpper: 2176.49, bbLower: 2041.01, bbBw: 6.42, bbPctB: 0.2140, vwap: 2098.59 },
  { idx: 28, time: 1700100800, open: 2070, high: 2085, low: 2040, close: 2050, volume: 185, rsi: 43.86, macd: 12.60, signal: null, histogram: null, bbMid: 2105.75, bbUpper: 2178.16, bbLower: 2033.34, bbBw: 6.88, bbPctB: 0.1150, vwap: 2097.05 },
  { idx: 29, time: 1700104400, open: 2050, high: 2070, low: 2030, close: 2040, volume: 175, rsi: 42.44, macd: 6.90, signal: null, histogram: null, bbMid: 2103.75, bbUpper: 2180.94, bbLower: 2026.56, bbBw: 7.34, bbPctB: 0.0871, vwap: 2095.29 },
  { idx: 30, time: 1700108000, open: 2040, high: 2080, low: 2035, close: 2075, volume: 190, rsi: 48.72, macd: 5.14, signal: null, histogram: null, bbMid: 2104.50, bbUpper: 2180.26, bbLower: 2028.74, bbBw: 7.20, bbPctB: 0.3053, vwap: 2094.13 },
  { idx: 31, time: 1700111600, open: 2075, high: 2100, low: 2060, close: 2095, volume: 210, rsi: 51.94, macd: 5.31, signal: null, histogram: null, bbMid: 2106.75, bbUpper: 2178.46, bbLower: 2035.04, bbBw: 6.81, bbPctB: 0.4181, vwap: 2093.77 },
  { idx: 32, time: 1700115200, open: 2095, high: 2120, low: 2085, close: 2115, volume: 225, rsi: 54.99, macd: 6.97, signal: null, histogram: null, bbMid: 2107.75, bbUpper: 2179.34, bbLower: 2036.16, bbBw: 6.79, bbPctB: 0.5506, vwap: 2094.29 },
  { idx: 33, time: 1700118800, open: 2115, high: 2145, low: 2105, close: 2140, volume: 240, rsi: 58.53, macd: 10.18, signal: 13.18, histogram: -2.99, bbMid: 2108.50, bbUpper: 2181.10, bbLower: 2035.90, bbBw: 6.89, bbPctB: 0.7169, vwap: 2095.74 },
  { idx: 34, time: 1700122400, open: 2140, high: 2165, low: 2125, close: 2155, volume: 260, rsi: 60.54, macd: 13.78, signal: 13.30, histogram: 0.48, bbMid: 2109.25, bbUpper: 2183.43, bbLower: 2035.07, bbBw: 7.03, bbPctB: 0.8084, vwap: 2097.97 }
];

export const MOCK_TOKENS = [
  { address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH', name: 'Wrapped Ether', chain: 'ethereum', decimals: 18, priceUsd: 2155.0, change24h: 3.42, volume24h: 1250000000 },
  { address: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Solana', chain: 'solana', decimals: 9, priceUsd: 188.5, change24h: 7.15, volume24h: 890000000 },
  { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH_BASE', name: 'Wrapped Ether (Base)', chain: 'base', decimals: 18, priceUsd: 2154.8, change24h: 3.40, volume24h: 340000000 },
  { address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', name: 'Wrapped BNB', chain: 'bsc', decimals: 18, priceUsd: 612.4, change24h: -1.20, volume24h: 420000000 }
];

export const MOCK_POOLS = [
  {
    id: 'eth-weth-usdc-005',
    chain: 'ethereum',
    dex: 'uniswap-v3',
    name: 'WETH / USDC 0.05%',
    baseToken: 'WETH',
    quoteToken: 'USDC',
    priceUsd: 2155.0,
    liquidityUsd: 48500000,
    volume24h: 182000000,
    feeTier: 500
  },
  {
    id: 'sol-sol-usdc-raydium',
    chain: 'solana',
    dex: 'raydium-clmm',
    name: 'SOL / USDC',
    baseToken: 'SOL',
    quoteToken: 'USDC',
    priceUsd: 188.5,
    liquidityUsd: 31200000,
    volume24h: 94000000,
    feeTier: 400
  },
  {
    id: 'base-aerodrome-weth-usdc',
    chain: 'base',
    dex: 'aerodrome',
    name: 'WETH / USDC vAMM',
    baseToken: 'WETH_BASE',
    quoteToken: 'USDC',
    priceUsd: 2154.8,
    liquidityUsd: 18400000,
    volume24h: 45000000,
    feeTier: 300
  }
];

export const MOCK_ORDERBOOK = {
  symbol: 'ETH/USDC',
  timestamp: 1700122400,
  bids: [
    { price: 2154.5, size: 14.5, total: 14.5 },
    { price: 2154.0, size: 28.2, total: 42.7 },
    { price: 2153.5, size: 45.0, total: 87.7 },
    { price: 2153.0, size: 80.4, total: 168.1 },
    { price: 2152.0, size: 120.0, total: 288.1 }
  ],
  asks: [
    { price: 2155.0, size: 12.0, total: 12.0 },
    { price: 2155.5, size: 22.4, total: 34.4 },
    { price: 2156.0, size: 38.6, total: 73.0 },
    { price: 2156.5, size: 75.1, total: 148.1 },
    { price: 2157.5, size: 110.5, total: 258.6 }
  ]
};
