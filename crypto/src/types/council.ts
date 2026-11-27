/**
 * ============================================================================
 * Crypto Labs - Dual Executive Council Domain Types (Milestone 4)
 * ============================================================================
 */

import type { RSIResult, MACDResult, BollingerBandsResult, VWAPResult } from './market';

export interface ComputedIndicators {
  rsi: RSIResult | null;
  macd: MACDResult | null;
  bb: BollingerBandsResult | null;
  vwap: VWAPResult | null;
  priceVsVwap: 'above' | 'below' | 'at';
  volumeSpike: boolean;
  recentPriceChange: number;
}

/**
 * PROJECT.md § 3 Interface Contract Directives
 */
export type CouncilDirective =
  | 'FORTIFIED CAUTION'
  | 'TACTICAL ACCELERATION'
  | 'DISCIPLINED ACCUMULATION'
  | 'SYSTEM DEFENSE';

/**
 * Milestone 4 Synthesis Matrix Classifications
 */
export type SynthesisOutcome =
  | 'UNIFIED_BULLISH'
  | 'UNIFIED_BEARISH'
  | 'STRATEGIC_HEDGE'
  | 'DIVERGENCE_ALERT'
  | 'CAPITAL_PRESERVATION';

export type RiskTier = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ActionDirective =
  | 'ACCUMULATE'
  | 'CAUTION'
  | 'DEFEND_CAPITAL'
  | 'TAKE_PROFIT'
  | 'MONITOR'
  | 'HEDGE'
  | 'BUY'
  | 'SELL'
  | 'HOLD'
  | 'WATCH'
  | 'VETO';

export type CanonicalDirective =
  | 'ACCUMULATE'
  | 'CAUTION'
  | 'DEFEND_CAPITAL'
  | 'TAKE_PROFIT'
  | 'MONITOR'
  | 'HEDGE'
  | 'VETO';

export interface AlfredAssessment {
  speaker: 'Alfred Pennyworth';
  salutation: 'Master Ritish';
  riskDeficitScore: number; // 0 (safe) - 100 (critical risk)
  commentary: string;
  keyConcern: string;
  actionAdvice: string;
  riskTier?: RiskTier;
  keySignals?: string[];
  vetoActive?: boolean;
}

export interface JarvisTelemetryMetrics {
  inferenceLatencyMs: number;
  complexityRegime: 'LOW_ENTROPY' | 'TRANSITIONAL' | 'HIGH_ENTROPY';
  executionMode: 'RE_ACT_LOOP' | 'SCHEDULED_SWEEP' | 'FAST_TRIAGE';
  intelligencePerWattScore: number;
  engineBackend: string;
  thoughtLoopTrace?: {
    thought: string;
    action: string;
    observation: string;
  };
}

export interface JarvisAssessment {
  speaker: 'J.A.R.V.I.S.';
  salutation: 'Sir';
  momentumVector: number; // -100 (strong bear) to +100 (strong bull)
  commentary: string;
  technicalCatalyst: string;
  executionPlan: string;
  keySignals?: string[];
  telemetryMetrics?: JarvisTelemetryMetrics;
}

export interface TradeStructuring {
  entryZone: string;
  invalidationLevel: string;
  target1: { label: string; level: string; rr: string };
  target2: { label: string; level: string; rr: string };
}

export interface CouncilConsensus {
  directive: CouncilDirective;
  confidence: number; // 20 - 99%
  summary: string;
  outcome?: SynthesisOutcome;
  action?: ActionDirective;
  conflictResolved?: boolean;
  conflictNote?: string;
  tradeStructuring?: TradeStructuring;
}

/**
 * PROJECT.md § 3 Interface Contract
 */
export interface CouncilAssessment {
  timestamp: number;
  tokenSymbol: string;
  currentPrice: number;
  alfred: AlfredAssessment;
  jarvis: JarvisAssessment;
  consensus: CouncilConsensus;
}

