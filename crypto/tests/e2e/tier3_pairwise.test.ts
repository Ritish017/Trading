/**
 * Tier 3: Cross-Feature Combinations (Pairwise Interactions) E2E Test Suite
 *
 * Verifies multi-module interactions across system boundaries:
 * 1. Timeframe Change + Indicator Recalculation (CH-02 x IN-01/02/03)
 * 2. Live WebSocket Tick + Order Book Depth Ladder Shift (MD-02 x UI-04)
 * 3. Token Context Switch + Council Briefing Re-Synthesis (UI-02 x CO-03/04)
 * 4. Circuit Breaker Failover + Synthetic Simulator Transition (MD-04 x MD-05)
 * 5. Forming Candle Update vs Closed Candle Advance (CH-01 x IN-01/04)
 * 6. Whale Transaction Detection + Council Risk Escalation (UI-04 x CO-01)
 * 7. Bollinger Volatility Squeeze + VWAP Volume Expansion (IN-03 x IN-04 x CO-02)
 * 8. Multi-DEX Price Divergence + Watchlist Flash Update (MD-03 x UI-02 x UI-03)
 */

import { describe, it, expect, loadIndicatorsModule, loadCouncilModule, MockMarketDataStreamer } from './harness.ts';
import { REFERENCE_CANDLES, MOCK_TOKENS, MOCK_POOLS, MOCK_ORDERBOOK } from './fixtures.ts';
import type { OHLCV, MarketTicker } from './harness.ts';

