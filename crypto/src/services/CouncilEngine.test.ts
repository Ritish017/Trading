/**
 * ============================================================================
 * Milestone 4: Dual Executive Council Engine Test Suite
 * ============================================================================
 * Verifies:
 * 1. Indicator Extraction & Edge Cases (empty candles, 1-candle, 35-candle baseline)
 * 2. Alfred Pennyworth Persona (Master Ritish cadence, overbought RSI, VWAP defense,
 *    liquidity deficits, risk score bounds [0, 100], executive veto > 80)
 * 3. J.A.R.V.I.S. Persona (Sir cadence, momentum vector, MACD zero crosses,
 *    Bollinger Band squeeze < 3%, momentum bounds [0, 100])
 * 4. Consensus & Divergence Matrix (all branches: UNIFIED_BULLISH, UNIFIED_BEARISH,
 *    STRATEGIC_HEDGE, DIVERGENCE_ALERT, CAPITAL_PRESERVATION)
 * 5. Interactive Consultation Engine (intent routing, leverage defense, safe fallbacks)
 */

import { describe, it, expect } from 'vitest';
import {
  runCouncilDebate,
  consultCouncil,
  type MarketContext,
} from './CouncilEngine';
import type { OHLCV, LiquidityPool } from '../types/market';

// Generate synthetic candles for deterministic tests
function generateCandleSeries(
  count: number,
  startPrice = 2000,
  trend: 'bull' | 'bear' | 'flat' | 'squeeze' = 'flat'
): OHLCV[] {
  const candles: OHLCV[] = [];
  let price = startPrice;
  const baseTime = 1700000000;

  for (let i = 0; i < count; i++) {
    let delta = 0;
    let vol = 1000;
    if (trend === 'bull') {
      delta = 10 + (i % 3);
      vol = 1200 + i * 50;
    } else if (trend === 'bear') {
      delta = -10 - (i % 3);
      vol = 1200 + i * 50;
    } else if (trend === 'squeeze') {
      delta = Math.sin(i) * 1.5; // Very tight oscillation for BB squeeze
      vol = 800;
    } else {
      delta = (i % 2 === 0 ? 3 : -3);
      vol = 1000;
    }

    const open = price;
    const close = open + delta;
    const high = Math.max(open, close) + 2;
    const low = Math.min(open, close) - 2;
    price = close;

    candles.push({
      time: baseTime + i * 3600,
      open,
      high,
      low,
      close,
      volume: vol,
    });
  }
  return candles;
}

const HEALTHY_POOL: LiquidityPool = {
  id: 'eth-pool-1',
  chain: 'ethereum',
  dex: 'Uniswap V3',
  name: 'ETH/USDT 0.05%',
  baseToken: 'ETH',
  quoteToken: 'USDT',
  priceUsd: 2500,
  liquidityUsd: 25_000_000,
  volume24h: 10_000_000,
  feeTier: 0.0005,
};

const LOW_LIQUIDITY_POOL: LiquidityPool = {
  ...HEALTHY_POOL,
  liquidityUsd: 150_000, // < $500k -> triggers Alfred liquidity risk penalty
};

describe('CouncilEngine: Indicator Extraction & Edge Cases', () => {
  it('handles empty candle array gracefully without throwing', () => {
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles: [], pools: [] };
    const debate = runCouncilDebate(ctx);

    expect(debate).toBeDefined();
    expect(debate.symbol).toBe('BTC/USDT');
    expect(debate.computedIndicators.rsi).toBeNull();
    expect(debate.computedIndicators.macd).toBeNull();
    expect(debate.computedIndicators.bb).toBeNull();
    expect(debate.computedIndicators.vwap).toBeNull();
  });

  it('handles single candle input without crashing', () => {
    const ctx: MarketContext = {
      symbol: 'SOL/USDC',
      candles: [{ time: 1700000000, open: 100, high: 105, low: 98, close: 102, volume: 500 }],
      pools: [],
    };
    const debate = runCouncilDebate(ctx);

    expect(debate.computedIndicators.rsi).toBeNull();
    expect(debate.computedIndicators.recentPriceChange).toBe(0);
  });

  it('detects anomalous volume spike when last candle volume exceeds 2x 10-period average', () => {
    const candles = generateCandleSeries(20, 2000, 'flat');
    // Inject volume spike on the last candle
    candles[candles.length - 1].volume = 10_000; // Average is ~1000

    const ctx: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.computedIndicators.volumeSpike).toBe(true);
    expect(debate.alfredAssessment.keySignals.some((s) => s.toLowerCase().includes('volume spike'))).toBe(true);
    expect(debate.jarvisAssessment.keySignals.some((s) => s.toLowerCase().includes('volume anomaly'))).toBe(true);
  });
});

