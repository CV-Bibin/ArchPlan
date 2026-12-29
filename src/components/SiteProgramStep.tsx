import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Plus,
  Trash2,
  Compass,
  Sun,
  Wind,
  Shield,
  Trees,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Target,
  FolderOpen,
} from 'lucide-react';
import {
  BoundaryCondition,
  CardinalDirection,
  MatrixRelation,
  PositionLock,
  ProjectState,
  RoadSide,
  RoomNode,
  RoomZone,
  SizePreset,
} from '../types/architecture';
import { QUICK_FILL_TEMPLATES, SIZE_TO_SQFT, ZONE_META } from '../utils/presets';
import { checkSiteCompliance, makeMatrixKey, normalizeDeg, northAngleForFrontDirection, rotateNormalizedPoint, snapLockedRoomsToCompass } from '../utils/vastuEngine';
import { getAreaStatus, getClientTargetSummary, SQFT_PER_SQM } from '../utils/cadCompiler';

interface SiteProgramStepProps {
  project: ProjectState;
  setProject: React.Dispatch<React.SetStateAction<ProjectState>>;
  onLoadSample: () => void;
  onNext: () => void;
  onOptimizeAndNext: () => void;
}

const BOUNDARY_OPTIONS: BoundaryCondition[] = ['None', 'Road', 'Neighbor', 'Open Land', 'Compound Wall', 'Water / Well'];
const LOCK_OPTIONS: { val: PositionLock; label: string }[] = [
  { val: 'FREE', label: 'Free' },
  { val: 'N', label: 'Lock N' },
  { val: 'NE', label: 'Lock NE' },
  { val: 'E', label: 'Lock E' },
  { val: 'SE', label: 'Lock SE' },
  { val: 'S', label: 'Lock S' },
  { val: 'SW', label: 'Lock SW' },
  { val: 'W', label: 'Lock W' },
  { val: 'NW', label: 'Lock NW' },
  { val: 'CENTER', label: 'Center' },
];
const DIRECTIONS: CardinalDirection[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export const SiteProgramStep: React.FC<SiteProgramStepProps> = ({
  project,
  setProject,
  onLoadSample,
  onNext,
  onOptimizeAndNext,
}) => {
  const { site, rooms, matrix } = project;
  const [dimUnit, setDimUnit] = useState<'m' | 'ft'>('m');
  const [newName, setNewName] = useState('');
  const [newSqFt, setNewSqFt] = useState<string>('150');
  const [newZone, setNewZone] = useState<RoomZone>('public');
  const [newWindow, setNewWindow] = useState(true);
  const [newEntry, setNewEntry] = useState(false);

  const areaSummary = useMemo(() => getClientTargetSummary(site, rooms, project.cad), [site, rooms, project.cad]);
  const activeTarget = project.activeFloor === 'first' ? areaSummary.clientFfSqFt : areaSummary.clientGfSqFt;
  const programStatus = getAreaStatus(areaSummary.programBuiltUpSqFt, activeTarget);
  const complianceNotes = useMemo(() => checkSiteCompliance(site), [site]);

  const toDisp = (m: number) => {
    if (!m) return '';
    return dimUnit === 'm' ? Number(m.toFixed(2)) : Number((m * 3.28084).toFixed(1));
  };
  const fromDisp = (raw: string) => {
    const num = parseFloat(raw);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return dimUnit === 'm' ? Math.round(num * 100) / 100 : Math.round((num / 3.28084) * 100) / 100;
  };

  const updateSite = (patch: Partial<typeof site>) => {
    setProject((prev) => ({ ...prev, site: { ...prev.site, ...patch } }));
  };

  const autoCalcHouseFromTarget = () => {
    const targetSf = site.groundTargetSqFt;
    if (!targetSf || targetSf <= 0) return;
    const sqM = targetSf / SQFT_PER_SQM;
    const maxW = site.plotWidthM > 0 ? Math.max(4, site.plotWidthM - site.setbacks.left - site.setbacks.right) : 10;
    const maxL = site.plotLengthM > 0 ? Math.max(4, site.plotLengthM - site.setbacks.front - site.setbacks.rear) : 12;
    const aspect = maxW / maxL;
    let w = Math.sqrt(sqM * aspect);
    let l = sqM / w;
    if (w > maxW) {
      w = maxW;
      l = Math.min(maxL, sqM / w);
    }
    if (l > maxL) {
      l = maxL;
      w = Math.min(maxW, sqM / l);
    }
    const snap03 = (v: number) => Math.max(3.6, Math.round(v / 0.3) * 0.3);
    updateSite({ houseWidthM: Number(snap03(w).toFixed(2)), houseLengthM: Number(snap03(l).toFixed(2)) });
  };

  const addRoom = (override?: {
    name: string;
    category?: RoomNode['category'];
    zone: RoomZone;
    sqFt: number;
    needsWindow: boolean;
    isMainEntrance: boolean;
  }) => {
    const name = (override ? override.name : newName).trim();
    if (!name) return;
    const tpl = QUICK_FILL_TEMPLATES.find((t) => t.name.toLowerCase() === name.toLowerCase());
    const zone = override ? override.zone : newZone;
    const cat =
      override?.category ||
      tpl?.category ||
      (zone === 'courtyard' ? 'courtyard' : zone === 'private' ? 'bedroom' : zone === 'public' ? 'living' : zone === 'service' ? 'toilet' : 'dining');
    const sqFt = Math.max(20, Math.round(override ? override.sqFt : Number(newSqFt) || 120));
    const nextNum = rooms.reduce((m, r) => Math.max(m, r.number), 0) + 1;

    const idx = rooms.length;
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const nx = Math.min(0.84, Math.max(0.16, 0.22 + col * 0.28));
    const ny = Math.min(0.84, Math.max(0.16, 0.2 + (row % 4) * 0.2));

    const node: RoomNode = {
      id: `rm-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      number: nextNum,
      name,
      category: cat,
      floor: project.activeFloor,
      zone,
      sizePreset: (sqFt < 60 ? 'XS' : sqFt < 100 ? 'Small' : sqFt < 165 ? 'Medium' : sqFt < 230 ? 'Large' : 'XL') as SizePreset,
      targetSqFt: sqFt,
      needsWindow: override ? override.needsWindow : newWindow,
      isMainEntrance: override ? override.isMainEntrance : newEntry,
      lock: 'FREE',
      x: nx,
      y: ny,
    };
    setProject((prev) => ({ ...prev, rooms: [...prev.rooms, node] }));
    if (!override) setNewName('');
  };

  const updateRoom = (id: string, patch: Partial<RoomNode>) => {
    setProject((prev) => {
      const updated = prev.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r));
      return {
        ...prev,
        rooms: patch.lock !== undefined ? snapLockedRoomsToCompass(updated, prev.site.northAngle || 0) : updated,
      };
    });
  };

  const handleFrontFacingChange = (nextFront: RoadSide) => {
    setProject((prev) => {
      const prevNorth = normalizeDeg(prev.site.northAngle || 0);
      const nextNorth = northAngleForFrontDirection(nextFront);
      const delta = nextNorth - prevNorth;
      const rotated = prev.rooms.map((r) => {
        if (r.lock !== 'FREE' || delta === 0) return r;
        const rot = rotateNormalizedPoint(r.x, r.y, delta);
        return { ...r, x: rot.x, y: rot.y, vx: 0, vy: 0 };
      });
      return {
        ...prev,
        site: { ...prev.site, frontFacing: nextFront, northAngle: nextNorth },
        rooms: snapLockedRoomsToCompass(rotated, nextNorth),
      };
    });
  };

  const removeRoom = (id: string) => {
    setProject((prev) => ({
      ...prev,
      rooms: prev.rooms.filter((r) => r.id !== id),
    }));
  };

  const cycleMatrix = (aId: string, bId: string) => {
    const key = makeMatrixKey(aId, bId);
    const cur: MatrixRelation = matrix[key] || '';
    const next: MatrixRelation = cur === '' ? 'S' : cur === 'S' ? 'W' : cur === 'W' ? 'I' : '';
    setProject((prev) => {
      const m = { ...prev.matrix };
      if (!next) delete m[key];
      else m[key] = next;
      return { ...prev, matrix: m };
    });
  };

  const buildW = site.plotWidthM > 0 ? Math.max(0, site.plotWidthM - site.setbacks.left - site.setbacks.right) : 0;
  const buildL = site.plotLengthM > 0 ? Math.max(0, site.plotLengthM - site.setbacks.front - site.setbacks.rear) : 0;
  const canProceed = rooms.length > 0 && site.houseWidthM > 0 && site.houseLengthM > 0;

  return (
    <div className="mx-auto max-w-[1800px] space-y-4 p-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-bold text-slate-900">
              Stage 01 — {project.activeFloor === 'first' ? 'First Floor (G+1) Program Brief' : 'Site Context, Client Area Brief & Program'}
            </h1>
            {site.floorsCount === 2 && (
              <span className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${project.activeFloor === 'first' ? 'bg-teal-700 text-white' : 'bg-slate-900 text-teal-300'}`}>
                {project.activeFloor === 'first' ? 'EDITING FIRST FLOOR (FF)' : 'EDITING GROUND FLOOR (GF)'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Enter your exact site measurements, target sq.ft, and required rooms. Starts completely blank unless you load a sample.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onLoadSample}
            className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FolderOpen className="h-3.5 w-3.5 text-slate-500" /> Load Sample Reference
          </button>
          <button
            onClick={onOptimizeAndNext}
            disabled={!canProceed}
            className="flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" /> AI Arrange & Open Bubbles
          </button>
          <button
            onClick={onNext}
            disabled={!canProceed}
            className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            title={!canProceed ? 'Enter House Width/Length and add at least 1 room to continue' : 'Proceed to Stage 02'}
          >
            Stage 02: Bubble Diagram <ArrowRight className="h-3.5 w-3.5 text-teal-400" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* COL 1: Site & Envelope */}
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">1. Site & Envelope</h2>
            <div className="flex rounded border border-slate-200 bg-slate-50 p-0.5 text-[10px] font-mono font-bold">
              <button onClick={() => setDimUnit('m')} className={`rounded px-1.5 py-0.5 ${dimUnit === 'm' ? 'bg-slate-900 text-white' : 'text-slate-500'}`}>m</button>
              <button onClick={() => setDimUnit('ft')} className={`rounded px-1.5 py-0.5 ${dimUnit === 'ft' ? 'bg-slate-900 text-white' : 'text-slate-500'}`}>ft</button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="col-span-2">
              <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">Project Name</label>
              <input
                type="text"
                value={site.projectName}
                onChange={(e) => updateSite({ projectName: e.target.value })}
                placeholder="e.g. Residence for Mr. Nair"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">Client Name</label>
              <input
                type="text"
                value={site.clientName}
                onChange={(e) => updateSite({ clientName: e.target.value })}
                placeholder="Client name"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-500">Site Location</label>
              <input
                type="text"
                value={site.location}
                onChange={(e) => updateSite({ location: e.target.value })}
                placeholder="e.g. Kollam, Kerala"
                className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-600">Plot Width ({dimUnit})</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={toDisp(site.plotWidthM)}
                onChange={(e) => updateSite({ plotWidthM: fromDisp(e.target.value) })}
                placeholder={dimUnit === 'm' ? 'e.g. 15.0' : 'e.g. 50'}
                className="w-full rounded border border-slate-400 px-2.5 py-1.5 font-mono text-xs font-semibold focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] font-semibold uppercase text-slate-600">Plot Length ({dimUnit})</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={toDisp(site.plotLengthM)}
                onChange={(e) => updateSite({ plotLengthM: fromDisp(e.target.value) })}
                placeholder={dimUnit === 'm' ? 'e.g. 20.0' : 'e.g. 65'}
                className="w-full rounded border border-slate-400 px-2.5 py-1.5 font-mono text-xs font-semibold focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div className="col-span-2 rounded-md border border-teal-200 bg-teal-50/50 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-teal-900">
                  <Target className="h-3.5 w-3.5 text-teal-700" /> Client Approx Area (sq.ft)
                </span>
                <select
                  value={site.floorsCount}
                  onChange={(e) => updateSite({ floorsCount: Number(e.target.value) as 1 | 2 })}
                  className="rounded border border-teal-300 bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-800"
                >
                  <option value={1}>G (1 Floor)</option>
                  <option value={2}>G+1 (2 Floors)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-medium text-teal-900">Ground Floor (~sf)</label>
                  <input
                    type="number"
                    step="50"
                    min="0"
                    value={site.groundTargetSqFt || ''}
                    onChange={(e) => updateSite({ groundTargetSqFt: Math.max(0, Number(e.target.value) || 0) })}
                    placeholder="e.g. 1400"
                    className="w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                {site.floorsCount === 2 ? (
                  <div>
                    <label className="mb-0.5 block text-[10px] font-medium text-teal-900">First Floor (~sf)</label>
                    <input
                      type="number"
                      step="50"
                      min="0"
                      value={site.firstTargetSqFt || ''}
                      onChange={(e) => updateSite({ firstTargetSqFt: Math.max(0, Number(e.target.value) || 0) })}
                      placeholder="e.g. 800"
                      className="w-full rounded border border-teal-300 bg-white px-2.5 py-1.5 font-mono text-xs font-bold text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={autoCalcHouseFromTarget}
                      disabled={!site.groundTargetSqFt}
                      className="w-full rounded border border-teal-600 bg-white py-1.5 text-[10px] font-bold text-teal-800 hover:bg-teal-50 disabled:opacity-40"
                    >
                      Derive House W×L
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-0.5 block text-[10px] font-bold uppercase text-sky-800">House Width ({dimUnit})</label>
              <input
                type="number"
                step="0.3"
                min="0"
                value={toDisp(site.houseWidthM)}
                onChange={(e) => updateSite({ houseWidthM: fromDisp(e.target.value) })}
                placeholder={dimUnit === 'm' ? 'e.g. 10.2' : 'e.g. 34'}
                className="w-full rounded border border-sky-300 bg-sky-50/70 px-2.5 py-1.5 font-mono text-xs font-bold text-sky-950 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-0.5 block text-[10px] font-bold uppercase text-sky-800">House Length ({dimUnit})</label>
              <input
                type="number"
                step="0.3"
                min="0"
                value={toDisp(site.houseLengthM)}
                onChange={(e) => updateSite({ houseLengthM: fromDisp(e.target.value) })}
                placeholder={dimUnit === 'm' ? 'e.g. 12.6' : 'e.g. 42'}
                className="w-full rounded border border-sky-300 bg-sky-50/70 px-2.5 py-1.5 font-mono text-xs font-bold text-sky-950 focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2 text-center font-mono">
            <div>
              <div className="text-xs font-bold text-slate-900">{areaSummary.cents || '—'}</div>
              <div className="font-sans text-[9px] uppercase text-slate-500">Cents</div>
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">{areaSummary.plotSqFt ? areaSummary.plotSqFt.toLocaleString() : '—'}</div>
              <div className="font-sans text-[9px] uppercase text-slate-500">Plot sq.ft</div>
            </div>
            <div>
              <div className="text-xs font-bold text-sky-700">{areaSummary.footprintSqFt ? areaSummary.footprintSqFt.toLocaleString() : '—'}</div>
              <div className="font-sans text-[9px] uppercase text-slate-500">House sq.ft</div>
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Setbacks (m)</div>
            <div className="grid grid-cols-4 gap-1.5">
              {(['front', 'rear', 'left', 'right'] as const).map((sb) => (
                <div key={sb}>
                  <label className="block text-[9.5px] capitalize text-slate-500">{sb}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={site.setbacks[sb]}
                    onChange={(e) => updateSite({ setbacks: { ...site.setbacks, [sb]: Math.max(0, Number(e.target.value) || 0) } })}
                    className="w-full rounded border border-slate-300 px-1.5 py-1 font-mono text-[11px]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-2.5 text-xs">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-0.5 block text-[10px] font-semibold text-slate-500">Front Entry</label>
                <select
                  value={site.frontFacing}
                  onChange={(e) => handleFrontFacingChange(e.target.value as RoadSide)}
                  className="w-full rounded border border-slate-400 bg-white px-2 py-1 text-xs font-bold"
                >
                  <option value="N">North</option>
                  <option value="E">East</option>
                  <option value="S">South</option>
                  <option value="W">West</option>
                </select>
              </div>
              <div>
                <label className="mb-0.5 flex items-center gap-0.5 text-[10px] font-semibold text-slate-500">
                  <Wind className="h-3 w-3 text-sky-600" /> Wind
                </label>
                <select
                  value={site.windDirection}
                  onChange={(e) => updateSite({ windDirection: e.target.value as CardinalDirection })}
                  className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                >
                  {DIRECTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-0.5 flex items-center gap-0.5 text-[10px] font-semibold text-slate-500">
                  <Sun className="h-3 w-3 text-orange-500" /> West Sun
                </label>
                <select
                  value={site.westSunIntensity}
                  onChange={(e) => updateSite({ westSunIntensity: e.target.value as typeof site.westSunIntensity })}
                  className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                >
                  <option value="high">High</option>
                  <option value="moderate">Moderate</option>
                  <option value="shaded">Shaded</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(['N', 'S', 'E', 'W'] as const).map((side) => (
                <div key={side} className="flex items-center gap-1.5">
                  <span className="w-5 font-mono text-[10px] font-bold text-slate-500">{side}:</span>
                  <select
                    value={site.boundaries[side]}
                    onChange={(e) => updateSite({ boundaries: { ...site.boundaries, [side]: e.target.value as BoundaryCondition } })}
                    className="flex-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                  >
                    {BOUNDARY_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                </div>
              ))}
            </div>

            <div className="space-y-1">
              {complianceNotes.map((n, i) => (
                <div
                  key={i}
                  className={`flex items-start gap-1.5 rounded px-2 py-1.5 text-[11px] ${
                    n.level === 'ok' ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {n.level === 'ok' ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  )}
                  <span>{n.text}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* COL 2: Space Program */}
        <section className="flex flex-col space-y-3 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">2. Space Program ({rooms.length})</h2>
              <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                Net: <strong className="text-slate-900">{areaSummary.programNetSqFt.toLocaleString()} sf</strong> · Est. Built-Up (+12%):{' '}
                <strong className="text-teal-700">~{areaSummary.programBuiltUpSqFt.toLocaleString()} sf</strong>
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              {activeTarget > 0 && areaSummary.programBuiltUpSqFt > 0 && (
                <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${programStatus.badgeClass}`}>
                  {programStatus.label}
                </span>
              )}
              <button
                onClick={() => updateSite({ vastuEnabled: !site.vastuEnabled })}
                className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-bold ${
                  site.vastuEnabled ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-500'
                }`}
              >
                <Compass className="h-3 w-3" /> Vastu: {site.vastuEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            {[
              { key: 'courtyardEnabled' as const, icon: Trees, label: 'Courtyard' },
              { key: 'westBufferEnabled' as const, icon: Shield, label: 'West Buffer' },
              { key: 'crossVentilationPriority' as const, icon: Wind, label: 'Cross-Vent' },
            ].map((item) => {
              const Icon = item.icon;
              const on = site[item.key];
              return (
                <button
                  key={item.key}
                  onClick={() => updateSite({ [item.key]: !on })}
                  className={`flex items-center justify-between rounded border px-2 py-1 font-semibold ${
                    on ? 'border-teal-300 bg-teal-50/70 text-teal-900' : 'border-slate-200 bg-white text-slate-400'
                  }`}
                >
                  <span className="flex items-center gap-1"><Icon className="h-3 w-3" /> {item.label}</span>
                  <span className="font-mono text-[9px]">{on ? 'ON' : 'OFF'}</span>
                </button>
              );
            })}
          </div>

          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Click to Add Space</div>
            <div className="flex flex-wrap gap-1">
              {QUICK_FILL_TEMPLATES.map((t) => (
                <button
                  key={t.name}
                  onClick={() =>
                    addRoom({
                      name: t.name,
                      category: t.category,
                      zone: t.zone,
                      sqFt: SIZE_TO_SQFT[t.sizePreset],
                      needsWindow: t.needsWindow,
                      isMainEntrance: t.isMainEntrance,
                    })
                  }
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                >
                  + {t.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-12 gap-1.5 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addRoom()}
              placeholder="Custom room name..."
              className="col-span-4 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-slate-900 focus:outline-none"
            />
            <input
              type="number"
              step="10"
              min="20"
              value={newSqFt}
              onChange={(e) => setNewSqFt(e.target.value)}
              placeholder="sf"
              className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
            />
            <select
              value={newZone}
              onChange={(e) => setNewZone(e.target.value as RoomZone)}
              className="col-span-2 rounded border border-slate-300 bg-white px-1 py-1 text-[11px]"
            >
              <option value="public">Public</option>
              <option value="semi-public">Semi-Pub</option>
              <option value="private">Private</option>
              <option value="service">Service</option>
              <option value="courtyard">Courtyard</option>
            </select>
            <div className="col-span-2 flex items-center justify-center gap-1.5 text-[10px]">
              <label className="flex items-center gap-0.5 cursor-pointer" title="Needs exterior window">
                <input type="checkbox" checked={newWindow} onChange={(e) => setNewWindow(e.target.checked)} className="accent-teal-700" /> W
              </label>
              <label className="flex items-center gap-0.5 cursor-pointer" title="Main entrance">
                <input type="checkbox" checked={newEntry} onChange={(e) => setNewEntry(e.target.checked)} className="accent-rose-600" /> E
              </label>
            </div>
            <button
              onClick={() => addRoom()}
              className="col-span-2 flex items-center justify-center gap-1 rounded bg-slate-900 text-[11px] font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>

          <div className="flex-1 overflow-y-auto rounded-md border border-slate-200 max-h-[380px]">
            {rooms.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center p-6 text-center text-xs text-slate-400">
                <p className="font-semibold text-slate-600">No rooms added yet</p>
                <p className="mt-1 text-[11px]">Click any template above or type a custom room name & sq.ft to build your architectural brief.</p>
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-2 py-1.5">#</th>
                    <th className="px-2 py-1.5">Space</th>
                    <th className="px-2 py-1.5">Zone</th>
                    <th className="px-2 py-1.5">Area (sf)</th>
                    <th className="px-2 py-1.5">Lock</th>
                    <th className="px-1.5 py-1.5 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rooms.map((r) => {
                    const zm = ZONE_META[r.zone];
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-2 py-1.5 font-mono text-[10px] text-slate-400">{String(r.number).padStart(2, '0')}</td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={r.name}
                            onChange={(e) => updateRoom(r.id, { name: e.target.value })}
                            className="w-28 bg-transparent text-xs font-semibold text-slate-900 focus:outline-none"
                          />
                          <div className="flex gap-1 mt-0.5">
                            <button
                              onClick={() => updateRoom(r.id, { needsWindow: !r.needsWindow })}
                              className={`rounded px-1 text-[9px] font-semibold ${r.needsWindow ? 'bg-sky-50 text-sky-700 border border-sky-200' : 'text-slate-300'}`}
                            >
                              Win
                            </button>
                            <button
                              onClick={() => updateRoom(r.id, { isMainEntrance: !r.isMainEntrance })}
                              className={`rounded px-1 text-[9px] font-semibold ${r.isMainEntrance ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'text-slate-300'}`}
                            >
                              Entry
                            </button>
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${zm.pillBg} ${zm.pillText}`}>
                            {zm.label}
                          </span>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="5"
                              min="20"
                              value={r.targetSqFt}
                              onChange={(e) => updateRoom(r.id, { targetSqFt: Math.max(20, Number(e.target.value) || 40) })}
                              className="w-14 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px] font-bold"
                            />
                            <span className="font-mono text-[9.5px] text-slate-400">
                              {(r.targetSqFt / SQFT_PER_SQM).toFixed(1)}m²
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <select
                            value={r.lock}
                            onChange={(e) => updateRoom(r.id, { lock: e.target.value as PositionLock })}
                            className={`rounded border px-1 py-0.5 text-[10px] font-semibold ${
                              r.lock !== 'FREE' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            {LOCK_OPTIONS.map((o) => <option key={o.val} value={o.val}>{o.label}</option>)}
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5 text-right">
                          <button onClick={() => removeRoom(r.id)} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <div>
            <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">Client Requirements / Special Notes (sent to Groq AI)</label>
            <textarea
              rows={2}
              value={site.clientNotes}
              onChange={(e) => updateSite({ clientNotes: e.target.value })}
              placeholder="E.g. Parents bedroom near courtyard, open kitchen with breakfast counter, double-height dining..."
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
        </section>

        {/* COL 3: Live Scaled Site Diagram + Adjacency Matrix */}
        <section className="flex flex-col space-y-4 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-3">
          <div className="border-b border-slate-100 pb-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">3. Site Microclimate Preview</h2>
          </div>

          <div className="cad-canvas-bg relative flex h-56 items-center justify-center rounded-md border border-slate-200">
            {site.plotWidthM > 0 && site.plotLengthM > 0 ? (() => {
              const pW = site.plotWidthM;
              const pL = site.plotLengthM;
              const maxDraw = 160;
              const sc = Math.min(maxDraw / pW, maxDraw / pL);
              const rw = pW * sc;
              const rl = pL * sc;
              const ox = (260 - rw) / 2;
              const oy = (210 - rl) / 2;
              const bx = ox + site.setbacks.left * sc;
              const by = oy + site.setbacks.rear * sc;
              const bw = Math.max(0, buildW * sc);
              const bl = Math.max(0, buildL * sc);
              const hw = Math.min(bw, site.houseWidthM * sc);
              const hl = Math.min(bl, site.houseLengthM * sc);
              return (
                <svg viewBox="0 0 260 210" className="h-full w-full">
                  <rect x={ox} y={oy} width={rw} height={rl} fill="#ffffff" stroke="#0f172a" strokeWidth="1.5" />
                  <rect x={bx} y={by} width={bw} height={bl} fill="rgba(13,148,136,0.08)" stroke="#0d9488" strokeWidth="1" strokeDasharray="4 3" />
                  {hw > 0 && hl > 0 && (
                    <rect
                      x={bx + (bw - hw) / 2}
                      y={by + (bl - hl) / 2}
                      width={hw}
                      height={hl}
                      fill="rgba(2,132,199,0.14)"
                      stroke="#0284c7"
                      strokeWidth="1.5"
                    />
                  )}
                  <text x="130" y="13" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace" fontWeight="700">
                    N ({site.boundaries.N})
                  </text>
                  <text x="130" y="204" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace" fontWeight="700">
                    S ({site.boundaries.S})
                  </text>
                  <text x="11" y="108" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace" fontWeight="700" transform="rotate(-90, 11, 108)">
                    W ({site.boundaries.W})
                  </text>
                  <text x="249" y="108" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace" fontWeight="700" transform="rotate(90, 249, 108)">
                    E ({site.boundaries.E})
                  </text>
                  <text x="130" y={oy + rl / 2 + 3} textAnchor="middle" fill="#0f172a" fontSize="8.5" fontFamily="monospace" fontWeight="700">
                    {pW}m × {pL}m
                  </text>
                </svg>
              );
            })() : (
              <div className="px-4 text-center text-[11px] text-slate-400">
                Enter Plot Width & Length to visualize setbacks and buildable envelope.
              </div>
            )}
          </div>

          <div className="flex flex-1 flex-col">
            <div className="mb-1.5 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">4. Adjacency Matrix</h3>
              <div className="flex items-center gap-2 text-[10px] font-semibold">
                <span className="text-emerald-700">S Strong</span>
                <span className="text-amber-700">W Weak</span>
                <span className="text-rose-700">I Isolate</span>
              </div>
            </div>

            {rooms.length < 2 ? (
              <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400">
                Add at least 2 spaces to define room adjacencies (Strong / Weak / Isolate).
              </div>
            ) : (
              <div className="overflow-auto rounded-md border border-slate-200 max-h-[300px]">
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 border border-slate-200 bg-slate-50 p-1 text-left font-bold text-slate-600">Room</th>
                      {rooms.map((c) => (
                        <th key={c.id} className="h-16 w-7 border border-slate-200 bg-slate-50 p-0.5 align-bottom font-semibold text-slate-600">
                          <div className="mx-auto whitespace-nowrap" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>
                            {c.name.slice(0, 10)}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rooms.map((row, ri) => (
                      <tr key={row.id}>
                        <td className="sticky left-0 border border-slate-200 bg-slate-50 px-1.5 py-1 font-semibold text-slate-800 whitespace-nowrap">
                          {row.name.slice(0, 12)}
                        </td>
                        {rooms.map((col, ci) => {
                          if (ci < ri) return <td key={col.id} className="border border-slate-100 bg-slate-50/40" />;
                          if (ci === ri) return <td key={col.id} className="border border-slate-200 bg-slate-900" />;
                          const val = matrix[makeMatrixKey(row.id, col.id)] || '';
                          return (
                            <td
                              key={col.id}
                              onClick={() => cycleMatrix(row.id, col.id)}
                              className={`cursor-pointer select-none border border-slate-200 text-center font-mono font-bold ${
                                val === 'S'
                                  ? 'bg-emerald-600 text-white'
                                  : val === 'W'
                                  ? 'bg-amber-400 text-slate-900'
                                  : val === 'I'
                                  ? 'bg-rose-600 text-white'
                                  : 'bg-white text-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {val || '·'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
