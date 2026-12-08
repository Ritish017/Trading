# Today briefing operations and release checks

Today shows completed closes for Nifty 50, NSE NIFTYBEES and Kraken BTC/USD. It shows provenance and the comparison period for every return. The page can replay the view as of a specified time. The database records receipt times independently of market and publication timestamps. Later corrections update the current view while dated replay uses the revisions known at its cutoff.

## Run the briefing

Set `APEX_BRIEFING_DB` for the FastAPI process and collector to the same SQLite path on a persistent local volume. Create the parent directory and give the collector write access and FastAPI read access. Start the existing application normally.

```powershell
$env:APEX_BRIEFING_DB = Join-Path (Get-Location) 'scratch/market-briefing.db'
python -m backend.app.briefing_worker import --file market-export.json
python -m backend.app.briefing_worker refresh
python -m backend.app.briefing_worker watch
```

Use `watch --with-rbi` where RSS ingestion is permitted. The worker reads public Kraken data and the optional RBI feed. It writes observations and source status. The worker uses zero brokerage credentials and places zero orders. A service manager should restart it on process failure. Move to a shared data store before using a separate worker and a serverless API with independent filesystems.

### Import format

Supply a JSON object with the following optional arrays. Each row includes `source` and a public HTTPS `url` for its evidence. Keep fixture imports on disposable storage.

| Array | Required fields and conventions |
| --- | --- |
| `prices` | `symbol`, ISO `session`, positive `close`. Use `quality` of `imported` or `fixture`. Set `basis` to `unadjusted`, `adjusted` or `unspecified`. Repeat the source and URL across comparable rows. |
| `sessions` | ISO `session`, timezone-aware `closes_at` or null for a known closed date. Import special-session schedules before their prices. |
| `breadth` | ISO `session`, `universe`, `eligible`, `advanced`, `declined`, `unchanged` and optional `quality`. Missing count derives from the eligible total. |
| `listings` | `venue`, stable `listing_id`, `symbol`, `name`, `kind`, `as_of`. Add `isin`, `issuer`, `benchmark` and `status` where supported. |
| `listing_snapshots` | `venue`, `kind`, `as_of`, list of expected `listing_ids`. The catalog reports matches by venue and counts missing and duplicate IDs. |
| `news` | `title` and timezone-aware `published_at`. A correction uses the same original URL and is imported again. |

## Source register

| Source | Collection and display | Coverage and gaps |
| --- | --- | --- |
| [NSE](https://www.nseindia.com/static/market-data/nse-data-policy) and BSE | Operator imports authorized prices, rosters and schedules. Check storage and display terms for each export. | No authenticated India feed is configured by Today. Exchange-wide counts depend on dated roster imports. |
| [Kraken](https://docs.kraken.com/api-reference/market-data/get-ohlc-data) | Public BTC/USD daily OHLC polled every 15 minutes with bounded backoff. Check display permissions before serving provider data publicly. | USD spot only. The open bar is excluded and older history needs an archive. Results are provider-reported. |
| [RBI](https://www.rbi.org.in/Scripts/rss.aspx) and official imports | Optional RSS titles, original URLs and publication times. Operator can import other official notices with attribution. | RBI press releases only in the automated collector. No crawl of article bodies. |

## Verification

```powershell
python -m pytest -q backend/tests/test_market_briefing.py
npm run lint --prefix frontend
npm run build
node frontend/tests/test_workspace_dom.mjs frontend/dist frontend/dist/crypto
npm run test:data
$env:APEX_CRYPTO_DIST = 'frontend/dist/crypto'
npm run test:ui
```

The production build includes the India shell and the actual Crypto app under `/crypto/`. Verify both the briefing API and iframe in the deployed app. Without a populated shared store the briefing still shows data availability and source states. Vercel and an independent Instabox worker require a shared backing store or a routed, persistent briefing service.

The initial release includes price-basis checks for one ETF comparison and next-day Bitcoin baseline grading. Exchange-wide reconciliation, full NAV and tracking statistics, audited results for the expanded strategy catalog, and production worker uptime require additional datasets or integration work.