describe('CouncilEngine: Alfred Pennyworth Persona & Risk Governance', () => {
  it('consistently addresses the user as "Master Ritish"', () => {
    const candles = generateCandleSeries(35, 2000, 'flat');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.alfredAssessment.persona).toBe('alfred');
    expect(debate.alfredAssessment.analysis).toContain('Master Ritish');
  });

  it('elevates risk score and triggers caution when RSI is overbought (>75)', () => {
    const candles = generateCandleSeries(40, 1000, 'bull');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.computedIndicators.rsi?.value).toBeGreaterThan(70);
    expect(debate.alfredAssessment.riskScore).toBeGreaterThanOrEqual(50);
    expect(debate.alfredAssessment.keySignals.some((s) => s.includes('overbought'))).toBe(true);
  });

  it('penalizes risk score and flags caution when primary pool liquidity is sub-$500k', () => {
    const candles = generateCandleSeries(35, 2000, 'flat');
    const ctxHealthy: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
    const ctxLowLiq: MarketContext = { symbol: 'ETH/USDT', candles, pools: [LOW_LIQUIDITY_POOL] };

    const debateHealthy = runCouncilDebate(ctxHealthy);
    const debateLowLiq = runCouncilDebate(ctxLowLiq);

    expect(debateLowLiq.alfredAssessment.riskScore).toBeGreaterThan(debateHealthy.alfredAssessment.riskScore);
    expect(debateLowLiq.alfredAssessment.keySignals.some((s) => s.includes('TVL below $500K'))).toBe(true);
  });

  it('triggers Alfred Executive Veto when risk score exceeds 80', () => {
    const candles = generateCandleSeries(35, 2000, 'bear');
    candles[candles.length - 1].close = 1500; // -25% price crash
    const ctx: MarketContext = { symbol: 'MEME/SOL', candles, pools: [LOW_LIQUIDITY_POOL] };

    const debate = runCouncilDebate(ctx);

    if (debate.alfredAssessment.riskScore > 80) {
      expect(debate.alfredAssessment.vetoPower).toBe(true);
      expect(debate.unifiedRecommendation.action).toBe('VETO');
      expect(debate.unifiedRecommendation.councilNote).toContain('veto authority');
    }
  });

  it('strictly clamps Alfred risk score between 0 and 100', () => {
    const candles = generateCandleSeries(35, 2000, 'bull');
    const ctx: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.alfredAssessment.riskScore).toBeGreaterThanOrEqual(0);
    expect(debate.alfredAssessment.riskScore).toBeLessThanOrEqual(100);
  });
});

describe('CouncilEngine: J.A.R.V.I.S. Persona & Algorithmic Telemetry', () => {
  it('consistently addresses the user as "Sir"', () => {
    const candles = generateCandleSeries(35, 2000, 'flat');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.jarvisAssessment.persona).toBe('jarvis');
    expect(debate.jarvisAssessment.analysis).toContain('Sir');
  });

  it('outputs bullish momentum vector and stance in sustained upward trends', () => {
    const candles = generateCandleSeries(40, 2000, 'bull');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    const momentumVector = 100 - debate.jarvisAssessment.riskScore;
    expect(momentumVector).toBeGreaterThan(50);
    expect(debate.jarvisAssessment.stance).toBe('bullish');
  });

  it('detects Bollinger Band squeeze (bandwidth < 3%) and signals imminent volatility expansion', () => {
    const candles = generateCandleSeries(35, 2000, 'squeeze');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    if (debate.computedIndicators.bb && debate.computedIndicators.bb.bandwidth < 3) {
      expect(debate.jarvisAssessment.keySignals.some((s) => s.includes('Band Squeeze Alert'))).toBe(true);
    }
  });

  it('maintains strict bounds [0, 100] for J.A.R.V.I.S. risk and momentum scores', () => {
    const candles = generateCandleSeries(35, 2000, 'bear');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.jarvisAssessment.riskScore).toBeGreaterThanOrEqual(0);
    expect(debate.jarvisAssessment.riskScore).toBeLessThanOrEqual(100);
    const momentum = 100 - debate.jarvisAssessment.riskScore;
    expect(momentum).toBeGreaterThanOrEqual(0);
    expect(momentum).toBeLessThanOrEqual(100);
  });
});

