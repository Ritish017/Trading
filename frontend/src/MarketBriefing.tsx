import { useEffect, useState } from 'react';

type Evidence = { source: string; url: string; received_at: string };
type Close = Evidence & { close: number; session: string; completed_at: string; quality: string; basis?: string };
type Market = {
  symbol: string; name: string; venue: string; unit: string; status: string;
  latest: Close | null; previous: Close | null; change_pct: number | null; next_close: string | null;
  schedule_evidence?: Evidence | null;
};
type Listing = Evidence & {
  venue: string; listing_id: string; symbol: string; name: string; kind: string; status: string;
  isin: string | null; issuer: string | null; benchmark: string | null; as_of: string;
};
type Briefing = {
  as_of: string; replay: boolean; markets: Market[]; listings: Listing[];
  coverage?: (Evidence & { venue: string; kind: string; as_of: string; expected: number;
    matched: number; missing: number; duplicate: number })[];
  breadth?: (Evidence & { session: string; universe: string; eligible: number; advanced: number;
    declined: number; unchanged: number; quality: string })[];
  etf_comparison: { from: string; to: string; etf_pct: number; index_pct: number; difference_pp: number } | null;
  news: (Evidence & { title: string; published_at: string })[];
  sources: Record<string, { name: string; url: string; status: string; success_at?: string }>;
  scenarios: (Pick<Evidence, 'source' | 'url'> & { origin_at: string; target: string; reference: number; actual: number | null;
    status: string; absolute_error: number | null; trend_error?: number | null })[];
};

const valueFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });
const signedPercent = new Intl.NumberFormat('en-IN', { signDisplay: 'exceptZero', maximumFractionDigits: 2 });
const number = (value: number) => valueFormat.format(value);

