import React from 'react';
import { Radio, TrendingUp, TrendingDown } from 'lucide-react';
import type { ComputedIndicators } from '../../types/council';

export interface TelemetryBarProps {
  symbol: string;
  price?: number;
  change24h?: number;
  indicators?: ComputedIndicators | null;
  className?: string;
}

export const TelemetryBar: React.FC<TelemetryBarProps> = ({
  symbol,
  price,
  change24h = 0,
  indicators,
  className = '',
}) => {
  const rsi = indicators?.rsi;
  const macd = indicators?.macd;
  const bb = indicators?.bb;
  const priceVsVwap = indicators?.priceVsVwap;
  const isSpike = indicators?.volumeSpike;

  return (
    <div
      role="region"
      aria-label="Live Market Telemetry Ribbon"
      className={`bg-bg-void/70 border border-border-card/60 rounded px-2.5 py-1.5 flex items-center justify-between text-[10px] font-mono overflow-x-auto no-scrollbar space-x-3 ${className}`}
    >
      {/* Symbol & Price */}
      <div className="flex items-center space-x-2 flex-shrink-0">
        <Radio className="w-3 h-3 text-bull-green animate-pulse" />
        <span className="font-bold text-text-primary">{symbol}</span>
        {price !== undefined && (
          <span className="text-text-primary font-semibold tabular-nums">
            ${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        )}
        <span
          className={`flex items-center text-[9px] font-bold ${
            change24h >= 0 ? 'text-bull-green' : 'text-bear-red'
          }`}
        >
          {change24h >= 0 ? <TrendingUp className="w-2.5 h-2.5 mr-0.5 inline" /> : <TrendingDown className="w-2.5 h-2.5 mr-0.5 inline" />}
          {change24h >= 0 ? '+' : ''}{change24h.toFixed(2)}%
        </span>
      </div>

      {/* Indicator Chips */}
      <div className="flex items-center space-x-2.5 flex-shrink-0 text-text-muted">
        {/* RSI RMA */}
        <div className="flex items-center space-x-1">
          <span>RSI(14):</span>
          <span
            className={`font-bold tabular-nums ${
              rsi && rsi.value > 70
                ? 'text-bear-red'
                : rsi && rsi.value < 30
                ? 'text-bull-green'
                : 'text-accent-cyan'
            }`}
          >
            {rsi ? rsi.value.toFixed(1) : '—'}
          </span>
        </div>

        {/* MACD Hist */}
        <div className="flex items-center space-x-1">
          <span>MACD-H:</span>
          <span
            className={`font-bold tabular-nums ${
              macd && macd.histogram >= 0 ? 'text-bull-green' : 'text-bear-red'
            }`}
          >
            {macd ? (macd.histogram >= 0 ? '+' : '') + macd.histogram.toFixed(3) : '—'}
          </span>
        </div>

        {/* BB Bandwidth */}
        <div className="flex items-center space-x-1">
          <span>BB-BW:</span>
          <span className="font-bold text-text-secondary tabular-nums">
            {bb ? `${bb.bandwidth.toFixed(1)}%` : '—'}
          </span>
        </div>

        {/* VWAP Anchor */}
        <div className="flex items-center space-x-1">
          <span>VWAP:</span>
          <span
            className={`font-bold ${
              priceVsVwap === 'above'
                ? 'text-bull-green'
                : priceVsVwap === 'below'
                ? 'text-bear-red'
                : 'text-accent-amber'
            }`}
          >
            {priceVsVwap === 'above' ? '▲ ABOVE' : priceVsVwap === 'below' ? '▼ BELOW' : 'AT VWAP'}
          </span>
        </div>

        {/* Volume Spike Flag */}
        {isSpike && (
          <span className="px-1.5 py-0.2 rounded bg-accent-amber/20 text-accent-amber border border-accent-amber/40 font-bold animate-pulse text-[9px]">
            VOL SPIKE
          </span>
        )}
      </div>
    </div>
  );
};
