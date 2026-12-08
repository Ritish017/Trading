import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { assertCandles } from './market_data_assertions.mjs';
import { briefingFixture } from './briefing_fixture.mjs';

const modulePath = process.env.APEX_PLAYWRIGHT_MODULE;
const { chromium, devices } = modulePath
  ? await import(pathToFileURL(resolve(modulePath, 'index.mjs')).href)
  : await import('playwright');
const indiaDist = resolve(process.env.APEX_INDIA_DIST ?? 'frontend/dist');
const cryptoDist = resolve(
  process.env.APEX_CRYPTO_DIST ?? (existsSync(resolve('frontend/dist/crypto/index.html')) ? 'frontend/dist/crypto' : 'crypto/dist')
);
const origin = 'https://apex.test';
const demoKey = 'playwright-demo-fixture';
let browser;

before(async () => {
  await Promise.all([access(resolve(indiaDist, 'index.html')), access(resolve(cryptoDist, 'index.html'))]);
  browser = await chromium.launch({
    channel: process.env.APEX_BROWSER_CHANNEL || undefined,
    timeout: 20_000,
  });
});

after(async () => { await browser?.close(); });

async function serveBuild(route, pathname) {
  if (pathname === '/' || pathname === '/crypto/') {
    const dist = pathname === '/' ? indiaDist : cryptoDist;
    return route.fulfill({ path: resolve(dist, 'index.html'), contentType: 'text/html' });
  }
  if (pathname.startsWith('/assets/') || pathname.startsWith('/crypto/assets/')) {
    const builds = pathname.startsWith('/crypto/assets/') ? [cryptoDist] : [indiaDist, cryptoDist];
    for (const dist of builds) {
      const path = resolve(dist, 'assets', basename(pathname));
      try {
        await access(path);
        return route.fulfill({ path });
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
  }
  return route.fulfill({ status: 404, body: '' });
}

async function withPage(run, options = {}) {
  const context = await browser.newContext(options);
  const state = { controls: { configured: true, all: false, india: false, crypto: false }, writes: [], failWrite: false,
    replayCandles: [], quotes: [], feed: null, cryptoStatus: { status: 'RUNNING', decisions: [] },
    balance: 0, position: null, orderReplies: [], orders: [], closes: [], backtest: null, signalScan: null, cryptoCandles: null,
    customHandler: null };
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await context.routeWebSocket('**/*', (socket) => socket.close());
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === 'https://api.binance.com' && url.pathname === '/api/v3/klines' && state.cryptoCandles) {
      return route.fulfill({ json: state.cryptoCandles, headers: { 'Access-Control-Allow-Origin': origin } });
    }
    if (url.origin !== origin) return route.fulfill({ status: 503, body: '' });
    if (url.pathname === '/api/market-briefing' && !state.failBriefing) {
      return route.fulfill({ json: briefingFixture(url.searchParams.has('as_of')) });
    }
    if (url.pathname === '/api/paper/automation') {
      if (request.headers()['x-api-key'] !== demoKey) return route.fulfill({ status: 401, json: {} });
      if (request.method() === 'POST') {
        const change = request.postDataJSON();
        state.writes.push(change);
        if (state.failWrite) return route.fulfill({ status: 503, json: {} });
        state.controls[change.market] = change.paused;
      }
      return route.fulfill({ json: state.controls });
    }
    if (url.pathname === '/api/crypto-paper/status') {
      return route.fulfill({ json: state.cryptoStatus });
    }
    if (url.pathname === '/health/data-feed' && state.feed) {
      return route.fulfill({ json: state.feed });
    }
    if (url.pathname === '/api/market/quotes' && state.quotes.length) {
      return route.fulfill({ json: state.quotes });
    }
    if (url.pathname === '/api/paper/positions') {
      return route.fulfill({ json: { available_capital: state.balance, positions: state.position ? [state.position] : [] } });
    }
    if (url.pathname === '/api/paper/order' && request.method() === 'POST') {
      state.orders.push(request.postDataJSON());
      const reply = state.orderReplies.shift();
      if (!reply) return route.fulfill({ status: 503, json: { detail: 'Unexpected paper order' } });
      if (reply.body.status === 'FILLED') {
        state.position = reply.body.position;
        state.balance = reply.body.available_capital;
      }
      return route.fulfill({ status: reply.status, json: reply.body });
    }
    if (url.pathname === '/api/paper/close/test-position' && request.method() === 'POST') {
      state.closes.push(request.postDataJSON());
      state.position = null;
      state.balance = 100000;
      return route.fulfill({ json: { status: 'CLOSED', available_capital: state.balance } });
    }
    if (url.pathname === '/api/signals/scan' && state.signalScan) {
      return route.fulfill({ json: state.signalScan });
    }
    if (url.pathname === '/api/backtest/run' && state.backtest) {
      return route.fulfill({ json: state.backtest });
    }
    if (url.pathname.startsWith('/api/market/candles/') && url.searchParams.get('count') === '60') {
      return route.fulfill({ json: { candles: state.replayCandles } });
    }
    if (url.pathname === '/api/commodities/quotes') {
      return route.fulfill({ json: {
        GOLD: { quote: { ltp: 72000, source: 'FIXTURE', market_status: 'OPEN' }, integrity: { is_valid: true } },
        SILVER: { quote: { ltp: 123456 }, integrity: { is_valid: false, verdict: 'STALE' } },
        CRUDEOIL: null,
      } });
    }
    if (state.customHandler) {
      const handled = await state.customHandler(route, request, url);
      if (handled !== false) return;
    }
    if (url.pathname.startsWith('/api/') || url.pathname === '/health') {
      return route.fulfill({ status: 503, json: { detail: 'Unavailable in browser fixture' } });
    }
    return serveBuild(route, url.pathname);
  });
  try {
    await run(page, state);
    assert.deepEqual(errors, [], 'The page should have no uncaught JavaScript errors');
  } finally {
    await context.close();
  }
}

async function saveDemoKey(page) {
  await page.getByLabel('APEX account key').fill(demoKey);
  await page.getByRole('button', { name: 'Save or clear key' }).click();
}

