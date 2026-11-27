import {
  ColorType,
  CrosshairMode,
  LineStyle,
  type DeepPartial,
  type ChartOptions,
  type IChartApi,
  type CandlestickData,
  type HistogramData,
  type LineData,
  type UTCTimestamp,
  type LogicalRange,
} from 'lightweight-charts';
import type {
  OHLCV,
  RSIResult,
  MACDResult,
  BollingerBandsResult,
  VWAPResult,
} from '../../types/market';

/**
 * Institutional Terminal Chart Theme Palette
 * Grounded in Bloomberg Dark Aesthetic & Tailwind tokens
 */
export const CHART_THEME = {
  background: '#090d16',
  cardBackground: '#0f172a',
  surface: '#131d31',
  border: '#1e293b',
  subtleBorder: '#162032',
  gridLines: 'rgba(30, 41, 59, 0.4)',
  textColor: '#94a3b8',
  textPrimary: '#f8fafc',
  fontFamily: '"JetBrains Mono", monospace',

  // Candles
  bullGreen: '#10b981', // Emerald-500
  bearRed: '#ef4444',   // Rose-500
  bullGreenAlpha: 'rgba(16, 185, 129, 0.35)',
  bearRedAlpha: 'rgba(239, 68, 68, 0.35)',

  // Crosshairs & Accents
  crosshair: '#06b6d4', // Cyan-500
  accentCyan: '#06b6d4',
  accentAmber: '#f59e0b',

  // Overlays
  bbUpper: '#38bdf8', // Sky-400
  bbMiddle: '#f59e0b', // Amber-500
  bbLower: '#38bdf8', // Sky-400
  vwap: '#f59e0b', // Amber-500 (or #a855f7)

  // Sub-Panes
  rsiLine: '#f97316', // Orange-500
  rsiOverbought: '#ef4444',
  rsiOversold: '#10b981',
  rsiMidline: '#475569',

  macdLine: '#3b82f6',   // Blue-500
  macdSignal: '#f59e0b', // Amber-500
  macdHistBull: '#10b981',
  macdHistBear: '#ef4444',
  macdZero: '#334155',
} as const;

/**
 * Returns deep-partial base options ensuring standard 70px minimum right price scale
 * for pixel-perfect vertical alignment across stacked panes.
 */
export function getBaseChartOptions(
  overrides?: DeepPartial<ChartOptions>
): DeepPartial<ChartOptions> {
  const base: DeepPartial<ChartOptions> = {
    layout: {
      background: { type: ColorType.Solid, color: CHART_THEME.background },
      textColor: CHART_THEME.textColor,
      fontSize: 11,
      fontFamily: CHART_THEME.fontFamily,
    },
    grid: {
      vertLines: { color: CHART_THEME.gridLines },
      horzLines: { color: CHART_THEME.gridLines },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: {
        color: CHART_THEME.crosshair,
        width: 1,
        style: LineStyle.Dashed,
        labelBackgroundColor: CHART_THEME.cardBackground,
      },
      horzLine: {
        color: CHART_THEME.crosshair,
        width: 1,
        style: LineStyle.Dashed,
        labelBackgroundColor: CHART_THEME.cardBackground,
      },
    },
    rightPriceScale: {
      borderColor: CHART_THEME.border,
      minimumWidth: 70, // Pixel-aligned crosshairs across panes
      scaleMargins: {
        top: 0.1,
        bottom: 0.25, // 25% space at bottom for secondary volume overlay
      },
      autoScale: true,
      alignLabels: true,
    },
    timeScale: {
      borderColor: CHART_THEME.border,
      timeVisible: true,
      secondsVisible: false,
      barSpacing: 10,
      minBarSpacing: 2,
      rightOffset: 6,
      fixLeftEdge: true,
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: true,
    },
    handleScale: {
      axisPressedMouseMove: true,
      mouseWheel: true,
      pinch: true,
    },
  };

  return { ...base, ...overrides };
}

/**
 * Deduplicates and sorts candles chronologically (time[i] > time[i-1]).
 * Lightweight Charts throws an uncaught exception if duplicate or unsorted timestamps are passed.
 */
export function sortAndDeduplicateCandles(candles: OHLCV[]): OHLCV[] {
  if (!candles || candles.length === 0) return [];
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const deduped: OHLCV[] = [];
  for (const c of sorted) {
    if (deduped.length === 0 || deduped[deduped.length - 1].time < c.time) {
      deduped.push(c);
    } else if (deduped[deduped.length - 1].time === c.time) {
      // Overwrite duplicate with latest candle
      deduped[deduped.length - 1] = c;
    }
  }
  return deduped;
}

/**
 * Maps OHLCV to CandlestickData
 */
export function mapCandleToCandlestick(candle: OHLCV): CandlestickData {
  return {
    time: candle.time as UTCTimestamp,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  };
}

