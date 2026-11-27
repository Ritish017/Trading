# Project: Crypto Labs & Intelligence Dashboard

## Architecture
The Crypto Labs & Intelligence Dashboard is a high-performance, institutional-grade cryptocurrency analytics and market monitoring platform with an embedded Dual Executive Council advisory system (Alfred Pennyworth & J.A.R.V.I.S.).

```
┌────────────────────────────────────────────────────────────────────────┐
│                        Dashboard UI (React 18 + TS)                    │
│ ┌───────────────────────────┬────────────────────────────────────────┐ │
│ │  Top Ticker Tape          │ Network Status & Circuit Breaker Badge │ │
│ ├───────────────────────────┴────────────────────────────────────────┤ │
│ │  Watchlist & Sparklines   │  Lightweight Charts (Candles + Vol)    │ │
│ │  (ETH, SOL, BASE, BSC...) │  + Technical Subpanes (RSI, MACD)      │ │
│ ├───────────────────────────┼────────────────────────────────────────┤ │
│ │  Order Book / Trades      │  Dual Executive Council Panel          │ │
│ │  & Pool Liquidity Card    │  (Alfred Pennyworth + J.A.R.V.I.S.)    │ │
│ └───────────────────────────┴────────────────────────────────────────┘ │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
           ┌─────────────────────────┴────────────────────────┐
           ▼                                                  ▼
┌─────────────────────────────┐            ┌─────────────────────────────┐
│  Market Data Engine         │            │  Analytics & Math Engine    │
│  - WebSocketManager         │            │  - RSI (Welles Wilder RMA)  │
│    (Binance/Bybit Live WS)  │            │  - MACD (12, 26, 9)         │
│  - DEX REST Adapters        │            │  - Bollinger Bands (20, 2)  │
│    (DexScreener, DexPaprika)│            │  - VWAP (Session-anchored)  │
│  - Circuit Breaker Failover │            │  - Reference Test Vectors   │
│  - Offline GBM Simulator    │            └─────────────────────────────┘
└──────────────┬──────────────┘                           │
               │                                          ▼
               │                           ┌─────────────────────────────┐
               │                           │  Council Commentary Engine  │
               │                           │  - Alfred: Risk Deficit     │
               │                           │  - JARVIS: Momentum Vector  │
               │                           │  - Unified Council Directive│
               │                           └─────────────────────────────┘
               ▼
┌───────────────────────────────────────────┐
│  BFF / Production Server (Node.js)        │
│  - HTTP 200 Static Asset Server           │
│  - DexPaprika & External API CORS Proxy   │
│  - In-Memory TTL Cache (15s)              │
│  - Health Check Endpoint (/api/health)    │
└───────────────────────────────────────────┘
```

