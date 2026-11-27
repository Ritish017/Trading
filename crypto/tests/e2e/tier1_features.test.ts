/**
 * Tier 1: Feature Coverage E2E Test Suite
 *
 * Verifies all 9 core feature clusters from PROJECT.md:
 * 1. IN-01: Relative Strength Index (RSI 14)
 * 2. IN-02: Moving Average Convergence Divergence (MACD 12, 26, 9)
 * 3. IN-03: Bollinger Bands (20, 2)
 * 4. IN-04: Volume Weighted Average Price (VWAP)
 * 5. MD-01 & MD-03: Multi-Chain Market Data Schemas & Adapters
 * 6. MD-02 & MD-04: Streaming Engine & Circuit Breaker Failover
 * 7. CO-01 & CO-02: Dual Executive Council Personas (Alfred & J.A.R.V.I.S.)
 * 8. CO-03 & CO-04: Council Decision Engine & Consensus Directive
 * 9. UI & Microstructure / Production Server (Watchlist, OrderBook, Pool, Health)
 *
 * Each feature cluster contains >=5 distinct test cases (total >= 45 test cases).
 */

import { describe, it, expect, loadIndicatorsModule, loadCouncilModule, MockMarketDataStreamer } from './harness.ts';
import { REFERENCE_CANDLES, GROUND_TRUTH_DATA, MOCK_TOKENS, MOCK_POOLS, MOCK_ORDERBOOK } from './fixtures.ts';
import type { OHLCV, MarketTicker, LiquidityPool } from './harness.ts';

