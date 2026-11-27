import React from 'react';
import type { OrderBook, RecentTrade } from '../types/market';
import { ArrowDownRight, ArrowUpRight, ShieldAlert } from 'lucide-react';

interface OrderBookPanelProps {
  orderBook: OrderBook | null;
  recentTrades: RecentTrade[];
  symbol: string;
}

export const OrderBookPanel: React.FC<OrderBookPanelProps> = ({
  orderBook,
  recentTrades,
  symbol,
}) => {
  const maxAskTotal = orderBook?.asks?.[orderBook.asks.length - 1]?.total || 1;
  const maxBidTotal = orderBook?.bids?.[orderBook.bids.length - 1]?.total || 1;
  const maxTotal = Math.max(maxAskTotal, maxBidTotal);

  return (
    <div className="bg-bg-card border border-border-card rounded flex flex-col h-full text-xs font-mono select-none">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-card flex items-center justify-between bg-bg-surface/30 shrink-0">
        <span className="font-bold tracking-wider text-text-primary">
          ORDER BOOK ({symbol})
        </span>
        <span className="text-[10px] text-text-muted">
          SPREAD: {orderBook?.spread ? `$${orderBook.spread.toFixed(2)}` : '—'}{' '}
          ({orderBook?.spreadBps ? `${orderBook.spreadBps.toFixed(1)} bps` : '—'})
        </span>
      </div>

      <div className="flex-1 flex flex-col p-3 space-y-3 overflow-y-auto">
        {/* Order Book Table */}
        <div className="space-y-1">
          <div className="grid grid-cols-3 text-[10px] text-text-muted pb-1 border-b border-border-card/50">
            <span>PRICE</span>
            <span className="text-right">SIZE</span>
            <span className="text-right">TOTAL</span>
          </div>

          {/* Asks (Sell Orders - descending so lowest ask is closest to spread) */}
          <div className="space-y-0.5">
            {orderBook?.asks?.slice(0, 5).reverse().map((ask, i) => {
              const depthPct = Math.min(100, (ask.total / maxTotal) * 100);
              return (
                <div key={`ask-${i}`} className="relative grid grid-cols-3 text-[11px] py-0.5 px-1 rounded overflow-hidden">
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-bear-red/15 pointer-events-none transition-all"
                    style={{ width: `${depthPct}%` }}
                  />
                  <span className="text-bear-red font-medium tabular-nums">{ask.price.toFixed(2)}</span>
                  <span className="text-text-secondary text-right tabular-nums">{ask.size.toFixed(4)}</span>
                  <span className="text-text-muted text-right tabular-nums">{ask.total.toFixed(3)}</span>
                </div>
              );
            })}
          </div>

          {/* Mid Price Spread Divider */}
          <div className="py-1 px-2 my-1 bg-bg-surface/80 rounded border border-border-card/60 flex items-center justify-between text-[11px]">
            <span className="text-text-muted text-[10px]">MID SPREAD</span>
            <span className="font-bold text-accent-cyan tabular-nums">
              {orderBook?.asks?.[0] && orderBook?.bids?.[0]
                ? `$${((orderBook.asks[0].price + orderBook.bids[0].price) / 2).toFixed(2)}`
                : '—'}
            </span>
          </div>

          {/* Bids (Buy Orders) */}
          <div className="space-y-0.5">
            {orderBook?.bids?.slice(0, 5).map((bid, i) => {
              const depthPct = Math.min(100, (bid.total / maxTotal) * 100);
              return (
                <div key={`bid-${i}`} className="relative grid grid-cols-3 text-[11px] py-0.5 px-1 rounded overflow-hidden">
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-bull-green/15 pointer-events-none transition-all"
                    style={{ width: `${depthPct}%` }}
                  />
                  <span className="text-bull-green font-medium tabular-nums">{bid.price.toFixed(2)}</span>
                  <span className="text-text-secondary text-right tabular-nums">{bid.size.toFixed(4)}</span>
                  <span className="text-text-muted text-right tabular-nums">{bid.total.toFixed(3)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Trades Stream */}
        <div className="pt-2 border-t border-border-card/60">
          <div className="flex items-center justify-between mb-1.5 text-[10px] text-text-muted font-bold tracking-wider">
            <span>LIVE EXECUTIONS</span>
            <span>TIME</span>
          </div>
          <div className="space-y-1 max-h-[140px] overflow-y-auto">
            {recentTrades.slice(0, 8).map((trade) => {
              const date = new Date(trade.time);
              const timeStr = `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}:${date.getSeconds().toString().padStart(2, '0')}`;
              return (
                <div key={trade.id} className="flex items-center justify-between text-[11px] py-0.5 px-1 rounded hover:bg-bg-surface/40 transition">
                  <div className="flex items-center space-x-1.5">
                    {trade.side === 'buy' ? (
                      <ArrowUpRight className="w-3 h-3 text-bull-green" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3 text-bear-red" />
                    )}
                    <span className={`font-semibold tabular-nums ${trade.side === 'buy' ? 'text-bull-green' : 'text-bear-red'}`}>
                      ${trade.price.toFixed(2)}
                    </span>
                    <span className="text-text-muted text-[10px]">
                      {trade.size.toFixed(3)}
                    </span>
                    {trade.isWhale && (
                      <span className="bg-accent-amber/20 text-accent-amber border border-accent-amber/40 text-[9px] px-1 py-0.2 rounded font-bold flex items-center space-x-0.5">
                        <ShieldAlert className="w-2.5 h-2.5" />
                        <span>WHALE</span>
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-text-muted">{timeStr}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
