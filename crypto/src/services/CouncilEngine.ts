/**
 * ============================================================================
 * Crypto Labs - Dual Executive Council Engine (Milestone 4)
 * ============================================================================
 * Adapter and service layer maintaining 100% backward compatibility for
 * useDashboardStore and CouncilPanel while delegating to src/council/engine.ts.
 */

import type {
  OHLCV,
  RSIResult,
  MACDResult,
  BollingerBandsResult,
  VWAPResult,
  MarketTicker,
  LiquidityPool,
} from '../types/market';
import type {
  CouncilDirective,
  SynthesisOutcome,
  ActionDirective,
  CouncilAssessment,
  CouncilConsultationResponse,
} from '../types/council';
import { calculateRSI, calculateMACD, calculateBollingerBands, calculateVWAP } from '../analytics/indicators';
import { consultCouncil as coreConsultCouncil } from '../council/engine';
export { generateCouncilBriefing } from '../council/engine';

export interface MarketContext {
  symbol: string;
  ticker?: MarketTicker;
  candles: OHLCV[];
  pools: LiquidityPool[];
}

export interface CouncilDebate {
  timestamp: number;
  symbol: string;
  alfredAssessment: PersonaAssessment;
  jarvisAssessment: PersonaAssessment;
  unifiedRecommendation: UnifiedRecommendation;
  computedIndicators: ComputedIndicators;
}

export interface PersonaAssessment {
  persona: 'alfred' | 'jarvis';
  stance: 'bullish' | 'bearish' | 'neutral' | 'caution';
  riskScore: number; // 0-100 (100 = max risk)
  headline: string;
  analysis: string;
  keySignals: string[];
  vetoPower?: boolean; // Alfred only
}

export interface UnifiedRecommendation {
  action: 'BUY' | 'SELL' | 'HOLD' | 'WATCH' | 'VETO';
  confidence: number; // 0-100
  entry?: { zone: string; note: string };
  invalidation?: { level: string; note: string };
  targets?: Array<{ label: string; level: string; rr: string }>;
  councilNote: string;
  outcome?: SynthesisOutcome;
  directive?: CouncilDirective;
}

export interface ComputedIndicators {
  rsi: RSIResult | null;
  macd: MACDResult | null;
  bb: BollingerBandsResult | null;
  vwap: VWAPResult | null;
  priceVsVwap: 'above' | 'below' | 'at';
  volumeSpike: boolean;
  recentPriceChange: number;
}

export type { CouncilConsultationResponse };

// ─── Indicator Extractor ──────────────────────────────────────────────────────
export function extractIndicators(candles: OHLCV[]): ComputedIndicators {
  if (candles.length < 2) {
    return {
      rsi: null,
      macd: null,
      bb: null,
      vwap: null,
      priceVsVwap: 'at',
      volumeSpike: false,
      recentPriceChange: 0,
    };
  }

  const rsiArr = calculateRSI(candles, 14);
  const macdArr = calculateMACD(candles, 12, 26, 9);
  const bbArr = calculateBollingerBands(candles, 20, 2);
  const vwapArr = calculateVWAP(candles, true);

  const rsi = rsiArr.length > 0 ? rsiArr[rsiArr.length - 1] : null;
  const macd = macdArr.length > 0 ? macdArr[macdArr.length - 1] : null;
  const bb = bbArr.length > 0 ? bbArr[bbArr.length - 1] : null;
  const vwap = vwapArr.length > 0 ? vwapArr[vwapArr.length - 1] : null;

  const lastClose = candles[candles.length - 1].close;
  const prevClose = candles[candles.length - 2].close;
  const recentPriceChange = prevClose !== 0 ? ((lastClose - prevClose) / prevClose) * 100 : 0;

  // Volume spike: last bar volume > 2x the 10-bar average
  const recentVols = candles.slice(-11, -1).map((c) => c.volume);
  const avgVol = recentVols.length > 0 ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length : 0;
  const lastVol = candles[candles.length - 1].volume;
  const volumeSpike = avgVol > 0 && lastVol > avgVol * 2;

  let priceVsVwap: 'above' | 'below' | 'at' = 'at';
  if (vwap) {
    if (lastClose > vwap.value * 1.001) priceVsVwap = 'above';
    else if (lastClose < vwap.value * 0.999) priceVsVwap = 'below';
  }

  return { rsi, macd, bb, vwap, priceVsVwap, volumeSpike, recentPriceChange };
}

