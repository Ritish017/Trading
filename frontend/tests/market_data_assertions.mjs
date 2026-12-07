import assert from 'node:assert/strict';

const simulatedSources = new Set(['MOCK', 'DEV_MOCK', 'SIMULATED', 'SYNTHETIC']);
const knownProviders = new Set(['UPSTOX', 'DHAN', 'FYERS', 'YAHOO_FINANCE', 'BINANCE', 'KRAKEN']);
const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;

export function assertQuote(quote, { now = Date.now() } = {}) {
  assert.ok(quote && typeof quote.symbol === 'string' && quote.symbol.trim(), 'expected a symbol');
  if (quote.market_data_status === 'UNAVAILABLE' && quote.ltp == null) {
    assert.equal(quote.is_live, false);
    return 'unavailable';
  }
  assert.ok(positive(quote.ltp), 'expected a positive finite quote');
  assert.ok(positive(quote.provider_timestamp), 'missing provider timestamp');
  assert.ok(positive(quote.received_timestamp), 'missing receipt timestamp');
  assert.ok(quote.provider_timestamp <= quote.received_timestamp + 5, 'provider timestamp precedes receipt');
  assert.ok(quote.received_timestamp <= now / 1000 + 5, 'quote receipt timestamp is in the future');
  assert.ok(Number.isFinite(quote.data_age_seconds) && quote.data_age_seconds >= 0, 'invalid quote age');
  assert.ok(typeof quote.is_live === 'boolean' && typeof quote.is_stale === 'boolean', 'missing freshness flags');
  const provider = String(quote.provider).toUpperCase();
  if (quote.provider_mode === 'SIMULATED' || simulatedSources.has(provider)) {
    assert.equal(quote.is_live, false, 'simulated quote must not claim live status');
    assert.notEqual(quote.market_data_status, 'LIVE');
    return 'simulated';
  }
  assert.ok(knownProviders.has(provider), 'quote provider is unknown');
  assert.ok(typeof quote.instrument_key === 'string' && quote.instrument_key.includes('|'), 'missing canonical instrument identity');
  if (!quote.is_live) {
    assert.notEqual(quote.market_data_status, 'LIVE');
    return 'provider-reported non-live';
  }
  assert.equal(quote.provider_mode, 'AUTHENTIC_LIVE');
  assert.equal(quote.market_data_status, 'LIVE');
  assert.equal(quote.market_session_open, true);
  assert.equal(quote.is_stale, false);
  assert.ok(quote.data_age_seconds <= 120 && now / 1000 - quote.provider_timestamp <= 125, 'live quote is stale');
  return 'provider-reported live';
}

export function candleTimestamp(candle) {
  const value = candle.timestamp ?? candle.time;
  return typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : Date.parse(value);
}

export function assertCandles(candles, { allowEmpty = false, now = Date.now() } = {}) {
  assert.ok(Array.isArray(candles), 'expected an array of candles');
  if (!allowEmpty) assert.ok(candles.length, 'no candle data returned');
  let previous = -Infinity;
  return candles.map((row) => {
    const timestamp = candleTimestamp(row);
    assert.ok(timestamp > 0 && timestamp <= now + 5000 && timestamp > previous, 'candles are duplicated, out of order, or future dated');
    previous = timestamp;
    const { open, high, low, close, volume } = row;
    assert.ok([open, high, low, close].every(positive), 'invalid candle price');
    assert.ok(low <= Math.min(open, close) && high >= Math.max(open, close), 'invalid OHLC bounds');
    assert.ok(typeof volume === 'number' && Number.isFinite(volume) && volume >= 0, 'invalid candle volume');
    const source = String(row.source ?? row.provider ?? '').toUpperCase();
    assert.ok(knownProviders.has(source) || simulatedSources.has(source), 'missing or unrecognized candle provenance');
    if (simulatedSources.has(source)) assert.notEqual(row.is_live, true, 'simulated candle must not claim live provenance');
    return source;
  });
}

export function assertMatchesReference(candles, reference, { intervalMs, now = Date.now() }) {
  const referenceByTime = new Map(reference.map((candle) => [candleTimestamp(candle), candle]));
  const overlapping = candles.filter((candle) =>
    candleTimestamp(candle) + intervalMs <= now && referenceByTime.has(candleTimestamp(candle)));
  assert.ok(overlapping.length >= 3, 'need at least three matching completed candles in the reference');
  for (const candle of overlapping) {
    const expected = referenceByTime.get(candleTimestamp(candle));
    for (const field of ['open', 'high', 'low', 'close']) {
      assert.ok(Math.abs(candle[field] - expected[field]) <= 0.005, 'reference mismatch for ' + field);
    }
    assert.equal(candle.volume, expected.volume, 'reference volume mismatch');
  }
  return overlapping.length;
}
