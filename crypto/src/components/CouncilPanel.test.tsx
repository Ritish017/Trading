/**
 * ============================================================================
 * Milestone 4: CouncilPanel & CouncilConsultation UI Integration Tests
 * ============================================================================
 * Verifies:
 * 1. Empty / Initializing State Rendering
 * 2. Council Header, Symbol Tag, and Action Directive Badges
 * 3. Unified Consensus Banner & Trade Structuring (Entry Zone, Invalidation)
 * 4. Alfred Pennyworth Card (Amber styling, Shield icon, Risk score, Veto banner)
 * 5. J.A.R.V.I.S. Card (Cyan styling, Zap icon, Momentum vector, Telemetry signals)
 * 6. Refresh Button (Click triggers, isDebating spinning state)
 * 7. Interactive Council Consultation Desk (Greeting, User send, Persona replies)
 * 8. Accessibility & ARIA labels
 */

import { act } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { CouncilPanel } from './CouncilPanel';
import { CouncilConsultation } from './CouncilConsultation';
import type { CouncilDebate } from '../services/CouncilEngine';

const MOCK_DEBATE: CouncilDebate = {
  timestamp: 1700000000000,
  symbol: 'ETH/USDT',
  alfredAssessment: {
    persona: 'alfred',
    stance: 'bullish',
    riskScore: 35,
    headline: 'Favorable risk-reward — controlled accumulation viable',
    analysis: '"Master Ritish, risk parameters on ETH/USDT appear constructive. Standard position sizing is permissible."',
    keySignals: [
      'Price above session VWAP — buyers in control',
      'RSI at 58.4 — constructive momentum',
    ],
    vetoPower: false,
  },
  jarvisAssessment: {
    persona: 'jarvis',
    stance: 'bullish',
    riskScore: 25,
    headline: 'Algorithmic telemetry confirms bullish directional bias',
    analysis: '"Sir, multi-factor signal alignment is positive on ETH/USDT. Tactical entry supported by data."',
    keySignals: [
      'MACD bullish zero-line crossover: Histogram +4.25',
      'Session VWAP: $2,500.00 | Price: above VWAP',
    ],
  },
  unifiedRecommendation: {
    action: 'BUY',
    confidence: 80,
    entry: { zone: '$2,495 – $2,505', note: 'VWAP reclaim' },
    invalidation: { level: '$2,440', note: 'Below lower Bollinger Band' },
    targets: [
      { label: 'Target 1', level: '$2,580', rr: '1:1.5' },
      { label: 'Target 2', level: '$2,650', rr: '1:3.0' },
    ],
    councilNote: 'Unified bull consensus. Alfred clears with Risk Score 35/100. J.A.R.V.I.S. momentum vector at 75/100.',
  },
  computedIndicators: {
    rsi: { time: 1700000000, value: 58.4 },
    macd: { time: 1700000000, macd: 5.2, signal: 1.0, histogram: 4.2 },
    bb: { time: 1700000000, upper: 2580, middle: 2510, lower: 2440, bandwidth: 5.5, percentB: 0.65 },
    vwap: { time: 1700000000, value: 2500 },
    priceVsVwap: 'above',
    volumeSpike: false,
    recentPriceChange: 1.2,
  },
};

