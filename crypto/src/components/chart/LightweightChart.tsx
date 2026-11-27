import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import {
  createChart,
  type IChartApi,
  type ISeriesApi,
  ColorType,
  CrosshairMode,
  LineStyle,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { OHLCV, Timeframe } from '../../types/market';
import {
  calculateBollingerBands,
  calculateVWAP,
  calculateRSI,
  calculateMACD,
} from '../../analytics/indicators';
import {
  CHART_THEME,
  getBaseChartOptions,
  sortAndDeduplicateCandles,
  mapCandleToCandlestick,
  mapCandlesToCandlestickData,
  mapCandleToVolume,
  mapCandlesToVolumeData,
  mapBollingerBandsData,
  mapVWAPData,
  mapRSIData,
  mapMACDData,
  createDebouncedResizeObserver,
  synchronizeCharts,
} from './chartUtils';
import { TimeframeSelector } from './TimeframeSelector';
import { IndicatorControls, type IndicatorKey } from './IndicatorControls';
import { ChartHUD, type ChartHUDIndicators } from './ChartHUD';

export interface LightweightChartProps {
  candles: OHLCV[];
  symbol: string;
  timeframe?: Timeframe;
  onTimeframeChange?: (tf: Timeframe) => void;
  showBB?: boolean;
  showVWAP?: boolean;
  showRSI?: boolean;
  showMACD?: boolean;
  showVOL?: boolean;
  onToggleIndicator?: (id: IndicatorKey) => void;
  hideControls?: boolean;
  hideHUD?: boolean;
  className?: string;
}

export const LightweightChart: React.FC<LightweightChartProps> = ({
  candles,
  symbol,
  timeframe = '1h',
  onTimeframeChange,
  showBB = true,
  showVWAP = true,
  showRSI = false,
  showMACD = false,
  showVOL = true,
  onToggleIndicator,
  hideControls = false,
  hideHUD = false,
  className = '',
}) => {
  // DOM container refs
  const mainContainerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const macdContainerRef = useRef<HTMLDivElement>(null);

  // Chart instance refs
  const mainChartRef = useRef<IChartApi | null>(null);
  const rsiChartRef = useRef<IChartApi | null>(null);
  const macdChartRef = useRef<IChartApi | null>(null);

  // Series refs (Main Chart)
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbMiddleSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const vwapSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  // Series refs (Sub-Panes)
  const rsiSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const signalLineSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const macdHistSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);

  // Synchronizer cleanup ref
  const syncCleanupRef = useRef<(() => void) | null>(null);

  // Tracking previous data state for real-time 60 FPS update differentiation
  const prevCandlesLengthRef = useRef<number>(0);
  const prevSymbolRef = useRef<string>(symbol);
  const prevTimeframeRef = useRef<Timeframe>(timeframe);
  const lastBarTimeRef = useRef<number | null>(null);

  // Indicator visibility state
  const [activeIndicators, setActiveIndicators] = useState<Record<IndicatorKey, boolean>>({
    BB: showBB,
    VWAP: showVWAP,
    RSI: showRSI,
    MACD: showMACD,
    VOL: showVOL,
  });

  // Keep internal indicator state in sync with props
  useEffect(() => {
    setActiveIndicators({
      BB: showBB,
      VWAP: showVWAP,
      RSI: showRSI,
      MACD: showMACD,
      VOL: showVOL,
    });
  }, [showBB, showVWAP, showRSI, showMACD, showVOL]);

  // Active timeframe state
  const [activeTf, setActiveTf] = useState<Timeframe>(timeframe);
  useEffect(() => {
    setActiveTf(timeframe);
  }, [timeframe]);

  const handleTimeframeSelect = (tf: Timeframe) => {
    setActiveTf(tf);
    onTimeframeChange?.(tf);
  };

  const handleIndicatorToggle = (id: IndicatorKey) => {
    setActiveIndicators((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
    onToggleIndicator?.(id);
  };

  // Deduplicated and sorted historical candles
  const dedupedCandles = useMemo(() => {
    return sortAndDeduplicateCandles(candles);
  }, [candles]);

  // Compute indicators
  const bbResults = useMemo(() => {
    return activeIndicators.BB && dedupedCandles.length >= 20
      ? calculateBollingerBands(dedupedCandles, 20, 2)
      : [];
  }, [dedupedCandles, activeIndicators.BB]);

  const vwapResults = useMemo(() => {
    return activeIndicators.VWAP && dedupedCandles.length > 0
      ? calculateVWAP(dedupedCandles, true)
      : [];
  }, [dedupedCandles, activeIndicators.VWAP]);

  const rsiResults = useMemo(() => {
    return dedupedCandles.length >= 15
      ? calculateRSI(dedupedCandles, 14)
      : [];
  }, [dedupedCandles]);

  const macdResults = useMemo(() => {
    return dedupedCandles.length >= 34
      ? calculateMACD(dedupedCandles, 12, 26, 9)
      : [];
  }, [dedupedCandles]);

  // Lookup maps for O(1) crosshair HUD extraction
  const candleMap = useMemo(() => {
    const map = new Map<number, OHLCV>();
    for (const c of dedupedCandles) map.set(c.time, c);
    return map;
  }, [dedupedCandles]);

  const bbMap = useMemo(() => {
    const map = new Map<number, (typeof bbResults)[0]>();
    for (const b of bbResults) map.set(b.time, b);
    return map;
  }, [bbResults]);

  const vwapMap = useMemo(() => {
    const map = new Map<number, (typeof vwapResults)[0]>();
    for (const v of vwapResults) map.set(v.time, v);
    return map;
  }, [vwapResults]);

  const rsiMap = useMemo(() => {
    const map = new Map<number, (typeof rsiResults)[0]>();
    for (const r of rsiResults) map.set(r.time, r);
    return map;
  }, [rsiResults]);

  const macdMap = useMemo(() => {
    const map = new Map<number, (typeof macdResults)[0]>();
    for (const m of macdResults) map.set(m.time, m);
    return map;
  }, [macdResults]);

  // Latest candle fallback for HUD
  const latestCandle = useMemo(() => {
    return dedupedCandles.length > 0 ? dedupedCandles[dedupedCandles.length - 1] : null;
  }, [dedupedCandles]);

  const latestIndicators: ChartHUDIndicators = useMemo(() => {
    if (!latestCandle) return {};
    return {
      rsi: rsiMap.get(latestCandle.time) || null,
      macd: macdMap.get(latestCandle.time) || null,
      bb: bbMap.get(latestCandle.time) || null,
      vwap: vwapMap.get(latestCandle.time) || null,
    };
  }, [latestCandle, rsiMap, macdMap, bbMap, vwapMap]);

  // HUD Active State
  const [hoveredCandle, setHoveredCandle] = useState<OHLCV | null>(latestCandle);
  const [hoveredIndicators, setHoveredIndicators] = useState<ChartHUDIndicators>(latestIndicators);
  const [isCrosshairActive, setIsCrosshairActive] = useState<boolean>(false);

  // Sync HUD fallback when latestCandle or latestIndicators change
  useEffect(() => {
    if (!isCrosshairActive) {
      setHoveredCandle(latestCandle);
      setHoveredIndicators(latestIndicators);
    }
  }, [latestCandle, latestIndicators, isCrosshairActive]);

  // Resynchronize charts function
  const updateChartSynchronization = useCallback(() => {
    if (syncCleanupRef.current) {
      syncCleanupRef.current();
      syncCleanupRef.current = null;
    }

    const charts = [mainChartRef.current, rsiChartRef.current, macdChartRef.current];
    syncCleanupRef.current = synchronizeCharts(charts);

    // Update bottom-most time axis visibility
    const isMacdVisible = Boolean(activeIndicators.MACD && macdChartRef.current);
    const isRsiVisible = Boolean(activeIndicators.RSI && rsiChartRef.current);

    if (macdChartRef.current) {
      macdChartRef.current.timeScale().applyOptions({ visible: true });
    }
    if (rsiChartRef.current) {
      rsiChartRef.current.timeScale().applyOptions({ visible: !isMacdVisible });
    }
    if (mainChartRef.current) {
      mainChartRef.current.timeScale().applyOptions({ visible: !isMacdVisible && !isRsiVisible });
    }
  }, [activeIndicators.MACD, activeIndicators.RSI]);

  // ===========================================================================
  // 1. Mount Main Chart Canvas
  // ===========================================================================
  useEffect(() => {
    if (!mainContainerRef.current) return;

    const chart = createChart(
      mainContainerRef.current,
      getBaseChartOptions({
        timeScale: {
          visible: !activeIndicators.RSI && !activeIndicators.MACD,
        },
      })
    );
    mainChartRef.current = chart;

    // Candlestick Series
    const candleSeries = chart.addCandlestickSeries({
      upColor: CHART_THEME.bullGreen,
      downColor: CHART_THEME.bearRed,
      borderVisible: false,
      wickVisible: true,
      wickUpColor: CHART_THEME.bullGreen,
      wickDownColor: CHART_THEME.bearRed,
      priceFormat: {
        type: 'price',
        precision: 2,
        minMove: 0.01,
      },
    });
    candleSeriesRef.current = candleSeries;

    // Volume Histogram Series (on dedicated 'volume' price scale)
    const volumeSeries = chart.addHistogramSeries({
      priceScaleId: 'volume',
      priceFormat: {
        type: 'volume',
      },
      base: 0,
      visible: activeIndicators.VOL,
    });
    volumeSeriesRef.current = volumeSeries;

    chart.priceScale('volume').applyOptions({
      scaleMargins: {
        top: 0.8, // Volume occupies bottom 20%
        bottom: 0,
      },
      borderVisible: false,
      alignLabels: false,
    });

    // Bollinger Bands Lines
    bbUpperSeriesRef.current = chart.addLineSeries({
      color: CHART_THEME.bbUpper,
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      title: 'BB Upper',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: activeIndicators.BB,
    });

    bbMiddleSeriesRef.current = chart.addLineSeries({
      color: CHART_THEME.bbMiddle,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      title: 'BB Basis',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: activeIndicators.BB,
    });

    bbLowerSeriesRef.current = chart.addLineSeries({
      color: CHART_THEME.bbLower,
      lineWidth: 1,
      lineStyle: LineStyle.Solid,
      title: 'BB Lower',
      lastValueVisible: false,
      priceLineVisible: false,
      visible: activeIndicators.BB,
    });

    // VWAP Line
    vwapSeriesRef.current = chart.addLineSeries({
      color: CHART_THEME.vwap,
      lineWidth: 2,
      lineStyle: LineStyle.Solid,
      title: 'VWAP',
      lastValueVisible: true,
      priceLineVisible: false,
      visible: activeIndicators.VWAP,
    });

    // Crosshair Move Event Listener for HUD
    chart.subscribeCrosshairMove((param) => {
      if (!param || !param.time || param.point === undefined) {
        setIsCrosshairActive(false);
        setHoveredCandle(latestCandle);
        setHoveredIndicators(latestIndicators);
        return;
      }

      const timeVal = param.time as number;
      const c = candleMap.get(timeVal) || null;

      if (c) {
        setIsCrosshairActive(true);
        setHoveredCandle(c);
        setHoveredIndicators({
          rsi: rsiMap.get(timeVal) || null,
          macd: macdMap.get(timeVal) || null,
          bb: bbMap.get(timeVal) || null,
          vwap: vwapMap.get(timeVal) || null,
        });
      } else {
        setIsCrosshairActive(false);
        setHoveredCandle(latestCandle);
        setHoveredIndicators(latestIndicators);
      }
    });

    // Debounced Resize Observer
    const cleanupResize = createDebouncedResizeObserver(
      mainContainerRef.current,
      (width, height) => {
        chart.applyOptions({ width, height });
      }
    );

    updateChartSynchronization();

    return () => {
      cleanupResize();
      if (syncCleanupRef.current) {
        syncCleanupRef.current();
        syncCleanupRef.current = null;
      }
      chart.remove();
      mainChartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbMiddleSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
      vwapSeriesRef.current = null;
    };
  }, []);

  // ===========================================================================
  // 2. Mount / Unmount RSI Sub-Pane Canvas
  // ===========================================================================
  useEffect(() => {
    if (!activeIndicators.RSI) {
      if (rsiChartRef.current) {
        rsiChartRef.current.remove();
        rsiChartRef.current = null;
        rsiSeriesRef.current = null;
        updateChartSynchronization();
      }
      return;
    }

    if (!rsiContainerRef.current) return;

    const chart = createChart(rsiContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: CHART_THEME.background },
        textColor: CHART_THEME.textColor,
        fontSize: 10,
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
        minimumWidth: 70,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: CHART_THEME.border,
        visible: !activeIndicators.MACD,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: true,
      handleScale: true,
    });
    rsiChartRef.current = chart;

    const rsiSeries = chart.addLineSeries({
      color: CHART_THEME.rsiLine,
      lineWidth: 1,
      title: 'RSI(14)',
      priceLineVisible: false,
    });
    rsiSeriesRef.current = rsiSeries;

    // RSI Overbought / Oversold / Midline Horizontal Price Lines
    rsiSeries.createPriceLine({
      price: 70,
      color: CHART_THEME.rsiOverbought,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '70 OB',
    });
    rsiSeries.createPriceLine({
      price: 30,
      color: CHART_THEME.rsiOversold,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '30 OS',
    });
    rsiSeries.createPriceLine({
      price: 50,
      color: CHART_THEME.rsiMidline,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
    });

    if (rsiResults.length > 0) {
      rsiSeries.setData(mapRSIData(rsiResults));
    }

    // Match main chart's visible range if available
    if (mainChartRef.current) {
      const mainRange = mainChartRef.current.timeScale().getVisibleLogicalRange();
      if (mainRange) {
        chart.timeScale().setVisibleLogicalRange(mainRange);
      }
    }

    const cleanupResize = createDebouncedResizeObserver(
      rsiContainerRef.current,
      (width, height) => {
        chart.applyOptions({ width, height });
      }
    );

    updateChartSynchronization();

    return () => {
      cleanupResize();
      chart.remove();
      rsiChartRef.current = null;
      rsiSeriesRef.current = null;
      updateChartSynchronization();
    };
  }, [activeIndicators.RSI]);

  // ===========================================================================
  // 3. Mount / Unmount MACD Sub-Pane Canvas
  // ===========================================================================
  useEffect(() => {
    if (!activeIndicators.MACD) {
      if (macdChartRef.current) {
        macdChartRef.current.remove();
        macdChartRef.current = null;
        macdLineSeriesRef.current = null;
        signalLineSeriesRef.current = null;
        macdHistSeriesRef.current = null;
        updateChartSynchronization();
      }
      return;
    }

    if (!macdContainerRef.current) return;

    const chart = createChart(macdContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: CHART_THEME.background },
        textColor: CHART_THEME.textColor,
        fontSize: 10,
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
        minimumWidth: 70,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: CHART_THEME.border,
        visible: true, // Bottom-most pane has visible time scale
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: true,
      handleScale: true,
    });
    macdChartRef.current = chart;

    const macdLineSeries = chart.addLineSeries({
      color: CHART_THEME.macdLine,
      lineWidth: 1,
      title: 'MACD',
      priceLineVisible: false,
    });
    macdLineSeriesRef.current = macdLineSeries;

    const signalLineSeries = chart.addLineSeries({
      color: CHART_THEME.macdSignal,
      lineWidth: 1,
      title: 'Signal',
      priceLineVisible: false,
    });
    signalLineSeriesRef.current = signalLineSeries;

    const macdHistSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      title: 'Hist',
      base: 0,
      priceLineVisible: false,
    });
    macdHistSeriesRef.current = macdHistSeries;

    macdHistSeries.createPriceLine({
      price: 0,
      color: CHART_THEME.macdZero,
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: false,
    });

    if (macdResults.length > 0) {
      const data = mapMACDData(macdResults);
      macdLineSeries.setData(data.macd);
      signalLineSeries.setData(data.signal);
      macdHistSeries.setData(data.histogram);
    }

    if (mainChartRef.current) {
      const mainRange = mainChartRef.current.timeScale().getVisibleLogicalRange();
      if (mainRange) {
        chart.timeScale().setVisibleLogicalRange(mainRange);
      }
    }

    const cleanupResize = createDebouncedResizeObserver(
      macdContainerRef.current,
      (width, height) => {
        chart.applyOptions({ width, height });
      }
    );

    updateChartSynchronization();

    return () => {
      cleanupResize();
      chart.remove();
      macdChartRef.current = null;
      macdLineSeriesRef.current = null;
      signalLineSeriesRef.current = null;
      macdHistSeriesRef.current = null;
      updateChartSynchronization();
    };
  }, [activeIndicators.MACD]);

  // ===========================================================================
  // 4. Update Indicator Visibility Options (Zero Canvas Recreation)
  // ===========================================================================
  useEffect(() => {
    volumeSeriesRef.current?.applyOptions({ visible: activeIndicators.VOL });
  }, [activeIndicators.VOL]);

  useEffect(() => {
    const isVisible = activeIndicators.BB;
    bbUpperSeriesRef.current?.applyOptions({ visible: isVisible });
    bbMiddleSeriesRef.current?.applyOptions({ visible: isVisible });
    bbLowerSeriesRef.current?.applyOptions({ visible: isVisible });
  }, [activeIndicators.BB]);

  useEffect(() => {
    vwapSeriesRef.current?.applyOptions({ visible: activeIndicators.VWAP });
  }, [activeIndicators.VWAP]);

  // Update timeScale visibility on panes whenever active subpanes change
  useEffect(() => {
    updateChartSynchronization();
  }, [updateChartSynchronization]);

  // ===========================================================================
  // 5. 60 FPS Real-Time Update vs Historical Reload Loop
  // ===========================================================================
  useEffect(() => {
    if (!mainChartRef.current || !candleSeriesRef.current || !volumeSeriesRef.current) {
      return;
    }

    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const bbUpper = bbUpperSeriesRef.current;
    const bbMiddle = bbMiddleSeriesRef.current;
    const bbLower = bbLowerSeriesRef.current;
    const vwapSeries = vwapSeriesRef.current;
    const rsiSeries = rsiSeriesRef.current;
    const macdLine = macdLineSeriesRef.current;
    const signalLine = signalLineSeriesRef.current;
    const macdHist = macdHistSeriesRef.current;

    const prevCount = prevCandlesLengthRef.current;
    const lastBarTime = lastBarTimeRef.current;
    const currentCount = dedupedCandles.length;

    const isSymbolChanged = symbol !== prevSymbolRef.current;
    const isTimeframeChanged = activeTf !== prevTimeframeRef.current;

    // Determine if this is a historical reload or real-time streaming tick
    const isFullReload =
      isSymbolChanged ||
      isTimeframeChanged ||
      prevCount === 0 ||
      Math.abs(currentCount - prevCount) > 1 ||
      currentCount === 0;

    prevSymbolRef.current = symbol;
    prevTimeframeRef.current = activeTf;
    prevCandlesLengthRef.current = currentCount;

    if (isFullReload) {
      // Phase 1: Historical Initialization (setData + fitContent)
      candleSeries.setData(mapCandlesToCandlestickData(dedupedCandles));
      volumeSeries.setData(mapCandlesToVolumeData(dedupedCandles));

      if (activeIndicators.BB && bbResults.length > 0 && bbUpper && bbMiddle && bbLower) {
        const bb = mapBollingerBandsData(bbResults);
        bbUpper.setData(bb.upper);
        bbMiddle.setData(bb.middle);
        bbLower.setData(bb.lower);
      } else {
        bbUpper?.setData([]);
        bbMiddle?.setData([]);
        bbLower?.setData([]);
      }

      if (activeIndicators.VWAP && vwapResults.length > 0 && vwapSeries) {
        vwapSeries.setData(mapVWAPData(vwapResults));
      } else {
        vwapSeries?.setData([]);
      }

      if (rsiSeries && rsiResults.length > 0) {
        rsiSeries.setData(mapRSIData(rsiResults));
      }

      if (macdLine && signalLine && macdHist && macdResults.length > 0) {
        const macdData = mapMACDData(macdResults);
        macdLine.setData(macdData.macd);
        signalLine.setData(macdData.signal);
        macdHist.setData(macdData.histogram);
      }

      if (currentCount > 0) {
        lastBarTimeRef.current = dedupedCandles[currentCount - 1].time;
        mainChartRef.current.timeScale().fitContent();
      }
    } else {
      // Phase 2: Real-time 60 FPS intra-bar or new bar tick (series.update)
      // DO NOT call setData() and DO NOT call fitContent()!
      const latest = dedupedCandles[currentCount - 1];

      // Invariant: time cannot decrease
      if (lastBarTime !== null && latest.time < lastBarTime) {
        return; // Ignore out-of-order packet
      }

      lastBarTimeRef.current = latest.time;

      candleSeries.update(mapCandleToCandlestick(latest));
      volumeSeries.update(mapCandleToVolume(latest));

      if (activeIndicators.BB && bbResults.length > 0 && bbUpper && bbMiddle && bbLower) {
        const latestBb = bbResults[bbResults.length - 1];
        const time = latestBb.time as UTCTimestamp;
        bbUpper.update({ time, value: latestBb.upper });
        bbMiddle.update({ time, value: latestBb.middle });
        bbLower.update({ time, value: latestBb.lower });
      }

      if (activeIndicators.VWAP && vwapResults.length > 0 && vwapSeries) {
        const latestV = vwapResults[vwapResults.length - 1];
        vwapSeries.update({ time: latestV.time as UTCTimestamp, value: latestV.value });
      }

      if (rsiSeries && rsiResults.length > 0) {
        const latestR = rsiResults[rsiResults.length - 1];
        rsiSeries.update({ time: latestR.time as UTCTimestamp, value: latestR.value });
      }

      if (macdLine && signalLine && macdHist && macdResults.length > 0) {
        const latestM = macdResults[macdResults.length - 1];
        const time = latestM.time as UTCTimestamp;
        macdLine.update({ time, value: latestM.macd });
        signalLine.update({ time, value: latestM.signal });
        macdHist.update({
          time,
          value: latestM.histogram,
          color: latestM.histogram >= 0 ? CHART_THEME.macdHistBull : CHART_THEME.macdHistBear,
        });
      }
    }
  }, [
    dedupedCandles,
    symbol,
    activeTf,
    bbResults,
    vwapResults,
    rsiResults,
    macdResults,
    activeIndicators.BB,
    activeIndicators.VWAP,
  ]);

  return (
    <div
      className={`w-full h-full flex flex-col font-mono bg-bg-card select-none relative ${className}`}
      data-testid="lightweight-chart-wrapper"
    >
      {/* Optional Top Controls Toolbar */}
      {!hideControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-border-card bg-bg-surface/50">
          <TimeframeSelector
            activeTimeframe={activeTf}
            onSelectTimeframe={handleTimeframeSelect}
          />
          <IndicatorControls
            activeIndicators={activeIndicators}
            onToggleIndicator={handleIndicatorToggle}
          />
        </div>
      )}

      {/* Main Chart Canvas Area */}
      <div className="relative flex-1 min-h-[300px] w-full overflow-hidden">
        {/* Floating Crosshair Telemetry HUD */}
        {!hideHUD && (
          <div className="absolute top-2 left-3 z-20 pointer-events-none">
            <ChartHUD
              symbol={symbol}
              candle={hoveredCandle}
              indicators={hoveredIndicators}
              isCrosshairActive={isCrosshairActive}
              visibleIndicators={{
                bb: activeIndicators.BB,
                vwap: activeIndicators.VWAP,
                rsi: activeIndicators.RSI,
                macd: activeIndicators.MACD,
                vol: activeIndicators.VOL,
              }}
            />
          </div>
        )}

        {/* Main Canvas Mounting Target */}
        <div
          ref={mainContainerRef}
          data-testid="lightweight-main-canvas"
          className="w-full h-full"
        />
      </div>

      {/* Synchronized RSI Sub-Pane */}
      {activeIndicators.RSI && (
        <div
          data-testid="rsi-subpane-container"
          className="w-full h-[110px] border-t border-border-card relative bg-bg-void/40"
        >
          <div className="absolute top-1 left-2 z-10 text-[9px] font-mono text-orange-400 font-bold pointer-events-none">
            RSI (14)
          </div>
          <div ref={rsiContainerRef} className="w-full h-full" />
        </div>
      )}

      {/* Synchronized MACD Sub-Pane */}
      {activeIndicators.MACD && (
        <div
          data-testid="macd-subpane-container"
          className="w-full h-[130px] border-t border-border-card relative bg-bg-void/40"
        >
          <div className="absolute top-1 left-2 z-10 text-[9px] font-mono text-indigo-400 font-bold pointer-events-none">
            MACD (12, 26, 9)
          </div>
          <div ref={macdContainerRef} className="w-full h-full" />
        </div>
      )}
    </div>
  );
};