export function mapCandlesToCandlestickData(candles: OHLCV[]): CandlestickData[] {
  return candles.map(mapCandleToCandlestick);
}

/**
 * Maps OHLCV to HistogramData for Volume series
 */
export function mapCandleToVolume(candle: OHLCV): HistogramData {
  const isBull = candle.close >= candle.open;
  return {
    time: candle.time as UTCTimestamp,
    value: candle.volume,
    color: isBull ? CHART_THEME.bullGreenAlpha : CHART_THEME.bearRedAlpha,
  };
}

export function mapCandlesToVolumeData(candles: OHLCV[]): HistogramData[] {
  return candles.map(mapCandleToVolume);
}

/**
 * Maps Bollinger Bands results to upper, middle, and lower LineData series
 */
export function mapBollingerBandsData(bbResults: BollingerBandsResult[]): {
  upper: LineData[];
  middle: LineData[];
  lower: LineData[];
} {
  const upper: LineData[] = [];
  const middle: LineData[] = [];
  const lower: LineData[] = [];

  for (const b of bbResults) {
    const time = b.time as UTCTimestamp;
    upper.push({ time, value: b.upper });
    middle.push({ time, value: b.middle });
    lower.push({ time, value: b.lower });
  }

  return { upper, middle, lower };
}

/**
 * Maps VWAP results to LineData series
 */
export function mapVWAPData(vwapResults: VWAPResult[]): LineData[] {
  return vwapResults.map((v) => ({
    time: v.time as UTCTimestamp,
    value: v.value,
  }));
}

/**
 * Maps RSI results to LineData series
 */
export function mapRSIData(rsiResults: RSIResult[]): LineData[] {
  return rsiResults.map((r) => ({
    time: r.time as UTCTimestamp,
    value: r.value,
  }));
}

/**
 * Maps MACD results to MACD line, Signal line, and color-coded Histogram
 */
export function mapMACDData(macdResults: MACDResult[]): {
  macd: LineData[];
  signal: LineData[];
  histogram: HistogramData[];
} {
  const macd: LineData[] = [];
  const signal: LineData[] = [];
  const histogram: HistogramData[] = [];

  for (const m of macdResults) {
    const time = m.time as UTCTimestamp;
    macd.push({ time, value: m.macd });
    signal.push({ time, value: m.signal });
    histogram.push({
      time,
      value: m.histogram,
      color: m.histogram >= 0 ? CHART_THEME.macdHistBull : CHART_THEME.macdHistBear,
    });
  }

  return { macd, signal, histogram };
}

/**
 * Debounced ResizeObserver using requestAnimationFrame
 * Prevents layout thrashing and guards against 0-dimension projections
 */
export function createDebouncedResizeObserver(
  container: HTMLElement,
  onResize: (width: number, height: number) => void
): () => void {
  let animationFrameId: number | null = null;

  const observer = new ResizeObserver((entries) => {
    if (!entries || entries.length === 0) return;
    const { width, height } = entries[0].contentRect;
    if (width <= 0 || height <= 0) return;

    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
    }

    animationFrameId = requestAnimationFrame(() => {
      onResize(width, height);
      animationFrameId = null;
    });
  });

  observer.observe(container);

  return () => {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    observer.disconnect();
  };
}

/**
 * Synchronizes visible logical range across multiple Lightweight Charts instances.
 * Includes a reentrancy guard (`isSyncing`) and an epsilon tolerance (0.005) to eliminate
 * circular event loops, jitter, and oscillation.
 */
export function synchronizeCharts(
  charts: (IChartApi | null | undefined)[]
): () => void {
  const activeCharts = charts.filter((c): c is IChartApi => Boolean(c));
  if (activeCharts.length <= 1) return () => {};

  let isSyncing = false;
  const cleanups: (() => void)[] = [];

  activeCharts.forEach((sourceChart, sourceIndex) => {
    const handler = (range: LogicalRange | null) => {
      if (isSyncing || !range) return;
      isSyncing = true;
      try {
        activeCharts.forEach((targetChart, targetIndex) => {
          if (sourceIndex !== targetIndex) {
            const currentRange = targetChart.timeScale().getVisibleLogicalRange();
            if (
              !currentRange ||
              Math.abs(currentRange.from - range.from) > 0.005 ||
              Math.abs(currentRange.to - range.to) > 0.005
            ) {
              targetChart.timeScale().setVisibleLogicalRange(range);
            }
          }
        });
      } finally {
        isSyncing = false;
      }
    };

    sourceChart.timeScale().subscribeVisibleLogicalRangeChange(handler);
    cleanups.push(() => {
      sourceChart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);
    });
  });

  return () => {
    cleanups.forEach((cleanup) => cleanup());
  };
}
