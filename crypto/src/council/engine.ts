/**
 * ============================================================================
 * Crypto Labs - Dual Executive Council Advisory Engine (Milestone 4)
 * ============================================================================
 * CO-01: Alfred Pennyworth Persona (Capital Governance & Risk Deficit Score)
 * CO-02: J.A.R.V.I.S. Persona (Technical Telemetry & Momentum Vector)
 * CO-03: Consensus & Divergence Matrix (Directives & Outcomes)
 * CO-04: Dual Advisory Data Contracts (Confidence & Trade Structuring)
 */

import type { MarketTicker, OHLCV, MACDResult, BollingerBandsResult } from '../types/market';
import type {
  CouncilAssessment,
  CouncilDirective,
  SynthesisOutcome,
  ActionDirective,
  CouncilConsensus,
  TradeStructuring,
  CouncilConsultationResponse,
} from '../types/council';
import {
  buildAlfredCommentary,
  buildJarvisCommentary,
  getRiskTier,
} from './personas';

export function calculateAlfredRisk(
  _ticker: MarketTicker,
  _latestCandle: OHLCV,
  rsi: number,
  _macd: MACDResult,
  bb: BollingerBandsResult,
  liquidityUsd: number,
  _vwap?: number
): number {
  let riskScore = 20;

  // 1. RSI extremes
  if (rsi > 70) riskScore += 30;
  else if (rsi < 30) riskScore += 15;

  // 2. Bollinger Band extreme extension
  if (bb && bb.percentB !== null && bb.percentB !== undefined) {
    if (bb.percentB > 0.9 || bb.percentB < 0.1) {
      riskScore += 25;
    }
  }

  // 3. Liquidity risk
  if (liquidityUsd < 1_000_000) {
    riskScore += 50;
  } else if (liquidityUsd < 5_000_000) {
    riskScore += 25;
  }

  return Math.min(100, Math.max(0, Math.round(riskScore)));
}

export function calculateJarvisMomentum(
  _ticker: MarketTicker,
  _latestCandle: OHLCV,
  rsi: number,
  macd: MACDResult,
  _bb: BollingerBandsResult,
  _vwap?: number
): number {
  let momentum = 0;

  // 1. MACD histogram impulse
  if (macd && macd.histogram !== null && macd.histogram !== undefined) {
    momentum = Math.min(100, Math.max(-100, macd.histogram * 10));
  }

  // 2. RSI velocity contribution
  if (rsi > 55) momentum += 20;
  if (rsi < 45) momentum -= 20;

  return Math.min(100, Math.max(-100, Math.round(momentum)));
}

export function synthesizeConsensus(
  riskScore: number,
  momentum: number,
  liquidityUsd: number,
  rsi: number,
  bb: BollingerBandsResult,
  currentPrice: number,
  vwap?: number
): CouncilConsensus {
  let directive: CouncilDirective = 'DISCIPLINED ACCUMULATION';
  let outcome: SynthesisOutcome = 'STRATEGIC_HEDGE';
  let action: ActionDirective = 'MONITOR';
  let conflictResolved = false;
  let conflictNote: string | undefined;

  if (riskScore >= 85 || liquidityUsd < 1_000_000) {
    directive = 'SYSTEM DEFENSE';
    outcome = 'CAPITAL_PRESERVATION';
    action = 'DEFEND_CAPITAL';
    conflictResolved = true;
    conflictNote = 'Alfred executive veto ratified: capital preservation overrides quantitative momentum.';
  } else if (momentum > 40 && riskScore < 80) {
    directive = 'TACTICAL ACCELERATION';
    outcome = 'UNIFIED_BULLISH';
    action = 'ACCUMULATE';
  } else if (riskScore >= 50 && momentum <= 0) {
    directive = 'FORTIFIED CAUTION';
    outcome = 'UNIFIED_BEARISH';
    action = 'CAUTION';
  } else if (riskScore >= 60 && momentum > 0) {
    // Challenger 1: High risk divergence evaluated before generic moderate momentum (>30)
    directive = 'FORTIFIED CAUTION';
    outcome = 'DIVERGENCE_ALERT';
    action = rsi >= 75 ? 'TAKE_PROFIT' : 'HEDGE';
    conflictResolved = true;
    conflictNote = 'Divergence resolved: J.A.R.V.I.S. momentum tempered by Alfred volatility risk alert.';
  } else if (momentum > 30 && riskScore < 60) {
    directive = 'TACTICAL ACCELERATION';
    outcome = 'UNIFIED_BULLISH';
    action = 'ACCUMULATE';
  } else {
    directive = 'DISCIPLINED ACCUMULATION';
    outcome = 'STRATEGIC_HEDGE';
    action = 'MONITOR';
  }

  // Calibrated Confidence Formula: strictly bounded [20, 99]
  const agreement = (momentum + 50) / 2;
  const delta = Math.abs(riskScore - agreement);
  const rawConfidence = Math.round(100 - delta * 0.4);
  const confidence = Math.max(20, Math.min(99, rawConfidence));

  // Trade Structuring
  const vwapRef = vwap || currentPrice;
  const entryLow = Math.min(vwapRef, (bb && bb.middle) || currentPrice * 0.99);
  const entryHigh = Math.max(vwapRef, (bb && bb.middle) || currentPrice * 1.01);
  const invalidation = bb && bb.lower > 0 && bb.lower < currentPrice ? bb.lower : currentPrice * 0.95;
  const tp1 = bb && bb.upper > currentPrice ? bb.upper : currentPrice * 1.05;
  const tp2 = currentPrice * 1.10;

  const tradeStructuring: TradeStructuring = {
    entryZone: `$${entryLow.toFixed(2)} – $${entryHigh.toFixed(2)}`,
    invalidationLevel: `$${invalidation.toFixed(2)}`,
    target1: { label: 'Target 1 (Upper BB)', level: `$${tp1.toFixed(2)}`, rr: '1:1.5' },
    target2: { label: 'Target 2 (Expansion)', level: `$${tp2.toFixed(2)}`, rr: '1:3.0' },
  };

  const summary = `Dual Council consensus: ${directive} under active telemetry.`;

  return {
    directive,
    outcome,
    action,
    confidence,
    summary,
    conflictResolved,
    conflictNote,
    tradeStructuring,
  };
}

