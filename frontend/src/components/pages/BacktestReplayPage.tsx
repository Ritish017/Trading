import React, { useState } from 'react';
import { RotateCcw, BarChart2, Play, Sparkles, Sliders, ShieldCheck, ArrowUpRight, TrendingUp } from 'lucide-react';
import { NSEStock } from '../../types/indianMarket';

interface BacktestReplayPageProps {
  stocks: NSEStock[];
  selectedSymbol: string;
  onOpenReplayModal: () => void;
}

export const BacktestReplayPage: React.FC<BacktestReplayPageProps> = ({
  stocks,
  selectedSymbol,
  onOpenReplayModal,
}) => {
  const [strategyType, setStrategyType] = useState('VWAP_MOMENTUM');
  const [capital, setCapital] = useState(1000000);
  const [lookbackDays, setLookbackDays] = useState(30);
  const [isRunning, setIsRunning] = useState(false);
  const [results, setResults] = useState<any | null>(null);

  const handleRunBacktest = async () => {
    setIsRunning(true);
    try {
      const res = await fetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSymbol,
          strategy_id: strategyType,
          lookback_days: lookbackDays,
          initialCapital: capital,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setResults(data);
      } else {
        const err = await res.json().catch(() => ({}));
        setResults({
          error: true,
          message: typeof err.detail === 'string' ? err.detail : 'Insufficient historical data or market feed offline for backtesting this instrument.'
        });
      }
    } catch (e: any) {
      setResults({
        error: true,
        message: 'Network error connecting to quantitative backtest service.'
      });
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="flex-1 p-3 flex flex-col space-y-3 h-[calc(100vh-175px)] overflow-y-auto custom-scrollbar">
      {/* Top Banner: Market Replay Launcher */}
      <div className="bg-gradient-to-r from-[#181a24] via-[#1c1e27] to-[#14151b] border border-stone-800/80 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-400">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="font-extrabold text-sm text-white font-mono uppercase">Candle-by-Candle Market Replay</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30">
                HISTORICAL SIMULATOR
              </span>
            </div>
            <p className="text-xs text-stone-400">Play the latest available five-minute candles for the selected instrument.</p>
          </div>
        </div>

        <button
          onClick={onOpenReplayModal}
          className="flex items-center space-x-2 px-4 py-2 bg-sky-500 hover:bg-sky-400 text-stone-950 font-bold font-mono text-xs rounded-xl shadow-lg shadow-sky-500/20 cursor-pointer transition-all active:scale-95"
        >
          <Play className="w-4 h-4 fill-current" />
          <span>Launch Replay Player</span>
        </button>
      </div>

      {/* Main Grid: Backtester Configuration & Results Output */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-[450px]">
        {/* Left Column (Col 4): Strategy Parameters */}
        <div className="md:col-span-4 bg-[#1c1e27] border border-stone-800/80 rounded-2xl p-4 flex flex-col space-y-4">
          <div className="flex items-center space-x-2 border-b border-stone-800/60 pb-2">
            <Sliders className="w-4 h-4 text-amber-400" />
            <span className="font-extrabold font-mono text-xs text-white uppercase">Strategy Configuration</span>
          </div>

          <div className="space-y-3 font-mono text-xs">
            <div>
              <label className="text-[10px] uppercase text-stone-400 block mb-1">Target Symbol</label>
              <input
                type="text"
                disabled
                value={selectedSymbol}
                className="w-full bg-[#14151b] border border-stone-800 rounded-xl px-3 py-2 text-stone-200 font-bold"
              />
            </div>

            <div>
              <label className="text-[10px] uppercase text-stone-400 block mb-1">Strategy Hypothesis</label>
              <select
                value={strategyType}
                onChange={(e) => setStrategyType(e.target.value)}
                className="w-full bg-[#14151b] border border-stone-800 rounded-xl px-3 py-2 text-stone-200 font-medium focus:outline-none focus:border-amber-500"
              >
                <option value="VWAP_MOMENTUM">VWAP Momentum</option>
                <option value="RSI_OVERSOLD_REVERSAL">RSI Oversold Reversal</option>
                <option value="BOLLINGER_MEAN_REVERSION">Bollinger Mean Reversion</option>
                <option value="ORB_BREAKOUT">Opening Range Breakout (ORB)</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] uppercase text-stone-400 block mb-1">Initial Capital (₹)</label>
              <input
                type="number"
                value={capital}
                onChange={(e) => setCapital(Number(e.target.value))}
                className="w-full bg-[#14151b] border border-stone-800 rounded-xl px-3 py-2 text-stone-200"
              />
            </div>

            <div>
              <label className="text-[10px] uppercase text-stone-400 block mb-1">Lookback Period (Days)</label>
              <input
                type="number"
                value={lookbackDays}
                min={1}
                max={60}
                onChange={(e) => setLookbackDays(Number(e.target.value))}
                className="w-full bg-[#14151b] border border-stone-800 rounded-xl px-3 py-2 text-stone-200"
              />
            </div>
          </div>

          <button
            onClick={handleRunBacktest}
            disabled={isRunning || !Number.isInteger(lookbackDays) || lookbackDays < 1 || lookbackDays > 60 || !Number.isFinite(capital) || capital <= 0}
            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-black font-mono text-xs shadow-lg shadow-amber-500/20 cursor-pointer transition-all active:scale-95 disabled:opacity-50 mt-auto"
          >
            {isRunning ? 'Running Quantitative Engine...' : 'Execute Event-Driven Backtest'}
          </button>
        </div>

        {/* Right Column (Col 8): Backtest Quantitative Metrics */}
        <div className="md:col-span-8 bg-[#1c1e27] border border-stone-800/80 rounded-2xl p-4 flex flex-col space-y-4">
          <div className="flex items-center space-x-2 border-b border-stone-800/60 pb-2">
            <BarChart2 className="w-4 h-4 text-emerald-400" />
            <span className="font-extrabold font-mono text-xs text-white uppercase">Performance Metrics & Statistics</span>
          </div>

          {results ? (
            results.error ? (
              <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl text-rose-300 text-xs font-mono">
                <div className="font-bold mb-1">Backtest Execution Notice</div>
                <div>{results.message}</div>
              </div>
            ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[9px] uppercase text-stone-500">Net Profit</span>
                  <div className="text-base font-black text-emerald-400">
                    {results.netProfit >= 0 ? '+' : ''}₹{Number(results.netProfit || 0).toLocaleString()}
                  </div>
                </div>

                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[9px] uppercase text-stone-500">Win Rate</span>
                  <div className="text-base font-black text-stone-100">{results.winRate || results.win_rate_pct || 0}%</div>
                </div>

                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[9px] uppercase text-stone-500">Profit Factor</span>
                  <div className="text-base font-black text-amber-400">{results.profitFactor || results.profit_factor || 0}x</div>
                </div>

                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[9px] uppercase text-stone-500">Sharpe Ratio</span>
                  <div className="text-base font-black text-sky-400">{results.sharpeRatio || results.sharpe_ratio || 0}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono text-xs">
                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[10px] text-stone-400">Total Trades:</span>
                  <span className="font-bold text-white ml-2">{results.totalTrades || results.total_trades || 0}</span>
                </div>
                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[10px] text-stone-400">Max Drawdown:</span>
                  <span className="font-bold text-rose-400 ml-2">-{results.maxDrawdown || results.max_drawdown_pct || 0}%</span>
                </div>
                <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800">
                  <span className="text-[10px] text-stone-400">Walk Forward:</span>
                  <span className={`font-bold ml-2 ${results.walk_forward_status === 'PASS' ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {results.walk_forward_status || 'Unavailable'}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-[#14151b] rounded-xl border border-stone-800 text-xs font-mono text-stone-300">
                <div className="text-amber-400 font-bold mb-1 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Quantitative Model Evaluation</span>
                </div>
                <p className="text-[11px] text-stone-400 leading-relaxed font-sans">
                  Total return: {results.totalReturnPct || results.total_return_pct || 0}% across {results.totalTrades || results.total_trades || 0} executed trades with {results.walk_forward_status === 'PASS' ? 'verified out-of-sample stability' : 'out-of-sample review required'}.
                </p>
              </div>
            </div>
            )
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2 text-stone-500 font-mono text-xs">
              <BarChart2 className="w-8 h-8 text-stone-600" />
              <p>Configure parameters on the left and click &ldquo;Execute Event-Driven Backtest&rdquo; to view quantitative results.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
