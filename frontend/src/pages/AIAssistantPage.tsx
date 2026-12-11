import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Database,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import {
  AssistantAnswerMode,
  AssistantQueryResponse,
  AssistantSourceReference,
  DrainAsset,
} from '../types';
import { ErrorBanner, PageHeader } from '../components/common/StateBlocks';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode?: string;
  answerMode?: AssistantAnswerMode;
  provider?: string;
  retrievalMethod?: 'none' | 'bm25_lexical';
  retrievalPerformed?: boolean;
  knowledgeScope?: string;
  sources?: AssistantSourceReference[];
  referencedMetrics?: string[];
  disclaimer?: string;
  timestamp: string;
}

const SUGGESTED_PROMPTS = [
  'How does DrainCast work?',
  'Which drains are critical?',
  'How do I connect my ESP32 via USB?',
  'How do I report a blockage?',
];

function formatAnswer(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index} className="rounded bg-slate-200 px-1">{part.slice(1, -1)}</code>;
    return part;
  });
}

const INITIAL_ASSISTANT_MESSAGE = (dataMode: string): ChatMessage => ({
  id: 'welcome',
  role: 'assistant',
  text: 'Hi! What would you like to know about DrainCast? I can explain a risk score, help connect your ESP32, or check readings for a specific drain.',
  mode: 'RULE_BASED_DEMO_ADAPTER',
  answerMode: 'GREETING',
  disclaimer: `Scoped to data mode "${dataMode}". Grounded in verified documentation and read-only telemetry.`,
  timestamp: new Date().toISOString(),
});

function formatBadgeInfo(msg: ChatMessage): { label: string; badgeClass: string; secondary?: string } {
  if (msg.id === 'welcome') {
    return {
      label: 'Assistant',
      badgeClass: 'bg-teal-100/80 text-[#0F766E]',
    };
  }

  let secondary: string | undefined;
  if (msg.mode === 'EXTERNAL_AI') {
    secondary = msg.provider?.includes('gemini') ? 'Gemini RAG' : 'External LLM RAG';
  } else if (msg.retrievalPerformed && msg.retrievalMethod === 'bm25_lexical') {
    secondary = 'Lexical RAG';
  }

  switch (msg.answerMode) {
    case 'GREETING':
      return {
        label: 'Greeting',
        badgeClass: 'bg-sky-100 text-[#0369A1]',
      };
    case 'CONVERSATIONAL':
      return {
        label: 'Conversational',
        badgeClass: 'bg-sky-100 text-[#0369A1]',
      };
    case 'RAG_ANSWER':
      return {
        label: 'Project Knowledge',
        badgeClass: 'bg-teal-100/80 text-[#0F766E]',
        secondary,
      };
    case 'LIVE_DATA_ANSWER':
      return {
        label: 'Live Platform Data',
        badgeClass: 'bg-indigo-100 text-[#3730A3]',
      };
    case 'MIXED_EVIDENCE_ANSWER':
      return {
        label: 'Documentation + Live Data',
        badgeClass: 'bg-teal-100/80 text-[#0F766E]',
        secondary,
      };
    case 'INSUFFICIENT_EVIDENCE':
      return {
        label: 'Not Enough Verified Information',
        badgeClass: 'bg-amber-100 text-amber-800',
      };
    case 'OUT_OF_SCOPE':
      return {
        label: 'Outside Project Scope',
        badgeClass: 'bg-slate-200 text-slate-700',
      };
    case 'SECURITY_GUARDRAIL':
      return {
        label: 'Read-Only Guardrail',
        badgeClass: 'bg-rose-100 text-rose-800',
      };
    case 'FALLBACK':
      return {
        label: 'Service Fallback',
        badgeClass: 'bg-amber-100 text-amber-800',
      };
    default:
      return {
        label: 'Assistant',
        badgeClass: 'bg-slate-200 text-slate-700',
        secondary,
      };
  }
}