export interface CouncilAssessmentRecord {
  id: string;
  timestamp: number;
  symbol: string;
  timeframe: string;
  price: number;
  outcome: SynthesisOutcome;
  action: ActionDirective;
  confidence: number;
  riskScore: number;
  momentumVector: number;
  alfredStance: 'bullish' | 'bearish' | 'neutral' | 'caution';
  jarvisStance: 'bullish' | 'bearish' | 'neutral' | 'caution';
  alfredHeadline: string;
  jarvisHeadline: string;
  summary: string;
}

export interface ConsultationMessage {
  id: string;
  sender: 'user' | 'alfred' | 'jarvis' | 'consensus';
  speakerName: string;
  text: string;
  timestamp: string;
  tokenContext?: string;
  directive?: string;
}

export interface CouncilConsultationResponse {
  query: string;
  detectedSymbol: string;
  detectedIntent: 'RISK_DEFENSE' | 'MOMENTUM_EXECUTION' | 'LEVERAGE_SIZING' | 'PROFIT_TAKING' | 'GENERAL_OUTLOOK';
  alfredReply: string;
  jarvisReply: string;
  suggestedAction: ActionDirective;
  timestamp: string;
}

export interface NormalizedCouncilData {
  symbol: string;
  timestamp: number;
  directive: CanonicalDirective;
  rawDirective: string;
  confidence: number;
  summary: string;
  alfred: {
    speaker: string;
    salutation: string;
    riskScore: number;
    headline: string;
    analysis: string;
    keySignals: string[];
    keyConcern?: string;
    actionAdvice?: string;
    vetoActive: boolean;
  };
  jarvis: {
    speaker: string;
    salutation: string;
    momentumVector: number;
    headline: string;
    analysis: string;
    keySignals: string[];
    technicalCatalyst?: string;
    executionPlan?: string;
    telemetryMetrics?: JarvisTelemetryMetrics;
  };
  tradePlan?: {
    entryZone?: string;
    invalidation?: string;
    targets?: Array<{ label: string; level: string; rr: string }>;
  };
  indicators?: ComputedIndicators;
}

/**
 * Normalizes either CouncilDebate or CouncilAssessment into NormalizedCouncilData
 */
