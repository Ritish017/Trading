# Run APEX Trading locally

The Windows launcher starts a paper-mode demo with simulated prices, a fresh SQLite database, and automated entries paused. The demo database is temporary and is cleared when the launcher exits.

## Prerequisites

- Windows with Git, Python 3.11 or newer, and Node.js 22 with npm.
- Internet access on the first run to install Python and frontend dependencies.
- Local ports 8001, 5173, and 5174 available.

## Start the demo

Open PowerShell in the repository folder. For a fresh checkout, run:

```powershell
git clone https://github.com/Ritish017/Trading.git
cd Trading
```

Install the Python dependencies and start APEX:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe scripts/run_local_paper.py
```

The launcher installs the locked dependencies for both React workspaces. It opens the shared dashboard at <http://127.0.0.1:5174>. Keep the terminal open and press Ctrl+C to stop the services. For an existing Python installation with the dependencies already installed, you can double-click `Start-APEX-Local.cmd`.

The terminal prints a temporary demo account key. Enter it in **Trading Setup → Account access** to view the paper account and controls. The demo uses simulated data. Exchange-backed MCX quotes and the crypto worker require separate configuration and may show as unavailable in this demo.

## Verify or troubleshoot

| Check | Local address |
| --- | --- |
| Shared dashboard | <http://127.0.0.1:5174> |
| Crypto workspace directly | <http://127.0.0.1:5173> |
| Backend readiness | <http://127.0.0.1:8001/health/ready> |
| API documentation | <http://127.0.0.1:8001/docs> |

If npm cannot download dependencies, use the backend-only option from a normal Windows PowerShell window:

```powershell
.\.venv\Scripts\python.exe scripts/run_local_paper.py --api-only
```

If Windows reports `WinError 10013`, run the launcher from Windows PowerShell or File Explorer. It checks loopback access before starting services. If a port is occupied, close the previous APEX session and retry. Use `--no-browser` to start the services without opening a tab.


## Run the Playwright checks

From the repository root, build both workspaces and run the fixture-backed browser suite.

```powershell
npm ci --prefix frontend
npm ci --prefix crypto
npm run build --prefix frontend
npm run build --prefix crypto
npm install --no-save --package-lock=false playwright@1.59.0
npx --no-install playwright install chromium
npm run test:ui
```

The fixture suite runs without a backend. To include the local API scenario, start the paper demo in a separate terminal, then set `$env:APEX_E2E_BASE_URL = 'http://127.0.0.1:5174'` before running `npm run test:ui`. The CI workflow runs the fixture suite before starting the local demo.

## Audit market data and feature coverage

| Area | Automated coverage |
| --- | --- |
| Workspace shell and setup | Navigation, keyboard activation, saved watchlist, mobile and desktop widths, worker pause and failed resume |
| India terminal and MCX | All module entry points, chart navigation, quote labels during simulated feed and outage, stale and unavailable commodity prices |
| Paper portfolio | Missing-quote protection, rejection feedback, idempotent retry after a transient error, fill and close state |
| Research | Signal scan failure and recovery, backtest request and results, replay with missing data and ordered candles |
| Crypto | All three panels, chart interval changes, provider-response and simulation labels, paper worker decisions and holdings |
| Data | Quote identity, timestamps, freshness, source labels, positive OHLC, volume, ordering, and independent candle comparison when a reference is provided |

Run the data contract suite with npm run test:data. Its fixtures exercise the validators without making network requests.

For a read-only deployment check, set APEX_DATA_BASE_URL to the HTTPS app URL, then run npm run test:data. The probe calls feed health, the canonical RELIANCE quote, and the raw five-minute RELIANCE candle endpoint. Source labels are provider-reported evidence. An unreachable endpoint or simulated response fails the requested deployment probe.

To independently compare prices and volume, set APEX_REFERENCE_CANDLES to a JSON file exported from a separate source for the same symbol, five-minute interval and raw price adjustment. The object must contain symbol, interval, adjustment_mode, and candles. Each candle needs timestamp or time, open, high, low, close, volume, and source. Supply at least three completed candles shared with the sampled APEX window. The test reports how many matched.

The browser suite opens all modules. It exercises the workflows listed above and does not verify every control, provider account, or hosted paper worker.