export function AIAssistantPage() {
  const { dataMode } = useDataMode();
  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [focusedDrain, setFocusedDrain] = useState<string>('');
  const [question, setQuestion] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const prevDataModeRef = useRef(dataMode);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [INITIAL_ASSISTANT_MESSAGE(dataMode)]);

  // Fetch drains only when dataMode changes; isolate stale conversation context when dataMode switches
  useEffect(() => {
    let active = true;
    if (prevDataModeRef.current !== dataMode) {
      prevDataModeRef.current = dataMode;
      setFocusedDrain('');
      setError(null);
      setLastFailedQuestion(null);
      setMessages([INITIAL_ASSISTANT_MESSAGE(dataMode)]);
    }

    api
      .get('/drains', { params: { dataMode } })
      .then((res) => {
        if (!active) return;
        const list: DrainAsset[] = Array.isArray(res.data?.data) ? res.data.data : [];
        setDrains(list);
        setFocusedDrain((prev) => (prev && !list.some((d) => d.drainId === prev) ? '' : prev));
      })
      .catch(() => {
        if (active) setDrains([]);
      });
    return () => {
      active = false;
    };
  }, [dataMode]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length, loading]);

  const clearConversation = () => {
    setError(null);
    setValidationError(null);
    setLastFailedQuestion(null);
    setMessages([INITIAL_ASSISTANT_MESSAGE(dataMode)]);
  };

  const sendQuestion = async (textToSend: string, options: { isRetry?: boolean } = {}) => {
    if (inFlightRef.current || loading) return;
    const trimmed = textToSend.trim();
    if (!trimmed) {
      setValidationError('Please enter a message or question before sending.');
      return;
    }

    inFlightRef.current = true;
    setValidationError(null);
    setError(null);
    setLastFailedQuestion(null);

    if (!options.isRetry) {
      setQuestion('');
    }

    // Build bounded conversational history excluding welcome banner, pending retry duplicate, and casual greeting/thanks pairs
    const nonTechnicalModes = new Set<AssistantAnswerMode | undefined>([
      'GREETING',
      'CONVERSATIONAL',
      'SECURITY_GUARDRAIL',
    ]);
    const filteredTurns: Array<{ role: 'user' | 'assistant'; text: string }> = [];
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i];
      if (m.id === 'welcome') continue;
      if (options.isRetry && i === messages.length - 1 && m.role === 'user' && m.text.trim() === trimmed) {
        continue;
      }
      if (m.role === 'assistant' && nonTechnicalModes.has(m.answerMode)) {
        continue;
      }
      if (
        m.role === 'user' &&
        messages[i + 1]?.role === 'assistant' &&
        nonTechnicalModes.has(messages[i + 1]?.answerMode)
      ) {
        continue;
      }
      filteredTurns.push({ role: m.role, text: m.text.slice(0, 800) });
    }
    const priorHistory = filteredTurns.slice(-6);

    if (!options.isRetry) {
      setMessages((prev) => [
        ...prev,
        {
          id: `user-${Date.now()}-${prev.length}`,
          role: 'user',
          text: trimmed,
          timestamp: new Date().toISOString(),
        },
      ]);
    }

    setLoading(true);
    try {
      const res = await api.post('/ai/assistant', {
        question: trimmed,
        drainCode: focusedDrain || undefined,
        dataMode,
        history: priorHistory,
      });
      if (prevDataModeRef.current !== dataMode) return;
      const reply: AssistantQueryResponse = res.data?.data ?? {};
      const sources = Array.isArray(reply.sources) ? reply.sources : [];
      const referencedMetrics = Array.isArray(reply.referencedMetrics) ? reply.referencedMetrics : [];

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${prev.length}`,
          role: 'assistant',
          text: reply.answer || 'No response text was returned by the assistant service.',
          mode: reply.mode,
          answerMode: reply.answerMode,
          provider: reply.provider,
          retrievalMethod: reply.retrievalMethod,
          retrievalPerformed: reply.retrievalPerformed,
          knowledgeScope: reply.knowledgeScope,
          sources,
          referencedMetrics,
          disclaimer: reply.disclaimer,
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      if (prevDataModeRef.current !== dataMode) return;
      setError(getApiErrorMessage(err, 'Assistant query failed.'));
      setLastFailedQuestion(trimmed);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="DRAINCAST AI Assistant"
        subtitle="Ask about DrainCast or select a drain to explore its readings and alerts."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
              <Database className="h-3.5 w-3.5 text-[#1769AA]" />
              Scope: <strong className="uppercase text-[#102A43]">{dataMode}</strong>
            </span>

            <select
              aria-label="Focus assistant on specific drain"
              value={focusedDrain}
              onChange={(e) => setFocusedDrain(e.target.value)}
              className="dc-input w-auto py-1.5 text-xs"
            >
              <option value="">Context: Entire Network</option>
              {drains.map((d) => (
                <option key={d.drainId} value={d.drainId}>
                  Focus: {d.drainId} ({d.latestRiskCategory})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={clearConversation}
              disabled={loading || messages.length <= 1}
              className="dc-btn-secondary py-1.5 px-3 text-xs"
              aria-label="Clear conversation"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        }
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs text-[#102A43]">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#1769AA] mt-0.5" />
        <span>
          <strong>Read-Only Assistant:</strong> Documentation answers cite curated DRAINCAST AI files and
          live telemetry respects <code className="font-mono">dataMode={dataMode}</code>. Cannot modify
          records, resolve alerts, reset datasets, or expose credentials.
        </span>
      </div>

      {error && (
        <div role="alert" className="space-y-2">
          <ErrorBanner message={error} />
          {lastFailedQuestion && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => sendQuestion(lastFailedQuestion, { isRetry: true })}
                disabled={loading}
                className="dc-btn-secondary py-1 px-3 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Retry last question
              </button>
            </div>
          )}
        </div>
      )}

      <div className="dc-card flex flex-col h-[min(70vh,600px)] min-h-[380px] overflow-hidden">
        {/* Chat Stream */}
        <div role="log" aria-live="polite" className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.map((m) => {
            const badge = m.role === 'assistant' ? formatBadgeInfo(m) : null;
            const hasSources = Boolean(m.sources && m.sources.length > 0 && m.retrievalPerformed !== false);
            return (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed break-words ${
                    m.role === 'user'
                      ? 'bg-[#1769AA] text-white'
                      : 'bg-slate-50 border border-slate-200 text-[#102A43]'
                  }`}
                >
                  {m.role === 'assistant' && badge && (
                    <div className="flex flex-wrap items-center gap-2 mb-1.5 text-[10px] font-bold tracking-wide text-[#0D9488]">
                      <span className="inline-flex items-center gap-1 uppercase">
                        <Bot className="h-3.5 w-3.5" /> DRAINCAST AI
                      </span>
                      <span className={`rounded px-2 py-0.5 font-semibold ${badge.badgeClass}`}>
                        {badge.label}
                      </span>
                      {badge.secondary && (
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-medium text-slate-600">
                          {badge.secondary}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="whitespace-pre-line">{m.role === 'assistant' ? formatAnswer(m.text) : m.text}</p>

                  {/* Grounded Documentation Sources (only when retrieval returned verified sources) */}
                  {m.role === 'assistant' && hasSources && m.sources && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/90 space-y-1.5">
                      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        <BookOpen className="h-3 w-3 text-[#1769AA]" /> Sources Referenced
                      </div>
                      <ul className="space-y-1">
                        {m.sources.map((src, sIdx) => (
                          <li
                            key={`${m.id}-src-${sIdx}`}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1 font-semibold text-[#102A43]">
                              <span>
                                {src.title} &mdash; {src.section}
                              </span>
                              <span className="font-mono text-[10px] font-normal text-slate-500">
                                {src.sourcePath}
                              </span>
                            </div>
                            {src.snippet && (
                              <p className="mt-0.5 text-[10.5px] text-slate-600 line-clamp-2">
                                {src.snippet}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {m.role === 'assistant' && m.referencedMetrics && m.referencedMetrics.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.referencedMetrics.map((metric) => (
                        <span
                          key={`${m.id}-m-${metric}`}
                          className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-mono text-slate-600"
                        >
                          {metric}
                        </span>
                      ))}
                    </div>
                  )}

                  {m.disclaimer && (
                    <p className="mt-2 pt-2 border-t border-slate-200/80 text-[10px] text-slate-500">
                      {m.disclaimer}
                    </p>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 italic">
              <span className="h-2 w-2 rounded-full bg-[#1769AA] animate-pulse" />
              Processing your request...
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Suggested Prompts */}
        <div className="border-t border-slate-100 bg-slate-50/80 px-3 sm:px-4 py-2.5 flex flex-wrap gap-1.5">
          {SUGGESTED_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => sendQuestion(p)}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-medium text-[#102A43] hover:border-[#1769AA] hover:text-[#1769AA] text-left disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-[#16B8C4]" /> {p}
            </button>
          ))}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(question);
          }}
          className="border-t border-slate-200 p-3 bg-white space-y-1.5"
        >
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              aria-label="Ask DRAINCAST AI assistant"
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="Say hello or ask about risk scoring, sensors, alerts, Digital Twin, or workflows..."
              maxLength={1000}
              className="dc-input text-xs flex-1"
            />
            <button
              type="submit"
              disabled={loading}
              className="dc-btn-primary text-xs shrink-0"
            >
              <Send className="h-3.5 w-3.5" /> Ask
            </button>
          </div>
          {validationError && (
            <p className="text-[11px] text-rose-600">{validationError}</p>
          )}
        </form>
      </div>
    </div>
  );
}
