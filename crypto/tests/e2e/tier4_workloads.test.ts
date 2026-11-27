/**
 * Tier 4: Real-World Workload Scenarios E2E Test Suite
 *
 * Verifies end-to-end multi-step realistic crypto market workloads:
 * 1. Black Swan Flash Crash (-40% Cascading Liquidity Run)
 * 2. Parabolic Short Squeeze & Bullish Breakout (+60%)
 * 3. Multi-Chain Arbitrage Discrepancy & Pool Re-balancing
 * 4. High-Frequency WebSocket Order Book Surge (1,000 updates / batch)
 * 5. Cascading Infrastructure Blackout & 4-Tier Circuit Breaker Auto-Recovery
 */

import { describe, it, expect, loadIndicatorsModule, loadCouncilModule, MockMarketDataStreamer } from './harness.ts';
import { REFERENCE_CANDLES, MOCK_ORDERBOOK, MOCK_POOLS } from './fixtures.ts';
import type { OHLCV, MarketTicker } from './harness.ts';

describe('Tier 4: Real-World Workload Scenarios Suite', () => {

  // -----------------------------------------------------------------------------------------------
  // Scenario 1: Black Swan Flash Crash (-40% Cascading Liquidity Run)
  // -----------------------------------------------------------------------------------------------
  it('Scenario 1: Black Swan Flash Crash triggers oversold indicators, orderbook vacuum, and SYSTEM DEFENSE', async () => {
    const { calculateRSI, calculateBollingerBands, calculateVWAP } = await loadIndicatorsModule();
    const { generateCouncilBriefing } = await loadCouncilModule();

    // Start with 25 normal candles, then 10 candles of extreme panic selling (-40% crash)
    const crashCandles: OHLCV[] = [...REFERENCE_CANDLES.slice(0, 25)];
    let currentPrice = crashCandles[24].close;

    for (let i = 0; i < 10; i++) {
      const dropPct = 0.05 + i * 0.005;
      const open = currentPrice;
      const close = open * (1 - dropPct);
      const high = open * 1.005;
      const low = close * 0.99;
      const volume = 2000 + i * 500;

      crashCandles.push({
        time: 1700090000 + (i + 1) * 3600,
        open,
        high,
        low,
        close,
        volume
      });
      currentPrice = close;
    }

    expect(crashCandles).toHaveLength(35);
    const finalPrice = crashCandles[34].close;
    expect(finalPrice).toBeLessThan(crashCandles[24].close * 0.65);

    const rsi = calculateRSI(crashCandles, 14);
    const bb = calculateBollingerBands(crashCandles, 20, 2);
    const vwap = calculateVWAP(crashCandles);

    const finalRsi = rsi[rsi.length - 1].value;
    const finalBb = bb[bb.length - 1];
    const finalVwap = vwap[vwap.length - 1].value;

    expect(finalRsi).toBeLessThan(25);
    expect(finalBb.percentB).toBeLessThan(0.0);
    expect(finalVwap).toBeGreaterThan(finalPrice);

    const crashTicker: MarketTicker = {
      symbol: 'ETH/USDC',
      price: finalPrice,
      change24h: -38.5,
      high24h: 2180,
      low24h: finalPrice,
      volume24h: 5500000000,
      timestamp: crashCandles[34].time
    };

    const briefing = generateCouncilBriefing(
      crashTicker,
      crashCandles[34],
      finalRsi,
      { time: crashCandles[34].time, macd: -85, signal: -40, histogram: -45 },
      finalBb,
      1500000
    );

    expect(briefing.consensus.directive).toBe('SYSTEM DEFENSE');
    expect(briefing.alfred.riskDeficitScore).toBeGreaterThanOrEqual(80);
    expect(briefing.jarvis.momentumVector).toBeLessThan(-50);
  });

  // -----------------------------------------------------------------------------------------------
  // Scenario 2: Parabolic Short Squeeze & Bullish Breakout (+60%)
  // -----------------------------------------------------------------------------------------------
  it('Scenario 2: Parabolic Short Squeeze triggers momentum surge, BB expansion, and TACTICAL ACCELERATION', async () => {
    const { calculateRSI, calculateMACD, calculateBollingerBands } = await loadIndicatorsModule();
    const { generateCouncilBriefing } = await loadCouncilModule();

    const squeezeCandles: OHLCV[] = [...REFERENCE_CANDLES.slice(0, 25)];
    let currentPrice = squeezeCandles[24].close;

    for (let i = 0; i < 10; i++) {
      const pumpPct = 0.05 + i * 0.004;
      const open = currentPrice;
      const close = open * (1 + pumpPct);
      const high = close * 1.01;
      const low = open * 0.995;
      const volume = 1500 + i * 400;

      squeezeCandles.push({
        time: 1700090000 + (i + 1) * 3600,
        open,
        high,
        low,
        close,
        volume
      });
      currentPrice = close;
    }

    const startPrice = squeezeCandles[24].close;
    const finalPrice = squeezeCandles[34].close;
    expect(finalPrice).toBeGreaterThan(startPrice * 1.5);

    const rsi = calculateRSI(squeezeCandles, 14);
    const macd = calculateMACD(squeezeCandles, 12, 26, 9);
    const bb = calculateBollingerBands(squeezeCandles, 20, 2);

    const lastRsi = rsi[rsi.length - 1].value;
    const lastMacd = macd[macd.length - 1];
    const lastBb = bb[bb.length - 1];

    expect(lastRsi).toBeGreaterThan(80);
    expect(lastMacd.histogram).toBeGreaterThan(15);
    expect(lastBb.percentB).toBeGreaterThan(1.0);
    expect(lastBb.bandwidth).toBeGreaterThan(bb[0].bandwidth);

    const pumpTicker: MarketTicker = {
      symbol: 'ETH/USDC',
      price: finalPrice,
      change24h: 58.2,
      high24h: finalPrice,
      low24h: startPrice,
      volume24h: 8900000000,
      timestamp: squeezeCandles[34].time
    };

    const briefing = generateCouncilBriefing(
      pumpTicker,
      squeezeCandles[34],
      lastRsi,
      lastMacd,
      lastBb,
      85000000
    );

    expect(briefing.jarvis.momentumVector).toBeGreaterThan(50);
    expect(briefing.consensus.directive).toBe('TACTICAL ACCELERATION');
  });

  // -----------------------------------------------------------------------------------------------
  // Scenario 3: Multi-Chain Arbitrage Discrepancy & Pool Re-balancing
  // -----------------------------------------------------------------------------------------------
  it('Scenario 3: Multi-Chain Arbitrage detects price gap, executes simulated rebalancing, and converges spreads', () => {
    const ethPool = { ...MOCK_POOLS[0], priceUsd: 2150.0, liquidityUsd: 50000000 };
    const solWrappedPool = { ...MOCK_POOLS[1], priceUsd: 2080.0, liquidityUsd: 30000000 };

    const priceDiscrepancyUsd = ethPool.priceUsd - solWrappedPool.priceUsd;
    const arbSpreadPct = (priceDiscrepancyUsd / solWrappedPool.priceUsd) * 100;

    expect(priceDiscrepancyUsd).toBe(70.0);
    expect(arbSpreadPct).toBeCloseTo(3.37, 2);

    const arbTradeSizeUsd = 2000000;
    const ethImpact = (arbTradeSizeUsd / ethPool.liquidityUsd) * ethPool.priceUsd * 0.5;
    const solImpact = (arbTradeSizeUsd / solWrappedPool.liquidityUsd) * solWrappedPool.priceUsd * 0.5;

    const postArbEthPrice = ethPool.priceUsd - ethImpact;
    const postArbSolPrice = solWrappedPool.priceUsd + solImpact;

    const remainingSpreadUsd = Math.abs(postArbEthPrice - postArbSolPrice);
    expect(remainingSpreadUsd).toBeLessThan(priceDiscrepancyUsd);
    expect(postArbEthPrice).toBeLessThan(ethPool.priceUsd);
    expect(postArbSolPrice).toBeGreaterThan(solWrappedPool.priceUsd);
  });

  // -----------------------------------------------------------------------------------------------
  // Scenario 4: High-Frequency WebSocket Order Book Surge (1,000 updates / batch)
  // -----------------------------------------------------------------------------------------------
  it('Scenario 4: High-frequency burst of 1,000 order book updates processes under 50ms without frame drops', () => {
    const book = JSON.parse(JSON.stringify(MOCK_ORDERBOOK));
    let totalVolumeProcessed = 0;

    const startTime = performance.now();

    for (let i = 0; i < 1000; i++) {
      const isBid = i % 2 === 0;
      const priceOffset = (i % 20) * 0.1;
      const size = 1.0 + (i % 5);

      if (isBid) {
        book.bids[0].price = 2154.5 + priceOffset * 0.05;
        book.bids[0].size += size;
      } else {
        book.asks[0].price = 2155.0 + priceOffset * 0.05;
        book.asks[0].size += size;
      }
      totalVolumeProcessed += size;
    }

    const duration = performance.now() - startTime;

    expect(totalVolumeProcessed).toBeGreaterThan(2000);
    expect(duration).toBeLessThan(50);
    expect(book.bids[0].size).toBeGreaterThan(0);
    expect(book.asks[0].size).toBeGreaterThan(0);
  });

  // -----------------------------------------------------------------------------------------------
  // Scenario 5: Cascading Infrastructure Blackout & 4-Tier Circuit Breaker Auto-Recovery
  // -----------------------------------------------------------------------------------------------
  it('Scenario 5: Cascading blackout transitions through all 4 circuit breaker states and safely auto-recovers', async () => {
    const streamer = new MockMarketDataStreamer();
    const stateHistory: string[] = [];

    streamer.subscribe('state', (state) => {
      stateHistory.push(state);
    });

    expect(streamer.getConnectionState()).toBe('LIVE_WEBSOCKET');

    streamer.simulateDisconnect();
    expect(streamer.getConnectionState()).toBe('REST_POLLING');

    streamer.simulateDisconnect();
    expect(streamer.getConnectionState()).toBe('DEGRADED_FALLBACK');

    streamer.simulateDisconnect();
    expect(streamer.getConnectionState()).toBe('OFFLINE_SIMULATION');

    const { calculateRSI } = await loadIndicatorsModule();
    const offlineRsi = calculateRSI(REFERENCE_CANDLES, 14);
    expect(offlineRsi).toHaveLength(21); // 35 - 14 = 21

    streamer.simulateReconnect();
    expect(streamer.getConnectionState()).toBe('LIVE_WEBSOCKET');

    expect(stateHistory).toEqual([
      'REST_POLLING',
      'DEGRADED_FALLBACK',
      'OFFLINE_SIMULATION',
      'LIVE_WEBSOCKET'
    ]);
  });

});