export function normalizeCouncilData(
  data: any,
  symbol: string
): NormalizedCouncilData | null {
  if (!data) return null;

  // Case A: Shape matches CouncilDebate
  if (data.alfredAssessment && data.unifiedRecommendation) {
    const alfred = data.alfredAssessment;
    const jarvis = data.jarvisAssessment;
    const unified = data.unifiedRecommendation;

    let canonicalDir: CanonicalDirective = 'MONITOR';
    const act = (unified.action || '').toUpperCase();
    if (act === 'BUY' || act === 'ACCUMULATE' || act.includes('ACCELERATION') || act.includes('ACCUMULATION')) {
      canonicalDir = 'ACCUMULATE';
    } else if (act === 'VETO' || alfred.vetoPower) {
      canonicalDir = 'VETO';
    } else if (act === 'SELL' || act === 'DEFEND_CAPITAL' || act.includes('DEFENSE')) {
      canonicalDir = 'DEFEND_CAPITAL';
    } else if (act === 'WATCH' || act === 'CAUTION' || act.includes('CAUTION')) {
      canonicalDir = 'CAUTION';
    } else if (act === 'TAKE_PROFIT') {
      canonicalDir = 'TAKE_PROFIT';
    } else if (act === 'HEDGE') {
      canonicalDir = 'HEDGE';
    }

    const momentumVec = jarvis.riskScore !== undefined ? 100 - jarvis.riskScore : 50;

    return {
      symbol: data.symbol || symbol,
      timestamp: data.timestamp || Date.now(),
      directive: canonicalDir,
      rawDirective: unified.action,
      confidence: unified.confidence ?? 60,
      summary: unified.councilNote || 'Council deliberation concluded.',
      alfred: {
        speaker: 'Alfred Pennyworth',
        salutation: 'Master Ritish',
        riskScore: alfred.riskScore ?? 30,
        headline: alfred.headline || 'Capital Preservation Assessment',
        analysis: alfred.analysis || '',
        keySignals: alfred.keySignals || [],
        vetoActive: !!alfred.vetoPower || (alfred.riskScore ?? 0) > 80,
      },
      jarvis: {
        speaker: 'J.A.R.V.I.S.',
        salutation: 'Sir',
        momentumVector: momentumVec,
        headline: jarvis.headline || 'Quantitative Telemetry Analysis',
        analysis: jarvis.analysis || '',
        keySignals: jarvis.keySignals || [],
        telemetryMetrics: jarvis.telemetryMetrics,
      },
      tradePlan: {
        entryZone: unified.entry?.zone,
        invalidation: unified.invalidation?.level,
        targets: unified.targets,
      },
      indicators: data.computedIndicators,
    };
  }

  // Case B: Shape matches CouncilAssessment (PROJECT.md contract)
  if (data.alfred && data.consensus) {
    const rawDir = (data.consensus.directive || '').toUpperCase();
    let canonicalDir: CanonicalDirective = 'MONITOR';
    if (rawDir.includes('ACCELERATION') || rawDir.includes('ACCUMULAT') || rawDir === 'BUY') {
      canonicalDir = 'ACCUMULATE';
    } else if (rawDir.includes('DEFENSE') || rawDir === 'SELL' || rawDir === 'DEFEND_CAPITAL') {
      canonicalDir = 'DEFEND_CAPITAL';
    } else if (rawDir.includes('CAUTION') || rawDir === 'WATCH') {
      canonicalDir = 'CAUTION';
    } else if (rawDir.includes('VETO')) {
      canonicalDir = 'VETO';
    }

    return {
      symbol: data.tokenSymbol || symbol,
      timestamp: data.timestamp || Date.now(),
      directive: canonicalDir,
      rawDirective: data.consensus.directive,
      confidence: data.consensus.confidence ?? 70,
      summary: data.consensus.summary || '',
      alfred: {
        speaker: data.alfred.speaker || 'Alfred Pennyworth',
        salutation: data.alfred.salutation || 'Master Ritish',
        riskScore: data.alfred.riskDeficitScore ?? 35,
        headline: 'Capital Preservation Mandate',
        analysis: data.alfred.commentary || '',
        keySignals: (data.alfred.keySignals && data.alfred.keySignals.length > 0)
          ? data.alfred.keySignals
          : [
              data.alfred.keyConcern ? `Key Concern: ${data.alfred.keyConcern}` : '',
              data.alfred.actionAdvice ? `Governance Advice: ${data.alfred.actionAdvice}` : '',
            ].filter(Boolean),
        keyConcern: data.alfred.keyConcern,
        actionAdvice: data.alfred.actionAdvice,
        vetoActive: !!data.alfred.vetoActive || (data.alfred.riskDeficitScore ?? 0) >= 80,
      },
      jarvis: {
        speaker: data.jarvis.speaker || 'J.A.R.V.I.S.',
        salutation: data.jarvis.salutation || 'Sir',
        momentumVector: data.jarvis.momentumVector ?? 50,
        headline: 'Algorithmic Telemetry Breakdown',
        analysis: data.jarvis.commentary || '',
        keySignals: (data.jarvis.keySignals && data.jarvis.keySignals.length > 0)
          ? data.jarvis.keySignals
          : [
              data.jarvis.technicalCatalyst ? `Catalyst: ${data.jarvis.technicalCatalyst}` : '',
              data.jarvis.executionPlan ? `Execution: ${data.jarvis.executionPlan}` : '',
            ].filter(Boolean),
        technicalCatalyst: data.jarvis.technicalCatalyst,
        executionPlan: data.jarvis.executionPlan,
        telemetryMetrics: data.jarvis.telemetryMetrics,
      },
      tradePlan: {
        entryZone: data.consensus.tradeStructuring?.entryZone || data.jarvis.executionPlan,
        invalidation: data.consensus.tradeStructuring?.invalidationLevel || data.alfred.actionAdvice,
        targets: data.consensus.tradeStructuring ? [
          data.consensus.tradeStructuring.target1,
          data.consensus.tradeStructuring.target2
        ] : undefined,
      },
      indicators: data.indicators,
    };
  }

  return null;
}