for (const [viewport, options] of [['desktop', {}], ['mobile', devices['iPhone 13']]]) {
  test(`Today shows evidence, revisions and recovery on ${viewport}`, async () => {
    await withPage(async (page, state) => {
      state.failBriefing = true;
      await page.goto(origin + '/');
      await page.getByRole('alert').getByText('Briefing unavailable.').waitFor();
      state.failBriefing = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.getByText('Stale observation', { exact: false }).waitFor();
      await page.getByText('Completed prices unavailable.', { exact: true }).waitFor();
      await page.getByText('Source and calculation', { exact: true }).click();
      await page.getByRole('table').getByText('204 INR').waitFor();
      await page.getByRole('link', { name: 'Corrected announcement' }).waitFor();
      await page.getByText('Absolute error 6 USD', { exact: false }).waitFor();
      const search = page.getByRole('searchbox');
      await search.fill('unknown');
      await page.getByText('No matching imported listings.').waitFor();
      await search.fill('niftybees');
      await page.getByRole('checkbox', { name: 'ETFs only' }).check();
      await page.getByText('NIFTYBEES', { exact: true }).waitFor();
      await page.getByLabel('Replay time', { exact: false }).fill('2025-01-07T12:00');
      await page.getByRole('button', { name: 'Show replay' }).click();
      await page.getByRole('link', { name: 'Original announcement' }).waitFor();
      await page.getByText('Pending', { exact: false }).waitFor();
      await page.getByRole('button', { name: 'Return to latest' }).click();
      await page.getByRole('link', { name: 'Corrected announcement' }).waitFor();
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert(fits, 'Today should not overflow the viewport');
    }, options);
  });
}

test('Today refresh sources handles 503 failure cleanly and updates cards, ETF comparison, and breadth on success', async () => {
  await withPage(async (page, state) => {
    let failRefresh = true;
    state.customHandler = async (route, request, url) => {
      if (url.pathname === '/api/market-briefing/refresh' && request.method() === 'POST') {
        if (failRefresh) {
          await route.fulfill({ status: 503, json: { detail: 'Collector temporarily unavailable' } });
          return true;
        }
        const populated = briefingFixture(false);
        populated.markets[0] = {
          symbol: 'NIFTY 50',
          name: 'Nifty 50',
          venue: 'NSE',
          kind: 'index',
          unit: 'points',
          status: 'recent',
          latest: { close: 25921.2, session: '2026-12-07', completed_at: '2026-12-07T15:30:00+05:30', quality: 'provider_reported', basis: 'unadjusted', source: 'Yahoo Finance', url: 'https://finance.yahoo.com/quote/%5ENSEI', received_at: '2026-12-07T15:31:00+05:30' },
          previous: { close: 25698.9, session: '2026-12-04', completed_at: '2026-12-04T15:30:00+05:30', quality: 'provider_reported', basis: 'unadjusted', source: 'Yahoo Finance', url: 'https://finance.yahoo.com/quote/%5ENSEI', received_at: '2026-12-07T15:31:00+05:30' },
          change_pct: 0.865,
          next_close: '2026-12-08T15:30:00+05:30',
        };
        populated.etf_comparison = { from: '2026-12-03', to: '2026-12-04', etf_pct: 0.43, index_pct: 0.2, difference_pp: 0.23 };
        populated.breadth = [
          { session: '2026-12-07', universe: 'NIFTY 50', eligible: 50, advanced: 18, declined: 30, unchanged: 2, quality: 'imported', source: 'NSE', url: 'https://www.nseindia.com', received_at: '2026-12-07T16:00:00+05:30' },
          { session: '2026-12-04', universe: 'NIFTY 50', eligible: 50, advanced: 24, declined: 24, unchanged: 2, quality: 'imported', source: 'NSE', url: 'https://www.nseindia.com', received_at: '2026-12-04T16:00:00+05:30' },
        ];
        await route.fulfill({ json: { refreshed_at: new Date().toISOString(), sources_updated: { kraken: true, india: true, rbi: true }, briefing: populated } });
        return true;
      }
      return false;
    };

    await page.goto(origin + '/#today');
    await page.getByRole('link', { name: 'Corrected announcement' }).waitFor();
    const refreshBtn = page.getByRole('button', { name: 'Refresh sources', exact: true });
    await refreshBtn.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('alert').getByText(/Collector temporarily unavailable/).waitFor();
    // Existing cards remain visible on failed refresh
    await page.getByRole('link', { name: 'Corrected announcement' }).waitFor();

    failRefresh = false;
    await refreshBtn.click();
    await page.getByText('25,921.2 points').first().waitFor();
    await page.getByText(/NIFTYBEES and Nifty 50 from 2026-12-03 to 2026-12-04/).waitFor();
    await page.getByText(/18 of 50 eligible instruments rose/).waitFor();
    assert.equal(await page.getByRole('alert').count(), 0);
  });
});

test('desktop workspace navigation saves and reloads preferences through the UI', async () => {
  await withPage(async (page) => {
    await page.goto(origin + '/#setup');
    const watchlist = page.getByLabel('Crypto watchlist');
    await watchlist.fill('BTC/USDT');
    await page.getByRole('button', { name: 'Save setup' }).click();
    await page.getByText('Setup saved.', { exact: true }).waitFor();
    await page.reload();
    assert.equal(await watchlist.inputValue(), 'BTC/USDT');
    const link = page.getByRole('link', { name: 'Crypto', exact: true });
    await link.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL('**/#crypto');
    await page.getByText('Crypto paper worker · RUNNING', { exact: true }).waitFor();
    assert.equal(await link.getAttribute('aria-current'), 'page');
    const frame = page.locator('iframe[title="APEX Crypto workspace"]');
    assert.equal(new URL(await frame.getAttribute('src')).searchParams.get('watchlist'), 'BTC/USDT');
    await frame.contentFrame().locator('#root > *').first().waitFor({ state: 'attached' });
  });
});

test('pause shows success and preserves the prior state if saving fails', async () => {
  await withPage(async (page, state) => {
    await page.goto(origin + '/#setup');
    await page.getByText('Worker controls unavailable. Check account access and connection.').waitFor();
    await saveDemoKey(page);
    await page.getByRole('button', { name: /^Crypto.*Pause$/ }).click();
    const resume = page.getByRole('button', { name: /^Crypto.*Resume$/ });
    await resume.waitFor();
    await page.getByText('Worker control saved.', { exact: true }).waitFor();
    state.failWrite = true;
    await resume.click();
    await page.getByText('The worker control could not be saved.', { exact: true }).waitFor();
    assert.equal(await resume.isEnabled(), true);
    assert.deepEqual(state.writes, [{ market: 'crypto', paused: true }, { market: 'crypto', paused: false }]);
  });
});

test('mobile MCX monitor exposes valid prices and hides stale quotes', async () => {
  await withPage(async (page) => {
    await page.goto(origin + '/#india');
    await page.getByText('MCX commodity monitor', { exact: true }).click();
    const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Contract', exact: true }) });
    const gold = table.getByRole('row', { name: /GOLD/ });
    await gold.getByText('72,000', { exact: true }).waitFor();
    await table.getByRole('row', { name: /SILVER/ }).getByText('STALE', { exact: true }).waitFor();
    assert.equal(await table.getByText('1,23,456', { exact: true }).count(), 0);
    await table.getByRole('row', { name: /CRUDEOIL/ }).waitFor();
    const monitor = page.locator('.apex-commodity-scroll');
    assert.equal(await monitor.evaluate((element) => getComputedStyle(element).overflowX), 'auto');
  }, devices['Pixel 7']);
});

