import React, { useEffect, useState } from 'react';
import {
  X,
  Cloud,
  HardDrive,
  Save,
  FolderOpen,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  CopyPlus,
  Database,
  Search,
} from 'lucide-react';
import { ProjectState, StageId } from '../types/architecture';
import {
  deleteSavedProject,
  FirebaseConfigValues,
  listSavedProjects,
  loadFirebaseStatus,
  openSavedProject,
  SavedProjectMeta,
  saveFirebaseOverrides,
  saveProjectProgress,
  testFirebaseConnection,
} from '../services/firebaseService';

interface ProjectsModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  stage: StageId;
  activeProjectId: string | null;
  onSaved: (id: string, savedTo: 'firebase' | 'local', name: string, warning?: string) => void;
  onOpenProject: (loaded: ProjectState, loadedStage: StageId, id: string, name: string) => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  open,
  onClose,
  project,
  stage,
  activeProjectId,
  onSaved,
  onOpenProject,
}) => {
  const [tab, setTab] = useState<'projects' | 'firebase'>('projects');
  const [items, setItems] = useState<SavedProjectMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [saveName, setSaveName] = useState('');
  const [listError, setListError] = useState<string | null>(null);
  const [fbConnected, setFbConnected] = useState(false);

  // Firebase config form state
  const [fbStatus, setFbStatus] = useState(() => loadFirebaseStatus());
  const [cfg, setCfg] = useState<FirebaseConfigValues>(fbStatus.config);
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<{ ok: boolean; message: string } | null>(null);

  const refreshList = async () => {
    setLoading(true);
    setListError(null);
    const res = await listSavedProjects();
    setItems(res.items);
    setFbConnected(res.firebaseConnected);
    if (res.error) setListError(res.error);
    setLoading(false);
  };

  useEffect(() => {
    if (!open) return;
    const st = loadFirebaseStatus();
    setFbStatus(st);
    setCfg(st.config);
    setSaveName(project.site.projectName || 'Untitled Residence');
    setTestRes(null);
    refreshList();
  }, [open, project.site.projectName]);

  if (!open) return null;

  const handleSave = async (asNew = false) => {
    setSaving(true);
    const targetId = asNew ? null : activeProjectId;
    const res = await saveProjectProgress(project, stage, targetId, saveName.trim() || 'Untitled Residence');
    setSaving(false);
    onSaved(res.id, res.savedTo, saveName.trim() || 'Untitled Residence', res.warning);
    await refreshList();
  };

  const handleOpen = async (item: SavedProjectMeta) => {
    setLoading(true);
    const loaded = await openSavedProject(item.id, item.source);
    setLoading(false);
    if (loaded) {
      onOpenProject(loaded.project, loaded.stage, item.id, loaded.name);
      onClose();
    } else {
      setListError('Could not load this project record.');
    }
  };

  const handleDelete = async (item: SavedProjectMeta) => {
    const res = await deleteSavedProject(item.id, item.source);
    if (!res.ok && res.error) setListError(res.error);
    await refreshList();
  };

  const handleTestFb = async () => {
    setTesting(true);
    setTestRes(null);
    const res = await testFirebaseConnection(cfg);
    setTestRes(res);
    setTesting(false);
  };

  const handleSaveFbConfig = () => {
    saveFirebaseOverrides(cfg);
    const st = loadFirebaseStatus();
    setFbStatus(st);
    setCfg(st.config);
    setTestRes({ ok: true, message: 'Saved Firebase settings in browser! Switching to Projects tab...' });
    refreshList();
  };

  const filtered = items.filter((it) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      it.name.toLowerCase().includes(q) ||
      it.clientName.toLowerCase().includes(q) ||
      it.location.toLowerCase().includes(q)
    );
  });

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
      return iso;
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${fbStatus.configured ? 'bg-teal-700 text-white' : 'bg-slate-900 text-teal-400'}`}>
              {fbStatus.configured ? <Cloud className="h-5 w-5" /> : <Database className="h-5 w-5" />}
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Saved Projects & Firebase Cloud</h2>
              <p className="text-[11px] text-slate-500">
                {fbStatus.configured
                  ? `Firebase Firestore (${fbStatus.config.projectId}) • Source: ${fbStatus.source === 'env' ? '.env' : 'Browser Override'}`
                  : 'Local Vault Active — Add Firebase credentials in .env to sync across devices'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 pt-2">
          <div className="flex gap-4">
            <button
              onClick={() => setTab('projects')}
              className={`border-b-2 pb-2 text-xs font-bold ${
                tab === 'projects' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Saved Projects ({items.length})
            </button>
            <button
              onClick={() => setTab('firebase')}
              className={`flex items-center gap-1 border-b-2 pb-2 text-xs font-bold ${
                tab === 'firebase' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Firebase .env Setup
              <span className={`h-1.5 w-1.5 rounded-full ${fbStatus.configured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
            </button>
          </div>
          {tab === 'projects' && (
            <button
              onClick={refreshList}
              disabled={loading}
              className="mb-1.5 flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          )}
        </div>

        {tab === 'projects' ? (
          <div className="flex flex-1 flex-col gap-3 overflow-hidden p-5">
            {/* Save Current Progress Box */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-teal-950">
                  Save Current Progress ({project.activeFloor === 'first' ? 'First Floor' : 'Ground Floor'} · Stage 0{stage})
                </span>
                <span className="font-mono text-[10px] font-semibold text-teal-700">
                  {fbStatus.configured ? '☁ Cloud + Local Backup' : '💾 Local Vault'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="Project title..."
                  className="min-w-[180px] flex-1 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-teal-700 focus:outline-none"
                />
                <button
                  onClick={() => handleSave(false)}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5 text-teal-400" />
                  {saving ? 'Saving...' : activeProjectId ? 'Update Saved' : 'Save Project'}
                </button>
                {activeProjectId && (
                  <button
                    onClick={() => handleSave(true)}
                    disabled={saving}
                    className="flex items-center gap-1 rounded-lg border border-teal-600 bg-white px-2.5 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-50"
                    title="Save as a separate new project copy"
                  >
                    <CopyPlus className="h-3.5 w-3.5" /> Save As New
                  </button>
                )}
              </div>
            </div>

            {listError && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>{listError}</span>
              </div>
            )}

            {/* Search bar */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search saved projects by name, client, or location..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Saved Projects List */}
            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {loading && items.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">Loading saved projects...</div>
              ) : filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-10 text-center text-xs text-slate-500">
                  No saved projects yet. Click <strong>Save Project</strong> above to store your progress and reopen anytime later!
                </div>
              ) : (
                filtered.map((item) => {
                  const isCurrent = item.id === activeProjectId;
                  return (
                    <div
                      key={`${item.source}-${item.id}`}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 transition-all ${
                        isCurrent ? 'border-teal-500 bg-teal-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-extrabold text-slate-900">{item.name}</span>
                          {isCurrent && (
                            <span className="rounded bg-teal-700 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">ACTIVE</span>
                          )}
                          <span
                            className={`flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                              item.source === 'firebase'
                                ? 'bg-sky-50 text-sky-800 border border-sky-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.source === 'firebase' ? <Cloud className="h-2.5 w-2.5" /> : <HardDrive className="h-2.5 w-2.5" />}
                            {item.source === 'firebase' ? 'Cloud' : 'Local'}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-500">
                          <span>{item.floorsCount === 2 ? 'G+1' : 'G'}</span>
                          <span>·</span>
                          <span className="font-bold text-slate-700">{item.totalSqFt.toLocaleString()} sq.ft</span>
                          <span>·</span>
                          <span>{item.roomsCount} rooms</span>
                          <span>·</span>
                          <span>Stage 0{item.stage}</span>
                          <span>·</span>
                          <span>{formatDate(item.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpen(item)}
                          className="flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800"
                        >
                          <FolderOpen className="h-3.5 w-3.5 text-teal-400" /> Open
                        </button>
                        <button
                          onClick={() => handleDelete(item)}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                          title="Delete saved project"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {fbConnected && (
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Synced live with Firebase Firestore ({fbStatus.config.collectionName})
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] text-sky-950 leading-relaxed">
              <strong>Recommended (.env):</strong> Paste your Firebase Web App credentials into the root <code>.env</code> file right next to <code>package.json</code> (keys starting with <code>VITE_FIREBASE_*</code>) and restart <code>npm run dev</code>. You can also test or override them temporarily below.
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {([
                { key: 'apiKey', label: 'VITE_FIREBASE_API_KEY', ph: 'AIzaSy...' },
                { key: 'projectId', label: 'VITE_FIREBASE_PROJECT_ID', ph: 'my-archistudio-app' },
                { key: 'authDomain', label: 'VITE_FIREBASE_AUTH_DOMAIN', ph: 'my-app.firebaseapp.com' },
                { key: 'storageBucket', label: 'VITE_FIREBASE_STORAGE_BUCKET', ph: 'my-app.firebasestorage.app' },
                { key: 'messagingSenderId', label: 'VITE_FIREBASE_MESSAGING_SENDER_ID', ph: '1234567890' },
                { key: 'appId', label: 'VITE_FIREBASE_APP_ID', ph: '1:123456:web:abc...' },
                { key: 'collectionName', label: 'VITE_FIREBASE_COLLECTION', ph: 'archistudio_projects' },
              ] as const).map((f) => (
                <div key={f.key} className={f.key === 'collectionName' ? 'sm:col-span-2' : ''}>
                  <label className="mb-0.5 block font-mono text-[10px] font-bold text-slate-600">{f.label}</label>
                  <input
                    type={f.key === 'apiKey' ? 'password' : 'text'}
                    value={cfg[f.key]}
                    onChange={(e) => setCfg((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    placeholder={f.ph}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
              ))}
            </div>

            {testRes && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-2.5 text-[11px] ${
                  testRes.ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-rose-300 bg-rose-50 text-rose-900'
                }`}
              >
                {testRes.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{testRes.message}</span>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[10px] text-slate-600">
              <div className="mb-1 font-sans text-[10.5px] font-bold text-slate-700">Quick Firestore Rules (for your own personal app):</div>
              <pre className="overflow-x-auto whitespace-pre-wrap">{`match /${cfg.collectionName || 'archistudio_projects'}/{docId} {
  allow read, write: if true;
}`}</pre>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                onClick={handleTestFb}
                disabled={testing}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testing ? 'Testing...' : 'Test Firestore Connection'}
              </button>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    saveFirebaseOverrides(null);
                    const st = loadFirebaseStatus();
                    setFbStatus(st);
                    setCfg(st.config);
                  }}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  Use .env Only
                </button>
                <button
                  onClick={handleSaveFbConfig}
                  className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
                >
                  Save Browser Override
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
