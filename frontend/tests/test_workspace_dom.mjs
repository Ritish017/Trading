import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Window } from '../../crypto/node_modules/happy-dom/lib/index.js';
import { briefingFixture } from './briefing_fixture.mjs';

const window = new Window({
  url: 'http://localhost:5174/#setup',
  settings: { enableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true }
});
const { document } = window;
const requests = [];
let backtestPayload;
let failControlWrite = false;
let failBriefing = true;
const controls = { configured: true, all: false, india: false, crypto: false };
const assertStep = async (label, check) => {
  for (let n = 0; n < 80; n++) {
    if (check()) { console.log('PASS ' + label); return; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(label + ' | DOM text: ' + document.body.textContent.slice(0, 900));
};
window.fetch = async (url, options = {}) => {
  const pathname = new URL(url, window.location.origin).pathname;
  requests.push({ pathname, method: options.method || 'GET' });
  if (pathname === '/api/market-briefing' && !failBriefing) {
    return new Response(JSON.stringify(briefingFixture(new URL(url, window.location.origin).searchParams.has('as_of'))));
  }
  if (pathname === '/api/paper/automation') {
    if (options.method === 'POST') {
      const data = JSON.parse(options.body);
      if (failControlWrite) return new Response('{}', { status: 503 });
      controls[data.market] = data.paused;
    }
    return new Response(JSON.stringify(controls));
  }
  if (pathname === '/api/crypto-paper/status') {
    return new Response(JSON.stringify({ status: 'RUNNING', decisions: [] }));
  }
  if (pathname === '/api/backtest/run') {
    backtestPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ detail: 'Historical candles are unavailable in this fixture.' }), { status: 503 });
  }
  if (pathname === '/api/commodities/quotes') {
    return new Response(JSON.stringify({
      GOLD: { quote: { ltp: 72000, source: 'FIXTURE', market_status: 'OPEN' }, integrity: { is_valid: true } },
      SILVER: { quote: { ltp: 123456 }, integrity: { is_valid: false, verdict: 'STALE' } },
      CRUDEOIL: { error: 'Quote unavailable', is_available: false },
      COPPER: { quote: { trading_symbol: { invalid: true } }, integrity: { is_valid: 'true' } },
    }));
  }
  return new Response(JSON.stringify({}), { status: 503 });
};
const queryButton = (rx) => [...document.querySelectorAll('button')].find((button) => rx.test(button.textContent.trim()) && !button.closest('[hidden]'));
const clickButton = (label) => {
  const button = queryButton(label);
  assert(button, 'Missing control: ' + label);
  button.click();
};
const sees = (text) => document.body.textContent.includes(text);
class OfflineSocket extends window.EventTarget {
  static CLOSED = 3;
  readyState = OfflineSocket.CLOSED;
  close() {}
}
window.WebSocket = OfflineSocket;
async function loadBundle(target, dist) {
  const folder = pathToFileURL(resolve(dist) + '/');
  const html = await readFile(new URL('index.html', folder), 'utf8');
  const script = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1];
  assert(script, 'Build is missing its JavaScript entry point');
  target.eval(await readFile(new URL(script.replace(/^\/(?:crypto\/)?/, ''), folder), 'utf8'));
}