// ─── Alfred Pennyworth - Risk & Governance ───────────────────────────────────
function runAlfred(ctx: MarketContext, ind: ComputedIndicators): PersonaAssessment {
  const { rsi, macd, bb, priceVsVwap, volumeSpike, recentPriceChange } = ind;
  const keySignals: string[] = [];
  let riskScore = 30; // Base risk score
  let stance: PersonaAssessment['stance'] = 'neutral';
  let headline = '';
  let analysis = '';

  // RSI-based risk analysis
  if (rsi) {
    if (rsi.value > 75) {
      riskScore += 25;
      keySignals.push(`RSI overbought at ${rsi.value.toFixed(1)} — elevated reversion risk`);
      stance = 'caution';
    } else if (rsi.value < 30) {
      riskScore -= 10;
      keySignals.push(`RSI oversold at ${rsi.value.toFixed(1)} — potential capitulation zone`);
      stance = 'bullish';
    } else if (rsi.value > 50) {
      keySignals.push(`RSI at ${rsi.value.toFixed(1)} — constructive momentum`);
    }
  }

  // MACD risk
  if (macd) {
    if (macd.histogram > 0 && macd.macd > 0) {
      riskScore -= 5;
      keySignals.push(`MACD bullish confirmation (+${macd.histogram.toFixed(4)} histogram)`);
    } else if (macd.histogram < 0) {
      riskScore += 10;
      keySignals.push(`MACD histogram negative — momentum decelerating`);
      if (stance !== 'caution') stance = 'bearish';
    }
  }

  // Bollinger Band squeeze / expansion risk
  if (bb) {
    if (bb.bandwidth < 2) {
      riskScore += 15;
      keySignals.push(`Bollinger Band squeeze (BW: ${bb.bandwidth.toFixed(2)}%) — imminent volatility expansion`);
    }
    if (bb.percentB > 0.95) {
      riskScore += 20;
      keySignals.push(`Price touching upper Bollinger Band (%B: ${bb.percentB.toFixed(2)}) — mean reversion risk`);
      stance = 'caution';
    } else if (bb.percentB < 0.05) {
      riskScore -= 5;
      keySignals.push(`Price near lower Bollinger Band (%B: ${bb.percentB.toFixed(2)}) — oversold territory`);
    }
  }

  // VWAP discipline
  if (priceVsVwap === 'below') {
    riskScore += 10;
    keySignals.push('Price trading below session VWAP — institutional sellers active');
    if (stance !== 'caution') stance = 'bearish';
  } else if (priceVsVwap === 'above') {
    riskScore -= 5;
    keySignals.push('Price above session VWAP — buyers in control');
    if (stance === 'neutral') stance = 'bullish';
  }

  // Volume spike
  if (volumeSpike) {
    riskScore += 8;
    keySignals.push('Anomalous volume spike detected — institutional activity or news event');
  }

  // Large price moves
  if (Math.abs(recentPriceChange) > 1.5) {
    riskScore += 12;
    keySignals.push(`Sharp ${recentPriceChange > 0 ? 'upward' : 'downward'} move: ${recentPriceChange.toFixed(2)}% — elevated short-term risk`);
  }

  // Liquidity risk (pool data)
  const topPool = ctx.pools[0];
  if (topPool && topPool.liquidityUsd < 500_000) {
    riskScore += 25;
    keySignals.push(`Warning: Primary pool TVL below $500K — high slippage and manipulation risk`);
    stance = 'caution';
  }

  riskScore = Math.max(0, Math.min(100, riskScore));

  if (stance === 'caution' || riskScore > 70) {
    headline = `Elevated risk conditions — capital preservation priority`;
    analysis = `"Master Ritish, the risk metrics on ${ctx.symbol} warrant caution. ${rsi ? `RSI at ${rsi.value.toFixed(1)}` : 'Momentum'} and ${bb ? `Bollinger Bandwidth at ${bb.bandwidth.toFixed(2)}%` : 'volatility signals'} suggest this is not an environment for aggressive positioning. ${topPool ? `Primary pool liquidity stands at $${(topPool.liquidityUsd / 1e6).toFixed(2)}M TVL.` : ''} Prudent governance demands tighter stop-loss discipline and position sizing well below standard allocation."`;
  } else if (stance === 'bullish') {
    headline = `Favorable risk-reward — controlled accumulation viable`;
    analysis = `"Master Ritish, risk parameters on ${ctx.symbol} appear constructive. ${priceVsVwap === 'above' ? 'Institutional buyers are defending the VWAP anchor,' : 'The setup shows early strength,'} with RSI momentum ${rsi ? `at ${rsi.value.toFixed(1)}` : 'healthy'}. Standard position sizing with strict stop governance below the VWAP support is permissible."`;
  } else if (stance === 'bearish') {
    headline = `Bearish alignment — reduced exposure advised`;
    analysis = `"Master Ritish, the weight of evidence on ${ctx.symbol} tilts bearish. ${macd && macd.histogram < 0 ? 'MACD deterioration signals losing momentum.' : ''} I advise against new long exposure until structural support is reclaimed."`;
  } else {
    headline = `Neutral consolidation — patience is a virtue`;
    analysis = `"Master Ritish, ${ctx.symbol} presents an ambiguous risk picture at present. The indicators are neither compelling for entry nor alarming. Standing aside and waiting for confirmation is the most disciplined course of action."`;
  }

  return {
    persona: 'alfred',
    stance,
    riskScore,
    headline,
    analysis,
    keySignals,
    vetoPower: riskScore > 80,
  };
}