test('all India modules open through visible navigation controls', async () => {
  await withPage(async (page) => {
    await page.goto(origin + '/#india');
    const views = [
      [/^Trading Terminal$/, 'NSE Watchlist'],
      [/^Intelligence & Commodities/, 'Commodity & Macro Intelligence'],
      [/^Institutional Flow$/, 'FII & DII Institutional Net Flows'],
      [/^Signal Center/, 'No qualified signals'],
      [/^Autonomous Bot & F&O/, 'NIFTY 50 Autonomous Quant Bot'],
      [/^Portfolio & Risk/, 'No active paper trading positions.'],
      [/^Quant Research Lab/, 'No candle history available for chart rendering'],
      [/^Backtest & Replay$/, 'Candle-by-Candle Market Replay'],
      [/^Research Factory/, 'RESEARCH DECISION ENGINE'],
      [/^Fundamentals$/, 'Factor Scorecard'],
      [/^Academy$/, 'Quant Trading Academy'],
      [/^Telemetry/, 'LIVE QUANT RESEARCH COMMAND CENTER'],
    ];
    for (const [name, text] of views) {
      await page.getByRole('button', { name }).click({ timeout: 8000 });
      await page.getByText(text, { exact: false }).first().waitFor({ timeout: 8000 });
    }
  });
});

test('paper order ticket opens and prevents submission without a quote', async () => {
  await withPage(async (page) => {
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: 'Paper Order Terminal', exact: true }).click();
    await page.getByRole('button', { name: 'New Order', exact: true }).click();
    await page.getByRole('heading', { name: 'NSE Paper Order Terminal' }).waitFor();
    await page.getByText('Quote unavailable', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Execute BUY Order/ }).isEnabled(), false);
    await page.getByRole('button', { name: 'SELL (Short / MIS)', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: /Execute SELL Order/ }).isEnabled(), false);
    const dialog = page.getByRole('dialog', { name: 'NSE Paper Order Terminal' });
    await dialog.getByRole('button', { name: 'Close paper order' }).waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate((element) => element.contains(document.activeElement)), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.getByRole('button', { name: 'New Order', exact: true }).evaluate(
      (element) => element === document.activeElement), true);
  });
});

test('responsive setup, India and Crypto layouts render at phone, tablet and desktop widths', async () => {
  for (const width of [320, 390, 768, 1440]) {
    await withPage(async (page) => {
      await page.goto(origin + '/#setup');
      await page.getByRole('heading', { name: 'Trading Setup' }).waitFor();
      const measurements = [];
      for (const workspace of ['Trading Setup', 'India Trading', 'Crypto']) {
        await page.getByRole('link', { name: workspace, exact: true }).click();
        const cryptoFrame = page.frameLocator('iframe[title="APEX Crypto workspace"]');
        if (workspace === 'India Trading') await page.getByText('NSE Watchlist', { exact: true }).waitFor({ timeout: 8000 });
        if (workspace === 'Crypto') {
          await cryptoFrame.getByRole('button', { name: 'Terminal Dashboard' }).waitFor({ timeout: 10000 });
          for (const name of ['Technical Indicators Engine', 'Dual Executive Council', 'Terminal Dashboard']) {
            const tab = cryptoFrame.getByRole('button', { name, exact: true });
            await tab.click({ timeout: 8000 });
            assert.equal(await tab.getAttribute('aria-pressed'), 'true');
          }
        }
        const readLayout = (root) => {
          const doc = root.ownerDocument || root;
          return {
            width: doc.documentElement.clientWidth,
            overflowPx: Math.max(0, doc.documentElement.scrollWidth - doc.documentElement.clientWidth),
          };
        };
        const root = page.locator('html');
        const layout = await root.evaluate(readLayout);
        if (workspace === 'Crypto') layout.frame = await cryptoFrame.locator('html').evaluate(readLayout);
        measurements.push({ workspace, ...layout });
      }
      for (const layout of measurements) {
        assert.equal(layout.overflowPx, 0, layout.workspace + ' page overflow at ' + width + ' px');
        if (layout.frame) assert.equal(layout.frame.overflowPx, 0, 'Crypto iframe overflow at ' + width + ' px');
      }
    }, { viewport: { width, height: width >= 768 ? 900 : 780 } });
  }
});

test('research workflow surfaces the backtest error and opens replay', async () => {
  await withPage(async (page) => {
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: /^Quant Research Lab/ }).click();
    await page.getByRole('button', { name: 'Backtest & Replay', exact: true }).click();
    const strategy = page.locator('select').filter({ has: page.getByRole('option', { name: /Opening Range/ }) });
    const days = page.getByText('Lookback Period (Days)', { exact: true }).locator('..').locator('input');
    await strategy.selectOption('ORB_BREAKOUT');
    await days.fill('42');
    const sent = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/backtest/run');
    await page.getByRole('button', { name: 'Execute Event-Driven Backtest', exact: true }).click();
    const payload = (await sent).postDataJSON();
    assert.ok(payload.symbol);
    assert.equal(payload.strategy_id, 'ORB_BREAKOUT');
    assert.equal(payload.lookback_days, 42);
    await page.getByText('Backtest Execution Notice', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Launch Replay Player', exact: true }).click();
    await page.getByRole('heading', { name: 'Market Replay Simulator' }).waitFor();
    await page.getByText('Historical candles are unavailable for this symbol.', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Start Replay' }).isEnabled(), false);
    assert.equal(await page.getByText(/^Progress:/).count(), 0);
    await page.getByRole('button', { name: 'Close Simulator', exact: true }).click();
    await page.getByRole('heading', { name: 'Market Replay Simulator' }).waitFor({ state: 'hidden' });
    await page.locator('footer').getByText('FEED OFFLINE', { exact: true }).waitFor();
    assert.equal(await page.locator('footer').getByText('SYSTEM OK', { exact: true }).count(), 0);
  });
});

test('replay reveals loaded candles in chronological order', async () => {
  await withPage(async (page, state) => {
    state.replayCandles = [
      { timestamp: 1796634300, open: 20, high: 24, low: 19, close: 22, source: 'FIXTURE' },
      { timestamp: 1796634000, open: 10, high: 14, low: 9, close: 12, source: 'FIXTURE' },
    ];
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: /^Quant Research Lab/ }).click();
    await page.getByRole('button', { name: 'Backtest & Replay', exact: true }).click();
    await page.getByRole('button', { name: 'Launch Replay Player', exact: true }).click();
    await page.getByText('Progress: 0 / 2 Candles', { exact: true }).waitFor();
    assert.equal(await page.getByText(/Close 22/).count(), 0);
    await page.getByRole('button', { name: 'Start Replay', exact: true }).click();
    await page.getByText(/Open 10 .* Close 12/).waitFor();
    assert.equal(await page.getByText(/Close 22/).count(), 0);
    await page.getByText(/Open 20 .* Close 22/).waitFor();
    await page.getByText('Progress: 2 / 2 Candles', { exact: true }).waitFor();
  });
});

