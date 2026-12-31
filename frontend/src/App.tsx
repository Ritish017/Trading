import React, { useState, useEffect } from 'react';
import { IndexTickerBar, FeedStatusInfo } from './components/IndexTickerBar';
import { TerminalHeader } from './components/TerminalHeader';
import { NSEWatchlist } from './components/NSEWatchlist';
import { IndianCandleChart } from './components/IndianCandleChart';
import { FIIDIITracker } from './components/FIIDIITracker';
import { OptionChainSummary } from './components/OptionChainSummary';
import { SEBIAnnouncementsFeed } from './components/SEBIAnnouncementsFeed';
import { MarketIntelligenceModal } from './components/MarketIntelligenceModal';
import { PaperTradingModal } from './components/PaperTradingModal';
import { CommandPalette } from './components/CommandPalette';
import { AICopilotDrawer } from './components/AICopilotDrawer';
import { ApexLearnSection } from './components/ApexLearnSection';
import { MarketReplayModal } from './components/MarketReplayModal';
import { DataHealthBar } from './components/DataHealthBar';
import { BookOpen, Bot, RotateCcw } from 'lucide-react';

import { NavigationTabs, ActivePage } from './components/NavigationTabs';
import { TradingTerminalPage } from './components/pages/TradingTerminalPage';
import { IntelligenceDeskPage } from './components/pages/IntelligenceDeskPage';
import { DerivativesLabPage } from './components/pages/DerivativesLabPage';
import { InstitutionalDeskPage } from './components/pages/InstitutionalDeskPage';
import { PortfolioPage } from './components/pages/PortfolioPage';
import { BacktestReplayPage } from './components/pages/BacktestReplayPage';
import { QuantLearnPage } from './components/pages/QuantLearnPage';
import { StrategyLabPage } from './components/pages/StrategyLabPage';
import { FundamentalResearchPage } from './components/pages/FundamentalResearchPage';
import { ResearchFactoryPage } from './components/pages/ResearchFactoryPage';
import { CommandCenterPage } from './components/pages/CommandCenterPage';
import SignalCenterPage from './components/pages/SignalCenterPage';

import { MarketNarrativeBanner } from './components/intelligence/MarketNarrativeBanner';
import { IntelligenceTimeline } from './components/intelligence/IntelligenceTimeline';
import { SecurityIntelligencePanel } from './components/intelligence/SecurityIntelligencePanel';
import { AICommentary, MarketEvent, MarketNarrative } from './types/intelligence';
import { PriceTracePanel } from './components/PriceTracePanel';
import { canonicalQuoteStore } from './stores/canonicalQuoteStore';
import { getISTMarketSessionInfo } from './utils/marketStatus';
import { getAuthHeaders } from './utils/auth';
import { 
  NSEStock, 
  MarketIndex, 
  FIIDIINetFlow, 
  MarketBreadth, 
  OptionChainSummary as OptionChainType, 
  SEBIAnnouncement, 
  IndianMarketAIReport, 
  PaperPosition 
} from './types/indianMarket';

import { MarketQuote, MarketProvenance } from './types/marketQuote';

import { 
  INITIAL_INDICES, 
  INITIAL_NSE_STOCKS, 
  INITIAL_FII_DII_FLOWS, 
  INITIAL_MARKET_BREADTH, 
  INITIAL_OPTION_CHAIN, 
  INITIAL_SEBI_ANNOUNCEMENTS 
} from './data/indianMarketData';

import { 
  IndianCandle, 
  generateLocalIndianAIReport 
} from './utils/indianTechnicalAnalysis';

function toMarketQuote(raw: any, isIndex = false): MarketQuote {
  const ltp = raw.price ?? raw.value ?? raw.ltp ?? null;
  const prevClose = raw.prevClose ?? raw.previousClose ?? raw.previous_close ?? null;
  const change = (ltp !== null && prevClose !== null) ? Number((ltp - prevClose).toFixed(2)) : (raw.change ?? null);
  const changePercent = (ltp !== null && prevClose !== null && prevClose > 0)
    ? Number((((ltp - prevClose) / prevClose) * 100).toFixed(2))
    : (raw.changePercent ?? raw.change_percent ?? null);

  const providerTs = raw.provider_timestamp ?? raw.timestamp ?? 0;
  const receivedAt = raw.receivedAt || Date.now();

  return {
    symbol: raw.symbol,
    displayName: raw.name || raw.displayName || raw.symbol,
    exchange: raw.exchange || 'NSE',
    instrumentKey: raw.instrumentKey || raw.instrument_key || raw.symbol,
    instrumentType: isIndex ? 'INDEX' : 'EQUITY',
    ltp: ltp,
    previousClose: prevClose,
    open: raw.open ?? ltp,
    high: raw.high ?? ltp,
    low: raw.low ?? ltp,
    close: ltp,
    change: change,
    changePercent: changePercent,
    volume: raw.volume || 0,
    timestamp: providerTs > 0 ? Math.floor(providerTs) : 0,
    receivedAt: receivedAt,
    dataAgeMs: providerTs > 0 ? Math.max(0, Date.now() - (providerTs * 1000)) : 0,
    source: (raw.source as MarketProvenance) || (raw.provider as MarketProvenance) || 'UPSTOX',
    marketStatus: raw.market_data_status || raw.provenance_status || raw.marketStatus || (raw.is_live ? 'LIVE' : 'UNAVAILABLE')
  };
}

