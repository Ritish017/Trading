import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertCandles, assertMatchesReference, assertQuote } from './market_data_assertions.mjs';

const now = 1796634400000;
const quote = { symbol: 'RELIANCE.NS', instrument_key: 'NSE_EQ|TEST', ltp: 123,
  provider: 'UPSTOX', provider_mode: 'AUTHENTIC_LIVE', market_data_status: 'LIVE',
  is_live: true, is_stale: false, market_session_open: true, data_age_seconds: 10,
  received_timestamp: now / 1000, provider_timestamp: now / 1000 - 10 };
const candle = { timestamp: now / 1000 - 300, open: 120, high: 126, low: 119, close: 123, volume: 500, source: 'UPSTOX' };

test('quote data distinguishes unavailable, simulated, provider-reported live and non-live', () => {
  assert.equal(assertQuote(quote, { now }), 'provider-reported live');
  assert.equal(assertQuote({ ...quote, is_live: false, market_data_status: 'MARKET_CLOSED' }, { now }), 'provider-reported non-live');
  assert.equal(assertQuote({ ...quote, provider: 'MOCK', provider_mode: 'SIMULATED', market_data_status: 'SIMULATED', is_live: false }, { now }), 'simulated');
  assert.equal(assertQuote({ symbol: quote.symbol, ltp: null, is_live: false, market_data_status: 'UNAVAILABLE' }, { now }), 'unavailable');
});

test('quote data rejects contradictory simulated and stale live prices', () => {
  assert.throws(() => assertQuote({ ...quote, provider: 'MOCK' }, { now }), /simulated/);
  assert.throws(() => assertQuote({ ...quote, provider_timestamp: now / 1000 - 500 }, { now }), /stale/);
  assert.throws(() => assertQuote({ ...quote, provider_timestamp: now / 1000 + 60 }, { now }), /timestamp/);
  assert.throws(() => assertQuote({ ...quote, provider: 'UNKNOWN' }, { now }), /provider/);
});

test('candle data checks order, timestamps, OHLC, volume and provenance', () => {
  assert.deepEqual(assertCandles([candle, { ...candle, timestamp: now / 1000 }], { now }), ['UPSTOX', 'UPSTOX']);
  assert.throws(() => assertCandles([candle, candle], { now }), /duplicated/);
  assert.throws(() => assertCandles([{ ...candle, high: 110 }], { now }), /OHLC/);
  assert.throws(() => assertCandles([{ ...candle, volume: -1 }], { now }), /volume/);
  assert.throws(() => assertCandles([{ ...candle, source: undefined }], { now }), /provenance/);
  assert.throws(() => assertCandles([{ ...candle, source: 'MOCK', is_live: true }], { now }), /simulated/);
});

test('independent data comparison requires matching completed candles', () => {
  const reported = [3, 2, 1, 0].map((offset) => ({ ...candle, timestamp: now / 1000 - offset * 300 }));
  const independent = reported.slice(0, 3).map(({ source, ...bar }) => bar);
  assert.equal(assertMatchesReference(reported, independent, { intervalMs: 300000, now }), 3);
  assert.throws(() => assertMatchesReference(reported, independent.slice(0, 2), { intervalMs: 300000, now }), /three matching/);
  independent[0].close += 0.01;
  assert.throws(() => assertMatchesReference(reported, independent, { intervalMs: 300000, now }), /reference mismatch/);
});

const baseUrl = process.env.APEX_DATA_BASE_URL;
test('read-only deployed equity data probe checks feed, quote and candle evidence', { skip: !baseUrl }, async () => {
  const base = new URL(baseUrl);
  assert.equal(base.protocol, 'https:', 'use the HTTPS deployment URL');
  assert.ok(!base.username && !base.password && !base.search, 'use an unauthenticated deployment URL');
  async function read(path) {
    const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(12000) });
    assert.equal(response.status, 200, path);
    return response.json();
  }
  const [health, canonical, history] = await Promise.all([
    read('/health/data-feed'),
    read('/api/market/canonical/RELIANCE.NS'),
    read('/api/market/candles/RELIANCE.NS?interval=5m&count=10&adjustment_mode=RAW'),
  ]);
  const kind = assertQuote(canonical);
  assert.match(canonical.symbol, /^RELIANCE(?:\.NS)?$/);
  assert.match(history.symbol, /^RELIANCE(?:\.NS)?$/);
  assert.equal(history.interval, '5m');
  const sources = assertCandles(history.candles);
  assert.equal(typeof health.is_live, 'boolean');
  if (health.mode === 'SIMULATED') assert.notEqual(kind, 'provider-reported live');
  assert.match(kind, /^provider-reported/, 'deployment did not return a provider-reported quote');
  assert.ok(sources.every((source) => !/MOCK|SIMULATED|SYNTHETIC/.test(source)), 'deployment returned simulated candles');
  const referencePath = process.env.APEX_REFERENCE_CANDLES;
  let independentlyMatchedCandles = null;
  if (referencePath) {
    const reference = JSON.parse(await readFile(referencePath, 'utf8'));
    assert.equal(reference.symbol, history.symbol);
    assert.equal(reference.interval, history.interval);
    assert.equal(reference.adjustment_mode, 'RAW');
    assertCandles(reference.candles);
    independentlyMatchedCandles = assertMatchesReference(history.candles, reference.candles, { intervalMs: 300000 });
  }
  console.log(JSON.stringify({
    quote: kind, provider: canonical.provider, sources: [...new Set(sources)],
    sample: sources.length, independentlyMatchedCandles,
  }));
});