test('India identifies a simulated price feed and stops claiming it when status goes offline', async () => {
  await withPage(async (page, state) => {
    state.feed = { status: 'CONNECTED', mode: 'LIVE', active_provider: 'MOCK', is_live: true };
    await page.goto(origin + '/#india');
    await page.getByText('SIMULATED MARKET DATA', { exact: true }).waitFor();
    assert.equal(await page.getByText('LIVE MARKET FEED', { exact: true }).count(), 0);
    state.feed = null;
    await page.getByText('LIVE FEED UNAVAILABLE', { exact: true }).waitFor({ timeout: 9000 });
  });
});

test('paper order rejection, retry, fill and close reconcile the visible portfolio', async () => {
  await withPage(async (page, state) => {
    state.balance = 100000;
    state.quotes = [{ symbol: 'RELIANCE.NS', ltp: 123.45, previous_close: 121, provider: 'MOCK',
      provider_mode: 'SIMULATED', market_data_status: 'SIMULATED', provider_timestamp: Math.floor(Date.now() / 1000) }];
    const position = { id: 'test-position', symbol: 'RELIANCE.NS', companyName: 'Reliance',
      side: 'BUY', type: 'BUY', productType: 'CNC (Delivery)', quantity: 2,
      entryPrice: 123.45, currentPrice: 123.45, unrealizedPnL: 0, unrealizedPnLPercent: 0 };
    state.orderReplies = [
      { status: 200, body: { status: 'REJECTED', reason: 'Fixture restriction' } },
      { status: 503, body: { detail: 'Fixture timeout' } },
      { status: 200, body: { status: 'FILLED', position, available_capital: 99753.10 } },
    ];
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: 'Paper Order Terminal', exact: true }).click();
    await page.getByRole('button', { name: 'New Order', exact: true }).click();
    const ticket = page.getByRole('dialog', { name: 'NSE Paper Order Terminal' });
    await ticket.getByLabel('Order Quantity (Shares):').fill('2');
    const order = ticket.getByRole('button', { name: 'Execute BUY Order (2 Shares)', exact: true });
    for (const expected of [/Order Rejected.*Fixture restriction/, /Failed to place.*Fixture timeout/]) {
      const result = page.waitForEvent('dialog').then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        assert.match(message, expected);
      });
      await order.click();
      await result;
      assert.equal(await page.getByRole('button', { name: 'Positions (0)', exact: true }).count(), 1);
    }
    await order.click();
    await ticket.getByRole('heading', { name: 'Active Paper Positions' }).waitFor();
    assert.equal(state.orders.length, 3);
    assert.notEqual(state.orders[0].idempotency_key, state.orders[1].idempotency_key);
    assert.equal(state.orders[1].idempotency_key, state.orders[2].idempotency_key);
    assert.equal(state.orders[2].price, 123.45);
    assert.equal(state.orders[2].quantity, 2);
    await ticket.getByRole('button', { name: 'Close paper order' }).click();
    await page.getByRole('button', { name: 'Positions (1)', exact: true }).waitFor();
    await page.getByRole('row', { name: /RELIANCE/ }).getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByText('No active paper trading positions.', { exact: true }).waitFor();
    assert.deepEqual(state.closes, [{ close_price: 123.45 }]);
  });
});

test('backtest results render the returned metrics and preserve zero values', async () => {
  await withPage(async (page, state) => {
    state.backtest = { status: 'SUCCESS', netProfit: 125, totalTrades: 4, totalReturnPct: 0,
      winRate: 0, profitFactor: 0, sharpeRatio: 0, walk_forward_status: 'INSUFFICIENT' };
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: /^Quant Research Lab/ }).click();
    await page.getByRole('button', { name: 'Backtest & Replay', exact: true }).click();
    await page.getByRole('button', { name: 'Execute Event-Driven Backtest', exact: true }).click();
    await page.getByText('INSUFFICIENT', { exact: true }).waitFor();
    await page.getByText(/Total return: 0% across 4 executed trades/).waitFor();
    assert.equal(await page.getByText('Backtest Execution Notice', { exact: true }).count(), 0);
  });
});

test('Crypto identifies simulated candles during a provider outage and displays paper worker evidence', async () => {
  await withPage(async (page, state) => {
    state.cryptoStatus = { status: 'DEGRADED', positions: [{ symbol: 'BTC/USDT', units: 0.2 }],
      decisions: [{ symbol: 'BTC/USDT', bar_at: 1796634300, side: '', quantity: 0, price: null, reason: 'DATA_UNAVAILABLE' }] };
    await page.goto(origin + '/#crypto');
    await page.getByText(/Crypto paper worker.*DEGRADED/).click();
    await page.getByText(/Paper holding.*BTC\/USDT/).waitFor();
    await page.getByText(/DATA UNAVAILABLE/, { exact: false }).waitFor();
    const frame = page.frameLocator('iframe[title="APEX Crypto workspace"]');
    await frame.getByText(/History: Simulated history/).waitFor({ timeout: 12000 });
    assert.equal(await frame.getByText(/History: Binance/).count(), 0);
  });
});

test('signal scan shows an error and recovers on a successful empty response', async () => {
  await withPage(async (page, state) => {
    await page.goto(origin + '/#india');
    await page.getByRole('button', { name: /^Intelligence & Commodities/ }).click();
    await page.getByRole('button', { name: /^Signal Center/ }).click();
    const scan = page.getByRole('button', { name: 'SCAN UNIVERSE', exact: true });
    await scan.click();
    await page.getByText('Scan failed: 503', { exact: true }).waitFor();
    state.signalScan = { is_market_open: true, market_regime: 'SIDEWAYS',
      qualified: [], watchlist: [], rejected: [], total_scanned: 0 };
    await scan.click();
    await page.getByText('SIDEWAYS', { exact: true }).waitFor();
    await page.getByText('No qualified signals', { exact: true }).waitFor();
    assert.equal(await page.getByText('Scan failed: 503', { exact: true }).count(), 0);
  });
});

test('Crypto distinguishes provider response from simulation and reloads the requested chart interval', async () => {
  await withPage(async (page, state) => {
    state.cryptoCandles = Array.from({ length: 250 }, (_, index) =>
      [1796634000000 - (249 - index) * 3600000, '100', '105', '95', '102', '25']);
    await page.goto(origin + '/#crypto');
    const frame = page.frameLocator('iframe[title="APEX Crypto workspace"]');
    await frame.getByText(/History: Binance spot REST/).waitFor({ timeout: 12000 });
    const request = page.waitForRequest((item) => {
      const url = new URL(item.url());
      return url.origin === 'https://api.binance.com' && url.pathname === '/api/v3/klines' &&
        url.searchParams.get('interval') === '15m';
    });
    await frame.getByRole('button', { name: '15m', exact: true }).click();
    assert.ok(new URL((await request).url()).searchParams.get('symbol'));
    await frame.getByText(/History: Binance spot REST/).waitFor({ timeout: 12000 });
  });
});

