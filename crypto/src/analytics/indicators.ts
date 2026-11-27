/**
 * ============================================================================
 * Crypto Labs & Intelligence Dashboard - Technical Indicators Engine
 * ============================================================================
 * High-performance, mathematically rigorous indicator implementations.
 * Strict parity with TradingView (ta.rsi, ta.macd, ta.bb) and institutional desks.
 *
 * Guaranteed Invariants:
 * 1. RSI: Welles Wilder's RMA (alpha = 1/14), initial SMA seed at index 14.
 * 2. MACD: Fast 12 EMA, Slow 26 EMA, Signal 9 EMA (seeded at index 33).
 * 3. Bollinger Bands: 20 SMA, Population Standard Deviation (division by N=20).
 * 4. VWAP: Typical price (H+L+C)/3, cumulative aggregation with zero-volume guards.
 * 5. Defensive Guards: Flatline equilibrium, pure trends, empty array handling.
 */

import type {
  OHLCV,
  RSIResult,
  MACDResult,
  BollingerBandsResult,
  VWAPResult
} from '../types/market';

// Re-export domain indicator types for consumer convenience
export type { RSIResult, MACDResult, BollingerBandsResult, VWAPResult };

/**
 * Calculates the Relative Strength Index (RSI) using J. Welles Wilder's
 * Modified Moving Average (RMA / Wilder's Smoothing).
 *
 * @param data Array of chronologically ordered OHLCV candles
 * @param period Lookback window (default: 14)
 * @returns Array of RSIResult objects aligned to candle timestamps where RSI is valid
 */
export function calculateRSI(data: OHLCV[], period: number = 14): RSIResult[] {
  if (!data || data.length < period + 1) {
    return [];
  }

  const results: RSIResult[] = [];
  const gains: number[] = [];
  const losses: number[] = [];

  // Calculate bar-to-bar price differences
  for (let i = 1; i < data.length; i++) {
    const diff = data[i].close - data[i - 1].close;
    gains.push(diff > 0 ? diff : 0);
    losses.push(diff < 0 ? -diff : 0);
  }

  // Initial SMA seed at index = period (15th candle)
  let avgGain = gains.slice(0, period).reduce((sum, g) => sum + g, 0) / period;
  let avgLoss = losses.slice(0, period).reduce((sum, l) => sum + l, 0) / period;

  const computeRsi = (gain: number, loss: number): number => {
    // Boundary Guard 1: Zero Volatility Flatline
    if (loss === 0 && gain === 0) {
      return 50.0;
    }
    // Boundary Guard 2: Pure Monotonic Uptrend (Zero Loss)
    if (loss === 0) {
      return 100.0;
    }
    // Boundary Guard 3: Pure Monotonic Downtrend (Zero Gain)
    if (gain === 0) {
      return 0.0;
    }
    const rs = gain / loss;
    return 100.0 - (100.0 / (1.0 + rs));
  };

  // Seed value at index = period (e.g. Candle 14)
  results.push({
    time: data[period].time,
    value: computeRsi(avgGain, avgLoss)
  });

  // Subsequent values use Welles Wilder RMA: Avg = (Prior * 13 + Current) / 14
  for (let i = period + 1; i < data.length; i++) {
    const currentGain = gains[i - 1];
    const currentLoss = losses[i - 1];

    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;

    results.push({
      time: data[i].time,
      value: computeRsi(avgGain, avgLoss)
    });
  }

  return results;
}

/**
 * Calculates Moving Average Convergence Divergence (MACD).
 *
 * @param data Array of chronologically ordered OHLCV candles
 * @param fast Fast EMA period (default: 12)
 * @param slow Slow EMA period (default: 26)
 * @param signal Signal line EMA period (default: 9)
 * @returns Array of MACDResult objects aligned to candles where MACD and Signal are both valid
 */