// ─── J.A.R.V.I.S. - Technical & Algorithmic ──────────────────────────────────
function runJarvis(ctx: MarketContext, ind: ComputedIndicators): PersonaAssessment {
  const { rsi, macd, bb, vwap, priceVsVwap, volumeSpike, recentPriceChange } = ind;
  const keySignals: string[] = [];
  let momentumVector = 50;
  let stance: PersonaAssessment['stance'] = 'neutral';
  let headline = '';
  let analysis = '';

  // RSI momentum scoring
  if (rsi) {
    if (rsi.value >= 60) {
      momentumVector += 20;
      keySignals.push(`RSI Wilder RMA: ${rsi.value.toFixed(2)} — bullish momentum zone`);
      stance = 'bullish';
      if (rsi.value > 80) {
        keySignals.push(`RSI overbought: ${rsi.value.toFixed(2)} — velocity extended`);
      }
    } else if (rsi.value <= 40) {
      momentumVector -= 20;
      keySignals.push(`RSI bearish: ${rsi.value.toFixed(2)} — downward velocity dominant`);
      stance = 'bearish';
    }
  }

  // MACD signal line crossover
  if (macd) {
    if (macd.histogram > 0 && macd.macd > 0) {
      momentumVector += 20;
      keySignals.push(`MACD bullish zero-line crossover: MACD ${macd.macd.toFixed(4)}, Histogram +${macd.histogram.toFixed(4)}`);
      if (stance === 'neutral') stance = 'bullish';
    } else if (macd.histogram > 0 && macd.macd < 0) {
      momentumVector += 10;
      keySignals.push(`MACD bearish-side histogram expansion: recovery forming, signal ${macd.signal.toFixed(4)}`);
    } else if (macd.histogram < 0) {
      momentumVector -= 15;
      keySignals.push(`MACD bearish momentum: Histogram ${macd.histogram.toFixed(4)}`);
      if (stance !== 'bullish') stance = 'bearish';
    }
  }

  // Bollinger Band technical signals
  if (bb) {
    keySignals.push(`Bollinger Bands: Upper ${bb.upper.toFixed(2)} / Middle ${bb.middle.toFixed(2)} / Lower ${bb.lower.toFixed(2)} | %B: ${bb.percentB.toFixed(3)}`);
    if (bb.bandwidth < 3 && bb.bandwidth > 0) {
      keySignals.push(`Band Squeeze Alert: BW ${bb.bandwidth.toFixed(2)}% — explosive directional move incoming`);
    } else if (bb.bandwidth > 10) {
      keySignals.push(`Band expansion: BW ${bb.bandwidth.toFixed(2)}% — trend continuation likely`);
      momentumVector += recentPriceChange > 0 ? 15 : -15;
    }
  }

  // VWAP anchoring
  if (vwap) {
    keySignals.push(`Session VWAP: $${vwap.value.toFixed(4)} | Price: ${priceVsVwap} VWAP`);
    if (priceVsVwap === 'above') {
      momentumVector += 10;
    } else if (priceVsVwap === 'below') {
      momentumVector -= 10;
    }
  }

  // Volume telemetry
  if (volumeSpike) {
    keySignals.push(`Volume anomaly: 2x+ average — institutional program execution detected`);
    momentumVector += recentPriceChange > 0 ? 15 : -15;
  }

  // Price change telemetry
  if (Math.abs(recentPriceChange) > 0.5) {
    keySignals.push(`Bar ΔP: ${recentPriceChange > 0 ? '+' : ''}${recentPriceChange.toFixed(3)}%`);
  }

  momentumVector = Math.max(0, Math.min(100, momentumVector));

  if (stance === 'bullish' && momentumVector > 60) {
    headline = `Algorithmic telemetry confirms bullish directional bias`;
    const entryRef = vwap ? `$${(vwap.value * 0.998).toFixed(2)}` : 'prior support';
    analysis = `"Sir, multi-factor signal alignment is positive on ${ctx.symbol}. ${macd ? `MACD histogram at +${macd.histogram.toFixed(4)} with zero-line clearance.` : ''} ${rsi ? `RSI RMA at ${rsi.value.toFixed(1)} within the bullish momentum zone.` : ''} ${priceVsVwap === 'above' ? 'Price holding above session VWAP confirms institutional buy-side activity.' : ''} Tactical entry around ${entryRef} with algorithmic momentum vector at ${momentumVector}/100 is supported by the data."`;
  } else if (stance === 'bearish' || momentumVector < 40) {
    headline = `Technical deterioration — negative momentum vector`;
    analysis = `"Sir, the algorithmic model outputs a bearish read on ${ctx.symbol}. ${macd && macd.histogram < 0 ? `MACD histogram at ${macd.histogram.toFixed(4)} indicates velocity is decelerating.` : ''} ${rsi ? `RSI at ${rsi.value.toFixed(1)} confirms downward pressure.` : ''} Momentum vector stands at ${momentumVector}/100. Recommend defensive posture or short exposure with tight invalidation above VWAP."`;
  } else {
    headline = `Inconclusive signals — monitoring for catalyst`;
    analysis = `"Sir, the ${ctx.symbol} telemetry is in a range-bound indeterminate state. Momentum vector at ${momentumVector}/100. No high-probability directional bias detectable from current data. Awaiting breakout trigger or volume confirmation before commit."`;
  }

  return {
    persona: 'jarvis',
    stance,
    riskScore: 100 - momentumVector,
    headline,
    analysis,
    keySignals,
  };
}

