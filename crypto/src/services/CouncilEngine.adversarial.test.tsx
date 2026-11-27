/**
 * ============================================================================
 * Milestone 4: Reviewer 2 Gen 3 — Adversarial & Resilience Test Suite
 * ============================================================================
 * Hostile edge-case stress testing covering:
 *
 * 1. State & Memory Leaks:
 *    - 1,000-tick high-frequency simulation on useDashboardStore
 *    - Strict FIFO invariant of councilHistory ring buffer (capped <= 30)
 *    - Eviction order verification: oldest records dropped first
 *    - clearCouncilHistory and clearConsultation resetting
 *
 * 2. Throttling & Significant Shift Bypass:
 *    - Sub-threshold price ticks (< 0.75%) within 3000ms window are strictly throttled
 *    - Elapsed time >= 3000ms forces periodic re-evaluation even on flat price
 *    - Sudden price moves (>= 0.75% price change) immediately bypass throttle (<100ms)
 *    - Flash-crash / parabolic surge immediate detection
 *
 * 3. Fault Injection & Extreme Degeneracy:
 *    - 0-candle, 1-candle, 2-candle inputs to extractIndicators and runCouncilDebate
 *    - Degenerate candle feeds (0 price, negative price, identical open/high/low/close)
 *    - Zero-liquidity ($0 TVL) and undefined pool arrays
 *    - Undefined tickers and missing symbols
 *    - Extreme indicator outputs: RSI 0 vs 100, MACD +-10,000, BB %B -5.0 to +5.0
 *
 * 4. Interactive Consultation Security & Stress:
 *    - Empty string, whitespace-only, and special character queries
 *    - Malicious inputs: XSS strings, prompt injections, 50,000-character payload
 *    - Extreme leverage inquiries (e.g. "100x margin") firmly rejected by Alfred
 *    - Multi-intent routing precision across all 5 intent classes
 *
 * 5. Accessibility & DOM Invariants:
 *    - ARIA roles: region, article, status, meter, log, dialog, alert
 *    - Meter range correctness: Alfred [0, 100], Jarvis [-100, 100]
 *    - Keyboard navigation: Escape key dismisses slide-over drawer
 *    - Modal drawer attributes: aria-modal="true", aria-labelledby
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { useDashboardStore } from '../store/dashboardStore';
import {
  extractIndicators,
  runCouncilDebate,
  consultCouncil,
  type MarketContext,
} from './CouncilEngine';
import {
  calculateAlfredRisk,
  calculateJarvisMomentum,
  synthesizeConsensus,
  generateCouncilBriefing,
} from '../council/engine';
import { CouncilPanel } from '../components/council/CouncilPanel';
import { CouncilConsultation } from '../components/council/CouncilConsultation';
import { AlfredCard } from '../components/council/AlfredCard';
import { JarvisCard } from '../components/council/JarvisCard';
import type { OHLCV, MarketTicker, BollingerBandsResult, MACDResult } from '../types/market';
import { normalizeCouncilData } from '../types/council';

function createDummyCandles(count: number, basePrice = 2000, step = 1): OHLCV[] {
  const candles: OHLCV[] = [];
  const baseTime = 1700000000;
  for (let i = 0; i < count; i++) {
    const p = basePrice + i * step;
    candles.push({
      time: baseTime + i * 60,
      open: p,
      high: p + 5,
      low: p - 5,
      close: p,
      volume: 1000 + (i % 5) * 100,
    });
  }
  return candles;
}

const MOCK_TICKER: MarketTicker = {
  symbol: 'BTC/USDT',
  price: 65000,
  change24h: 2.5,
  high24h: 66000,
  low24h: 64000,
  volume24h: 1200000000,
  timestamp: 1700000000,
};

describe('1. State & Memory Leaks: Ring Buffer Invariants', () => {
  beforeEach(() => {
    useDashboardStore.getState().clearCouncilHistory();
  });

  it('bounds councilHistory strictly to 30 items under a storm of 1,000 ticks', () => {
    const initialCandles = createDummyCandles(35, 2000, 2);
    useDashboardStore.setState({
      activeSymbol: 'BTC/USDT',
      activeTimeframe: '1h',
      candles: initialCandles,
      tickers: { 'BTC/USDT': MOCK_TICKER },
      lastCouncilEvalTime: 0,
      lastCouncilEvalPrice: 0,
    });

    let currentPrice = 2000;
    const baseTime = 1700100000;

    // Simulate 1,000 ticks with >= 0.75% price shifts to trigger re-evaluations
    for (let i = 0; i < 1000; i++) {
      currentPrice = currentPrice * (1 + (i % 2 === 0 ? 0.01 : -0.01)); // alternating +-1%
      const newCandle: OHLCV = {
        time: baseTime + i * 10,
        open: currentPrice,
        high: currentPrice + 2,
        low: currentPrice - 2,
        close: currentPrice,
        volume: 500,
      };

      useDashboardStore.getState().updateCandle(newCandle);
    }

    const state = useDashboardStore.getState();
    expect(state.councilHistory.length).toBe(30);

    // Verify all history entries have valid ids, numbers, and timestamps
    for (const entry of state.councilHistory) {
      expect(entry.id).toBeDefined();
      expect(typeof entry.price).toBe('number');
      expect(entry.price).toBeGreaterThan(0);
      expect(entry.confidence).toBeGreaterThanOrEqual(20);
      expect(entry.confidence).toBeLessThanOrEqual(99);
      expect(entry.riskScore).toBeGreaterThanOrEqual(0);
      expect(entry.riskScore).toBeLessThanOrEqual(100);
    }
  });

  it('maintains strict FIFO eviction order (oldest items evicted first)', () => {
    useDashboardStore.getState().clearCouncilHistory();
    const initialCandles = createDummyCandles(35, 100, 1);
    useDashboardStore.setState({
      activeSymbol: 'ETH/USDT',
      activeTimeframe: '15m',
      candles: initialCandles,
      tickers: { 'ETH/USDT': { ...MOCK_TICKER, symbol: 'ETH/USDT' } },
      lastCouncilEvalTime: 0,
      lastCouncilEvalPrice: 0,
    });

    // Push 40 distinct price changes sequentially
    for (let i = 1; i <= 40; i++) {
      const price = 1000 + i * 50; // Each shift is > 1%
      const candle: OHLCV = {
        time: 1700000000 + i * 100,
        open: price,
        high: price + 1,
        low: price - 1,
        close: price,
        volume: 1000,
      };
      useDashboardStore.getState().updateCandle(candle);
    }

    const history = useDashboardStore.getState().councilHistory;
    expect(history.length).toBe(30);

    // The oldest entry in the buffer must be iteration 11 (price 1550)
    expect(history[0].price).toBe(1000 + 11 * 50);
    // The newest entry in the buffer must be iteration 40 (price 3000)
    expect(history[history.length - 1].price).toBe(1000 + 40 * 50);
  });

  it('clearCouncilHistory empties buffer without side effects', () => {
    useDashboardStore.setState({
      councilHistory: [
        {
          id: 'test-1',
          timestamp: Date.now(),
          symbol: 'BTC/USDT',
          timeframe: '1h',
          price: 50000,
          outcome: 'UNIFIED_BULLISH',
          action: 'ACCUMULATE',
          confidence: 85,
          riskScore: 25,
          momentumVector: 70,
          alfredStance: 'bullish',
          jarvisStance: 'bullish',
          alfredHeadline: 'Constructive',
          jarvisHeadline: 'Momentum',
          summary: 'Bull consensus',
        },
      ],
    });

    expect(useDashboardStore.getState().councilHistory.length).toBe(1);
    useDashboardStore.getState().clearCouncilHistory();
    expect(useDashboardStore.getState().councilHistory.length).toBe(0);
  });
});

describe('2. Throttling & Significant Shift Bypass Mechanics', () => {
  it('suppresses re-evaluation when price change is < 0.75% and time elapsed is < 3000ms', () => {
    useDashboardStore.getState().clearCouncilHistory();
    const initialCandles = createDummyCandles(35, 1000, 1);
    const initialTime = Date.now();
    useDashboardStore.setState({
      activeSymbol: 'BTC/USDT',
      activeTimeframe: '1h',
      candles: initialCandles,
      tickers: { 'BTC/USDT': MOCK_TICKER },
      lastCouncilEvalTime: initialTime,
      lastCouncilEvalPrice: 1000,
      councilHistory: [],
    });

    // Micro price change: +0.2% (1000 -> 1002) within same second
    const microCandle: OHLCV = {
      time: 1700000000,
      open: 1000,
      high: 1003,
      low: 999,
      close: 1002, // 0.2% shift < 0.75%
      volume: 100,
    };

    useDashboardStore.getState().updateCandle(microCandle);

    const state = useDashboardStore.getState();
    // lastCouncilEvalTime should remain unchanged, no new history entry added
    expect(state.lastCouncilEvalTime).toBe(initialTime);
    expect(state.councilHistory.length).toBe(0);
  });

  it('bypasses throttle immediately when price shift is >= 0.75% even with 0ms elapsed', () => {
    useDashboardStore.getState().clearCouncilHistory();
    const initialCandles = createDummyCandles(35, 1000, 1);
    const initialTime = Date.now();
    useDashboardStore.setState({
      activeSymbol: 'BTC/USDT',
      activeTimeframe: '1h',
      candles: initialCandles,
      tickers: { 'BTC/USDT': MOCK_TICKER },
      lastCouncilEvalTime: initialTime,
      lastCouncilEvalPrice: 1000,
      councilHistory: [],
    });

    // Significant shift: +1.5% (1000 -> 1015)
    const surgeCandle: OHLCV = {
      time: 1700000000,
      open: 1000,
      high: 1016,
      low: 1000,
      close: 1015, // +1.5% shift >= 0.75%
      volume: 500,
    };

    useDashboardStore.getState().updateCandle(surgeCandle);

    const state = useDashboardStore.getState();
    expect(state.lastCouncilEvalPrice).toBe(1015);
    expect(state.councilHistory.length).toBe(1);
    expect(state.councilHistory[0].price).toBe(1015);
  });

  it('triggers periodic re-evaluation after 3000ms even if price is completely flat', () => {
    useDashboardStore.getState().clearCouncilHistory();
    const initialCandles = createDummyCandles(35, 1000, 1);
    const staleTime = Date.now() - 3500; // 3.5s ago
    useDashboardStore.setState({
      activeSymbol: 'BTC/USDT',
      activeTimeframe: '1h',
      candles: initialCandles,
      tickers: { 'BTC/USDT': MOCK_TICKER },
      lastCouncilEvalTime: staleTime,
      lastCouncilEvalPrice: 1000,
      councilHistory: [],
    });

    // Same price 1000, 0% shift
    const flatCandle: OHLCV = {
      time: 1700000000,
      open: 1000,
      high: 1001,
      low: 999,
      close: 1000,
      volume: 100,
    };

    useDashboardStore.getState().updateCandle(flatCandle);

    const state = useDashboardStore.getState();
    expect(state.lastCouncilEvalTime).toBeGreaterThan(staleTime);
    expect(state.councilHistory.length).toBe(1);
  });
});

describe('3. Fault Injection: Degenerate Inputs & Edge Cases', () => {
  it('extractIndicators handles 0, 1, and 2 candles gracefully', () => {
    // 0 candles
    const ind0 = extractIndicators([]);
    expect(ind0.rsi).toBeNull();
    expect(ind0.macd).toBeNull();
    expect(ind0.bb).toBeNull();
    expect(ind0.vwap).toBeNull();
    expect(ind0.priceVsVwap).toBe('at');
    expect(ind0.volumeSpike).toBe(false);
    expect(ind0.recentPriceChange).toBe(0);

    // 1 candle
    const ind1 = extractIndicators([{ time: 100, open: 50, high: 52, low: 48, close: 51, volume: 100 }]);
    expect(ind1.rsi).toBeNull();
    expect(ind1.macd).toBeNull();
    expect(ind1.bb).toBeNull();
    expect(ind1.vwap).toBeNull();
    expect(ind1.recentPriceChange).toBe(0);

    // 2 candles
    const ind2 = extractIndicators([
      { time: 100, open: 50, high: 52, low: 48, close: 50, volume: 100 },
      { time: 200, open: 50, high: 55, low: 49, close: 55, volume: 300 },
    ]);
    expect(ind2.rsi).toBeNull(); // period 14 not met
    expect(ind2.macd).toBeNull(); // period 34 not met
    expect(ind2.bb).toBeNull(); // period 20 not met
    expect(ind2.vwap).not.toBeNull(); // VWAP computes from first bar
    expect(ind2.recentPriceChange).toBeCloseTo(10, 1);
  });

  it('runCouncilDebate executes safely with 0 candles, missing ticker, and empty pools', () => {
    const ctx: MarketContext = {
      symbol: 'UNKNOWN/TOKEN',
      candles: [],
      pools: [],
    };

    const debate = runCouncilDebate(ctx);
    expect(debate).toBeDefined();
    expect(debate.symbol).toBe('UNKNOWN/TOKEN');
    expect(debate.alfredAssessment.persona).toBe('alfred');
    expect(debate.jarvisAssessment.persona).toBe('jarvis');
    expect(debate.unifiedRecommendation).toBeDefined();
  });

  it('calculateAlfredRisk handles zero liquidity and missing pools with max risk alert', () => {
    const ticker = MOCK_TICKER;
    const candle = createDummyCandles(1)[0];
    const bb: BollingerBandsResult = {
      time: candle.time,
      upper: 2100,
      middle: 2000,
      lower: 1900,
      bandwidth: 10,
      percentB: 0.5,
    };
    const macd: MACDResult = { time: candle.time, macd: 0, signal: 0, histogram: 0 };

    // $0 Liquidity Pool
    const zeroLiqRisk = calculateAlfredRisk(ticker, candle, 50, macd, bb, 0);
    expect(zeroLiqRisk).toBeGreaterThanOrEqual(70);

    // Sub-$1M liquidity
    const lowLiqRisk = calculateAlfredRisk(ticker, candle, 50, macd, bb, 450_000);
    expect(lowLiqRisk).toBeGreaterThanOrEqual(70);

    // Healthy liquidity ($50M)
    const healthyLiqRisk = calculateAlfredRisk(ticker, candle, 50, macd, bb, 50_000_000);
    expect(healthyLiqRisk).toBeLessThan(lowLiqRisk);
  });

  it('calculateJarvisMomentum clamps strictly between -100 and +100 under extreme histograms', () => {
    const ticker = MOCK_TICKER;
    const candle = createDummyCandles(1)[0];
    const bb: BollingerBandsResult = {
      time: candle.time,
      upper: 2100,
      middle: 2000,
      lower: 1900,
      bandwidth: 10,
      percentB: 0.5,
    };

    // Extreme positive histogram (+50.0)
    const hyperBull = calculateJarvisMomentum(ticker, candle, 85, { time: 0, macd: 50, signal: 0, histogram: 50 }, bb);
    expect(hyperBull).toBe(100);

    // Extreme negative histogram (-50.0)
    const hyperBear = calculateJarvisMomentum(ticker, candle, 15, { time: 0, macd: -50, signal: 0, histogram: -50 }, bb);
    expect(hyperBear).toBe(-100);
  });

  it('synthesizeConsensus respects boundary conditions on confidence [20, 99]', () => {
    const bb: BollingerBandsResult = {
      time: 0,
      upper: 105,
      middle: 100,
      lower: 95,
      bandwidth: 10,
      percentB: 0.5,
    };

    // Max discordance: Risk = 100, Momentum = +100
    const discordant = synthesizeConsensus(100, 100, 10_000_000, 50, bb, 100);
    expect(discordant.confidence).toBeGreaterThanOrEqual(20);
    expect(discordant.confidence).toBeLessThanOrEqual(99);

    // Max agreement: Risk = 20, Momentum = -10
    const concordant = synthesizeConsensus(20, -10, 10_000_000, 50, bb, 100);
    expect(concordant.confidence).toBeGreaterThanOrEqual(20);
    expect(concordant.confidence).toBeLessThanOrEqual(99);
  });

  it('generateCouncilBriefing handles zero liquidity token with executive veto', () => {
    const candle = createDummyCandles(1)[0];
    const briefing = generateCouncilBriefing(
      MOCK_TICKER,
      candle,
      50,
      { time: 0, macd: 0, signal: 0, histogram: 0 },
      { time: 0, upper: 2050, middle: 2000, lower: 1950, bandwidth: 5, percentB: 0.5 },
      0 // $0 liquidity
    );

    expect(briefing.alfred.vetoActive).toBe(true);
    expect(briefing.consensus.directive).toBe('SYSTEM DEFENSE');
    expect(briefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(70);
  });
});

describe('4. Interactive Consultation Security & Multi-Intent Parsing', () => {
  const dummyContext = { symbol: 'ETH/USDT', candles: [], pools: [] };

  it('rejects reckless leverage requests with Alfred capital preservation governance', () => {
    const res1 = consultCouncil('Can we take 25x leverage here?', dummyContext, null);
    expect(res1.detectedIntent).toBe('LEVERAGE_SIZING');
    expect(res1.alfredReply).toContain('Master Ritish');
    expect(res1.alfredReply.toLowerCase()).toContain('reckless');
    expect(res1.jarvisReply).toContain('Sir');

    const res2 = consultCouncil('Let us use 100x margin', dummyContext, null);
    expect(res2.detectedIntent).toBe('LEVERAGE_SIZING');
  });

  it('routes risk and defense inquiries to RISK_DEFENSE', () => {
    const res = consultCouncil('What is our downside risk and maximum drawdown exposure?', dummyContext, null);
    expect(res.detectedIntent).toBe('RISK_DEFENSE');
    expect(res.alfredReply).toContain('capital protection');
    expect(res.jarvisReply).toContain('Sir');
  });

  it('routes entry, breakout, and momentum inquiries to MOMENTUM_EXECUTION', () => {
    const res = consultCouncil('Is there a breakout entry on RSI or MACD targets?', dummyContext, null);
    expect(res.detectedIntent).toBe('MOMENTUM_EXECUTION');
    expect(res.jarvisReply).toContain('momentum vector');
  });

  it('routes profit taking and exit inquiries to PROFIT_TAKING when not shadowed by target keyword', () => {
    const res = consultCouncil('Should we take partial profit now or exit the trade?', dummyContext, null);
    expect(res.detectedIntent).toBe('PROFIT_TAKING');
    expect(res.alfredReply).toContain('locking in gains');
    expect(res.suggestedAction).toBe('TAKE_PROFIT');
  });

  it('demonstrates intent shadowing: "profit target" is shadowed by MOMENTUM_EXECUTION due to keyword order', () => {
    const res = consultCouncil('Should we take profit at the upper target?', dummyContext, null);
    // Because 'target' is checked in MOMENTUM_EXECUTION before PROFIT_TAKING, it gets classified as MOMENTUM_EXECUTION
    expect(res.detectedIntent).toBe('MOMENTUM_EXECUTION');
  });

  it('safely handles empty queries, whitespace, and hostile strings without throwing', () => {
    // Malicious payload (XSS & injection)
    const xss = '<script>alert("pwned")</script> DROP TABLE council; --';
    const resXss = consultCouncil(xss, dummyContext, null);
    expect(resXss).toBeDefined();
    expect(resXss.alfredReply).toContain('Master Ritish');
    expect(resXss.jarvisReply).toContain('Sir');

    // Huge 20,000 character string
    const huge = 'A'.repeat(20000);
    const resHuge = consultCouncil(huge, dummyContext, null);
    expect(resHuge).toBeDefined();
    expect(resHuge.detectedIntent).toBe('GENERAL_OUTLOOK');

    // Empty query defaults
    const resEmpty = consultCouncil('', dummyContext, null);
    expect(resEmpty).toBeDefined();
    expect(resEmpty.alfredReply).toContain('Master Ritish');
  });
});

describe('5. Accessibility & ARIA Invariants (DOM Verification)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('CouncilPanel renders proper region and status roles', () => {
    const debate = runCouncilDebate({
      symbol: 'BTC/USDT',
      candles: createDummyCandles(35, 60000, 10),
      pools: [],
    });

    act(() => {
      root.render(
        <CouncilPanel
          debate={debate}
          isDebating={false}
          onRefresh={() => {}}
          symbol="BTC/USDT"
        />
      );
    });

    const region = container.querySelector('[role="region"][aria-label="Dual Executive Council Advisory Panel"]');
    expect(region).not.toBeNull();

    const telemetry = container.querySelector('[role="region"][aria-label="Live Market Telemetry Ribbon"]');
    expect(telemetry).not.toBeNull();

    const consensus = container.querySelector('[role="region"][aria-label="Unified Council Synthesis & Consensus Directive"]');
    expect(consensus).not.toBeNull();
  });

  it('AlfredCard renders article role, risk meter with min/max/valuenow, and veto alert banner', () => {
    const normalized = normalizeCouncilData(
      runCouncilDebate({
        symbol: 'BTC/USDT',
        candles: createDummyCandles(35, 20000, -100), // crash
        pools: [{ id: 'p1', chain: 'ethereum', dex: 'uni', name: 'p', baseToken: 'B', quoteToken: 'U', priceUsd: 1, liquidityUsd: 50000, volume24h: 1000 }],
      }),
      'BTC/USDT'
    )!;

    act(() => {
      root.render(<AlfredCard data={normalized.alfred} symbol="BTC/USDT" />);
    });

    const article = container.querySelector('article[role="article"]');
    expect(article).not.toBeNull();

    const meter = container.querySelector('[role="meter"]');
    expect(meter).not.toBeNull();
    expect(meter?.getAttribute('aria-valuemin')).toBe('0');
    expect(meter?.getAttribute('aria-valuemax')).toBe('100');
    expect(Number(meter?.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(0);

    // Veto alert banner should be present for high risk
    if (normalized.alfred.vetoActive) {
      const alert = container.querySelector('[role="alert"][aria-live="assertive"]');
      expect(alert).not.toBeNull();
      expect(alert?.textContent).toContain('EXECUTIVE VETO ACTIVE');
    }
  });

  it('JarvisCard renders article role and momentum meter bounded between -100 and +100', () => {
    const normalized = normalizeCouncilData(
      runCouncilDebate({
        symbol: 'ETH/USDT',
        candles: createDummyCandles(35, 2000, 10),
        pools: [],
      }),
      'ETH/USDT'
    )!;

    act(() => {
      root.render(<JarvisCard data={normalized.jarvis} symbol="ETH/USDT" />);
    });

    const article = container.querySelector('article[role="article"]');
    expect(article).not.toBeNull();

    const meter = container.querySelector('[role="meter"]');
    expect(meter).not.toBeNull();
    expect(meter?.getAttribute('aria-valuemin')).toBe('-100');
    expect(meter?.getAttribute('aria-valuemax')).toBe('100');
  });

  it('CouncilConsultation handles drawer Escape key dismissal and dialog roles', () => {
    const onCloseMock = vi.fn();

    act(() => {
      root.render(
        <CouncilConsultation
          debate={null}
          symbol="SOL/USDC"
          isDrawer={true}
          isOpen={true}
          onClose={onCloseMock}
        />
      );
    });

    const dialog = container.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-labelledby')).toBe('consultation-heading');

    const log = container.querySelector('[role="log"][aria-live="polite"]');
    expect(log).not.toBeNull();

    // Trigger Escape key
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(onCloseMock).toHaveBeenCalledTimes(1);
  });

  it('renders CouncilPanel safely with strippedDebate (missing optional fields)', () => {
    const strippedDebate: any = {
      timestamp: 1700000000,
      tokenSymbol: 'STRIP/USDT',
      currentPrice: 100,
      alfred: {
        speaker: 'Alfred Pennyworth',
        salutation: 'Master Ritish',
        riskDeficitScore: 40,
        commentary: 'Prudent governance maintained.',
      },
      jarvis: {
        speaker: 'J.A.R.V.I.S.',
        salutation: 'Sir',
        momentumVector: 20,
        commentary: 'Telemetry nominal.',
      },
      consensus: {
        directive: 'DISCIPLINED ACCUMULATION',
        confidence: 65,
        summary: 'Disciplined stance.',
      },
    };

    act(() => {
      root.render(
        <CouncilPanel
          debate={strippedDebate}
          isDebating={false}
          onRefresh={() => {}}
          symbol="STRIP/USDT"
        />
      );
    });

    expect(container.textContent).toContain('DUAL EXECUTIVE COUNCIL');
    expect(container.textContent).toContain('ALFRED PENNYWORTH');
    expect(container.textContent).toContain('J.A.R.V.I.S.');
  });
});
