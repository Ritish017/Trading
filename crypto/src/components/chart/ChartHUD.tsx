import React from 'react';
import type {
  RSIResult,
  MACDResult,
  BollingerBandsResult,
  VWAPResult,
} from '../../types/market';

export interface ChartHUDCandle {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ChartHUDIndicators {
  rsi?: RSIResult | null;
  macd?: MACDResult | null;
  bb?: BollingerBandsResult | null;
  vwap?: VWAPResult | null;
}

export interface ChartHUDProps {
  /** Market trading pair (e.g., 'BTC/USDT') */
  symbol: string;
  /** Active candle: hovered if crosshair is inside canvas, latest candle fallback otherwise */
  candle: ChartHUDCandle | null;
  /** Calculated indicator values corresponding to the active candle */
  indicators?: ChartHUDIndicators;
  /** True when the crosshair is actively positioned over a candle on the chart */
  isCrosshairActive?: boolean;
  /** Optional visibility toggles to conditionally display indicator badges */
  visibleIndicators?: {
    bb?: boolean;
    vwap?: boolean;
    rsi?: boolean;
    macd?: boolean;
    vol?: boolean;
  };
  /** Container styling override */
  className?: string;
}

export function formatPrice(val: number): string {
  if (val === undefined || val === null || isNaN(val)) return '—';
  if (val >= 1000) {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (val >= 1) {
    return val.toFixed(2);
  }
  return val.toPrecision(4);
}

export function formatVolume(val: number): string {
  if (val === undefined || val === null || isNaN(val)) return '—';
  if (val >= 1_000_000) {
    return `${(val / 1_000_000).toFixed(2)}M`;
  }
  if (val >= 1_000) {
    return `${(val / 1_000).toFixed(2)}K`;
  }
  return val.toFixed(2);
}

export function formatTimestamp(sec: number): string {
  if (!sec || isNaN(sec)) return '—';
  const d = new Date(sec * 1000);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const y = d.getUTCFullYear();
  const m = pad(d.getUTCMonth() + 1);
  const day = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const mm = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return `${y}-${m}-${day} ${hh}:${mm}:${ss} UTC`;
}

/**
 * Institutional Terminal Chart Heads-Up Display (HUD)
 *
 * Capabilities:
 * - Floating top-left header over Lightweight Charts canvas
 * - Color-coded OHLCV metrics: Green (#10B981) if Close >= Open, Red (#EF4444) if Close < Open
 * - Price change & percentage delta
 * - Dynamic indicator telemetry (RSI 14, MACD, BB, VWAP)
 * - Seamless fallback to latest real-time candle when crosshair is off-chart
 * - Fully accessible with role="region" and aria-live="polite"
 */
export const ChartHUD: React.FC<ChartHUDProps> = ({
  symbol,
  candle,
  indicators = {},
  isCrosshairActive = false,
  visibleIndicators = { bb: true, vwap: true, rsi: true, macd: true, vol: true },
  className = '',
}) => {
  if (!candle) {
    return (
      <div
        role="region"
        aria-label="Chart Telemetry HUD"
        className={`pointer-events-none z-20 flex items-center space-x-2 text-[11px] font-mono text-text-muted bg-bg-card/75 backdrop-blur-md px-3 py-1.5 rounded border border-border-card/60 ${className}`}
      >
        <span className="font-bold text-text-primary">{symbol}</span>
        <span>AWAITING CANDLE TELEMETRY...</span>
      </div>
    );
  }

  const isBullish = candle.close >= candle.open;
  const change = candle.close - candle.open;
  const changePercent = candle.open !== 0 ? (change / candle.open) * 100 : 0;
  const colorClass = isBullish ? 'text-bull-green' : 'text-bear-red';
  const sign = change >= 0 ? '+' : '';

  const { rsi, macd, bb, vwap } = indicators;

  return (
    <div
      role="region"
      aria-label="Chart Telemetry HUD"
      aria-live="polite"
      data-testid="chart-hud-container"
      data-crosshair-active={isCrosshairActive}
      className={`pointer-events-none z-20 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono bg-bg-card/85 backdrop-blur-md px-3 py-1.5 rounded border border-border-card/80 select-none shadow-lg ${className}`}
    >
      {/* Symbol & Mode Badge */}
      <div className="flex items-center space-x-1.5">
        <span className="font-bold text-text-primary text-xs tracking-wider">{symbol}</span>
        <span
          data-testid="chart-hud-mode"
          className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider ${
            isCrosshairActive
              ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/30'
              : 'bg-bull-green/15 text-bull-green border border-bull-green/30'
          }`}
        >
          {isCrosshairActive ? 'HOVER' : 'LIVE'}
        </span>
      </div>

      {/* Timestamp */}
      <span data-testid="hud-time" className="text-text-muted text-[10px]">
        {formatTimestamp(candle.time)}
      </span>

      {/* OHLCV Metrics Bar */}
      <div className="flex items-center space-x-2.5">
        <span className="text-text-secondary">
          O: <span className="text-text-primary font-semibold">{formatPrice(candle.open)}</span>
        </span>
        <span className="text-text-secondary">
          H: <span className="text-text-primary font-semibold">{formatPrice(candle.high)}</span>
        </span>
        <span className="text-text-secondary">
          L: <span className="text-text-primary font-semibold">{formatPrice(candle.low)}</span>
        </span>
        <span className="text-text-secondary">
          C: <span className={`font-bold ${colorClass}`}>{formatPrice(candle.close)}</span>
        </span>
        <span data-testid="hud-change" className={`font-semibold ${colorClass}`}>
          {sign}
          {formatPrice(change)} ({sign}
          {changePercent.toFixed(2)}%)
        </span>
        {visibleIndicators.vol !== false && (
          <span className="text-text-secondary">
            Vol: <span className="text-teal-400 font-medium">{formatVolume(candle.volume)}</span>
          </span>
        )}
      </div>

      {/* Dynamic Indicators */}
      <div className="flex items-center space-x-2 text-[10px]">
        {/* RSI */}
        {visibleIndicators.rsi !== false && rsi && (
          <span data-testid="hud-rsi" className="flex items-center space-x-1 text-orange-400">
            <span className="text-border-card">|</span>
            <span className="text-text-muted">RSI:</span>
            <span className="font-bold">{rsi.value.toFixed(2)}</span>
            {rsi.value >= 70 && <span className="text-bear-red font-bold text-[9px]">[OB]</span>}
            {rsi.value <= 30 && <span className="text-bull-green font-bold text-[9px]">[OS]</span>}
          </span>
        )}

        {/* MACD */}
        {visibleIndicators.macd !== false && macd && (
          <span data-testid="hud-macd" className="flex items-center space-x-1 text-indigo-400">
            <span className="text-border-card">|</span>
            <span className="text-text-muted">MACD:</span>
            <span className="font-semibold">{macd.macd >= 0 ? '+' : ''}{macd.macd.toFixed(2)}</span>
            <span className="text-text-muted">Hist:</span>
            <span className={`font-semibold ${macd.histogram >= 0 ? 'text-bull-green' : 'text-bear-red'}`}>
              {macd.histogram >= 0 ? '+' : ''}{macd.histogram.toFixed(2)}
            </span>
          </span>
        )}

        {/* Bollinger Bands */}
        {visibleIndicators.bb !== false && bb && (
          <span data-testid="hud-bb" className="flex items-center space-x-1 text-accent-cyan">
            <span className="text-border-card">|</span>
            <span className="text-text-muted">BB:</span>
            <span title="Upper Band">{formatPrice(bb.upper)}</span>
            <span className="text-text-muted">/</span>
            <span title="Basis (20 SMA)">{formatPrice(bb.middle)}</span>
            <span className="text-text-muted">/</span>
            <span title="Lower Band">{formatPrice(bb.lower)}</span>
            <span className="text-text-muted text-[9px]">({bb.bandwidth.toFixed(1)}% BW)</span>
          </span>
        )}

        {/* VWAP */}
        {visibleIndicators.vwap !== false && vwap && (
          <span data-testid="hud-vwap" className="flex items-center space-x-1 text-accent-amber">
            <span className="text-border-card">|</span>
            <span className="text-text-muted">VWAP:</span>
            <span className="font-semibold">{formatPrice(vwap.value)}</span>
          </span>
        )}
      </div>
    </div>
  );
};
