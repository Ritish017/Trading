# APEX 15-minute paper experiments

From the repository root in a Python 3.12 virtual environment:

    python -m pip install -r tools/apex_lab/requirements.txt
    python tools/apex_lab/test_lab.py
    python tools/apex_lab/configure.py

Merge the printed sections into the indicated Codex and Antigravity configuration files. Restart the clients and ask to list APEX strategies, read reports or replay a dataset by basename. Other stdio MCP clients can use the same executable and arguments. No API keys required. Keep scratch private. The server reads simulation files only. The existing APEX MCP service is separate.

## Run one writer at a time

- Public Kraken BTC and ETH spot pilot: python tools/apex_lab/kraken_feed.py
- Local data once: python tools/apex_lab/lab.py
- Monitor local files: python tools/apex_lab/lab.py --watch

The Kraken collector polls every five minutes and skips the unfinished bar. Each series starts with up to 100 historical closed bars. Archive and start a new experiment before 1500 bars. A gap, correction to the last saved bar or limit violation stops that pair updating. Inspect last_bar before interpreting reports. Replays recalculate the entire series, including historical fills. There is no durable forward order book or uptime guarantee. Never count overlapping replay runs as separate trades.

For authorized equity, crypto or commodity data, atomically replace scratch/apex-lab/NAME.bars.json. Example format (two fixture bars only):

    {"market":"equity","symbol":"FIXTURE","source":"synthetic example","currency":"INR","unit":1,"capital":100000,"cost_bps":10,"bars":[
    {"time":1700000100,"open":100,"high":102,"low":99,"close":101,"volume":500},
    {"time":1700001000,"open":101,"high":103,"low":100,"close":102,"volume":550}]}

Times are Unix seconds at bar start. For exchange closures mark the first bar after a verified break with session_start true. Calendar and source labels are operator assertions. One symbol, one currency and one independent budget per file. Unit is the minimum quantity in quote-price units. Commodity simulations are unleveraged price proxies only. Do not splice contracts, use them for settlement, or infer futures margin, expiry, delivery or roll P&L. Configure costs per side including spread, fees, taxes and slippage. Kraken defaults are illustrative, not venue quotes.

## Hypothesis and review

Use the enabled registry entry rules on up to 250 trailing bars after 20 bars of warmup and individual minimum history. Ignore ambiguous two-way votes. Three distinct long categories without opposing votes schedule a simulated buy at the following open. Two opposing categories schedule an exit. Allocate at most 10% of simulated cash per entry. Halt after 2% close-to-peak portfolio drawdown and exit at the next available open. Gaps can exceed that threshold. No per-trade stop, shared portfolio risk or liquidity model. Category diversity does not imply independence. The shared dependency engine includes India-specific session assumptions that need separate review for crypto and MCX. The experiment does not replace the Indian signal pipeline.

Compare base and double-cost results with cash and the gross buy-and-hold reference over the same period. Include open liquidation value separately from closed trade counts. Freeze parameters before testing independent windows. Record all attempts, compare individual strategies, test delayed fills, reject weak or unstable results and require independent forward evidence. No performance claim. Do not enable live routing from IDE tools.

References:
- https://upstox.com/developer/api-documentation/rate-limiting/
- https://upstox.com/developer/api-documentation/announcements/algo-trading-circular/
- https://www.mcxindia.com/en/products/bullion/GOLD
- https://docs.kraken.com/api/docs/rest-api/get-ohlc-data/
- https://papers.ssrn.com/sol3/papers.cfm?abstract_id=2308659
- https://antigravity.google/docs/build-plugins/
- https://developers.openai.com/codex/mcp/

## News and derivatives depth replay

Run from tools/apex_lab in the configured environment:

    python -m unittest discover -v
    python -c "from test_execution import fixture; from lab import run; print(run(fixture()))"
    python rbi.py

The last command polls RBI public press releases every 180 seconds. Run it separately, where permitted. It stores first receipt timestamps and successful poll times locally. The initial poll can trigger a blackout from older releases. Capture is forward only. The fixture is a schema example with invented data, not a trading result. The unpatched registry may find no qualifying signal.

Use lab.py or MCP replay with a *.bars.json dataset containing the same additional fields as test_execution.fixture(). Use completed underlying OHLCV bars in Unix seconds, and full book snapshots for ONE instrument. All other times are Unix milliseconds. Label the instrument with its exact contract ID. Use monotonically consecutive snapshot numbers and strict receipt ordering. Depth rows are [integer price ticks, integer available lots]. The monetary value per tick per lot is tick times multiplier. Supply the correct currency and point value including lot size. For futures include margin_per_lot on every snapshot. For calls and puts supply strike. Set exit_ms before expiry_ms with adequate room for delivery and expiry rules. The simulator rejects expired snapshots. It never settles positions or rolls them automatically.

Provide news_heartbeats_ms from successful coverage polls, news entries with symbol (underlying or *), headline, source, published_ms, received_ms and impact (high, unknown, normal). Enter the time the item became available to this system, never just the article date. With rbi_only true, the local RBI poll history replaces heartbeat inputs and adds releases as unknown impact. RBI alone cannot cover company, commodity or crypto risks. It is an experiment, not comprehensive coverage. An absent heartbeat for over five minutes or a high/unknown event received in the last 30 minutes blocks entries. Existing exits continue. Ordinary bar-only and Kraken OHLC replays do not use this filter.

