import React, { useRef } from 'react';
import {
  Compass,
  SlidersHorizontal,
  Layers,
  LayoutPanelLeft,
  Grid3X3,
  LayoutGrid,
  Sparkles,
  Cpu,
  Settings,
  Download,
  Upload,
  FilePlus2,
  FolderOpen,
  Ruler,
  Building2,
  Save,
  Cloud,
  Database,
  Undo2,
  Redo2,
} from 'lucide-react';
import { AIConfig, FloorLevel, StageId } from '../types/architecture';

interface HeaderProps {
  currentStage: StageId;
  setStage: (s: StageId) => void;
  projectName: string;
  floorsCount: 1 | 2;
  activeFloor: FloorLevel;
  groundCompleted: boolean;
  onSwitchFloor: (floor: FloorLevel) => void;
  vastuEnabled: boolean;
  onToggleVastu: () => void;
  aiConfig: AIConfig;
  onOpenAISettings: () => void;
  onToggleCopilot: () => void;
  copilotOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onNewBlank: () => void;
  onLoadSample: () => void;
  firebaseConfigured: boolean;
  savingProject: boolean;
  onQuickSaveProject: () => void;
  onOpenProjectsModal: () => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
}

const STAGES: { id: StageId; code: string; label: string; short: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 1, code: '01', label: 'Site & Program', short: 'Brief', icon: SlidersHorizontal },
  { id: 2, code: '02', label: 'Bubbles & North', short: 'Bubbles', icon: Layers },
  { id: 3, code: '03', label: 'Shape Massing', short: 'Massing', icon: LayoutPanelLeft },
  { id: 4, code: '04', label: 'Grid & Walls CAD', short: 'CAD', icon: Grid3X3 },
  { id: 5, code: '05', label: 'Final Sheet', short: 'Sheet', icon: LayoutGrid },
];

