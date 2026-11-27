/**
 * ============================================================================
 * Milestone 3: Lightweight Charts Canvas, Controls, HUD & Testing Suite
 * ============================================================================
 * Verifies:
 * 1. TimeframeSelector: All 6 resolutions ('1m','5m','15m','1h','4h','1d'),
 *    active state styling, ARIA roles, click triggers, and keyboard navigation.
 * 2. IndicatorControls: Independent toggle pills for BB, VWAP, RSI, MACD, VOL,
 *    active states, accessibility attributes (role="switch", aria-checked).
 * 3. ChartHUD: Fallback to latest candle, crosshair hover extraction, bullish (#10B981)
 *    vs bearish (#EF4444) color coding, formatted OHLCV and indicator badges.
 * 4. HUD Formatting Utilities: formatPrice, formatVolume, formatTimestamp.
 * 5. Chart Utilities & Data Mappers: sortAndDeduplicateCandles, mapping functions,
 *    synchronizeCharts reentrancy guard.
 * 6. LightweightChart Integration: Canvas mounting, sub-pane toggling, and clean unmount.
 */

import { act } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, Root } from 'react-dom/client';

// Configure React 18 act environment for happy-dom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { TimeframeSelector, TIMEFRAME_OPTIONS } from './TimeframeSelector';
import { IndicatorControls, INDICATOR_REGISTRY, type IndicatorKey } from './IndicatorControls';
import { ChartHUD, formatPrice, formatVolume, formatTimestamp } from './ChartHUD';
import {
  sortAndDeduplicateCandles,
  mapCandleToCandlestick,
  mapCandlesToCandlestickData,
  mapCandleToVolume,
  mapCandlesToVolumeData,
  mapBollingerBandsData,
  mapVWAPData,
  mapRSIData,
  mapMACDData,
  synchronizeCharts,
  CHART_THEME,
} from './chartUtils';
import { LightweightChart } from './LightweightChart';
import type { OHLCV } from '../../types/market';

// -----------------------------------------------------------------------------
// Reference Fixtures
// -----------------------------------------------------------------------------
const MOCK_CANDLES: OHLCV[] = [
  { time: 1700000000, open: 2000.0, high: 2050.0, low: 1980.0, close: 2040.0, volume: 1500 }, // Bullish
  { time: 1700003600, open: 2040.0, high: 2080.0, low: 2010.0, close: 2020.0, volume: 2200 }, // Bearish
  { time: 1700007200, open: 2020.0, high: 2090.0, low: 2015.0, close: 2085.0, volume: 3100 }, // Bullish (Latest)
];

