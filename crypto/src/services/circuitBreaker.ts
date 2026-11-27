/**
 * ============================================================================
 * Crypto Labs - 4-Tier Graceful Degradation Circuit Breaker (Milestone 2)
 * ============================================================================
 * Manages transparent failover across 4 resilience tiers:
 *   Tier 1: LIVE_WEBSOCKET     - Real-time CEX WebSockets (Binance/Bybit)
 *   Tier 2: REST_POLLING       - DEX & CEX REST polling (DexScreener/Paprika)
 *   Tier 3: DEGRADED_FALLBACK  - Cross-provider failover & stale TTL cache
 *   Tier 4: OFFLINE_SIMULATION - Synthetic Stochastic Engine (Zero Crashes)
 */

import type { ConnectionState, DataSourceId } from '../types/market';

export interface SourceHealth {
  id: DataSourceId;
  state: 'ok' | 'degraded' | 'down';
  failureCount: number;
  successCount: number;
  lastError?: string;
  lastSuccess?: number;
}

export type StateChangeCallback = (state: ConnectionState, previousState: ConnectionState) => void;

export class CircuitBreaker {
  private state: ConnectionState = 'LIVE_WEBSOCKET';
  private failureCount = 0;
  private sourceHealth = new Map<DataSourceId, SourceHealth>();
  private subscribers = new Map<string, Set<(data: any) => void>>();
  private stateChangeListeners = new Set<StateChangeCallback>();

  constructor() {
    this.initSources();
  }

  private initSources(): void {
    const sources: DataSourceId[] = [
      'binance_ws',
      'bybit_ws',
      'dexscreener',
      'dexpaprika',
      'geckoterminal',
      'defillama',
      'simulation',
    ];
    for (const s of sources) {
      this.sourceHealth.set(s, {
        id: s,
        state: 'ok',
        failureCount: 0,
        successCount: 0,
      });
    }
  }

  // ─── State Inquiries ────────────────────────────────────────────────────────

  getConnectionState(): ConnectionState {
    return this.state;
  }

  getTier(): 1 | 2 | 3 | 4 {
    switch (this.state) {
      case 'LIVE_WEBSOCKET': return 1;
      case 'REST_POLLING': return 2;
      case 'DEGRADED_FALLBACK': return 3;
      case 'OFFLINE_SIMULATION': return 4;
    }
  }

  getSourceHealth(source?: DataSourceId): SourceHealth | SourceHealth[] {
    if (source) {
      return this.sourceHealth.get(source) || { id: source, state: 'down', failureCount: 99, successCount: 0 };
    }
    return Array.from(this.sourceHealth.values());
  }

  // ─── Failure & Success Accounting ──────────────────────────────────────────

  recordFailure(source: DataSourceId, error?: unknown): void {
    const h = this.sourceHealth.get(source);
    if (h) {
      h.failureCount++;
      h.lastError = error instanceof Error ? error.message : String(error || 'Unknown error');
      h.state = h.failureCount >= 3 ? 'down' : 'degraded';
      this.sourceHealth.set(source, h);
    }

    // Evaluate global circuit breaker state degradation
    this.failureCount++;
    this.evaluateState();
  }

  recordSuccess(source: DataSourceId): void {
    const h = this.sourceHealth.get(source);
    if (h) {
      h.successCount++;
      h.failureCount = 0;
      h.state = 'ok';
      h.lastSuccess = Date.now();
      h.lastError = undefined;
      this.sourceHealth.set(source, h);
    }

    // If primary stream succeeds, recover to Tier 1
    if (source === 'binance_ws' || source === 'bybit_ws') {
      this.failureCount = 0;
      this.setConnectionState('LIVE_WEBSOCKET');
    }
  }

  private evaluateState(): void {
    if (this.failureCount === 1) {
      this.setConnectionState('REST_POLLING');
    } else if (this.failureCount === 2) {
      this.setConnectionState('DEGRADED_FALLBACK');
    } else if (this.failureCount >= 3) {
      this.setConnectionState('OFFLINE_SIMULATION');
    }
  }

  // ─── Manual / Test Simulation Hooks ────────────────────────────────────────

  simulateDisconnect(): void {
    this.failureCount++;
    this.evaluateState();
  }

  simulateReconnect(): void {
    this.failureCount = 0;
    this.setConnectionState('LIVE_WEBSOCKET');
  }

  setConnectionState(newState: ConnectionState): void {
    if (this.state === newState) return;
    const previous = this.state;
    this.state = newState;

    // Notify generic subscribers (matching MockMarketDataStreamer.subscribe('state', cb))
    this.notify('state', newState);

    // Notify dedicated state change listeners
    for (const cb of this.stateChangeListeners) {
      try {
        cb(newState, previous);
      } catch {
        // Safe boundary
      }
    }
  }

  // ─── Subscription Handling (Matches MockMarketDataStreamer contract) ───────

  subscribe(channel: string, callback: (data: any) => void): () => void {
    if (!this.subscribers.has(channel)) {
      this.subscribers.set(channel, new Set());
    }
    this.subscribers.get(channel)!.add(callback);
    return () => {
      this.subscribers.get(channel)?.delete(callback);
    };
  }

  onStateChange(callback: StateChangeCallback): () => void {
    this.stateChangeListeners.add(callback);
    return () => {
      this.stateChangeListeners.delete(callback);
    };
  }

  private notify(channel: string, data: any): void {
    const set = this.subscribers.get(channel);
    if (set) {
      for (const cb of set) {
        try {
          cb(data);
        } catch {
          // Boundary protection against subscriber errors
        }
      }
    }
  }

  // ─── Resilient Operation Wrapper ───────────────────────────────────────────

  /**
   * Executes an asynchronous task with automated failure tracking and circuit tripping
   */
  async executeWithCircuit<T>(source: DataSourceId, task: () => Promise<T>): Promise<T> {
    try {
      const result = await task();
      this.recordSuccess(source);
      return result;
    } catch (err) {
      this.recordFailure(source, err);
      throw err;
    }
  }
}

export const circuitBreaker = new CircuitBreaker();