export function calculateMACD(
  data: OHLCV[],
  fast: number = 12,
  slow: number = 26,
  signal: number = 9
): MACDResult[] {
  if (!data || data.length < slow) {
    return [];
  }

  // Require full candle sequence for MACD Line + Signal Line seed
  const requiredCandles = slow + signal - 1; // 26 + 9 - 1 = 34
  if (data.length < requiredCandles) {
    return [];
  }

  const kFast = 2.0 / (fast + 1.0);
  const kSlow = 2.0 / (slow + 1.0);
  const kSignal = 2.0 / (signal + 1.0);

  // 1. Fast EMA (12) - Seeded at index fast - 1 by SMA
  const fastEma: number[] = new Array(data.length);
  let fEma = data.slice(0, fast).reduce((sum, c) => sum + c.close, 0) / fast;
  fastEma[fast - 1] = fEma;
  for (let i = fast; i < data.length; i++) {
    fEma = data[i].close * kFast + fEma * (1.0 - kFast);
    fastEma[i] = fEma;
  }

  // 2. Slow EMA (26) - Seeded at index slow - 1 by SMA
  const slowEma: number[] = new Array(data.length);
  let sEma = data.slice(0, slow).reduce((sum, c) => sum + c.close, 0) / slow;
  slowEma[slow - 1] = sEma;
  for (let i = slow; i < data.length; i++) {
    sEma = data[i].close * kSlow + sEma * (1.0 - kSlow);
    slowEma[i] = sEma;
  }

  // 3. MACD Line (Fast EMA - Slow EMA)
  const macdLine: number[] = new Array(data.length);
  for (let i = slow - 1; i < data.length; i++) {
    macdLine[i] = fastEma[i] - slowEma[i];
  }

  // 4. Signal Line (9-period EMA of MACD Line)
  // Seed index: (slow - 1) + (signal - 1) = 25 + 8 = 33
  const seedIndex = slow + signal - 2;
  const initialMacdSlice = macdLine.slice(slow - 1, seedIndex + 1);
  let currentSignal = initialMacdSlice.reduce((sum, val) => sum + val, 0) / signal;

  const results: MACDResult[] = [];

  // Seed result at index 33
  results.push({
    time: data[seedIndex].time,
    macd: macdLine[seedIndex],
    signal: currentSignal,
    histogram: macdLine[seedIndex] - currentSignal,
    fastEma: fastEma[seedIndex],
    slowEma: slowEma[seedIndex]
  });

  // Subsequent results for index >= 34
  for (let i = seedIndex + 1; i < data.length; i++) {
    currentSignal = macdLine[i] * kSignal + currentSignal * (1.0 - kSignal);
    results.push({
      time: data[i].time,
      macd: macdLine[i],
      signal: currentSignal,
      histogram: macdLine[i] - currentSignal,
      fastEma: fastEma[i],
      slowEma: slowEma[i]
    });
  }

  return results;
}

/**
 * Calculates Bollinger Bands (BB) using Population Standard Deviation.
 *
 * @param data Array of chronologically ordered OHLCV candles
 * @param period Lookback window (default: 20)
 * @param multiplier Standard deviation multiplier (default: 2)
 * @returns Array of BollingerBandsResult objects aligned to candle timestamps where BB is valid
 */
export function calculateBollingerBands(
  data: OHLCV[],
  period: number = 20,
  multiplier: number = 2
): BollingerBandsResult[] {
  if (!data || data.length < period) {
    return [];
  }

  const results: BollingerBandsResult[] = [];

  for (let i = period - 1; i < data.length; i++) {
    const window = data.slice(i - period + 1, i + 1);
    const middle = window.reduce((sum, c) => sum + c.close, 0) / period;

    // Population Variance: Division by N (20), NOT Sample SD (N-1)
    const variance =
      window.reduce((sum, c) => sum + Math.pow(c.close - middle, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    const upper = middle + multiplier * stdDev;
    const lower = middle - multiplier * stdDev;
    const bandSpan = upper - lower;

    // Boundary Guards for zero volatility / constant price
    const bandwidth = middle !== 0 ? (bandSpan / middle) * 100.0 : 0.0;
    const percentB =
      bandSpan === 0 || stdDev < 1e-12
        ? 0.5
        : (data[i].close - lower) / bandSpan;

    results.push({
      time: data[i].time,
      upper,
      middle,
      lower,
      bandwidth,
      percentB
    });
  }

  return results;
}

/**
 * Calculates Volume Weighted Average Price (VWAP).
 *
 * @param data Array of chronologically ordered OHLCV candles
 * @param anchorSession When true, resets cumulative volume and typical price at 00:00:00 UTC day boundaries
 * @returns Array of VWAPResult objects for every candle in the series
 */
export function calculateVWAP(data: OHLCV[], anchorSession: boolean = false): VWAPResult[] {
  if (!data || data.length === 0) {
    return [];
  }

  const results: VWAPResult[] = [];
  let cumVP = 0;
  let cumV = 0;
  let currentSessionDay = -1;

  for (let i = 0; i < data.length; i++) {
    const candle = data[i];

    if (anchorSession) {
      const sessionDay = Math.floor(candle.time / 86400);
      if (i === 0 || sessionDay !== currentSessionDay) {
        cumVP = 0;
        cumV = 0;
        currentSessionDay = sessionDay;
      }
    }

    const tp = (candle.high + candle.low + candle.close) / 3.0;
    const vol = Math.max(0, candle.volume);

    cumVP += tp * vol;
    cumV += vol;

    // Boundary Guard: If cumulative volume is 0, fallback to Typical Price
    const vwapValue = cumV > 0 ? cumVP / cumV : tp;

    results.push({
      time: candle.time,
      value: vwapValue
    });
  }

  return results;
}

