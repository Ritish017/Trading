import React from 'react';
import type { OHLCV, Timeframe } from '../types/market';
import { LightweightChart } from './chart/LightweightChart';
import type { IndicatorKey } from './chart/IndicatorControls';

export interface CandlestickChartProps {
  candles: OHLCV[];
  symbol: string;
  showBB?: boolean;
  showVWAP?: boolean;
  showRSI?: boolean;
  showMACD?: boolean;
  showVOL?: boolean;
  timeframe?: Timeframe;
  onTimeframeChange?: (tf: Timeframe) => void;
  onToggleIndicator?: (id: IndicatorKey) => void;
  hideControls?: boolean;
  hideHUD?: boolean;
  className?: string;
}

/**
 * Backward-compatible wrapper component.
 * Delegates to the production-grade LightweightChart component.
 */
export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  candles,
  symbol,
  showBB = true,
  showVWAP = true,
  showRSI = false,
  showMACD = false,
  showVOL = true,
  timeframe = '1h',
  onTimeframeChange,
  onToggleIndicator,
  hideControls = true,
  hideHUD = false,
  className = '',
}) => {
  return (
    <LightweightChart
      candles={candles}
      symbol={symbol}
      showBB={showBB}
      showVWAP={showVWAP}
      showRSI={showRSI}
      showMACD={showMACD}
      showVOL={showVOL}
      timeframe={timeframe}
      onTimeframeChange={onTimeframeChange}
      onToggleIndicator={onToggleIndicator}
      hideControls={hideControls}
      hideHUD={hideHUD}
      className={className}
    />
  );
};

export default CandlestickChart;
