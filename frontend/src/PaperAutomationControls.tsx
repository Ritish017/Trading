import { useEffect, useState } from 'react';
import { getAuthHeaders } from './utils/auth';

const markets = [['all', 'All markets'], ['india', 'India'], ['crypto', 'Crypto']] as const;
type Market = typeof markets[number][0];
type Control = { configured: boolean } & Partial<Record<Market, boolean>>;

export default function PaperAutomationControls({ accessRevision }: { accessRevision: number }) {
  const [control, setControl] = useState<Control>({ configured: false });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/paper/automation', { headers: getAuthHeaders(), signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw new Error('Account key required');
        return r.json();
      })
      .then((data) => {
        if (!abort.signal.aborted) {
          setControl(data);
          setMessage(data.configured ? '' : 'Worker controls are unavailable on this API instance.');
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setControl({ configured: false });
          setMessage('Worker controls unavailable. Check account access and connection.');
        }
      });
    return () => abort.abort();
  }, [accessRevision]);

  async function change(market: Market) {
    setBusy(true);
    try {
      const r = await fetch('/api/paper/automation', {
        method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ market, paused: !control[market] }),
      });
      if (!r.ok) throw new Error('Control unavailable');
      setControl(await r.json());
      setMessage('Worker control saved.');
    } catch {
      setMessage('The worker control could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h2>Automated paper entries</h2>
    {control.configured && <div className="apex-automation-actions">
      {markets.map(([market, name]) => <button type="button" key={market} disabled={busy}
        onClick={() => void change(market)}>{name} · {control[market] ? 'Resume' : 'Pause'}</button>)}
      {control.all && <p>Global pause is active.</p>}
    </div>}
    <p role="status">{message}</p>
  </section>;
}
