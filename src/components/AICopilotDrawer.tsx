import React, { useState } from 'react';
import { X, Sparkles, CheckCircle2, AlertTriangle, Eye, Send, Wand2, MessageSquare } from 'lucide-react';
import { AIAuditResponse, AIConfig, ChatMessage, ProjectState } from '../types/architecture';
import { chatWithArchitectAI } from '../services/aiService';

interface AICopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  aiConfig: AIConfig;
  audit: AIAuditResponse | null;
  aiLoading: boolean;
  onRunOptimize: () => void;
  onRunAudit: () => void;
}

export const AICopilotDrawer: React.FC<AICopilotDrawerProps> = ({
  open,
  onClose,
  project,
  aiConfig,
  audit,
  aiLoading,
  onRunOptimize,
  onRunAudit,
}) => {
  const [tab, setTab] = useState<'audit' | 'chat'>('audit');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask me about your cross-ventilation flow, West sun wall thickness, grid spans >5m, door swings, or Kerala Vastu alignment.',
      timestamp: 'Now',
    },
  ]);
  const [input, setInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  if (!open) return null;

  const sendMsg = async () => {
    const q = input.trim();
    if (!q || chatBusy) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setChatBusy(true);
    const res = await chatWithArchitectAI(project, [...messages, userMsg], q, aiConfig);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: res.text,
        timestamp: res.providerLabel,
      },
    ]);
    setChatBusy(false);
  };

  return (
    <div className="no-print fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">AI Architect Copilot</h3>
            <p className="text-[10px] text-slate-500">
              {aiConfig.apiKey ? `Groq • ${aiConfig.model}` : 'Local Solver Mode (Add key in Settings)'}
            </p>
          </div>
        </div>
        <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200 px-4 pt-2">
        <button
          onClick={() => setTab('audit')}
          className={`mr-4 border-b-2 pb-2 text-xs font-bold ${
            tab === 'audit' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500'
          }`}
        >
          Audit & Optimize
        </button>
        <button
          onClick={() => setTab('chat')}
          className={`flex items-center gap-1 border-b-2 pb-2 text-xs font-bold ${
            tab === 'chat' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" /> Architect Chat
        </button>
      </div>

      {tab === 'audit' ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={onRunOptimize}
              disabled={aiLoading}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Wand2 className="h-3.5 w-3.5 text-emerald-400" />
              {aiLoading ? 'Working...' : 'Optimize Bubbles'}
            </button>
            <button
              onClick={onRunAudit}
              disabled={aiLoading}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {aiLoading ? 'Auditing...' : 'Full CAD Audit'}
            </button>
          </div>

          {audit ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                <span>PROVIDER</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">{audit.providerLabel}</span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center font-mono">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-2">
                  <div className="text-sm font-bold text-amber-700">{audit.vastuScore}%</div>
                  <div className="text-[9px] text-amber-800">VASTU</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2">
                  <div className="text-sm font-bold text-emerald-700">{audit.climateScore}%</div>
                  <div className="text-[9px] text-emerald-800">CLIMATE</div>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-2">
                  <div className="text-sm font-bold text-sky-700">{audit.circulationScore}%</div>
                  <div className="text-[9px] text-sky-800">FLOW</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-100 p-2">
                  <div className="text-sm font-bold text-slate-800">{audit.structuralScore}%</div>
                  <div className="text-[9px] text-slate-600">STRUCT</div>
                </div>
              </div>

              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                {audit.summary}
              </p>

              {audit.highlights.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Strengths</div>
                  {audit.highlights.map((h, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg bg-emerald-50/70 p-2 text-xs text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{h}</span>
                    </div>
                  ))}
                </div>
              )}

              {audit.warnings.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">Conflicts & Warnings</div>
                  {audit.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {audit.suggestions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Drafting Improvements</div>
                  {audit.suggestions.map((s, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-xs text-slate-700">
                      <Eye className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                      <span>{s}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              Click <strong>Optimize Bubbles</strong> to auto-arrange unlocked spaces, or <strong>Full CAD Audit</strong> to inspect your structural grid spans, walls, openings, West sun exposure, and Vastu compliance.
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-slate-900 text-white'
                    : 'mr-4 border border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <div className="whitespace-pre-wrap">{m.text}</div>
                <div className={`mt-1 text-[9px] font-mono ${m.role === 'user' ? 'text-slate-400' : 'text-slate-400'}`}>
                  {m.timestamp}
                </div>
              </div>
            ))}
            {chatBusy && <div className="mr-8 rounded-xl bg-slate-100 p-2.5 text-xs text-slate-500">Thinking...</div>}
          </div>
          <div className="border-t border-slate-200 p-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && sendMsg()}
                placeholder="Ask about setbacks, spans, West wall..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <button
                onClick={sendMsg}
                disabled={chatBusy}
                className="rounded-xl bg-slate-900 px-3 py-2 text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
