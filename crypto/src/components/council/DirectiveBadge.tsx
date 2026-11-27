import React from 'react';
import {
  TrendingUp,
  AlertTriangle,
  ShieldAlert,
  Lock,
  DollarSign,
  Eye,
  Scale,
} from 'lucide-react';
import type { CanonicalDirective } from '../../types/council';

export interface DirectiveBadgeProps {
  directive: CanonicalDirective | string;
  confidence?: number;
  size?: 'sm' | 'md' | 'lg';
  showPulsingGlow?: boolean;
  className?: string;
}

export const DirectiveBadge: React.FC<DirectiveBadgeProps> = ({
  directive,
  confidence,
  size = 'md',
  showPulsingGlow = true,
  className = '',
}) => {
  const upper = (directive || '').toUpperCase();
  let key: CanonicalDirective = 'MONITOR';

  if (upper.includes('ACCELERATION') || upper.includes('ACCUMULAT') || upper === 'BUY') {
    key = 'ACCUMULATE';
  } else if (upper.includes('VETO')) {
    key = 'VETO';
  } else if (upper.includes('DEFEN') || upper === 'SELL' || upper.includes('DEFEND_CAPITAL')) {
    key = 'DEFEND_CAPITAL';
  } else if (upper.includes('CAUTION') || upper === 'WATCH') {
    key = 'CAUTION';
  } else if (upper.includes('PROFIT')) {
    key = 'TAKE_PROFIT';
  } else if (upper.includes('HEDGE')) {
    key = 'HEDGE';
  }

  const configs: Record<
    CanonicalDirective,
    { label: string; bg: string; text: string; border: string; glow: string; Icon: React.ElementType }
  > = {
    ACCUMULATE: {
      label: 'ACCUMULATE',
      bg: 'bg-bull-green/15',
      text: 'text-bull-green',
      border: 'border-bull-green/40',
      glow: 'shadow-[0_0_12px_rgba(16,185,129,0.3)]',
      Icon: TrendingUp,
    },
    CAUTION: {
      label: 'CAUTION',
      bg: 'bg-accent-amber/15',
      text: 'text-accent-amber',
      border: 'border-accent-amber/40',
      glow: 'shadow-[0_0_12px_rgba(245,158,11,0.3)]',
      Icon: AlertTriangle,
    },
    DEFEND_CAPITAL: {
      label: 'DEFEND CAPITAL',
      bg: 'bg-bear-red/15',
      text: 'text-bear-red',
      border: 'border-bear-red/40',
      glow: 'shadow-[0_0_12px_rgba(239,68,68,0.3)]',
      Icon: ShieldAlert,
    },
    VETO: {
      label: 'EXECUTIVE VETO',
      bg: 'bg-bear-red/25',
      text: 'text-bear-red',
      border: 'border-bear-red/60',
      glow: 'shadow-[0_0_16px_rgba(239,68,68,0.5)] animate-pulse',
      Icon: Lock,
    },
    TAKE_PROFIT: {
      label: 'TAKE PROFIT',
      bg: 'bg-emerald-500/15',
      text: 'text-emerald-400',
      border: 'border-emerald-500/40',
      glow: 'shadow-[0_0_12px_rgba(52,211,153,0.3)]',
      Icon: DollarSign,
    },
    MONITOR: {
      label: 'MONITOR',
      bg: 'bg-accent-cyan/15',
      text: 'text-accent-cyan',
      border: 'border-accent-cyan/40',
      glow: 'shadow-[0_0_12px_rgba(6,182,212,0.3)]',
      Icon: Eye,
    },
    HEDGE: {
      label: 'STRATEGIC HEDGE',
      bg: 'bg-purple-500/15',
      text: 'text-purple-400',
      border: 'border-purple-500/40',
      glow: 'shadow-[0_0_12px_rgba(168,85,247,0.3)]',
      Icon: Scale,
    },
  };

  const current = configs[key];
  const Icon = current.Icon;

  const sizeClasses = {
    sm: 'text-[10px] px-2 py-0.5 space-x-1',
    md: 'text-xs px-2.5 py-1 space-x-1.5',
    lg: 'text-sm px-3.5 py-1.5 space-x-2',
  }[size];

  const iconSizes = {
    sm: 'w-3 h-3',
    md: 'w-3.5 h-3.5',
    lg: 'w-4 h-4',
  }[size];

  return (
    <div
      role="status"
      aria-label={`Directive: ${current.label}${confidence !== undefined ? `, Confidence ${confidence}%` : ''}`}
      className={`inline-flex items-center rounded font-mono font-bold border tracking-wider select-none ${current.bg} ${current.text} ${current.border} ${showPulsingGlow ? current.glow : ''} ${sizeClasses} ${className}`}
    >
      <Icon className={`${iconSizes} flex-shrink-0 animate-pulse-subtle`} />
      <span>{current.label}</span>
      {confidence !== undefined && (
        <span className="opacity-80 text-[10px] font-normal ml-1">({confidence}%)</span>
      )}
    </div>
  );
};