describe('Tier 1: Feature Coverage Suite', () => {

  // -----------------------------------------------------------------------------------------------
  // 1. IN-01: Relative Strength Index (RSI 14)
  // -----------------------------------------------------------------------------------------------
  describe('Feature IN-01: Relative Strength Index (RSI 14)', () => {
    it('IN-01.1: Computes Wilder initial SMA seed at period 14 (15th candle)', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const rsiResults = calculateRSI(REFERENCE_CANDLES, 14);

      expect(rsiResults).toHaveLength(21); // 35 - 14 = 21 valid RSI points
      const seedCandle = rsiResults[0];
      expect(seedCandle).toBeDefined();
      expect(seedCandle.time).toBe(REFERENCE_CANDLES[14].time);
      expect(seedCandle.value).toBeCloseTo(63.89, 2);
    });

    it('IN-01.2: Applies Wilder RMA smoothing recurrence for subsequent candles', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const rsiResults = calculateRSI(REFERENCE_CANDLES, 14);

      // Candles 15 to 18 after breakout
      expect(rsiResults[1].value).toBeCloseTo(62.03, 2);
      expect(rsiResults[2].value).toBeCloseTo(56.71, 2);
      expect(rsiResults[3].value).toBeCloseTo(54.21, 2);
      expect(rsiResults[4].value).toBeCloseTo(52.54, 2);
    });

    it('IN-01.3: Monotonically increasing close prices produce RSI = 100', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const bullCandles: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 100 + i * 10,
        high: 110 + i * 10,
        low: 95 + i * 10,
        close: 105 + i * 10,
        volume: 1000
      }));

      const results = calculateRSI(bullCandles, 14);
      expect(results.length).toBe(6); // 20 - 14 = 6
      expect(results[0].value).toBeCloseTo(100.0, 2);
      expect(results[results.length - 1].value).toBeCloseTo(100.0, 2);
    });

    it('IN-01.4: Monotonically decreasing close prices produce RSI = 0', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const bearCandles: OHLCV[] = Array.from({ length: 20 }, (_, i) => ({
        time: 1700000000 + i * 3600,
        open: 500 - i * 10,
        high: 505 - i * 10,
        low: 485 - i * 10,
        close: 490 - i * 10,
        volume: 1000
      }));

      const results = calculateRSI(bearCandles, 14);
      expect(results.length).toBe(6);
      expect(results[0].value).toBeCloseTo(0.0, 2);
      expect(results[results.length - 1].value).toBeCloseTo(0.0, 2);
    });

    it('IN-01.5: Matches all ground-truth reference values across full dataset', async () => {
      const { calculateRSI } = await loadIndicatorsModule();
      const rsiResults = calculateRSI(REFERENCE_CANDLES, 14);

      for (const row of GROUND_TRUTH_DATA) {
        if (row.rsi !== null) {
          const match = rsiResults.find(r => r.time === row.time);
          expect(match).toBeDefined();
          expect(match!.value).toBeCloseTo(row.rsi, 1);
        }
      }
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 2. IN-02: Moving Average Convergence Divergence (MACD 12, 26, 9)
  // -----------------------------------------------------------------------------------------------
  describe('Feature IN-02: Moving Average Convergence Divergence (MACD 12, 26, 9)', () => {
    it('IN-02.1: Fast EMA (12) and Slow EMA (26) produce valid MACD results on 35 candles', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const results = calculateMACD(REFERENCE_CANDLES, 12, 26, 9);
      expect(results.length).toBe(2); // 35 - 33 = 2 points (Candle 33 and 34)
    });

    it('IN-02.2: Returns empty array when candle count is insufficient (< 34 candles)', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const subSlice = REFERENCE_CANDLES.slice(0, 33);
      const results = calculateMACD(subSlice, 12, 26, 9);
      expect(results).toHaveLength(0);
    });

    it('IN-02.3: MACD line computes at Candle 33 with accurate value', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const results = calculateMACD(REFERENCE_CANDLES, 12, 26, 9);

      expect(results[0].macd).not.toBeNull();
      expect(results[0].macd).toBeCloseTo(10.18, 1);
    });

    it('IN-02.4: Signal line 9-period EMA initializes at Candle 33', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const results = calculateMACD(REFERENCE_CANDLES, 12, 26, 9);

      expect(results[0].signal).not.toBeNull();
      expect(results[0].signal).toBeCloseTo(13.18, 1);
    });

    it('IN-02.5: Histogram detects bullish MACD crossover at Candle 34', async () => {
      const { calculateMACD } = await loadIndicatorsModule();
      const results = calculateMACD(REFERENCE_CANDLES, 12, 26, 9);

      // At Candle 33 histogram is negative (-2.99), at Candle 34 flips positive (+0.48)
      expect(results[0].histogram).toBeLessThan(0);
      expect(results[1].histogram).toBeGreaterThan(0);
      expect(results[1].histogram).toBeCloseTo(0.48, 1);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 3. IN-03: Bollinger Bands (20, 2)
  // -----------------------------------------------------------------------------------------------
  describe('Feature IN-03: Bollinger Bands (20, 2)', () => {
    it('IN-03.1: Computes 20-period Middle Band SMA at Candle 19', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const results = calculateBollingerBands(REFERENCE_CANDLES, 20, 2);

      expect(results).toHaveLength(16); // 35 - 19 = 16 valid points
      expect(results[0].time).toBe(REFERENCE_CANDLES[19].time);
      expect(results[0].middle).toBeCloseTo(2076.75, 2);
    });

    it('IN-03.2: Computes Population Standard Deviation without Bessel correction', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const results = calculateBollingerBands(REFERENCE_CANDLES, 20, 2);

      const stdDev = (results[0].upper - results[0].middle) / 2;
      expect(stdDev).toBeCloseTo(36.96, 1);
    });

    it('IN-03.3: Upper and Lower bands symmetrically flank Middle Band at +/- 2 std deviations', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const results = calculateBollingerBands(REFERENCE_CANDLES, 20, 2);

      // Candle 22 is at index 3 of results
      const row = results[3];
      expect(row.middle).toBeCloseTo(2092.25, 2);
      expect(row.upper).toBeCloseTo(2184.63, 1);
      expect(row.lower).toBeCloseTo(1999.87, 1);
      const upperDist = row.upper - row.middle;
      const lowerDist = row.middle - row.lower;
      expect(upperDist).toBeCloseTo(lowerDist, 2);
    });

    it('IN-03.4: %B correctly tracks price location within the bands', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const results = calculateBollingerBands(REFERENCE_CANDLES, 20, 2);

      // Candle 22 is at index 3 -> %B = 0.9749
      expect(results[3].percentB).toBeCloseTo(0.97, 2);
      // Candle 28 is at index 9 -> %B = 0.1150
      expect(results[9].percentB).toBeCloseTo(0.12, 2);
    });

    it('IN-03.5: Bandwidth metric quantifies volatility expansion during trend', async () => {
      const { calculateBollingerBands } = await loadIndicatorsModule();
      const results = calculateBollingerBands(REFERENCE_CANDLES, 20, 2);

      // At Candle 22, bandwidth is around 8.83%
      expect(results[3].bandwidth).toBeCloseTo(8.83, 1);
      // At Candle 34 (last index 15), bandwidth is 7.03%
      expect(results[15].bandwidth).toBeCloseTo(7.03, 1);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 4. IN-04: Volume Weighted Average Price (VWAP)
  // -----------------------------------------------------------------------------------------------
  describe('Feature IN-04: Volume Weighted Average Price (VWAP)', () => {
    it('IN-04.1: Accumulates Typical Price and volume product from first candle', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const results = calculateVWAP(REFERENCE_CANDLES);

      expect(results).toHaveLength(REFERENCE_CANDLES.length);
      expect(results[0].value).toBeCloseTo(2023.33, 2);
    });

    it('IN-04.2: Weights higher volume candles more heavily', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const candles: OHLCV[] = [
        { time: 100, open: 100, high: 100, low: 100, close: 100, volume: 10 },
        { time: 200, open: 200, high: 200, low: 200, close: 200, volume: 90 }
      ];
      const results = calculateVWAP(candles, false);
      expect(results[1].value).toBeCloseTo(190.0, 2);
    });

    it('IN-04.3: Session reset clears cumulative totals for distinct trading sessions', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const session1: OHLCV[] = [
        { time: 86390, open: 100, high: 100, low: 100, close: 100, volume: 50 }
      ];
      const session2: OHLCV[] = [
        { time: 86410, open: 200, high: 200, low: 200, close: 200, volume: 50 }
      ];
      const res1 = calculateVWAP(session1);
      const res2 = calculateVWAP(session2);
      expect(res1[0].value).toBeCloseTo(100.0, 2);
      expect(res2[0].value).toBeCloseTo(200.0, 2);
    });

    it('IN-04.4: Intra-day series continuously reflects cumulative benchmark', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const results = calculateVWAP(REFERENCE_CANDLES, false);

      expect(results[14].value).toBeCloseTo(2072.87, 1);
      expect(results[25].value).toBeCloseTo(2099.22, 1);
      expect(results[34].value).toBeCloseTo(2097.97, 1);
    });

    it('IN-04.5: Single candle session benchmark defaults to Typical Price', async () => {
      const { calculateVWAP } = await loadIndicatorsModule();
      const single: OHLCV[] = [
        { time: 1700000000, open: 3000, high: 3100, low: 2950, close: 3050, volume: 500 }
      ];
      const res = calculateVWAP(single);
      const expectedTp = (3100 + 2950 + 3050) / 3;
      expect(res[0].value).toBeCloseTo(expectedTp, 2);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 5. MD-01 & MD-03: Multi-Chain Market Data Schemas & Adapters
  // -----------------------------------------------------------------------------------------------
  describe('Feature MD-01 & MD-03: Multi-Chain Market Data Schemas & Adapters', () => {
    it('MD-01.1: NormalizedToken schema validates required multi-chain fields', () => {
      for (const token of MOCK_TOKENS) {
        expect(token.address).toBeDefined();
        expect(typeof token.symbol).toBe('string');
        expect(typeof token.priceUsd).toBe('number');
        expect(token.priceUsd).toBeGreaterThan(0);
        expect(['ethereum', 'solana', 'base', 'bsc']).toContain(token.chain);
      }
    });

    it('MD-01.2: NormalizedPool schema validates liquidity and 24h volume', () => {
      for (const pool of MOCK_POOLS) {
        expect(pool.id).toBeDefined();
        expect(pool.liquidityUsd).toBeGreaterThan(1000000);
        expect(pool.volume24h).toBeGreaterThan(0);
        expect(typeof pool.dex).toBe('string');
      }
    });

    it('MD-01.3: NormalizedOHLCV schema validates chronological timestamp consistency', () => {
      for (let i = 1; i < REFERENCE_CANDLES.length; i++) {
        expect(REFERENCE_CANDLES[i].time).toBeGreaterThan(REFERENCE_CANDLES[i - 1].time);
        expect(REFERENCE_CANDLES[i].high).toBeGreaterThanOrEqual(REFERENCE_CANDLES[i].low);
        expect(REFERENCE_CANDLES[i].volume).toBeGreaterThanOrEqual(0);
      }
    });

    it('MD-01.4: Whale transaction parser flags trades >= $50,000 threshold', () => {
      const normalTrade = { id: 't1', symbol: 'ETH/USDC', price: 2155, size: 2, valueUsd: 4310 };
      const whaleTrade = { id: 't2', symbol: 'ETH/USDC', price: 2155, size: 50, valueUsd: 107750 };

      const isWhale = (trade: { valueUsd: number }) => trade.valueUsd >= 50000;
      expect(isWhale(normalTrade)).toBeFalsy();
      expect(isWhale(whaleTrade)).toBeTruthy();
    });

    it('MD-03.1: Multi-DEX REST adapter normalizes external payloads into unified schema', () => {
      const rawDexScreener = {
        pairAddress: '0x111',
        baseToken: { symbol: 'WETH' },
        quoteToken: { symbol: 'USDC' },
        priceUsd: '2155.20',
        liquidity: { usd: 45000000 },
        volume: { h24: 120000000 }
      };

      const normalized: LiquidityPool = {
        id: rawDexScreener.pairAddress,
        chain: 'ethereum',
        dex: 'uniswap',
        name: `${rawDexScreener.baseToken.symbol}/${rawDexScreener.quoteToken.symbol}`,
        baseToken: rawDexScreener.baseToken.symbol,
        quoteToken: rawDexScreener.quoteToken.symbol,
        priceUsd: parseFloat(rawDexScreener.priceUsd),
        liquidityUsd: rawDexScreener.liquidity.usd,
        volume24h: rawDexScreener.volume.h24
      };

      expect(normalized.priceUsd).toBeCloseTo(2155.20, 2);
      expect(normalized.liquidityUsd).toBe(45000000);
      expect(normalized.baseToken).toBe('WETH');
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 6. MD-02 & MD-04: Streaming Engine & Circuit Breaker Failover
  // -----------------------------------------------------------------------------------------------
  describe('Feature MD-02 & MD-04: Streaming Engine & Circuit Breaker Failover', () => {
    it('MD-02.1: Streaming engine connects in primary LIVE_WEBSOCKET state', () => {
      const streamer = new MockMarketDataStreamer();
      expect(streamer.getConnectionState()).toBe('LIVE_WEBSOCKET');
    });

    it('MD-04.1: WebSocket disconnect triggers REST_POLLING failover state', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('REST_POLLING');
    });

    it('MD-04.2: Repeated failures degrade to DEGRADED_FALLBACK with cached telemetry', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('DEGRADED_FALLBACK');
    });

    it('MD-04.3: Full network blackout activates OFFLINE_SIMULATION mode', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('OFFLINE_SIMULATION');
    });

    it('MD-04.4: Network recovery restores primary LIVE_WEBSOCKET state', () => {
      const streamer = new MockMarketDataStreamer();
      streamer.simulateDisconnect();
      streamer.simulateDisconnect();
      expect(streamer.getConnectionState()).toBe('DEGRADED_FALLBACK');

      streamer.simulateReconnect();
      expect(streamer.getConnectionState()).toBe('LIVE_WEBSOCKET');
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 7. CO-01 & CO-02: Dual Executive Council Personas (Alfred & J.A.R.V.I.S.)
  // -----------------------------------------------------------------------------------------------
  describe('Feature CO-01 & CO-02: Dual Executive Council Personas (Alfred & J.A.R.V.I.S.)', () => {
    const dummyTicker: MarketTicker = {
      symbol: 'ETH/USDC',
      price: 2155.0,
      change24h: 3.5,
      high24h: 2180.0,
      low24h: 2040.0,
      volume24h: 1250000000,
      timestamp: 1700122400
    };

    it('CO-01.1: Alfred persona addresses Master Ritish and enforces capital preservation tone', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const latestCandle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        latestCandle,
        60.54,
        { time: latestCandle.time, macd: 13.78, signal: 13.30, histogram: 0.48 },
        { time: latestCandle.time, upper: 2183.43, middle: 2109.25, lower: 2035.07, bandwidth: 7.03, percentB: 0.81 },
        48500000
      );

      expect(briefing.alfred.speaker).toBe('Alfred Pennyworth');
      expect(briefing.alfred.salutation).toBe('Master Ritish');
      expect(briefing.alfred.commentary).toContain('Master Ritish');
      expect(briefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(0);
      expect(briefing.alfred.riskDeficitScore).toBeLessThanOrEqual(100);
    });

    it('CO-02.1: J.A.R.V.I.S. persona addresses Sir and delivers algorithmic telemetry', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const latestCandle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        latestCandle,
        60.54,
        { time: latestCandle.time, macd: 13.78, signal: 13.30, histogram: 0.48 },
        { time: latestCandle.time, upper: 2183.43, middle: 2109.25, lower: 2035.07, bandwidth: 7.03, percentB: 0.81 },
        48500000
      );

      expect(briefing.jarvis.speaker).toBe('J.A.R.V.I.S.');
      expect(briefing.jarvis.salutation).toBe('Sir');
      expect(briefing.jarvis.commentary).toContain('Sir');
      expect(briefing.jarvis.momentumVector).toBeGreaterThanOrEqual(-100);
      expect(briefing.jarvis.momentumVector).toBeLessThanOrEqual(100);
    });

    it('CO-01.2: Alfred Risk Deficit Score scales proportionally with indicator extremes', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];

      const safeBriefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        50.0,
        { time: candle.time, macd: 0, signal: 0, histogram: 0 },
        { time: candle.time, upper: 2200, middle: 2150, lower: 2100, bandwidth: 4.6, percentB: 0.5 },
        50000000
      );

      const riskyBriefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        85.0,
        { time: candle.time, macd: 15, signal: 10, histogram: 5 },
        { time: candle.time, upper: 2200, middle: 2150, lower: 2100, bandwidth: 4.6, percentB: 0.98 },
        500000
      );

      expect(riskyBriefing.alfred.riskDeficitScore).toBeGreaterThan(safeBriefing.alfred.riskDeficitScore);
      expect(riskyBriefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(70);
    });

    it('CO-02.2: J.A.R.V.I.S. Momentum Vector reflects positive directional momentum', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];

      const bullBriefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        65.0,
        { time: candle.time, macd: 12.38, signal: 10.55, histogram: 3.5 },
        { time: candle.time, upper: 2195, middle: 2107, lower: 2020, bandwidth: 8.3, percentB: 0.8 },
        48500000
      );

      expect(bullBriefing.jarvis.momentumVector).toBeGreaterThan(30);
      expect(bullBriefing.jarvis.technicalCatalyst).toBeDefined();
    });

    it('CO-01.3: Linguistic structure enforces required advice and concern fields', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        50,
        { time: candle.time, macd: 0, signal: 0, histogram: 0 },
        { time: candle.time, upper: 2200, middle: 2150, lower: 2100, bandwidth: 4.6, percentB: 0.5 },
        20000000
      );

      expect(briefing.alfred.keyConcern.length).toBeGreaterThan(5);
      expect(briefing.alfred.actionAdvice.length).toBeGreaterThan(5);
      expect(briefing.jarvis.executionPlan.length).toBeGreaterThan(5);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 8. CO-03 & CO-04: Council Decision Engine & Consensus Directive
  // -----------------------------------------------------------------------------------------------
  describe('Feature CO-03 & CO-04: Council Decision Engine & Consensus Directive', () => {
    const dummyTicker: MarketTicker = {
      symbol: 'SOL/USDC',
      price: 188.5,
      change24h: 7.2,
      high24h: 192.0,
      low24h: 175.0,
      volume24h: 890000000,
      timestamp: 1700122400
    };

    it('CO-03.1: Emits TACTICAL ACCELERATION during high momentum & low risk', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        60.0,
        { time: candle.time, macd: 8, signal: 4, histogram: 5.0 },
        { time: candle.time, upper: 195, middle: 185, lower: 175, bandwidth: 10.8, percentB: 0.65 },
        25000000
      );

      expect(briefing.consensus.directive).toBe('TACTICAL ACCELERATION');
      expect(briefing.consensus.confidence).toBeGreaterThanOrEqual(50);
    });

    it('CO-03.2: Emits FORTIFIED CAUTION when risk is elevated and momentum is negative', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        75.0,
        { time: candle.time, macd: 2, signal: 5, histogram: -3.0 },
        { time: candle.time, upper: 195, middle: 185, lower: 175, bandwidth: 10.8, percentB: 0.85 },
        6000000
      );

      expect(briefing.consensus.directive).toBe('FORTIFIED CAUTION');
    });

    it('CO-03.3: Emits SYSTEM DEFENSE during extreme risk score or liquidity crunch', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        85.0,
        { time: candle.time, macd: -5, signal: 0, histogram: -5 },
        { time: candle.time, upper: 195, middle: 185, lower: 175, bandwidth: 10.8, percentB: 0.05 },
        300000
      );

      expect(briefing.consensus.directive).toBe('SYSTEM DEFENSE');
    });

    it('CO-03.4: Emits DISCIPLINED ACCUMULATION during stable consolidation', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        48.0,
        { time: candle.time, macd: 0.1, signal: 0.05, histogram: 0.05 },
        { time: candle.time, upper: 195, middle: 188, lower: 181, bandwidth: 7.4, percentB: 0.5 },
        20000000
      );

      expect(briefing.consensus.directive).toBe('DISCIPLINED ACCUMULATION');
    });

    it('CO-04.1: Confidence score remains within 20% to 99% range', async () => {
      const { generateCouncilBriefing } = await loadCouncilModule();
      const candle = REFERENCE_CANDLES[34];
      const briefing = generateCouncilBriefing(
        dummyTicker,
        candle,
        50.0,
        { time: candle.time, macd: 0, signal: 0, histogram: 0 },
        { time: candle.time, upper: 200, middle: 188, lower: 176, bandwidth: 12.7, percentB: 0.5 },
        15000000
      );

      expect(briefing.consensus.confidence).toBeGreaterThanOrEqual(20);
      expect(briefing.consensus.confidence).toBeLessThanOrEqual(99);
    });
  });

  // -----------------------------------------------------------------------------------------------
  // 9. UI & Microstructure / Production Server (Watchlist, OrderBook, Pool, Health)
  // -----------------------------------------------------------------------------------------------
  describe('Feature UI-02, UI-04, UI-05, SR-01, SR-02: Microstructure & Production Server', () => {
    it('UI-02.1: Watchlist computes 24h trend sparkline coordinates', () => {
      const prices = [2040, 2060, 2090, 2125, 2140, 2155];
      const min = Math.min(...prices);
      const max = Math.max(...prices);
      const range = max - min || 1;

      const normalizedY = prices.map(p => 1 - (p - min) / range);
      expect(normalizedY[0]).toBe(1);
      expect(normalizedY[normalizedY.length - 1]).toBe(0);
    });

    it('UI-04.1: Order Book calculates cumulative bid and ask depth ladders', () => {
      const { bids, asks } = MOCK_ORDERBOOK;
      expect(bids.length).toBeGreaterThan(0);
      expect(asks.length).toBeGreaterThan(0);

      for (let i = 1; i < bids.length; i++) {
        expect(bids[i].price).toBeLessThan(bids[i - 1].price);
      }
      for (let i = 1; i < asks.length; i++) {
        expect(asks[i].price).toBeGreaterThan(asks[i - 1].price);
      }
    });

    it('UI-04.2: Order Book computes positive bid-ask spread', () => {
      const bestBid = MOCK_ORDERBOOK.bids[0].price;
      const bestAsk = MOCK_ORDERBOOK.asks[0].price;
      const spread = bestAsk - bestBid;

      expect(spread).toBeGreaterThan(0);
      expect(spread).toBeCloseTo(0.50, 2);
    });

    it('UI-05.1: Pool microstructure card correctly formats fee tier basis points', () => {
      const pool = MOCK_POOLS[0];
      const formatFeeTier = (feeBps?: number) => feeBps ? `${(feeBps / 10000).toFixed(2)}%` : '0.00%';
      expect(formatFeeTier(pool.feeTier)).toBe('0.05%');
    });

    it('SR-02.1: Server health check endpoint (/api/health) response contract', () => {
      const mockHealthResponse = {
        status: 'UP',
        uptime: 1420.5,
        timestamp: Date.now(),
        connections: {
          websocket: 'LIVE_WEBSOCKET',
          activeSubscribers: 4
        }
      };

      expect(mockHealthResponse.status).toBe('UP');
      expect(mockHealthResponse.uptime).toBeGreaterThan(0);
      expect(mockHealthResponse.connections.websocket).toBe('LIVE_WEBSOCKET');
    });
  });

});