Base and stress simulate 100 and 500 ms delays, respectively, with normal and doubled all-in fees. Spread and visible price impact are already modeled, so exclude them from cost_bps here. IOC orders sweep up to two ticks beyond the initial best price and cancel unfilled quantity. Entries require spread <=50 bps. Quotes delayed above one second, gaps and crossed books invalidate the replay. Liquidity can disappear. There is no queue model or exchange connectivity. The signal assumes underlying bars are available immediately at close. Market depth is sampled for execution only. No high-frequency signal claim.

Long spot, long futures and purchased calls use bullish votes. Purchased puts reverse underlying votes. Single-leg only. No option writing, short futures, exercise, delivery, portfolio offsets, funding or clearing margin calculation. Futures budget uses the greater of full notional with costs and supplied margin. P&L marks residual inventory to top bid with modeled exit fees, which can overstate liquidation value. Check open_lots, pending and exit_unresolved before interpreting marked_net. Never count a pending exit as a fill. Independent simulations have no cross-account risk management.

References:
- https://www.nseindia.com/companies-listing/corporate-filings-announcements
- https://rbi.org.in/pressreleases_rss.xml

## Historical screen, 17 December 2026

Run python tools/apex_lab/reproduce.py from the root for the fixed public Binance spot sample where the provider is available. Run python tools/apex_lab/evaluation.py PATH for a 400–1500 bar local spot file. The MCP equivalent is evaluate_history(dataset). Run python -m unittest discover -s tools/apex_lab to include the lab tests.

The two JSON reports in this directory summarize Binance 15-minute candles from Dec 6 at 14:00 UTC through Dec 17 at 00:00 UTC exclusive. Each uses its own 10,000 USDT virtual account, up to 10% allocated at entry and 15 bps per side as an illustrative all-in cost. This is a model assumption. Stress doubles it and the delayed case also shifts signals back one extra bar before execution. Each account finishes with an open position marked at the last close less exit cost. No real fills. Compare to cash and a 10% allocation held throughout with the same fees. Both samples lost value. Each posted a loss in two of three non-overlapping double-cost windows after 250 warm-up bars. Keep both on HOLD.

Single-rule diagnostics trade the rule's long direction and exit on its short direction. They are exploratory comparisons, not official strategy-specific exits. Common India session logic still applies. No news, order depth, futures or options are represented in these samples. Windows reuse earlier bars as indicator history and start flat. These are retrospective checks, not independent forward validation. A passing screen never activates live orders. Avoid picking winners on this sample.

## Extended spot comparison, 17 December 2026

Run python tools/apex_lab/extended.py for the fixed Binance sample or python tools/apex_lab/comparison.py FILE1 FILE2 for non-overlapping blocks from one spot instrument. MCP compare_policies takes a single local dataset basename. The tracked *.comparison.json reports used Binance public candles via the connector and cached registry votes generated with the same 250-bar trailing window. The rerun script needs network access. Compare input digests before comparing metrics.

Each pair has six earlier blocks of 1,000 candles from Oct 5 02:00 UTC to Dec 6 14:00 UTC exclusive. Both models initialize flat, reserve 200 bars per block for warm-up and first execute at bar 201. The trend variant requires the prior close above EMA200 and exits on opposing votes, a close below a ratcheting three-ATR stop or 24 held bars. Exits use the next open. Slow also delays strategy decisions by one bar. The shared drawdown guard remains active. Gross, base and expensive assume 0, 15 and 30 basis points per side respectively. Mean account returns are arithmetic averages across reset portfolios, never cumulative returns. The hold reference allocates 10% once. Remaining positions use a closing mark less costs.

Both policies remain research only. The original had zero positive base blocks. Trend had one positive ETH block and none for BTC. Neither had any positive double-cost blocks. The series overlap across assets, capture a declining market and exclude depth and news. These comparisons cannot validate live profitability.

For authorized 15-minute NSE equity V3 exports from Upstox, use:
    python tools/apex_lab/india_import.py export.json "NSE_EQ|INE002A01018" 15 equity.bars.json
    python tools/apex_lab/comparison.py equity.bars.json

The example cost is illustrative. Supply the correct ISIN, corporate-action basis, verified session dates and costs. Import accepts regular weekday sessions only. Entire missing days cannot be detected. Overnight holdings are allowed. No derivatives or intraday square-off assumptions. No credentials are stored. Source https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/

### Indian daily screen

Run `python tools/apex_lab/daily.py DIRECTORY` with the five lower-case daily CSVs for NIFTYBEES, GOLDBEES, RELIANCE, INFY and SBIN from [EOD2](https://github.com/BennyThadikaran/eod2_data/tree/747177e52eebf0c12e1f0e4fff4f3fde6fad36b7/daily). The screen uses 2021 for warmup and evaluates 2022 through 4 December 2026. Each symbol starts independently at INR 100,000. Base cost is 15 bps per side, double is 30 and slow adds another session of execution delay at 30. These are illustrative costs. Compare with cash and the hold benchmark. Daily bars cannot test intraday execution. Selected survivors, corporate action adjustments and missing dividends limit interpretation. No live recommendation or deployment decision follows from this screen.