## Feature Inventory
Every feature identified during the Phase 0 Survey is inventoried below and mapped to a specific implementation milestone:

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | SC-01 | React 18/19 + Vite + TypeScript + Tailwind CSS project scaffolding with strict tsconfig | M1 | Survey 1 |
| 2 | IN-01 | Relative Strength Index (RSI 14) with Welles Wilder RMA smoothing & zero-gain/loss guards | M1 | Survey 3 |
| 3 | IN-02 | MACD Indicator (12 EMA, 26 EMA, 9 EMA Signal Line, MACD Histogram) with index 33 seed | M1 | Survey 3 |
| 4 | IN-03 | Bollinger Bands (20-period SMA, 2 Population Standard Deviations, %B and Bandwidth) | M1 | Survey 3 |
| 5 | IN-04 | Volume Weighted Average Price (VWAP) anchored to 00:00:00 UTC with zero-volume fallback | M1 | Survey 3 |
| 6 | IN-05 | Unit test suite verifying mathematical accuracy against verified 35-candle reference dataset | M1 | Survey 3 |
| 7 | MD-01 | Unified Domain Schemas (NormalizedToken, NormalizedPool, NormalizedOHLCV, NormalizedTrade) | M2 | Survey 2 |
| 8 | MD-02 | Real-time WebSocket Streaming Engine (Binance & Bybit feeds, auto-reconnect, exponential backoff) | M2 | Survey 2 |
| 9 | MD-03 | Multi-chain DEX REST Adapters (DexScreener, DexPaprika, DefiLlama, GeckoTerminal) | M2 | Survey 2 |
| 10 | MD-04 | 4-Tier Graceful Degradation Circuit Breaker with active connection state tracking | M2 | Survey 2 |
| 11 | MD-05 | High-Fidelity Synthetic Market Data Simulator (GBM + Ornstein-Uhlenbeck) for offline resilience | M2 | Survey 2 |
| 12 | CH-01 | TradingView Lightweight Charts canvas integration with 60 FPS hardware acceleration | M3 | Survey 1 |
| 13 | CH-02 | Interactive Timeframe Selector (1m, 5m, 15m, 1h, 4h, 1d) with automatic candle resolution | M3 | Survey 1 |
| 14 | CH-03 | Volume Histogram overlay on secondary price scale | M3 | Survey 1 |
| 15 | CH-04 | Overlay indicators on main chart: Bollinger Bands & VWAP | M3 | Survey 1 |
| 16 | CH-05 | Synchronized Sub-Panes for RSI(14) oscillator and MACD(12,26,9) histogram | M3 | Survey 1 |
| 17 | CH-06 | Interactive Crosshair HUD displaying Open, High, Low, Close, Volume, and indicator values | M3 | Survey 1 |
| 18 | CO-01 | Alfred Pennyworth Advisory Persona (Master Ritish, risk governance, macro capital protection) | M4 | Survey 1 |
| 19 | CO-02 | J.A.R.V.I.S. Advisory Persona (Sir, algorithmic momentum, technical telemetry, rapid execution) | M4 | Survey 1 |
| 20 | CO-03 | Dynamic Council Commentary Engine generating contextual assessments from active telemetry | M4 | Survey 1 |
| 21 | CO-04 | Dual Executive Council UI panel with interactive perspective switching & unified directive badge | M4 | Survey 1 |
| 22 | UI-01 | Bloomberg Terminal Dark Aesthetic layout with responsive 4-column desktop grid & mobile tabs | M5 | Survey 1 |
| 23 | UI-02 | Multi-Chain Watchlist with live price updates, 24h change flashes, and SVG sparklines | M5 | Survey 1 |
| 24 | UI-03 | Real-Time Ticker Tape with continuous horizontal streaming across major tokens | M5 | Survey 1 |
| 25 | UI-04 | Order Book Depth Ladder & Recent Trades stream with whale transaction flags | M5 | Survey 1 |
| 26 | UI-05 | Pool Liquidity Microstructure card displaying TVL, 24h volume, fee tier, and contract address | M5 | Survey 1 |
| 27 | SR-01 | Production Node.js BFF Server serving static dashboard build & proxying CORS-restricted APIs | M5 | Survey 2 |
| 28 | SR-02 | Server Health Check endpoint (/api/health) responding with status 200 and system uptime | M5 | Survey 2 |
| 29 | TE-01 | Opaque-box E2E test suite (Tiers 1-4) verifying end-to-end user workflows and data streams | M6 | Survey 3 |
| 30 | TE-02 | Adversarial Coverage Hardening (Tier 5) verifying edge cases, network faults, and boundaries | M6 | Survey 3 |
| 31 | TE-03 | Automated Verification Script (scripts/verify-all.mjs) enforcing 100% build & test pass | M6 | Survey 3 |

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | M1: Project Scaffolding & Technical Indicators Engine | Project setup (Vite, TS, Tailwind), Domain types, RSI, MACD, Bollinger Bands, VWAP implementations and reference unit tests (SC-01, IN-01, IN-02, IN-03, IN-04, IN-05) | none | DONE |
| 2 | M2: Market Data Aggregation & Streaming Engine | WebSocket stream manager, DEX REST adapters, circuit breaker failover, synthetic offline simulator (MD-01, MD-02, MD-03, MD-04, MD-05) | M1 (types) | DONE |
| 3 | M3: Interactive Technical Charting Canvas & Overlays | Lightweight Charts integration, timeframe switching, volume overlays, Bollinger Bands/VWAP overlays, synchronized RSI/MACD subpanes, crosshair HUD (CH-01, CH-02, CH-03, CH-04, CH-05, CH-06) | M1, M2 | DONE |
| 4 | M4: Dual Executive Council Advisory Engine & UI | Alfred Pennyworth & J.A.R.V.I.S. algorithmic commentary engine, consensus matrix, interactive council UI panel, dynamic telemetry briefing (CO-01, CO-02, CO-03, CO-04) | M1, M2 | PLANNED |
| 5 | M5: Terminal Dashboard Shell, Market Microstructure & Production Server | Bloomberg layout, Watchlist, Ticker Tape, Order Book, Pool card, Node.js production BFF server with CORS proxy & health endpoint (UI-01, UI-02, UI-03, UI-04, UI-05, SR-01, SR-02) | M1, M2, M3, M4 | PLANNED |
| 6 | M6: Final Milestone — 100% E2E Test Suite & Adversarial Hardening | Phase 1: Pass 100% E2E tests (Tiers 1-4). Phase 2: Tier 5 adversarial stress testing, automated CLI verification runner (TE-01, TE-02, TE-03) | M5, TEST_READY.md | PLANNED |

