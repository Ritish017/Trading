/**
 * ============================================================================
 * Crypto Labs - Dashboard Zustand Store (Milestone 4 Updated)
 * ============================================================================
 */

import { create } from 'zustand';
import type {
  OHLCV,
  MarketTicker,
  LiquidityPool,
  OrderBook,
  RecentTrade,
  Timeframe,
  SupportedChain,
  ConnectionState,
} from '../types/market';
import type {
  CouncilAssessmentRecord,
  ConsultationMessage,
  ActionDirective,
} from '../types/council';
import { runCouncilDebate, consultCouncil, type CouncilDebate } from '../services/CouncilEngine';

const THROTTLE_MS = 3000;
const SIGNIFICANT_PRICE_DELTA_PCT = 0.75;
const MAX_HISTORY_ENTRIES = 30;

function shouldReevaluateCouncil(
  lastTime: number,
  lastPrice: number,
  currentPrice: number,
  currentTime: number
): boolean {
  if (lastTime === 0 || lastPrice === 0) return true;
  const priceShiftPct = Math.abs((currentPrice - lastPrice) / lastPrice) * 100;
  if (priceShiftPct >= SIGNIFICANT_PRICE_DELTA_PCT) return true;
  if (currentTime - lastTime >= THROTTLE_MS) return true;
  return false;
}

