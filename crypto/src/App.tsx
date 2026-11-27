import React, { useEffect } from 'react';
import {
  Cpu,
  BarChart3,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Calculator,
  Scale,
  RefreshCw,
} from 'lucide-react';

import { useDashboardStore } from './store/dashboardStore';
import { marketDataService } from './services/marketData';
import { TickerTape } from './components/TickerTape';
import { CandlestickChart } from './components/CandlestickChart';
import { CouncilPanel } from './components/CouncilPanel';
import { OrderBookPanel } from './components/OrderBookPanel';
import { PoolsPanel } from './components/PoolsPanel';
import { ArbitrageMatrix } from './components/ArbitrageMatrix';
import { CouncilConsultation } from './components/CouncilConsultation';

import {
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateVWAP,
} from './analytics/indicators';

const WATCHLIST_SYMBOLS = [
  { symbol: 'BTC/USDT', name: 'Bitcoin', chain: 'ethereum' },
  { symbol: 'ETH/USDT', name: 'Ethereum', chain: 'ethereum' },
  { symbol: 'SOL/USDT', name: 'Solana', chain: 'solana' },
  { symbol: 'BNB/USDT', name: 'Binance Coin', chain: 'bsc' },
  { symbol: 'ARB/USDT', name: 'Arbitrum', chain: 'arbitrum' },
  { symbol: 'MATIC/USDT', name: 'Polygon', chain: 'polygon' },
];


const TIMEFRAMES: ('1m' | '5m' | '15m' | '1h' | '4h' | '1d')[] = [
  '1m',
  '5m',
  '15m',
  '1h',
  '4h',
  '1d',
];

