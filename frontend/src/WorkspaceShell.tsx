import { useEffect, useState } from 'react';
import IndiaTrading from './App';
import CommodityMonitor from './CommodityMonitor';
import Markets from './Markets';
import CryptoPaperStatus from './CryptoPaperStatus';
import PaperAutomationControls from './PaperAutomationControls';
import MarketBriefing from './MarketBriefing';
import { setApiAuthToken } from './utils/auth';
import './workspace.css';

const tabs = ['Briefing', 'India terminal', 'Crypto', 'Setup', 'Markets', 'Commodities'] as const;
const paths = ['today', 'india', 'crypto', 'setup', 'markets', 'commodities'];
const fields = [
  ['indiaWatchlist', 'India watchlist', 'NIFTY, RELIANCE, GOLD'],
  ['cryptoWatchlist', 'Crypto watchlist', 'BTC/USDT, ETH/USDT'],
  ['sessions', 'Preferred markets and sessions', 'India opening session, crypto daily close'],
  ['strategies', 'Strategy presets', 'Trend following'],
  ['positionSize', 'Position-sizing rules', 'Maximum allocation per paper position'],
  ['riskLimits', 'Risk limits', 'Daily loss limit and maximum open positions'],
  ['journalTags', 'Journal tags', 'Breakout, replay, review'],
] as const;
type Setup = Partial<Record<typeof fields[number][0], string>>;
const setupKey = 'apex.trading-setup.v1';

function readSetup(): Setup {
  try { return JSON.parse(localStorage.getItem(setupKey) || '{}') || {}; }
  catch { return {}; }
}

function activeTab() {
  const index = paths.indexOf(window.location.hash.slice(1));
  return index < 0 ? 4 : index;
}

export default function WorkspaceShell() {
  const [selected, setSelected] = useState(activeTab);
  const [visited, setVisited] = useState(() => new Set([activeTab()]));
  const [setup, setSetup] = useState(readSetup);
  const [message, setMessage] = useState('');
  const [accessRevision, setAccessRevision] = useState(0);
  const [savedWatchlists, setSavedWatchlists] = useState(readSetup);
  const [accessKey, setAccessKey] = useState('');
  const [accessMessage, setAccessMessage] = useState('');
  const [commoditiesOpen, setCommoditiesOpen] = useState(false);
  useEffect(() => {
    function select() {
      const index = activeTab();
      setSelected(index);
      setVisited((previous) => new Set([...previous, index]));
    }
    window.addEventListener('hashchange', select);
    return () => window.removeEventListener('hashchange', select);
  }, []);

  const cryptoBase = (import.meta as ImportMeta & { env: Record<string, string> }).env.VITE_APEX_CRYPTO_URL
    || (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? 'http://localhost:5173' : '/crypto/');
  const cryptoUrl = new URL(cryptoBase, window.location.origin);
  if (savedWatchlists.cryptoWatchlist) cryptoUrl.searchParams.set('watchlist', savedWatchlists.cryptoWatchlist);

  return (
    <div className="apex-workspaces">
      <nav aria-label="Trading workspaces">
        <b className="apex-logo">◢ APEX</b>
        {[4,1,2,5,0,3].map(index => tabs[index]).map((tab) => {const index=tabs.indexOf(tab);return  <a key={tab} href={`#${paths[index]}`}
          aria-current={selected === index ? 'page' : undefined}>{tab}</a>})}
        <a href="/expiry.html">Options ↗</a>
      </nav>
      {selected === 0 && <MarketBriefing />}
      {visited.has(1) && <section hidden={selected !== 1}>
        <details className="apex-commodity-details" onToggle={(event) => setCommoditiesOpen(event.currentTarget.open)}>
          <summary>MCX commodity monitor</summary>
          {commoditiesOpen && selected === 1 && <CommodityMonitor />}
        </details>
        <IndiaTrading accessRevision={accessRevision} watchlist={savedWatchlists.indiaWatchlist} />
      </section>}
      {[2,4,5].includes(selected) && <Markets key={selected} initial={selected===2?'Crypto':selected===5?'MCX':'All'}/>}
      {selected === 2 && <details className="apex-commodity-details"><summary>Paper worker & legacy simulator</summary><CryptoPaperStatus /><a href={cryptoUrl.href}>Open separate simulation workspace ↗</a></details>}
      {selected === 3 && <main className="apex-setup">
        <h1>Trading Setup</h1>
        <p>Preferences are saved in this browser. Worker configuration controls automated paper orders.</p>
        <form onSubmit={(event) => {
          event.preventDefault();
          try { localStorage.setItem(setupKey, JSON.stringify(setup)); setSavedWatchlists(setup); setMessage('Setup saved.'); }
          catch { setMessage('This browser could not save the setup.'); }
        }}>
          {fields.map(([key, label, placeholder]) => <label key={key}>{label}
            <input value={setup[key] || ''} placeholder={placeholder} maxLength={240}
              onChange={(event) => { setSetup({ ...setup, [key]: event.target.value }); setMessage(''); }} />
          </label>)}
          <button type="submit">Save setup</button>
          <p role="status">{message}</p>
        </form>
        <h2>Account access</h2>
        <form onSubmit={(event) => {
          event.preventDefault();
          setApiAuthToken(accessKey);
          setAccessRevision((revision) => revision + 1);
          setAccessKey('');
          setAccessMessage('Access preference updated.');
        }}>
          <label>APEX account key
            <input type="password" autoComplete="off" value={accessKey}
              onChange={(event) => setAccessKey(event.target.value)} />
          </label>
          <button type="submit">Save or clear key</button>
          <p role="status">{accessMessage}</p>
        </form>
        <PaperAutomationControls accessRevision={accessRevision} />
      </main>}
    </div>
  );
}
