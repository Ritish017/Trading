import React, { useState, useEffect } from 'react';
import { RotateCcw, Play, Pause, X } from 'lucide-react';

interface ReplayCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  source?: string;
}

function parseCandle(row: unknown): ReplayCandle[] {
  if (!row || typeof row !== 'object') return [];
  const { timestamp, time, open, high, low, close, source } = row as Record<string, unknown>;
  const rawTime = timestamp ?? time;
  const milliseconds = typeof rawTime === 'number'
    ? rawTime * (rawTime < 100_000_000_000 ? 1000 : 1)
    : typeof rawTime === 'string' ? Date.parse(rawTime) : NaN;
  if (!Number.isFinite(milliseconds) || ![open, high, low, close].every((value) =>
    typeof value === 'number' && Number.isFinite(value) && value > 0)) return [];
  return [{ time: milliseconds, open: open as number, high: high as number,
    low: low as number, close: close as number, source: typeof source === 'string' ? source : undefined }];
}

interface MarketReplayModalProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
}

export const MarketReplayModal: React.FC<MarketReplayModalProps> = ({
  isOpen,
  onClose,
  symbol,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [visibleCount, setVisibleCount] = useState(0);
  const [candles, setCandles] = useState<ReplayCandle[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setCandles([]);
    setVisibleCount(0);
    setIsPlaying(false);
    setStatus('loading');

    async function loadCandles() {
      try {
        const response = await fetch('/api/market/candles/' + encodeURIComponent(symbol) + '?interval=5m&count=60', {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Historical data unavailable');
        const data = await response.json();
        const rows: ReplayCandle[] = Array.isArray(data.candles)
          ? data.candles.flatMap(parseCandle)
          : [];
        const unique = [...new Map(rows.map((candle) => [candle.time, candle])).values()]
          .sort((a, b) => a.time - b.time);
        if (controller.signal.aborted) return;
        setCandles(unique);
        setStatus(unique.length ? 'ready' : 'unavailable');
      } catch {
        if (!controller.signal.aborted) setStatus('unavailable');
      }
    }

    void loadCandles();
    return () => controller.abort();
  }, [isOpen, symbol]);

  useEffect(() => {
    if (!isOpen || !isPlaying) return;
    if (visibleCount >= candles.length) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setVisibleCount(visibleCount + 1), 1000 / replaySpeed);
    return () => window.clearTimeout(timer);
  }, [isOpen, isPlaying, replaySpeed, visibleCount, candles.length]);

  const candle = candles[visibleCount - 1];

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-[#161822] border border-stone-800 rounded-2xl w-full max-w-xl shadow-2xl p-6 space-y-6">
        <div className="flex items-center justify-between border-b border-stone-800 pb-4">
          <div className="flex items-center space-x-3">
            <RotateCcw className="w-6 h-6 text-amber-500" />
            <div>
              <h2 className="font-mono font-bold text-lg text-stone-100">Market Replay Simulator</h2>
              <p className="text-xs text-stone-400 font-mono">Replay historical market candles without look-ahead bias</p>
            </div>
          </div>
          <button aria-label="Close market replay" onClick={onClose} className="text-stone-400 hover:text-stone-100 transition-colors">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="bg-[#0f1015] p-4 rounded-xl border border-stone-800 space-y-3 font-mono">
          <div className="flex justify-between text-xs text-stone-400">
            <span>Symbol: <strong className="text-amber-400">{symbol}</strong></span>
            {status === 'ready' && <span>Progress: {visibleCount} / {candles.length} Candles</span>}
          </div>
          {status === 'loading' && <p role="status">Loading historical candles.</p>}
          {status === 'unavailable' && <p role="status">Historical candles are unavailable for this symbol.</p>}
          {candle && <div className="space-y-1 text-xs text-stone-200">
            <p>{new Date(candle.time).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>
            <p>Open {candle.open} · High {candle.high} · Low {candle.low} · Close {candle.close}</p>
            {candle.source && <p>Source: {candle.source}</p>}
          </div>}
        </div>

        <div className="flex items-center justify-center space-x-4">
          <button
            disabled={status !== 'ready'}
            onClick={() => {
              if (visibleCount >= candles.length) setVisibleCount(0);
              setIsPlaying(!isPlaying);
            }}
            className="flex items-center space-x-2 bg-amber-500 hover:bg-amber-600 text-stone-950 font-bold px-6 py-2.5 rounded-lg transition-colors font-mono text-sm disabled:opacity-50"
          >
            {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            <span>{isPlaying ? 'Pause Replay' : 'Start Replay'}</span>
          </button>

          <div className="flex items-center space-x-1 bg-stone-900 border border-stone-800 rounded-lg p-1 font-mono text-xs text-stone-300">
            {[1, 2, 5].map((speed) => (
              <button
                key={speed}
                onClick={() => setReplaySpeed(speed)}
                className={`px-3 py-1 rounded ${
                  replaySpeed === speed ? 'bg-amber-500/20 text-amber-400 font-bold' : 'hover:text-stone-100'
                }`}
              >
                {speed}x
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-stone-800 pt-4 flex justify-between items-center text-xs font-mono text-stone-500">
          <span>Decision Quality Simulator</span>
          <button onClick={onClose} className="px-4 py-2 bg-stone-800 hover:bg-stone-700 text-stone-200 font-bold rounded-lg transition-colors">
            Close Simulator
          </button>
        </div>
      </div>
    </div>
  );
};