function MarketCard({ market }: { market: Market }) {
  const { latest, previous } = market;
  const zone = market.venue === 'NSE' ? 'IST' : 'UTC';
  return <article className="apex-brief-card">
    <p>{market.venue} · {market.symbol}</p>
    <h2>{market.name}</h2>
    {latest ? <>
      <p className="apex-brief-price">{number(latest.close)} {market.unit}</p>
      <p>{market.change_pct === null || !previous ? 'Comparable prior close unavailable'
        : `${signedPercent.format(market.change_pct)}% from ${previous.session} to ${latest.session}`}</p>
      <p>{market.status === 'stale' ? 'Stale observation' : 'Completed observation'} · {
        { imported: 'Imported data', provider_reported: 'Provider-reported', fixture: 'Test fixture' }[latest.quality]
      }</p>
      <details>
        <summary>Source and calculation</summary>
        <div className="apex-brief-table-wrap">
          <table>
            <thead><tr><th scope="col">Close</th><th scope="col">Completed</th><th scope="col">Source</th></tr></thead>
            <tbody>{[latest, previous].map((close) => close && <tr key={close.session}>
              <td>{number(close.close)} {market.unit}</td>
              <td><time dateTime={close.completed_at}>{close.completed_at.replace('T', ' ')} ({zone})</time></td>
              <td><a href={close.url}>{close.source}</a><br />Received {close.received_at}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p>Price change = (latest close ÷ earlier close − 1) × 100. Price basis {latest.basis ?? 'unspecified'}.</p>
      </details>
    </> : <p>Completed prices unavailable.</p>}
    <p>{market.next_close ? `Next scheduled close ${market.next_close.replace('T', ' ')} (${zone})` : 'Next close schedule unavailable.'}</p>
    {market.schedule_evidence && <a href={market.schedule_evidence.url}>Exchange schedule source</a>}
  </article>;
}

export default function MarketBriefing() {
  const [responseData, setData] = useState<Briefing | null>(null);
  const data: Briefing | null = responseData;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [date, setDate] = useState('');
  const [replayTime, setReplayTime] = useState('');
  const [query, setQuery] = useState('');
  const [onlyEtfs, setOnlyEtfs] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = replayTime ? `?as_of=${encodeURIComponent(replayTime)}` : '';
    fetch(`/api/market-briefing${params}`, { signal: controller.signal, cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('Briefing request failed');
        return response.json() as Promise<Briefing>;
      })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt, replayTime]);

  function load(asOf: string) {
    setFailed(false);
    setRefreshError(null);
    setData(null);
    setReplayTime(asOf);
    setAttempt((previous) => previous + 1);
  }

  async function refreshSources() {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetch('/api/market-briefing/refresh', { method: 'POST', cache: 'no-store' });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.detail || `Refresh failed (HTTP ${response.status})`);
      }
      const payload = await response.json() as { briefing?: Briefing };
      if (payload.briefing) {
        setReplayTime('');
        setFailed(false);
        setData(payload.briefing);
      } else {
        load('');
      }
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : 'Unable to refresh briefing sources.');
    } finally {
      setRefreshing(false);
    }
  }

  const term = query.toLowerCase().trim();
  const results = data?.listings.filter((entry) =>
    (!onlyEtfs || entry.kind === 'ETF') &&
    [entry.symbol, entry.name, entry.venue, entry.isin].some((value) => value?.toLowerCase().includes(term))
  );

  return <main className="apex-brief">
    <h1>Market briefing</h1>
    <p>Completed market sessions in India and on Kraken. Crypto days end at 00:00 UTC.</p>
    <form className="apex-brief-controls" onSubmit={(event) => {
      event.preventDefault();
      if (date) load(new Date(date).toISOString());
    }}>
      <label>Replay time (this device’s time zone)<input type="datetime-local" value={date}
        onChange={(event) => setDate(event.target.value)} required /></label>
      <button type="submit">Show replay</button>
      {replayTime && <button type="button" onClick={() => load('')}>Return to latest</button>}
      <button type="button" onClick={refreshSources} disabled={refreshing} aria-busy={refreshing}>
        {refreshing ? 'Refreshing sources…' : 'Refresh sources'}
      </button>
    </form>
    {refreshError && <div role="alert">Source refresh unavailable: {refreshError}</div>}
    {failed && <div role="alert">Briefing unavailable. <button type="button" onClick={() => load(replayTime)}>Try again</button></div>}
    {!failed && !data && <p role="status">Loading market briefing…</p>}
    {data && <>
      {data.replay && <p role="status">Replay as of {data.as_of}</p>}
      <div className="apex-brief-grid">{data.markets.map((market) => <div key={market.symbol}><MarketCard market={market} /></div>)}</div>
      <section aria-labelledby="brief-explanation">
        <h2 id="brief-explanation">What explains the moves?</h2>
        <p>The closing prices show what moved. The cause is unknown.</p>
        {data.breadth && data.breadth.length === 2 && data.markets[0]?.change_pct > 0 &&
          data.markets[0].latest?.session === data.breadth[0].session &&
          data.markets[0].previous?.session === data.breadth[1].session &&
          data.breadth[0].eligible === data.breadth[1].eligible &&
          data.breadth[0].advanced < data.breadth[1].advanced &&
          <p>The Nifty 50 rose while fewer instruments in the tracked group advanced.</p>}
        {data.breadth?.length ? <ul>{data.breadth.map((row) => <li key={`${row.universe}|${row.session}`}>
          {row.session} · {row.universe} · {row.advanced} of {row.eligible} eligible instruments rose, {row.declined} fell,
          {' '}{row.unchanged} were unchanged, {row.eligible - row.advanced - row.declined - row.unchanged} missing · {
            row.quality === 'fixture' ? 'Test fixture' : 'Imported data'} · <a href={row.url}>{row.source}</a>
        </li>)}</ul> : <p>Market breadth is unavailable. Breadth counts how many instruments rose, fell or stayed flat.</p>}
      </section>
      <section aria-labelledby="brief-scenarios">
        <h2 id="brief-scenarios">Previous scenarios</h2>
        <p>The Bitcoin baseline uses the previous close as a reference for the next UTC close. The first observed outcome is retained for grading.</p>
        {data.scenarios.length ? <ul>{data.scenarios.map((scenario) => <li key={scenario.target}>
          {scenario.target} UTC · Reference {number(scenario.reference)} USD · {
            scenario.actual === null ? (scenario.status === 'pending' ? 'Pending' : 'Awaiting completed data')
              : `Observed ${number(scenario.actual)} USD · Absolute error ${number(scenario.absolute_error!)} USD`
          } {scenario.trend_error != null && `· One-day trend baseline error ${number(scenario.trend_error)} USD`} · {
            <a href={scenario.url}>{scenario.source}</a>} · Recorded {scenario.origin_at}
        </li>)}</ul> : <p>Grading begins when a close is recorded before the next session ends.</p>}
      </section>
      <section aria-labelledby="brief-explore">
        <h2 id="brief-explore">Explore Indian instruments</h2>
        {data.etf_comparison ? <p>NIFTYBEES and Nifty 50 from {data.etf_comparison.from} to {data.etf_comparison.to} · ETF {
          signedPercent.format(data.etf_comparison.etf_pct)}% · Index {signedPercent.format(data.etf_comparison.index_pct)}% · Difference {
          signedPercent.format(data.etf_comparison.difference_pp)} percentage points.</p>
          : <p>ETF comparison awaits closes with matching dates and a documented price basis.</p>}
        <p>{data.listings.length} imported listings.</p>
        {data.coverage?.length ? <ul>{data.coverage.map((row) => <li key={`${row.venue}|${row.kind}`}>
          {row.venue} {row.kind} · {row.as_of} · {row.matched} of {row.expected} matched · {row.missing} missing · {
            row.duplicate} duplicate source rows · <a href={row.url}>{row.source}</a>
        </li>)}</ul> : <p>Exchange-wide coverage awaits a dated reconciliation file.</p>}
        <div className="apex-brief-controls">
          <label>Search name, symbol, venue or ISIN<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <label><input type="checkbox" checked={onlyEtfs} onChange={(event) => setOnlyEtfs(event.target.checked)} /> ETFs only</label>
        </div>
        {results?.length ? <ul>{results.slice(0, 50).map((entry) => <li key={`${entry.venue}|${entry.listing_id}`}>
          <strong>{entry.symbol}</strong> · {entry.name} · {entry.venue} · {entry.kind} · {entry.status}
          {entry.benchmark && ` · Benchmark ${entry.benchmark}`} · <a href={entry.url}>{entry.source}</a> · {entry.as_of}
        </li>)}</ul> : <p>No matching imported listings.</p>}
        {(results?.length ?? 0) > 50 && <p>Showing the first 50 matches. Refine the search to find more.</p>}
      </section>
      <section aria-labelledby="brief-news">
        <h2 id="brief-news">Announcement timeline</h2>
        {data.news.length ? <ul>{data.news.map((item) => <li key={item.url}>
          <a href={item.url}>{item.title}</a> · {item.source} · Published {item.published_at} · Received {item.received_at}
        </li>)}</ul> : <p>No announcements recorded for this view.</p>}
      </section>
      <section aria-labelledby="brief-sources">
        <h2 id="brief-sources">Source status</h2>
        {data.replay ? <p>Replay uses the observations received by the selected time.</p> : <ul>
          {Object.values(data.sources).map((source) => <li key={source.name}>
            <a href={source.url}>{source.name}</a> · {source.status} {source.success_at && `· Last success ${source.success_at}`}
          </li>)}
        </ul>}
      </section>
    </>}
  </main>;
}
