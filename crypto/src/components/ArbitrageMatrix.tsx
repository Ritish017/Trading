import React from 'react';
import { ArrowRightLeft, AlertCircle, CheckCircle } from 'lucide-react';
import type { LiquidityPool, MarketTicker } from '../types/market';

interface ArbitrageMatrixProps {
  currentTicker?: MarketTicker;
  pools: LiquidityPool[];
  symbol: string;
}

export const ArbitrageMatrix: React.FC<ArbitrageMatrixProps> = ({
  currentTicker,
  pools,
  symbol,
}) => {
  const cexPrice = currentTicker?.price || 0;

  // Find relevant pools for the current active token
  const baseAsset = symbol.split('/')[0];
  const relevantPools = pools.filter(
    (p) =>
      p.baseToken.toUpperCase() === baseAsset.toUpperCase() ||
      p.name.toUpperCase().includes(baseAsset.toUpperCase())
  );

  return (
    <div className="bg-bg-card border border-border-card rounded flex flex-col h-full font-mono text-xs select-none">
      {/* Header */}
      <div className="px-3 py-2 border-b border-border-card bg-bg-surface/30 flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-1.5">
          <ArrowRightLeft className="w-3.5 h-3.5 text-accent-cyan" />
          <span className="font-bold tracking-wider text-text-primary">
            DEX / CEX ARBITRAGE MATRIX
          </span>
        </div>
        <span className="text-[10px] text-text-muted">
          CEX BENCHMARK: ${cexPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>

      <div className="p-3 space-y-2 flex-1 overflow-y-auto">
        {relevantPools.length === 0 ? (
          <div className="text-center py-6 text-text-muted text-[11px]">
            No DEX liquidity pools found matching {baseAsset}. Select a supported asset from the watchlist.
          </div>
        ) : (
          relevantPools.slice(0, 4).map((pool) => {
            const dexPrice = pool.priceUsd;
            const diff = dexPrice - cexPrice;
            const diffPct = cexPrice > 0 ? (diff / cexPrice) * 100 : 0;
            const absDiffPct = Math.abs(diffPct);
            const isProfitable = absDiffPct > 0.35; // Profitable after DEX fee (0.3%) + gas

            return (
              <div
                key={pool.id}
                className="p-2.5 rounded bg-bg-surface/50 border border-border-card/60 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center space-x-1.5 font-bold text-text-primary text-[11px]">
                    <span>{pool.dex}</span>
                    <span className="text-[9px] text-accent-cyan uppercase bg-accent-cyan/10 px-1 rounded">
                      {pool.chain}
                    </span>
                  </div>
                  <div className="text-[10px] text-text-muted mt-0.5">
                    DEX Pool Price: ${dexPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>

                <div className="text-right">
                  <div className={`font-bold tabular-nums text-[11px] ${diff >= 0 ? 'text-bull-green' : 'text-bear-red'}`}>
                    {diff >= 0 ? '+' : ''}${diff.toFixed(2)} ({diffPct >= 0 ? '+' : ''}{diffPct.toFixed(2)}%)
                  </div>
                  <div className="text-[9px] mt-0.5 flex items-center justify-end space-x-1">
                    {isProfitable ? (
                      <span className="text-bull-green flex items-center space-x-0.5 font-bold">
                        <CheckCircle className="w-2.5 h-2.5" />
                        <span>ARB OPPORTUNITY</span>
                      </span>
                    ) : (
                      <span className="text-text-muted flex items-center space-x-0.5">
                        <AlertCircle className="w-2.5 h-2.5" />
                        <span>WITHIN SPREAD</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
