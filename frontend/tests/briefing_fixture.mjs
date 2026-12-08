const evidence = { source: 'Example source', url: 'https://example.com/records', received_at: '2025-01-07T12:00:00Z' };
const latest = { ...evidence, close: 204, session: '2025-01-07', completed_at: '2025-01-07T15:30:00+05:30', quality: 'fixture' };
const previous = { ...latest, close: 200, session: '2025-01-06', completed_at: '2025-01-06T15:30:00+05:30' };

export function briefingFixture(replay = false) {
  return {
    as_of: '2025-01-07T12:00:00Z',
    replay,
    markets: [
      { symbol: 'NIFTY 50', name: 'Nifty 50', unit: 'points', status: 'unavailable', venue: 'NSE',
        latest: null, previous: null, change_pct: null, next_close: null },
      { symbol: 'NIFTYBEES', name: 'Nippon India ETF Nifty 50 BeES', unit: 'INR', status: 'stale', venue: 'NSE',
        latest, previous, change_pct: 2, next_close: null },
    ],
    listings: [{ ...evidence, venue: 'NSE', listing_id: 'one', symbol: 'NIFTYBEES', name: 'Nippon India ETF',
      kind: 'ETF', status: 'active', as_of: '2025-01-07' }],
    news: [{ ...evidence, title: replay ? 'Original announcement' : 'Corrected announcement',
      published_at: '2025-01-07T10:00:00Z' }],
    scenarios: [{ ...evidence, origin_at: '2025-01-07T12:00:00Z', target: '2025-01-07',
      reference: 100, actual: replay ? null : 106, status: replay ? 'pending' : 'graded', absolute_error: 6 }],
    sources: { kraken: { ...evidence, name: 'Kraken public OHLC', status: 'degraded' } },
  };
}
