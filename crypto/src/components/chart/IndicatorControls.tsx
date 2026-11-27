import React from 'react';

export type IndicatorKey = 'BB' | 'VWAP' | 'RSI' | 'MACD' | 'VOL';

export interface IndicatorConfig {
  id: IndicatorKey;
  label: string;
  fullName: string;
  description: string;
  category: 'overlay' | 'subpane';
  color: {
    bgActive: string;
    borderActive: string;
    textActive: string;
    dotActive: string;
    glow: string;
  };
}

export const INDICATOR_REGISTRY: readonly IndicatorConfig[] = [
  {
    id: 'BB',
    label: 'BB(20,2)',
    fullName: 'Bollinger Bands',
    description: '20-period SMA basis with 2 population std deviation envelopes',
    category: 'overlay',
    color: {
      bgActive: 'bg-accent-cyan/20',
      borderActive: 'border-accent-cyan/40',
      textActive: 'text-accent-cyan',
      dotActive: 'bg-accent-cyan',
      glow: 'shadow-[0_0_8px_rgba(6,182,212,0.25)]',
    },
  },
  {
    id: 'VWAP',
    label: 'VWAP',
    fullName: 'Volume Weighted Average Price',
    description: '00:00:00 UTC day-anchored cumulative typical price volume average',
    category: 'overlay',
    color: {
      bgActive: 'bg-accent-amber/20',
      borderActive: 'border-accent-amber/40',
      textActive: 'text-accent-amber',
      dotActive: 'bg-accent-amber',
      glow: 'shadow-[0_0_8px_rgba(245,158,11,0.25)]',
    },
  },
  {
    id: 'RSI',
    label: 'RSI(14)',
    fullName: 'Relative Strength Index',
    description: '14-period Welles Wilder RMA momentum oscillator',
    category: 'subpane',
    color: {
      bgActive: 'bg-orange-500/20',
      borderActive: 'border-orange-500/40',
      textActive: 'text-orange-400',
      dotActive: 'bg-orange-400',
      glow: 'shadow-[0_0_8px_rgba(249,115,22,0.25)]',
    },
  },
  {
    id: 'MACD',
    label: 'MACD',
    fullName: 'Moving Average Convergence Divergence',
    description: '12 EMA, 26 EMA, 9 EMA Signal line and differential histogram',
    category: 'subpane',
    color: {
      bgActive: 'bg-indigo-500/20',
      borderActive: 'border-indigo-500/40',
      textActive: 'text-indigo-400',
      dotActive: 'bg-indigo-400',
      glow: 'shadow-[0_0_8px_rgba(99,102,241,0.25)]',
    },
  },
  {
    id: 'VOL',
    label: 'VOL',
    fullName: 'Volume Histogram',
    description: 'Session volume histogram overlay on secondary price scale',
    category: 'overlay',
    color: {
      bgActive: 'bg-teal-500/20',
      borderActive: 'border-teal-500/40',
      textActive: 'text-teal-400',
      dotActive: 'bg-teal-400',
      glow: 'shadow-[0_0_8px_rgba(20,184,166,0.25)]',
    },
  },
] as const;

export interface IndicatorControlsProps {
  /** Active visibility state keyed by indicator id */
  activeIndicators: Record<IndicatorKey, boolean>;
  /** Callback fired when an indicator button is toggled */
  onToggleIndicator: (id: IndicatorKey) => void;
  /** Disables controls */
  disabled?: boolean;
  /** Optional container class names */
  className?: string;
}

/**
 * Terminal Indicator Controls Toolbar
 * Features:
 * - Independent toggle pills for BB, VWAP, RSI, MACD, and VOL
 * - Active state visual cues: accent background, border, text color, and status dot
 * - Inactive state visual cues: dark void background, muted border, text-muted
 * - Full ARIA switch accessibility, tabIndex, and keyboard Enter/Space toggling
 */
export const IndicatorControls: React.FC<IndicatorControlsProps> = ({
  activeIndicators,
  onToggleIndicator,
  disabled = false,
  className = '',
}) => {
  return (
    <div
      role="group"
      aria-label="Technical Indicator Toggles"
      className={`inline-flex items-center space-x-1.5 font-mono select-none ${className}`}
    >
      {INDICATOR_REGISTRY.map((cfg) => {
        const isActive = Boolean(activeIndicators[cfg.id]);

        return (
          <button
            key={cfg.id}
            type="button"
            role="switch"
            aria-checked={isActive}
            aria-label={`Toggle ${cfg.fullName}`}
            data-testid={`indicator-toggle-${cfg.id.toLowerCase()}`}
            data-indicator={cfg.id}
            disabled={disabled}
            onClick={() => {
              if (!disabled) {
                onToggleIndicator(cfg.id);
              }
            }}
            className={`flex items-center space-x-1.5 px-2 py-0.5 rounded text-[10px] font-semibold border transition-all duration-150 focus:outline-none focus:ring-1 focus:ring-accent-cyan/60 ${
              isActive
                ? `${cfg.color.bgActive} ${cfg.color.borderActive} ${cfg.color.textActive} ${cfg.color.glow}`
                : 'bg-bg-void/80 border-border-card text-text-muted hover:text-text-secondary hover:border-border-card/90'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {/* Status dot indicator */}
            <span
              className={`w-1.5 h-1.5 rounded-full transition-colors duration-150 ${
                isActive ? cfg.color.dotActive : 'bg-slate-600'
              }`}
            />
            <span>{cfg.label}</span>
          </button>
        );
      })}
    </div>
  );
};
