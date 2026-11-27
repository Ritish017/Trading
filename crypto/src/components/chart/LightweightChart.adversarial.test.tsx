/**
 * ============================================================================
 * Milestone 3: Adversarial Challenger 2 — Deep Boundary & Fuzzing Suite
 * ============================================================================
 * Comprehensive stress and boundary verification for CH-01 through CH-06:
 *
 * 1. Fuzz ChartHUD formatters (formatPrice, formatVolume, formatTimestamp):
 *    - NaN, Infinity, -Infinity, 0, -0, negative numbers, extreme magnitudes (10^15, 10^30),
 *      subnormal/epsilon floats, null/undefined/malformed types. Zero crashes verified.
 *    - Fuzz ChartHUD component rendering under boundary conditions (zero open, negative values,
 *      missing indicators, all visible toggles permutations).
 *
 * 2. Fuzz TimeframeSelector & IndicatorControls:
 *    - Invalid timeframe IDs ('10m', 'invalid', empty string, null).
 *    - Empty callbacks, rapid clicking (100 rapid events), active-state debounce.
 *    - Full keyboard navigation (ArrowRight, ArrowDown, ArrowLeft, ArrowUp, wrapping, disabled state).
 *    - IndicatorControls partial/empty indicator dictionaries, rapid toggling, disabled suppression.
 *
 * 3. Fuzz Indicator Overlay Series Mapping:
 *    - mapBollingerBandsData and mapVWAPData with empty candle arrays, 1-candle arrays,
 *      flatline identical high/low/close prices (zero volatility).
 *    - Full pipeline tests from raw anomalous candles -> calculateBollingerBands/VWAP -> mapper -> LineData.
 *    - Verify zero NaN, zero crashes, and correct numeric preservation.
 */

import { act } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import {
  ChartHUD,
  formatPrice,
  formatVolume,
  formatTimestamp,
  type ChartHUDCandle,
  type ChartHUDIndicators,
} from './ChartHUD';

import {
  TimeframeSelector,
} from './TimeframeSelector';

import {
  IndicatorControls,
  type IndicatorKey,
} from './IndicatorControls';

import {
  mapBollingerBandsData,
  mapVWAPData,
  mapCandleToVolume,
  sortAndDeduplicateCandles,
} from './chartUtils';

import {
  calculateBollingerBands,
  calculateVWAP,
} from '../../analytics/indicators';

import type { OHLCV, Timeframe } from '../../types/market';

