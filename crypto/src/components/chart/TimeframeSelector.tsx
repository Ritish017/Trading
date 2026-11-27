import React from 'react';
import type { Timeframe } from '../../types/market';

export interface TimeframeOption {
  id: Timeframe;
  label: string;
  tooltip: string;
  seconds: number;
}

export const TIMEFRAME_OPTIONS: readonly TimeframeOption[] = [
  { id: '1m', label: '1M', tooltip: '1 Minute Candles', seconds: 60 },
  { id: '5m', label: '5M', tooltip: '5 Minute Candles', seconds: 300 },
  { id: '15m', label: '15M', tooltip: '15 Minute Candles', seconds: 900 },
  { id: '1h', label: '1H', tooltip: '1 Hour Candles', seconds: 3600 },
  { id: '4h', label: '4H', tooltip: '4 Hour Candles', seconds: 14400 },
  { id: '1d', label: '1D', tooltip: '1 Day Candles', seconds: 86400 },
] as const;

export interface TimeframeSelectorProps {
  /** Currently active candle resolution */
  activeTimeframe: Timeframe;
  /** Callback fired when a new resolution is chosen */
  onSelectTimeframe: (timeframe: Timeframe) => void;
  /** Disables interactions while refetching historical candles */
  disabled?: boolean;
  /** Optional container class names */
  className?: string;
}

/**
 * Institutional Terminal Timeframe Selector
 * Features:
 * - High-density dark terminal pill buttons
 * - High-contrast cyan active states with subtle glow
 * - Full ARIA radio-group accessibility & keyboard navigation
 * - Data attributes for automated test harness targeting
 */
export const TimeframeSelector: React.FC<TimeframeSelectorProps> = ({
  activeTimeframe,
  onSelectTimeframe,
  disabled = false,
  className = '',
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const currentIndex = TIMEFRAME_OPTIONS.findIndex((tf) => tf.id === activeTimeframe);
    if (currentIndex === -1) return;

    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % TIMEFRAME_OPTIONS.length;
      onSelectTimeframe(TIMEFRAME_OPTIONS[nextIndex].id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + TIMEFRAME_OPTIONS.length) % TIMEFRAME_OPTIONS.length;
      onSelectTimeframe(TIMEFRAME_OPTIONS[prevIndex].id);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="Candlestick Timeframe Selector"
      aria-disabled={disabled}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={`inline-flex items-center bg-bg-void/90 p-0.5 rounded border border-border-card/80 space-x-0.5 font-mono select-none ${className}`}
    >
      {TIMEFRAME_OPTIONS.map((opt) => {
        const isActive = activeTimeframe === opt.id;

        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={opt.tooltip}
            data-testid={`timeframe-btn-${opt.id}`}
            data-timeframe={opt.id}
            disabled={disabled}
            onClick={() => {
              if (!isActive && !disabled) {
                onSelectTimeframe(opt.id);
              }
            }}
            className={`px-2.5 py-0.5 text-[10px] font-semibold tracking-wider rounded transition-all duration-150 focus:outline-none focus:ring-1 focus:ring-accent-cyan/60 ${
              isActive
                ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/40 shadow-[0_0_8px_rgba(6,182,212,0.25)] font-bold'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-surface/60 border border-transparent'
            } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};