## Parallel Track: E2E Testing Track
- **Owner**: `teamwork_orchestrator` (E2E Testing Orchestrator)
- **Scope**: Requirement-driven, opaque-box test suite (Tiers 1-4) derived strictly from `ORIGINAL_REQUEST.md`.
- **Output**: Generates `TEST_INFRA.md` and publishes `TEST_READY.md`.

## Interface Contracts

### 1. Types & Indicators (`src/types/market.ts` & `src/analytics/indicators.ts`)
```typescript
export interface OHLCV {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface RSIResult {
  time: number;
  value: number; // 0 - 100
}

export interface MACDResult {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
}

export interface BollingerBandsResult {
  time: number;
  upper: number;
  middle: number;
  lower: number;
  bandwidth: number;
  percentB: number;
}

export interface VWAPResult {
  time: number;
  value: number;
}

export function calculateRSI(data: OHLCV[], period?: number): RSIResult[];
export function calculateMACD(data: OHLCV[], fast?: number, slow?: number, signal?: number): MACDResult[];
export function calculateBollingerBands(data: OHLCV[], period?: number, stdDevMultiplier?: number): BollingerBandsResult[];
export function calculateVWAP(data: OHLCV[]): VWAPResult[];
```

### 2. Market Data Engine (`src/services/marketData.ts`)
```typescript
export interface MarketTicker {
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  timestamp: number;
}

export interface LiquidityPool {
  id: string;
  chain: string; // 'ethereum' | 'solana' | 'base' | 'arbitrum' | 'bsc' | 'polygon'
  dex: string;
  name: string;
  baseToken: string;
  quoteToken: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24h: number;
  feeTier?: number;
}

export type ConnectionState = 'LIVE_WEBSOCKET' | 'REST_POLLING' | 'DEGRADED_FALLBACK' | 'OFFLINE_SIMULATION';

export interface MarketDataService {
  subscribeTicker(symbol: string, callback: (ticker: MarketTicker) => void): () => void;
  subscribeCandles(symbol: string, interval: string, callback: (candle: OHLCV) => void): () => void;
  fetchHistoricalCandles(symbol: string, interval: string, limit?: number): Promise<OHLCV[]>;
  fetchTopPools(chain?: string): Promise<LiquidityPool[]>;
  getConnectionState(): ConnectionState;
}
```

### 3. Dual Executive Council (`src/council/engine.ts`)
```typescript
export type CouncilDirective = 'FORTIFIED CAUTION' | 'TACTICAL ACCELERATION' | 'DISCIPLINED ACCUMULATION' | 'SYSTEM DEFENSE';

export interface CouncilAssessment {
  timestamp: number;
  tokenSymbol: string;
  currentPrice: number;
  alfred: {
    speaker: 'Alfred Pennyworth';
    salutation: 'Master Ritish';
    riskDeficitScore: number; // 0 (safe) - 100 (critical risk)
    commentary: string;
    keyConcern: string;
    actionAdvice: string;
  };
  jarvis: {
    speaker: 'J.A.R.V.I.S.';
    salutation: 'Sir';
    momentumVector: number; // -100 (strong bear) to +100 (strong bull)
    commentary: string;
    technicalCatalyst: string;
    executionPlan: string;
  };
  consensus: {
    directive: CouncilDirective;
    confidence: number; // 0 - 100%
    summary: string;
  };
}

export function generateCouncilBriefing(
  ticker: MarketTicker,
  latestCandle: OHLCV,
  rsi: number,
  macd: MACDResult,
  bb: BollingerBandsResult,
  liquidityUsd: number
): CouncilAssessment;
```