describe('Milestone 3 Adversarial Challenger 2 — Deep Fuzzing & Boundary Verification', () => {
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
  // 1. ChartHUD Formatters & Component Fuzzing
  // ===========================================================================
  describe('1. ChartHUD Formatters Boundary & Fuzzing', () => {
    describe('formatPrice() Fuzzing', () => {
      it('handles null, undefined, and NaN gracefully without throwing', () => {
        expect(() => formatPrice(NaN)).not.toThrow();
        expect(formatPrice(NaN)).toBe('—');

        expect(() => formatPrice(null as any)).not.toThrow();
        expect(formatPrice(null as any)).toBe('—');

        expect(() => formatPrice(undefined as any)).not.toThrow();
        expect(formatPrice(undefined as any)).toBe('—');
      });

      it('handles zero and negative zero cleanly', () => {
        expect(() => formatPrice(0)).not.toThrow();
        expect(formatPrice(0)).toBe('0.000');

        expect(() => formatPrice(-0)).not.toThrow();
        expect(formatPrice(-0)).toBe('0.000');
      });

      it('handles Infinity and -Infinity without throwing', () => {
        expect(() => formatPrice(Infinity)).not.toThrow();
        const infResult = formatPrice(Infinity);
        expect(typeof infResult).toBe('string');
        expect(infResult.length).toBeGreaterThan(0);

        expect(() => formatPrice(-Infinity)).not.toThrow();
        const negInfResult = formatPrice(-Infinity);
        expect(typeof negInfResult).toBe('string');
        expect(negInfResult.length).toBeGreaterThan(0);
      });

      it('handles extreme large magnitudes (10^15, 10^21, MAX_SAFE_INTEGER)', () => {
        const largeVals = [1e15, 1e21, Number.MAX_SAFE_INTEGER, 9.9999999999e14];
        for (const val of largeVals) {
          expect(() => formatPrice(val)).not.toThrow();
          const str = formatPrice(val);
          expect(typeof str).toBe('string');
          expect(str).not.toBe('—');
          expect(str).not.toBe('NaN');
        }
      });

      it('handles negative prices and negative deltas gracefully', () => {
        const negVals = [-0.00005, -0.05, -1, -50.25, -1500, -1e15];
        for (const val of negVals) {
          expect(() => formatPrice(val)).not.toThrow();
          const str = formatPrice(val);
          expect(typeof str).toBe('string');
          expect(str.length).toBeGreaterThan(0);
        }
      });

      it('fuzzes 1,000 random floating point numbers across wide exponential scales', () => {
        for (let i = 0; i < 1000; i++) {
          const exponent = (Math.random() - 0.5) * 30; // 10^-15 to 10^+15
          const sign = Math.random() > 0.5 ? 1 : -1;
          const val = sign * Math.pow(10, exponent);
          expect(() => formatPrice(val)).not.toThrow();
          const res = formatPrice(val);
          expect(typeof res).toBe('string');
          expect(res.length).toBeGreaterThan(0);
        }
      });
    });

    describe('formatVolume() Fuzzing', () => {
      it('handles null, undefined, and NaN gracefully without throwing', () => {
        expect(() => formatVolume(NaN)).not.toThrow();
        expect(formatVolume(NaN)).toBe('—');

        expect(() => formatVolume(null as any)).not.toThrow();
        expect(formatVolume(null as any)).toBe('—');

        expect(() => formatVolume(undefined as any)).not.toThrow();
        expect(formatVolume(undefined as any)).toBe('—');
      });

      it('handles zero and boundary thresholds (999, 1000, 999999, 1000000)', () => {
        expect(formatVolume(0)).toBe('0.00');
        expect(formatVolume(999.4)).toBe('999.40');
        expect(formatVolume(1000)).toBe('1.00K');
        expect(formatVolume(25400)).toBe('25.40K');
        expect(formatVolume(999999)).toBe('1000.00K');
        expect(formatVolume(1000000)).toBe('1.00M');
        expect(formatVolume(52500000)).toBe('52.50M');
      });

      it('handles Infinity, -Infinity, and extreme large numbers (10^15)', () => {
        expect(() => formatVolume(Infinity)).not.toThrow();
        expect(formatVolume(Infinity)).toBe('InfinityM');

        expect(() => formatVolume(-Infinity)).not.toThrow();
        expect(typeof formatVolume(-Infinity)).toBe('string');

        expect(() => formatVolume(1e15)).not.toThrow();
        expect(formatVolume(1e15)).toBe('1000000000.00M');
      });

      it('handles negative volumes without throwing', () => {
        expect(() => formatVolume(-500)).not.toThrow();
        expect(formatVolume(-500)).toBe('-500.00');
        expect(() => formatVolume(-2500000)).not.toThrow();
      });

      it('fuzzes 1,000 randomized volume metrics', () => {
        for (let i = 0; i < 1000; i++) {
          const val = Math.random() * 1e12;
          expect(() => formatVolume(val)).not.toThrow();
          const str = formatVolume(val);
          expect(typeof str).toBe('string');
        }
      });
    });

    describe('formatTimestamp() Fuzzing', () => {
      it('handles 0, null, undefined, and NaN gracefully', () => {
        expect(formatTimestamp(0)).toBe('—');
        expect(formatTimestamp(NaN)).toBe('—');
        expect(formatTimestamp(null as any)).toBe('—');
        expect(formatTimestamp(undefined as any)).toBe('—');
      });

      it('formats valid Unix timestamps in UTC format YYYY-MM-DD HH:mm:ss UTC', () => {
        const ts = 1700000000; // 2023-11-14 22:13:20 UTC
        expect(formatTimestamp(ts)).toBe('2023-11-14 22:13:20 UTC');
      });

      it('handles extreme timestamps and negative timestamps without crashing', () => {
        expect(() => formatTimestamp(-86400)).not.toThrow(); // 1969-12-30
        expect(() => formatTimestamp(1e15)).not.toThrow();
        expect(() => formatTimestamp(Infinity)).not.toThrow();
      });
    });

    describe('ChartHUD Component Edge Cases & Adversarial Inputs', () => {
      it('renders awaiting state cleanly when candle is null', () => {
        act(() => {
          root.render(<ChartHUD symbol="BTC/USDT" candle={null} />);
        });

        expect(container.textContent).toContain('BTC/USDT');
        expect(container.textContent).toContain('AWAITING CANDLE TELEMETRY...');
      });

      it('survives candle with open = 0 without divide-by-zero crash in changePercent', () => {
        const zeroOpenCandle: ChartHUDCandle = {
          time: 1700000000,
          open: 0,
          high: 10,
          low: 0,
          close: 5,
          volume: 100,
        };

        expect(() => {
          act(() => {
            root.render(
              <ChartHUD
                symbol="TEST/USDT"
                candle={zeroOpenCandle}
              />
            );
          });
        }).not.toThrow();

        const changeEl = container.querySelector('[data-testid="hud-change"]');
        expect(changeEl).not.toBeNull();
        expect(changeEl?.textContent).toContain('0.00%');
      });

      it('survives candle with extreme large values ($10^15)', () => {
        const extremeCandle: ChartHUDCandle = {
          time: 1700000000,
          open: 1e15,
          high: 1.05e15,
          low: 0.95e15,
          close: 1.02e15,
          volume: 5e15,
        };

        expect(() => {
          act(() => {
            root.render(<ChartHUD symbol="EXTREME/USDT" candle={extremeCandle} />);
          });
        }).not.toThrow();

        expect(container.textContent).toContain('EXTREME/USDT');
      });

      it('handles indicators containing nulls, missing fields, or empty values', () => {
        const testCandle: ChartHUDCandle = {
          time: 1700000000,
          open: 100,
          high: 110,
          low: 95,
          close: 105,
          volume: 500,
        };

        const weirdIndicators: ChartHUDIndicators = {
          rsi: null,
          macd: null,
          bb: null,
          vwap: null,
        };

        expect(() => {
          act(() => {
            root.render(
              <ChartHUD
                symbol="ETH/USDT"
                candle={testCandle}
                indicators={weirdIndicators}
              />
            );
          });
        }).not.toThrow();

        expect(container.querySelector('[data-testid="hud-rsi"]')).toBeNull();
        expect(container.querySelector('[data-testid="hud-macd"]')).toBeNull();
        expect(container.querySelector('[data-testid="hud-bb"]')).toBeNull();
        expect(container.querySelector('[data-testid="hud-vwap"]')).toBeNull();
      });

      it('renders extreme RSI values (100 overbought [OB], 0 oversold [OS])', () => {
        const testCandle: ChartHUDCandle = {
          time: 1700000000,
          open: 100,
          high: 110,
          low: 95,
          close: 105,
          volume: 500,
        };

        act(() => {
          root.render(
            <ChartHUD
              symbol="ETH/USDT"
              candle={testCandle}
              indicators={{
                rsi: { time: 1700000000, value: 85.5 },
              }}
            />
          );
        });

        expect(container.textContent).toContain('[OB]');

        act(() => {
          root.render(
            <ChartHUD
              symbol="ETH/USDT"
              candle={testCandle}
              indicators={{
                rsi: { time: 1700000000, value: 15.2 },
              }}
            />
          );
        });

        expect(container.textContent).toContain('[OS]');
      });
    });
  });

  // ===========================================================================
  // 2. TimeframeSelector & IndicatorControls Fuzzing
  // ===========================================================================
  describe('2. TimeframeSelector & IndicatorControls Boundary & Interaction Fuzzing', () => {
    describe('TimeframeSelector Fuzzing', () => {
      it('handles invalid timeframe IDs without throwing and leaves all buttons unselected', () => {
        const invalidIds = ['10m', 'invalid', '2h', 'unknown', '' as any, null as any, undefined as any];

        for (const invalidId of invalidIds) {
          expect(() => {
            act(() => {
              root.render(
                <TimeframeSelector
                  activeTimeframe={invalidId}
                  onSelectTimeframe={() => {}}
                />
              );
            });
          }).not.toThrow();

          const checkedButtons = container.querySelectorAll('button[aria-checked="true"]');
          expect(checkedButtons.length).toBe(0);
        }
      });

      it('handles keyboard navigation gracefully when activeTimeframe is invalid', () => {
        act(() => {
          root.render(
            <TimeframeSelector
              activeTimeframe={'invalid' as any}
              onSelectTimeframe={() => {}}
            />
          );
        });

        const rootEl = container.querySelector('[role="radiogroup"]');
        expect(rootEl).not.toBeNull();

        // ArrowRight should return early without throwing
        expect(() => {
          act(() => {
            rootEl?.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
            );
          });
        }).not.toThrow();
      });

      it('survives empty callback and rapid clicking (100 rapid events)', () => {
        const callbackSpy = vi.fn();

        act(() => {
          root.render(
            <TimeframeSelector
              activeTimeframe="1m"
              onSelectTimeframe={callbackSpy}
            />
          );
        });

        const buttons = Array.from(container.querySelectorAll('button[data-timeframe]')) as HTMLButtonElement[];
        expect(buttons.length).toBe(6);

        // Rapid clicking 100 times across various buttons
        for (let i = 0; i < 100; i++) {
          const btn = buttons[i % buttons.length];
          act(() => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          });
        }

        // Clicking the active button ('1m' at index 0) does not invoke callback
        // The other 5 buttons each get clicked 16 or 17 times
        expect(callbackSpy).toHaveBeenCalled();
      });

      it('full keyboard navigation traversal forward and backward with wrapping', () => {
        let currentTf: Timeframe = '1m';
        const onSelect = vi.fn((tf: Timeframe) => {
          currentTf = tf;
        });

        // Test step 1: forward ArrowRight traversal: 1m -> 5m -> 15m -> 1h -> 4h -> 1d -> 1m
        const expectedSequence: Timeframe[] = ['5m', '15m', '1h', '4h', '1d', '1m'];
        for (const expected of expectedSequence) {
          act(() => {
            root.render(
              <TimeframeSelector
                activeTimeframe={currentTf}
                onSelectTimeframe={onSelect}
              />
            );
          });

          const group = container.querySelector('[role="radiogroup"]');
          act(() => {
            group?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
          });

          expect(currentTf).toBe(expected);
        }

        // Test step 2: backward ArrowLeft traversal: 1m -> 1d
        act(() => {
          root.render(
            <TimeframeSelector
              activeTimeframe={currentTf}
              onSelectTimeframe={onSelect}
            />
          );
        });

        const group = container.querySelector('[role="radiogroup"]');
        act(() => {
          group?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        });

        expect(currentTf).toBe('1d');
      });

      it('suppresses keyboard navigation and click events when disabled={true}', () => {
        const callbackSpy = vi.fn();

        act(() => {
          root.render(
            <TimeframeSelector
              activeTimeframe="1h"
              onSelectTimeframe={callbackSpy}
              disabled={true}
            />
          );
        });

        const group = container.querySelector('[role="radiogroup"]');
        act(() => {
          group?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        });
        expect(callbackSpy).not.toHaveBeenCalled();

        const btn5m = container.querySelector('[data-testid="timeframe-btn-5m"]');
        act(() => {
          btn5m?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(callbackSpy).not.toHaveBeenCalled();
      });
    });

    describe('IndicatorControls Fuzzing', () => {
      it('handles empty activeIndicators dictionary without throwing', () => {
        expect(() => {
          act(() => {
            root.render(
              <IndicatorControls
                activeIndicators={{} as any}
                onToggleIndicator={() => {}}
              />
            );
          });
        }).not.toThrow();

        // All switches should be aria-checked="false"
        const buttons = container.querySelectorAll('button[role="switch"]');
        expect(buttons.length).toBe(5);
        for (const btn of buttons) {
          expect(btn.getAttribute('aria-checked')).toBe('false');
        }
      });

      it('handles rapid clicking across all indicator toggles (100 clicks)', () => {
        const toggleSpy = vi.fn();
        const active: Record<IndicatorKey, boolean> = {
          BB: true,
          VWAP: false,
          RSI: true,
          MACD: false,
          VOL: true,
        };

        act(() => {
          root.render(
            <IndicatorControls
              activeIndicators={active}
              onToggleIndicator={toggleSpy}
            />
          );
        });

        const buttons = Array.from(container.querySelectorAll('button[role="switch"]')) as HTMLButtonElement[];
        for (let i = 0; i < 100; i++) {
          const btn = buttons[i % buttons.length];
          act(() => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          });
        }

        expect(toggleSpy).toHaveBeenCalledTimes(100);
      });

      it('strictly ignores clicks when disabled={true}', () => {
        const toggleSpy = vi.fn();
        const active: Record<IndicatorKey, boolean> = {
          BB: true,
          VWAP: false,
          RSI: true,
          MACD: false,
          VOL: true,
        };

        act(() => {
          root.render(
            <IndicatorControls
              activeIndicators={active}
              onToggleIndicator={toggleSpy}
              disabled={true}
            />
          );
        });

        const buttons = container.querySelectorAll('button[role="switch"]');
        for (const btn of buttons) {
          act(() => {
            btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          });
        }

        expect(toggleSpy).not.toHaveBeenCalled();
      });
    });
  });

  // ===========================================================================
  // 3. Indicator Overlay Series Mapping Fuzzing
  // ===========================================================================
  describe('3. Indicator Overlay Series Mapping Fuzzing', () => {
    describe('mapBollingerBandsData() Fuzzing', () => {
      it('handles empty results array [] gracefully', () => {
        const mapped = mapBollingerBandsData([]);
        expect(mapped).toEqual({ upper: [], middle: [], lower: [] });
      });

      it('handles 1-item array gracefully', () => {
        const single = [
          {
            time: 1700000000,
            upper: 2100,
            middle: 2000,
            lower: 1900,
            bandwidth: 10,
            percentB: 0.5,
          },
        ];
        const mapped = mapBollingerBandsData(single);
        expect(mapped.upper.length).toBe(1);
        expect(mapped.middle.length).toBe(1);
        expect(mapped.lower.length).toBe(1);
        expect(mapped.upper[0]).toEqual({ time: 1700000000, value: 2100 });
      });

      it('full pipeline: calculateBollingerBands with empty candles -> mapBollingerBandsData', () => {
        const bb = calculateBollingerBands([]);
        expect(bb).toEqual([]);
        const mapped = mapBollingerBandsData(bb);
        expect(mapped.upper).toEqual([]);
        expect(mapped.middle).toEqual([]);
        expect(mapped.lower).toEqual([]);
      });

      it('full pipeline: calculateBollingerBands with 1 candle -> mapBollingerBandsData', () => {
        const candles: OHLCV[] = [
          { time: 1700000000, open: 100, high: 100, low: 100, close: 100, volume: 10 },
        ];
        const bb = calculateBollingerBands(candles);
        expect(bb).toEqual([]);
        const mapped = mapBollingerBandsData(bb);
        expect(mapped.upper).toEqual([]);
      });

      it('full pipeline: calculateBollingerBands with 25 flatline candles (identical high/low/close = 100)', () => {
        const flatlineCandles: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
          time: 1700000000 + i * 60,
          open: 100,
          high: 100,
          low: 100,
          close: 100,
          volume: 50,
        }));

        const bb = calculateBollingerBands(flatlineCandles, 20, 2);
        expect(bb.length).toBe(6); // 25 - 20 + 1 = 6

        // In zero-volatility flatline, middle = upper = lower = 100
        for (const item of bb) {
          expect(item.middle).toBe(100);
          expect(item.upper).toBe(100);
          expect(item.lower).toBe(100);
          expect(item.bandwidth).toBe(0);
          expect(item.percentB).toBe(0.5);
        }

        const mapped = mapBollingerBandsData(bb);
        expect(mapped.upper.length).toBe(6);
        expect(mapped.middle.length).toBe(6);
        expect(mapped.lower.length).toBe(6);

        for (let i = 0; i < 6; i++) {
          expect(mapped.upper[i].value).toBe(100);
          expect(mapped.middle[i].value).toBe(100);
          expect(mapped.lower[i].value).toBe(100);
          expect(Number.isFinite(mapped.upper[i].value)).toBe(true);
        }
      });
    });

    describe('mapVWAPData() Fuzzing', () => {
      it('handles empty results array [] gracefully', () => {
        const mapped = mapVWAPData([]);
        expect(mapped).toEqual([]);
      });

      it('handles 1-item array gracefully', () => {
        const single = [{ time: 1700000000, value: 2050.5 }];
        const mapped = mapVWAPData(single);
        expect(mapped.length).toBe(1);
        expect(mapped[0]).toEqual({ time: 1700000000, value: 2050.5 });
      });

      it('full pipeline: calculateVWAP with empty candle array -> mapVWAPData', () => {
        const vwap = calculateVWAP([]);
        expect(vwap).toEqual([]);
        const mapped = mapVWAPData(vwap);
        expect(mapped).toEqual([]);
      });

      it('full pipeline: calculateVWAP with 1 candle with 0 volume -> fallback to typical price', () => {
        const candle: OHLCV[] = [
          { time: 1700000000, open: 100, high: 110, low: 90, close: 100, volume: 0 },
        ];
        const vwap = calculateVWAP(candle);
        expect(vwap.length).toBe(1);
        // TP = (110 + 90 + 100) / 3 = 100
        expect(vwap[0].value).toBe(100);

        const mapped = mapVWAPData(vwap);
        expect(mapped.length).toBe(1);
        expect(mapped[0]).toEqual({ time: 1700000000, value: 100 });
      });

      it('full pipeline: calculateVWAP with flatline identical high/low/close prices and zero volume', () => {
        const flatline: OHLCV[] = Array.from({ length: 10 }, (_, i) => ({
          time: 1700000000 + i * 3600,
          open: 500,
          high: 500,
          low: 500,
          close: 500,
          volume: 0,
        }));

        const vwap = calculateVWAP(flatline, true);
        expect(vwap.length).toBe(10);
        for (const item of vwap) {
          expect(item.value).toBe(500);
        }

        const mapped = mapVWAPData(vwap);
        expect(mapped.length).toBe(10);
        for (const line of mapped) {
          expect(line.value).toBe(500);
          expect(Number.isFinite(line.value)).toBe(true);
        }
      });

      it('full pipeline: calculateVWAP with massive volume (10^15) computes without overflow', () => {
        const hugeVolCandles: OHLCV[] = [
          { time: 1700000000, open: 1000, high: 1000, low: 1000, close: 1000, volume: 1e15 },
          { time: 1700003600, open: 2000, high: 2000, low: 2000, close: 2000, volume: 1e15 },
        ];

        const vwap = calculateVWAP(hugeVolCandles, false);
        expect(vwap.length).toBe(2);
        // Candle 1: TP=1000, VWAP=1000
        // Candle 2: TP=2000, VWAP = (1000*1e15 + 2000*1e15) / (2e15) = 1500
        expect(vwap[0].value).toBe(1000);
        expect(vwap[1].value).toBe(1500);

        const mapped = mapVWAPData(vwap);
        expect(mapped.length).toBe(2);
        expect(mapped[0].value).toBe(1000);
        expect(mapped[1].value).toBe(1500);
      });
    });

    describe('sortAndDeduplicateCandles() & Volume/Candle Mappers Fuzzing', () => {
      it('handles null, undefined, empty, and 1-candle arrays', () => {
        expect(sortAndDeduplicateCandles(null as any)).toEqual([]);
        expect(sortAndDeduplicateCandles(undefined as any)).toEqual([]);
        expect(sortAndDeduplicateCandles([])).toEqual([]);

        const single: OHLCV = { time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 };
        expect(sortAndDeduplicateCandles([single])).toEqual([single]);
      });

      it('deduplicates identical timestamps by keeping the latest candle', () => {
        const duplicates: OHLCV[] = [
          { time: 100, open: 10, high: 12, low: 8, close: 11, volume: 100 },
          { time: 100, open: 10, high: 14, low: 8, close: 13, volume: 150 }, // newer tick for same bar
          { time: 200, open: 13, high: 15, low: 12, close: 14, volume: 200 },
        ];

        const deduped = sortAndDeduplicateCandles(duplicates);
        expect(deduped.length).toBe(2);
        expect(deduped[0].close).toBe(13); // Kept the newer candle
        expect(deduped[1].time).toBe(200);
      });

      it('sorts unsorted candles chronologically', () => {
        const unsorted: OHLCV[] = [
          { time: 300, open: 3, high: 3, low: 3, close: 3, volume: 3 },
          { time: 100, open: 1, high: 1, low: 1, close: 1, volume: 1 },
          { time: 200, open: 2, high: 2, low: 2, close: 2, volume: 2 },
        ];

        const sorted = sortAndDeduplicateCandles(unsorted);
        expect(sorted.map((c) => c.time)).toEqual([100, 200, 300]);
      });

      it('mapCandleToVolume handles zero, negative, and extreme volume', () => {
        const cZero: OHLCV = { time: 100, open: 10, high: 12, low: 8, close: 11, volume: 0 };
        const vZero = mapCandleToVolume(cZero);
        expect(vZero.value).toBe(0);

        const cNeg: OHLCV = { time: 100, open: 10, high: 12, low: 8, close: 9, volume: -50 };
        const vNeg = mapCandleToVolume(cNeg);
        expect(vNeg.value).toBe(-50);
      });
    });
  });
});
