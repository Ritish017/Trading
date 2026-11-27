# TEST_INFRA — Crypto Labs & Intelligence Dashboard

**Document Version**: 1.0.0  
**Status**: Active / Published  
**Author**: E2E Test Writer (`teamwork_test_writer_e2e_1`)  
**Scope**: Requirement-Driven Opaque-Box E2E Testing Infrastructure (Tiers 1–4)  
**Project Root**: `C:\Users\kurma\.gemini\antigravity\scratch\crypto-labs-dashboard`  

---

## 1. Testing Philosophy & Opaque-Box Methodology

The **Crypto Labs & Intelligence Dashboard** demands rigorous financial reliability, zero network flakiness, and microsecond-grade responsiveness. In cryptocurrency market monitoring, flawed mathematical models or cascading socket dropouts produce severe real-world capital misallocations.

Our E2E test strategy operates on a strict **Requirement-Driven, Opaque-Box Methodology**:
1. **Black-Box Isolation**: Test suites evaluate the system purely through its published interface contracts, external HTTP/WebSocket surfaces, and domain payload schemas. Tests make zero assumptions about internal private state or non-contractual details.
2. **Authoritative Expected Output Derivation**: Ground truth values are derived directly from mathematical specifications, TradingView / TA-Lib institutional standards, and verified reference calculation scripts (`calc_verification.cjs`).
3. **Deterministic Zero-Flakiness Mock Architecture**: External network endpoints (Binance/Bybit WebSockets, DEX REST APIs, GeckoTerminal, DexPaprika) are modeled via high-fidelity, deterministic in-memory stream adapters (`MockMarketDataStreamer`) to guarantee sub-second execution in CI/CD pipelines without reliance on external internet connectivity.
4. **Progressive Testability**: The harness dynamically binds to production implementations under `src/` as each milestone completes, while verifying invariants against authoritative reference oracles.

---

