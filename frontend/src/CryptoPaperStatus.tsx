import { useEffect, useState } from 'react';
import { getAuthHeaders } from './utils/auth';

type Decision = { symbol: string; bar_at: number; side: string; quantity: number; price: number | null; reason: string };
type WorkerStatus = { status: string; decisions: Decision[]; positions?: { symbol: string; units: number }[] };

export default function CryptoPaperStatus() {
  const [data, setData] = useState<WorkerStatus>({ status: 'Checking connection', decisions: [] });
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const response = await fetch('/api/crypto-paper/status', { headers: getAuthHeaders(), signal: controller.signal });
        const next = response.ok ? await response.json() : {
          status: response.status === 401 ? 'Account key required' : 'Unavailable', decisions: [],
        };
        if (!controller.signal.aborted) setData(next);
      } catch {
        if (!controller.signal.aborted) setData({ status: 'Unavailable', decisions: [] });
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(load, 20000);
      }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);
  return <details className="apex-commodity-details">
    <summary>Crypto paper worker · {data.status}</summary>
    {data.positions?.filter((position) => position.units > 0).map((position) => <p key={position.symbol}>
      Paper holding · {position.symbol} · {position.units.toPrecision(5)} units
    </p>)}
    {data.decisions.length ? <ul>{data.decisions.map((row) => <li key={row.symbol + row.bar_at}>
      {row.symbol} · {new Date(row.bar_at * 1000).toLocaleString()} · {row.reason.replace(/_/g, ' ')}
      {row.side && row.price != null && <> · {row.side} {row.quantity.toPrecision(4)} at USD {row.price.toFixed(2)}</>}
    </li>)}</ul> : <p>No paper decisions available.</p>}
  </details>;
}