export const Header: React.FC<HeaderProps> = ({
  currentStage,
  setStage,
  projectName,
  floorsCount,
  activeFloor,
  groundCompleted,
  onSwitchFloor,
  vastuEnabled,
  onToggleVastu,
  aiConfig,
  onOpenAISettings,
  onToggleCopilot,
  copilotOpen,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  onNewBlank,
  onLoadSample,
  firebaseConfigured,
  savingProject,
  onQuickSaveProject,
  onOpenProjectsModal,
  onExportJSON,
  onImportJSON,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const hasKey = Boolean(aiConfig.apiKey.trim());

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-12 max-w-[1920px] items-center justify-between gap-2 px-3">
        {/* Left: Brand + Active Project + Optional G+1 Floor Switcher */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-slate-900 text-teal-400">
            <Ruler className="h-4 w-4" />
          </div>
          <div className="flex items-center gap-1.5 truncate">
            <span className="text-xs font-bold tracking-tight text-slate-900">
              ARCHISTUDIO <span className="font-mono font-semibold text-teal-700">PRO</span>
            </span>
            <span className="hidden text-slate-300 xl:inline">/</span>
            <span className="hidden max-w-[125px] truncate font-mono text-[11px] text-slate-500 xl:inline">
              {projectName.trim() || 'Untitled'}
            </span>
          </div>

          {floorsCount === 2 && (
            <div className="ml-1 flex items-center rounded border border-teal-300 bg-teal-50/70 p-0.5 text-[10px] font-bold">
              <Building2 className="mx-1 h-3 w-3 text-teal-700 hidden sm:block" />
              <button
                onClick={() => onSwitchFloor('ground')}
                className={`rounded px-1.5 py-0.5 font-mono transition-all ${
                  activeFloor === 'ground' ? 'bg-slate-900 text-white' : 'text-teal-900 hover:bg-white'
                }`}
                title="Switch to Ground Floor (GF)"
              >
                GF{groundCompleted ? ' ✓' : ''}
              </button>
              <button
                onClick={() => onSwitchFloor('first')}
                className={`rounded px-1.5 py-0.5 font-mono transition-all ${
                  activeFloor === 'first' ? 'bg-teal-700 text-white' : 'text-teal-900 hover:bg-white'
                }`}
                title="Switch to First Floor (FF)"
              >
                FF
              </button>
            </div>
          )}
        </div>

        {/* Center: 5-Stage Architectural Workflow */}
        <nav className="flex items-center rounded-md border border-slate-200 bg-slate-100/90 p-0.5">
          {STAGES.map((st) => {
            const Icon = st.icon;
            const active = currentStage === st.id;
            return (
              <button
                key={st.id}
                onClick={() => setStage(st.id)}
                className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-semibold transition-all ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span className={`font-mono text-[10px] ${active ? 'text-teal-400' : 'text-slate-400'}`}>
                  {st.code}
                </span>
                <Icon className="hidden h-3.5 w-3.5 md:block" />
                <span className="hidden xl:inline">{st.label}</span>
                <span className="xl:hidden">{st.short}</span>
              </button>
            );
          })}
        </nav>

        {/* Right: Global Undo/Redo, Studio File & AI Tools */}
        <div className="flex items-center gap-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            title={`Undo (Ctrl+Z)${undoCount ? ` — ${undoCount} steps` : ''}`}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="rounded border border-slate-300 bg-white p-1 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            title={`Redo (Ctrl+Y)${redoCount ? ` — ${redoCount} steps` : ''}`}
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-0.5 h-4 w-px bg-slate-200" />
          <button
            onClick={onQuickSaveProject}
            disabled={savingProject}
            className="flex items-center gap-1 rounded border border-teal-600 bg-teal-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            title={firebaseConfigured ? 'Save progress to Firebase Firestore + Local Backup' : 'Save progress to Saved Projects'}
          >
            <Save className="h-3.5 w-3.5 text-teal-200" />
            <span className="hidden sm:inline">{savingProject ? 'Saving...' : 'Save'}</span>
          </button>

          <button
            onClick={onOpenProjectsModal}
            className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
            title="Open Saved Projects & Firebase Cloud Settings"
          >
            {firebaseConfigured ? <Cloud className="h-3.5 w-3.5 text-sky-600" /> : <Database className="h-3.5 w-3.5 text-slate-500" />}
            <span className="hidden md:inline">Projects</span>
          </button>

          <button
            onClick={onNewBlank}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
            title="Start a completely empty blank project"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-slate-500" />
            <span className="hidden 2xl:inline">New Blank</span>
          </button>

          <button
            onClick={onLoadSample}
            className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
            title="Load optional Sample Reference"
          >
            <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden 2xl:inline">Sample</span>
          </button>

          <div className="mx-0.5 h-4 w-px bg-slate-200" />

          <button
            onClick={onToggleVastu}
            className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-all ${
              vastuEnabled
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800'
            }`}
          >
            <Compass className={`h-3.5 w-3.5 ${vastuEnabled ? 'text-amber-600' : 'text-slate-400'}`} />
            <span>Vastu {vastuEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            onClick={onToggleCopilot}
            className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-all ${
              copilotOpen
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Sparkles className={`h-3.5 w-3.5 ${copilotOpen ? 'text-teal-200' : 'text-teal-600'}`} />
            <span className="hidden md:inline">AI</span>
            <span className={`h-1.5 w-1.5 rounded-full ${hasKey ? 'bg-emerald-500' : 'bg-amber-400'}`} />
          </button>

          <button
            onClick={onOpenAISettings}
            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50"
            title="Groq AI & .env Settings"
          >
            {hasKey ? <Cpu className="h-3.5 w-3.5 text-teal-600" /> : <Settings className="h-3.5 w-3.5" />}
          </button>

          <button
            onClick={onExportJSON}
            className="hidden rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 sm:flex"
            title="Save Project (.json)"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="hidden rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-50 sm:flex"
            title="Open Project (.json)"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportJSON(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    </header>
  );
};
