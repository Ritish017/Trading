import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Layers,
  Activity,
  TrendingUp,
  TrendingDown,
  Clock,
  Hash,
  Scale,
  RefreshCw,
  ExternalLink,
  Target,
  FileText,
  BarChart2,
  DollarSign,
  PieChart
} from 'lucide-react';

interface ForecastSnapshot {
  snapshot_id: string;
  forecast_id: string;
  version: number;
  instrument_id: string;
  symbol: string;
  exchange: string;
  asset_class: string;
  reference_price: number;
  currency: string;
  creation_timestamp: number;
  forecast_horizon: string;
  valid_until: number;
  direction: string;
  confidence: number;
  bullish_probability: number;
  base_probability: number;
  bearish_probability: number;
  bull_target: number;
  base_target: number;
  bear_target: number;
  sha256_hash: string;
  feed_latency: string;
  thesis_summary: string;
}

interface ForwardEvaluationItem {
  evaluation_id: string;
  snapshot_id: string;
  symbol: string;
  horizon: string;
  evaluated_at: number;
  reference_price: number;
  realized_price: number;
  realized_return_pct: number;
  expected_return_pct: number;
  absolute_error: number;
  percentage_error: number;
  directional_outcome: string;
  target_hit: boolean;
  brier_score_contribution: number;
  invalidation_triggered: boolean;
  actual_direction_binary: number;
  forecast_confidence: number;
}

interface PaperTradeItem {
  trade_id: string;
  symbol: string;
  side: string;
  status: string;
  quantity: number;
  entry_timestamp: number;
  entry_price: number;
  stop_loss: number;
  target: number;
  exit_timestamp?: number;
  exit_price?: number;
  gross_pnl: number;
  net_pnl: number;
  return_pct: number;
  exit_reason?: string;
  charges: {
    brokerage: number;
    stt_or_ctt: number;
    exchange_turnover: number;
    sebi_turnover_fee: number;
    gst: number;
    stamp_duty: number;
    slippage_loss: number;
    total_friction: number;
  };
}

interface PortfolioSummary {
  initial_capital: number;
  current_equity: number;
  total_net_pnl: number;
  total_statutory_frictions: number;
  total_trades: number;
  open_positions: number;
  win_rate_pct: number;
  profit_factor: number;
  max_drawdown_pct: number;
  equity_curve: Array<{ timestamp: number; equity: number; net_pnl: number; drawdown_pct: number }>;
}

interface AnalyticsData {
  global_metrics: {
    sample_size: number;
    directional_accuracy_pct?: number;
    mean_absolute_error_pct?: number;
    root_mean_squared_error_pct?: number;
    brier_score?: number;
    expected_calibration_error?: number;
    win_rate_pct?: number;
    profit_factor?: number;
    sharpe_ratio?: number;
    max_drawdown_pct?: number;
    overconfidence_delta_pct?: number;
    status: string;
  };
  by_instrument: Record<string, any>;
  by_horizon: Record<string, any>;
  total_evaluations: number;
}

interface GateStatus {
  live_trading_locked: boolean;
  lock_reason: string;
  consecutive_sessions_tracked: number;
  required_consecutive_sessions: number;
  session_gate_cleared: boolean;
  tracked_sessions: string[];
  status_label: string;
}

