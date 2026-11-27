import React from 'react';
import type { MarketTicker, ConnectionState } from '../types/market';
import { ArrowUpRight, ArrowDownRight, Terminal } from 'lucide-react';

interface TickerTapeProps {
  tickers: Record<string, MarketTicker>;
  connectionState: ConnectionState;
  onSelectSymbol?: (symbol: string) => void;
  activeSymbol: string;
}

const DEFAULT_TICKERS = [
  { symbol: 'BTC/USDT', price: 91240.5, change24h: 2.45 },
  { symbol: 'ETH/USDT', price: 3180.2, change24h: 1.82 },
  { symbol: 'SOL/USDT', price: 214.65, change24h: -0.64 },
  { symbol: 'BNB/USDT', price: 642.8, change24h: 0.95 },
  { symbol: 'ARB/USDT', price: 0.724, change24h: -1.1 },
  { symbol: 'MATIC/USDT', price: 0.528, change24h: 3.14 },
];

export const TickerTape: React.FC<TickerTapeProps> = ({
  tickers,
  connectionState,
  onSelectSymbol,
  activeSymbol,
}) => {
  const connectionStyles: Record<ConnectionState, { label: string; color: string; dot: string }> = {
    LIVE_WEBSOCKET: { label: 'BINANCE WS LIVE', color: 'text-bull-green', dot: 'bg-bull-green animate-pulse' },
    REST_POLLING: { label: 'REST POLLING', color: 'text-accent-cyan', dot: 'bg-accent-cyan' },
    DEGRADED_FALLBACK: { label: 'CIRCUIT BREAKER: FALLBACK', color: 'text-accent-amber', dot: 'bg-accent-amber animate-ping' },
    OFFLINE_SIMULATION: { label: 'SIMULATION ENGINE', color: 'text-text-muted', dot: 'bg-text-muted' },
  };

  const status = connectionStyles[connectionState] || connectionStyles.OFFLINE_SIMULATION;

  const displayList = DEFAULT_TICKERS.map((def) => {
    const live = tickers[def.symbol];
    return {
      symbol: def.symbol,
      price: live ? live.price : def.price,
      change24h: live ? live.change24h : def.change24h,
    };
  });

  return (
    <header className="h-9 bg-bg-card border-b border-border-card flex items-center justify-between px-3 text-xs font-mono select-none overflow-hidden">
      {/* Brand & Ticker Tape */}
      <div className="flex items-center space-x-4 overflow-hidden flex-1 mr-4">
        <div className="flex items-center space-x-1.5 text-accent-cyan font-bold tracking-wider shrink-0">
          <Terminal className="w-3.5 h-3.5 text-accent-cyan" />
          <span className="text-[11px]">CRYPTO LABS</span>
        </div>

        <div className="flex items-center space-x-5 overflow-x-auto no-scrollbar py-0.5">
          {displayList.map((item) => {
            const isBull = item.change24h >= 0;
            const isSelected = item.symbol === activeSymbol;
            return (
              <button
                key={item.symbol}
                onClick={() => onSelectSymbol?.(item.symbol)}
                className={`flex items-center space-x-1.5 text-[11px] shrink-0 transition px-1.5 py-0.5 rounded ${
                  isSelected ? 'bg-bg-surface border border-accent-cyan/30' : 'hover:bg-bg-surface/50'
                }`}
              >
                <span className="font-semibold text-text-primary">{item.symbol}</span>
                <span className="tabular-nums text-text-primary">
                  ${item.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className={`flex items-center text-[10px] tabular-nums ${isBull ? 'text-bull-green' : 'text-bear-red'}`}>
                  {isBull ? <ArrowUpRight className="w-2.5 h-2.5 inline" /> : <ArrowDownRight className="w-2.5 h-2.5 inline" />}
                  {isBull ? '+' : ''}
                  {item.change24h.toFixed(2)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Circuit Breaker Status */}
      <div className="flex items-center space-x-2 text-[10px] shrink-0 font-mono">
        <span className={`flex items-center space-x-1.5 ${status.color}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
          <span className="font-bold">{status.label}</span>
        </span>
      </div>
    </header>
  );
};