describe('Milestone 3: Chart Controls, HUD & Integration Test Suite', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  // ===========================================================================
  // 1. TimeframeSelector Component Tests
  // ===========================================================================
  describe('TimeframeSelector.tsx', () => {
    it('renders all 6 supported timeframe intervals with correct labels', () => {
      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="1h"
            onSelectTimeframe={() => {}}
          />
        );
      });

      const buttons = container.querySelectorAll('button[data-timeframe]');
      expect(buttons.length).toBe(6);
      expect(TIMEFRAME_OPTIONS.length).toBe(6);

      const renderedTimeframes = Array.from(buttons).map((btn) =>
        btn.getAttribute('data-timeframe')
      );
      expect(renderedTimeframes).toEqual(['1m', '5m', '15m', '1h', '4h', '1d']);
      expect(TIMEFRAME_OPTIONS.map((o) => o.id)).toEqual(renderedTimeframes);
    });

    it('highlights active timeframe and sets aria-checked="true"', () => {
      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="15m"
            onSelectTimeframe={() => {}}
          />
        );
      });

      const activeBtn = container.querySelector('button[data-timeframe="15m"]') as HTMLButtonElement;
      expect(activeBtn).not.toBeNull();
      expect(activeBtn.getAttribute('aria-checked')).toBe('true');
      expect(activeBtn.className).toContain('text-accent-cyan');

      const inactiveBtn = container.querySelector('button[data-timeframe="1h"]') as HTMLButtonElement;
      expect(inactiveBtn.getAttribute('aria-checked')).toBe('false');
      expect(inactiveBtn.className).not.toContain('text-accent-cyan');
    });

    it('fires onSelectTimeframe when an inactive timeframe pill is clicked', () => {
      const handleSelect = vi.fn();

      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="1h"
            onSelectTimeframe={handleSelect}
          />
        );
      });

      const targetBtn = container.querySelector('button[data-timeframe="4h"]') as HTMLButtonElement;
      act(() => {
        targetBtn.click();
      });

      expect(handleSelect).toHaveBeenCalledTimes(1);
      expect(handleSelect).toHaveBeenCalledWith('4h');
    });

    it('does not fire onSelectTimeframe when already active timeframe is clicked', () => {
      const handleSelect = vi.fn();

      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="1h"
            onSelectTimeframe={handleSelect}
          />
        );
      });

      const activeBtn = container.querySelector('button[data-timeframe="1h"]') as HTMLButtonElement;
      act(() => {
        activeBtn.click();
      });

      expect(handleSelect).not.toHaveBeenCalled();
    });

    it('supports keyboard navigation via Arrow keys across timeframes', () => {
      const handleSelect = vi.fn();

      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="15m"
            onSelectTimeframe={handleSelect}
          />
        );
      });

      const group = container.querySelector('[role="radiogroup"]') as HTMLDivElement;

      // Press ArrowRight to move from '15m' to '1h'
      act(() => {
        group.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
        );
      });

      expect(handleSelect).toHaveBeenCalledWith('1h');

      // Press ArrowLeft to move from '15m' to '5m'
      act(() => {
        group.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
        );
      });

      expect(handleSelect).toHaveBeenCalledWith('5m');
    });

    it('respects disabled prop and prevents selection', () => {
      const handleSelect = vi.fn();

      act(() => {
        root.render(
          <TimeframeSelector
            activeTimeframe="1h"
            onSelectTimeframe={handleSelect}
            disabled={true}
          />
        );
      });

      const targetBtn = container.querySelector('button[data-timeframe="5m"]') as HTMLButtonElement;
      expect(targetBtn.disabled).toBe(true);

      act(() => {
        targetBtn.click();
      });

      expect(handleSelect).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // 2. IndicatorControls Component Tests
  // ===========================================================================
  describe('IndicatorControls.tsx', () => {
    const defaultIndicators: Record<IndicatorKey, boolean> = {
      BB: true,
      VWAP: true,
      RSI: false,
      MACD: false,
      VOL: true,
    };

    it('renders all 5 indicator toggle pills (BB, VWAP, RSI, MACD, VOL)', () => {
      act(() => {
        root.render(
          <IndicatorControls
            activeIndicators={defaultIndicators}
            onToggleIndicator={() => {}}
          />
        );
      });

      const toggles = container.querySelectorAll('button[data-indicator]');
      expect(toggles.length).toBe(5);
      expect(INDICATOR_REGISTRY.length).toBe(5);

      const keys = Array.from(toggles).map((t) => t.getAttribute('data-indicator'));
      expect(keys).toEqual(['BB', 'VWAP', 'RSI', 'MACD', 'VOL']);
      expect(INDICATOR_REGISTRY.map((r) => r.id)).toEqual(keys);
    });

    it('correctly sets aria-checked for active and inactive toggles', () => {
      act(() => {
        root.render(
          <IndicatorControls
            activeIndicators={defaultIndicators}
            onToggleIndicator={() => {}}
          />
        );
      });

      const bbBtn = container.querySelector('button[data-indicator="BB"]') as HTMLButtonElement;
      expect(bbBtn.getAttribute('aria-checked')).toBe('true');
      expect(bbBtn.getAttribute('role')).toBe('switch');

      const rsiBtn = container.querySelector('button[data-indicator="RSI"]') as HTMLButtonElement;
      expect(rsiBtn.getAttribute('aria-checked')).toBe('false');
    });

    it('calls onToggleIndicator with key when button is clicked', () => {
      const handleToggle = vi.fn();

      act(() => {
        root.render(
          <IndicatorControls
            activeIndicators={defaultIndicators}
            onToggleIndicator={handleToggle}
          />
        );
      });

      const macdBtn = container.querySelector('button[data-indicator="MACD"]') as HTMLButtonElement;
      act(() => {
        macdBtn.click();
      });

      expect(handleToggle).toHaveBeenCalledTimes(1);
      expect(handleToggle).toHaveBeenCalledWith('MACD');
    });
  });

  // ===========================================================================
  // 3. ChartHUD Component Tests
  // ===========================================================================
  describe('ChartHUD.tsx', () => {
    it('renders placeholder when candle is null', () => {
      act(() => {
        root.render(
          <ChartHUD
            symbol="BTC/USDT"
            candle={null}
          />
        );
      });

      expect(container.textContent).toContain('AWAITING CANDLE TELEMETRY...');
    });

    it('displays latest candle fallback with [LIVE] badge when crosshair is off-chart', () => {
      const latestCandle = MOCK_CANDLES[2]; // Bullish: open 2020, close 2085

      act(() => {
        root.render(
          <ChartHUD
            symbol="BTC/USDT"
            candle={latestCandle}
            isCrosshairActive={false}
          />
        );
      });

      const modeBadge = container.querySelector('[data-testid="chart-hud-mode"]');
      expect(modeBadge?.textContent).toBe('LIVE');
      expect(container.textContent).toContain('2,085.00'); // Close price
    });

    it('applies green color coding (text-bull-green) when Close >= Open', () => {
      const bullCandle = MOCK_CANDLES[0]; // Open 2000, Close 2040 (+40)

      act(() => {
        root.render(
          <ChartHUD
            symbol="ETH/USDT"
            candle={bullCandle}
          />
        );
      });

      const changeEl = container.querySelector('[data-testid="hud-change"]');
      expect(changeEl?.className).toContain('text-bull-green');
      expect(changeEl?.textContent).toContain('+40.00');
      expect(changeEl?.textContent).toContain('+2.00%');
    });

    it('applies red color coding (text-bear-red) when Close < Open', () => {
      const bearCandle = MOCK_CANDLES[1]; // Open 2040, Close 2020 (-20)

      act(() => {
        root.render(
          <ChartHUD
            symbol="ETH/USDT"
            candle={bearCandle}
          />
        );
      });

      const changeEl = container.querySelector('[data-testid="hud-change"]');
      expect(changeEl?.className).toContain('text-bear-red');
      expect(changeEl?.textContent).toContain('-20.00');
    });

    it('displays [HOVER] mode and calculated indicators when crosshair is active', () => {
      const hoveredCandle = MOCK_CANDLES[0];
      const mockIndicators = {
        rsi: { time: hoveredCandle.time, value: 72.5 },
        macd: { time: hoveredCandle.time, macd: 15.4, signal: 10.2, histogram: 5.2 },
        bb: {
          time: hoveredCandle.time,
          upper: 2100.0,
          middle: 2040.0,
          lower: 1980.0,
          bandwidth: 5.88,
          percentB: 0.5,
        },
        vwap: { time: hoveredCandle.time, value: 2025.5 },
      };

      act(() => {
        root.render(
          <ChartHUD
            symbol="BTC/USDT"
            candle={hoveredCandle}
            indicators={mockIndicators}
            isCrosshairActive={true}
          />
        );
      });

      const modeBadge = container.querySelector('[data-testid="chart-hud-mode"]');
      expect(modeBadge?.textContent).toBe('HOVER');

      // Verify indicator values render
      expect(container.querySelector('[data-testid="hud-rsi"]')?.textContent).toContain('72.50');
      expect(container.querySelector('[data-testid="hud-rsi"]')?.textContent).toContain('[OB]'); // Overbought >= 70
      expect(container.querySelector('[data-testid="hud-macd"]')?.textContent).toContain('+15.40');
      expect(container.querySelector('[data-testid="hud-bb"]')?.textContent).toContain('2,100.00');
      expect(container.querySelector('[data-testid="hud-vwap"]')?.textContent).toContain('2,025.50');
    });
  });

  // ===========================================================================
  // 4. Formatting Utilities Tests
  // ===========================================================================
  describe('HUD Formatting Utilities', () => {
    it('formatPrice handles large values with commas and decimals', () => {
      expect(formatPrice(65432.1)).toBe('65,432.10');
      expect(formatPrice(123.456)).toBe('123.46');
      expect(formatPrice(0.00452)).toBe('0.004520');
      expect(formatPrice(NaN)).toBe('—');
    });

    it('formatVolume converts numbers to K and M suffixes', () => {
      expect(formatVolume(2500000)).toBe('2.50M');
      expect(formatVolume(45000)).toBe('45.00K');
      expect(formatVolume(123.45)).toBe('123.45');
    });

    it('formatTimestamp outputs standardized UTC format', () => {
      const ts = 1700000000; // 2023-11-14 22:13:20 UTC
      expect(formatTimestamp(ts)).toBe('2023-11-14 22:13:20 UTC');
    });
  });

  // ===========================================================================
  // 5. Chart Utilities & Data Mappers
  // ===========================================================================
  describe('chartUtils.ts', () => {
    it('sortAndDeduplicateCandles sorts out-of-order candles and deduplicates timestamps', () => {
      const unsorted: OHLCV[] = [
        { time: 1700007200, open: 2020, high: 2090, low: 2015, close: 2085, volume: 3100 },
        { time: 1700000000, open: 2000, high: 2050, low: 1980, close: 2040, volume: 1500 },
        { time: 1700003600, open: 2040, high: 2080, low: 2010, close: 2020, volume: 2200 },
        { time: 1700003600, open: 2040, high: 2085, low: 2010, close: 2025, volume: 2300 }, // Duplicate
      ];

      const result = sortAndDeduplicateCandles(unsorted);
      expect(result.length).toBe(3);
      expect(result[0].time).toBe(1700000000);
      expect(result[1].time).toBe(1700003600);
      expect(result[1].close).toBe(2025); // Overwritten with latest duplicate
      expect(result[2].time).toBe(1700007200);
    });

    it('mapCandleToVolume assigns emerald green for bull candles and rose red for bear candles', () => {
      const bull = MOCK_CANDLES[0]; // close 2040 > open 2000
      const bear = MOCK_CANDLES[1]; // close 2020 < open 2040

      const bullVol = mapCandleToVolume(bull);
      const bearVol = mapCandleToVolume(bear);

      expect(bullVol.color).toBe(CHART_THEME.bullGreenAlpha);
      expect(bearVol.color).toBe(CHART_THEME.bearRedAlpha);

      const allCandles = mapCandlesToCandlestickData(MOCK_CANDLES);
      expect(allCandles.length).toBe(3);
      expect(allCandles[0].close).toBe(2040);
      expect(mapCandleToCandlestick(bull).open).toBe(2000);

      const allVol = mapCandlesToVolumeData(MOCK_CANDLES);
      expect(allVol.length).toBe(3);
      expect(allVol[0].value).toBe(1500);
    });

    it('mapBollingerBandsData, mapVWAPData, mapRSIData, mapMACDData transform results accurately', () => {
      const bb = mapBollingerBandsData([
        { time: 1700000000, upper: 2100, middle: 2040, lower: 1980, bandwidth: 5.88, percentB: 0.5 },
      ]);
      expect(bb.upper[0].value).toBe(2100);
      expect(bb.middle[0].value).toBe(2040);
      expect(bb.lower[0].value).toBe(1980);

      const vwap = mapVWAPData([{ time: 1700000000, value: 2035 }]);
      expect(vwap[0].value).toBe(2035);

      const rsi = mapRSIData([{ time: 1700000000, value: 55.4 }]);
      expect(rsi[0].value).toBe(55.4);

      const macd = mapMACDData([
        { time: 1700000000, macd: 12.5, signal: 8.5, histogram: 4.0 },
        { time: 1700003600, macd: -5.0, signal: -2.0, histogram: -3.0 },
      ]);
      expect(macd.macd[0].value).toBe(12.5);
      expect(macd.signal[0].value).toBe(8.5);
      expect(macd.histogram[0].color).toBe(CHART_THEME.macdHistBull);
      expect(macd.histogram[1].color).toBe(CHART_THEME.macdHistBear);
    });

    it('synchronizeCharts links visible logical ranges without reentrant loop', () => {
      let rangeHandlerA: ((r: any) => void) | null = null;
      let rangeHandlerB: ((r: any) => void) | null = null;
      let currentRangeA = { from: 10, to: 20 };
      let currentRangeB = { from: 10, to: 20 };

      const timeScaleA = {
        getVisibleLogicalRange: () => currentRangeA,
        setVisibleLogicalRange: vi.fn((r) => { currentRangeA = r; }),
        subscribeVisibleLogicalRangeChange: vi.fn((h) => { rangeHandlerA = h; }),
        unsubscribeVisibleLogicalRangeChange: vi.fn(),
      };
      const mockChartA: any = {
        timeScale: () => timeScaleA,
      };

      const timeScaleB = {
        getVisibleLogicalRange: () => currentRangeB,
        setVisibleLogicalRange: vi.fn((r) => { currentRangeB = r; }),
        subscribeVisibleLogicalRangeChange: vi.fn((h) => { rangeHandlerB = h; }),
        unsubscribeVisibleLogicalRangeChange: vi.fn(),
      };
      const mockChartB: any = {
        timeScale: () => timeScaleB,
      };

      const cleanup = synchronizeCharts([mockChartA, mockChartB]);
      expect(timeScaleA.subscribeVisibleLogicalRangeChange).toHaveBeenCalled();
      expect(timeScaleB.subscribeVisibleLogicalRangeChange).toHaveBeenCalled();

      // Trigger scroll/zoom on Chart A
      const newRange = { from: 15, to: 30 };
      rangeHandlerA!(newRange);
      expect(timeScaleB.setVisibleLogicalRange).toHaveBeenCalledWith(newRange);

      // Trigger scroll/zoom on Chart B (reverse sync)
      const newRangeB = { from: 20, to: 40 };
      rangeHandlerB!(newRangeB);
      expect(timeScaleA.setVisibleLogicalRange).toHaveBeenCalledWith(newRangeB);

      // Clean up
      cleanup();
      expect(timeScaleA.unsubscribeVisibleLogicalRangeChange).toHaveBeenCalled();
      expect(timeScaleB.unsubscribeVisibleLogicalRangeChange).toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // 6. LightweightChart Integration Tests
  // ===========================================================================
  describe('LightweightChart.tsx Component Integration', () => {
    it('mounts without crashing and renders main canvas and ChartHUD', () => {
      act(() => {
        root.render(
          <LightweightChart
            candles={MOCK_CANDLES}
            symbol="BTC/USDT"
            timeframe="1h"
            showBB={true}
            showVWAP={true}
            showRSI={false}
            showMACD={false}
          />
        );
      });

      expect(container.querySelector('[data-testid="lightweight-chart-wrapper"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="lightweight-main-canvas"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="chart-hud-container"]')).not.toBeNull();
    });

    it('mounts RSI and MACD sub-panes when enabled via props', () => {
      act(() => {
        root.render(
          <LightweightChart
            candles={MOCK_CANDLES}
            symbol="BTC/USDT"
            timeframe="1h"
            showBB={true}
            showVWAP={true}
            showRSI={true}
            showMACD={true}
          />
        );
      });

      expect(container.querySelector('[data-testid="rsi-subpane-container"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="macd-subpane-container"]')).not.toBeNull();
    });

    it('toggles RSI sub-pane on and off interactively', () => {
      const handleToggle = vi.fn();

      act(() => {
        root.render(
          <LightweightChart
            candles={MOCK_CANDLES}
            symbol="BTC/USDT"
            showRSI={false}
            onToggleIndicator={handleToggle}
          />
        );
      });

      expect(container.querySelector('[data-testid="rsi-subpane-container"]')).toBeNull();

      // Click RSI toggle pill
      const rsiToggle = container.querySelector('[data-testid="indicator-toggle-rsi"]') as HTMLButtonElement;
      act(() => {
        rsiToggle.click();
      });

      expect(handleToggle).toHaveBeenCalledWith('RSI');
      expect(container.querySelector('[data-testid="rsi-subpane-container"]')).not.toBeNull();
    });

    it('dispatches onTimeframeChange when new timeframe is selected', () => {
      const handleTfChange = vi.fn();

      act(() => {
        root.render(
          <LightweightChart
            candles={MOCK_CANDLES}
            symbol="BTC/USDT"
            timeframe="1h"
            onTimeframeChange={handleTfChange}
          />
        );
      });

      const tfBtn = container.querySelector('[data-testid="timeframe-btn-4h"]') as HTMLButtonElement;
      act(() => {
        tfBtn.click();
      });

      expect(handleTfChange).toHaveBeenCalledWith('4h');
    });

    it('hides controls and HUD when hideControls and hideHUD are true', () => {
      act(() => {
        root.render(
          <LightweightChart
            candles={MOCK_CANDLES}
            symbol="BTC/USDT"
            hideControls={true}
            hideHUD={true}
          />
        );
      });

      expect(container.querySelector('[role="radiogroup"]')).toBeNull(); // TimeframeSelector hidden
      expect(container.querySelector('[role="group"]')).toBeNull(); // IndicatorControls hidden
      expect(container.querySelector('[data-testid="chart-hud-container"]')).toBeNull(); // ChartHUD hidden
    });
  });
});
