import assert from 'node:assert/strict';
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
const cryptoDist = resolve(process.env.APEX_CRYPTO_DIST ?? 'crypto/dist');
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
    balance: 0, position: null, orderReplies: [], orders: [], closes: [], backtest: null, signalScan: null, cryptoCandles: null };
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
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert(fits, 'Today should not overflow the viewport');
    }, options);
  });
}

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
    } finally {
      await page.close();
    }
  } finally {
    await context.close();
  }
});
