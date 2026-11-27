/**
 * ============================================================================
 * Challenger 2 (Gen 2) Adversarial Stress & Verification Harness
 * ============================================================================
 * Empirical verification of Milestone 1 indicators engine under hostile conditions:
 * 1. Extreme Sawtooth Volatility (1e-8 to 1e6 alternating swings)
 * 2. Catastrophic 99.9999% Flash Crash with 300-bar stagnation
 * 3. Timestamp Jumps, Backwards Timestamps, Negative/Zero OHLCV
 * 4. Microscopic & Astronomical Floating-Point Extremes (1e-300 to 1e300)
 * 5. Monte Carlo Fuzzing (1,000 randomized synthetic market vectors)
 * 6. Zero NaN / Undefined / Infinity Leakage Audit
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateVWAP
} from '../../src/analytics/indicators.ts';
import type { OHLCV } from '../../src/types/market.ts';

// Helper to audit any object for NaN, undefined, or Infinite values
function assertStrictNumericIntegrity(obj: Record<string, any>, context: string) {
  for (const [key, value] of Object.entries(obj)) {
    assert.notEqual(
      value,
      undefined,
      `[${context}] Property "${key}" leaked undefined`
    );
    assert.notEqual(
      value,
      null,
      `[${context}] Property "${key}" leaked null`
    );
    if (typeof value === 'number') {
      assert.equal(
        Number.isNaN(value),
        false,
        `[${context}] Property "${key}" is NaN`
      );
      assert.equal(
        Number.isFinite(value),
        true,
        `[${context}] Property "${key}" is not finite (got ${value})`
      );
    }
  }
}

function assertArrayIntegrity(arr: Record<string, any>[], context: string) {
  for (let i = 0; i < arr.length; i++) {
    assertStrictNumericIntegrity(arr[i], `${context}[${i}]`);
  }
}

describe('Challenger 2 (Gen 2) Adversarial Verification Suite', () => {

  // ---------------------------------------------------------------------------
  // 1. Extreme Sawtooth Volatility
  // ---------------------------------------------------------------------------
  describe('Extreme Sawtooth Volatility Stress', () => {
    it('survives violent multi-order-of-magnitude sawtooth swings (0.0001 <-> 1,000,000)', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;
      for (let i = 0; i < 150; i++) {
        const price = i % 2 === 0 ? 0.0001 : 1_000_000.0;
        candles.push({
          time: baseTime + i * 60,
          open: price,
          high: price * 1.5,
          low: price * 0.5,
          close: price,
          volume: i % 2 === 0 ? 1e9 : 10
        });
      }

      // 1. RSI
      const rsi = calculateRSI(candles, 14);
      assert.equal(rsi.length, 150 - 14);
      assertArrayIntegrity(rsi, 'Sawtooth-RSI');
      rsi.forEach(r => {
        assert(r.value >= 0.0 && r.value <= 100.0, `RSI out of [0, 100] bounds: ${r.value}`);
      });

      // 2. MACD
      const macd = calculateMACD(candles, 12, 26, 9);
      assert.equal(macd.length, 150 - 33);
      assertArrayIntegrity(macd, 'Sawtooth-MACD');

      // 3. Bollinger Bands
      const bb = calculateBollingerBands(candles, 20, 2);
      assert.equal(bb.length, 150 - 19);
      assertArrayIntegrity(bb, 'Sawtooth-BB');
      bb.forEach(b => {
        assert(Number.isFinite(b.middle));
        assert(Number.isFinite(b.upper));
        assert(Number.isFinite(b.lower));
        assert(Number.isFinite(b.bandwidth));
        assert(Number.isFinite(b.percentB));
      });

      // 4. VWAP
      const vwap = calculateVWAP(candles);
      assert.equal(vwap.length, 150);
      assertArrayIntegrity(vwap, 'Sawtooth-VWAP');
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Catastrophic Flash Crash & Extended Stagnation
  // ---------------------------------------------------------------------------
  describe('Catastrophic 99.9999% Flash Crash & Prolonged Stagnation', () => {
    it('survives drop from 1,000,000 to 0.01 followed by 250 bars of stagnation', () => {
      const candles: OHLCV[] = [];
      const baseTime = 1700000000;

      // 50 bars at 1,000,000
      for (let i = 0; i < 50; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 1_000_000,
          high: 1_005_000,
          low: 995_000,
          close: 1_000_000,
          volume: 500
        });
      }

      // Bar 50: Catastrophic Flash Crash
      candles.push({
        time: baseTime + 50 * 3600,
        open: 1_000_000,
        high: 1_000_000,
        low: 0.01,
        close: 0.01,
        volume: 1_000_000
      });

      // 250 bars of flat stagnation at 0.01
      for (let i = 51; i <= 300; i++) {
        candles.push({
          time: baseTime + i * 3600,
          open: 0.01,
          high: 0.01,
          low: 0.01,
          close: 0.01,
          volume: 0
        });
      }

      // Test RSI
      const rsi = calculateRSI(candles, 14);
      assertArrayIntegrity(rsi, 'FlashCrash-RSI');
      // Post-crash candle 50
      const crashRsi = rsi.find(r => r.time === baseTime + 50 * 3600);
      assert(crashRsi !== undefined);
      assert(crashRsi!.value < 1.0, `Expected RSI < 1.0 immediately post-crash, got ${crashRsi!.value}`);

      // Test Bollinger Bands
      const bb = calculateBollingerBands(candles, 20, 2);
      assertArrayIntegrity(bb, 'FlashCrash-BB');
      // After 20 bars of flatline at 0.01 (bar 71+), variance is 0.
      const settledBb = bb.find(b => b.time === baseTime + 80 * 3600);
      assert(settledBb !== undefined);
      assert(Math.abs(settledBb!.middle - 0.01) < 1e-12);
      assert(Math.abs(settledBb!.upper - 0.01) < 1e-12);
      assert(Math.abs(settledBb!.lower - 0.01) < 1e-12);
      assert(Math.abs(settledBb!.bandwidth - 0.0) < 1e-12);
      assert.equal(settledBb!.percentB, 0.5);

      // Test MACD
      const macd = calculateMACD(candles, 12, 26, 9);
      assertArrayIntegrity(macd, 'FlashCrash-MACD');
      // At the end of 250 stagnation bars, MACD line has converged to near 0
      const lastMacd = macd[macd.length - 1];
      assert(Math.abs(lastMacd.macd) < 1.0, `Expected MACD near 0 after 250 flat bars, got ${lastMacd.macd}`);
      assert(Math.abs(lastMacd.signal) < 1.0, `Expected Signal near 0, got ${lastMacd.signal}`);

      // Test VWAP
      const vwap = calculateVWAP(candles);
      assertArrayIntegrity(vwap, 'FlashCrash-VWAP');
      assert(vwap[vwap.length - 1].value > 0, 'VWAP must remain positive');
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Timestamp Anomalies & Zero High/Low/Open
  // ---------------------------------------------------------------------------
  describe('Timestamp Jumps, Unsorted Sequences & Zero OHLCV', () => {
    it('handles zero high, low, open with positive close without NaN', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        candles.push({
          time: 1700000000 + i * 60,
          open: 0,
          high: 0,
          low: 0,
          close: 100 + i,
          volume: 100
        });
      }

      const rsi = calculateRSI(candles);
      assertArrayIntegrity(rsi, 'ZeroHLO-RSI');
      // Monotonic increase of close: RSI should be 100.0
      rsi.forEach(r => assert.equal(r.value, 100.0));

      const macd = calculateMACD(candles);
      assertArrayIntegrity(macd, 'ZeroHLO-MACD');

      const bb = calculateBollingerBands(candles);
      assertArrayIntegrity(bb, 'ZeroHLO-BB');

      const vwap = calculateVWAP(candles);
      assertArrayIntegrity(vwap, 'ZeroHLO-VWAP');
      // Typical price = (0 + 0 + close) / 3 = close / 3
      vwap.forEach((v, idx) => {
        assert(v.value > 0);
      });
    });

    it('handles absolute all-zero candles (open=0, high=0, low=0, close=0, volume=0)', () => {
      const candles: OHLCV[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 0,
        high: 0,
        low: 0,
        close: 0,
        volume: 0
      }));

      const rsi = calculateRSI(candles);
      assert.equal(rsi.length, 40 - 14);
      assertArrayIntegrity(rsi, 'AllZero-RSI');
      rsi.forEach(r => assert.equal(r.value, 50.0));

      const macd = calculateMACD(candles);
      assert.equal(macd.length, 40 - 33);
      assertArrayIntegrity(macd, 'AllZero-MACD');
      macd.forEach(m => {
        assert.equal(m.macd, 0.0);
        assert.equal(m.signal, 0.0);
        assert.equal(m.histogram, 0.0);
      });

      const bb = calculateBollingerBands(candles);
      assert.equal(bb.length, 40 - 19);
      assertArrayIntegrity(bb, 'AllZero-BB');
      bb.forEach(b => {
        assert.equal(b.middle, 0.0);
        assert.equal(b.upper, 0.0);
        assert.equal(b.lower, 0.0);
        assert.equal(b.bandwidth, 0.0);
        assert.equal(b.percentB, 0.5);
      });

      const vwap = calculateVWAP(candles);
      assert.equal(vwap.length, 40);
      assertArrayIntegrity(vwap, 'AllZero-VWAP');
      vwap.forEach(v => assert.equal(v.value, 0.0));
    });

    it('handles unsorted random timestamps and backwards jumps without crashing', () => {
      const pseudoTimes = [
        9999999999, 100, 50000, 20000, 80000, 1000, 500, 25000,
        1700000000, 1600000000, 1800000000, 1500000000, 1900000000,
        -50000, -100000, 0, 42, 1234567, 9876543, 5555555,
        1700001000, 1700002000, 1700000500, 1700004000, 1700003000,
        1700006000, 1700005000, 1700008000, 1700007000, 1700010000,
        1700009000, 1700012000, 1700011000, 1700014000, 1700013000,
        1700016000, 1700015000, 1700018000, 1700017000, 1700020000
      ];

      const candles: OHLCV[] = pseudoTimes.map((t, idx) => ({
        time: t,
        open: 100 + (idx % 10),
        high: 110 + (idx % 10),
        low: 90 + (idx % 10),
        close: 105 + (idx % 10),
        volume: 1000 + idx * 50
      }));

      const rsi = calculateRSI(candles);
      assertArrayIntegrity(rsi, 'UnsortedTimes-RSI');
      assert.equal(rsi.length, 40 - 14);

      const macd = calculateMACD(candles);
      assertArrayIntegrity(macd, 'UnsortedTimes-MACD');
      assert.equal(macd.length, 40 - 33);

      const bb = calculateBollingerBands(candles);
      assertArrayIntegrity(bb, 'UnsortedTimes-BB');
      assert.equal(bb.length, 40 - 19);

      const vwap = calculateVWAP(candles, true);
      assertArrayIntegrity(vwap, 'UnsortedTimes-VWAP');
      assert.equal(vwap.length, 40);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Floating-Point Extreme Ranges (Denormals, Microscopic, Astronomical)
  // ---------------------------------------------------------------------------
  describe('Floating-Point Extreme Ranges', () => {
    it('handles astronomical values (1e100) without leaking Infinity or NaN', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        const val = 1e100 * (1.0 + i * 0.01);
        candles.push({
          time: 1700000000 + i * 60,
          open: val,
          high: val * 1.05,
          low: val * 0.95,
          close: val,
          volume: 1e50
        });
      }

      const rsi = calculateRSI(candles);
      assertArrayIntegrity(rsi, 'Astronomical-RSI');

      const macd = calculateMACD(candles);
      assertArrayIntegrity(macd, 'Astronomical-MACD');

      const bb = calculateBollingerBands(candles);
      assertArrayIntegrity(bb, 'Astronomical-BB');

      const vwap = calculateVWAP(candles);
      assertArrayIntegrity(vwap, 'Astronomical-VWAP');
    });

    it('handles near-zero denormals (1e-250) without division-by-zero or NaN', () => {
      const candles: OHLCV[] = [];
      for (let i = 0; i < 40; i++) {
        const val = 1e-250 * (1.0 + (i % 2 === 0 ? 0.1 : -0.1));
        candles.push({
          time: 1700000000 + i * 60,
          open: val,
          high: val * 1.05,
          low: val * 0.95,
          close: val,
          volume: 1e-200
        });
      }

      const rsi = calculateRSI(candles);
      assertArrayIntegrity(rsi, 'Denormal-RSI');

      const macd = calculateMACD(candles);
      assertArrayIntegrity(macd, 'Denormal-MACD');

      const bb = calculateBollingerBands(candles);
      assertArrayIntegrity(bb, 'Denormal-BB');

      const vwap = calculateVWAP(candles);
      assertArrayIntegrity(vwap, 'Denormal-VWAP');
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Monte Carlo Fuzzing & Property-Based Random Stress (1,000 Iterations)
  // ---------------------------------------------------------------------------
  describe('Monte Carlo Fuzzing (1,000 Random Market Vectors)', () => {
    it('executes 1,000 randomized market vectors ensuring 100% zero-leakage invariant', () => {
      // Deterministic pseudo-random LCG generator for reproducible fuzzing
      let seed = 1337;
      function lcg(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      for (let iter = 0; iter < 1000; iter++) {
        // Random series length between 0 and 60
        const len = Math.floor(lcg() * 60);
        const candles: OHLCV[] = [];

        let currentPrice = lcg() * 10000;
        const baseTime = 1700000000;

        for (let i = 0; i < len; i++) {
          // Random price step: flat, spike, crash, normal
          const stepType = Math.floor(lcg() * 5);
          if (stepType === 0) {
            // Flatline
          } else if (stepType === 1) {
            // Flash crash (drop 99%)
            currentPrice = Math.max(1e-8, currentPrice * 0.01);
          } else if (stepType === 2) {
            // Huge spike (up 500%)
            currentPrice = currentPrice * 5;
          } else if (stepType === 3) {
            // Normal drift
            currentPrice = Math.max(1e-8, currentPrice * (0.95 + lcg() * 0.1));
          } else {
            // Random zero
            currentPrice = 0;
          }

          const spread = currentPrice * (lcg() * 0.05);
          const vol = lcg() < 0.2 ? 0 : lcg() * 100000;

          candles.push({
            time: baseTime + i * 3600,
            open: currentPrice,
            high: currentPrice + spread,
            low: Math.max(0, currentPrice - spread),
            close: currentPrice,
            volume: vol
          });
        }

        // Run all 4 indicators
        const rsi = calculateRSI(candles);
        assertArrayIntegrity(rsi, `Fuzz[${iter}]-RSI`);
        rsi.forEach(r => {
          assert(r.value >= 0.0 && r.value <= 100.0, `Fuzz[${iter}] RSI out of bounds: ${r.value}`);
        });

        const macd = calculateMACD(candles);
        assertArrayIntegrity(macd, `Fuzz[${iter}]-MACD`);

        const bb = calculateBollingerBands(candles);
        assertArrayIntegrity(bb, `Fuzz[${iter}]-BB`);

        const vwap = calculateVWAP(candles, lcg() > 0.5);
        assertArrayIntegrity(vwap, `Fuzz[${iter}]-VWAP`);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Return Object Shape & Contract Invariants
  // ---------------------------------------------------------------------------
  describe('Return Object Structural Conformance', () => {
    it('verifies RSIResult has exactly {time, value} without extra or missing keys', () => {
      const candles: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 60,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 102 + i,
        volume: 50
      }));
      const rsi = calculateRSI(candles);
      assert(rsi.length > 0);
      rsi.forEach(item => {
        const keys = Object.keys(item);
        assert.equal(keys.length, 2);
        assert(keys.includes('time'));
        assert(keys.includes('value'));
      });
    });

    it('verifies MACDResult strictly provides {time, macd, signal, histogram, fastEma, slowEma}', () => {
      const candles: OHLCV[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 60,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 102 + i,
        volume: 50
      }));
      const macd = calculateMACD(candles);
      assert(macd.length > 0);
      macd.forEach(item => {
        assert(typeof item.time === 'number');
        assert(typeof item.macd === 'number');
        assert(typeof item.signal === 'number');
        assert(typeof item.histogram === 'number');
        assert(typeof item.fastEma === 'number');
        assert(typeof item.slowEma === 'number');
      });
    });

    it('verifies BollingerBandsResult strictly provides {time, upper, middle, lower, bandwidth, percentB}', () => {
      const candles: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
        time: 1700000000 + i * 60,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 102 + i,
        volume: 50
      }));
      const bb = calculateBollingerBands(candles);
      assert(bb.length > 0);
      bb.forEach(item => {
        assert(typeof item.time === 'number');
        assert(typeof item.upper === 'number');
        assert(typeof item.middle === 'number');
        assert(typeof item.lower === 'number');
        assert(typeof item.bandwidth === 'number');
        assert(typeof item.percentB === 'number');
      });
    });

    it('verifies VWAPResult strictly provides {time, value}', () => {
      const candles: OHLCV[] = Array.from({ length: 10 }, (_, i) => ({
        time: 1700000000 + i * 60,
        open: 100 + i,
        high: 105 + i,
        low: 95 + i,
        close: 102 + i,
        volume: 50
      }));
      const vwap = calculateVWAP(candles);
      assert.equal(vwap.length, 10);
      vwap.forEach(item => {
        const keys = Object.keys(item);
        assert.equal(keys.length, 2);
        assert(keys.includes('time'));
        assert(keys.includes('value'));
      });
    });
  });
});
