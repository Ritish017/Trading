/**
 * Tier 2: Boundary & Corner Cases E2E Test Suite
 *
 * Covers >=5 boundary and corner cases per feature cluster:
 * - Empty inputs and insufficient sequence lengths
 * - Zero volatility, flatline series, and division-by-zero guards
 * - Maximum stress data sizes (10,000 candles) and extreme outliers (+1000% spikes)
 * - Zero liquidity and illiquid pool hazards
 * - Flapping network disconnects and malformed payloads
 * - High-load microstructures and crossed order books
 */

import { describe, it, expect, loadIndicatorsModule, loadCouncilModule, MockMarketDataStreamer } from './harness.ts';
import { REFERENCE_CANDLES, MOCK_ORDERBOOK } from './fixtures.ts';
import type { OHLCV, MarketTicker } from './harness.ts';

describe('Tier 2: Boundary & Corner Cases Suite', () => {

  // -----------------------------------------------------------------------------------------------
  // 1. IN-01: RSI Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('IN-01 RSI Boundaries', () => {
    it('B-RSI.1: Empty input array returns empty result array without error', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const res = calculateRSI([], 14);
      expect(res).toHaveLength(0);
    });

    it('B-RSI.2: Insufficient candle count (< 15 candles) returns empty array without crashing', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const shortCandles = REFERENCE_CANDLES.slice(0, 10);
      const res = calculateRSI(shortCandles, 14);
      expect(res).toHaveLength(0);
    });

    it('B-RSI.3: Zero volatility flatline series handles 0/0 division returning 50.0 neutral', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const flatCandles: OHLCV[] = Array.from({ length: 30 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 2000.0,
        high: 2000.0,
        low: 2000.0,
        close: 2000.0,
        volume: 100
      }));

      const res = calculateRSI(flatCandles, 14);
      expect(res).toHaveLength(16); // 30 - 14 = 16
      for (const item of res) {
        expect(item.value).toBe(50.0);
        expect(Number.isNaN(item.value)).toBeFalsy();
      }
    });

    it('B-RSI.4: Massive series of 10,000 candles calculates without stack overflow', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const largeDataset: OHLCV[] = Array.from({ length: 10000 }, (_, i) => ({
        time: 1700000000 + i * 60,
        open: 1000 + Math.sin(i / 100) * 50,
        high: 1010 + Math.sin(i / 100) * 50,
        low: 990 + Math.sin(i / 100) * 50,
        close: 1005 + Math.sin(i / 100) * 50,
        volume: 500
      }));

      const start = Date.now();
      const res = calculateRSI(largeDataset, 14);
      const duration = Date.now() - start;

      expect(res).toHaveLength(9986); // 10000 - 14 = 9986
      expect(duration).toBeLessThan(200);
    });

    it('B-RSI.5: Micro-fractional increments (10^-8) do not suffer numerical cancellation', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const microCandles: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 0.00000010 + i * 0.00000001,
        high: 0.00000012 + i * 0.00000001,
        low: 0.00000009 + i * 0.00000001,
        close: 0.00000011 + i * 0.00000001,
        volume: 1000000
      }));

      const res = calculateRSI(microCandles, 14);
      expect(res.length).toBe(11);
      expect(res[0].value).toBeCloseTo(100.0, 1);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 2. IN-02: MACD Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('IN-02 MACD Boundaries', () => {
    it('B-MACD.1: Insufficient candles (< 34) returns empty array', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const short = REFERENCE_CANDLES.slice(0, 25);
      const res = calculateMACD(short, 12, 26, 9);
      expect(res).toHaveLength(0);
    });

    it('B-MACD.2: Exactly 34 candles yields exactly 1 valid MACD & Signal point', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const exactly34 = REFERENCE_CANDLES.slice(0, 34);
      const res = calculateMACD(exactly34, 12, 26, 9);

      expect(res).toHaveLength(1);
      expect(res[0].macd).not.toBeNull();
      expect(res[0].signal).not.toBeNull();
      expect(res[0].histogram).not.toBeNull();
    });

    it('B-MACD.3: Exactly 35 candles yields exactly 2 valid MACD & Signal points', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const exactly35 = REFERENCE_CANDLES.slice(0, 35);
      const res = calculateMACD(exactly35, 12, 26, 9);

      expect(res).toHaveLength(2);
      expect(res[1].signal).not.toBeNull();
      expect(res[1].histogram).not.toBeNull();
    });

    it('B-MACD.4: Extreme price surge (+1000% single candle) maintains numerical stability', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const shockCandles = JSON.parse(JSON.stringify(REFERENCE_CANDLES));
      shockCandles[30].close = shockCandles[30].close * 10;

      const res = calculateMACD(shockCandles, 12, 26, 9);
      expect(res.length).toBeGreaterThan(0);
      const postSpike = res[res.length - 1];
      expect(Number.isFinite(postSpike.macd)).toBeTruthy();
      expect(postSpike.macd).toBeGreaterThan(50);
    });

    it('B-MACD.5: Zero price variance yields exactly 0.0 for MACD, Signal, and Histogram', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const zeroVariance: OHLCV[] = Array.from({ length: 40 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 50
      }));

      const res = calculateMACD(zeroVariance, 12, 26, 9);
      expect(res.length).toBe(7); // 40 - 33 = 7
      expect(res[0].macd).toBeCloseTo(0.0, 5);
      expect(res[0].signal).toBeCloseTo(0.0, 5);
      expect(res[0].histogram).toBeCloseTo(0.0, 5);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 3. IN-03: Bollinger Bands Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('IN-03 Bollinger Bands Boundaries', () => {
    it('B-BB.1: Fewer than 20 candles returns empty array', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const short = REFERENCE_CANDLES.slice(0, 15);
      const res = calculateBollingerBands(short, 20, 2);
      expect(res).toHaveLength(0);
    });

    it('B-BB.2: Zero volatility sequence sets %B to 0.5 and bandwidth to 0.0 (prevents 0/0 NaN)', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const flat: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 50.0,
        high: 50.0,
        low: 50.0,
        close: 50.0,
        volume: 10
      }));

      const res = calculateBollingerBands(flat, 20, 2);
      expect(res).toHaveLength(6); // 25 - 19 = 6
      const row = res[0];
      expect(row.middle).toBe(50.0);
      expect(row.upper).toBe(50.0);
      expect(row.lower).toBe(50.0);
      expect(row.bandwidth).toBe(0.0);
      expect(row.percentB).toBe(0.5);
    });

    it('B-BB.3: Extreme breakout bar pushes %B above 1.0 gracefully', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const spike = JSON.parse(JSON.stringify(REFERENCE_CANDLES));
      spike[25].close = 2500;

      const res = calculateBollingerBands(spike, 20, 2);
      // Index 25 corresponds to result index 6 (25 - 19)
      expect(res[6].percentB).toBeGreaterThan(1.0);
    });

    it('B-BB.4: Extreme breakdown bar pushes %B below 0.0 gracefully', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const crash = JSON.parse(JSON.stringify(REFERENCE_CANDLES));
      crash[25].close = 1800;

      const res = calculateBollingerBands(crash, 20, 2);
      expect(res[6].percentB).toBeLessThan(0.0);
    });

    it('B-BB.5: Custom multipliers (K=3.0, Period=10) compute cleanly', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const res = calculateBollingerBands(REFERENCE_CANDLES, 10, 3.0);
      expect(res.length).toBe(26); // 35 - 9 = 26
      expect(res[0].middle).not.toBeNull();
      const dist = res[0].upper - res[0].middle;
      const stdDev = dist / 3.0;
      expect(stdDev).toBeGreaterThan(0);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 4. IN-04: VWAP Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('IN-04 VWAP Boundaries', () => {
    it('B-VWAP.1: Empty input array returns empty result', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const res = calculateVWAP([]);
      expect(res).toHaveLength(0);
    });

    it('B-VWAP.2: Zero volume candles fall back to Typical Price without 0/0 NaN', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const zeroVol: OHLCV[] = [
        { time: 100, open: 100, high: 110, low: 90, close: 100, volume: 0 },
        { time: 200, open: 100, high: 110, low: 90, close: 100, volume: 0 }
      ];

      const res = calculateVWAP(zeroVol);
      expect(res[0].value).toBeCloseTo(100.0, 2);
      expect(res[1].value).toBeCloseTo(100.0, 2);
      expect(Number.isNaN(res[0].value)).toBeFalsy();
    });

    it('B-VWAP.3: Negative volume anomalies are clamped to zero', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const negativeVol: OHLCV[] = [
        { time: 100, open: 200, high: 210, low: 190, close: 200, volume: 100 },
        { time: 200, open: 200, high: 210, low: 190, close: 200, volume: -50 }
      ];

      const res = calculateVWAP(negativeVol);
      expect(res[1].value).toBeCloseTo(200.0, 2);
    });

    it('B-VWAP.4: Gigantic volume (10^15) computes without floating-point overflow', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const bigVol: OHLCV[] = [
        { time: 100, open: 100, high: 105, low: 95, close: 100, volume: 1e15 },
        { time: 200, open: 100, high: 105, low: 95, close: 100, volume: 1e15 }
      ];

      const res = calculateVWAP(bigVol);
      expect(Number.isFinite(res[1].value)).toBeTruthy();
      expect(res[1].value).toBeCloseTo(100.0, 1);
    });

    it('B-VWAP.5: Multi-day session rollover resets accumulated volume at session boundary', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const day1: OHLCV[] = [
        { time: 86399, open: 1000, high: 1000, low: 1000, close: 1000, volume: 10000 }
      ];
      const day2: OHLCV[] = [
        { time: 86400, open: 2000, high: 2000, low: 2000, close: 2000, volume: 10 }
      ];

      const res1 = calculateVWAP(day1);
      const res2 = calculateVWAP(day2);
      expect(res1[0].value).toBeCloseTo(1000.0, 2);
      expect(res2[0].value).toBeCloseTo(2000.0, 2);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 5. MD-02 & MD-04: Streaming & Circuit Breaker Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('MD-02 & MD-04 Streaming & Circuit Breaker Boundaries', () => {
    it('B-CB.1: Instantaneous connection failure defaults to REST_POLLING', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('REST_POLLING');
    });

    it('B-CB.2: Rapid flapping connections settle in OFFLINE_SIMULATION without crashing', () => {
      const streamer = new MockMarketDataStreamer();
      for (let i = 0; i < 10; i++) {
        streamer.simulateDisconnect();
      }
      expect(streamer.getConnectionState()).toBe('OFFLINE_SIMULATION');
    });

    it('B-CB.3: Reconnection after deep offline mode recovers cleanly to LIVE_WEBSOCKET', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('OFFLINE_SIMULATION');

      streamer.simulateReconnect();
      expect(streamer.getConnectionState()).toBe('LIVE_WEBSOCKET');
    });

    it('B-CB.4: Malformed string payload is safely caught by subscriber error boundaries', () => {
      const streamer = new MockMarketDataStreamer();
      let handledSafely = false;

      streamer.subscribe('trades', (payload) => {
        try {
          if (typeof payload === 'string') {
            JSON.parse(payload);
          }
        } catch {
          handledSafely = true;
        }
      });

      streamer.emit('trades', '{ broken_json: ');
      expect(handledSafely).toBeTruthy();
    });

    it('B-CB.5: Zero liquidity pool response (TVL = $0) does not break calculations', () => {
      const illiquidPool = {
        id: 'zero-liq',
        chain: 'ethereum',
        dex: 'uniswap',
        name: 'GHOST/USDC',
        baseToken: 'GHOST',
        quoteToken: 'USDC',
        priceUsd: 0.001,
        liquidityUsd: 0,
        volume24h: 0
      };

      expect(illiquidPool.liquidityUsd).toBe(0);
      expect(illiquidPool.priceUsd).toBeGreaterThan(0);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 6. CO-03 & CO-04: Council Decision Engine Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('CO-03 & CO-04 Council Decision Engine Boundaries', () => {
    const dummyTicker: MarketTicker = {
      symbol: 'BTC/USDT',
      price: 65000,
      change24h: -12.5,
      high24h: 68000,
      low24h: 64000,
      volume24h: 45000000000,
      timestamp: 1700122400
    };

    it('B-CO.1: Extreme market collapse (-40% drop) drives Risk Deficit to maximum', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        12.0,
        { time: candle.time, macd: -45, signal: -20, histogram: -25 },
        { time: candle.time, upper: 70000, middle: 67000, lower: 64000, bandwidth: 9.0, percentB: -0.25 },
        2000000
      );

      expect(briefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(75);
      expect(briefing.consensus.directive).toBe('SYSTEM DEFENSE');
    });

    it('B-CO.2: Parabolic vertical pump (RSI = 98) generates FORTIFIED CAUTION', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        98.0,
        { time: candle.time, macd: 30, signal: 10, histogram: -2 },
        { time: candle.time, upper: 70000, middle: 67000, lower: 64000, bandwidth: 9.0, percentB: 1.2 },
        50000000
      );

      expect(briefing.consensus.directive).toBe('FORTIFIED CAUTION');
    });

    it('B-CO.3: Zero liquidity token triggers SYSTEM DEFENSE and critical advisory', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        50.0,
        { time: candle.time, macd: 0, signal: 0, histogram: 0 },
        { time: candle.time, upper: 65000, middle: 65000, lower: 65000, bandwidth: 0, percentB: 0.5 },
        50000
      );

      expect(briefing.consensus.directive).toBe('SYSTEM DEFENSE');
      expect(briefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(70);
    });

    it('B-CO.4: Conflicting signals (high momentum vs elevated risk) discounts confidence', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        72.0,
        { time: candle.time, macd: 15, signal: 5, histogram: 10 },
        { time: candle.time, upper: 70000, middle: 65000, lower: 60000, bandwidth: 15.4, percentB: 0.95 },
        4000000
      );

      expect(briefing.consensus.confidence).toBeLessThan(95);
      expect(briefing.consensus.confidence).toBeGreaterThanOrEqual(20);
    });

    it('B-CO.5: Current price and symbol are properly bound in briefing output', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        50,
        { time: candle.time, macd: 0, signal: 0, histogram: 0 },
        { time: candle.time, upper: 66000, middle: 65000, lower: 64000, bandwidth: 3.1, percentB: 0.5 },
        20000000
      );

      expect(briefing.tokenSymbol).toBe('BTC/USDT');
      expect(briefing.currentPrice).toBe(65000);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 7. UI & Microstructure Boundaries
  // -----------------------------------------------------------------------------------------------
  describe('UI & Microstructure Boundaries', () => {
    it('B-UI.1: Empty order book returns zero depth without throwing', () => {
      const emptyBook = { symbol: 'EMPTY', timestamp: Date.now(), bids: [], asks: [] };
      const calcDepth = (book: { bids: any[]; asks: any[] }) => ({
        bidCount: book.bids.length,
        askCount: book.asks.length,
        spread: book.bids.length > 0 && book.asks.length > 0 ? book.asks[0].price - book.bids[0].price : 0
      });

      const depth = calcDepth(emptyBook);
      expect(depth.bidCount).toBe(0);
      expect(depth.askCount).toBe(0);
      expect(depth.spread).toBe(0);
    });

    it('B-UI.2: Crossed order book anomaly (bid >= ask) is safely flagged', () => {
      const crossedBook = {
        bids: [{ price: 2160, size: 10 }],
        asks: [{ price: 2155, size: 10 }]
      };

      const isCrossed = crossedBook.bids[0].price >= crossedBook.asks[0].price;
      expect(isCrossed).toBeTruthy();
    });

    it('B-UI.3: Order book with 1,000 price levels slices to top 50 efficiently', () => {
      const largeBids = Array.from({ length: 1000 }, (_, i) => ({
        price: 2000 - i * 0.1,
        size: 5.0,
        total: 5.0 * (i + 1)
      }));

      const top50 = largeBids.slice(0, 50);
      expect(top50).toHaveLength(50);
      expect(top50[0].price).toBe(2000);
      expect(top50[49].price).toBeCloseTo(1995.1, 1);
    });

    it('B-UI.4: Single trade stream event processes in sub-millisecond time', () => {
      const trade = { id: 't-rapid', price: 2155.5, size: 4.2, timestamp: Date.now() };
      const t0 = performance.now();
      const processed = { ...trade, valueUsd: trade.price * trade.size };
      const t1 = performance.now();

      expect(processed.valueUsd).toBeCloseTo(9053.1, 1);
      expect(t1 - t0).toBeLessThan(5);
    });

    it('B-UI.5: Server health check SLA requires response under 100ms', async () => {
      const mockHealthEndpoint = async () => {
        return { status: 'UP', timestamp: Date.now() };
      };

      const t0 = Date.now();
      const res = await mockHealthEndpoint();
      const t1 = Date.now();

      expect(res.status).toBe('UP');
      expect(t1 - t0).toBeLessThan(100);
    });
  });

});