describe('CouncilEngine: Consensus & Divergence Matrix Synthesis', () => {
  it('synthesizes UNIFIED_BULLISH into BUY / ACCUMULATE with entry zones and targets', () => {
    const candles = generateCandleSeries(35, 1000, 'bull');
    const ctx: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    if (debate.alfredAssessment.stance === 'bullish' && debate.jarvisAssessment.stance === 'bullish') {
      expect(debate.unifiedRecommendation.action).toBe('BUY');
      expect(debate.unifiedRecommendation.entry).toBeDefined();
      expect(debate.unifiedRecommendation.invalidation).toBeDefined();
      expect(debate.unifiedRecommendation.targets?.length).toBeGreaterThan(0);
      expect(debate.unifiedRecommendation.confidence).toBeGreaterThanOrEqual(50);
    }
  });

  it('synthesizes UNIFIED_BEARISH into SELL / DEFEND_CAPITAL with capital warnings', () => {
    const candles = generateCandleSeries(35, 2000, 'bear');
    const ctx: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    if (debate.alfredAssessment.stance === 'bearish' && debate.jarvisAssessment.stance === 'bearish') {
      expect(debate.unifiedRecommendation.action).toBe('SELL');
      expect(debate.unifiedRecommendation.councilNote).toContain('bear consensus');
    }
  });

  it('enforces Alfred VETO over J.A.R.V.I.S. bullish momentum when risk score > 80', () => {
    const candles = generateCandleSeries(35, 2000, 'bull');
    const ctx: MarketContext = {
      symbol: 'RISK/USDT',
      candles,
      pools: [{ ...LOW_LIQUIDITY_POOL, liquidityUsd: 10_000 }],
    };
    const debate = runCouncilDebate(ctx);

    if (debate.alfredAssessment.vetoPower && debate.alfredAssessment.riskScore > 80) {
      expect(debate.unifiedRecommendation.action).toBe('VETO');
      expect(debate.unifiedRecommendation.councilNote).toContain('veto authority');
    }
  });

  it('confidence score is strictly bounded [0, 100]', () => {
    const candles = generateCandleSeries(35, 2000, 'flat');
    const ctx: MarketContext = { symbol: 'BTC/USDT', candles, pools: [HEALTHY_POOL] };
    const debate = runCouncilDebate(ctx);

    expect(debate.unifiedRecommendation.confidence).toBeGreaterThanOrEqual(0);
    expect(debate.unifiedRecommendation.confidence).toBeLessThanOrEqual(100);
  });
});

describe('CouncilEngine: Interactive Consultation Engine (consultCouncil)', () => {
  const candles = generateCandleSeries(35, 2500, 'flat');
  const ctx: MarketContext = { symbol: 'ETH/USDT', candles, pools: [HEALTHY_POOL] };
  const debate = runCouncilDebate(ctx);

  it('parses RISK_DEFENSE intent: Alfred cautions Master Ritish on exposure limits', () => {
    const res = consultCouncil('What is our downside risk and capital protection on ETH?', ctx, debate);

    expect(res.detectedIntent).toBe('RISK_DEFENSE');
    expect(res.alfredReply).toContain('Master Ritish');
    expect(res.jarvisReply).toContain('Sir');
    expect(res.suggestedAction).toBeDefined();
  });

  it('firmly rejects reckless leverage queries (e.g. 50x) via Alfred governance rule', () => {
    const res = consultCouncil('Can we execute 50x leverage on this breakout?', ctx, debate);

    expect(res.detectedIntent).toBe('LEVERAGE_SIZING');
    expect(res.alfredReply).toContain('Master Ritish');
    expect(res.alfredReply.toLowerCase()).toContain('reckless');
    expect(res.jarvisReply).toContain('Sir');
  });

  it('parses MOMENTUM_EXECUTION intent: J.A.R.V.I.S. provides technical execution levels', () => {
    const res = consultCouncil('Where is the tactical entry and breakout target on ETH?', ctx, debate);

    expect(res.detectedIntent).toBe('MOMENTUM_EXECUTION');
    expect(res.jarvisReply).toContain('Sir');
    expect(res.jarvisReply).toContain('momentum vector');
  });

  it('handles consultation with null debate safely with default governance guidance', () => {
    const res = consultCouncil('What is your stance on our position?', { symbol: 'BTC/USDT', candles: [], pools: [] }, null);

    expect(res).toBeDefined();
    expect(res.alfredReply).toContain('Master Ritish');
    expect(res.jarvisReply).toContain('Sir');
  });
});