// ─── Unified Recommendation Synthesizer ──────────────────────────────────────
function synthesizeRecommendation(
  ctx: MarketContext,
  alfred: PersonaAssessment,
  jarvis: PersonaAssessment,
  ind: ComputedIndicators
): UnifiedRecommendation {
  const { vwap, bb } = ind;
  const lastPrice = ctx.candles.length > 0 ? ctx.candles[ctx.candles.length - 1].close : 0;

  // Alfred veto
  if (alfred.vetoPower && alfred.riskScore > 80) {
    return {
      action: 'VETO',
      confidence: alfred.riskScore,
      outcome: 'CAPITAL_PRESERVATION',
      directive: 'SYSTEM DEFENSE',
      councilNote: `Alfred has exercised veto authority. Risk score ${alfred.riskScore}/100 exceeds the capital preservation threshold. No new positions until conditions normalize.`,
    };
  }

  const bothBullish = alfred.stance === 'bullish' && jarvis.stance === 'bullish';
  const bothBearish = alfred.stance === 'bearish' && jarvis.stance === 'bearish';
  const alfredCaution = alfred.stance === 'caution';

  if (bothBullish) {
    const entryZone = vwap ? `$${(vwap.value * 0.998).toFixed(2)} – $${(vwap.value * 1.002).toFixed(2)}` : `near $${lastPrice.toFixed(2)}`;
    const invalidation = bb ? `$${bb.lower.toFixed(2)}` : `below recent swing low`;
    const tp1 = bb ? `$${bb.upper.toFixed(2)}` : `+3% from entry`;
    const tp2 = `+${((alfred.riskScore < 50 ? 2 : 1.5) * 2).toFixed(1)}R`;
    return {
      action: 'BUY',
      confidence: Math.round((100 - alfred.riskScore + (100 - jarvis.riskScore)) / 2),
      outcome: 'UNIFIED_BULLISH',
      directive: 'TACTICAL ACCELERATION',
      entry: { zone: entryZone, note: 'VWAP reclaim or pullback into middle Bollinger' },
      invalidation: { level: invalidation, note: 'Below lower Bollinger Band — invalidates thesis' },
      targets: [
        { label: 'Target 1', level: tp1, rr: '1:1.5' },
        { label: 'Target 2', level: tp2, rr: '1:3.0' },
      ],
      councilNote: `Unified bull consensus. Alfred clears with Risk Score ${alfred.riskScore}/100. J.A.R.V.I.S. momentum vector at ${100 - jarvis.riskScore}/100. Disciplined entry recommended.`,
    };
  }

  if (bothBearish) {
    return {
      action: 'SELL',
      confidence: Math.round((alfred.riskScore + jarvis.riskScore) / 2),
      outcome: 'UNIFIED_BEARISH',
      directive: 'FORTIFIED CAUTION',
      councilNote: `Unified bear consensus. Reduce or avoid long exposure. Alfred Risk Score ${alfred.riskScore}/100. J.A.R.V.I.S. momentum vector at ${100 - jarvis.riskScore}/100.`,
    };
  }

  if (alfredCaution) {
    return {
      action: 'WATCH',
      confidence: 50,
      outcome: 'DIVERGENCE_ALERT',
      directive: 'FORTIFIED CAUTION',
      councilNote: `Alfred flags caution (Risk ${alfred.riskScore}/100). J.A.R.V.I.S. is ${jarvis.stance} but Alfred's governance requires confirmation before commit. Watch for a lower-risk entry.`,
    };
  }

  return {
    action: 'HOLD',
    confidence: 40,
    outcome: 'STRATEGIC_HEDGE',
    directive: 'DISCIPLINED ACCUMULATION',
    councilNote: `Mixed signals. Alfred ${alfred.stance} at Risk ${alfred.riskScore}/100, J.A.R.V.I.S. ${jarvis.stance} at Momentum ${100 - jarvis.riskScore}/100. No high-probability setup detected. Patience is the trade.`,
  };
}

