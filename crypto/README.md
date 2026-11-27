# APEX Crypto — Quantitative Research Workstation & AI Council Terminal

An institutional-grade crypto quantitative trading workstation, multi-asset market data visualizer, and dual-agent AI governance system built for high-performance cryptocurrency research, strategy development, and risk execution.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph DataEngine ["Market Data Engine"]
        WS["Real-Time WebSockets (Binance, Bybit, DexScreener)"]
        REST["REST Data Adapters & CoinGecko Client"]
        Agg["Bar Aggregator & VWAP/RSI/MACD/BB Engine"]
    end

    subgraph Council ["Dual Executive Council"]
        Alfred["Alfred Pennyworth (Chief of Staff & Risk Guardian)"]
        Jarvis["J.A.R.V.I.S. (CTO & Systems Architect)"]
        Consensus["Consensus Matrix & Circuit Breaker Gate"]
    end

    subgraph Adapters ["Integration & Execution"]
        QP["QuantPilot Adapter (Inbound Signals & MCP)"]
        Regime["Python Regime Analyzer (Score & Metrics)"]
        Terminal["TradingView Lightweight Chart & OrderBook Terminal"]
    end

    WS --> Agg
    REST --> Agg
    Agg --> Terminal
    Agg --> Council
    Council --> Consensus
    Consensus --> QP
    Regime --> Council
```

---

## 🚀 Key Features

1. **High-Performance Trading Terminal**:
   - TradingView Lightweight Charts with custom candlestick renderers, live order books, and real-time trade feeds.
   - Comprehensive quantitative indicator suite: EMA (20/50/200), RSI, MACD, Bollinger Bands, and Volume Weighted Average Price (VWAP).
   - Multi-timeframe bar streaming (`1m`, `5m`, `15m`, `1h`, `4h`, `1d`).

2. **Dual Executive Council Governance**:
   - **Alfred Pennyworth**: Capital preservation, conservative risk modeling, volatility regime assessment, and veto authority over speculative exposure.
   - **J.A.R.V.I.S.**: High-throughput signal analysis, technical pattern recognition, algorithmic efficiency, and quantitative strategy synthesis.
   - Interactive Consultation Drawer for real-time market debriefs and strategy audits.

3. **QuantPilot Protocol Integration (`src/services/quantPilotAdapter.ts`)**:
   - Inbound webhook signal generator compatible with 3Commas and QuantPilot execution bots.
   - Model Context Protocol (MCP) research client bridge (`https://mcp.quantpilot.com/mcp`).
   - Strategy backtest evaluator parsing Sharpe ratios, maximum drawdowns, and win rates into Council directives.

4. **Python Crypto Regime Analyzer (`python/regime_analyzer/`)**:
   - Multi-factor quantitative scoring (0 to 100) categorizing market regimes (`RISK_ON`, `NEUTRAL`, `RISK_OFF`).
   - Evaluates:
     - **BTC Trend Stack**: Price vs. 20d, 50d, and 200d Moving Averages.
     - **Altcoin Breadth**: % of top-20 altcoins trading above short-term and medium-term moving averages.
     - **Funding Rate Heat**: Annualized perpetual futures funding rates across Binance/Bybit.
     - **Drawdown & Volatility**: Historical distance from 52-week peak and realized volatility metrics.

---

## 🛠️ Quick Start

### 1. Install & Run Frontend Terminal

```bash
# Navigate to crypto workspace
cd crypto

# Install dependencies
npm install

# Start development workstation
npm run dev
```

The terminal will launch at `http://localhost:5173/`.

### 2. Run Python Regime Analyzer

```bash
# Install requirements if not already present
pip install requests pandas numpy

# Execute live market regime scan
python python/regime_analyzer/crypto_regime_analyzer.py
```

Generated reports are saved automatically to:
- [`reports/crypto_regime.json`](file:///C:/Tradinf2/crypto/reports/crypto_regime.json)
- [`reports/crypto_regime.md`](file:///C:/Tradinf2/crypto/reports/crypto_regime.md)

---

## 📁 Directory Structure

```
crypto/
├── python/
│   └── regime_analyzer/        # Quantitative regime calculation scripts
│       ├── calculators/        # Alt-breadth, BTC trend, funding & vol models
│       ├── crypto_regime_analyzer.py
│       └── data_client.py
├── reports/                    # Live empirical regime scans and market debriefs
├── scripts/                    # Verification and test automation scripts
├── src/
│   ├── analytics/              # Deterministic technical indicators
│   ├── components/             # UI components, Lightweight Charts, OrderBook
│   │   ├── chart/              # Modular HUD, timeframes, chart controls
│   │   └── council/            # Alfred, J.A.R.V.I.S., Consensus Matrix
│   ├── council/                # Persona models and Council deliberation engine
│   ├── services/               # Market data, WebSockets, QuantPilot adapter
│   └── store/                  # Zustand state management
├── tests/                      # Adversarial, unit, and end-to-end test suites
├── index.html
├── package.json
└── vite.config.ts
```