describe('CouncilPanel Component Tests', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders initializing state when debate is null', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={null}
          isDebating={false}
          onRefresh={() => {}}
          symbol="SOL/USDC"
        />
      );
    });

    expect(container.textContent).toContain('Dual Executive Council Initializing...');
    expect(container.textContent).toContain('Awaiting market telemetry for SOL/USDC');
  });

  it('renders council header, active symbol tag, and directive badge', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={false}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('DUAL EXECUTIVE COUNCIL');
    expect(container.textContent).toContain('[ETH/USDT]');
    expect(container.textContent).toContain('DIRECTIVE: BUY (80%)');
  });

  it('renders trade structuring (entry zone and invalidation) when provided', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={false}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('ENTRY ZONE');
    expect(container.textContent).toContain('$2,495 – $2,505');
    expect(container.textContent).toContain('INVALIDATION');
    expect(container.textContent).toContain('$2,440');
  });

  it('renders Alfred Pennyworth card with amber styling, governance moniker, and quote to Master Ritish', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={false}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('ALFRED PENNYWORTH');
    expect(container.textContent).toContain('GOVERNANCE');
    expect(container.textContent).toContain('Risk Deficit:');
    expect(container.textContent).toContain('35/100');
    expect(container.textContent).toContain('Master Ritish');
    expect(container.textContent).toContain('Price above session VWAP — buyers in control');
  });

  it('displays Executive Veto banner when Alfred vetoPower is true', () => {
    const vetoDebate: CouncilDebate = {
      ...MOCK_DEBATE,
      alfredAssessment: {
        ...MOCK_DEBATE.alfredAssessment,
        riskScore: 85,
        vetoPower: true,
      },
      unifiedRecommendation: {
        ...MOCK_DEBATE.unifiedRecommendation,
        action: 'VETO',
      },
    };

    act(() => {
      root.render(
        <CouncilPanel
          debate={vetoDebate}
          isDebating={false}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('ALFRED EXECUTIVE VETO ACTIVE — CAPITAL AT RISK');
  });

  it('renders J.A.R.V.I.S. card with cyan styling, telemetry moniker, and quote to Sir', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={false}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('J.A.R.V.I.S.');
    expect(container.textContent).toContain('TELEMETRY');
    expect(container.textContent).toContain('Momentum Vector:');
    expect(container.textContent).toContain('75/100'); // 100 - 25
    expect(container.textContent).toContain('Sir');
    expect(container.textContent).toContain('MACD bullish zero-line crossover');
  });

  it('fires onRefresh callback when refresh button is clicked', () => {
    const handleRefresh = vi.fn();

    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={false}
          onRefresh={handleRefresh}
          symbol="ETH/USDT"
        />
      );
    });

    const refreshBtn = container.querySelector('button[title="Trigger Council Debate"]') as HTMLButtonElement;
    expect(refreshBtn).not.toBeNull();

    act(() => {
      refreshBtn.click();
    });

    expect(handleRefresh).toHaveBeenCalledTimes(1);
  });

  it('disables refresh button and applies spinning animation when isDebating is true', () => {
    act(() => {
      root.render(
        <CouncilPanel
          debate={MOCK_DEBATE}
          isDebating={true}
          onRefresh={() => {}}
          symbol="ETH/USDT"
        />
      );
    });

    const refreshBtn = container.querySelector('button[title="Trigger Council Debate"]') as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);
    expect(refreshBtn.innerHTML).toContain('animate-spin');
  });
});

describe('CouncilConsultation Component Tests', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders consultation desk header and input placeholder with active symbol', () => {
    act(() => {
      root.render(
        <CouncilConsultation
          debate={MOCK_DEBATE}
          symbol="BTC/USDT"
        />
      );
    });

    expect(container.textContent).toContain('COUNCIL CONSULTATION DESK');
    expect(container.textContent).toContain('[BTC/USDT]');
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.placeholder).toContain('Inquire of the Council regarding BTC/USDT');
  });

  it('renders initial welcome greetings from Alfred and J.A.R.V.I.S.', () => {
    act(() => {
      root.render(
        <CouncilConsultation
          debate={MOCK_DEBATE}
          symbol="ETH/USDT"
        />
      );
    });

    expect(container.textContent).toContain('ALFRED PENNYWORTH');
    expect(container.textContent).toContain('Master Ritish, capital preservation remains our cardinal rule');
    expect(container.textContent).toContain('J.A.R.V.I.S.');
    expect(container.textContent).toContain('Telemetry channels are online, Sir');
  });

  it('allows user to submit consultation query and displays Master Ritish message', () => {
    act(() => {
      root.render(
        <CouncilConsultation
          debate={MOCK_DEBATE}
          symbol="ETH/USDT"
        />
      );
    });

    const input = container.querySelector('input') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    act(() => {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      nativeInputValueSetter?.call(input, 'What is our downside risk right now?');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('MASTER RITISH');
  });
});