test('terminal surfaces simulated mock and disconnected feed states accurately plus keyboard watchlist and mobile layout', async () => {
  await withPage(async (page, state) => {
    state.feed = { active_provider: 'MOCK', provider_mode: 'SIMULATED', status: 'SIMULATED', is_live: false, ws_connected: false };
    state.quotes = [
      { symbol: 'RELIANCE.NS', price: 1332.6, change: 4.2, changePercent: 0.32, isNifty50: true, volume: 100000 },
      { symbol: 'TCS.NS', price: 3421.5, change: -12.0, changePercent: -0.35, isNifty50: true, volume: 50000 },
    ];
    state.replayCandles = Array.from({ length: 10 }, (_, idx) => ({
      time: 1796636400 + idx * 300,
      open: 1330 + idx,
      high: 1332 + idx,
      low: 1329 + idx,
      close: 1331 + idx,
      volume: 1000,
      source: 'MOCK',
    }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin}/#india`);
    await page.getByText(/SIMULATED · DEV MOCK/).first().waitFor();

    // Keyboard accessibility: focus favorite button & stock selector button cleanly without nested button DOM errors
    const favBtn = page.getByRole('button', { name: 'Remove TCS.NS favorite' });
    await favBtn.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Add TCS.NS favorite' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add TCS.NS favorite' }).getAttribute('aria-pressed'), 'false');

    const tcsBtn = page.locator('button', { hasText: 'TCS' }).filter({ hasText: 'Tata Consultancy' }).first();
    await tcsBtn.focus();
    await page.keyboard.press('Enter');
    assert.equal(await tcsBtn.getAttribute('aria-pressed'), 'true');

    // Mobile viewport check: zero overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 4, `India mobile layout overflow=${overflow}px`);
  });

  // Disconnected feed regression check in clean sequential page
  await withPage(async (offlinePage, offlineState) => {
    offlineState.feed = { active_provider: 'UPSTOX', provider_mode: 'UNAVAILABLE', status: 'DISCONNECTED', is_live: false, ws_connected: false };
    offlineState.quotes = [];
    await offlinePage.goto(`${origin}/#india`);
    await offlinePage.getByText('DATA DISCONNECTED').waitFor();
    await offlinePage.getByText('FEED UNAVAILABLE', { exact: true }).waitFor();
  });
});

test('intelligence commodities clears stale forecast on switch, surfaces reasoner failure with prior forecast, and gates phase4 metrics', async () => {
  await withPage(async (page, state) => {
    let failGenerate = false;
    state.customHandler = async (route, request, url) => {
      if (url.pathname === '/api/market-intelligence/forecast/GOLD_MCX') {
        await route.fulfill({
          json: {
            latest: {
              forecast_id: 'fc-gold-1',
              version: 1,
              instrument_id: 'GOLD_MCX',
              symbol: 'GOLD',
              current_price: 138500,
              currency: 'INR',
              unit: '₹/10g',
              exchange: 'MCX',
              forecast_timestamp: Math.floor(Date.now() / 1000) - 30,
              valid_until: Math.floor(Date.now() / 1000) + 3600,
              direction: 'BULLISH',
              confidence: 74,
              bullish_scenario: { price_target: 141000, probability: 55, expected_change_pct: 1.8, supporting_evidence: ['Spot support'] },
              base_scenario: { price_target: 138900, probability: 30, expected_change_pct: 0.3, supporting_evidence: ['Range consolidation'] },
              bearish_scenario: { price_target: 135800, probability: 15, expected_change_pct: -1.9, supporting_evidence: ['Yield spike'] },
              price_range: { lower: 135800, upper: 141000 },
              volatility_assessment: 'MODERATE',
              horizons: [{ horizon: '24H', expected_price: 139200, lower_bound: 137800, upper_bound: 140500, volatility_assessment: 'MODERATE' }],
              self_challenge_critique: 'Watch USDINR resistance.',
              invalidation_conditions: ['Close below 135800'],
              key_risks: ['US CPI surprise'],
              evidence_references: [{ type: 'PRICE', statement: 'Upstox MCX feed', source: 'UPSTOX', timestamp: Math.floor(Date.now() / 1000) }],
              reasoning_summary: 'GOLD thesis grounded in verified session range.',
              status: 'LIVE',
            },
            live_quote: { ltp: 138500, open: 138000, high: 139100, low: 137700, close: 138200, volume: 1200, open_interest: 4500, last_trade_time: Date.now() - 15000, market_status: 'OPEN', trading_symbol: 'GOLDM26FUT' },
          },
        });
        return true;
      }
      if (url.pathname === '/api/market-intelligence/forecast/generate/GOLD_MCX' && request.method() === 'POST') {
        if (failGenerate) {
          await route.fulfill({ status: 503, json: { detail: 'Gemini reasoner quota exhausted' } });
          return true;
        }
        await route.fulfill({ status: 503, json: { detail: 'Unexpected generate call' } });
        return true;
      }
      if (url.pathname === '/api/market-intelligence/forecast/SILVER_MCX') {
        await route.fulfill({ status: 404, json: { detail: 'No verified SILVER forecast yet' } });
        return true;
      }
      if (url.pathname === '/api/v1/validation/forecasts') {
        await route.fulfill({
          json: [{ snapshot_id: 'snap-1', forecast_id: 'fc-1', version: 1, instrument_id: 'GOLD_MCX', symbol: 'GOLD', exchange: 'MCX', asset_class: 'COMMODITY', reference_price: 138500, currency: 'INR', creation_timestamp: Math.floor(Date.now() / 1000) - 60, forecast_horizon: '24H', valid_until: Math.floor(Date.now() / 1000) + 3600, direction: 'BULLISH', confidence: 74, bullish_probability: 55, base_probability: 30, bearish_probability: 15, bull_target: 141000, base_target: 138900, bear_target: 135800, sha256_hash: 'deadbeef12345678', feed_latency: 'LIVE', thesis_summary: 'Immutable snapshot check' }],
        });
        return true;
      }
      if (url.pathname === '/api/v1/validation/evaluations') {
        await route.fulfill({ json: [] });
        return true;
      }
      if (url.pathname === '/api/v1/validation/paper-ledger') {
        await route.fulfill({ json: { trades: [], portfolio_summary: null } });
        return true;
      }
      if (url.pathname === '/api/v1/validation/analytics') {
        await route.fulfill({
          json: {
            global_metrics: { sample_size: 3, directional_accuracy_pct: 66.7, brier_score: 0.19, mean_absolute_error_pct: 0.85, expected_calibration_error: 0.08, status: 'INSUFFICIENT_DATA' },
            by_instrument: {},
            by_horizon: {},
            total_evaluations: 3,
          },
        });
        return true;
      }
      if (url.pathname === '/api/v1/validation/gate-status') {
        await route.fulfill({ json: { live_trading_locked: true, lock_reason: 'Sample < 10', consecutive_sessions_tracked: 2, required_consecutive_sessions: 5, session_gate_cleared: false, tracked_sessions: ['2026-12-06', '2026-12-07'], status_label: 'LOCKED' } });
        return true;
      }
      if (url.pathname === '/api/commodities/calendar-events') {
        await route.fulfill({ json: { events: [] } });
        return true;
      }
      return false;
    };

    await page.goto(`${origin}/#india`);
    await page.getByRole('button', { name: /Intelligence & Commodities/ }).click();
    await page.getByText('GOLD thesis grounded in verified session range.').waitFor();

    // Even when a prior forecast is visible, Run Live Reasoner error must surface role=alert
    failGenerate = true;
    await page.getByRole('button', { name: /Run Live Reasoner/ }).click();
    await page.getByRole('alert').getByText(/Gemini reasoner quota exhausted/).waitFor();

    // Switching asset chip clears prior GOLD forecast instead of leaving stale thesis on screen
    await page.getByRole('button', { name: /Silver \(MCX\)/ }).click();
    assert.equal(await page.getByText('GOLD thesis grounded in verified session range.').count(), 0);
    await page.getByRole('alert').getByText(/Forecast not yet generated for this instrument/).waitFor();

    // Phase 4 Validation Dashboard shows N/A* gating when sample_size < 10 and switches tabs
    await page.getByText('*Sample < 10 (Zero-Mock)').waitFor();
    await page.getByRole('button', { name: /Immutable Forecast Snapshots/ }).click();
    await page.getByText(/deadbeef12\.\.\.345678/).waitFor();
  });
});