try {
  document.body.innerHTML = '<div id="root"></div>';
  window.localStorage.setItem('apex.trading-setup.v1', JSON.stringify({ cryptoWatchlist: 'BTC/USDT' }));
  await loadBundle(window, process.argv[2] ?? 'frontend/dist');
  await assertStep('Setup renders with saved watchlist', () => document.querySelector('h1')?.textContent === 'Trading Setup' && [...document.querySelectorAll('input')].some((input) => input.value === 'BTC/USDT'));
  await assertStep('Automation read renders Crypto pause button', () => queryButton(/^Crypto.*Pause$/));
  window.location.hash = '#today';
  window.dispatchEvent(new window.Event('hashchange'));
  await assertStep('Today surfaces a failed briefing request', () => sees('Briefing unavailable.'));
  failBriefing = false;
  clickButton(/^Try again$/);
  await assertStep('Today recovers and labels stale and missing inputs', () => sees('Stale observation') && sees('Completed prices unavailable'));
  await assertStep('Today shows attributable news and graded outcomes', () => sees('Corrected announcement') && sees('Absolute error 6 USD'));
  window.location.hash = '#setup';
  window.dispatchEvent(new window.Event('hashchange'));
  await assertStep('Setup automation is available after viewing Today', () => queryButton(/^Crypto.*Pause$/));
  queryButton(/^Crypto.*Pause$/).click();
  await assertStep('Paper pause acknowledged with resume action', () => queryButton(/^Crypto.*Resume$/) && document.body.textContent.includes('Worker control saved.'));
  assert(requests.some((request) => request.pathname === '/api/paper/automation' && request.method === 'POST'));
  failControlWrite = true;
  clickButton(/^Crypto.*Resume$/);
  await assertStep('A failed resume keeps the worker paused', () => queryButton(/^Crypto.*Resume$/) && sees('The worker control could not be saved.'));
  failControlWrite = false;
  clickButton(/^Crypto.*Resume$/);
  await assertStep('Resume is reflected after acknowledgment', () => queryButton(/^Crypto.*Pause$/) && sees('Worker control saved.'));
  window.location.hash = '#crypto';
  window.dispatchEvent(new window.Event('hashchange'));
  await assertStep('Crypto navigation marks the current workspace', () => document.querySelector('a[href="#crypto"]')?.getAttribute('aria-current') === 'page');
  await assertStep('Crypto iframe has a title and receives the saved watchlist', () => {
    const iframe = document.querySelector('iframe');
    return iframe?.title === 'APEX Crypto workspace' && new URL(iframe.src).searchParams.get('watchlist') === 'BTC/USDT';
  });
  await assertStep('Worker status renders from the API response', () => document.body.textContent.includes('Crypto paper worker · RUNNING'));
  window.location.hash = '#india';
  window.dispatchEvent(new window.Event('hashchange'));
  await assertStep('India renders the MCX panel', () => [...document.querySelectorAll('summary')].some((summary) => summary.textContent === 'MCX commodity monitor'));
  const details = document.querySelector('.apex-commodity-details');
  details.open = true;
  details.dispatchEvent(new window.Event('toggle'));
  const row = (name) => [...document.querySelectorAll('.apex-commodity tbody tr')].find((tr) => tr.querySelector('th')?.textContent === name);
  await assertStep('MCX displays a valid quote and its source', () => row('GOLD')?.textContent.includes('72,000FIXTUREOPEN'));
  await assertStep('MCX labels stale quotes and hides their prices', () => row('SILVER')?.textContent.includes('STALE') && !row('SILVER').textContent.includes('1,23,456'));
  await assertStep('MCX keeps unavailable and malformed rows readable', () => ['CRUDEOIL', 'COPPER'].every((name) => row(name)?.textContent.includes('Unavailable')));

  const indiaScreens = [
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
  for (const [button, expectedText] of indiaScreens) {
    clickButton(button);
    await assertStep(expectedText + ' renders through India navigation', () => sees(expectedText));
  }
  clickButton(/^Trading Terminal$/);
  await assertStep('India terminal exposes the chart type control', () => document.querySelector('[title="Switch to Line Chart"]'));
  document.querySelector('[title="Switch to Line Chart"]').click();
  await assertStep('India chart switches from candles to line', () => document.querySelector('[title*="Candlestick"]'));
  clickButton(/^Paper Order Terminal$/);
  await assertStep('Paper Order Terminal opens the paper portfolio', () => queryButton(/^New Order$/));
  clickButton(/^New Order$/);
  await assertStep('A paper order ticket opens from the terminal', () => sees('NSE Paper Order Terminal') && sees('Simulated Equity Order Execution'));
  await assertStep('Paper ticket blocks submission when its quote is unavailable', () => sees('Quote unavailable') && queryButton(/^Execute BUY Order/)?.disabled);
  clickButton(/^SELL \(Short/);
  await assertStep('Paper order ticket updates its simulated order side', () => queryButton(/^Execute SELL Order/));
  clickButton(/^MIS \(Intraday Trading\)/);
  await assertStep('Paper order ticket updates its margin summary', () => sees('Required Margin (MIS (Intraday))'));
  document.querySelector('button[aria-label="Close paper order"]').click();
  await assertStep('Paper order ticket closes without submitting', () => !sees('NSE Paper Order Terminal'));
  clickButton(/^Portfolio & Risk/);
  await assertStep('Portfolio starts on paper positions', () => queryButton(/^Research Lifecycle/));
  clickButton(/^Research Lifecycle/);
  await assertStep('Portfolio opens the research lifecycle', () => !sees('No active paper trading positions.'));
  clickButton(/^Quant Research Lab/);
  await assertStep('Research navigation exposes Replay', () => queryButton(/^Backtest & Replay$/));
  clickButton(/^Backtest & Replay$/);
  await assertStep('Replay launch control is available', () => queryButton(/^Launch Replay Player$/));
  clickButton(/^Launch Replay Player$/);
  await assertStep('Historical replay opens its simulator', () => sees('Market Replay Simulator'));
  clickButton(/^Close Simulator$/);
  await assertStep('Historical replay closes from its close control', () => !sees('Market Replay Simulator'));
  clickButton(/^Execute Event-Driven Backtest$/);
  await assertStep('Backtest displays the historical-data error', () => sees('Backtest Execution Notice') && sees('Historical candles are unavailable in this fixture.'));
  assert.ok(backtestPayload?.symbol, 'Backtest sends the selected symbol');

} finally {
  await window.happyDOM.close();
}

const cryptoWindow = new Window({
  url: 'http://localhost:5173/?watchlist=BTC%2FUSDT,ETH%2FUSDT',
  settings: { enableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true },
});
cryptoWindow.fetch = async () => new Response('{}', { status: 503 });
cryptoWindow.WebSocket = OfflineSocket;
try {
  const cryptoDoc = cryptoWindow.document;
  cryptoDoc.body.innerHTML = '<div id="root"></div>';
  await loadBundle(cryptoWindow, process.argv[3] ?? 'crypto/dist');
  const findButton = (text) => [...cryptoDoc.querySelectorAll('button')].find((button) => button.textContent.trim() === text);
  await assertStep('Crypto terminal mounts its timeframe controls', () => findButton('15m'));
  const interval = findButton('15m');
  const previousIntervalStyle = interval.className;
  interval.click();
  await assertStep('Crypto timeframe changes its selected state', () => interval.className !== previousIntervalStyle);
  const overlay = findButton('BB(20,2)');
  const previousOverlayStyle = overlay.className;
  overlay.click();
  await assertStep('Crypto Bollinger Band overlay toggles', () => overlay.className !== previousOverlayStyle);
  for (const [label, heading] of [
    ['Technical Indicators Engine', 'MATHEMATICAL INDICATOR ENGINE INSPECTOR'],
    ['Dual Executive Council', 'DUAL EXECUTIVE COUNCIL ARENA'],
    ['Terminal Dashboard', 'WATCHLIST'],
  ]) {
    const tab = findButton(label);
    assert(tab, 'Missing Crypto tab: ' + label);
    tab.click();
    await assertStep(label + ' opens through Crypto navigation', () => tab.getAttribute('aria-pressed') === 'true' && cryptoDoc.body.textContent.includes(heading));
  }
} finally {
  await cryptoWindow.happyDOM.close();
}
