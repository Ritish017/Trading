import React from 'react';
import {
  MessageSquare,
  RefreshCw,
  Target,
  Lock,
} from 'lucide-react';
import { DirectiveBadge } from './DirectiveBadge';
import type { NormalizedCouncilData } from '../../types/council';

export interface ConsensusMatrixBannerProps {
  data: NormalizedCouncilData;
  onRefresh?: () => void;
  onOpenConsultation?: () => void;
  isDebating?: boolean;
  className?: string;
}

export const ConsensusMatrixBanner: React.FC<ConsensusMatrixBannerProps> = ({
  data,
  onRefresh,
  onOpenConsultation,
  isDebating = false,
  className = '',
}) => {
  const { directive, rawDirective, confidence, summary, tradePlan, alfred, jarvis } = data;

  return (
    <section
      role="region"
      aria-label="Unified Council Synthesis & Consensus Directive"
      className={`bg-bg-card border border-border-card rounded-lg p-3.5 space-y-3 relative overflow-hidden shadow-sm ${className}`}
    >
      {/* Top Directive Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <DirectiveBadge directive={directive} confidence={confidence} size="md" />
          <span className="text-xs font-bold text-text-primary tracking-wide">
            DIRECTIVE: {rawDirective || directive} ({confidence}%)
          </span>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex items-center space-x-2">
          {onOpenConsultation && (
            <button
              onClick={onOpenConsultation}
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded bg-accent-amber/15 text-accent-amber border border-amber-500/30 hover:bg-amber-500/25 transition text-[11px] font-mono font-bold"
              title="Open Interactive Consultation Drawer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Consult Council</span>
            </button>
          )}

          {onRefresh && (
            <button
              onClick={onRefresh}
              disabled={isDebating}
              className="p-1 rounded bg-bg-surface hover:bg-bg-surface/80 border border-border-card text-text-muted hover:text-text-primary transition disabled:opacity-50"
              title="Trigger Council Debate"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isDebating ? 'animate-spin text-accent-cyan' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Synthesis Summary Paragraph */}
      <p className="text-xs text-text-secondary leading-relaxed bg-bg-surface/40 p-2.5 rounded border border-border-card/50">
        {summary}
      </p>

      {/* Council Alignment Dual Bar */}
      <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
        <div className="bg-bg-void/60 p-2 rounded border border-border-card/50">
          <div className="flex items-center justify-between text-text-muted mb-1">
            <span>ALFRED RISK DEFICIT</span>
            <span className="text-accent-amber font-bold">{alfred.riskScore}/100</span>
          </div>
          <div className="w-full h-1 bg-bg-card rounded-full overflow-hidden">
            <div
              className="h-full bg-accent-amber"
              style={{ width: `${alfred.riskScore}%` }}
            />
          </div>
        </div>

        <div className="bg-bg-void/60 p-2 rounded border border-border-card/50">
          <div className="flex items-center justify-between text-text-muted mb-1">
            <span>JARVIS MOMENTUM</span>
            <span className="text-accent-cyan font-bold">
              {jarvis.momentumVector > 0 ? '+' : ''}{jarvis.momentumVector.toFixed(0)}
            </span>
          </div>
          <div className="w-full h-1 bg-bg-card rounded-full overflow-hidden">
            <div
              className="h-full bg-accent-cyan"
              style={{ width: `${Math.min(100, Math.max(0, (jarvis.momentumVector + 100) / 2))}%` }}
            />
          </div>
        </div>
      </div>

      {/* Trade Structure Targets if present */}
      {tradePlan && (tradePlan.entryZone || tradePlan.invalidation) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-border-card/60 text-[11px] font-mono">
          {tradePlan.entryZone && (
            <div className="flex items-center space-x-2 bg-bg-void/40 p-2 rounded">
              <Target className="w-3.5 h-3.5 text-accent-cyan flex-shrink-0" />
              <div>
                <span className="text-[9px] text-text-muted block">ENTRY ZONE</span>
                <span className="text-text-primary font-semibold">{tradePlan.entryZone}</span>
              </div>
            </div>
          )}
          {tradePlan.invalidation && (
            <div className="flex items-center space-x-2 bg-bg-void/40 p-2 rounded">
              <Lock className="w-3.5 h-3.5 text-bear-red flex-shrink-0" />
              <div>
                <span className="text-[9px] text-text-muted block">INVALIDATION</span>
                <span className="text-bear-red font-semibold">{tradePlan.invalidation}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