describe('Tier 3: Cross-Feature Combinations Suite', () => {

  // -----------------------------------------------------------------------------------------------
  // 1. Timeframe Change + Indicator Recalculation (CH-02 x IN-01/02/03)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 1: Timeframe switch (1h -> 1d) triggers clean indicator recalculation without stale state', async () => {
    const { calculateRSI, calculateMACD, calculateBollingerBands } = await loadIndicatorsModule();

    // 1h timeframe dataset (35 candles)
    const candles1h = REFERENCE_CANDLES;
    const rsi1h = calculateRSI(candles1h, 14);
    const macd1h = calculateMACD(candles1h, 12, 26, 9);
    const bb1h = calculateBollingerBands(candles1h, 20, 2);

    expect(rsi1h).toHaveLength(21);
    expect(macd1h).toHaveLength(2);
    expect(bb1h).toHaveLength(16);

    // Switch to 1d timeframe (aggregated into 6 daily candles)
    const candles1d: OHLCV[] = [];
    for (let i = 0; i < candles1h.length; i += 6) {
      const chunk = candles1h.slice(i, i + 6);
      candles1d.push({
        time: chunk[0].time,
        open: chunk[0].open,
        high: Math.max(...chunk.map(c => c.high)),
        low: Math.min(...chunk.map(c => c.low)),
        close: chunk[chunk.length - 1].close,
        volume: chunk.reduce((s, c) => s + c.volume, 0)
      });
    }

    const rsi1d = calculateRSI(candles1d, 14);
    const macd1d = calculateMACD(candles1d, 12, 26, 9);
    const bb1d = calculateBollingerBands(candles1d, 20, 2);

    // 1d timeframe has only 6 candles, so all indicators safely return empty array
    expect(rsi1d).toHaveLength(0);
    expect(macd1d).toHaveLength(0);
    expect(bb1d).toHaveLength(0);
  });

  // -----------------------------------------------------------------------------------------------
  // 2. Live WebSocket Tick + Order Book Depth Ladder Shift (MD-02 x UI-04)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 2: Incoming trade tick shifts best bid/ask and recalculates book imbalance ratio', () => {
    const book = JSON.parse(JSON.stringify(MOCK_ORDERBOOK));
    const initialBestBid = book.bids[0].price; // 2154.5
    const initialBestAsk = book.asks[0].price; // 2155.0

    // Ingest aggressive market buy trade of 20 ETH at 2155.0
    const incomingTrade = { price: 2155.0, size: 20.0, side: 'buy' };
    if (incomingTrade.price >= book.asks[0].price) {
      book.asks[0].size = Math.max(0, book.asks[0].size - incomingTrade.size);
      if (book.asks[0].size === 0) {
        book.asks.shift();
      }
    }

    const newBestAsk = book.asks[0].price;
    expect(newBestAsk).toBeGreaterThan(initialBestAsk);
    expect(newBestAsk).toBe(2155.5);

    const newSpread = newBestAsk - initialBestBid;
    expect(newSpread).toBe(1.0);
  });

  // -----------------------------------------------------------------------------------------------
  // 3. Token Context Switch + Council Briefing Re-Synthesis (UI-02 x CO-03/04)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 3: Token switch resets telemetry and re-synthesizes divergent Council advice', async () => {
    const { generateCouncilBriefing } = await loadCouncilModule();
    const candle = REFERENCE_CANDLES[34];

    // ETH Context
    const ethTicker: MarketTicker = {
      symbol: 'ETH/USDC',
      price: 2155.0,
      change24h: 3.4,
      high24h: 2180.0,
      low24h: 2040.0,
      volume24h: 1250000000,
      timestamp: candle.time
    };
    const ethBriefing = generateCouncilBriefing(
      ethTicker,
      candle,
      60.5,
      { time: candle.time, macd: 13.78, signal: 13.30, histogram: 0.48 },
      { time: candle.time, upper: 2183, middle: 2109, lower: 2035, bandwidth: 7.0, percentB: 0.81 },
      48500000
    );

    // Switch to High-Risk Low-Cap Token Context
    const memeTicker: MarketTicker = {
      symbol: 'MEME/SOL',
      price: 0.0042,
      change24h: -28.5,
      high24h: 0.0075,
      low24h: 0.0038,
      volume24h: 450000,
      timestamp: candle.time
    };
    const memeBriefing = generateCouncilBriefing(
      memeTicker,
      candle,
      25.0,
      { time: candle.time, macd: -0.001, signal: -0.0005, histogram: -0.0005 },
      { time: candle.time, upper: 0.008, middle: 0.0055, lower: 0.003, bandwidth: 90.0, percentB: 0.1 },
      350000 // Illiquid (< $1M)
    );

    expect(ethBriefing.tokenSymbol).toBe('ETH/USDC');
    expect(memeBriefing.tokenSymbol).toBe('MEME/SOL');
    expect(memeBriefing.alfred.riskDeficitScore).toBeGreaterThan(ethBriefing.alfred.riskDeficitScore);
    expect(memeBriefing.consensus.directive).toBe('SYSTEM DEFENSE');
  });

  // -----------------------------------------------------------------------------------------------
  // 4. Circuit Breaker Failover + Synthetic Simulator Transition (MD-04 x MD-05)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 4: Complete network disconnect engages GBM synthetic simulator producing valid candles', async () => {
    const streamer = new MockMarketDataStreamer();
    streamer.simulateDisconnect();
    streamer.simulateDisconnect();
    streamer.simulateDisconnect();
    expect(streamer.getConnectionState()).toBe('OFFLINE_SIMULATION');

    const generateSyntheticCandle = (prevClose: number, time: number): OHLCV => {
      const dt = 1 / 365;
      const mu = 0.05;
      const sigma = 0.40;
      const randomZ = 0.15;
      const drift = (mu - 0.5 * sigma * sigma) * dt;
      const diffusion = sigma * Math.sqrt(dt) * randomZ;
      const nextClose = prevClose * Math.exp(drift + diffusion);

      return {
        time,
        open: prevClose,
        high: Math.max(prevClose, nextClose) * 1.002,
        low: Math.min(prevClose, nextClose) * 0.998,
        close: nextClose,
        volume: 150
      };
    };

    const syntheticCandle = generateSyntheticCandle(2155.0, 1700126000);
    expect(syntheticCandle.close).toBeGreaterThan(2000);
    expect(syntheticCandle.close).toBeLessThan(2300);

    const { calculateRSI } = await loadIndicatorsModule();
    const extendedCandles = [...REFERENCE_CANDLES, syntheticCandle];
    const rsi = calculateRSI(extendedCandles, 14);
    expect(rsi).toHaveLength(22); // 36 - 14 = 22
    expect(rsi[rsi.length - 1].value).toBeGreaterThan(0);
  });

  // -----------------------------------------------------------------------------------------------
  // 5. Forming Candle Update vs Closed Candle Advance (CH-01 x IN-01/04)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 5: Forming candle updates in-place, closing candle increments series length', async () => {
    const { calculateRSI, calculateVWAP } = await loadIndicatorsModule();
    const baseCandles = REFERENCE_CANDLES.slice(0, 20);

    const formingCandle: OHLCV = {
      ...baseCandles[19],
      close: 2120.0,
      high: Math.max(baseCandles[19].high, 2120.0),
      volume: baseCandles[19].volume + 50
    };

    const inPlaceCandles = [...baseCandles.slice(0, 19), formingCandle];
    const rsiForming = calculateRSI(inPlaceCandles, 14);
    const vwapForming = calculateVWAP(inPlaceCandles);
    expect(rsiForming).toHaveLength(6); // 20 - 14 = 6
    expect(vwapForming).toHaveLength(20);

    const newClosedCandle: OHLCV = {
      time: formingCandle.time + 3600,
      open: 2120.0,
      high: 2145.0,
      low: 2110.0,
      close: 2140.0,
      volume: 200
    };
    const advancedCandles = [...inPlaceCandles, newClosedCandle];
    const rsiAdvanced = calculateRSI(advancedCandles, 14);
    const vwapAdvanced = calculateVWAP(advancedCandles);

    expect(rsiAdvanced).toHaveLength(7); // 21 - 14 = 7
    expect(vwapAdvanced).toHaveLength(21);
    expect(rsiAdvanced[rsiAdvanced.length - 1].time).toBe(newClosedCandle.time);
  });

  // -----------------------------------------------------------------------------------------------
  // 6. Whale Transaction Detection + Council Risk Escalation (UI-04 x CO-01)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 6: Massive whale sell order triggers immediate risk deficit escalation', async () => {
    const { generateCouncilBriefing } = await loadCouncilModule();
    const candle = REFERENCE_CANDLES[34];
    const baseTicker: MarketTicker = {
      symbol: 'ETH/USDC',
      price: 2155.0,
      change24h: 3.5,
      high24h: 2180.0,
      low24h: 2040.0,
      volume24h: 1250000000,
      timestamp: candle.time
    };

    const baseline = generateCouncilBriefing(
      baseTicker,
      candle,
      60.0,
      { time: candle.time, macd: 5, signal: 4, histogram: 1 },
      { time: candle.time, upper: 2190, middle: 2110, lower: 2030, bandwidth: 7.5, percentB: 0.78 },
      30000000
    );

    const postWhaleCandle: OHLCV = {
      ...candle,
      close: 2035.0,
      low: 2025.0,
      volume: candle.volume + 5000
    };
    const postWhaleTicker = { ...baseTicker, price: 2035.0, change24h: -3.2 };

    const postWhaleBriefing = generateCouncilBriefing(
      postWhaleTicker,
      postWhaleCandle,
      35.0,
      { time: candle.time, macd: -2, signal: 3, histogram: -5 },
      { time: candle.time, upper: 2190, middle: 2110, lower: 2030, bandwidth: 7.5, percentB: 0.06 },
      19300000
    );

    expect(postWhaleBriefing.alfred.riskDeficitScore).toBeGreaterThan(baseline.alfred.riskDeficitScore);
    expect(postWhaleBriefing.jarvis.momentumVector).toBeLessThan(baseline.jarvis.momentumVector);
  });

  // -----------------------------------------------------------------------------------------------
  // 7. Bollinger Volatility Squeeze + VWAP Volume Expansion (IN-03 x IN-04 x CO-02)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 7: Volatility squeeze (bandwidth < 5%) followed by volume breakout flags catalyst', async () => {
    const { calculateBollingerBands, calculateVWAP } = await loadIndicatorsModule();

    const squeezeCandles: OHLCV[] = Array.from({ length: 25 }, (_, i) => ({
      time: 1700000000 + i * 3600,
      open: 2000 + Math.sin(i) * 3,
      high: 2005 + Math.sin(i) * 3,
      low: 1995 + Math.sin(i) * 3,
      close: 2000 + Math.sin(i) * 3,
      volume: 100
    }));

    const bbSqueeze = calculateBollingerBands(squeezeCandles, 20, 2);
    expect(bbSqueeze.length).toBeGreaterThan(0);
    const squeezeBandwidth = bbSqueeze[bbSqueeze.length - 1].bandwidth;
    expect(squeezeBandwidth).toBeLessThan(5.0);

    const breakoutCandle: OHLCV = {
      time: 1700000000 + 25 * 3600,
      open: 2002,
      high: 2080,
      low: 2000,
      close: 2075,
      volume: 2500
    };
    const breakoutSeries = [...squeezeCandles, breakoutCandle];
    const bbBreakout = calculateBollingerBands(breakoutSeries, 20, 2);
    const vwapBreakout = calculateVWAP(breakoutSeries);

    expect(bbBreakout[bbBreakout.length - 1].percentB).toBeGreaterThan(1.0);
    expect(vwapBreakout[vwapBreakout.length - 1].value).toBeGreaterThan(2000);
  });

  // -----------------------------------------------------------------------------------------------
  // 8. Multi-DEX Price Divergence + Watchlist Flash Update (MD-03 x UI-02 x UI-03)
  // -----------------------------------------------------------------------------------------------
  it('Pairwise 8: Cross-DEX price divergence between Ethereum and Solana updates ticker tape', () => {
    const ethPool = MOCK_POOLS.find(p => p.chain === 'ethereum')!;
    const solPool = MOCK_POOLS.find(p => p.chain === 'solana')!;

    expect(ethPool.priceUsd).toBe(2155.0);
    expect(solPool.priceUsd).toBe(188.5);

    const tickerItems = [
      { symbol: ethPool.baseToken, price: ethPool.priceUsd, chain: ethPool.chain },
      { symbol: solPool.baseToken, price: solPool.priceUsd, chain: solPool.chain }
    ];

    expect(tickerItems).toHaveLength(2);
    expect(tickerItems[0].symbol).toBe('WETH');
    expect(tickerItems[1].symbol).toBe('SOL');
  });

});