/**
 * PROJECT.md § 3 Interface Contract Entrypoint
 */
export function generateCouncilBriefing(
  ticker: MarketTicker,
  latestCandle: OHLCV,
  rsi: number,
  macd: MACDResult,
  bb: BollingerBandsResult,
  liquidityUsd: number,
  vwap?: number
): CouncilAssessment {
  const currentPrice = ticker.price ?? latestCandle.close;
  const priceVsVwap: 'above' | 'below' | 'at' = vwap
    ? (currentPrice > vwap * 1.001 ? 'above' : currentPrice < vwap * 0.999 ? 'below' : 'at')
    : 'at';

  const riskScore = calculateAlfredRisk(ticker, latestCandle, rsi, macd, bb, liquidityUsd, vwap);
  const momentum = calculateJarvisMomentum(ticker, latestCandle, rsi, macd, bb, vwap);
  const consensus = synthesizeConsensus(riskScore, momentum, liquidityUsd, rsi, bb, currentPrice, vwap);

  const alfredTexts = buildAlfredCommentary(ticker, riskScore, rsi, bb, liquidityUsd, priceVsVwap);
  const jarvisTexts = buildJarvisCommentary(ticker, momentum, rsi, macd, bb, priceVsVwap);

  return {
    timestamp: latestCandle.time,
    tokenSymbol: ticker.symbol,
    currentPrice,
    alfred: {
      speaker: 'Alfred Pennyworth',
      salutation: 'Master Ritish',
      riskDeficitScore: riskScore,
      commentary: alfredTexts.commentary,
      keyConcern: alfredTexts.keyConcern,
      actionAdvice: alfredTexts.actionAdvice,
      riskTier: getRiskTier(riskScore),
      keySignals: alfredTexts.keySignals,
      vetoActive: riskScore >= 80 || liquidityUsd < 1_000_000,
    },
    jarvis: {
      speaker: 'J.A.R.V.I.S.',
      salutation: 'Sir',
      momentumVector: momentum,
      commentary: jarvisTexts.commentary,
      technicalCatalyst: jarvisTexts.technicalCatalyst,
      executionPlan: jarvisTexts.executionPlan,
      keySignals: jarvisTexts.keySignals,
      telemetryMetrics: jarvisTexts.telemetryMetrics,
    },
    consensus: {
      directive: consensus.directive,
      confidence: consensus.confidence,
      summary: consensus.summary,
      outcome: consensus.outcome,
      action: consensus.action,
      tradeStructuring: consensus.tradeStructuring,
    },
  };
}

/**
 * Interactive Council Consultation Engine
 */