test('institutional flow, signal center workflow, and autonomous bot plus option chain controls work end to end', async () => {
  await withPage(async (page, state) => {
    await page.goto(`${origin}/#setup`);
    await saveDemoKey(page);
    let failBotScan = true;
    let paperOrderStatus = 'REJECTED';
    const qualifiedSignal = {
      signal_id: 'sig-hdfc-1',
      symbol: 'HDFCBANK.NS',
      exchange: 'NSE',
      timeframe: '15m',
      direction: 'LONG',
      state: 'QUALIFIED',
      quality_grade: 'A',
      opportunity_score: 88.4,
      confidence: 82,
      entry: 1680.5,
      stop_loss: { price: 1662.0, method: '1.5x ATR' },
      targets: [{ level: 1, price: 1715.0, expected_rr: 1.9 }],
      risk_reward: 1.86,
      regime: 'TRENDING_BULL',
      regime_confidence: 84,
      regime_compatible: true,
      provenance: 'UPSTOX_REST',
      data_quality: 'VERIFIED',
      why_reasons: ['✓ Price holds VWAP'],
      invalidation_conditions: ['Break below 1662'],
      strategy_votes: [{ strategy_id: 'vwap', strategy_name: 'VWAP Trend', category: 'MOMENTUM', direction: 'LONG', confidence: 85, is_correlated_with: [] }],
      mtf_alignment: {
        timeframes: [{ timeframe: '5m', trend: 'BULLISH', rsi: 61, entry_quality: 'IDEAL' }],
        alignment_label: 'CONFIRMED BULLISH',
        confirmation_message: '5m aligned bullish',
        conflict_warnings: [],
      },
      hard_gates_passed: 14,
      hard_gates_total: 14,
      validation_gates: [{ gate_id: 'g1', gate_name: 'Liquidity', gate_type: 'HARD', result: 'PASS', evidence: 'OK' }],
    };
    state.signalScan = {
      is_market_open: true,
      market_regime: 'TRENDING_BULL',
      qualified_signals: [qualifiedSignal],
      watchlist_signals: [],
      rejected_signals: [],
      total_scanned: 1,
    };
    state.customHandler = async (route, request, url) => {
      if (url.pathname === '/api/signals/active') {
        await route.fulfill({ json: { signals: [qualifiedSignal] } });
        return true;
      }
      if (url.pathname === '/api/signals/rejected/recent') {
        await route.fulfill({ json: { rejections: [{ symbol: 'WIPRO.NS', gate_failed: 'RVOL Gate', reason: 'Volume 0.6x < 1.2x' }] } });
        return true;
      }
      if (url.pathname === '/api/signals/sig-hdfc-1/paper-trade' && request.method() === 'POST') {
        if (paperOrderStatus === 'REJECTED') {
          await route.fulfill({ json: { order_result: { status: 'REJECTED', reason: 'Risk cap reached' } } });
          return true;
        }
        await route.fulfill({ json: { order_result: { status: 'FILLED', fill_price: 1680.5 } } });
        return true;
      }
      if (url.pathname === '/api/market/fii-dii') {
        await route.fulfill({ json: { fiiCashNetCr: 1245.5, diiCashNetCr: -320.2, fiiIndexFuturesCr: 410.0, fiiIndexOptionsCr: -120.5, date: '2026-12-07' } });
        return true;
      }
      if (url.pathname === '/api/market/announcements') {
        await route.fulfill({ json: [{ id: 'sebi-1', companySymbol: 'HDFCBANK.NS', headline: 'NSE Margin Circular Update', details: 'Margin framework aligned.', timestamp: '09:15 IST', category: 'REGULATORY' }] });
        return true;
      }
      if (url.pathname === '/api/nifty-bot/status') {
        await route.fulfill({ json: { auto_trade_enabled: false, bot_state: 'IDLE', active_position: null, daily_pnl: 0, daily_drawdown_pct: 0, daily_loss_limit_pct: 2, initial_capital: 10000, active_positions_count: 0, active_positions: [], is_market_open: true, is_expiry_day: false, is_post_1pm_expiry: false } });
        return true;
      }
      if (url.pathname === '/api/news/sentiment') {
        await route.fulfill({ json: { aggregate_sentiment: 0.35, sentiment_label: 'BULLISH', high_impact_catalyst_detected: false, catalyst_summary: 'Stable macro backdrop', headline_count: 1, top_headlines: [{ title: 'IT Leads Nifty Gains', source: 'NSE', sentiment_score: 0.4, urgency: 'LOW', affected_segment: 'NIFTY_IT' }] } });
        return true;
      }
      if (url.pathname === '/api/nifty-bot/rules') {
        await route.fulfill({ json: { rules: [{ rule_id: 'r1', name: 'Opening Range Filter', regime: 'TRENDING', status: 'ACTIVE', confidence: 80, action_type: 'ENTRY', rule_description: 'Breakout check', condition_logic: 'Close > ORH', trades_applied: 5, win_count: 4, loss_count: 1, synthesized_by: 'JARVIS', generation: 1 }] } });
        return true;
      }
      if (url.pathname === '/api/nifty-bot/models') {
        await route.fulfill({ json: { fast: 'gemini-3.8-flash', pro: 'DeepSeek-V4-Flash', hasKey: true } });
        return true;
      }
      if (url.pathname === '/api/nifty-bot/scan' && request.method() === 'POST') {
        if (failBotScan) {
          await route.fulfill({ status: 503, json: { detail: 'Scanner busy' } });
          return true;
        }
        await route.fulfill({ json: { status: 'SCANNED', signal: { action: 'NO_TRADE', reason: 'Waiting for breakout confirmation' } } });
        return true;
      }
      if (url.pathname.startsWith('/api/market/option-chain/')) {
        const strikes = Array.from({ length: 25 }, (_, i) => {
          const strike = 24000 + i * 50;
          return {
            strike,
            call: { oi: 100000 + i * 1000, volume: 5000, iv: 14.2, delta: 0.5, bid: 179.5, ask: 180.5, ltp: 180 },
            put: { oi: 120000 + i * 500, volume: 4800, iv: 15.1, delta: -0.5, bid: 119.5, ask: 120.5, ltp: 120 },
          };
        });
        await route.fulfill({ json: { status: 'AVAILABLE', symbol: 'NIFTY 50', spotPrice: 24600, atmStrike: 24600, maxPainStrike: 24550, pcr: 1.15, impliedVolatility: 14.6, expiryDate: '2026-12-10', available_expiries: ['2026-12-10', '2026-12-17'], totalCallOI: 2600000, totalPutOI: 3100000, strikes } });
        return true;
      }
      return false;
    };

    await page.getByRole('link', { name: 'India Trading', exact: true }).click();
    await page.getByRole('button', { name: /Intelligence & Commodities/ }).click();
    await page.getByRole('button', { name: /Institutional Flow/ }).click();
    await page.getByText(/NSE Margin Circular Update/).waitFor();

    // Signal Center tabs & PAPER LONG rejected then filled feedback
    await page.getByRole('button', { name: /Signal Center/ }).click();
    await page.getByRole('button', { name: 'SCAN UNIVERSE' }).click();
    await page.getByRole('button', { name: /HDFCBANK/ }).click();
    await page.getByRole('button', { name: 'Strategies', exact: true }).click();
    await page.getByText('VWAP Trend').waitFor();
    await page.getByRole('button', { name: 'MTF', exact: true }).click();
    await page.getByRole('button', { name: 'Gates', exact: true }).click();
    await page.getByText(/HARD GATES \(14\/14\)/).waitFor();

    paperOrderStatus = 'REJECTED';
    await page.getByRole('button', { name: 'PAPER LONG' }).click();
    await page.getByText(/Order Rejected: Risk cap reached/).waitFor();

    paperOrderStatus = 'FILLED';
    await page.getByRole('button', { name: 'PAPER LONG' }).click();
    await page.getByText(/Filled at ₹1680\.50/).waitFor();

    // Autonomous Bot & Option Chain filters
    await page.getByRole('button', { name: /Autonomous Bot & F&O/ }).click();
    await page.getByRole('button', { name: 'Scan Now' }).click();
    await page.getByText(/Scanner busy/).waitFor();
    failBotScan = false;
    await page.getByRole('button', { name: 'Scan Now' }).click();
    await page.getByRole('button', { name: '±20 ATM' }).click();
    await page.getByRole('button', { name: 'All Strikes' }).click();
  });
});