export default function App({ accessRevision = 0, watchlist = "" }: { accessRevision?: number; watchlist?: string }) {
  // 1. Core State — strictly initialized from canonical definitions without localStorage price contamination
  const [indices, setIndices] = useState<MarketIndex[]>(INITIAL_INDICES);
  const [stocks, setStocks] = useState<NSEStock[]>(INITIAL_NSE_STOCKS);

  const [selectedSymbol, setSelectedSymbol] = useState<string>('RELIANCE.NS');
  const selectedStock = (stocks && stocks.find((s) => s && s.symbol === selectedSymbol)) || (stocks && stocks[0]) || INITIAL_NSE_STOCKS[0];

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [timeframe, setTimeframe] = useState<'1m' | '5m' | '15m' | '1h' | '1D'>('5m');
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [restHealthy, setRestHealthy] = useState<boolean>(true);
  const [lastTickTimeMs, setLastTickTimeMs] = useState<number>(Date.now());
  const [feedStatus, setFeedStatus] = useState<FeedStatusInfo>({
    status: 'INITIALIZING',
    mode: 'LIVE',
    active_provider: 'UPSTOX',
    is_live: false,
  });

  // Chart Canonical Candle History (populated strictly from backend canonical endpoint)
  const [candles, setCandles] = useState<Record<string, IndianCandle[]>>({});

  // Paper Trading Account State
  const [paperBalance, setPaperBalance] = useState(0);
  const [paperPositions, setPaperPositions] = useState<PaperPosition[]>([]);
  const paperRetryKeys = React.useRef(new Map<string, string>());

  // Modals & Auxiliary Views State
  const [isAIModalOpen, setIsAIModalOpen] = useState<boolean>(false);
  const [aiReport, setAiReport] = useState<IndianMarketAIReport | null>(null);
  const [isAILoading, setIsAILoading] = useState<boolean>(false);
  const [isPaperModalOpen, setIsPaperModalOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [isCopilotOpen, setIsCopilotOpen] = useState<boolean>(false);
  const [isLearnOpen, setIsLearnOpen] = useState<boolean>(false);
  const [isReplayOpen, setIsReplayOpen] = useState<boolean>(false);
  const [isPriceTraceOpen, setIsPriceTraceOpen] = useState<boolean>(false);

  // Active Page Workspace State
  const [activePage, setActivePage] = useState<ActivePage>('terminal');

  // AI Market Intelligence Engine State
  const [marketNarrative, setMarketNarrative] = useState<MarketNarrative | undefined>(undefined);
  const [intelligenceEvents, setIntelligenceEvents] = useState<MarketEvent[]>([]);
  const [selectedSymbolIntelligence, setSelectedSymbolIntelligence] = useState<AICommentary | undefined>(undefined);
  const [isNarrativeLoading, setIsNarrativeLoading] = useState<boolean>(false);
  const [isSymbolIntelligenceLoading, setIsSymbolIntelligenceLoading] = useState<boolean>(false);

  // Poll /health/data-feed to track Provider Status (LIVE vs SIMULATED vs DISCONNECTED)
  useEffect(() => {
    const checkFeedHealth = async () => {
      try {
        const res = await fetch('/health/data-feed');
        if (res.ok) {
          const data = await res.json();
          setFeedStatus(data);
          setRestHealthy(true);
        } else {
          throw new Error('Feed status unavailable');
        }
      } catch {
        setRestHealthy(false);
        setFeedStatus((prev) => ({
          ...prev,
          status: 'DISCONNECTED',
          mode: 'UNAVAILABLE',
          is_live: false,
        }));
      }
    };
    checkFeedHealth();
    const interval = setInterval(checkFeedHealth, 5000);
    return () => clearInterval(interval);
  }, []);

  // Fetch real market quotes from Upstox REST endpoint on load and periodically
  useEffect(() => {
    const fetchRealQuotes = async () => {
      try {
        const symbolList = (stocks || [])
          .map((s) => s.symbol)
          .concat(['NIFTY 50', 'BANKNIFTY', 'INDIA VIX', 'SENSEX', 'NIFTY IT'])
          .join(',');
        const res = await fetch(`/api/market/quotes?symbols=${encodeURIComponent(symbolList)}`);
        if (res.ok) {
          setRestHealthy(true);
          const quotes: Array<any> = await res.json();
          if (Array.isArray(quotes) && quotes.length > 0) {
            const now = Date.now();
            setLastTickTimeMs(now);

            // 1. Ingest into client-side canonical store
            quotes.forEach((q) => {
              if (q && q.symbol) {
                canonicalQuoteStore.updateFromREST(q);
              }
            });

            // 2. Update stock state from canonical store
            setStocks((prev) =>
              (prev || []).map((stock) => {
                const canonical = canonicalQuoteStore.getQuote(stock.symbol);
                if (!canonical || canonical.ltp === null || canonical.ltp <= 0) return stock;
                const newPrice = canonical.ltp;
                const prevClose = canonical.previous_close !== null && canonical.previous_close !== undefined && canonical.previous_close > 0
                  ? canonical.previous_close
                  : (canonical.change !== null && canonical.change !== undefined && canonical.change !== 0
                      ? Number((newPrice - canonical.change).toFixed(2))
                      : (stock.prevClose || null));
                const change = canonical.change !== null && canonical.change !== undefined
                  ? canonical.change
                  : (prevClose && prevClose > 0 ? Number((newPrice - prevClose).toFixed(2)) : 0);
                const changePercent = canonical.change_percent !== null && canonical.change_percent !== undefined
                  ? canonical.change_percent
                  : (prevClose && prevClose > 0 ? Number((((newPrice - prevClose) / prevClose) * 100).toFixed(2)) : 0);
                return {
                  ...stock,
                  price: newPrice,
                  change: change,
                  changePercent: changePercent,
                  high: canonical.high ?? stock.high ?? newPrice,
                  low: canonical.low ?? stock.low ?? newPrice,
                  open: canonical.open ?? stock.open ?? newPrice,
                  prevClose: prevClose ?? newPrice,
                  source: canonical.provider,
                  isLive: canonical.is_live,
                  providerTimestamp: canonical.provider_timestamp,
                  dataAgeSeconds: canonical.data_age_seconds,
                  marketStatus: canonical.market_data_status,
                };
              })
            );

            // 3. Update index state from canonical store
            setIndices((prev) =>
              (prev || []).map((idx) => {
                const canonical = canonicalQuoteStore.getQuote(idx.symbol);
                if (!canonical || canonical.ltp === null || canonical.ltp <= 0) return idx;
                const newLtp = canonical.ltp;
                const pClose = canonical.previous_close !== null && canonical.previous_close !== undefined && canonical.previous_close > 0
                  ? canonical.previous_close
                  : (canonical.change !== null && canonical.change !== undefined && canonical.change !== 0
                      ? Number((newLtp - canonical.change).toFixed(2))
                      : ((idx as any).prevClose || null));
                const change = canonical.change !== null && canonical.change !== undefined
                  ? canonical.change
                  : (pClose && pClose > 0 ? Number((newLtp - pClose).toFixed(2)) : 0);
                const changePercent = canonical.change_percent !== null && canonical.change_percent !== undefined
                  ? canonical.change_percent
                  : (pClose && pClose > 0 ? Number((((newLtp - pClose) / pClose) * 100).toFixed(2)) : 0);
                return {
                  ...idx,
                  value: newLtp,
                  change: change,
                  changePercent: changePercent,
                  isLive: canonical.is_live,
                  providerTimestamp: canonical.provider_timestamp,
                };
              })
            );
          }
        } else {
          setRestHealthy(false);
        }
      } catch {
        setRestHealthy(false);
      }
    };
    fetchRealQuotes();
    const interval = setInterval(fetchRealQuotes, 5000);
    return () => clearInterval(interval);
  }, []);

  // Fetch real candles for selected stock from Upstox REST endpoint
  useEffect(() => {
    const fetchRealCandles = async () => {
      try {
        const res = await fetch(`/api/market/candles/${encodeURIComponent(selectedSymbol)}?interval=${timeframe}&count=100&adjustment_mode=ADJUSTED`);
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.candles) && data.candles.length > 0) {
            const formattedCandles: IndianCandle[] = data.candles.map((c: any) => ({
              time: typeof c.timestamp === 'number' ? c.timestamp : Math.floor(new Date(c.timestamp || c.time).getTime() / 1000),
              open: Number(c.open),
              high: Number(c.high),
              low: Number(c.low),
              close: Number(c.close),
              volume: Number(c.volume || 5000),
              volumeLakhs: c.volumeLakhs ?? Number(((c.volume || 5000) / 100000).toFixed(2)),
              vwap: Number(c.vwap || c.close),
              source: c.source || data.source || 'CANONICAL',
            }));
            setCandles((prev) => ({
              ...prev,
              [selectedSymbol]: formattedCandles,
            }));
          }
        }
      } catch {
        // quiet fallback
      }
    };
    fetchRealCandles();
  }, [selectedSymbol, timeframe]);

  // Option Chain, FII/DII, Market Breadth, and Announcements Data Hooks
  const [optionChainData, setOptionChainData] = useState<OptionChainType | null>(null);
  const [fiiDiiData, setFiiDiiData] = useState<FIIDIINetFlow | null>(null);
  const [marketBreadthData, setMarketBreadthData] = useState<MarketBreadth | null>(null);
  const [sebiAnnouncements, setSebiAnnouncements] = useState<SEBIAnnouncement[]>([]);

  useEffect(() => {
    const fetchRealOptionChain = async () => {
      try {
        const res = await fetch(`/api/market/option-chain/${encodeURIComponent(selectedSymbol)}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.spotPrice) {
            setOptionChainData(data);
          }
        }
      } catch {
        // quiet fallback
      }
    };
    fetchRealOptionChain();
  }, [selectedSymbol]);

  useEffect(() => {
    const fetchMarketInfo = async () => {
      try {
        const fiiRes = await fetch('/api/market/fii-dii');
        if (fiiRes.ok) {
          const fiiData = await fiiRes.json();
          if (fiiData && fiiData.fiiCashNetCr !== undefined) {
            setFiiDiiData(fiiData);
          }
        }

        const breadthRes = await fetch('/api/market/breadth');
        if (breadthRes.ok) {
          const bData = await breadthRes.json();
          if (bData && bData.advances !== undefined) {
            setMarketBreadthData(bData);
          }
        }

        const annRes = await fetch('/api/market/announcements');
        if (annRes.ok) {
          const annData = await annRes.json();
          if (Array.isArray(annData) && annData.length > 0) {
            setSebiAnnouncements(annData);
          }
        }
      } catch {
        // quiet fallback
      }
    };
    fetchMarketInfo();
  }, []);

  // Fetch AI Market Narrative on Mount
  const fetchMarketNarrative = async () => {
    try {
      setIsNarrativeLoading(true);
      const res = await fetch('/api/intelligence/market-narrative');
      if (res.ok) {
        const data: MarketNarrative = await res.json();
        setMarketNarrative(data);
      }
    } catch {
      // quiet fallback
    } finally {
      setIsNarrativeLoading(false);
    }
  };

  useEffect(() => {
    fetchMarketNarrative();
  }, []);

  // Fetch AI Intelligence Event Timeline Feed
  useEffect(() => {
    const fetchEvents = async () => {
      try {
        const symbolsParam = (stocks || []).slice(0, 10).map((s) => s.symbol).join(',');
        const res = await fetch(`/api/intelligence/feed?symbols=${encodeURIComponent(symbolsParam)}`);
        if (res.ok) {
          const data: MarketEvent[] = await res.json();
          if (Array.isArray(data)) {
            setIntelligenceEvents(data);
          }
        }
      } catch {
        // quiet fallback
      }
    };
    fetchEvents();
    const interval = setInterval(fetchEvents, 12000);
    return () => clearInterval(interval);
  }, [stocks]);

  // Fetch AI Commentary for Active Selected Symbol
  const fetchSymbolIntelligence = async (symbol: string) => {
    try {
      setIsSymbolIntelligenceLoading(true);
      const res = await fetch(`/api/intelligence/symbol/${encodeURIComponent(symbol)}`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data: AICommentary = await res.json();
        setSelectedSymbolIntelligence(data);
      }
    } catch {
      // quiet fallback
    } finally {
      setIsSymbolIntelligenceLoading(false);
    }
  };

  useEffect(() => {
    if (selectedSymbol) {
      fetchSymbolIntelligence(selectedSymbol);
    }
  }, [selectedSymbol]);

  // Connect to FastAPI WebSocket `/ws/ticks` Feed
  useEffect(() => {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsHost = window.location.host;
    const wsUrl = (import.meta as ImportMeta & { env: Record<string, string> }).env.VITE_APEX_WS_URL
      || `${wsProtocol}//${wsHost}/ws/ticks`;
    
    let ws: WebSocket | null = null;

    let retryTimer: number | undefined;
    let attempt = 0;
    let stopped = false;
    function retry() {
      if (stopped || retryTimer !== undefined) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        connect();
      }, Math.min(30000, 1000 * 2 ** Math.min(attempt++, 5)));
    }

    function connect() {
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        retry();
        return;
      }

      ws.onopen = () => {
        if (stopped) return;
        attempt = 0;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        if (stopped) return;
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'TICK' && payload.data) {
            const tick = payload.data;
            setLastTickTimeMs(Date.now());

            // 1. Ingest tick into client-side canonical store
            const canonical = canonicalQuoteStore.updateFromWS(tick);

            // 2. Update stock state if matched
            if (canonical && canonical.ltp !== null && canonical.ltp > 0) {
              const newPrice = canonical.ltp;
              setStocks((prev) =>
                (prev || []).map((s) => {
                  if (!s || !s.symbol) return s;
                  if (s.symbol === tick.symbol || s.symbol === tick.instrument_key) {
                    const prevClose = canonical.previous_close !== null && canonical.previous_close !== undefined && canonical.previous_close > 0
                      ? canonical.previous_close
                      : (canonical.change !== null && canonical.change !== undefined && canonical.change !== 0
                          ? Number((newPrice - canonical.change).toFixed(2))
                          : (s.prevClose || null));
                    const change = canonical.change !== null && canonical.change !== undefined
                      ? canonical.change
                      : (prevClose && prevClose > 0 ? Number((newPrice - prevClose).toFixed(2)) : 0);
                    const changePercent = canonical.change_percent !== null && canonical.change_percent !== undefined
                      ? canonical.change_percent
                      : (prevClose && prevClose > 0 ? Number((((newPrice - prevClose) / prevClose) * 100).toFixed(2)) : 0);
                    return {
                      ...s,
                      price: newPrice,
                      change: change,
                      changePercent: changePercent,
                      high: canonical.high ?? s.high ?? newPrice,
                      low: canonical.low ?? s.low ?? newPrice,
                      open: canonical.open ?? s.open ?? newPrice,
                      prevClose: prevClose ?? newPrice,
                      source: canonical.provider,
                      isLive: canonical.is_live,
                      providerTimestamp: canonical.provider_timestamp,
                      marketStatus: canonical.market_data_status,
                    };
                  }
                  return s;
                })
              );
            }
          }
        } catch {
          // ignore parse errors
        }
      };

      ws.onerror = () => { if (!stopped) setWsConnected(false); };

      ws.onclose = () => {
        if (stopped) return;
        setWsConnected(false);
        retry();
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      ws?.close();
    };
  }, []);

  // Refresh the committed portfolio, including automatic exits and account changes.
  useEffect(() => {
    const controller = new AbortController();
    setPaperPositions([]);
    setPaperBalance(0);
    paperRetryKeys.current.clear();
    async function refresh() {
      try {
        const response = await fetch('/api/paper/positions', {
          headers: getAuthHeaders(), signal: controller.signal,
        });
        if (!response.ok) return;
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (Array.isArray(data.positions)) setPaperPositions(data.positions);
        if (data.available_capital !== undefined) setPaperBalance(data.available_capital);
      } catch {
        // A transient disconnect leaves the last confirmed portfolio visible.
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [accessRevision]);

  // Sync Candlestick History and Positions PnL on Canonical Tick
  useEffect(() => {
    if (!selectedStock || !selectedStock.price) return;
    const currentPrice = selectedStock.price;

    // Enforce market hours: never synthesize out-of-session candles outside 09:15-15:30 IST
    const sessionInfo = getISTMarketSessionInfo(Date.now(), feedStatus?.mode === 'SIMULATED');
    if (sessionInfo.isSessionActive && (feedStatus?.is_live || feedStatus?.mode === 'SIMULATED')) {
      setCandles((prev) => {
        const currentCandles = prev[selectedSymbol];
        if (!currentCandles || currentCandles.length === 0) return prev;

        const lastCandle = currentCandles[currentCandles.length - 1];
        const nowSec = Math.floor(lastTickTimeMs / 1000);

        if (nowSec - lastCandle.time >= 300) {
          const newCandle: IndianCandle = {
            time: nowSec,
            open: currentPrice,
            high: currentPrice,
            low: currentPrice,
            close: currentPrice,
            volume: 0,
            volumeLakhs: 0,
            vwap: currentPrice,
            source: selectedStock.source || 'LIVE_TICK'
          };
          return {
            ...prev,
            [selectedSymbol]: [...currentCandles.slice(-199), newCandle],
          };
        } else {
          const updatedLast: IndianCandle = {
            ...lastCandle,
            high: Math.max(lastCandle.high, currentPrice),
            low: Math.min(lastCandle.low, currentPrice),
            close: currentPrice,
            vwap: selectedStock.vwap || lastCandle.vwap || currentPrice,
          };
          return {
            ...prev,
            [selectedSymbol]: [...currentCandles.slice(0, -1), updatedLast],
          };
        }
      });
    }

    setPaperPositions((prev) =>
      prev.map((pos) => {
        if (pos.symbol === selectedSymbol) {
          const priceDiff = pos.side === 'BUY' ? currentPrice - pos.entryPrice : pos.entryPrice - currentPrice;
          const unPnL = Number((priceDiff * pos.quantity).toFixed(2));
          const unPnLPct = Number(((priceDiff / pos.entryPrice) * 100).toFixed(2));
          return {
            ...pos,
            currentPrice: currentPrice,
            unrealizedPnL: unPnL,
            unrealizedPnLPercent: unPnLPct,
          };
        }
        return pos;
      })
    );
  }, [selectedStock?.price, selectedSymbol, lastTickTimeMs]);

  // Handlers for AI, Paper Trading & Command Palette
  const handleGenerateAIReport = async (symbol: string) => {
    setIsAILoading(true);
    setIsAIModalOpen(true);
    try {
      const targetStock = stocks.find((s) => s.symbol === symbol) || selectedStock;
      const res = await fetch(`/api/intelligence/symbol/${encodeURIComponent(targetStock.symbol)}`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        setAiReport({
          symbol: targetStock.symbol,
          name: data.company_name || targetStock.name,
          sector: data.sector || targetStock.sector,
          marketStance: data.market_regime || data.classification || 'Neutral Consolidation',
          confidence: Math.round((data.confidence || 0) * 100),
          niftyCorrel: data.macro_context || 'Market Baseline',
          fiiDiiSentiment: data.why_it_matters || 'Neutral Settlement',
          executiveSummary: data.what_changed || data.headline || 'Quantitative market structure analysis.',
          supportLevels: data.bearish_confirmation || [],
          resistanceLevels: data.bullish_confirmation || [],
          technicalMetrics: {
            rsi14: undefined,
            ema20: undefined,
            ema50: undefined,
            vwap: targetStock.vwap,
            pcrSignal: data.likely_drivers?.[0] || 'Neutral',
          },
          catalysts: data.likely_drivers || [data.headline],
          tacticalTradeSetup: {
            action: data.importance || 'MONITOR',
            entryZone: `₹${targetStock.price.toFixed(2)}`,
            target1: data.bullish_confirmation?.[0] || `₹${targetStock.high.toFixed(2)}`,
            target2: `₹${targetStock.high.toFixed(2)}`,
            stopLoss: data.bearish_confirmation?.[0] || `₹${targetStock.low.toFixed(2)}`,
            riskReward: '1 : 2.0',
          },
        });
      } else {
        const fallback = generateLocalIndianAIReport(targetStock);
        setAiReport(fallback);
      }
    } catch {
      const targetStock = stocks.find((s) => s.symbol === symbol) || selectedStock;
      const fallback = generateLocalIndianAIReport(targetStock);
      setAiReport(fallback);
    } finally {
      setIsAILoading(false);
    }
  };

  const handlePlacePaperOrder = async (order: {
    symbol: string;
    productType: 'CNC (Delivery)' | 'MIS (Intraday)';
    side: 'BUY' | 'SELL';
    quantity: number;
    targetPrice?: number;
    stopLoss?: number;
  }) => {
    const targetStock = stocks.find((s) => s.symbol === order.symbol) || selectedStock;
    const orderSignature = JSON.stringify(order);
    let retryKey = paperRetryKeys.current.get(orderSignature);
    if (!retryKey) {
      retryKey = crypto.randomUUID();
      paperRetryKeys.current.set(orderSignature, retryKey);
    }
    try {
      const res = await fetch('/api/paper/order', {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          symbol: targetStock.symbol,
          companyName: targetStock.name,
          productType: order.productType,
          side: order.side,
          quantity: order.quantity,
          price: targetStock.price,
          targetPrice: order.targetPrice,
          stopLoss: order.stopLoss,
          idempotency_key: retryKey,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'FILLED' && data.position) {
          paperRetryKeys.current.delete(orderSignature);
          setPaperPositions((prev) => [data.position, ...prev.filter((position) => position.id !== data.position.id)]);
          if (data.available_capital !== undefined) setPaperBalance(data.available_capital);
        } else if (data.status === 'REJECTED') {
          paperRetryKeys.current.delete(orderSignature);
          alert(`Order Rejected: ${data.reason}`);
        } else {
          alert(`Order Error: ${data.detail || data.reason || 'Unexpected order status'}`);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Failed to place paper order: ${errData.detail || 'Server returned HTTP ' + res.status}`);
      }
    } catch (err: any) {
      alert(`Network error placing paper order: ${err?.message || 'Connection failure'}`);
    }
  };

  const handleClosePaperPosition = async (id: string, closePrice?: number) => {
    const pos = paperPositions.find((p) => p.id === id);
    if (!pos) return;
    try {
      const res = await fetch(`/api/paper/close/${id}`, {
        method: 'POST',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ close_price: closePrice || pos.currentPrice }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.status === 'CLOSED' || data.status === 'PARTIALLY_CLOSED') {
          if (data.available_capital !== undefined) setPaperBalance(data.available_capital);
          setPaperPositions((prev) => data.status === 'PARTIALLY_CLOSED' && data.position
            ? prev.map((p) => p.id === id ? data.position : p)
            : prev.filter((p) => p.id !== id));
        } else {
          alert(`Failed to close position for ${pos.symbol}: ${data.reason || data.detail || 'Execution rejected'}`);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Failed to close position for ${pos.symbol}: ${errData.detail || 'Server returned HTTP ' + res.status}`);
      }
    } catch (err: any) {
      alert(`Network error closing position for ${pos.symbol}: ${err?.message || 'Connection failure'}`);
    }
  };

  const handleAddCustomStock = async (sym: string) => {
    const clean = sym.trim().toUpperCase();
    const fullSym = clean.endsWith('.NS') || clean.endsWith('.BO') ? clean : `${clean}.NS`;
    const exists = (stocks || []).find((s) => s.symbol === fullSym || s.symbol === clean);
    if (exists) {
      setSelectedSymbol(exists.symbol);
      return;
    }
    let quoteData: any = null;
    try {
      const res = await fetch(`/api/market/quote/${encodeURIComponent(fullSym)}`);
      if (res.ok) {
        quoteData = await res.json();
      }
    } catch {}

    const price = quoteData?.ltp || 1000.0;
    const prevClose = quoteData?.previous_close || price;
    const newStock: NSEStock = {
      symbol: fullSym,
      bseCode: quoteData?.bse_code || '000000',
      name: quoteData?.company_name || `${clean} Limited`,
      sector: quoteData?.sector || 'NSE Equities',
      price: price,
      change: quoteData?.change || 0,
      changePercent: quoteData?.change_percent || 0,
      open: quoteData?.open || price,
      high: quoteData?.high || price,
      low: quoteData?.low || price,
      prevClose: prevClose,
      volumeLakhs: quoteData?.volume ? Number((quoteData.volume / 100000).toFixed(2)) : 10.0,
      turnoverCr: 50.0,
      marketCapCr: 10000,
      peRatio: 20.0,
      pbRatio: 2.0,
      week52High: quoteData?.week_52_high || Number((price * 1.2).toFixed(2)),
      week52Low: quoteData?.week_52_low || Number((price * 0.8).toFixed(2)),
      vwap: quoteData?.vwap || price,
      upperCircuit: Number((prevClose * 1.1).toFixed(2)),
      lowerCircuit: Number((prevClose * 0.9).toFixed(2)),
      isNifty50: false,
      isFavorite: true,
      sparkline: [price, price, price, price, price, price, price],
    };
    setStocks((prev) => [newStock, ...(prev || [])]);
    setSelectedSymbol(fullSym);
  };

  const handleCommandPaletteAction = (action: string, payload?: any) => {
    if ((action === 'SELECT_STOCK' || action === 'SELECT_SYMBOL') && payload) {
      const sym = typeof payload === 'string' ? payload : (payload.symbol || selectedSymbol);
      handleAddCustomStock(sym);
      setActivePage('terminal');
    } else if (action === 'ANALYZE_STOCK' || action === 'AI_REPORT') {
      if (payload) {
        const sym = typeof payload === 'string' ? payload : payload.symbol;
        setSelectedSymbol(sym);
      }
      setActivePage('intelligence');
    } else if (action === 'OPEN_PAPER_TRADING' || action === 'PAPER_TRADE') {
      setActivePage('portfolio');
    } else if (action === 'RUN_BACKTEST') {
      setActivePage('backtest');
    } else if (action === 'OPEN_REPLAY') {
      setIsReplayOpen(true);
    } else if (action === 'OPEN_LEARN') {
      setActivePage('learn');
    }
  };

  // Typo-tolerant and fuzzy filtering
  const stripVowels = (s: string) => s.replace(/[aeiou\s\-_.]/g, '');

  const filteredStocks = (stocks || []).filter((s) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase().trim();
    const sym = (s.symbol || '').toLowerCase();
    const cleanSym = sym.replace('.ns', '').replace('.bo', '');
    const name = (s.name || '').toLowerCase();
    const sector = (s.sector || '').toLowerCase();

    if (sym.includes(q) || cleanSym.includes(q) || name.includes(q) || sector.includes(q)) return true;
    const qStripped = stripVowels(q);
    const symStripped = stripVowels(cleanSym);
    const nameStripped = stripVowels(name);
    if (qStripped.length >= 2 && (symStripped.includes(qStripped) || nameStripped.includes(qStripped) || qStripped.includes(symStripped))) return true;
    return false;
  });

  const pinnedSymbols = new Set(watchlist.toUpperCase().split(',').map((symbol) => symbol.trim()).filter(Boolean));
  const prioritizedStocks = [...filteredStocks].sort((a, b) => {
    const pinned = (symbol: string) => Number(pinnedSymbols.has(symbol) || pinnedSymbols.has(symbol.replace(/\.(NS|BO)$/, '')));
    return pinned(b.symbol) - pinned(a.symbol);
  });

  const indexQuotes: MarketQuote[] = (indices || []).map((idx) => toMarketQuote(idx, true));

  return (
    <div className="min-h-screen bg-[#0f1015] text-stone-100 flex flex-col font-sans selection:bg-amber-900 selection:text-amber-100">
      {/* 1. Top Live NSE/BSE Index Ticker Bar with Live Data Badge */}
      <IndexTickerBar
        indices={indexQuotes}
        feedStatus={feedStatus}
        onSelectIndex={() => {}}
        onOpenAudit={() => setIsPriceTraceOpen(true)}
      />

      {/* 2. Main Terminal Header */}
      <TerminalHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        fiiDiiFlow={fiiDiiData || INITIAL_FII_DII_FLOWS[0]}
        breadth={marketBreadthData || INITIAL_MARKET_BREADTH}
        onOpenAIIntelligence={() => setActivePage('intelligence')}
        onOpenPaperTrading={() => setActivePage('portfolio')}
        onOpenCloudDeploy={() => setActivePage('derivatives')}
        onOpenCommodities={() => {window.location.hash='commodities'}}
      />

      {/* 3. Navigation Workspaces Tab Bar */}
      <NavigationTabs
        activePage={activePage}
        onSelectPage={setActivePage}
        eventCount={intelligenceEvents.length}
        openPositionsCount={paperPositions.length}
      />

      {/* 4. Dynamic Modular Workspaces */}
      {activePage === 'terminal' && (
        <TradingTerminalPage
          stocks={prioritizedStocks}
          selectedStock={selectedStock}
          selectedSymbol={selectedSymbol}
          onSelectStock={(st) => setSelectedSymbol(st?.symbol || 'RELIANCE.NS')}
          onToggleFavorite={(sym) => setStocks((prev) => (prev || []).map((s) => s.symbol === sym ? { ...s, isFavorite: !s.isFavorite } : s))}
          onOpenAIForStock={(st) => {
            setSelectedSymbol(st?.symbol || selectedSymbol);
            setActivePage('intelligence');
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onAddCustomStock={handleAddCustomStock}
          candles={candles[selectedSymbol] || []}
          timeframe={timeframe}
          onTimeframeChange={setTimeframe}
          onQuickBuy={() => setIsPaperModalOpen(true)}
          onQuickSell={() => setIsPaperModalOpen(true)}
          provenanceStatus={
            !restHealthy || feedStatus?.status === 'DISCONNECTED'
              ? 'UNAVAILABLE'
              : feedStatus?.status === 'SIMULATED' || feedStatus?.mode === 'SIMULATED' || ['MOCK', 'DEV_MOCK'].includes(feedStatus?.active_provider || '')
              ? 'DEV_MOCK'
              : feedStatus?.status === 'CONNECTED' && feedStatus?.is_live
              ? 'AUTHENTIC_LIVE'
              : 'STALE'
          }
          providerName={feedStatus?.active_provider || 'UPSTOX'}
          marketStatus={!restHealthy || feedStatus?.status === 'DISCONNECTED' ? 'UNAVAILABLE' : (feedStatus?.mode || 'LIVE')}
        />
      )}

      {activePage === 'intelligence' && (
        <IntelligenceDeskPage
          narrative={marketNarrative}
          isNarrativeLoading={isNarrativeLoading}
          onRefreshNarrative={fetchMarketNarrative}
          events={intelligenceEvents}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={(sym) => setSelectedSymbol(sym)}
          selectedStock={selectedStock}
          commentary={selectedSymbolIntelligence}
          isCommentaryLoading={isSymbolIntelligenceLoading}
          onRefreshCommentary={() => fetchSymbolIntelligence(selectedSymbol)}
        />
      )}

      {activePage === 'derivatives' && (
        <DerivativesLabPage
          stocks={filteredStocks}
          selectedStock={selectedStock}
          onSelectStock={(st) => setSelectedSymbol(st?.symbol || 'RELIANCE.NS')}
          onToggleFavorite={(sym) => setStocks((prev) => (prev || []).map((s) => s.symbol === sym ? { ...s, isFavorite: !s.isFavorite } : s))}
          onOpenAIForStock={(st) => {
            setSelectedSymbol(st?.symbol || selectedSymbol);
            setActivePage('intelligence');
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onAddCustomStock={handleAddCustomStock}
          optionSummary={optionChainData || INITIAL_OPTION_CHAIN}
          onOpenPaperModal={() => setIsPaperModalOpen(true)}
        />
      )}

      {activePage === 'institutional' && (
        <InstitutionalDeskPage
          fiiDiiFlow={fiiDiiData || INITIAL_FII_DII_FLOWS[0]}
          breadth={marketBreadthData || INITIAL_MARKET_BREADTH}
          announcements={sebiAnnouncements.length > 0 ? sebiAnnouncements : INITIAL_SEBI_ANNOUNCEMENTS}
        />
      )}

      {activePage === 'portfolio' && (
        <PortfolioPage
          balance={paperBalance}
          positions={paperPositions}
          stocks={stocks}
          onOpenOrderModal={() => setIsPaperModalOpen(true)}
          onClosePosition={handleClosePaperPosition}
        />
      )}

      {activePage === 'backtest' && (
        <BacktestReplayPage
          stocks={stocks}
          selectedSymbol={selectedSymbol}
          onOpenReplayModal={() => setIsReplayOpen(true)}
        />
      )}

      {activePage === 'learn' && (
        <QuantLearnPage />
      )}

      {activePage === 'strategylab' && (
        <StrategyLabPage
          stocks={stocks}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={(sym) => setSelectedSymbol(sym)}
        />
      )}

      {activePage === 'fundamentals' && (
        <FundamentalResearchPage
          stocks={stocks}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={(sym) => setSelectedSymbol(sym)}
        />
      )}

      {activePage === 'researchfactory' && (
        <ResearchFactoryPage
          stocks={stocks}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={(sym) => setSelectedSymbol(sym)}
        />
      )}

      {activePage === 'commandcenter' && (
        <CommandCenterPage
          stocks={stocks}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={(sym) => setSelectedSymbol(sym)}
        />
      )}

      {activePage === 'signalcenter' && (
        <SignalCenterPage />
      )}

      {/* Data Health & Latency Bottom Status Bar */}
      <DataHealthBar
        provider={(feedStatus.active_provider as MarketProvenance) || 'UPSTOX'}
        status={
          !restHealthy || feedStatus.status === 'DISCONNECTED'
            ? 'DISCONNECTED'
            : feedStatus.status === 'SIMULATED' || feedStatus.mode === 'SIMULATED' || ['MOCK', 'DEV_MOCK'].includes(feedStatus.active_provider)
            ? 'SIMULATED'
            : 'LIVE'
        }
        wsConnected={wsConnected}
        restConnected={restHealthy}
        lastTickTimeMs={lastTickTimeMs}
        subscribedCount={stocks.length}
      />

      {/* Modals & Drawers */}
      <MarketIntelligenceModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        stock={selectedStock}
        report={aiReport}
        isLoading={isAILoading}
        onReScan={(sym) => handleGenerateAIReport(sym)}
      />

      {selectedStock && (
        <PaperTradingModal
          isOpen={isPaperModalOpen}
          onClose={() => setIsPaperModalOpen(false)}
          stock={selectedStock}
          availableBalance={paperBalance}
          positions={paperPositions}
          onPlacePaperOrder={handlePlacePaperOrder}
          onClosePosition={handleClosePaperPosition}
        />
      )}

      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        stocks={stocks}
        onExecuteAction={handleCommandPaletteAction}
      />

      <AICopilotDrawer
        isOpen={isCopilotOpen}
        onClose={() => setIsCopilotOpen(false)}
        selectedSymbol={selectedSymbol}
      />

      <ApexLearnSection
        isOpen={isLearnOpen}
        onClose={() => setIsLearnOpen(false)}
      />

      <MarketReplayModal
        isOpen={isReplayOpen}
        onClose={() => setIsReplayOpen(false)}
        symbol={selectedSymbol}
      />

      <PriceTracePanel
        isOpen={isPriceTraceOpen}
        onClose={() => setIsPriceTraceOpen(false)}
        symbol={selectedSymbol}
      />
    </div>
  );
}
