import React, { useState, useEffect, useRef } from 'react';
import {
  Shield,
  Zap,
  Send,
  MessageSquare,
  X,
  Sparkles,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';
import { DirectiveBadge } from './DirectiveBadge';
import { consultCouncil } from '../../services/CouncilEngine';

export interface CouncilConsultationProps {
  debate: any; // CouncilDebate or CouncilAssessment
  symbol: string;
  isDrawer?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  className?: string;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'alfred' | 'jarvis' | 'consensus';
  speakerName: string;
  text: string;
  timestamp: string;
  directive?: string;
}

const PRESET_QUERIES = [
  'What is our maximum drawdown risk on this position?',
  'Does order flow support a momentum breakout?',
  'What stop-loss level does governance mandate?',
  'Should we hedge or take partial profit now?',
];

export const CouncilConsultation: React.FC<CouncilConsultationProps> = ({
  debate,
  symbol,
  isDrawer = false,
  isOpen = true,
  onClose,
  className = '',
}) => {
  const [input, setInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'init-1',
      sender: 'alfred',
      speakerName: 'Alfred Pennyworth',
      text: `Master Ritish, capital preservation remains our cardinal rule. What strategic dilemma shall we examine regarding ${symbol}?`,
      timestamp: '12:00',
    },
    {
      id: 'init-2',
      sender: 'jarvis',
      speakerName: 'J.A.R.V.I.S.',
      text: `Telemetry channels are online, Sir. Indicators and live order book spreads are ready for algorithmic stress-testing.`,
      timestamp: '12:00',
    },
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  useEffect(() => {
    if (isDrawer && isOpen) {
      inputRef.current?.focus();
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && onClose) {
          onClose();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isDrawer, isOpen, onClose]);

  const handleSendQuery = (queryText: string) => {
    const text = queryText.trim();
    if (!text || isThinking) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      speakerName: 'Master Ritish',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsThinking(true);

    setTimeout(() => {
      const response = consultCouncil(
        text,
        {
          symbol,
          candles: [],
          pools: [],
        },
        debate
      );

      const alfredReply: ChatMessage = {
        id: `alfred-${Date.now()}`,
        sender: 'alfred',
        speakerName: 'Alfred Pennyworth',
        text: response.alfredReply,
        timestamp: response.timestamp,
      };

      const jarvisReply: ChatMessage = {
        id: `jarvis-${Date.now() + 1}`,
        sender: 'jarvis',
        speakerName: 'J.A.R.V.I.S.',
        text: response.jarvisReply,
        timestamp: response.timestamp,
      };

      const consensusReply: ChatMessage = {
        id: `consensus-${Date.now() + 2}`,
        sender: 'consensus',
        speakerName: 'Council Synthesis',
        text: `Council consensus directive on "${text}": ${response.suggestedAction}. Ratification pending Master Ritish's final command.`,
        timestamp: response.timestamp,
        directive: response.suggestedAction,
      };

      setMessages((prev) => [...prev, alfredReply, jarvisReply, consensusReply]);
      setIsThinking(false);
    }, 400);
  };

  if (isDrawer && !isOpen) return null;

  const content = (
    <div
      role={isDrawer ? 'dialog' : 'region'}
      aria-modal={isDrawer ? 'true' : undefined}
      aria-labelledby="consultation-heading"
      className={`bg-bg-card border border-border-card rounded-lg flex flex-col h-full font-mono text-xs shadow-xl ${className}`}
    >
      {/* Header */}
      <div className="p-3 border-b border-border-card bg-bg-surface/40 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <MessageSquare className="w-4 h-4 text-accent-amber" />
          <span id="consultation-heading" className="font-bold tracking-wider text-text-primary">
            COUNCIL CONSULTATION DESK
          </span>
          <span className="text-[10px] text-text-muted">[{symbol}]</span>
        </div>

        <div className="flex items-center space-x-2">
          <div className="flex items-center space-x-2 text-[10px] text-text-muted mr-1">
            <span className="flex items-center space-x-1 text-accent-amber">
              <Shield className="w-3 h-3" />
              <span>Alfred</span>
            </span>
            <span>&amp;</span>
            <span className="flex items-center space-x-1 text-accent-cyan">
              <Zap className="w-3 h-3" />
              <span>J.A.R.V.I.S.</span>
            </span>
          </div>

          {isDrawer && onClose && (
            <button
              onClick={onClose}
              className="p-1 rounded hover:bg-bg-surface text-text-muted hover:text-text-primary transition"
              aria-label="Close Council Consultation"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Strategy Prompt Chips */}
      <div className="px-3 py-2 border-b border-border-card/50 bg-bg-void/40 flex items-center space-x-1.5 overflow-x-auto no-scrollbar">
        <span className="text-[9px] text-text-muted flex-shrink-0 flex items-center space-x-1">
          <Sparkles className="w-2.5 h-2.5 text-accent-cyan" />
          <span>PRESETS:</span>
        </span>
        {PRESET_QUERIES.map((query, idx) => (
          <button
            key={idx}
            onClick={() => handleSendQuery(query)}
            disabled={isThinking}
            className="flex-shrink-0 px-2 py-0.5 rounded text-[10px] bg-bg-surface border border-border-card hover:border-accent-cyan/40 hover:text-accent-cyan text-text-secondary transition disabled:opacity-50"
          >
            {query}
          </button>
        ))}
      </div>

      {/* Message Feed */}
      <div
        role="log"
        aria-live="polite"
        className="flex-1 p-3 space-y-3 overflow-y-auto max-h-[460px] min-h-[280px]"
      >
        {messages.map((msg) => {
          if (msg.sender === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="bg-bg-surface border border-accent-cyan/30 rounded-lg p-2.5 max-w-[85%] text-text-primary shadow-sm">
                  <div className="text-[9px] text-accent-cyan font-bold tracking-wider mb-0.5">
                    MASTER RITISH
                  </div>
                  <div className="text-[11px] leading-relaxed">{msg.text}</div>
                  <div className="text-[9px] text-text-muted text-right mt-1">{msg.timestamp}</div>
                </div>
              </div>
            );
          }

          if (msg.sender === 'consensus') {
            return (
              <div key={msg.id} className="flex justify-center my-1">
                <div className="bg-bg-void border border-border-card/80 rounded-md p-2 max-w-[90%] text-center text-[10px] text-text-secondary flex items-center space-x-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-bull-green flex-shrink-0" />
                  <span>{msg.text}</span>
                  {msg.directive && <DirectiveBadge directive={msg.directive} size="sm" />}
                </div>
              </div>
            );
          }

          const isAlfred = msg.sender === 'alfred';
          return (
            <div key={msg.id} className="flex justify-start">
              <div
                className={`p-2.5 rounded-lg max-w-[90%] border shadow-sm ${
                  isAlfred
                    ? 'bg-amber-950/15 border-amber-500/30 text-text-secondary'
                    : 'bg-cyan-950/15 border-cyan-500/30 text-text-secondary'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-[10px] font-bold flex items-center space-x-1.5 ${
                      isAlfred ? 'text-accent-amber' : 'text-accent-cyan'
                    }`}
                  >
                    {isAlfred ? <Shield className="w-3 h-3" /> : <Zap className="w-3 h-3" />}
                    <span>{isAlfred ? 'ALFRED PENNYWORTH' : 'J.A.R.V.I.S.'}</span>
                  </span>
                  <span className="text-[9px] text-text-muted">{msg.timestamp}</span>
                </div>
                <div className="text-[11px] leading-relaxed italic">{msg.text}</div>
              </div>
            </div>
          );
        })}

        {isThinking && (
          <div className="flex justify-start">
            <div className="p-2.5 rounded-lg bg-bg-surface/80 border border-border-card flex items-center space-x-2 text-text-muted text-[10px]">
              <RefreshCw className="w-3 h-3 animate-spin text-accent-cyan" />
              <span>Alfred &amp; J.A.R.V.I.S. deliberating live market telemetry...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendQuery(input);
        }}
        className="p-2.5 border-t border-border-card bg-bg-surface/30 flex items-center space-x-2"
      >
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Inquire of the Council regarding ${symbol}...`}
          className="flex-1 bg-bg-void border border-border-card rounded px-3 py-2 text-[11px] text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent-amber focus-visible:ring-1 focus-visible:ring-accent-amber font-mono"
        />
        <button
          type="submit"
          disabled={!input.trim() || isThinking}
          className="px-3.5 py-2 rounded bg-accent-amber/20 hover:bg-accent-amber/30 border border-amber-500/40 text-accent-amber text-[11px] font-bold transition flex items-center space-x-1 disabled:opacity-40"
        >
          <Send className="w-3 h-3" />
          <span>Consult</span>
        </button>
      </form>
    </div>
  );

  if (isDrawer) {
    return (
      <div className="fixed inset-0 z-50 flex justify-end bg-bg-void/80 backdrop-blur-sm animate-fadeIn">
        <div className="w-full max-w-md h-full p-4 flex flex-col animate-slideLeft">
          {content}
        </div>
      </div>
    );
  }

  return content;
};