test('portfolio lifecycle requires auth, reports promotion errors cleanly, and succeeds with key', async () => {
  await withPage(async (page, state) => {
    let lifecycleState = 'RESEARCH_CANDIDATE';
    let allowPromote = false;
    const transitionHeaders = [];
    state.customHandler = async (route, request, url) => {
      if (url.pathname === '/api/paper/lifecycle/candidates') {
        await route.fulfill({ json: { candidates: [{ candidate_id: 'cand-1', strategy_id: 'ema_cross', strategy_name: 'EMA Momentum Alpha', lifecycle_state: lifecycleState, backtest_cagr_pct: 18.4, backtest_sharpe: 1.72, walk_forward_efficiency: 78.5 }] } });
        return true;
      }
      if (url.pathname === '/api/paper/lifecycle/transition' && request.method() === 'POST') {
        transitionHeaders.push(request.headers()['x-api-key'] || null);
        if (!allowPromote) {
          await route.fulfill({ status: 401, json: { detail: 'Operator key missing' } });
          return true;
        }
        lifecycleState = 'PAPER_TESTING';
        await route.fulfill({ json: { status: 'PROMOTED', lifecycle_state: lifecycleState } });
        return true;
      }
      if (url.pathname === '/api/paper/copilot' && request.method() === 'POST') {
        await route.fulfill({ json: { reply: 'Paper risk audit complete.' } });
        return true;
      }
      return false;
    };

    await page.goto(`${origin}/#india`);
    await page.getByRole('button', { name: /Portfolio & Risk/ }).click();
    await page.getByRole('button', { name: /Research Lifecycle \(1\)/ }).click();
    await page.getByRole('button', { name: 'Promote to Paper' }).click();
    await page.getByRole('alert').getByText(/Operator key missing/).waitFor();
    assert.equal(transitionHeaders[0], null);

    await page.goto(`${origin}/#setup`);
    await saveDemoKey(page);
    await page.getByRole('link', { name: 'India Trading', exact: true }).click();
    await page.getByRole('button', { name: /Portfolio & Risk/ }).click();
    await page.getByRole('button', { name: /Research Lifecycle \(1\)/ }).click();
    allowPromote = true;
    await page.getByRole('button', { name: 'Promote to Paper' }).click();
    await page.getByText('PAPER_TESTING').waitFor();
    assert.equal(transitionHeaders[1], demoKey);
  });
});

