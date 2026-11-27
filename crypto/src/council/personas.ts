/**
 * ============================================================================
 * Crypto Labs - Dual Executive Council Personas (CO-01 & CO-02)
 * ============================================================================
 * Implements persona generators and tone matrices for:
 * 1. Alfred Pennyworth (Chief of Staff & Risk Governor)
 * 2. J.A.R.V.I.S. (Chief Technology Officer & Quantitative Telemetry)
 */

import type { MarketTicker, MACDResult, BollingerBandsResult } from '../types/market';
import type { RiskTier, JarvisTelemetryMetrics } from '../types/council';

export function getRiskTier(score: number): RiskTier {
  if (score >= 80) return 'CRITICAL';
  if (score >= 60) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

export interface AlfredCommentaryResult {
  commentary: string;
  headline: string;
  keyConcern: string;
  actionAdvice: string;
  keySignals: string[];
}

export function buildAlfredCommentary(
  ticker: MarketTicker,
  riskScore: number,
  rsi: number,
  bb: BollingerBandsResult,
  liquidityUsd: number,
  priceVsVwap: 'above' | 'below' | 'at' = 'at'
): AlfredCommentaryResult {
  const keySignals: string[] = [];

  if (liquidityUsd < 1_000_000) {
    keySignals.push(`Critical liquidity deficit: $${(liquidityUsd / 1000).toFixed(0)}k TVL — severe slippage and exit bottleneck`);
  } else if (liquidityUsd < 5_000_000) {
    keySignals.push(`Sub-optimal pool TVL: $${(liquidityUsd / 1e6).toFixed(2)}M — monitor fill quality and slippage`);
  }

  if (rsi >= 75) {
    keySignals.push(`RSI extended at ${rsi.toFixed(1)} — mean reversion risk`);
  } else if (rsi <= 25) {
    keySignals.push(`RSI capitulation at ${rsi.toFixed(1)} — volatility exhaustion`);
  }

  if (bb.percentB !== null) {
    if (bb.percentB > 0.95) {
      keySignals.push(`Price pressing upper Bollinger Band (%B ${bb.percentB.toFixed(2)})`);
    } else if (bb.percentB < 0.05) {
      keySignals.push(`Price depressed below lower Bollinger Band (%B ${bb.percentB.toFixed(2)})`);
    }
  }

  if (bb.bandwidth < 3.0 && bb.bandwidth > 0) {
    keySignals.push(`Bollinger Bandwidth compression (${bb.bandwidth.toFixed(2)}%) — volatility expansion pending`);
  }

  if (priceVsVwap === 'below') {
    keySignals.push('Trading below session VWAP — sell-side pressure dominant');
  } else if (priceVsVwap === 'above') {
    keySignals.push('Defending session VWAP anchor — buyers in control');
  }

  let headline: string;
  let commentary: string;
  let keyConcern: string;
  let actionAdvice: string;

  if (riskScore >= 80 || liquidityUsd < 1_000_000) {
    headline = 'Capital Preservation Emergency — Executive Veto Active';
    keyConcern = liquidityUsd < 1_000_000
      ? `Acutely deficient pool depth ($${(liquidityUsd / 1000).toFixed(0)}k TVL) — unacceptable slippage and exit bottleneck.`
      : `Extreme tail risk drawdown envelope (Risk Deficit: ${riskScore}/100).`;
    actionAdvice = 'Tighten protective stops, enforce defensive trailing exits, and cap tranche sizing at 1.5%.';
    commentary = `Master Ritish, capital preservation remains our cardinal duty. With risk score at ${riskScore}/100 and market telemetry under severe duress, I must advise caution: market structure does not support reckless exposure. Prudent governance demands strict capital preservation until conditions normalize.`;
  } else if (riskScore >= 60) {
    headline = 'Elevated Risk Conditions — Defensive Posture Mandatory';
    keyConcern = rsi >= 70
      ? `Overextended momentum (RSI ${rsi.toFixed(1)}) — high mean-reversion exhaustion risk.`
      : 'Heightened volatility envelope and elevated tail-risk drawdown profile.';
    actionAdvice = 'Tighten protective stops, enforce defensive trailing exits, and cap tranche sizing at 1.5%.';
    commentary = `Master Ritish, telemetry on ${ticker.symbol} indicates an elevated risk profile of ${riskScore}/100. If I may suggest, standing aside or reducing active exposure preserves capital for when the odds are decisively in our favour.`;
  } else if (riskScore <= 35) {
    headline = 'Constructive Governance Parameters — Controlled Deployment Viable';
    keyConcern = 'Moderate macro exposure with manageable capital parameters.';
    actionAdvice = 'Maintain disciplined tranche sizing, allocate strictly within risk limits, and honor VWAP governance.';
    commentary = `Master Ritish, the capital parameters for ${ticker.symbol} appear constructive. Risk profile stands comfortably at ${riskScore}/100. Standard tranche allocation with strict adherence to stop-loss governance is permissible.`;
  } else {
    headline = 'Balanced Macro Profile — Vigilant Monitoring Required';
    keyConcern = 'Intermediate consolidation volatility with potential directional coiling.';
    actionAdvice = 'Maintain disciplined tranche sizing and honor structural invalidation levels.';
    commentary = `Master Ritish, ${ticker.symbol} presents a balanced risk picture at ${riskScore}/100. Neither reckless nor entirely unburdened, disciplined patience will best serve our strategic objectives.`;
  }

  return { commentary, headline, keyConcern, actionAdvice, keySignals };
}

export interface JarvisCommentaryResult {
  commentary: string;
  headline: string;
  technicalCatalyst: string;
  executionPlan: string;
  keySignals: string[];
  telemetryMetrics: JarvisTelemetryMetrics;
}

export function buildJarvisCommentary(
  ticker: MarketTicker,
  momentumVector: number,
  rsi: number,
  macd: MACDResult,
  bb: BollingerBandsResult,
  priceVsVwap: 'above' | 'below' | 'at' = 'at'
): JarvisCommentaryResult {
  const keySignals: string[] = [];

  if (macd) {
    keySignals.push(`MACD Line: ${macd.macd.toFixed(2)} | Signal: ${macd.signal.toFixed(2)} | Hist: ${macd.histogram >= 0 ? '+' : ''}${macd.histogram.toFixed(4)}`);
  }
  keySignals.push(`RSI Wilder RMA: ${rsi.toFixed(2)} [${rsi > 60 ? 'BULL' : rsi < 40 ? 'BEAR' : 'NEUTRAL'}]`);
  if (bb) {
    keySignals.push(`Bollinger Bands: [${bb.lower.toFixed(2)} | ${bb.middle.toFixed(2)} | ${bb.upper.toFixed(2)}] — BW: ${bb.bandwidth.toFixed(2)}%`);
  }
  if (priceVsVwap === 'above') {
    keySignals.push('Price tracking above session VWAP — algorithmic momentum supportive');
  } else if (priceVsVwap === 'below') {
    keySignals.push('Price suppressed below session VWAP — sell-side pressure dominant');
  }

  const bandwidth = bb?.bandwidth ?? 5.0;
  let complexityRegime: 'LOW_ENTROPY' | 'TRANSITIONAL' | 'HIGH_ENTROPY' = 'TRANSITIONAL';
  if (bandwidth > 12.0 || Math.abs(momentumVector) > 60 || (priceVsVwap === 'below' && momentumVector > 20)) {
    complexityRegime = 'HIGH_ENTROPY';
  } else if (bandwidth < 4.0) {
    complexityRegime = 'LOW_ENTROPY';
  }

  let executionMode: 'RE_ACT_LOOP' | 'SCHEDULED_SWEEP' | 'FAST_TRIAGE' = 'SCHEDULED_SWEEP';
  if (complexityRegime === 'HIGH_ENTROPY') {
    executionMode = 'RE_ACT_LOOP';
  } else if (complexityRegime === 'LOW_ENTROPY') {
    executionMode = 'FAST_TRIAGE';
  }

  const safeMomentum = Math.abs(Number.isFinite(momentumVector) ? momentumVector : 0);
  const inferenceLatencyMs = Number((0.42 + (safeMomentum % 7) * 0.08).toFixed(2));
  const intelligencePerWattScore = Number((92.4 + (safeMomentum % 10) * 0.5).toFixed(1));

  let thought = '';
  let action = '';
  let observation = '';

  if (momentumVector > 40) {
    thought = `Momentum velocity positive (+${momentumVector.toFixed(1)}). MACD clearing zero-line; buy delta dominant.`;
    action = 'Route execution to breakout accumulation tranche targeting upper Bollinger envelope.';
    observation = `Constructive RSI (${rsi.toFixed(1)}), VWAP posture (${priceVsVwap}), bandwidth at ${bandwidth.toFixed(2)}%.`;
  } else if (momentumVector < -40) {
    thought = `Negative velocity confirmed (${momentumVector.toFixed(1)}). Seller pressure driving breakdown cascade.`;
    action = 'Deploy defensive hedge posture with hard invalidation stops anchored above VWAP.';
    observation = `RSI oversold/bearish (${rsi.toFixed(1)}), negative MACD histogram, VWAP posture (${priceVsVwap}).`;
  } else {
    thought = `Oscillator telemetry neutral (${momentumVector >= 0 ? '+' : ''}${momentumVector.toFixed(1)}). Consolidation compression active.`;
    action = 'Maintain passive monitoring loop; wait for volatility breakout trigger.';
    observation = `Range-bound RSI (${rsi.toFixed(1)}), coiling bandwidth (${bandwidth.toFixed(2)}%), VWAP parity.`;
  }

  const telemetryMetrics: JarvisTelemetryMetrics = {
    inferenceLatencyMs,
    complexityRegime,
    executionMode,
    intelligencePerWattScore,
    engineBackend: 'Ollama-Hybrid-Qwen2.5 / Gemini-Cloud',
    thoughtLoopTrace: {
      thought,
      action,
      observation,
    },
  };

  keySignals.push(`ReAct Loop [${executionMode}]: ${thought}`);

  let headline: string;
  let commentary: string;
  let technicalCatalyst: string;
  let executionPlan: string;

  if (bb && bb.bandwidth < 3.5 && bb.bandwidth > 0) {
    technicalCatalyst = `Bollinger Band squeeze coiling (BW ${bb.bandwidth.toFixed(2)}%) — impending multi-sigma volatility breakout.`;
  } else if (macd && macd.histogram > 2.0) {
    technicalCatalyst = `Bullish MACD histogram divergence (+${macd.histogram.toFixed(2)}) with zero-line clearance.`;
  } else if (macd && macd.histogram < -2.0) {
    technicalCatalyst = `Bearish MACD histogram acceleration (${macd.histogram.toFixed(2)}) with expanding negative delta.`;
  } else if (rsi > 60) {
    technicalCatalyst = `RSI Wilder RMA in high-velocity accumulation band (${rsi.toFixed(1)}).`;
  } else if (momentumVector > 0) {
    technicalCatalyst = 'Bullish MACD histogram divergence';
  } else {
    technicalCatalyst = 'Bearish consolidation pressure';
  }

  if (momentumVector > 40) {
    headline = 'Algorithmic Vectors Signal Positive Acceleration';
    executionPlan = 'Scale into breakout trajectory with 1:2.5 risk/reward targeting upper Bollinger expansion.';
    commentary = `Sir, telemetry indicates momentum vectors are aligning with high statistical confidence on ${ticker.symbol}. Algorithmic velocity clocks at +${momentumVector.toFixed(1)}/100. Subsystems are primed for rapid execution, with MACD histogram clearing zero and RSI sustaining constructive buy pressure.`;
  } else if (momentumVector < -40) {
    headline = 'Negative Velocity Dominance — Downward Vector Active';
    executionPlan = 'Execute tactical short or hedge long delta, anchoring protective stops above VWAP.';
    commentary = `Sir, multi-factor telemetry registers negative directional velocity at ${momentumVector.toFixed(1)}/100. MACD negative expansion confirms seller momentum. I recommend a defensive posture or algorithmic hedging to insulate our positions.`;
  } else {
    headline = 'Telemetry Nominal — Oscillator Telemetry in Range-Bound Mode';
    executionPlan = 'Await confirmation tick above session VWAP before triggering automated entry sequences.';
    commentary = `Sir, all systems nominal. Momentum vector is currently reading at ${momentumVector >= 0 ? '+' : ''}${momentumVector.toFixed(1)}/100. Probability matrices suggest awaiting a clean volatility expansion trigger prior to capital deployment.`;
  }

  return { commentary, headline, technicalCatalyst, executionPlan, keySignals, telemetryMetrics };
}
