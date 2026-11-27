import React from 'react';
import {
  Zap,
  Crosshair,
  Activity,
  Cpu,
} from 'lucide-react';
import type { NormalizedCouncilData } from '../../types/council';

export interface JarvisCardProps {
  data: NormalizedCouncilData['jarvis'];
  symbol: string;
  tradePlan?: NormalizedCouncilData['tradePlan'];
  className?: string;
}

export const JarvisCard: React.FC<JarvisCardProps> = ({
  data,
  symbol,
  tradePlan,
  className = '',
}) => {
  const momentum = data.momentumVector;

  let momentumLabel = 'NEUTRAL OSCILLATION';
  let momentumColor = 'text-text-secondary';
  const barWidth = Math.min(100, Math.max(0, (momentum + 100) / 2));
  if (momentum > 40) {
    momentumLabel = 'ACCELERATING BULLISH';
    momentumColor = 'text-accent-cyan';
  } else if (momentum < -40) {
    momentumLabel = 'DECELERATING BEARISH';
    momentumColor = 'text-bear-red';
  }

  return (
    <article
      role="article"
      aria-label="JARVIS Quantitative Telemetry & Momentum Assessment"
      className={`bg-bg-surface/75 border border-cyan-500/30 rounded-lg p-3.5 relative overflow-hidden flex flex-col justify-between shadow-[0_0_15px_rgba(6,182,212,0.08)] ${className}`}
    >
      <div>
        {/* Top Identity Header */}
        <div className="flex items-center justify-between pb-2 border-b border-border-card/60 mb-2.5">
          <div className="flex items-center space-x-2">
            <div className="w-7 h-7 rounded-md bg-cyan-950/40 border border-cyan-500/40 flex items-center justify-center text-accent-cyan shadow-[0_0_8px_rgba(6,182,212,0.2)]">
              <Zap className="w-4 h-4 animate-pulse-subtle" />
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="text-xs font-bold text-accent-cyan tracking-wide">
                  J.A.R.V.I.S.
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  MARK-VII
                </span>
                <span className="text-[9px] font-mono text-text-muted">
                  [{symbol}]
                </span>
              </div>
              <p className="text-[9px] font-mono text-text-muted">
                CHIEF TECHNOLOGY OFFICER &amp; TELEMETRY
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] font-mono text-cyan-300 font-medium">
              "{data.salutation}"
            </span>
          </div>
        </div>

        {/* Stark Compute Telemetry HUD (OpenJarvis Primitives) */}
        {data.telemetryMetrics && (
          <div className="bg-bg-void/80 rounded p-1.5 border border-cyan-500/20 mb-2.5 font-mono text-[9px] flex items-center justify-between text-text-muted">
            <div className="flex items-center space-x-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <Cpu className="w-2.5 h-2.5 text-cyan-400" />
              <span className="text-cyan-300 font-semibold">{data.telemetryMetrics.inferenceLatencyMs}ms</span>
              <span className="text-text-muted/60">|</span>
              <span className={`px-1 py-0.2 rounded text-[8px] font-bold ${
                data.telemetryMetrics.complexityRegime === 'HIGH_ENTROPY'
                  ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                  : data.telemetryMetrics.complexityRegime === 'LOW_ENTROPY'
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
              }`}>
                {data.telemetryMetrics.complexityRegime}
              </span>
            </div>

            <div className="flex items-center space-x-1.5">
              <Activity className="w-2.5 h-2.5 text-accent-cyan" />
              <span className="px-1 py-0.2 rounded bg-cyan-950/40 text-cyan-400 border border-cyan-800/40 text-[8px]">
                {data.telemetryMetrics.executionMode}
              </span>
              <span className="text-text-secondary font-medium">
                {data.telemetryMetrics.intelligencePerWattScore} IPW
              </span>
            </div>
          </div>
        )}

        {/* Momentum Vector Gauge */}
        <div className="bg-bg-void/60 rounded p-2 border border-border-card/50 mb-3">
          <div className="flex items-center justify-between text-[10px] font-mono mb-1">
            <span className="text-text-muted flex items-center space-x-1">
              <Crosshair className="w-3 h-3 text-accent-cyan" />
              <span>Momentum Vector:</span>
            </span>
            <span className={`font-bold ${momentumColor}`}>
              {momentum.toFixed(0)}/100 [{momentumLabel}]
            </span>
          </div>
          <div
            role="meter"
            aria-valuenow={momentum}
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-label="Algorithmic Momentum Vector"
            className="w-full h-1.5 bg-bg-card rounded-full overflow-hidden"
          >
            <div
              className="h-full bg-gradient-to-r from-accent-cyan to-blue-500 transition-all duration-500"
              style={{ width: `${barWidth}%` }}
            />
          </div>
        </div>

        {/* Headline & Analysis Quote */}
        <div className="mb-3">
          <div className="text-[11px] font-bold text-text-primary mb-1">
            {data.headline}
          </div>
          <p className="text-xs text-text-secondary leading-relaxed italic bg-bg-void/40 p-2.5 rounded border-l-2 border-cyan-500/50 font-mono">
            {data.analysis}
          </p>
        </div>

        {/* Technical Telemetry Signals */}
        <div className="space-y-1 mb-2">
          <div className="text-[10px] font-mono text-text-muted font-bold tracking-wider mb-1">
            TECHNICAL BREAKDOWN CHECKLIST:
          </div>
          {data.keySignals.map((signal, idx) => (
            <div
              key={idx}
              className="text-[10px] font-mono text-text-secondary flex items-start space-x-1.5"
            >
              <span className="text-accent-cyan flex-shrink-0 mt-0.5">•</span>
              <span>{signal}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Algorithmic Trade Execution Structure */}
      {tradePlan && (tradePlan.entryZone || tradePlan.invalidation) && (
        <div className="mt-2.5 grid grid-cols-2 gap-2 text-[10px] font-mono pt-2 border-t border-border-card/50">
          {tradePlan.entryZone && (
            <div className="bg-bg-void/50 p-1.5 rounded">
              <span className="text-text-muted block text-[9px]">TARGET ENTRY</span>
              <span className="text-accent-cyan font-bold truncate block">
                {tradePlan.entryZone}
              </span>
            </div>
          )}
          {tradePlan.invalidation && (
            <div className="bg-bg-void/50 p-1.5 rounded">
              <span className="text-text-muted block text-[9px]">INVALIDATION</span>
              <span className="text-bear-red font-bold truncate block">
                {tradePlan.invalidation}
              </span>
            </div>
          )}
        </div>
      )}
    </article>
  );
};
