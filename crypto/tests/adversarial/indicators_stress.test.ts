import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateVWAP
} from '../../src/analytics/indicators.ts';
import type { OHLCV } from '../../src/types/market.ts';

// Helper to audit any object for NaN or undefined leakage
function assertNoLeakage(obj: Record<string, any>, context: string) {
  for (const [key, value] of Object.entries(obj)) {
    assert.notEqual(
      value,
      undefined,
      `[${context}] Property "${key}" is undefined`
    );
    if (typeof value === 'number') {
      assert.equal(
        Number.isNaN(value),
        false,
        `[${context}] Property "${key}" is NaN`
      );
    }
  }
}

function assertArrayNoLeakage(arr: Record<string, any>[], context: string) {
  arr.forEach((item, idx) => {
    assertNoLeakage(item, `${context}[${idx}]`);
  });
}

describe('Adversarial Stress Test Suite: Milestone 1 Indicators Engine', () => {
  // =========================================================================
  // 1. Alternating Sawtooth Volatility
  // =========================================================================
  describe('Sawtooth Volatility Stress', () => {
    it('handles alternating +100% / -50% price oscillation over 100 cycles (200 bars)', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;
      for (let i = 0; i < 200; i++) {
        const price = i % 2 === 0 ? 100.0 : 200.0;
        candles.push({
          time: baseTime + i * 3600,
          open: price,
          high: price + 10,
          low: price - 10,
          close: price,
          volume: 1000
        });
      }

      // 1. RSI
      const rsiResults = calculateRSI(candles, 14);
      assert.equal(rsiResults.length, 200 - 14);
      assertArrayNoLeakage(rsiResults, 'Sawtooth-RSI');
      rsiResults.forEach(r => {
        assert(r.value >= 0 && r.value <= 100, `RSI out of bounds: ${r.value}`);
      });
      // In 2-bar alternating cycle with equal magnitude diff (+100, -100), RSI converges to 50
      const lastRsi = rsiResults[rsiResults.length - 1];
      assert(Math.abs(lastRsi.value - 50.0) < 5.0, `Expected RSI near 50, got ${lastRsi.value}`);

      // 2. MACD
      const macdResults = calculateMACD(candles, 12, 26, 9);
      assert.equal(macdResults.length, 200 - 33);
      assertArrayNoLeakage(macdResults, 'Sawtooth-MACD');
      // MACD should oscillate symmetrically around 0 without exploding
      const lastMacd = macdResults[macdResults.length - 1];
      assert(Math.abs(lastMacd.macd) < 20, `MACD line exploded: ${lastMacd.macd}`);
      assert(Math.abs(lastMacd.signal) < 20, `Signal line exploded: ${lastMacd.signal}`);

      // 3. Bollinger Bands
      const bbResults = calculateBollingerBands(candles, 20, 2);
      assert.equal(bbResults.length, 200 - 19);
      assertArrayNoLeakage(bbResults, 'Sawtooth-BB');
      bbResults.forEach(b => {
        assert.equal(b.middle, 150.0, `Middle band should be 150 for 50/50 mix, got ${b.middle}`);
        assert(b.upper > b.middle, `Upper band must be > middle`);
        assert(b.lower < b.middle, `Lower band must be < middle`);
        assert(b.bandwidth > 0, `Bandwidth must be positive`);
        assert(b.percentB >= 0 && b.percentB <= 1, `%B should be within [0,1], got ${b.percentB}`);
      });

      // 4. VWAP
      const vwapResults = calculateVWAP(candles);
      assert.equal(vwapResults.length, 200);
      assertArrayNoLeakage(vwapResults, 'Sawtooth-VWAP');
      const lastVwap = vwapResults[vwapResults.length - 1];
      assert(Math.abs(lastVwap.value - 150.0) < 5.0, `VWAP should converge near 150, got ${lastVwap.value}`);
    });

    it('handles extreme asymmetric sawtooth (+300% / -75%) over 100 bars', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;
      for (let i = 0; i < 100; i++) {
        const price = i % 2 === 0 ? 100.0 : 400.0;
        candles.push({
          time: baseTime + i * 3600,
          open: price,
          high: price + 20,
          low: price - 20,
          close: price,
          volume: 500
        });
      }

      const rsiResults = calculateRSI(candles, 14);
      assertArrayNoLeakage(rsiResults, 'AsymSawtooth-RSI');

      const macdResults = calculateMACD(candles);
      assertArrayNoLeakage(macdResults, 'AsymSawtooth-MACD');

      const bbResults = calculateBollingerBands(candles);
      assertArrayNoLeakage(bbResults, 'AsymSawtooth-BB');

      const vwapResults = calculateVWAP(candles);
      assertArrayNoLeakage(vwapResults, 'AsymSawtooth-VWAP');
    });
  });

  // =========================================================================
  // 2. Sudden Flash Crashes and Prolonged Stagnation
  // =========================================================================
  describe('Flash Crash and Stagnation Stress', () => {
    it('handles 99.9% flash crash in 1 bar followed by 60 bars of flat stagnation', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;

      // 40 bars at 10,000
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 10000.0,
          high: 10050.0,
          low: 9950.0,
          close: 10000.0,
          volume: 1000
        });
      }

      // Bar 40: Flash crash to 10.0 (99.9% collapse)
      candles.push({
        time: baseTime + 40 * 3600,
        open: 10000.0,
        high: 10000.0,
        low: 10.0,
        close: 10.0,
        volume: 50000
      });

      // 180 bars of stagnation at 10.0 to allow Slow EMA (k=2/27) to fully decay
      for (let i = 41; i <= 220; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 10.0,
          high: 10.0,
          low: 10.0,
          close: 10.0,
          volume: 100
        });
      }

      // Test RSI
      const rsi = calculateRSI(candles, 14);
      assertArrayNoLeakage(rsi, 'FlashCrash-RSI');
      // Post-crash RSI at bar 40 should be very low
      const crashRsi = rsi.find(r => r.time === baseTime + 40 * 3600);
      assert(crashRsi !== undefined);
      assert(crashRsi!.value < 10.0, `Expected RSI near 0 after 99.9% crash, got ${crashRsi!.value}`);

      // Test Bollinger Bands
      const bb = calculateBollingerBands(candles, 20, 2);
      assertArrayNoLeakage(bb, 'FlashCrash-BB');
      // After 20 bars of flatline at 10.0 (bar 61 onwards), variance is 0. Guard should engage!
      const settledBb = bb.find(b => b.time === baseTime + 70 * 3600);
      assert(settledBb !== undefined);
      assert.equal(settledBb!.middle, 10.0);
      assert.equal(settledBb!.upper, 10.0);
      assert.equal(settledBb!.lower, 10.0);
      assert.equal(settledBb!.bandwidth, 0.0);
      assert.equal(settledBb!.percentB, 0.5);

      // Test MACD
      const macd = calculateMACD(candles, 12, 26, 9);
      assertArrayNoLeakage(macd, 'FlashCrash-MACD');
      // After 180 bars of stagnation, Slow EMA has decayed (25/27)^180 ~ 1.3e-6, so MACD line converges to < 1.0
      const lateMacd = macd[macd.length - 1];
      assert(Math.abs(lateMacd.macd) < 1.0, `MACD should decay to ~0, got ${lateMacd.macd}`);

      // Test VWAP
      const vwap = calculateVWAP(candles);
      assertArrayNoLeakage(vwap, 'FlashCrash-VWAP');
      assert(vwap[vwap.length - 1].value > 0, 'VWAP must be positive');
    });

    it('handles flash crash to absolute 0.0 followed by 30 zero bars', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;

      for (let i = 0; i < 35; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 100.0,
          high: 105.0,
          low: 95.0,
          close: 100.0,
          volume: 100
        });
      }

      for (let i = 35; i < 70; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 0.0,
          high: 0.0,
          low: 0.0,
          close: 0.0,
          volume: 0
        });
      }

      const rsi = calculateRSI(candles, 14);
      assertArrayNoLeakage(rsi, 'ZeroCrash-RSI');

      const bb = calculateBollingerBands(candles, 20, 2);
      assertArrayNoLeakage(bb, 'ZeroCrash-BB');
      const allZeroBb = bb[bb.length - 1];
      assert.equal(allZeroBb.middle, 0.0);
      assert.equal(allZeroBb.bandwidth, 0.0);
      assert.equal(allZeroBb.percentB, 0.5);

      const macd = calculateMACD(candles);
      assertArrayNoLeakage(macd, 'ZeroCrash-MACD');

      const vwap = calculateVWAP(candles);
      assertArrayNoLeakage(vwap, 'ZeroCrash-VWAP');
    });
  });

  // =========================================================================
  // 3. Timestamp Anomalies & Chronological Quirks
  // =========================================================================
  describe('Timestamp Anomalies', () => {
    it('handles identical timestamps (leap seconds) across consecutive bars', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        // Repeated timestamp for bars 10 and 11
        const t = i === 11 ? 1700000000 + 10 * 3600 : 1700000000 + i * 3600;
        candles.push({
          time: t,
          open: 100 + i,
          high: 105 + i,
          low: 95 + i,
          close: 102 + i,
          volume: 200
        });
      }

      assertArrayNoLeakage(calculateRSI(candles), 'LeapSecond-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'LeapSecond-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'LeapSecond-BB');
      assertArrayNoLeakage(calculateVWAP(candles, true), 'LeapSecond-VWAP');
    });

    it('handles multi-year timestamp jumps (10 years gap between bars)', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;
      for (let i = 0; i < 40; i++) {
        // Massive 10-year jump at bar 20
        const t = i < 20 ? baseTime + i * 3600 : baseTime + 315360000 + i * 3600;
        candles.push({
          time: t,
          open: 2000,
          high: 2050,
          low: 1950,
          close: 2010,
          volume: 500
        });
      }

      assertArrayNoLeakage(calculateRSI(candles), 'TimeJump-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'TimeJump-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'TimeJump-BB');
      assertArrayNoLeakage(calculateVWAP(candles, true), 'TimeJump-VWAP');
    });

    it('handles pre-1970 negative Unix timestamps', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: -1000000 + i * 3600,
          open: 50 + i,
          high: 55 + i,
          low: 45 + i,
          close: 52 + i,
          volume: 100
        });
      }

      assertArrayNoLeakage(calculateRSI(candles), 'NegativeTime-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'NegativeTime-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'NegativeTime-BB');
      assertArrayNoLeakage(calculateVWAP(candles, true), 'NegativeTime-VWAP');
    });

    it('handles unsorted out-of-order timestamps without crashing or throwing', () => {
      const candles: OHLCV[] = [];
      const times = [
        1700005000, 1700001000, 1700009000, 1700002000, 1700008000,
        1700003000, 1700007000, 1700004000, 1700006000, 1700010000,
        1700015000, 1700011000, 1700019000, 1700012000, 1700018000,
        1700013000, 1700017000, 1700014000, 1700016000, 1700020000,
        1700025000, 1700021000, 1700029000, 1700022000, 1700028000,
        1700023000, 1700027000, 1700024000, 1700026000, 1700030000,
        1700035000, 1700031000, 1700039000, 1700032000, 1700038000,
        1700033000, 1700037000, 1700034000, 1700036000, 1700040000
      ];
      times.forEach((t, i) => {
        candles.push({
          time: t,
          open: 100 + i,
          high: 110 + i,
          low: 90 + i,
          close: 105 + i,
          volume: 250
        });
      });

      assertArrayNoLeakage(calculateRSI(candles), 'Unsorted-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'Unsorted-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'Unsorted-BB');
      assertArrayNoLeakage(calculateVWAP(candles, true), 'Unsorted-VWAP');
    });
  });

  // =========================================================================
  // 4. Price & Volume Boundaries
  // =========================================================================
  describe('Price and Volume Boundary Conditions', () => {
    it('handles negative price contracts (e.g., negative oil futures anomaly)', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        // Prices oscillating between -40.0 and -20.0
        const p = -30.0 + (i % 2 === 0 ? 10.0 : -10.0);
        candles.push({
          time: 1700000000 + i * 3600,
          open: p,
          high: p + 5,
          low: p - 5,
          close: p,
          volume: 100
        });
      }

      assertArrayNoLeakage(calculateRSI(candles), 'NegativePrice-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'NegativePrice-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'NegativePrice-BB');
      assertArrayNoLeakage(calculateVWAP(candles), 'NegativePrice-VWAP');
    });

    it('handles inverted candles (high < low) without crashing or NaN', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: 1700000000 + i * 3600,
          open: 100,
          high: 80, // Inverted High < Low
          low: 120,
          close: 105,
          volume: 100
        });
      }

      assertArrayNoLeakage(calculateRSI(candles), 'Inverted-RSI');
      assertArrayNoLeakage(calculateMACD(candles), 'Inverted-MACD');
      assertArrayNoLeakage(calculateBollingerBands(candles), 'Inverted-BB');
      assertArrayNoLeakage(calculateVWAP(candles), 'Inverted-VWAP');
    });

    it('handles all-zero volume sequence across 40 candles', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: 1700000000 + i * 3600,
          open: 100 + i,
          high: 105 + i,
          low: 95 + i,
          close: 102 + i,
          volume: 0 // Zero volume
        });
      }

      const vwap = calculateVWAP(candles);
      assertArrayNoLeakage(vwap, 'ZeroVolume-VWAP');
      // Fallback ensures Typical Price is returned
      vwap.forEach((v, idx) => {
        const tp = (candles[idx].high + candles[idx].low + candles[idx].close) / 3.0;
        assert.equal(v.value, tp);
      });
    });

    it('handles gigantic numbers (1e18) without overflow to Infinity', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: 1700000000 + i * 3600,
          open: 1e15 + i * 1e13,
          high: 1e15 + (i + 1) * 1e13,
          low: 1e15 + (i - 1) * 1e13,
          close: 1e15 + i * 1e13,
          volume: 1e12
        });
      }

      const rsi = calculateRSI(candles);
      assertArrayNoLeakage(rsi, 'Gigantic-RSI');
      rsi.forEach(r => assert(Number.isFinite(r.value), 'RSI must be finite'));

      const macd = calculateMACD(candles);
      assertArrayNoLeakage(macd, 'Gigantic-MACD');

      const bb = calculateBollingerBands(candles);
      assertArrayNoLeakage(bb, 'Gigantic-BB');

      const vwap = calculateVWAP(candles);
      assertArrayNoLeakage(vwap, 'Gigantic-VWAP');
    });

    it('audits microscopic sub-satoshi prices (1e-14 range) and percentB threshold', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        // Price alternates between 1e-14 and 2e-14 (100% price swings!)
        const p = i % 2 === 0 ? 1e-14 : 2e-14;
        candles.push({
          time: 1700000000 + i * 3600,
          open: p,
          high: p * 1.1,
          low: p * 0.9,
          close: p,
          volume: 1e9
        });
      }

      const rsi = calculateRSI(candles);
      assertArrayNoLeakage(rsi, 'Microscopic-RSI');

      const macd = calculateMACD(candles);
      assertArrayNoLeakage(macd, 'Microscopic-MACD');

      const bb = calculateBollingerBands(candles);
      assertArrayNoLeakage(bb, 'Microscopic-BB');
      // Check behavior of stdDev < 1e-12 guard
      // Note: Because stdDev is ~5e-15 (< 1e-12), percentB defaults to 0.5
      bb.forEach(b => {
        assert(Number.isFinite(b.upper));
        assert(Number.isFinite(b.lower));
        assert(Number.isFinite(b.middle));
        assert(Number.isFinite(b.percentB));
        assert(Number.isFinite(b.bandwidth));
      });

      const vwap = calculateVWAP(candles);
      assertArrayNoLeakage(vwap, 'Microscopic-VWAP');
    });
  });

  // =========================================================================
  // 5. Degenerate Inputs & Parameter Extremes
  // =========================================================================
  describe('Degenerate Inputs and Parameter Extremes', () => {
    it('handles empty arrays safely', () => {
      assert.deepEqual(calculateRSI([]), []);
      assert.deepEqual(calculateMACD([]), []);
      assert.deepEqual(calculateBollingerBands([]), []);
      assert.deepEqual(calculateVWAP([]), []);
    });

    it('handles single-candle arrays safely', () => {
      const single: OHLCV[] = [
        { time: 1700000000, open: 100, high: 110, low: 90, close: 105, volume: 50 }
      ];
      assert.deepEqual(calculateRSI(single), []);
      assert.deepEqual(calculateMACD(single), []);
      assert.deepEqual(calculateBollingerBands(single), []);
      const vwap = calculateVWAP(single);
      assert.equal(vwap.length, 1);
      assert(Math.abs(vwap[0].value - (110 + 90 + 105) / 3) < 1e-10);
    });

    it('audits parameter edge cases (e.g. period=0, fast>=slow)', () => {
      const candles: OHLCV[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 100 + i,
        volume: 100
      }));

      // Inverted MACD parameters (fast=26, slow=12)
      // When inverted, does it crash, return [], or compute?
      try {
        const invMacd = calculateMACD(candles, 26, 12, 9);
        // If it returns results, check if any property is NaN
        invMacd.forEach((res, i) => {
          assertNoLeakage(res, `Inverted-MACD[${i}]`);
        });
      } catch (err: any) {
        // An exception is acceptable as long as it does not silently return NaNs
        assert(err instanceof Error);
      }
    });
  });
});
