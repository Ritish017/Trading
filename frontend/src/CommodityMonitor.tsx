import { useEffect, useState } from 'react';

interface Commodity {
  quote: {
    ltp?: number;
    trading_symbol?: string;
    contract_expiry?: string;
    source?: string;
    market_status?: string;
    lot_size?: number;
    tick_size_rupees?: number;
    is_in_rollover_window?: boolean;
  };
  integrity: { is_valid: boolean; verdict?: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeCommodity(value: unknown): Commodity {
  const row = isRecord(value) ? value : {};
  const quote = isRecord(row.quote) ? row.quote : {};
  const integrity = isRecord(row.integrity) ? row.integrity : {};
  return {
    quote: {
      ltp: typeof quote.ltp === 'number' ? quote.ltp : undefined,
      trading_symbol: typeof quote.trading_symbol === 'string' ? quote.trading_symbol : undefined,
      contract_expiry: typeof quote.contract_expiry === 'string' ? quote.contract_expiry : undefined,
      source: typeof quote.source === 'string' ? quote.source : undefined,
      market_status: typeof quote.market_status === 'string' ? quote.market_status : undefined,
      lot_size: typeof quote.lot_size === 'number' ? quote.lot_size : undefined,
      tick_size_rupees: typeof quote.tick_size_rupees === 'number' ? quote.tick_size_rupees : undefined,
      is_in_rollover_window: quote.is_in_rollover_window === true,
    },
    integrity: {
      is_valid: integrity.is_valid === true,
      verdict: typeof integrity.verdict === 'string' ? integrity.verdict : undefined,
    },
  };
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
        const payload: unknown = await response.json();
        if (!isRecord(payload)) throw new Error('Invalid commodity response');
        const data = Object.fromEntries(
          Object.entries(payload).map(([name, value]) => [name, decodeCommodity(value)]),
        );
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
      <tbody>{Object.entries<Commodity>(quotes).map(([name, { quote, integrity }]) => {
        const price = quote.ltp;
        const hasPrice = integrity.is_valid && typeof price === 'number' && Number.isFinite(price) && price > 0;
        return <tr key={name}>
          <th scope="row">{name}</th>
          <td>{quote.trading_symbol ?? '-'}</td>
          <td>{quote.contract_expiry ?? '-'}{quote.is_in_rollover_window ? ' · Rollover window' : ''}</td>
          <td>{quote.lot_size ?? '-'}</td>
          <td>{quote.tick_size_rupees ?? '-'}</td>
          <td>{hasPrice ? price.toLocaleString('en-IN') : '-'}</td>
          <td>{integrity.is_valid ? quote.source ?? 'Unknown' : 'Unavailable'}</td>
          <td>{(integrity.is_valid ? quote.market_status : integrity.verdict) ?? 'Unavailable'}</td>
        </tr>;
      })}</tbody>
    </table></div>}
  </section>;
}
