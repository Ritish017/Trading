# APEX multi-market rollout

## Local development

Start the India backend from the repository root with `python -m uvicorn backend.app.main:app --port 8001`. Run `npm ci` in each frontend directory. Run `npm run dev` in `frontend/` and `crypto/`, then open `http://localhost:5174`. The Crypto tab embeds the existing terminal at port 5173. The Trading Setup tab saves preferences in the current browser and prioritizes matching symbols in both workspace watchlists. Strategy notes and risk preferences stay in the browser. Enforced risk controls are in the worker configuration. The primary operator can enter the APEX API account key in Trading Setup. Keep provider credentials in the host environment.

## Credential rotation

Revoke and replace the exposed QuantPilot inbound bot key and Instabox API key if active. Update the host environment and authorized clients with the replacements. Git history still contains earlier values. The legacy Instabox scripts now read the key from the environment.

## Instabox

The existing bootstrap uses `nohup` and shell process matching. This does not establish restart after VM reboot. Management API access from the development environment failed at DNS resolution. Confirm the instance, available memory and storage, service supervisor, and existing India process on the host before installing the new service. On a systemd VM check `ps -p 1 -o comm=`, `systemctl list-units --type=service`, `free -h`, `df -h`, and `ss -lnt`. Check the existing service's logs and keep its environment and process intact.

1. Stage this revision independently at `/opt/apex-crypto`, create a venv, and install `httpx`. Create an unprivileged `apex-crypto` system user. Ensure it can read the checkout and execute the venv.
2. Create `/var/lib/apex-crypto` owned by that user and copy `deploy/instabox/crypto-paper-config.example.json` to `/var/lib/apex-crypto/config.json`. Keep `validated_symbols` empty during observation. The configured capital is allocated independently to each symbol. A persisted equity high-water mark blocks new entries once the drawdown limit is reached. Keep costs and starting balances stable for each simulation ledger.
3. Create `/var/lib/apex-paper-controls` with permissions that let both worker users read and traverse it. Set `APEX_PAPER_CONTROL_DIR=/var/lib/apex-paper-controls` in the India worker environment when its deployment can be updated. Place `pause-all`, `pause-crypto`, or `pause-india` in that directory to pause new automated paper entries. Existing exit rules continue to run. The authenticated primary account can also manage flags in Trading Setup when the API has write access to the same control directory.
4. Install `deploy/instabox/apex-crypto-paper.service` under `/etc/systemd/system/`, run `systemctl daemon-reload`, then `systemctl enable --now apex-crypto-paper`. If PID 1 is another supervisor, configure the same user, command, state directory, and restart behavior in that supervisor.
5. Check `systemctl status apex-crypto-paper`, `journalctl -u apex-crypto-paper -n 50`, and `/var/lib/apex-crypto/heartbeat.json`. Confirm both symbols report observations and the heartbeat advances after disconnecting your PC. Restart just this worker and confirm the persisted SQLite decisions remain and a replayed candle produces no second fill. Confirm the India service remains healthy during the restart. A running process with an old heartbeat is degraded.
6. Rollback with `systemctl disable --now apex-crypto-paper`. Retain the SQLite database and config for review. The India service has its own process and does not require the crypto state directory.

Serve the existing Crypto terminal independently over HTTPS, using `npm ci && npm run build` followed by `npm start` in `crypto/`. Set `VITE_APEX_CRYPTO_URL` in the India frontend build to that deployment's URL. If routing on a shared hostname, configure the gateway to forward both crypto assets and its provider proxy paths. The default `/crypto/` URL requires a gateway route or separate deployment. Preserve the frontend origin in the crypto service's framing policy. On the India service, use `/health/ready` for readiness, `/health/data-feed` for provider state, and proxy `/ws/ticks` to the long-running API or set `VITE_APEX_WS_URL` to its full WebSocket URL when building the frontend. The Vercel serverless API and the WebSocket process have separate lifecycles.

## Free data and tooling research

Checked 27 November 2026. Public download availability and open-source code licensing do not establish rights to redistribute market data. Confirm provider and exchange terms for the intended use before caching or sharing it.