## Code Layout
```
crypto-labs-dashboard/
├── .agents/                      # Teamwork agent metadata & reports
├── package.json                  # Dependencies & execution scripts
├── tsconfig.json                 # Strict TypeScript configuration
├── tsconfig.node.json            # Node TS configuration
├── vite.config.ts                # Vite config with API proxies
├── tailwind.config.js            # Tailwind theme tokens & cyberpunk dark palette
├── postcss.config.js             # PostCSS configuration
├── server.js                     # Production Node.js BFF proxy & static asset server
├── scripts/
│   ├── verify-all.mjs            # 100% test & build automated CLI verification runner
│   └── test-service-health.mjs   # HTTP 200 & health check verifier
├── src/
│   ├── main.tsx                  # React DOM entrypoint
│   ├── App.tsx                   # Bloomberg Terminal Shell & Master Layout
│   ├── index.css                 # Global CSS & dark terminal tokens
│   ├── types/
│   │   ├── market.ts             # Domain models (OHLCV, Ticker, Pool, Trade, OrderBook)
│   │   └── council.ts            # Executive Council personas & directive types
│   ├── analytics/
│   │   ├── indicators.ts         # Math implementations (RSI, MACD, Bollinger Bands, VWAP)
│   │   └── indicators.test.ts    # Mathematical verification test suite against reference dataset
│   ├── services/
│   │   ├── marketData.ts         # Market data aggregation & orchestrator service
│   │   ├── websocketManager.ts   # Binance & Bybit WebSocket streaming engine
│   │   ├── restAdapters.ts       # DexScreener, DexPaprika, DefiLlama adapters
│   │   ├── circuitBreaker.ts     # Multi-tier degradation & fallback manager
│   │   ├── marketSimulator.ts    # High-fidelity offline synthetic market data generator
│   │   └── marketData.test.ts    # Resilience, parsing & fallback unit tests
│   ├── council/
│   │   ├── engine.ts             # Algorithmic commentary & consensus generation engine
│   │   ├── personas.ts           # Alfred Pennyworth & J.A.R.V.I.S. linguistic templates
│   │   └── council.test.ts       # Council commentary logic & persona tests
│   └── components/
│       ├── header/
│       │   ├── TopTickerTape.tsx # Continuous multi-chain live price streamer
│       │   └── Header.tsx        # Title, connection badge & quick network selector
│       ├── chart/
│       │   ├── LightweightChart.tsx # 60 FPS Candlestick + Volume + BB/VWAP overlays
│       │   ├── ChartToolbar.tsx  # Timeframe selector & indicator toggles
│       │   └── IndicatorPanes.tsx# Synchronized RSI & MACD oscillator sub-canvases
│       ├── council/
│       │   ├── CouncilPanel.tsx  # Alfred & J.A.R.V.I.S. dual perspective cards
│       │   └── DirectiveBadge.tsx# Unified council directive badge
│       ├── watchlist/
│       │   ├── Watchlist.tsx     # Searchable multi-chain token list with sparklines
│       │   └── Sparkline.tsx     # SVG mini price trend component
│       ├── market/
│       │   ├── OrderBook.tsx     # Real-time bid/ask depth ladder
│       │   ├── RecentTrades.tsx  # Live trade stream with whale identification
│       │   └── PoolCard.tsx      # DEX pool liquidity, volume, fee tier card
│       └── layout/
│           └── BloombergGrid.tsx # High-density responsive trading terminal layout
└── tests/
    ├── e2e/                      # Opaque-box E2E test suites (Tiers 1-4)
    │   ├── tier1_features.test.ts
    │   ├── tier2_boundaries.test.ts
    │   ├── tier3_pairwise.test.ts
    │   └── tier4_workloads.test.ts
    └── adversarial/              # Tier 5 Adversarial hardening tests
        └── coverage_hardening.test.ts
```
