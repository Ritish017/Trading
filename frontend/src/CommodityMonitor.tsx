import { useEffect, useState } from 'react';

interface Commodity {
  quote?: { ltp?: number | null; trading_symbol?: string; contract_expiry?: string; source?: string; market_status?: string; lot_size?: number; tick_size_rupees?: number; is_in_rollover_window?: boolean };
  integrity?: { is_valid?: boolean; verdict?: string };
}

export default function CommodityMonitor() {
  const [quotes, setQuotes] = useState<Record<string, Commodity>>({});
  const [state, setState] = useState('Loading MCX contracts…');
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch('/api/commodities/quotes', { signal: controller.signal });
        if (!response.ok) throw new Error('Quote request failed');
        const data = await response.json();
        if (controller.signal.aborted) return;
        setQuotes(data);
        setState(Object.keys(data).length ? '' : 'No MCX contracts are available.');
      } catch {
        if (!controller.signal.aborted) {
          setQuotes({});
          setState('MCX provider unavailable.');
        }
      }
    }
    let timer: number;
    async function poll() {
      await refresh();
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 30000);
    }
    void poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);
  return <section className="apex-commodity">
    <h2>MCX commodities</h2>
    <p role="status">{state}</p>
    {Object.keys(quotes).length > 0 && <div className="apex-commodity-scroll"><table>
      <thead><tr><th>Commodity</th><th>Contract</th><th>Expiry</th><th>Lot</th><th>Tick (INR)</th><th>Last (INR)</th><th>Source</th><th>Market</th></tr></thead>
      <tbody>{Object.entries(quotes).map(([name, { quote, integrity }]) => <tr key={name}>
        <th scope="row">{name}</th><td>{quote?.trading_symbol ?? '—'}</td><td>{quote?.contract_expiry ?? '—'}{quote?.is_in_rollover_window ? ' · Rollover window' : ''}</td>
        <td>{quote?.lot_size ?? '—'}</td><td>{quote?.tick_size_rupees ?? '—'}</td>
        <td>{integrity?.is_valid && quote?.ltp != null ? quote.ltp.toLocaleString('en-IN') : '—'}</td>
        <td>{integrity?.is_valid ? quote?.source ?? 'Unknown' : 'Unavailable'}</td>
        <td>{(integrity?.is_valid ? quote?.market_status : integrity?.verdict) ?? 'Unavailable'}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