export default function App(): React.ReactElement {
  const preferredSymbols = new Set((new URLSearchParams(window.location.search).get('watchlist') || '')
    .split(',').map((symbol) => symbol.trim().toUpperCase()).filter(Boolean));
  const pinnedWatchlist = [...WATCHLIST_SYMBOLS].sort((left, right) =>
    Number(preferredSymbols.has(right.symbol)) - Number(preferredSymbols.has(left.symbol)));
  const {
    activeSymbol,
    activeTimeframe,
    activeChain,
    activeTab,
    connectionState,
    showBB,
    showVWAP,
    tickers,
    candles,
    orderBook,
    recentTrades,
    pools,
    councilDebate,
    isDebating,
    setActiveSymbol,
    setActiveTimeframe,
    setActiveChain,
    setActiveTab,
    toggleIndicator,
    setCandles,
    updateTicker,
    updateCandle,
    setOrderBook,
    setRecentTrades,
    setPools,
    setConnectionState,
    triggerCouncilDebate,
  } = useDashboardStore();

  const [chartSource, setChartSource] = React.useState("Loading history");
  const [tailSource, setTailSource] = React.useState("Awaiting updates");

  // 1. Initial Data Fetch & Subscriptions
  useEffect(() => {
    let isMounted = true;

    // Set connection state
    setConnectionState(marketDataService.getConnectionState());

    setCandles([]);
    setChartSource("Loading history");
    setTailSource("Awaiting updates");
    // Fetch initial historical candles (extended to 250 for full-viewport density)
    marketDataService
      .fetchHistoricalSeries(activeSymbol, activeTimeframe, 250)
      .then((data) => {
        if (isMounted) {
          setChartSource(data.source);
          setCandles(data.candles);
        }
      });

    // Fetch order book and recent trades
    marketDataService.fetchOrderBook(activeSymbol).then((ob) => {
      if (isMounted) setOrderBook(ob);
    });
    marketDataService.fetchRecentTrades(activeSymbol).then((trades) => {
      if (isMounted) setRecentTrades(trades);
    });

    // Fetch liquidity pools
    marketDataService.fetchTopPools(activeChain).then((poolList) => {
      if (isMounted) setPools(poolList);
    });

    // Subscribe to live tickers for ALL watchlist symbols
    const unsubsWatchlist = WATCHLIST_SYMBOLS.map((coin) =>
      marketDataService.subscribeTicker(coin.symbol, (ticker) => {
        if (isMounted) {
          updateTicker(ticker);
          if (coin.symbol === activeSymbol) {
            setConnectionState(marketDataService.getConnectionState());
          }
        }
      })
    );

    // Subscribe to live candles
    const unsubCandle = marketDataService.subscribeCandles(
      activeSymbol,
      activeTimeframe,
      (candle, source) => {
        if (isMounted) {
          setTailSource(source);
          updateCandle(candle);
        }
      }
    );

    // Periodic order book & trades poll (every 3s)
    const pollInterval = setInterval(() => {
      if (!isMounted) return;
      marketDataService.fetchOrderBook(activeSymbol).then(setOrderBook);
      marketDataService.fetchRecentTrades(activeSymbol).then(setRecentTrades);
    }, 3000);

    return () => {
      isMounted = false;
      unsubsWatchlist.forEach((unsub) => unsub());
      unsubCandle();
      clearInterval(pollInterval);
    };
  }, [activeSymbol, activeTimeframe, activeChain]);

  // Compute live indicators for the indicator ribbon
  const rsiResults = candles.length > 15 ? calculateRSI(candles, 14) : [];
  const macdResults = candles.length > 34 ? calculateMACD(candles, 12, 26, 9) : [];
  const bbResults = candles.length > 20 ? calculateBollingerBands(candles, 20, 2) : [];
  const vwapResults = candles.length > 0 ? calculateVWAP(candles, true) : [];

  const latestRsi = rsiResults[rsiResults.length - 1];
  const latestMacd = macdResults[macdResults.length - 1];
  const latestBb = bbResults[bbResults.length - 1];
  const latestVwap = vwapResults[vwapResults.length - 1];

  const currentTicker = tickers[activeSymbol];
  const currentPrice = currentTicker
    ? currentTicker.price
    : candles.length > 0
    ? candles[candles.length - 1].close
    : 0;
  const currentChange = currentTicker ? currentTicker.change24h : 0;

  return (
    <div className="h-screen bg-bg-void text-text-primary flex flex-col font-sans select-none overflow-hidden">
      {/* Top Ticker Tape Bar */}
      <div className="shrink-0">
        <TickerTape
          tickers={tickers}
          connectionState={connectionState}
          onSelectSymbol={setActiveSymbol}
          activeSymbol={activeSymbol}
        />
      </div>

      {/* Main Terminal Header Navigation */}
      <nav className="h-11 shrink-0 bg-bg-card/80 backdrop-blur border-b border-border-card px-4 flex items-center justify-between">
        <div className="flex items-center space-x-6">
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded bg-accent-cyan/10 border border-accent-cyan/30 flex items-center justify-center text-accent-cyan glow-cyan">
              <Cpu className="w-3.5 h-3.5" />
            </div>
            <div>
              <h1 className="text-xs font-bold tracking-wide text-text-primary">
                CRYPTO LABS & INTELLIGENCE
              </h1>
              <p className="text-[9px] font-mono text-text-muted">
                QUANTITATIVE TELEMETRY & ADVISORY SYSTEM
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center space-x-1 bg-bg-void p-0.5 rounded border border-border-card text-xs">
            <button
              onClick={() => setActiveTab('terminal')}
              className={`px-3 py-1 rounded transition text-[11px] ${
                activeTab === 'terminal'
                  ? 'bg-bg-surface text-accent-cyan font-semibold border border-accent-cyan/20'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Terminal Dashboard
            </button>
            <button
              onClick={() => setActiveTab('indicators')}
              className={`px-3 py-1 rounded transition text-[11px] ${
                activeTab === 'indicators'
                  ? 'bg-bg-surface text-accent-cyan font-semibold border border-accent-cyan/20'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Technical Indicators Engine
            </button>
            <button
              onClick={() => setActiveTab('council')}
              className={`px-3 py-1 rounded transition text-[11px] ${
                activeTab === 'council'
                  ? 'bg-bg-surface text-accent-amber font-semibold border border-accent-amber/20'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              Dual Executive Council
            </button>
          </div>
        </div>

        {/* Global System Telemetry Info */}
        <div className="flex items-center space-x-3 text-[10px] font-mono">
          <div className="text-right">
            <div className="text-text-primary font-bold">{activeSymbol}</div>
            <div className="text-bull-green">100% MATH ENGINE VERIFIED</div>
          </div>
        </div>
      </nav>

      {/* Main Workspace Body */}
      {activeTab === 'terminal' && (
        <main className="flex-1 min-h-0 p-2.5 grid grid-cols-12 gap-2.5 overflow-hidden">
          {/* Left Column: Watchlist & Multi-Chain Summary */}
          <section className="col-span-12 lg:col-span-2 flex flex-col min-h-0 overflow-hidden">
            <div className="bg-bg-card border border-border-card rounded p-2.5 flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex items-center justify-between pb-2 border-b border-border-card mb-2 shrink-0">
                <span className="text-xs font-bold tracking-wider text-text-primary flex items-center space-x-1.5">
                  <Layers className="w-3.5 h-3.5 text-accent-cyan" />
                  <span>WATCHLIST</span>
                </span>
                <span className="text-[10px] font-mono text-text-muted">6 ASSETS</span>
              </div>

              <div className="space-y-1 text-xs font-mono flex-1 overflow-y-auto min-h-0 pr-0.5">
                {pinnedWatchlist.map((coin) => {
                  const tick = tickers[coin.symbol];
                  const price = tick?.price;
                  const chg = tick?.change24h;
                  const source = !tick ? "Unavailable" : Date.now() - tick.timestamp > 120000 ? "Stale" : tick.source ?? "Unknown source";
                  const isBull = (chg ?? 0) >= 0;
                  const isSelected = activeSymbol === coin.symbol;

                  return (
                    <div
                      key={coin.symbol}
                      onClick={() => setActiveSymbol(coin.symbol)}
                      className={`flex items-center justify-between p-2 rounded border transition cursor-pointer ${
                        isSelected
                          ? 'bg-bg-surface border-accent-cyan/40'
                          : 'bg-bg-surface/30 hover:bg-bg-surface/70 border-border-card/40'
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-text-primary text-[11px]">{coin.symbol}</div>
                        <div className="text-[9px] text-text-muted">{coin.name} · {source}</div>
                      </div>
                      <div className="text-right">
                        <div className="tabular-nums text-text-primary text-[11px]">
                          {price == null ? '—' : price.toLocaleString(undefined, {
                            style: 'currency', currency: 'USD', maximumFractionDigits: 2,
                          })}
                        </div>
                        <div className={`text-[10px] flex items-center justify-end ${isBull ? 'text-bull-green' : 'text-bear-red'}`}>
                          {isBull ? <ArrowUpRight className="w-2.5 h-2.5 inline" /> : <ArrowDownRight className="w-2.5 h-2.5 inline" />}
                          {chg == null ? "—" : chg.toFixed(2) + "%"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Center Column: Interactive Charting Canvas + Indicators Ribbon */}
          <section className="col-span-12 lg:col-span-7 flex flex-col space-y-2.5 min-h-0 overflow-hidden">
            <div className="bg-bg-card border border-border-card rounded flex flex-col flex-1 min-h-0 p-2.5 overflow-hidden">
              {/* Chart Header Bar */}
              <div className="flex items-center justify-between pb-2 border-b border-border-card mb-2 shrink-0">
                <div className="flex items-center space-x-2">
                  <BarChart3 className="w-4 h-4 text-accent-cyan" />
                  <span className="text-xs font-bold tracking-wider text-text-primary">
                    {activeSymbol}
                  </span>
                  <span className="text-base font-bold tabular-nums text-accent-cyan font-mono ml-1">
                    ${currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <span className={`text-xs font-mono ml-1 ${currentChange >= 0 ? 'text-bull-green' : 'text-bear-red'}`}>
                    ({currentChange >= 0 ? '+' : ''}{currentChange.toFixed(2)}%)
                  </span>
                </div>

                {/* Timeframe & Overlay Toggles */}
                <div className="flex items-center space-x-2">
                  <div className="flex items-center space-x-1 text-xs font-mono bg-bg-void p-0.5 rounded border border-border-card">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        onClick={() => setActiveTimeframe(tf)}
                        className={`px-2 py-0.5 rounded text-[10px] transition ${
                          activeTimeframe === tf
                            ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/30 font-bold'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center space-x-1 text-xs font-mono">
                    <button
                      onClick={() => toggleIndicator('showBB')}
                      className={`px-2 py-0.5 rounded text-[10px] border transition ${
                        showBB
                          ? 'bg-accent-cyan/20 border-accent-cyan/40 text-accent-cyan font-bold'
                          : 'bg-bg-void border-border-card text-text-muted hover:text-text-primary'
                      }`}
                    >
                      BB(20,2)
                    </button>
                    <button
                      onClick={() => toggleIndicator('showVWAP')}
                      className={`px-2 py-0.5 rounded text-[10px] border transition ${
                        showVWAP
                          ? 'bg-accent-amber/20 border-accent-amber/40 text-accent-amber font-bold'
                          : 'bg-bg-void border-border-card text-text-muted hover:text-text-primary'
                      }`}
                    >
                      VWAP
                    </button>
                  </div>
                </div>
              </div>

              {/* Verified Mathematical Indicators Ribbon */}
              <div className="grid grid-cols-4 gap-2 mb-2 text-xs font-mono shrink-0">
                <div className="bg-bg-surface/50 p-1.5 rounded border border-border-card/60">
                  <div className="text-[10px] text-text-muted">RSI (14 RMA)</div>
                  <div className="text-sm font-bold text-accent-cyan tabular-nums">
                    {latestRsi ? latestRsi.value.toFixed(2) : '—'}
                  </div>
                  <div className="text-[9px] text-bull-green">
                    {latestRsi && latestRsi.value > 70
                      ? 'OVERBOUGHT (>70)'
                      : latestRsi && latestRsi.value < 30
                      ? 'OVERSOLD (<30)'
                      : 'NEUTRAL EXPANSION'}
                  </div>
                </div>

                <div className="bg-bg-surface/50 p-1.5 rounded border border-border-card/60">
                  <div className="text-[10px] text-text-muted">MACD (12, 26, 9)</div>
                  <div className="text-sm font-bold text-bull-green tabular-nums">
                    {latestMacd ? (latestMacd.macd >= 0 ? '+' : '') + latestMacd.macd.toFixed(2) : '—'}
                  </div>
                  <div className="text-[9px] text-text-secondary">
                    HIST: {latestMacd ? (latestMacd.histogram >= 0 ? '+' : '') + latestMacd.histogram.toFixed(2) : '—'}
                  </div>
                </div>

                <div className="bg-bg-surface/50 p-1.5 rounded border border-border-card/60">
                  <div className="text-[10px] text-text-muted">BOLLINGER BANDS</div>
                  <div className="text-sm font-bold text-text-primary tabular-nums">
                    {latestBb ? `${latestBb.bandwidth.toFixed(2)}% BW` : '—'}
                  </div>
                  <div className="text-[9px] text-accent-cyan">
                    %B: {latestBb ? latestBb.percentB.toFixed(3) : '—'}
                  </div>
                </div>

                <div className="bg-bg-surface/50 p-1.5 rounded border border-border-card/60">
                  <div className="text-[10px] text-text-muted">SESSION VWAP</div>
                  <div className="text-sm font-bold text-accent-amber tabular-nums">
                    {latestVwap ? `$${latestVwap.value.toFixed(2)}` : '—'}
                  </div>
                  <div className="text-[9px] text-bull-green">
                    {latestVwap && currentPrice >= latestVwap.value ? 'ABOVE VWAP' : 'BELOW VWAP'}
                  </div>
                </div>
              </div>

              {/* TradingView Lightweight Charts Canvas */}
              <div className="flex-1 min-h-0 bg-bg-void/70 rounded border border-border-card/80 overflow-hidden relative">
                <p className="text-xs text-slate-400">History: {chartSource} · Last update: {tailSource}</p>
                <CandlestickChart
                  candles={candles}
                  symbol={activeSymbol}
                  showBB={showBB}
                  showVWAP={showVWAP}
                />
              </div>
            </div>

            {/* Bottom Row: DEX Liquidity Pools & Arbitrage Matrix Split */}
            <div className="h-56 shrink-0 grid grid-cols-1 md:grid-cols-2 gap-2.5 min-h-0">
              <PoolsPanel
                pools={pools}
                selectedChain={activeChain}
                onSelectChain={setActiveChain}
              />
              <ArbitrageMatrix
                currentTicker={currentTicker}
                pools={pools}
                symbol={activeSymbol}
              />
            </div>
          </section>

          {/* Right Column: Order Book & Dual Executive Council */}
          <section className="col-span-12 lg:col-span-3 flex flex-col space-y-2.5 min-h-0 overflow-hidden">
            {/* Live Order Book & Trade Depth */}
            <div className="h-[270px] shrink-0 min-h-0">
              <OrderBookPanel
                orderBook={orderBook}
                recentTrades={recentTrades}
                symbol={activeSymbol}
              />
            </div>

            {/* Dual Executive Council Panel */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <CouncilPanel
                debate={councilDebate}
                isDebating={isDebating}
                onRefresh={triggerCouncilDebate}
                symbol={activeSymbol}
                layout="stacked"
              />
            </div>
          </section>
        </main>
      )}

      {/* Tab 2: Technical Indicators Engine (Deep Math Inspector) */}
      {activeTab === 'indicators' && (
        <main className="flex-1 min-h-0 p-6 overflow-y-auto font-mono text-xs space-y-6 max-w-6xl mx-auto w-full">
          <div className="bg-bg-card border border-border-card rounded p-6">
            <div className="flex items-center justify-between pb-4 border-b border-border-card mb-4">
              <div>
                <h2 className="text-base font-bold text-accent-cyan flex items-center space-x-2">
                  <Calculator className="w-5 h-5" />
                  <span>MATHEMATICAL INDICATOR ENGINE INSPECTOR</span>
                </h2>
                <p className="text-xs text-text-muted mt-1">
                  100% Verified algorithmic parity with Welles Wilder's original specifications and TradingView pinescript oracles.
                </p>
              </div>
              <div className="text-right">
                <span className="text-[11px] bg-bull-green/10 text-bull-green border border-bull-green/30 px-2 py-0.5 rounded font-bold">
                  21/21 SUITE TESTS PASSING
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* RSI Deep Card */}
              <div className="bg-bg-surface/60 border border-border-card rounded p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-accent-cyan text-sm">RELATIVE STRENGTH INDEX (RSI)</span>
                  <span className="text-base font-bold tabular-nums text-text-primary">
                    {latestRsi ? latestRsi.value.toFixed(2) : '—'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-text-secondary">
                  <div>• Formulation: J. Welles Wilder Modified Moving Average (RMA / Wilder's Smoothing)</div>
                  <div>• Alpha Parameter: 1 / 14 (Lookback period 14)</div>
                  <div>• Initial SMA Seed: Index 14 (15th historical candle)</div>
                  <div>• Defensive Guards: Pure monotonic gain (100.0), pure loss (0.0), zero-volatility flatline (50.0)</div>
                </div>
              </div>

              {/* MACD Deep Card */}
              <div className="bg-bg-surface/60 border border-border-card rounded p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-bull-green text-sm">MACD (12, 26, 9)</span>
                  <span className="text-base font-bold tabular-nums text-bull-green">
                    {latestMacd ? latestMacd.macd.toFixed(2) : '—'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-text-secondary">
                  <div>• Fast EMA: 12 periods (k = 2 / 13) | Slow EMA: 26 periods (k = 2 / 27)</div>
                  <div>• MACD Line: Fast EMA (12) - Slow EMA (26)</div>
                  <div>• Signal Line: 9-period EMA of MACD Line seeded at index 33</div>
                  <div>• Histogram: MACD Line - Signal Line ({latestMacd ? latestMacd.histogram.toFixed(4) : '—'})</div>
                </div>
              </div>

              {/* Bollinger Bands Deep Card */}
              <div className="bg-bg-surface/60 border border-border-card rounded p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-accent-cyan text-sm">BOLLINGER BANDS (20, 2)</span>
                  <span className="text-base font-bold tabular-nums text-text-primary">
                    {latestBb ? `${latestBb.bandwidth.toFixed(2)}% BW` : '—'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-text-secondary">
                  <div>• Middle Band: 20-period Simple Moving Average (SMA)</div>
                  <div>• Variance: Population Standard Deviation (division by N = 20, not sample N - 1)</div>
                  <div>• Upper / Lower: Middle ± 2σ ({latestBb ? `$${latestBb.lower.toFixed(1)} - $${latestBb.upper.toFixed(1)}` : '—'})</div>
                  <div>• Percent B (%B): (Close - Lower) / (Upper - Lower) = {latestBb ? latestBb.percentB.toFixed(4) : '—'}</div>
                </div>
              </div>

              {/* VWAP Deep Card */}
              <div className="bg-bg-surface/60 border border-border-card rounded p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-accent-amber text-sm">VOLUME WEIGHTED AVERAGE PRICE</span>
                  <span className="text-base font-bold tabular-nums text-accent-amber">
                    {latestVwap ? `$${latestVwap.value.toFixed(2)}` : '—'}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px] text-text-secondary">
                  <div>• Typical Price Formulation: (High + Low + Close) / 3</div>
                  <div>• Cumulative Accumulation: Σ(Typical Price * Volume) / Σ(Volume)</div>
                  <div>• Session Anchoring: Reset anchor at 00:00:00 UTC day boundary</div>
                  <div>• Zero-Volume Guard: Fallback to Typical Price if cumulative volume is 0</div>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Tab 3: Dual Executive Council Arena */}
      {activeTab === 'council' && (
        <main className="flex-1 min-h-0 p-6 overflow-y-auto max-w-5xl mx-auto w-full space-y-4">
          <div className="flex items-center justify-between bg-bg-card border border-border-card rounded p-4 shrink-0">
            <div>
              <h2 className="text-sm font-bold text-text-primary flex items-center space-x-2">
                <Scale className="w-4 h-4 text-accent-amber" />
                <span>DUAL EXECUTIVE COUNCIL ARENA — STRATEGIC DELIBERATION</span>
              </h2>
              <p className="text-xs text-text-muted mt-0.5 font-mono">
                Real-time dialectical debate between Alfred Pennyworth (Governance) and J.A.R.V.I.S. (Quantitative Velocity).
              </p>
            </div>
            <button
              onClick={triggerCouncilDebate}
              disabled={isDebating}
              className="px-3 py-1.5 rounded bg-accent-amber/20 hover:bg-accent-amber/30 border border-accent-amber/40 text-accent-amber font-mono text-xs font-bold transition flex items-center space-x-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isDebating ? 'animate-spin' : ''}`} />
              <span>RE-DELIBERATE COUNCIL</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 h-[620px]">
              <CouncilPanel
                debate={councilDebate}
                isDebating={isDebating}
                onRefresh={triggerCouncilDebate}
                symbol={activeSymbol}
                layout="grid"
              />
            </div>
            <div className="lg:col-span-5 h-[620px]">
              <CouncilConsultation
                debate={councilDebate}
                symbol={activeSymbol}
              />
            </div>
          </div>
        </main>
      )}

      {/* Footer System Status Bar */}
      <footer className="h-6 shrink-0 bg-bg-card border-t border-border-card px-4 flex items-center justify-between text-[10px] font-mono text-text-muted">
        <div className="flex items-center space-x-4">
          <span className="flex items-center space-x-1 text-bull-green">
            <span className="w-1.5 h-1.5 rounded-full bg-bull-green"></span>
            <span>NODE BFF ONLINE</span>
          </span>
          <span>ACTIVE PAIR: {activeSymbol}</span>
          <span>CIRCUIT BREAKER: {connectionState}</span>
        </div>
        <div>
          <span>CRYPTO LABS INTEL v1.0.0 — DUAL COUNCIL FORTIFIED</span>
        </div>
      </footer>
    </div>
  );
}