// ─── Main Council Runner ──────────────────────────────────────────────────────
export function runCouncilDebate(ctx: MarketContext): CouncilDebate {
  const ind = extractIndicators(ctx.candles);

  if (ctx.candles.length === 0) {
    return {
      timestamp: Date.now(),
      symbol: ctx.symbol,
      alfredAssessment: {
        persona: 'alfred',
        stance: 'neutral',
        riskScore: 20,
        headline: 'Awaiting market telemetry',
        analysis: 'Master Ritish, awaiting candle telemetry to initiate risk governance.',
        keySignals: ['Awaiting price series data'],
        vetoPower: false,
      },
      jarvisAssessment: {
        persona: 'jarvis',
        stance: 'neutral',
        riskScore: 50,
        headline: 'Telemetry channels offline',
        analysis: 'Sir, standing by for candle data feeds.',
        keySignals: ['Awaiting data feeds'],
      },
      unifiedRecommendation: {
        action: 'WATCH',
        confidence: 50,
        councilNote: 'Council awaiting market data.',
        outcome: 'STRATEGIC_HEDGE',
        directive: 'DISCIPLINED ACCUMULATION',
      },
      computedIndicators: ind,
    };
  }

  const alfred = runAlfred(ctx, ind);
  const jarvis = runJarvis(ctx, ind);
  const unified = synthesizeRecommendation(ctx, alfred, jarvis, ind);

  return {
    timestamp: Date.now(),
    symbol: ctx.symbol,
    alfredAssessment: alfred,
    jarvisAssessment: jarvis,
    unifiedRecommendation: unified,
    computedIndicators: ind,
  };
}

/**
 * Interactive Council Consultation Method
 */
export function consultCouncil(
  query: string,
  ctx: MarketContext,
  debate: CouncilDebate | null
): CouncilConsultationResponse {
  // If we have a debate, create an adapter assessment for the core engine
  const currentAssessment: CouncilAssessment | null = debate
    ? {
        timestamp: debate.timestamp,
        tokenSymbol: debate.symbol,
        currentPrice: ctx.candles.length > 0 ? ctx.candles[ctx.candles.length - 1].close : 0,
        alfred: {
          speaker: 'Alfred Pennyworth',
          salutation: 'Master Ritish',
          riskDeficitScore: debate.alfredAssessment.riskScore,
          commentary: debate.alfredAssessment.analysis,
          keyConcern: debate.alfredAssessment.headline,
          actionAdvice: debate.alfredAssessment.keySignals[0] || 'Maintain disciplined stops',
          vetoActive: !!debate.alfredAssessment.vetoPower,
        },
        jarvis: {
          speaker: 'J.A.R.V.I.S.',
          salutation: 'Sir',
          momentumVector: 100 - debate.jarvisAssessment.riskScore,
          commentary: debate.jarvisAssessment.analysis,
          technicalCatalyst: debate.jarvisAssessment.headline,
          executionPlan: debate.jarvisAssessment.keySignals[0] || 'Monitor telemetry',
        },
        consensus: {
          directive: (debate.unifiedRecommendation as any).directive || 'DISCIPLINED ACCUMULATION',
          confidence: debate.unifiedRecommendation.confidence,
          summary: debate.unifiedRecommendation.councilNote,
          action: debate.unifiedRecommendation.action as ActionDirective,
        },
      }
    : null;

  return coreConsultCouncil(query, { symbol: ctx.symbol, candles: ctx.candles, ticker: ctx.ticker }, currentAssessment);
}