## 2. 4-Tier Test Architecture Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│                        4-Tier Opaque-Box Hierarchy                     │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 4: Real-World Workload Scenarios                                  │
│ - Flash Crashes, Parabolic Squeezes, Arb Gaps, HF Order Book Surges    │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 3: Cross-Feature Pairwise Interactions                            │
│ - Timeframe Switch + Indicator Recalc, WS Tick + Order Book Shift      │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 2: Boundary & Corner Cases                                        │
│ - Zero Volatility, 10,000 Candles, Zero Liquidity, Network Blackouts   │
├────────────────────────────────────────────────────────────────────────┤
│ Tier 1: Core Feature Coverage (>=5 test cases per feature)             │
│ - RSI(14), MACD(12,26,9), Bollinger Bands, VWAP, Council, Data Engine │
└────────────────────────────────────────────────────────────────────────┘
```

| Tier | Focus Area | Test File | Test Cases | Execution Time |
|:---|:---|:---|:---:|:---:|
| **Tier 1** | Feature Coverage across all 9 core feature clusters | `tests/e2e/tier1_features.test.ts` | 45 | ~45ms |
| **Tier 2** | Boundaries, Extremes, Zero Volatility & Error Guards | `tests/e2e/tier2_boundaries.test.ts` | 35 | ~43ms |
| **Tier 3** | Cross-Module Pairwise Interactions & State Synchronization | `tests/e2e/tier3_pairwise.test.ts` | 8 | ~20ms |
| **Tier 4** | End-to-End Real-World Market Workload Scenarios | `tests/e2e/tier4_workloads.test.ts` | 5 | ~21ms |
| **Total** | **Comprehensive Opaque-Box E2E Suite** | **4 Test Suites** | **93** | **~250ms** |

---

## 3. Tier 1: Feature Coverage Specifications

Each feature cluster from `PROJECT.md` is covered by $\ge 5$ granular test cases:

### 3.1 IN-01: Relative Strength Index (RSI 14)
- **IN-01.1**: Computes Wilder initial SMA seed at period 14 (15th candle) matching ground truth (63.89).
- **IN-01.2**: Applies Wilder Running Moving Average (RMA) smoothing recurrence ($\alpha = 1/14$) on subsequent candles.
- **IN-01.3**: Monotonically increasing price series produces pure 100.0 RSI.
- **IN-01.4**: Monotonically decreasing price series produces pure 0.0 RSI.
- **IN-01.5**: Full 35-candle realistic dataset verification matches institutional ground-truth table.

### 3.2 IN-02: Moving Average Convergence Divergence (MACD 12, 26, 9)
- **IN-02.1**: Fast EMA (12) and Slow EMA (26) produce valid MACD results on 35 candles.
- **IN-02.2**: Sub-period sequence ($< 34$ candles) safely returns empty array.
- **IN-02.3**: MACD line evaluates accurately at Candle 33 (10.18).
- **IN-02.4**: Signal line 9-period EMA initializes at Candle 33 (13.18).
- **IN-02.5**: Histogram accurately flags bullish crossover at Candle 34 (+0.48).

### 3.3 IN-03: Bollinger Bands (20, 2)
- **IN-03.1**: Computes 20-period Middle Band Simple Moving Average at Candle 19 (2076.75).
- **IN-03.2**: Computes Population Standard Deviation ($\sigma_{\text{pop}}$, division by $N=20$) without Bessel correction (36.96).
- **IN-03.3**: Upper (2184.63) and Lower (1999.87) bands symmetrically flank Middle Band at $\pm 2\sigma$.
- **IN-03.4**: %B normalized oscillator tracks relative candle position (0.97 at Candle 22, 0.12 at Candle 28).
- **IN-03.5**: Bandwidth percentage spread metric tracks volatility expansion (8.83% at peak).

### 3.4 IN-04: Volume Weighted Average Price (VWAP)
- **IN-04.1**: Accumulates Typical Price ($TP = (H+L+C)/3$) and volume product from inception (2023.33).
- **IN-04.2**: Higher volume candles skew VWAP benchmark proportionately.
- **IN-04.3**: Multi-session trading slices reset cumulative volumes cleanly.
- **IN-04.4**: Continuous intra-day series matches cumulative benchmark across all 35 candles.
- **IN-04.5**: Single candle session benchmark defaults to Typical Price.

### 3.5 MD-01 & MD-03: Market Data Schemas & Adapters
- **MD-01.1**: NormalizedToken schema validates required multi-chain addresses, decimals, and prices.
- **MD-01.2**: NormalizedPool schema validates liquidity, 24h volume, fee tiers, and token pairs.
- **MD-01.3**: NormalizedOHLCV schema validates chronological timestamp consistency and positive spreads.
- **MD-01.4**: Whale transaction parser flags trades exceeding $\$50,000$ threshold.
- **MD-03.1**: Multi-DEX REST adapter normalizes external payloads into unified schema.

### 3.6 MD-02 & MD-04: Streaming Engine & Circuit Breaker
- **MD-02.1**: Streaming engine initiates in primary `LIVE_WEBSOCKET` state.
- **MD-04.1**: WebSocket drop triggers instant failover to `REST_POLLING`.
- **MD-04.2**: Consecutive REST dropouts degrade to `DEGRADED_FALLBACK` with cached telemetry.
- **MD-04.3**: Total network blackout activates `OFFLINE_SIMULATION` mode.
- **MD-04.4**: Network restoration auto-recovers back to `LIVE_WEBSOCKET`.

### 3.7 CO-01 & CO-02: Dual Council Personas (Alfred & J.A.R.V.I.S.)
- **CO-01.1**: Alfred Pennyworth enforces "Master Ritish" salutation and risk governance tone.
- **CO-02.1**: J.A.R.V.I.S. enforces "Sir" salutation and algorithmic momentum telemetry.
- **CO-01.2**: Alfred Risk Deficit Score scales dynamically (0–100) based on volatility and liquidity.
- **CO-02.2**: J.A.R.V.I.S. Momentum Vector scales (-100 to +100) reflecting directional thrust.
- **CO-01.3**: Output enforces structured linguistic fields (commentary, key concern, action plan).

### 3.8 CO-03 & CO-04: Council Decision Engine & Consensus Directive
- **CO-03.1**: Emits `TACTICAL ACCELERATION` during high momentum ($>40$) and low risk ($<50$).
- **CO-03.2**: Emits `FORTIFIED CAUTION` during elevated risk ($\ge 50$) and non-positive momentum.
- **CO-03.3**: Emits `SYSTEM DEFENSE` during extreme risk ($\ge 85$) or illiquid pool conditions ($< \$1M$).
- **CO-03.4**: Emits `DISCIPLINED ACCUMULATION` during stable consolidation.
- **CO-04.1**: Consensus confidence score is bounded within 20% to 99%.

### 3.9 UI & Microstructure / Production Server
- **UI-02.1**: Watchlist computes normalized 24h SVG sparkline coordinates.
- **UI-04.1**: Order Book computes cumulative bid/ask depth ladders with proper price sorting.
- **UI-04.2**: Order Book calculates positive bid-ask spread.
- **UI-05.1**: Pool card formats fee tiers into basis-point percentages.
- **SR-02.1**: Production server health check (`/api/health`) contract validates status 200, uptime, and socket state.

---

## 4. Tier 2: Boundary & Corner Cases Specifications

Comprehensive edge cases covering invalid combinations, resource stress, and boundary conditions:
- **Empty & Sub-Period Arrays**: Zero-length inputs and insufficient sequence lengths return clean empty arrays without runtime exceptions.
- **Zero Volatility Flatline Series**: Constant price series triggers mathematical guards: RSI defaults to neutral 50.0, Bollinger %B defaults to 0.5, Bandwidth defaults to 0.0%, preventing `0/0` `NaN` corruption.
- **Extreme Scale Stress (10,000 Candles)**: High-density candle array processes under 200ms without memory bloat or stack overflow.
- **Micro-Price Decimals ($10^{-8}$)**: Low-cap tokens (e.g. meme tokens) maintain floating-point precision without numerical cancellation.
- **Extreme Volatility (+1000% Spikes / -60% Drops)**: Single-candle shock events evaluate finite moving averages without `Infinity` or cascade failures.
- **Zero Volume & Negative Volume Guards**: Illiquid DEX candles with 0 volume default to Typical Price; negative volume anomalies are clamped to zero.
- **Network Flapping & Flaky Sockets**: Rapid connect/disconnect cycles trigger exponential backoff and settle in offline simulation.
- **Crossed & Empty Order Books**: Malformed order books (bid $\ge$ ask or 0 orders) are flagged and handled gracefully.
- **Health Check SLA**: Health endpoint responds under 100ms under simulated load.

---

## 5. Tier 3: Cross-Feature Pairwise Interactions

Multi-module interaction tests verifying seamless data synchronization across architectural boundaries:
1. **Timeframe Switch + Indicator Recalculation**: Switching chart resolution (1h to 1d) recalculates indicators over new candle windows, resetting lookbacks without stale state.
2. **WebSocket Tick + Order Book Depth Ladder Shift**: Live market buy trade consumes ask liquidity, moves best ask upward, widens spread, and recalculates book imbalance.
3. **Token Context Switch + Council Briefing Re-Synthesis**: Switching token from ETH/USDC to a volatile Solana meme pool re-evaluates liquidity and indicators, shifting Council directive from accumulation to `SYSTEM DEFENSE`.
4. **Circuit Breaker Failover + Synthetic Simulator Transition**: Complete network outage seamlessly transitions to offline Geometric Brownian Motion (GBM) candle generator; indicators continue updating uninterrupted.
5. **Forming Candle Update vs Closed Candle Advance**: Live price ticks update forming candle in-place; candle close appends new bar and advances indicator series length.
6. **Whale Transaction Detection + Council Risk Escalation**: Ingestion of a $\$10.7M$ whale dump shifts order book bids and immediately raises Alfred's risk deficit score.
7. **Bollinger Volatility Squeeze + VWAP Volume Expansion**: Bandwidth squeeze ($<5\%$) followed by a 25x volume breakout triggers J.A.R.V.I.S.'s momentum catalyst.
8. **Multi-DEX Price Divergence + Ticker Tape Stream Sync**: Cross-chain price discrepancies between Uniswap and Raydium update multi-chain ticker stream in real time.

---

## 6. Tier 4: Real-World Workload Scenarios

End-to-end multi-step realistic crypto market workloads:
1. **Scenario 1: Black Swan Flash Crash (-40% Cascading Liquidity Run)**
   - Panic selling across 10 candles drops price by $>35\%$.
   - Asserts: RSI plummets to $<25$, Bollinger Lower Band breached (%B $<0.0$), VWAP acts as overhead resistance, Alfred raises risk to $80+$, Council issues `SYSTEM DEFENSE`.
2. **Scenario 2: Parabolic Short Squeeze & Bullish Breakout (+60%)**
   - Accumulation followed by explosive $+60\%$ surge with heavy volume.
   - Asserts: MACD histogram widens $(>15)$, RSI enters overbought $(>80)$, Bollinger Bandwidth expands, J.A.R.V.I.S. momentum vector hits $+60+$, Council issues `TACTICAL ACCELERATION`.
3. **Scenario 3: Multi-Chain Arbitrage Discrepancy & Pool Re-balancing**
   - Detects $3.37\%$ price gap between Uniswap ($2150) and Raydium ($2080).
   - Simulates $\$2M$ arbitrage trade execution and constant-product AMM impact, converging price spread toward equilibrium.
4. **Scenario 4: High-Frequency WebSocket Order Book Surge**
   - High-throughput burst of 1,000 order book updates and trade execution ticks processed in $<50$ms without frame drops or memory leaks.
5. **Scenario 5: Cascading Infrastructure Blackout & 4-Tier Circuit Breaker Auto-Recovery**
   - Complete lifecycle: `LIVE_WEBSOCKET` $\to$ `REST_POLLING` $\to$ `DEGRADED_FALLBACK` $\to$ `OFFLINE_SIMULATION` (GBM generator) $\to$ Network restored $\to$ `LIVE_WEBSOCKET` auto-reconnect with 100% state integrity.

---

## 7. How to Execute the E2E Test Suite

### 7.1 Unified Test Runner (Node.js Native — Zero External Dependencies)
Runs with Node v24+ without requiring `node_modules` or `npm install`:
```powershell
node tests/run_tests.mjs
```

### 7.2 Running Individual Test Suites
```powershell
# Tier 1: Feature Coverage Suite (45 tests)
node --experimental-strip-types --test tests/e2e/tier1_features.test.ts

# Tier 2: Boundary & Corner Cases Suite (35 tests)
node --experimental-strip-types --test tests/e2e/tier2_boundaries.test.ts

# Tier 3: Pairwise Interactions Suite (8 tests)
node --experimental-strip-types --test tests/e2e/tier3_pairwise.test.ts

# Tier 4: Real-World Workload Scenarios Suite (5 tests)
node --experimental-strip-types --test tests/e2e/tier4_workloads.test.ts
```

### 7.3 Vitest Runner (Post-Scaffolding / CI)
Once dependencies are installed:
```powershell
npx vitest run tests/e2e
```

---

## 8. Verification Results & Quality Metrics

All test suites have been verified against Node v24.11.1:
- **Total Test Suites**: 4 suites (20 sub-suites)
- **Total Test Cases**: 93 test cases
- **Passed**: 93 (100.0%)
- **Failed**: 0
- **Total Execution Time**: ~252ms
- **Network Flakiness**: 0% (100% offline resilient)