test('quant research lab modules render states, provenance, and HTTP error alerts cleanly', async () => {
  await withPage(async (page, state) => {
    let failCommandCenter = true;
    state.customHandler = async (route, request, url) => {
      if (url.pathname === '/api/research-factory/hypotheses') {
        await route.fulfill({ status: 503, json: { detail: 'Factory queue offline' } });
        return true;
      }
      if (url.pathname.startsWith('/api/fundamentals/company/')) {
        await route.fulfill({ status: 503, json: { detail: 'Fundamentals DB offline' } });
        return true;
      }
      if (url.pathname.startsWith('/api/fundamentals/portfolio-research/')) {
        await route.fulfill({ status: 503, json: { detail: 'Portfolio research offline' } });
        return true;
      }
      if (url.pathname.startsWith('/api/research-command-center/') && request.method() === 'GET') {
        if (failCommandCenter) {
          await route.fulfill({ status: 503, json: { detail: 'Command snapshot unavailable' } });
          return true;
        }
        await route.fulfill({
          json: {
            snapshot: {
              market: { symbol: 'RELIANCE.NS', current_price: 1332.6, change_pct: 0.45, provider: 'UPSTOX', market_status: 'OPEN', technical_freshness: 'LIVE', market_regime: 'TRENDING', trend_state: 'BULLISH' },
              alignment: { active_count: 12, total_strategies: 20, rule_coverage_pct: 60 },
              confluence: { confluence_quadrant: 'GROWTH', fundamental_state: 'STRONG' },
              strategies: [{ strategy_id: 's1', strategy_name: 'VWAP Momentum', category: 'Momentum', state: 'SIGNAL_ACTIVE', description: 'Trend strategy', rule_evaluations: [] }],
              fundamentals: [],
              historical_analogues: { total_similar_observations: 12, disclaimer: 'Verified PIT sample', forward_1_bar_median: 0.4, forward_5_bar_median: 1.2, forward_20_bar_median: 2.5, mae_median: -0.9, mfe_median: 3.1 },
              paper_status: { decision: 'PROCEED', hypothesis_id: 'hyp-1', version: 1, trade_count: 4, required_sample_size: 10, progress_pct: 40, fingerprint: 'deadbeef1234567890' },
              contradictions: { supporting_evidence: ['Positive momentum'], contradicting_evidence: [] },
              cross_stock: [],
              provenance: { current_price: { metric_key: 'current_price', classification: 'DIRECT_QUOTE', source: 'UPSTOX_V2', provider: 'UPSTOX', timestamp: Date.now(), formula_or_rule: 'LTP', raw_inputs: {} } },
            },
          },
        });
        return true;
      }
      if (url.pathname === '/api/ai/strategy-hypothesis' && request.method() === 'POST') {
        await route.fulfill({ json: { hypothesis: 'VWAP confirms institutional accumulation when RVOL > 1.5x.' } });
        return true;
      }
      return false;
    };

    await page.goto(`${origin}/#india`);
    await page.getByRole('button', { name: /Quant Research Lab/ }).click();
    await page.getByRole('button', { name: /Research Factory/ }).click();
    await page.getByRole('alert').getByText(/Failed to load research hypotheses/).waitFor();

    await page.getByRole('button', { name: /Fundamentals/ }).click();
    await page.getByRole('alert').getByText(/Fundamentals DB offline|HTTP 503/).waitFor();

    await page.getByRole('button', { name: /Telemetry/ }).click();
    await page.getByRole('alert').getByText(/Failed to load command center snapshot/).waitFor();
    failCommandCenter = false;
    await page.locator('button[title="Refresh Snapshot"]').click();
    await page.getByText('TRENDING').waitFor();
    await page.getByRole('button', { name: 'Evidence', exact: true }).first().click();
    await page.getByText(/EVIDENCE PROVENANCE AUDIT: current_price/).waitFor();

    await page.getByRole('button', { name: /Academy/ }).click();
    const academyInput = page.getByPlaceholder(/Ask Copilot about VWAP setups/);
    await academyInput.fill('Explain VWAP institutional flow');
    await academyInput.press('Enter');
    await page.getByText(/VWAP confirms institutional accumulation/).waitFor();
  });
});

test('crypto workspace supports keyboard watchlist selection, mobile responsive header, indicators engine, and council consultation', async () => {
  await withPage(async (page, state) => {
    state.cryptoCandles = Array.from({ length: 250 }, (_, index) =>
      [1796634000000 - (249 - index) * 3600000, '100', '105', '95', '102', '25']);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${origin}/#crypto`);
    const frame = page.frameLocator('iframe[title="APEX Crypto workspace"]');
    await frame.getByText(/History: Binance spot REST/).waitFor({ timeout: 12000 });

    // Keyboard watchlist switching using accessible button semantics
    const ethRow = frame.getByRole('button', { name: /ETH\/USDT Ethereum/ });
    await ethRow.focus();
    await page.keyboard.press('Enter');
    assert.equal(await ethRow.getAttribute('aria-pressed'), 'true');

    // Indicators Engine tab
    await frame.getByRole('button', { name: 'Technical Indicators Engine' }).click();
    await frame.getByText('MATHEMATICAL INDICATOR ENGINE INSPECTOR').waitFor();

    // Dual Executive Council tab & consultation
    await frame.getByRole('button', { name: 'Dual Executive Council' }).click();
    const councilInput = frame.getByPlaceholder(/Inquire of the Council regarding/);
    await councilInput.fill('What is our stop-loss risk?');
    await frame.getByLabel('COUNCIL CONSULTATION DESK').getByRole('button', { name: 'Consult' }).click();
    await frame.getByText('What is our stop-loss risk?').waitFor();

    // Mobile 390px layout check on Crypto frame
    await page.setViewportSize({ width: 390, height: 844 });
    await frame.getByRole('button', { name: 'Terminal Dashboard' }).click();
    const frameOverflow = await frame.locator('body').evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.ok(frameOverflow <= 4, `Crypto mobile layout overflow=${frameOverflow}px`);
  });
});

const localUrl = process.env.APEX_E2E_BASE_URL;
test('browser reaches real local FastAPI readiness and simulated feed through Vite', { skip: !localUrl }, async () => {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(localUrl).hostname), 'Use an isolated local paper demo');
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    try {
      await page.goto(new URL('/#setup', localUrl).href);
      await page.getByRole('heading', { name: 'Trading Setup', exact: true }).waitFor();
      const response = await page.request.get(new URL('/health/ready', localUrl).href);
      assert.equal(response.status(), 200);
      const readiness = await response.json();
      assert.equal(readiness.status, 'READY');
      assert.equal(readiness.database, 'ONLINE');
      const automation = await page.request.get(new URL('/api/paper/automation', localUrl).href);
      assert.equal(automation.status(), 401);
      const history = await page.request.get(new URL('/api/market/candles/RELIANCE.NS?interval=5m&count=5', localUrl).href);
      assert.equal(history.status(), 200);
      const { candles } = await history.json();
      assert.equal(candles.length, 5);
      assert.ok(assertCandles(candles).every((source) => source === 'MOCK' || source === 'DEV_MOCK'),
        'the isolated paper demo must return explicitly simulated candles');
      const briefingResponse = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/market-briefing');
      await page.getByRole('link', { name: 'Today', exact: true }).click();
      const briefing = await briefingResponse;
      assert.equal(briefing.status(), 200);
      assert.equal((await briefing.json()).markets.length, 3);
      await page.getByRole('heading', { name: 'Previous scenarios' }).waitFor();
      const refreshPromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/market-briefing/refresh');
      await page.getByRole('button', { name: 'Refresh sources', exact: true }).click();
      const refreshRes = await refreshPromise;
      assert.equal(refreshRes.status(), 200);
      const refreshedJson = await refreshRes.json();
      assert.equal(refreshedJson.briefing.markets.length, 3);
    } finally {
      await page.close();
    }
  } finally {
    await context.close();
  }
});
