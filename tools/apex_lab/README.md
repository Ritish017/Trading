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