export function consultCouncil(
  query: string,
  marketContext: { symbol: string; candles?: OHLCV[]; ticker?: MarketTicker },
  currentAssessment?: CouncilAssessment | null
): CouncilConsultationResponse {
  const symbol = marketContext.symbol || 'BTC/USDT';
  const q = query.toLowerCase();

  let detectedIntent: CouncilConsultationResponse['detectedIntent'] = 'GENERAL_OUTLOOK';
  if (q.includes('leverage') || q.includes('margin') || q.includes('size') || q.includes('allocation') || /\d+x/i.test(q)) {
    detectedIntent = 'LEVERAGE_SIZING';
  } else if (q.includes('risk') || q.includes('safe') || q.includes('loss') || q.includes('downside') || q.includes('protect') || q.includes('veto') || q.includes('drawdown')) {
    detectedIntent = 'RISK_DEFENSE';
  } else if (q.includes('entry') || q.includes('buy') || q.includes('target') || q.includes('momentum') || q.includes('breakout') || q.includes('rsi') || q.includes('macd')) {
    detectedIntent = 'MOMENTUM_EXECUTION';
  } else if (q.includes('profit') || q.includes('sell') || q.includes('exit') || q.includes('tp') || q.includes('take profit')) {
    detectedIntent = 'PROFIT_TAKING';
  }

  const riskScore = currentAssessment ? currentAssessment.alfred.riskDeficitScore : 40;
  const momentum = currentAssessment ? currentAssessment.jarvis.momentumVector : 20;

  let alfredReply = '';
  let jarvisReply = '';
  let suggestedAction: ActionDirective = currentAssessment?.consensus.action || 'MONITOR';

  switch (detectedIntent) {
    case 'LEVERAGE_SIZING':
      alfredReply = `Master Ritish, entertaining high leverage under prevailing market uncertainty is reckless. With our risk deficit score at ${riskScore}/100, capital preservation strictly mandates capping exposure below 2.0% of net portfolio reserves.`;
      jarvisReply = `Sir, telemetry models confirm that excessive leverage degrades survival probability. Algorithmic sizing recommends maximum 2x–3x tactical leverage only upon confirmed breakout clearance, with hard invalidation stops programmed immediately.`;
      suggestedAction = riskScore > 60 ? 'CAUTION' : 'MONITOR';
      break;

    case 'RISK_DEFENSE':
      alfredReply = `Master Ritish, capital protection remains our cardinal directive. On ${symbol}, risk score stands at ${riskScore}/100. I advise establishing strict stop governance and resisting premature exposure.`;
      jarvisReply = `Sir, risk telemetry indicates dynamic volatility vectors. Invalidation support levels have been mapped to defend principal against sudden order book depletion.`;
      suggestedAction = riskScore >= 75 ? 'DEFEND_CAPITAL' : 'CAUTION';
      break;

    case 'MOMENTUM_EXECUTION':
      alfredReply = `Master Ritish, while J.A.R.V.I.S. observes momentum acceleration, prudence dictates waiting for price to reclaim and defend key structural levels. We do not chase green candles into resistance.`;
      jarvisReply = `Sir, algorithmic momentum vector registers at ${momentum > 0 ? '+' : ''}${momentum}/100. Signal parameters confirm constructive flow. Entry coordinates and risk-adjusted targets have been computed and are standing by for execution.`;
      suggestedAction = momentum > 40 && riskScore < 60 ? 'ACCUMULATE' : 'MONITOR';
      break;

    case 'PROFIT_TAKING':
      alfredReply = `Master Ritish, locking in gains is the highest form of discipline. The market will always offer another trade, but realized profits are irrevocable. I recommend scaling out 50% at the upper band.`;
      jarvisReply = `Sir, telemetry indicates exhaustion probabilities near the upper Bollinger envelope. Staggered limit sell orders with a 1:2 R/R ratio will optimize capital extraction while preserving trailing exposure.`;
      suggestedAction = 'TAKE_PROFIT';
      break;

    default:
      alfredReply = `Master Ritish, regarding ${symbol}: with the council risk deficit currently at ${riskScore}/100, our priority must be disciplined posture. Patient observation is far wiser than forced action.`;
      jarvisReply = `Sir, market telemetry for ${symbol} outputs a composite momentum vector of ${momentum > 0 ? '+' : ''}${momentum}/100. Systems are scanning order flow and volatility envelopes to detect high-probability setups.`;
      suggestedAction = currentAssessment?.consensus.action || 'MONITOR';
      break;
  }

  return {
    query,
    detectedSymbol: symbol,
    detectedIntent,
    alfredReply,
    jarvisReply,
    suggestedAction,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}
