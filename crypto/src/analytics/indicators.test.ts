import { describe, it, expect } from 'vitest';
import {
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateVWAP
} from './indicators';
import type { OHLCV } from '../types/market';

// -----------------------------------------------------------------------------
// Ground-Truth 35-Candle Multi-Phase Test Fixture
// -----------------------------------------------------------------------------
const REFERENCE_35_CANDLES: OHLCV[] = [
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

describe('Technical Indicators Mathematical Engine', () => {
  // ---------------------------------------------------------------------------
  // 1. Relative Strength Index (RSI 14)
  // ---------------------------------------------------------------------------
  describe('calculateRSI', () => {
    it('computes exact initial SMA seed at Candle 14 (value = 63.89)', () => {
      const results = calculateRSI(REFERENCE_35_CANDLES, 14);
      const rsi14 = results.find(r => r.time === 1700050400);
      expect(rsi14).toBeDefined();
      expect(rsi14!.value).toBeCloseTo(63.89, 2);
    });

    it('computes exact values at Candle 19 (57.47) and Candle 25 (52.25)', () => {
      const results = calculateRSI(REFERENCE_35_CANDLES, 14);
      const rsi19 = results.find(r => r.time === 1700068400);
      const rsi25 = results.find(r => r.time === 1700090000);
      expect(rsi19!.value).toBeCloseTo(57.47, 2);
      expect(rsi25!.value).toBeCloseTo(52.25, 2);
    });

    it('computes exact values at Candle 33 (58.53) and Candle 34 (60.54)', () => {
      const results = calculateRSI(REFERENCE_35_CANDLES, 14);
      const rsi33 = results.find(r => r.time === 1700118800);
      const rsi34 = results.find(r => r.time === 1700122400);
      expect(rsi33!.value).toBeCloseTo(58.53, 2);
      expect(rsi34!.value).toBeCloseTo(60.54, 2);
    });

    it('strictly adheres to Welles Wilder RMA smoothing over standard EMA', () => {
      const results = calculateRSI(REFERENCE_35_CANDLES, 14);
      const lastRsi = results[results.length - 1];
      // Ground truth Wilder value is 60.54
      expect(lastRsi.value).toBeCloseTo(60.54, 1);
      // Standard EMA gives ~67.04; assert rejection of EMA
      expect(Math.abs(lastRsi.value - 67.04)).toBeGreaterThan(5.0);
    });

    it('handles boundary conditions: empty array and sub-period array', () => {
      expect(calculateRSI([], 14)).toEqual([]);
      expect(calculateRSI(REFERENCE_35_CANDLES.slice(0, 5), 14)).toEqual([]);
      expect(calculateRSI(REFERENCE_35_CANDLES.slice(0, 14), 14)).toEqual([]);
    });

    it('handles zero volatility (constant price) without NaN, returning 50.0', () => {
      const flatline: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0,
        high: 2000.0,
        low: 2000.0,
        close: 2000.0,
        volume: 100
      }));
      const results = calculateRSI(flatline, 14);
      expect(results.length).toBeGreaterThan(0);
      results.forEach(r => expect(r.value).toBe(50.0));
    });

    it('handles monotonic price advance (zero loss), returning 100.0', () => {
      const uptrend: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0 + i * 10,
        high: 2005.0 + i * 10,
        low: 1995.0 + i * 10,
        close: 2000.0 + i * 10,
        volume: 100
      }));
      const results = calculateRSI(uptrend, 14);
      expect(results.length).toBeGreaterThan(0);
      results.forEach(r => expect(r.value).toBe(100.0));
    });

    it('handles monotonic price decline (zero gain), returning 0.0', () => {
      const downtrend: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0 - i * 10,
        high: 2005.0 - i * 10,
        low: 1995.0 - i * 10,
        close: 2000.0 - i * 10,
        volume: 100
      }));
      const results = calculateRSI(downtrend, 14);
      expect(results.length).toBeGreaterThan(0);
      results.forEach(r => expect(r.value).toBe(0.0));
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Bollinger Bands (BB 20, 2)
  // ---------------------------------------------------------------------------
  describe('calculateBollingerBands', () => {
    it('computes exact initial seed values at Candle 19 (Middle: 2076.75, Upper: 2150.66, Lower: 2002.84)', () => {
      const results = calculateBollingerBands(REFERENCE_35_CANDLES, 20, 2);
      const bb19 = results.find(b => b.time === 1700068400);
      expect(bb19).toBeDefined();
      expect(bb19!.middle).toBeCloseTo(2076.75, 2);
      expect(bb19!.upper).toBeCloseTo(2150.66, 2);
      expect(bb19!.lower).toBeCloseTo(2002.84, 2);
      expect(bb19!.bandwidth).toBeCloseTo(7.12, 2);
      expect(bb19!.percentB).toBeCloseTo(0.7249, 4);
    });

    it('computes exact values at Candle 25, 33, and 34', () => {
      const results = calculateBollingerBands(REFERENCE_35_CANDLES, 20, 2);

      const bb25 = results.find(b => b.time === 1700090000);
      expect(bb25!.middle).toBeCloseTo(2108.75, 2);
      expect(bb25!.upper).toBeCloseTo(2176.49, 2);
      expect(bb25!.lower).toBeCloseTo(2041.01, 2);
      expect(bb25!.percentB).toBeCloseTo(0.4723, 4);

      const bb33 = results.find(b => b.time === 1700118800);
      expect(bb33!.middle).toBeCloseTo(2108.50, 2);
      expect(bb33!.upper).toBeCloseTo(2181.10, 2);
      expect(bb33!.lower).toBeCloseTo(2035.90, 2);
      expect(bb33!.percentB).toBeCloseTo(0.7169, 4);

      const bb34 = results.find(b => b.time === 1700122400);
      expect(bb34!.middle).toBeCloseTo(2109.25, 2);
      expect(bb34!.upper).toBeCloseTo(2183.43, 2);
      expect(bb34!.lower).toBeCloseTo(2035.07, 2);
      expect(bb34!.bandwidth).toBeCloseTo(7.03, 2);
      expect(bb34!.percentB).toBeCloseTo(0.8084, 4);
    });

    it('strictly enforces Population Standard Deviation (N=20) over Sample SD (N-1)', () => {
      const results = calculateBollingerBands(REFERENCE_35_CANDLES, 20, 2);
      const bb34 = results[results.length - 1];

      // Exact Population SD parity with TradingView
      expect(bb34.upper).toBeCloseTo(2183.43, 2);
      expect(bb34.lower).toBeCloseTo(2035.07, 2);

      // Rejects Sample SD expansion (~2185.36 / ~2033.14)
      expect(Math.abs(bb34.upper - 2185.36)).toBeGreaterThan(1.0);
      expect(Math.abs(bb34.lower - 2033.14)).toBeGreaterThan(1.0);
    });

    it('handles boundary conditions: empty array and sub-period array', () => {
      expect(calculateBollingerBands([], 20)).toEqual([]);
      expect(calculateBollingerBands(REFERENCE_35_CANDLES.slice(0, 5), 20)).toEqual([]);
      expect(calculateBollingerBands(REFERENCE_35_CANDLES.slice(0, 19), 20)).toEqual([]);
    });

    it('handles zero volatility (flat price series), setting upper=lower=price, %B=0.5, bandwidth=0.0', () => {
      const flatline: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0,
        high: 2000.0,
        low: 2000.0,
        close: 2000.0,
        volume: 100
      }));
      const results = calculateBollingerBands(flatline, 20, 2);
      expect(results.length).toBeGreaterThan(0);
      results.forEach(b => {
        expect(b.middle).toBe(2000.0);
        expect(b.upper).toBe(2000.0);
        expect(b.lower).toBe(2000.0);
        expect(b.bandwidth).toBe(0.0);
        expect(b.percentB).toBe(0.5);
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Moving Average Convergence Divergence (MACD 12, 26, 9)
  // ---------------------------------------------------------------------------
  describe('calculateMACD', () => {
    it('computes exact initial Signal & Histogram seed at Candle 33', () => {
      const results = calculateMACD(REFERENCE_35_CANDLES, 12, 26, 9);
      const macd33 = results.find(m => m.time === 1700118800);
      expect(macd33).toBeDefined();
      expect(macd33!.macd).toBeCloseTo(10.18, 2);
      expect(macd33!.signal).toBeCloseTo(13.18, 2);
      expect(macd33!.histogram).toBeCloseTo(-2.99, 2);
    });

    it('computes exact MACD values at Candle 34 (MACD: 13.78, Signal: 13.30, Histogram: 0.48)', () => {
      const results = calculateMACD(REFERENCE_35_CANDLES, 12, 26, 9);
      const macd34 = results.find(m => m.time === 1700122400);
      expect(macd34).toBeDefined();
      expect(macd34!.macd).toBeCloseTo(13.78, 2);
      expect(macd34!.signal).toBeCloseTo(13.30, 2);
      expect(macd34!.histogram).toBeCloseTo(0.48, 2);
    });

    it('handles boundary conditions: empty array and sub-period array', () => {
      expect(calculateMACD([], 12, 26, 9)).toEqual([]);
      expect(calculateMACD(REFERENCE_35_CANDLES.slice(0, 10), 12, 26, 9)).toEqual([]);
      expect(calculateMACD(REFERENCE_35_CANDLES.slice(0, 25), 12, 26, 9)).toEqual([]);
    });

    it('handles zero volatility flatline, producing macd=0, signal=0, histogram=0', () => {
      const flatline: OHLCV[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0,
        high: 2000.0,
        low: 2000.0,
        close: 2000.0,
        volume: 100
      }));
      const results = calculateMACD(flatline, 12, 26, 9);
      expect(results.length).toBeGreaterThan(0);
      results.forEach(m => {
        expect(m.macd).toBeCloseTo(0.0, 5);
        expect(m.signal).toBeCloseTo(0.0, 5);
        expect(m.histogram).toBeCloseTo(0.0, 5);
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Volume Weighted Average Price (VWAP)
  // ---------------------------------------------------------------------------
  describe('calculateVWAP', () => {
    it('computes exact Typical Price & cumulative VWAP for initial and key candles', () => {
      const results = calculateVWAP(REFERENCE_35_CANDLES);
      expect(results.length).toBe(REFERENCE_35_CANDLES.length);

      // Candle 0: TP = (2050 + 1980 + 2040) / 3 = 2023.33
      expect(results[0].value).toBeCloseTo(2023.33, 2);

      // Candle 14: 2072.87
      const vwap14 = results.find(v => v.time === 1700050400);
      expect(vwap14!.value).toBeCloseTo(2072.87, 2);

      // Candle 19: 2080.86
      const vwap19 = results.find(v => v.time === 1700068400);
      expect(vwap19!.value).toBeCloseTo(2080.86, 2);

      // Candle 25: 2099.22
      const vwap25 = results.find(v => v.time === 1700090000);
      expect(vwap25!.value).toBeCloseTo(2099.22, 2);

      // Candle 34: 2097.97
      const vwap34 = results[results.length - 1];
      expect(vwap34.value).toBeCloseTo(2097.97, 2);
    });

    it('handles empty input array returning []', () => {
      expect(calculateVWAP([])).toEqual([]);
    });

    it('handles zero volume sequence without generating NaN', () => {
      const zeroVolCandles: OHLCV[] = [
        { time: 1700000000, open: 2000.0, high: 2030.0, low: 1970.0, close: 2000.0, volume: 0 },
        { time: 1700003600, open: 2000.0, high: 2060.0, low: 2000.0, close: 2060.0, volume: 0 }
      ];
      const results = calculateVWAP(zeroVolCandles);
      expect(results.length).toBe(2);
      expect(Number.isNaN(results[0].value)).toBe(false);
      expect(results[0].value).toBeCloseTo(2000.0, 2);
      expect(results[1].value).toBeCloseTo(2040.0, 2);
    });

    it('preserves prior VWAP when mid-stream zero-volume candle occurs', () => {
      const mixedCandles: OHLCV[] = [
        { time: 1700000000, open: 2000.0, high: 2020.0, low: 1980.0, close: 2000.0, volume: 100 },
        { time: 1700003600, open: 2050.0, high: 2080.0, low: 2040.0, close: 2060.0, volume: 0 }
      ];
      const results = calculateVWAP(mixedCandles);
      expect(results[0].value).toBeCloseTo(2000.0, 2);
      // Volume = 0 preserves earlier cumulative ratio
      expect(results[1].value).toBeCloseTo(2000.0, 2);
    });
  });
});
