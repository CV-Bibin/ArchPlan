import React, { useEffect, useState } from 'react';
import { X, Cpu, KeyRound, CheckCircle2, AlertCircle, ExternalLink, Info } from 'lucide-react';
import { AIConfig } from '../types/architecture';
import { GROQ_ACTIVE_MODELS_2026, testAIConnection } from '../services/aiService';

interface AISettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: AIConfig;
  onSave: (key: string, model: string, baseUrl: string) => void;
}

export const AISettingsModal: React.FC<AISettingsModalProps> = ({ open, onClose, config, onSave }) => {
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [model, setModel] = useState(config.model);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (open) {
      setApiKey(config.apiKey);
      setModel(config.model);
      setBaseUrl(config.baseUrl);
      setResult(null);
    }
  }, [open, config]);

  if (!open) return null;

  const handleTest = async () => {
    setTesting(true);
    setResult(null);
    const res = await testAIConnection({ apiKey, model, baseUrl });
    setResult(res);
    setTesting(false);
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-emerald-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Groq AI & Environment Config</h2>
              <p className="text-xs text-slate-500">
                Active Source:{' '}
                <span className="font-mono font-semibold text-slate-700">
                  {config.source === 'env'
                    ? '.env (VITE_GROQ_API_KEY)'
                    : config.source === 'localStorage'
                    ? 'Browser Override (localStorage)'
                    : 'Local Offline Solver'}
                </span>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {/* .env guidance banner */}
          <div className="flex gap-2.5 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
            <div>
              <strong>Using <code>.env</code>?</strong> The root <code>.env</code> file sits right next to <code>package.json</code>. Set <code>VITE_GROQ_API_KEY=gsk_...</code> and restart <code>npm run dev</code>. Anything entered below overrides <code>.env</code> locally in your browser.
            </div>
          </div>

          {/* API Key */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <KeyRound className="h-3.5 w-3.5 text-emerald-600" /> Groq API Key
              </label>
              <a
                href="https://console.groq.com/keys"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline"
              >
                Get free key <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="gsk_... (leave empty for local solver)"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Model Picker */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">Model Selection (Dec 2026 Active)</label>
            <div className="space-y-2">
              {GROQ_ACTIVE_MODELS_2026.map((m) => (
                <label
                  key={m.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-2.5 transition-all ${
                    model === m.id
                      ? 'border-emerald-500 bg-emerald-50/70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="groq-model"
                    checked={model === m.id}
                    onChange={() => setModel(m.id)}
                    className="mt-1 accent-emerald-600"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{m.name}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {m.speed} • {m.tier}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{m.desc} — <code>{m.id}</code></p>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Base URL */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">OpenAI-Compatible Base URL</label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {result && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                result.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}
            >
              {result.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{result.message}</span>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4">
          <button
            onClick={handleTest}
            disabled={testing}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {testing ? 'Testing...' : 'Test Connection'}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-lg px-3.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800">
              Cancel
            </button>
            <button
              onClick={() => {
                onSave(apiKey, model, baseUrl);
                onClose();
              }}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