export const ForecastValidationDashboard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'snapshots' | 'accuracy' | 'paper' | 'postmortem'>('accuracy');
  const [snapshots, setSnapshots] = useState<ForecastSnapshot[]>([]);
  const [evaluations, setEvaluations] = useState<ForwardEvaluationItem[]>([]);
  const [paperTrades, setPaperTrades] = useState<PaperTradeItem[]>([]);
  const [portfolioSummary, setPortfolioSummary] = useState<PortfolioSummary | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [gateStatus, setGateStatus] = useState<GateStatus | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchValidationData = async () => {
    setIsLoading(true);
    try {
      const [snapRes, evalRes, paperRes, anaRes, gateRes] = await Promise.allSettled([
        fetch('/api/v1/validation/forecasts?limit=30').then((r) => (r.ok ? r.json() : [])),
        fetch('/api/v1/validation/evaluations?limit=30').then((r) => (r.ok ? r.json() : [])),
        fetch('/api/v1/validation/paper-ledger').then((r) => (r.ok ? r.json() : { trades: [], portfolio_summary: null })),
        fetch('/api/v1/validation/analytics').then((r) => (r.ok ? r.json() : null)),
        fetch('/api/v1/validation/gate-status').then((r) => (r.ok ? r.json() : null)),
      ]);

      if (snapRes.status === 'fulfilled') setSnapshots(snapRes.value || []);
      if (evalRes.status === 'fulfilled') setEvaluations(evalRes.value || []);
      if (paperRes.status === 'fulfilled') {
        setPaperTrades(paperRes.value.trades || []);
        setPortfolioSummary(paperRes.value.portfolio_summary || null);
      }
      if (anaRes.status === 'fulfilled') setAnalytics(anaRes.value || null);
      if (gateRes.status === 'fulfilled') setGateStatus(gateRes.value || null);
    } catch (err) {
      console.error('Failed to load validation telemetry:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchValidationData();
  }, []);

  const globalMetrics = analytics?.global_metrics;
  const isSampleAdequate = globalMetrics && globalMetrics.status !== 'INSUFFICIENT_DATA';

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 text-slate-100 shadow-xl backdrop-blur-sm space-y-4">
      {/* Header & Gate Status Banner */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-lg text-emerald-400">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-bold text-slate-100 tracking-wide uppercase">
                APEX Phase 4 — Out-of-Sample Validation & Paper Trading Engine
              </h2>
              <span className="px-2 py-0.5 text-xs font-semibold rounded bg-cyan-950/60 border border-cyan-800 text-cyan-300">
                PROVENANCE AUDITED
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Blind forward evaluation, itemized Indian transaction frictions, and immutable SHA-256 forecast ledger.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {/* Live Trading Lock Badge */}
          <div className="flex items-center space-x-1.5 px-3 py-1 rounded-md bg-amber-950/40 border border-amber-800/60 text-amber-300 text-xs font-medium">
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <span>LIVE TRADING: LOCKED</span>
          </div>

          <button
            onClick={fetchValidationData}
            disabled={isLoading}
            className="flex items-center space-x-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md text-xs text-slate-300 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Validation Gate Continuity Tracker */}
      <div className="p-3 bg-slate-950/60 border border-slate-800/80 rounded-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
        <div className="flex items-center space-x-2 text-xs">
          <ShieldAlert className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span className="text-slate-300">
            Consecutive Forward Sessions Tracked:{' '}
            <strong className="text-emerald-400">
              {gateStatus?.consecutive_sessions_tracked || 1} of {gateStatus?.required_consecutive_sessions || 5} Required Sessions
            </strong>
          </span>
          <span className="text-slate-500">|</span>
          <span className="text-slate-400 text-[11px]">
            {gateStatus?.session_gate_cleared ? '✓ Gate Cleared (Infrastructure Validated)' : '⏳ Active Forward Tracking in Progress'}
          </span>
        </div>
        <div className="text-[11px] text-slate-400 flex items-center space-x-1">
          <span>Tracked Dates:</span>
          <span className="font-mono text-slate-300">
            {gateStatus?.tracked_sessions?.join(', ') || new Date().toISOString().split('T')[0]}
          </span>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex space-x-2 border-b border-slate-800 text-xs font-medium">
        <button
          onClick={() => setActiveTab('accuracy')}
          className={`pb-2 px-3 flex items-center space-x-1.5 border-b-2 transition-colors ${
            activeTab === 'accuracy'
              ? 'border-emerald-500 text-emerald-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <BarChart2 className="w-3.5 h-3.5" />
          <span>Forward Accuracy & Calibration</span>
        </button>

        <button
          onClick={() => setActiveTab('paper')}
          className={`pb-2 px-3 flex items-center space-x-1.5 border-b-2 transition-colors ${
            activeTab === 'paper'
              ? 'border-emerald-500 text-emerald-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <DollarSign className="w-3.5 h-3.5" />
          <span>Paper Trading Ledger & Frictions</span>
        </button>

        <button
          onClick={() => setActiveTab('snapshots')}
          className={`pb-2 px-3 flex items-center space-x-1.5 border-b-2 transition-colors ${
            activeTab === 'snapshots'
              ? 'border-emerald-500 text-emerald-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <Hash className="w-3.5 h-3.5" />
          <span>Immutable Forecast Snapshots</span>
        </button>

        <button
          onClick={() => setActiveTab('postmortem')}
          className={`pb-2 px-3 flex items-center space-x-1.5 border-b-2 transition-colors ${
            activeTab === 'postmortem'
              ? 'border-emerald-500 text-emerald-400 font-semibold'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Reasoning Post-Mortem</span>
        </button>
      </div>

      {/* TAB 1: Forward Accuracy & Calibration */}
      {activeTab === 'accuracy' && (
        <div className="space-y-4">
          {/* Key Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Directional Hit Rate</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {isSampleAdequate && globalMetrics.directional_accuracy_pct !== undefined
                  ? `${globalMetrics.directional_accuracy_pct}%`
                  : 'N/A*'}
              </div>
              <span className="text-[10px] text-slate-500">
                {isSampleAdequate ? 'Verified Realized Direction' : '*Sample < 10 (Zero-Mock)'}
              </span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Brier Score</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {isSampleAdequate && globalMetrics.brier_score !== undefined
                  ? globalMetrics.brier_score.toFixed(4)
                  : 'N/A*'}
              </div>
              <span className="text-[10px] text-slate-500">
                {isSampleAdequate ? 'Lower is better (0.0 = perfect)' : '*Awaiting Session Closes'}
              </span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">MAE (Error %)</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {isSampleAdequate && globalMetrics.mean_absolute_error_pct !== undefined
                  ? `${globalMetrics.mean_absolute_error_pct}%`
                  : 'N/A*'}
              </div>
              <span className="text-[10px] text-slate-500">Mean Absolute Target Error</span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Expected Calib. Error (ECE)</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {isSampleAdequate && globalMetrics.expected_calibration_error !== undefined
                  ? globalMetrics.expected_calibration_error.toFixed(4)
                  : 'N/A*'}
              </div>
              <span className="text-[10px] text-slate-500">Probability Reliability Delta</span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Overconfidence Gap</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {isSampleAdequate && globalMetrics.overconfidence_delta_pct !== undefined
                  ? `${globalMetrics.overconfidence_delta_pct > 0 ? '+' : ''}${globalMetrics.overconfidence_delta_pct}%`
                  : 'N/A*'}
              </div>
              <span className="text-[10px] text-slate-500">Confidence − Directional Accuracy</span>
            </div>
          </div>

          {/* Evaluations Table */}
          <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/50">
            <div className="p-3 bg-slate-900/60 border-b border-slate-800 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Realized Forward Evaluations ({evaluations.length} Tracked)
              </span>
              <span className="text-[11px] text-slate-500">Tested across 1H, 4H, 1D, 3D, 5D horizons</span>
            </div>

            {evaluations.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs space-y-1">
                <AlertTriangle className="w-5 h-5 text-amber-400 mx-auto mb-1" />
                <p className="font-semibold text-slate-300">No Forward Evaluations Closed Yet</p>
                <p className="text-slate-500 text-[11px]">
                  Evaluations trigger strictly after forecast horizons reach maturity without lookahead bias.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Symbol</th>
                      <th className="p-2.5">Horizon</th>
                      <th className="p-2.5">Reference Px</th>
                      <th className="p-2.5">Realized Px</th>
                      <th className="p-2.5">Return %</th>
                      <th className="p-2.5">Direction Result</th>
                      <th className="p-2.5">Target Hit</th>
                      <th className="p-2.5">Brier Contrib.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {evaluations.map((ev) => (
                      <tr key={ev.evaluation_id} className="hover:bg-slate-800/30">
                        <td className="p-2.5 font-bold text-slate-100">{ev.symbol}</td>
                        <td className="p-2.5 font-mono">{ev.horizon}</td>
                        <td className="p-2.5 font-mono">₹{ev.reference_price.toLocaleString()}</td>
                        <td className="p-2.5 font-mono font-bold">₹{ev.realized_price.toLocaleString()}</td>
                        <td className={`p-2.5 font-mono font-bold ${ev.realized_return_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {ev.realized_return_pct >= 0 ? '+' : ''}{ev.realized_return_pct}%
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              ev.directional_outcome === 'CORRECT'
                                ? 'bg-emerald-950 border border-emerald-800 text-emerald-300'
                                : ev.directional_outcome === 'NEUTRAL_WITHIN_BAND'
                                ? 'bg-blue-950 border border-blue-800 text-blue-300'
                                : 'bg-rose-950 border border-rose-800 text-rose-300'
                            }`}
                          >
                            {ev.directional_outcome}
                          </span>
                        </td>
                        <td className="p-2.5 font-mono">
                          {ev.target_hit ? <span className="text-emerald-400 font-bold">YES</span> : <span className="text-slate-500">NO</span>}
                        </td>
                        <td className="p-2.5 font-mono text-slate-300">{ev.brier_score_contribution.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Simulated Paper Trading Ledger */}
      {activeTab === 'paper' && (
        <div className="space-y-4">
          {/* Portfolio Metric Overview */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Simulated Equity</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                ₹{portfolioSummary ? portfolioSummary.current_equity.toLocaleString() : '1,000,000'}
              </div>
              <span className="text-[10px] text-slate-500">Baseline Capital ₹10,00,000</span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Total Realized Net PnL</span>
              <div
                className={`text-xl font-bold font-mono mt-1 ${
                  portfolioSummary && portfolioSummary.total_net_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                ₹{portfolioSummary ? portfolioSummary.total_net_pnl.toLocaleString() : '0.00'}
              </div>
              <span className="text-[10px] text-slate-500">Post-Statutory Charges & Slippage</span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Indian Statutory Fees Deducted</span>
              <div className="text-xl font-bold font-mono mt-1 text-amber-400">
                ₹{portfolioSummary ? portfolioSummary.total_statutory_frictions.toLocaleString() : '0.00'}
              </div>
              <span className="text-[10px] text-slate-500">STT/CTT + Turnover + GST + Stamp</span>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg">
              <span className="text-[11px] text-slate-400 uppercase tracking-wider block">Max Drawdown</span>
              <div className="text-xl font-bold font-mono mt-1 text-slate-100">
                {portfolioSummary ? `${portfolioSummary.max_drawdown_pct}%` : '0.00%'}
              </div>
              <span className="text-[10px] text-slate-500">Peak-to-Trough Dynamic Equity</span>
            </div>
          </div>

          {/* Paper Trades List */}
          <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/50">
            <div className="p-3 bg-slate-900/60 border-b border-slate-800 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Simulated Execution Ledger ({paperTrades.length} Trades)
              </span>
              <span className="text-[11px] text-amber-400 font-medium">No live broker routing</span>
            </div>

            {paperTrades.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs">
                No simulated paper trades opened yet. New forecast events populate this ledger automatically.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Trade ID</th>
                      <th className="p-2.5">Symbol</th>
                      <th className="p-2.5">Side</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Entry Px</th>
                      <th className="p-2.5">Exit Px</th>
                      <th className="p-2.5">Friction Fees</th>
                      <th className="p-2.5">Net PnL</th>
                      <th className="p-2.5">Exit Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {paperTrades.map((t) => (
                      <tr key={t.trade_id} className="hover:bg-slate-800/30">
                        <td className="p-2.5 font-mono text-slate-400">{t.trade_id.slice(0, 8)}...</td>
                        <td className="p-2.5 font-bold text-slate-100">{t.symbol}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              t.side === 'LONG' ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950 text-rose-300'
                            }`}
                          >
                            {t.side}
                          </span>
                        </td>
                        <td className="p-2.5 font-mono text-[11px]">{t.status}</td>
                        <td className="p-2.5 font-mono">₹{t.entry_price.toLocaleString()}</td>
                        <td className="p-2.5 font-mono">{t.exit_price ? `₹${t.exit_price.toLocaleString()}` : '—'}</td>
                        <td className="p-2.5 font-mono text-amber-400">₹{t.charges?.total_friction?.toFixed(2) || '0.00'}</td>
                        <td className={`p-2.5 font-mono font-bold ${t.net_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          ₹{t.net_pnl.toLocaleString()}
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-400">{t.exit_reason || 'IN_POSITION'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Immutable Forecast Snapshots */}
      {activeTab === 'snapshots' && (
        <div className="space-y-4">
          <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950/50">
            <div className="p-3 bg-slate-900/60 border-b border-slate-800 flex justify-between items-center">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Cryptographically Sealed Snapshot Ledger ({snapshots.length} Snapshots)
              </span>
              <span className="text-[11px] text-emerald-400">Append-only • Non-overwritable</span>
            </div>

            {snapshots.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs">
                No immutable snapshots captured yet. Triggering research forecasts populates this ledger.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900/80 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Snapshot ID</th>
                      <th className="p-2.5">Symbol</th>
                      <th className="p-2.5">Horizon</th>
                      <th className="p-2.5">Ref Px</th>
                      <th className="p-2.5">Bull Target</th>
                      <th className="p-2.5">Bear Target</th>
                      <th className="p-2.5">Direction</th>
                      <th className="p-2.5">Confidence</th>
                      <th className="p-2.5">SHA-256 Hash</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {snapshots.map((s) => (
                      <tr key={s.snapshot_id} className="hover:bg-slate-800/30">
                        <td className="p-2.5 font-mono text-cyan-400">{s.snapshot_id}</td>
                        <td className="p-2.5 font-bold text-slate-100">{s.symbol}</td>
                        <td className="p-2.5 font-mono">{s.forecast_horizon}</td>
                        <td className="p-2.5 font-mono">₹{s.reference_price.toLocaleString()}</td>
                        <td className="p-2.5 font-mono text-emerald-400">₹{s.bull_target.toLocaleString()}</td>
                        <td className="p-2.5 font-mono text-rose-400">₹{s.bear_target.toLocaleString()}</td>
                        <td className="p-2.5 font-bold">{s.direction}</td>
                        <td className="p-2.5 font-mono">{(s.confidence * 100).toFixed(0)}%</td>
                        <td className="p-2.5 font-mono text-[10px] text-slate-500" title={s.sha256_hash}>
                          {s.sha256_hash.slice(0, 10)}...{s.sha256_hash.slice(-6)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Reasoning Post-Mortem */}
      {activeTab === 'postmortem' && (
        <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-lg space-y-3">
          <div className="flex items-center space-x-2 text-xs text-slate-300 font-semibold uppercase">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>LLM Dialectical Reasoning Forensic Audit</span>
          </div>
          <p className="text-xs text-slate-400">
            Every out-of-sample forecast is paired with an automated post-mortem evaluating:
          </p>
          <ul className="text-xs text-slate-300 space-y-1.5 list-disc pl-4">
            <li>
              <strong>Supporting Evidence Utility:</strong> Scores which technical indicators, macroeconomic feeds, or inventories accurately anticipated market momentum.
            </li>
            <li>
              <strong>Overconfidence Penalty:</strong> Flags predictions where the model claimed &gt;70% confidence but the price reversed against the thesis.
            </li>
            <li>
              <strong>Failed Assumptions & Catalyst Tracking:</strong> Identifies unpriced central bank speeches or unexpected supply shocks.
            </li>
            <li>
              <strong>Invalidation Trigger Compliance:</strong> Validates whether stop-loss corridors were respected before adverse drawdown occurred.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
};