| Resource | Coverage and limits | Use in APEX |
| --- | --- | --- |
| [Kraken public OHLC](https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/) and [OHLCVT downloads](https://support.kraken.com/in/articles/360047124832-downloadable-historical-ohlcvt-open-high-low-close-volume-trades-data) | Kraken pairs only. REST gives up to 720 observations and the newest candle is incomplete. Archive CSV history covers pair-specific intervals and dates. Availability and redistribution terms are separate. | Adopt the public REST feed for the isolated spot paper worker. Use authorized archives for longer backtests. Respect 429 responses and increase delays during outages. |
| [Binance public data](https://github.com/binance/binance-public-data/) | Published daily and monthly files for supported Binance symbols and intervals. Archive availability and use differ from the live API. Confirm venue data terms. | Alternative input for a frozen research dataset. Keep venue provenance explicit. |
| [NSE data policy](https://www.nseindia.in/static/market-data/nse-data-policy) | Covers equity, derivatives and exchange data products. Live products have eligibility and subscription terms. | Retain the configured authorized India feed. Do not treat public reports as a free live API or redistribution grant. |
| [MCX historical data](https://www.mcxindia.com/market-data/historical-data) | Exchange lists historical reports by instrument and date. A dependable free automated intraday feed, storage grant, and quota were not verified. | Retain the existing canonical MCX resolver, contract metadata, and provenance. Use authorized contract-level imports for research. Mark unsupported or stale feeds unavailable. Validate rollover and exchange notices before opening simulated positions. |
| [Playwright](https://playwright.dev/docs/intro), [Prometheus](https://prometheus.io/docs/introduction/overview/), [exchange_calendars](https://github.com/gerrymanoim/exchange_calendars) | Browser automation, metrics collection, and exchange schedules respectively. Confirm session and holiday coverage against official exchanges before using a calendar for automation. | Reuse pytest and Vitest in CI. Evaluate Playwright for browser flows and Prometheus when scraping becomes useful. Use official MCX calendars and contract notices for commodity session rules. |

## Strategy research

[Moskowitz, Ooi and Pedersen, *Time Series Momentum*](https://www.aqr.com/insights/research/journal-article/time-series-momentum) motivates a directional research hypothesis across asset classes. The worker's 20-bar spot rule is an independent prototype using hourly closes. It records its signal and reference average, places a simulated fill using a subsequent quote with configured fees and slippage, and exits on a close below the previous 20-bar mean. It does not use leverage. A continued decline, high costs, or inconsistent windows would invalidate the prototype as a candidate for automation.

Compare the prototype to buy-and-hold and cash, then evaluate a 20-bar breakout as a separate hypothesis. Use an authorized frozen dataset, retain the provider and timestamp range, and compare successive untouched test windows. Start each evaluation window flat and use preceding bars only for signal warm-up. Report number of closed trades, turnover, net return, drawdown, and fee/slippage sensitivity at 1x and 2x. Compare nearby lookbacks. Disable automation when the dataset contains gaps or recent candles are stale. Require a written validation decision, at least three non-overlapping windows, 30 closed trades in total, positive combined return, and drawdown at or below 10% per window at 2x costs before adding a symbol to `validated_symbols`.

Use `python scripts/evaluate_crypto_paper.py path/to/frozen.csv` for hourly data with `timestamp,open,close` columns. It evaluates cash, hold, mean and breakout rules on successive independent windows with 1x and 2x costs. The evaluation models next-bar-open fills. Live paper simulation uses the next observed quote, so results are research estimates.

Run the evaluator with --symbol BTC/USD --source PROVIDER and save the reviewed report as validation-BTC-USD.json in the worker state directory. Use the equivalent name for ETH/USD. Set APEX_CRYPTO_STATE_DIR on a co-located API to display recent paper decisions to the primary authenticated account.

The local tests exercise execution and restart behavior with synthetic data. No historical venue performance or always-on host run is established by these tests. There is no verified strategy enabled in the example config.


### Synthetic evaluator smoke result

Two independent 60-hour test windows of deterministic generated data ran through the evaluator. With the example cost assumptions and a 20-bar lookback, the mean rule returned 5.6160% and 1.9806%, with two closed trades per window. The breakout comparator returned 2.1338% and 0.3106%, also with two closed trades per window. This fixture checks the reporting pipeline. It falls below the worker's evidence thresholds and cannot qualify either symbol for automated entries.

### Verification limits

The Windows workspace could not resolve the Instabox or npm hosts. Offline npm returned missing cached packages for both applications. Browser builds, device-size checks, provider-backed smoke tests, and host operations remain pending. The SQLite ledger and in-process API tests use deterministic data. The PostgreSQL locking path and real Instabox worker behavior still require host verification. The existing Indian feed requires authorized data and does not provide unrestricted intraday MCX coverage.

Local verification covered three overlapping pytest runs. The 44-test core run, 45-test strategy/routing/lifecycle run, and 76-test ledger/MCX/integrity run all passed. The lifecycle run reported one SQLite shutdown warning in the Windows test environment. Python compilation, Node syntax checks for the changed non-JSX modules, and Git whitespace checks passed. CI is configured for the main backend checks, both frontend builds, and the crypto Vitest suite.
