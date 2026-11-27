import React, { useState } from 'react';
import { Scale, RefreshCw, MessageSquare } from 'lucide-react';
import { normalizeCouncilData } from '../../types/council';
import { TelemetryBar } from './TelemetryBar';
import { ConsensusMatrixBanner } from './ConsensusMatrixBanner';
import { AlfredCard } from './AlfredCard';
import { JarvisCard } from './JarvisCard';
import { CouncilConsultation } from './CouncilConsultation';

export interface CouncilPanelProps {
  debate: any; // Accepts CouncilDebate or CouncilAssessment
  isDebating: boolean;
  onRefresh: () => void;
  symbol: string;
  onOpenConsultation?: () => void;
  className?: string;
  layout?: 'stacked' | 'grid';
}

export const CouncilPanel: React.FC<CouncilPanelProps> = ({
  debate,
  isDebating,
  onRefresh,
  symbol,
  onOpenConsultation,
  className = '',
  layout = 'grid',
}) => {
  const norm = normalizeCouncilData(debate, symbol);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleOpenConsult = () => {
    if (onOpenConsultation) {
      onOpenConsultation();
    } else {
      setDrawerOpen(true);
    }
  };

  if (!norm) {
    return (
      <div
        role="region"
        aria-label="Dual Executive Council Initializing"
        className={`bg-bg-card border border-border-card rounded-lg p-6 flex flex-col items-center justify-center text-center h-full ${className}`}
      >
        <Scale className="w-10 h-10 text-accent-amber animate-pulse mb-3 opacity-60" />
        <h3 className="text-sm font-bold text-text-primary">
          Dual Executive Council Initializing...
        </h3>
        <p className="text-xs text-text-muted mt-1 max-w-sm font-mono">
          Awaiting market telemetry for {symbol} to initiate council deliberations.
        </p>
      </div>
    );
  }

  const rawDirectiveText = norm.rawDirective || norm.directive;

  return (
    <div
      role="region"
      aria-label="Dual Executive Council Advisory Panel"
      className={`bg-bg-card border border-border-card rounded-lg flex flex-col h-full font-sans select-none overflow-hidden ${className}`}
    >
      {/* 1. Council Header */}
      <div className="p-3 border-b border-border-card flex items-center justify-between bg-bg-surface/30">
        <div className="flex items-center space-x-2">
          <Scale className="w-4 h-4 text-accent-amber" />
          <span className="text-xs font-bold tracking-wider text-text-primary">
            DUAL EXECUTIVE COUNCIL
          </span>
          <span className="text-[10px] font-mono text-text-muted">[{symbol}]</span>
        </div>

        <div className="flex items-center space-x-2">
          <div className="px-2 py-0.5 rounded text-[11px] font-mono font-bold border border-border-card bg-bg-void/80 text-text-primary">
            DIRECTIVE: {rawDirectiveText} ({norm.confidence}%)
          </div>
          <button
            onClick={handleOpenConsult}
            className="flex items-center space-x-1 px-2.5 py-1 rounded bg-accent-amber/15 hover:bg-accent-amber/25 text-accent-amber border border-amber-500/30 text-[11px] font-mono font-bold transition"
            title="Open Interactive Consultation Drawer"
          >
            <MessageSquare className="w-3 h-3" />
            <span className="hidden sm:inline">Consult</span>
          </button>
          <button
            onClick={onRefresh}
            disabled={isDebating}
            className="p-1.5 rounded bg-bg-surface hover:bg-bg-surface/80 border border-border-card text-text-muted hover:text-text-primary transition disabled:opacity-50"
            title="Trigger Council Debate"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isDebating ? 'animate-spin text-accent-cyan' : ''}`} />
          </button>
        </div>
      </div>

      {/* 2. Scrollable Body */}
      <div className="p-3 space-y-3 flex-1 overflow-y-auto">
        {/* Live Telemetry Ribbon */}
        <TelemetryBar
          symbol={symbol}
          price={debate?.currentPrice}
          change24h={debate?.change24h}
          indicators={norm.indicators}
        />

        {/* Consensus Matrix Banner */}
        <ConsensusMatrixBanner
          data={norm}
          onRefresh={onRefresh}
          onOpenConsultation={handleOpenConsult}
          isDebating={isDebating}
        />

        {/* Dual Persona Grid */}
        <div className={`grid gap-3 ${layout === 'stacked' ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'}`}>
          <AlfredCard data={norm.alfred} symbol={symbol} />
          <JarvisCard
            data={norm.jarvis}
            symbol={symbol}
            tradePlan={norm.tradePlan}
          />
        </div>
      </div>

      {/* 3. Slide-over Consultation Drawer */}
      <CouncilConsultation
        debate={debate}
        symbol={symbol}
        isDrawer={true}
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
};
