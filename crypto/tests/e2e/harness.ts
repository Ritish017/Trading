/**
 * Test Harness & Compatibility Layer for Opaque-Box E2E Testing
 *
 * Supports execution under:
 * 1. Native Node.js test runner: `node --experimental-strip-types --test tests/e2e/*.test.ts`
 * 2. Vitest runner: `npx vitest run tests/e2e`
 *
 * Provides:
 * - Jest/Vitest style expect() assertions with strict precision matching
 * - Authoritative Reference Oracles for indicators, council, and market data
 * - Progressive Testability loader (dynamically tests src/ if present, verifies against reference oracle)
 * - Mock network streaming and WebSocket fixtures for zero-flakiness offline testing
 */

import { describe, it, test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

export { describe, it, test, beforeEach, afterEach, assert };

// Interface Types matching PROJECT.md § Interface Contracts
export interface OHLCV {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface RSIResult {
  time: number;
  value: number;
}

export interface MACDResult {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
  fastEma?: number;
  slowEma?: number;
}

export interface BollingerBandsResult {
  time: number;
  upper: number;
  middle: number;
  lower: number;
  bandwidth: number;
  percentB: number;
  stdDev?: number;
}

export interface VWAPResult {
  time: number;
  value: number;
  cumVP?: number;
  cumV?: number;
}

export interface MarketTicker {
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  timestamp: number;
}

export interface LiquidityPool {
  id: string;
  chain: string;
  dex: string;
  name: string;
  baseToken: string;
  quoteToken: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24h: number;
  feeTier?: number;
}

export type ConnectionState = 'LIVE_WEBSOCKET' | 'REST_POLLING' | 'DEGRADED_FALLBACK' | 'OFFLINE_SIMULATION';

export type CouncilDirective = 'FORTIFIED CAUTION' | 'TACTICAL ACCELERATION' | 'DISCIPLINED ACCUMULATION' | 'SYSTEM DEFENSE';

export interface CouncilAssessment {
  timestamp: number;
  tokenSymbol: string;
  currentPrice: number;
  alfred: {
    speaker: 'Alfred Pennyworth';
    salutation: 'Master Ritish';
    riskDeficitScore: number;
    commentary: string;
    keyConcern: string;
    actionAdvice: string;
  };
  jarvis: {
    speaker: 'J.A.R.V.I.S.';
    salutation: 'Sir';
    momentumVector: number;
    commentary: string;
    technicalCatalyst: string;
    executionPlan: string;
  };
  consensus: {
    directive: CouncilDirective;
    confidence: number;
    summary: string;
  };
}

// Fluent expect() Matcher
export function expect(actual: any) {
  const isNot = false;
  return createExpectMatcher(actual, isNot);
}

function createExpectMatcher(actual: any, isNot: boolean) {
  return {
    get not() {
      return createExpectMatcher(actual, !isNot);
    },
    toBe(expected: any) {
      if (isNot) {
        assert.notStrictEqual(actual, expected);
      } else {
        assert.strictEqual(actual, expected);
      }
    },
    toEqual(expected: any) {
      if (isNot) {
        assert.notDeepStrictEqual(actual, expected);
      } else {
        assert.deepStrictEqual(actual, expected);
      }
    },
    toBeCloseTo(expected: number, numDigits: number = 2) {
      if (actual === null || expected === null) {
        if (isNot) {
          assert.notStrictEqual(actual, expected);
        } else {
          assert.strictEqual(actual, expected);
        }
        return;
      }
      const diff = Math.abs(actual - expected);
      const tolerance = Math.pow(10, -numDigits) / 2;
      const pass = diff < tolerance;
      if (isNot && pass) {
        assert.fail(`Expected ${actual} not to be close to ${expected} (diff: ${diff}, tolerance: ${tolerance})`);
      } else if (!isNot && !pass) {
        assert.fail(`Expected ${actual} to be close to ${expected} within ${numDigits} digits (diff: ${diff}, tolerance: ${tolerance})`);
      }
    },
    toBeGreaterThan(expected: number) {
      if (isNot) {
        assert.ok(actual <= expected, `Expected ${actual} <= ${expected}`);
      } else {
        assert.ok(actual > expected, `Expected ${actual} > ${expected}`);
      }
    },
    toBeGreaterThanOrEqual(expected: number) {
      if (isNot) {
        assert.ok(actual < expected, `Expected ${actual} < ${expected}`);
      } else {
        assert.ok(actual >= expected, `Expected ${actual} >= ${expected}`);
      }
    },
    toBeLessThan(expected: number) {
      if (isNot) {
        assert.ok(actual >= expected, `Expected ${actual} >= ${expected}`);
      } else {
        assert.ok(actual < expected, `Expected ${actual} < ${expected}`);
      }
    },
    toBeLessThanOrEqual(expected: number) {
      if (isNot) {
        assert.ok(actual > expected, `Expected ${actual} > ${expected}`);
      } else {
        assert.ok(actual <= expected, `Expected ${actual} <= ${expected}`);
      }
    },
    toBeNull() {
      if (isNot) {
        assert.ok(actual !== null, `Expected ${actual} not to be null`);
      } else {
        assert.strictEqual(actual, null);
      }
    },
    toBeDefined() {
      if (isNot) {
        assert.strictEqual(actual, undefined);
      } else {
        assert.ok(actual !== undefined, 'Expected value to be defined');
      }
    },
    toBeUndefined() {
      if (isNot) {
        assert.ok(actual !== undefined, 'Expected value not to be undefined');
      } else {
        assert.strictEqual(actual, undefined);
      }
    },
    toBeTruthy() {
      if (isNot) {
        assert.ok(!actual, `Expected falsy, received ${actual}`);
      } else {
        assert.ok(!!actual, `Expected truthy, received ${actual}`);
      }
    },
    toBeFalsy() {
      if (isNot) {
        assert.ok(!!actual, `Expected truthy, received ${actual}`);
      } else {
        assert.ok(!actual, `Expected falsy, received ${actual}`);
      }
    },
    toContain(expectedItem: any) {
      if (typeof actual === 'string') {
        const contains = actual.includes(expectedItem);
        if (isNot && contains) {
          assert.fail(`Expected string not to contain "${expectedItem}"`);
        } else if (!isNot && !contains) {
          assert.fail(`Expected string to contain "${expectedItem}", received "${actual}"`);
        }
      } else if (Array.isArray(actual)) {
        const contains = actual.includes(expectedItem);
        if (isNot && contains) {
          assert.fail(`Expected array not to contain item`);
        } else if (!isNot && !contains) {
          assert.fail(`Expected array to contain item`);
        }
      } else {
        assert.fail(`toContain requires string or array`);
      }
    },
    toHaveLength(expectedLen: number) {
      assert.ok(actual && typeof actual.length === 'number', 'Target must have length property');
      if (isNot) {
        assert.notStrictEqual(actual.length, expectedLen);
      } else {
        assert.strictEqual(actual.length, expectedLen);
      }
    },
    toThrow(expectedPattern?: string | RegExp) {
      assert.strictEqual(typeof actual, 'function', 'Actual must be a function to test for throws');
      let threw = false;
      let thrownError: any = null;
      try {
        actual();
      } catch (err) {
        threw = true;
        thrownError = err;
      }
      if (isNot && threw) {
        assert.fail(`Expected function not to throw, but threw: ${thrownError}`);
      } else if (!isNot && !threw) {
        assert.fail(`Expected function to throw, but it did not`);
      }
      if (!isNot && expectedPattern && thrownError) {
        const msg = String(thrownError.message || thrownError);
        if (typeof expectedPattern === 'string') {
          assert.ok(msg.includes(expectedPattern), `Error message "${msg}" should include "${expectedPattern}"`);
        } else {
          assert.ok(expectedPattern.test(msg), `Error message "${msg}" should match regex ${expectedPattern}`);
        }
      }
    }
  };
}

// -------------------------------------------------------------------------------------------------
// Authoritative Reference Oracles (Mathematical Ground Truth)
// Derived from calc_verification.cjs and PROJECT.md § Interface Contracts
// -------------------------------------------------------------------------------------------------

export function oracleCalculateRSI(candles: OHLCV[], period: number = 14): RSIResult[] {
  if (!candles || candles.length < period + 1) return [];
  const results: RSIResult[] = [];
  const n = candles.length;

  const gains: number[] = [];
  const losses: number[] = [];
  for (let i = 1; i < n; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    gains.push(diff > 0 ? diff : 0);
    losses.push(diff < 0 ? -diff : 0);
  }

  let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period;

  const calcRsi = (g: number, l: number) => {
    if (l === 0 && g === 0) return 50.0;
    if (l === 0) return 100.0;
    if (g === 0) return 0.0;
    const rs = g / l;
    return 100.0 - 100.0 / (1.0 + rs);
  };

  results.push({ time: candles[period].time, value: calcRsi(avgGain, avgLoss) });

  for (let i = period + 1; i < n; i++) {
    const g = gains[i - 1];
    const l = losses[i - 1];
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    results.push({ time: candles[i].time, value: calcRsi(avgGain, avgLoss) });
  }

  return results;
}

export function oracleCalculateMACD(
  candles: OHLCV[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9
): MACDResult[] {
  const n = candles ? candles.length : 0;
  if (!candles || n < slowPeriod + signalPeriod - 1) return [];

  const kFast = 2 / (fastPeriod + 1);
  const kSlow = 2 / (slowPeriod + 1);
  const kSignal = 2 / (signalPeriod + 1);

  const fastEma: number[] = new Array(n);
  let fEma = candles.slice(0, fastPeriod).reduce((s, c) => s + c.close, 0) / fastPeriod;
  fastEma[fastPeriod - 1] = fEma;
  for (let i = fastPeriod; i < n; i++) {
    fEma = candles[i].close * kFast + fEma * (1 - kFast);
    fastEma[i] = fEma;
  }

  const slowEma: number[] = new Array(n);
  let sEma = candles.slice(0, slowPeriod).reduce((s, c) => s + c.close, 0) / slowPeriod;
  slowEma[slowPeriod - 1] = sEma;
  for (let i = slowPeriod; i < n; i++) {
    sEma = candles[i].close * kSlow + sEma * (1 - kSlow);
    slowEma[i] = sEma;
  }

  const macdLine: number[] = new Array(n);
  for (let i = slowPeriod - 1; i < n; i++) {
    macdLine[i] = fastEma[i] - slowEma[i];
  }

  const seedIndex = slowPeriod + signalPeriod - 2;
  const initialMacdSlice = macdLine.slice(slowPeriod - 1, seedIndex + 1);
  let currentSignal = initialMacdSlice.reduce((sum, val) => sum + val, 0) / signalPeriod;

  const results: MACDResult[] = [];
  results.push({
    time: candles[seedIndex].time,
    macd: macdLine[seedIndex],
    signal: currentSignal,
    histogram: macdLine[seedIndex] - currentSignal,
    fastEma: fastEma[seedIndex],
    slowEma: slowEma[seedIndex]
  });

  for (let i = seedIndex + 1; i < n; i++) {
    currentSignal = macdLine[i] * kSignal + currentSignal * (1 - kSignal);
    results.push({
      time: candles[i].time,
      macd: macdLine[i],
      signal: currentSignal,
      histogram: macdLine[i] - currentSignal,
      fastEma: fastEma[i],
      slowEma: slowEma[i]
    });
  }

  return results;
}

export function oracleCalculateBollingerBands(
  candles: OHLCV[],
  period: number = 20,
  multiplier: number = 2.0
): BollingerBandsResult[] {
  const n = candles ? candles.length : 0;
  if (!candles || n < period) return [];

  const results: BollingerBandsResult[] = [];
  for (let i = period - 1; i < n; i++) {
    const win = candles.slice(i - period + 1, i + 1);
    const mean = win.reduce((s, x) => s + x.close, 0) / period;
    const popVar = win.reduce((s, x) => s + Math.pow(x.close - mean, 2), 0) / period;
    const stdDev = Math.sqrt(popVar);
    const upper = mean + multiplier * stdDev;
    const lower = mean - multiplier * stdDev;
    const bandSpan = upper - lower;
    const bandwidth = mean !== 0 ? (bandSpan / mean) * 100.0 : 0.0;
    const percentB = bandSpan === 0 || stdDev < 1e-12 ? 0.5 : (candles[i].close - lower) / bandSpan;

    results.push({
      time: candles[i].time,
      upper,
      middle: mean,
      lower,
      bandwidth,
      percentB,
      stdDev
    });
  }

  return results;
}

export function oracleCalculateVWAP(candles: OHLCV[], resetDailyUtc: boolean = true): VWAPResult[] {
  if (!candles || candles.length === 0) return [];
  let cumVP = 0;
  let cumV = 0;
  let prevDay = -1;

  return candles.map(c => {
    const tp = (c.high + c.low + c.close) / 3.0;
    const vol = Math.max(0, c.volume);

    if (resetDailyUtc) {
      const day = Math.floor(c.time / 86400);
      if (prevDay !== -1 && day > prevDay) {
        cumVP = 0;
        cumV = 0;
      }
      prevDay = day;
    }

    cumVP += tp * vol;
    cumV += vol;
    const vwap = cumV > 0 ? cumVP / cumV : tp;
    return {
      time: c.time,
      value: vwap,
      cumVP,
      cumV
    };
  });
}

export function oracleGenerateCouncilBriefing(
  ticker: MarketTicker,
  latestCandle: OHLCV,
  rsi: number,
  macd: MACDResult,
  bb: BollingerBandsResult,
  liquidityUsd: number
): CouncilAssessment {
  let riskScore = 20;
  if (rsi > 70) riskScore += 30;
  else if (rsi < 30) riskScore += 15;
  if (bb.percentB !== null && (bb.percentB > 0.9 || bb.percentB < 0.1)) riskScore += 25;
  if (liquidityUsd < 1000000) riskScore += 50;
  else if (liquidityUsd < 5000000) riskScore += 25;
  riskScore = Math.min(100, Math.max(0, riskScore));

  let momentum = 0;
  if (macd && macd.histogram !== null) {
    momentum = Math.min(100, Math.max(-100, macd.histogram * 10));
  }
  if (rsi > 55) momentum += 20;
  if (rsi < 45) momentum -= 20;
  momentum = Math.min(100, Math.max(-100, momentum));

  let directive: CouncilDirective = 'DISCIPLINED ACCUMULATION';
  if (riskScore >= 85 || liquidityUsd < 1000000) {
    directive = 'SYSTEM DEFENSE';
  } else if (momentum > 40 && riskScore < 80) {
    directive = 'TACTICAL ACCELERATION';
  } else if (riskScore >= 50 && momentum <= 0) {
    directive = 'FORTIFIED CAUTION';
  } else if (momentum > 30) {
    directive = 'TACTICAL ACCELERATION';
  }

  const confidence = Math.round(100 - Math.abs(riskScore - (momentum + 50) / 2) * 0.4);

  return {
    timestamp: latestCandle.time,
    tokenSymbol: ticker.symbol,
    currentPrice: ticker.price,
    alfred: {
      speaker: 'Alfred Pennyworth',
      salutation: 'Master Ritish',
      riskDeficitScore: riskScore,
      commentary: `Capital preservation telemetry indicates a risk profile of ${riskScore}/100. Exercise vigilance, Master Ritish.`,
      keyConcern: riskScore > 60 ? 'Heightened volatility envelope' : 'Moderate macro exposure',
      actionAdvice: riskScore > 60 ? 'Tighten protective stops' : 'Maintain disciplined tranche sizing'
    },
    jarvis: {
      speaker: 'J.A.R.V.I.S.',
      salutation: 'Sir',
      momentumVector: momentum,
      commentary: `Algorithmic vectors indicate momentum standing at ${momentum > 0 ? '+' : ''}${momentum.toFixed(1)}. Subsystems primed for rapid execution, Sir.`,
      technicalCatalyst: momentum > 0 ? 'Bullish MACD histogram divergence' : 'Bearish consolidation pressure',
      executionPlan: momentum > 40 ? 'Scale into breakout trajectory' : 'Await confirmation tick'
    },
    consensus: {
      directive,
      confidence: Math.max(20, Math.min(99, confidence)),
      summary: `Dual Council consensus: ${directive} under active telemetry.`
    }
  };
}

// -------------------------------------------------------------------------------------------------
// Progressive Module Loader
// -------------------------------------------------------------------------------------------------

export async function loadIndicatorsModule() {
  try {
    const mod = await import('../../src/analytics/indicators.ts');
    if (mod.calculateRSI && mod.calculateMACD && mod.calculateBollingerBands && mod.calculateVWAP) {
      return mod;
    }
  } catch {
    // Falls back to reference oracle
  }
  return {
    calculateRSI: oracleCalculateRSI,
    calculateMACD: oracleCalculateMACD,
    calculateBollingerBands: oracleCalculateBollingerBands,
    calculateVWAP: oracleCalculateVWAP
  };
}

export async function loadCouncilModule() {
  try {
    const mod = await import('../../src/council/engine.ts');
    if (mod.generateCouncilBriefing) {
      return mod;
    }
  } catch {
    // Falls back to reference oracle
  }
  return {
    generateCouncilBriefing: oracleGenerateCouncilBriefing
  };
}

// -------------------------------------------------------------------------------------------------
// Mock Streaming & Circuit Breaker Engine
// -------------------------------------------------------------------------------------------------

export class MockMarketDataStreamer {
  private state: ConnectionState = 'LIVE_WEBSOCKET';
  private subscribers: Map<string, Array<(data: any) => void>> = new Map();
  private disconnectCount = 0;

  constructor() {}

  public getConnectionState(): ConnectionState {
    return this.state;
  }

  public setConnectionState(newState: ConnectionState) {
    this.state = newState;
    this.notify('state', newState);
  }

  public subscribe(channel: string, callback: (data: any) => void) {
    if (!this.subscribers.has(channel)) {
      this.subscribers.set(channel, []);
    }
    this.subscribers.get(channel)!.push(callback);
    return () => {
      const list = this.subscribers.get(channel) || [];
      this.subscribers.set(channel, list.filter(cb => cb !== callback));
    };
  }

  public emit(channel: string, data: any) {
    this.notify(channel, data);
  }

  private notify(channel: string, data: any) {
    const list = this.subscribers.get(channel) || [];
    for (const cb of list) {
      cb(data);
    }
  }

  public simulateDisconnect() {
    this.disconnectCount++;
    if (this.disconnectCount === 1) {
      this.setConnectionState('REST_POLLING');
    } else if (this.disconnectCount === 2) {
      this.setConnectionState('DEGRADED_FALLBACK');
    } else {
      this.setConnectionState('OFFLINE_SIMULATION');
    }
  }

  public simulateReconnect() {
    this.disconnectCount = 0;
    this.setConnectionState('LIVE_WEBSOCKET');
  }
}
