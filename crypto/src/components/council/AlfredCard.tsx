import React from 'react';
import {
  Shield,
  Activity,
  AlertOctagon,
} from 'lucide-react';
import type { NormalizedCouncilData } from '../../types/council';

export interface AlfredCardProps {
  data: NormalizedCouncilData['alfred'];
  symbol: string;
  className?: string;
}

export const AlfredCard: React.FC<AlfredCardProps> = ({
  data,
  symbol,
  className = '',
}) => {
  const risk = data.riskScore;

  let riskTier = 'LOW';
  let riskColor = 'text-bull-green';
  let barGradient = 'from-bull-green to-emerald-400';
  if (risk > 75) {
    riskTier = 'CRITICAL';
    riskColor = 'text-bear-red';
    barGradient = 'from-bear-red to-rose-600';
  } else if (risk > 50) {
    riskTier = 'ELEVATED';
    riskColor = 'text-accent-amber';
    barGradient = 'from-accent-amber to-amber-500';
  } else if (risk > 30) {
    riskTier = 'MODERATE';
    riskColor = 'text-yellow-400';
    barGradient = 'from-yellow-400 to-amber-400';
  }

  return (
    <article
      role="article"
      aria-label="Alfred Pennyworth Capital Governance & Risk Assessment"
      className={`bg-bg-surface/75 border border-amber-500/30 rounded-lg p-3.5 relative overflow-hidden flex flex-col justify-between shadow-[0_0_15px_rgba(245,158,11,0.08)] ${className}`}
    >
      <div>
        {/* Top Identity Header */}
        <div className="flex items-center justify-between pb-2 border-b border-border-card/60 mb-2.5">
          <div className="flex items-center space-x-2">
            <div className="w-7 h-7 rounded-md bg-amber-950/40 border border-amber-500/40 flex items-center justify-center text-accent-amber shadow-[0_0_8px_rgba(245,158,11,0.2)]">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="text-xs font-bold text-accent-amber tracking-wide">
                  ALFRED PENNYWORTH
                </span>
                <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  AP-CHIEF
                </span>
                <span className="text-[9px] font-mono text-text-muted">
                  [{symbol}]
                </span>
              </div>
              <p className="text-[9px] font-mono text-text-muted">
                CHIEF OF STAFF &amp; GOVERNANCE
              </p>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] font-mono text-amber-300 font-medium">
              "{data.salutation}"
            </span>
          </div>
        </div>

        {/* Risk Deficit Gauge */}
        <div className="bg-bg-void/60 rounded p-2 border border-border-card/50 mb-3">
          <div className="flex items-center justify-between text-[10px] font-mono mb-1">
            <span className="text-text-muted flex items-center space-x-1">
              <Activity className="w-3 h-3 text-accent-amber" />
              <span>Risk Deficit:</span>
            </span>
            <span className={`font-bold ${riskColor}`}>
              {risk}/100 [{riskTier}]
            </span>
          </div>
          <div
            role="meter"
            aria-valuenow={risk}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Capital Risk Deficit Score"
            className="w-full h-1.5 bg-bg-card rounded-full overflow-hidden"
          >
            <div
              className={`h-full bg-gradient-to-r ${barGradient} transition-all duration-500`}
              style={{ width: `${Math.min(100, Math.max(0, risk))}%` }}
            />
          </div>
        </div>

        {/* Headline & Analysis Quote */}
        <div className="mb-3">
          <div className="text-[11px] font-bold text-text-primary mb-1">
            {data.headline}
          </div>
          <p className="text-xs text-text-secondary leading-relaxed italic bg-bg-void/40 p-2.5 rounded border-l-2 border-amber-500/50">
            {data.analysis}
          </p>
        </div>

        {/* Capital Preservation Governance Checklist */}
        <div className="space-y-1 mb-2">
          <div className="text-[10px] font-mono text-text-muted font-bold tracking-wider mb-1">
            CAPITAL PRESERVATION CHECKS:
          </div>
          {data.keySignals.map((signal, idx) => (
            <div
              key={idx}
              className="text-[10px] font-mono text-text-secondary flex items-start space-x-1.5"
            >
              <span className="text-accent-amber flex-shrink-0 mt-0.5">•</span>
              <span>{signal}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Veto Alert Banner */}
      {data.vetoActive && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-2.5 p-2 rounded bg-bear-red/20 border border-bear-red/50 flex items-center space-x-2 text-bear-red text-[10px] font-mono font-bold animate-pulse"
        >
          <AlertOctagon className="w-4 h-4 flex-shrink-0" />
          <span>ALFRED EXECUTIVE VETO ACTIVE — CAPITAL AT RISK</span>
        </div>
      )}
    </article>
  );
};