function createHistoryEntry(
  debate: CouncilDebate,
  timeframe: Timeframe,
  price: number
): CouncilAssessmentRecord {
  return {
    id: `${debate.symbol}-${debate.timestamp}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: debate.timestamp,
    symbol: debate.symbol,
    timeframe,
    price,
    outcome: (debate.unifiedRecommendation as any).outcome || 'STRATEGIC_HEDGE',
    action: debate.unifiedRecommendation.action as ActionDirective,
    confidence: debate.unifiedRecommendation.confidence,
    riskScore: debate.alfredAssessment.riskScore,
    momentumVector: 100 - debate.jarvisAssessment.riskScore,
    alfredStance: debate.alfredAssessment.stance,
    jarvisStance: debate.jarvisAssessment.stance,
    alfredHeadline: debate.alfredAssessment.headline,
    jarvisHeadline: debate.jarvisAssessment.headline,
    summary: debate.unifiedRecommendation.councilNote,
  };
}

export interface DashboardState {
  activeSymbol: string;
  activeTimeframe: Timeframe;
  activeChain: SupportedChain;
  activeTab: 'terminal' | 'indicators' | 'council';
  connectionState: ConnectionState;

  // Indicators toggles
  showRSI: boolean;
  showMACD: boolean;
  showBB: boolean;
  showVWAP: boolean;

  // Real-time market state
  tickers: Record<string, MarketTicker>;
  candles: OHLCV[];
  orderBook: OrderBook | null;
  recentTrades: RecentTrade[];
  pools: LiquidityPool[];
  councilDebate: CouncilDebate | null;
  isDebating: boolean;

  // Milestone 4 Council State
  councilHistory: CouncilAssessmentRecord[];
  activePerspective: 'all' | 'alfred' | 'jarvis';
  isConsultationOpen: boolean;
  consultationMessages: ConsultationMessage[];
  isConsulting: boolean;
  lastCouncilEvalTime: number;
  lastCouncilEvalPrice: number;

  // Actions
  setActiveSymbol: (symbol: string) => void;
  setActiveTimeframe: (tf: Timeframe) => void;
  setActiveChain: (chain: SupportedChain) => void;
  setActiveTab: (tab: 'terminal' | 'indicators' | 'council') => void;
  setActivePerspective: (perspective: 'all' | 'alfred' | 'jarvis') => void;
  setConsultationOpen: (open: boolean) => void;
  toggleIndicator: (indicator: 'showRSI' | 'showMACD' | 'showBB' | 'showVWAP') => void;
  setCandles: (candles: OHLCV[]) => void;
  updateTicker: (ticker: MarketTicker) => void;
  updateCandle: (candle: OHLCV) => void;
  setOrderBook: (ob: OrderBook) => void;
  setRecentTrades: (trades: RecentTrade[]) => void;
  setPools: (pools: LiquidityPool[]) => void;
  setConnectionState: (state: ConnectionState) => void;
  triggerCouncilDebate: () => void;
  askCouncil: (query: string) => Promise<void>;
  clearCouncilHistory: () => void;
  clearConsultation: () => void;
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  activeSymbol: 'BTC/USDT',
  activeTimeframe: '1h',
  activeChain: 'ethereum',
  activeTab: 'terminal',
  connectionState: 'OFFLINE_SIMULATION',

  showRSI: true,
  showMACD: true,
  showBB: true,
  showVWAP: true,

  tickers: {},
  candles: [],
  orderBook: null,
  recentTrades: [],
  pools: [],
  councilDebate: null,
  isDebating: false,

  councilHistory: [],
  activePerspective: 'all',
  isConsultationOpen: false,
  consultationMessages: [
    {
      id: 'init-1',
      sender: 'alfred',
      speakerName: 'Alfred Pennyworth',
      text: 'Master Ritish, capital preservation remains our cardinal rule. What strategic dilemma shall we examine?',
      timestamp: '12:00',
    },
    {
      id: 'init-2',
      sender: 'jarvis',
      speakerName: 'J.A.R.V.I.S.',
      text: 'Telemetry channels are online, Sir. Indicators and live order book spreads are ready for algorithmic stress-testing.',
      timestamp: '12:00',
    },
  ],
  isConsulting: false,
  lastCouncilEvalTime: 0,
  lastCouncilEvalPrice: 0,

  setActiveSymbol: (symbol: string) => {
    set({ activeSymbol: symbol });
    const state = get();
    if (state.candles.length > 0) {
      const debate = runCouncilDebate({
        symbol,
        ticker: state.tickers[symbol],
        candles: state.candles,
        pools: state.pools,
      });
      const price = state.candles[state.candles.length - 1].close;
      const historyEntry = createHistoryEntry(debate, state.activeTimeframe, price);
      set({
        councilDebate: debate,
        lastCouncilEvalTime: Date.now(),
        lastCouncilEvalPrice: price,
        councilHistory: [...state.councilHistory, historyEntry].slice(-MAX_HISTORY_ENTRIES),
      });
    }
  },

  setActiveTimeframe: (tf: Timeframe) => {
    set({ activeTimeframe: tf });
    const state = get();
    if (state.candles.length > 0) {
      const debate = runCouncilDebate({
        symbol: state.activeSymbol,
        ticker: state.tickers[state.activeSymbol],
        candles: state.candles,
        pools: state.pools,
      });
      const price = state.candles[state.candles.length - 1].close;
      const historyEntry = createHistoryEntry(debate, tf, price);
      set({
        councilDebate: debate,
        lastCouncilEvalTime: Date.now(),
        lastCouncilEvalPrice: price,
        councilHistory: [...state.councilHistory, historyEntry].slice(-MAX_HISTORY_ENTRIES),
      });
    }
  },

  setActiveChain: (chain: SupportedChain) => set({ activeChain: chain }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setActivePerspective: (perspective) => set({ activePerspective: perspective }),
  setConsultationOpen: (open) => set({ isConsultationOpen: open }),

  toggleIndicator: (ind) => set((s) => ({ [ind]: !s[ind] })),

  setCandles: (candles: OHLCV[]) => {
    set({ candles });
    const state = get();
    const debate = runCouncilDebate({
      symbol: state.activeSymbol,
      ticker: state.tickers[state.activeSymbol],
      candles,
      pools: state.pools,
    });
    const price = candles.length > 0 ? candles[candles.length - 1].close : 0;
    const historyEntry = createHistoryEntry(debate, state.activeTimeframe, price);
    set({
      councilDebate: debate,
      lastCouncilEvalTime: Date.now(),
      lastCouncilEvalPrice: price,
      councilHistory: [...state.councilHistory, historyEntry].slice(-MAX_HISTORY_ENTRIES),
    });
  },

  updateTicker: (ticker: MarketTicker) => {
    set((s) => ({
      tickers: { ...s.tickers, [ticker.symbol]: ticker },
    }));
  },

  updateCandle: (candle: OHLCV) => {
    set((s) => {
      const existing = [...s.candles];
      if (existing.length === 0) return { candles: [candle] };

      const lastIdx = existing.length - 1;
      if (existing[lastIdx].time === candle.time) {
        existing[lastIdx] = candle;
      } else if (candle.time > existing[lastIdx].time) {
        existing.push(candle);
      }
      return { candles: existing };
    });

    // Throttled / Significant-shift council evaluation
    const state = get();
    const now = Date.now();
    if (shouldReevaluateCouncil(state.lastCouncilEvalTime, state.lastCouncilEvalPrice, candle.close, now)) {
      const debate = runCouncilDebate({
        symbol: state.activeSymbol,
        ticker: state.tickers[state.activeSymbol],
        candles: state.candles,
        pools: state.pools,
      });
      const historyEntry = createHistoryEntry(debate, state.activeTimeframe, candle.close);
      set({
        councilDebate: debate,
        lastCouncilEvalTime: now,
        lastCouncilEvalPrice: candle.close,
        councilHistory: [...state.councilHistory, historyEntry].slice(-MAX_HISTORY_ENTRIES),
      });
    }
  },

  setOrderBook: (orderBook: OrderBook) => set({ orderBook }),
  setRecentTrades: (recentTrades: RecentTrade[]) => set({ recentTrades }),
  setPools: (pools: LiquidityPool[]) => set({ pools }),
  setConnectionState: (connectionState: ConnectionState) => set({ connectionState }),

  triggerCouncilDebate: () => {
    set({ isDebating: true });
    const state = get();
    setTimeout(() => {
      const debate = runCouncilDebate({
        symbol: state.activeSymbol,
        ticker: state.tickers[state.activeSymbol],
        candles: state.candles,
        pools: state.pools,
      });
      const price = state.candles.length > 0 ? state.candles[state.candles.length - 1].close : 0;
      const historyEntry = createHistoryEntry(debate, state.activeTimeframe, price);
      set({
        councilDebate: debate,
        isDebating: false,
        lastCouncilEvalTime: Date.now(),
        lastCouncilEvalPrice: price,
        councilHistory: [...state.councilHistory, historyEntry].slice(-MAX_HISTORY_ENTRIES),
      });
    }, 400);
  },

  askCouncil: async (query: string) => {
    const text = query.trim();
    if (!text) return;

    const state = get();
    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const userMsg: ConsultationMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      speakerName: 'Master Ritish',
      text,
      timestamp: nowStr,
      tokenContext: state.activeSymbol,
    };

    set({
      consultationMessages: [...state.consultationMessages, userMsg],
      isConsulting: true,
    });

    const response = consultCouncil(
      text,
      {
        symbol: state.activeSymbol,
        ticker: state.tickers[state.activeSymbol],
        candles: state.candles,
        pools: state.pools,
      },
      state.councilDebate
    );

    const alfredMsg: ConsultationMessage = {
      id: `alfred-${Date.now()}`,
      sender: 'alfred',
      speakerName: 'Alfred Pennyworth',
      text: response.alfredReply,
      timestamp: response.timestamp,
    };

    const jarvisMsg: ConsultationMessage = {
      id: `jarvis-${Date.now() + 1}`,
      sender: 'jarvis',
      speakerName: 'J.A.R.V.I.S.',
      text: response.jarvisReply,
      timestamp: response.timestamp,
    };

    const consensusMsg: ConsultationMessage = {
      id: `consensus-${Date.now() + 2}`,
      sender: 'consensus',
      speakerName: 'Council Synthesis',
      text: `Council consensus directive on "${text}": ${response.suggestedAction}. Ratification pending Master Ritish's final command.`,
      timestamp: response.timestamp,
      directive: response.suggestedAction,
    };

    set((s) => ({
      consultationMessages: [...s.consultationMessages, alfredMsg, jarvisMsg, consensusMsg],
      isConsulting: false,
    }));
  },

  clearCouncilHistory: () => set({ councilHistory: [] }),
  clearConsultation: () => set({ consultationMessages: [] }),
}));
