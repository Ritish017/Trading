import React, { useState } from 'react';
import type { LiquidityPool, SupportedChain } from '../types/market';
import { Search, Droplets } from 'lucide-react';

interface PoolsPanelProps {
  pools: LiquidityPool[];
  selectedChain: SupportedChain;
  onSelectChain: (chain: SupportedChain) => void;
  onSelectPool?: (pool: LiquidityPool) => void;
}

const CHAINS: { id: SupportedChain; label: string }[] = [
  { id: 'ethereum', label: 'Ethereum' },
  { id: 'solana', label: 'Solana' },
  { id: 'base', label: 'Base' },
  { id: 'arbitrum', label: 'Arbitrum' },
  { id: 'bsc', label: 'BSC' },
  { id: 'polygon', label: 'Polygon' },
];

export const PoolsPanel: React.FC<PoolsPanelProps> = ({
  pools,
  selectedChain,
  onSelectChain,
  onSelectPool,
}) => {
  const [search, setSearch] = useState('');

  const filteredPools = pools.filter((p) => {
    const matchesChain = p.chain.toLowerCase() === selectedChain.toLowerCase();
    const matchesSearch =
      search === '' ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.dex.toLowerCase().includes(search.toLowerCase());
    return matchesChain && matchesSearch;
  });

  const formatUsd = (num: number) => {
    if (num >= 1e9) return `$${(num / 1e9).toFixed(2)}B`;
    if (num >= 1e6) return `$${(num / 1e6).toFixed(2)}M`;
    if (num >= 1e3) return `$${(num / 1e3).toFixed(1)}K`;
    return `$${num.toFixed(2)}`;
  };

  return (
    <div className="bg-bg-card border border-border-card rounded flex flex-col h-full font-mono text-xs select-none">
      {/* Header & Chain Selector */}
      <div className="p-2 border-b border-border-card bg-bg-surface/30 space-y-1.5 shrink-0">
        <div className="flex items-center justify-between">
          <span className="font-bold tracking-wider text-text-primary flex items-center space-x-1.5">
            <Droplets className="w-3.5 h-3.5 text-accent-cyan" />
            <span>DEX LIQUIDITY POOLS</span>
          </span>
          <span className="text-[10px] text-text-muted">
            {filteredPools.length} POOLS INDEXED
          </span>
        </div>

        {/* Chain Tabs */}
        <div className="flex items-center space-x-1 overflow-x-auto pb-1 text-[11px]">
          {CHAINS.map((chain) => (
            <button
              key={chain.id}
              onClick={() => onSelectChain(chain.id)}
              className={`px-2 py-0.5 rounded transition ${
                selectedChain === chain.id
                  ? 'bg-accent-cyan/20 text-accent-cyan border border-accent-cyan/30 font-bold'
                  : 'text-text-muted hover:text-text-primary'
              }`}
            >
              {chain.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3 h-3 absolute left-2 top-2 text-text-muted pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter pools (e.g. WETH, SOL, Aerodrome)..."
            className="w-full bg-bg-void border border-border-card rounded pl-7 pr-3 py-1 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-cyan"
          />
        </div>
      </div>

      {/* Pools Table */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        <div className="grid grid-cols-12 text-[10px] text-text-muted px-2 py-1 border-b border-border-card/40">
          <span className="col-span-5">PAIR / DEX</span>
          <span className="col-span-3 text-right">TVL (LIQ)</span>
          <span className="col-span-4 text-right">24H VOL</span>
        </div>

        {filteredPools.length === 0 ? (
          <div className="text-center py-6 text-text-muted text-[11px]">
            No pools matching query for {selectedChain}.
          </div>
        ) : (
          filteredPools.map((pool) => (
            <div
              key={pool.id}
              onClick={() => onSelectPool?.(pool)}
              className="grid grid-cols-12 items-center text-[11px] px-2 py-1.5 rounded hover:bg-bg-surface/60 border border-transparent hover:border-border-card/60 transition cursor-pointer"
            >
              <div className="col-span-5">
                <div className="font-bold text-text-primary flex items-center space-x-1">
                  <span>{pool.name}</span>
                  {pool.feeTier && (
                    <span className="text-[9px] text-accent-cyan/80 bg-accent-cyan/10 px-1 rounded">
                      {(pool.feeTier * 100).toFixed(2)}%
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-text-muted">{pool.dex}</div>
              </div>

              <div className="col-span-3 text-right">
                <div className="text-text-primary tabular-nums font-medium">
                  {formatUsd(pool.liquidityUsd)}
                </div>
                <div className="text-[9px] text-text-muted">TVL</div>
              </div>

              <div className="col-span-4 text-right">
                <div className="text-bull-green tabular-nums font-medium">
                  {formatUsd(pool.volume24h)}
                </div>
                <div className="text-[9px] text-text-muted">24h Vol</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
