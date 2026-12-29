import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Edit3, Target } from 'lucide-react';
import { CADFloorPlan, FloorDesignData, FloorLevel, MassingBlock, RoomNode, SiteConfig, StageId } from '../types/architecture';
import { getAreaStatus, getClientTargetSummary, getEffectiveFloorAreaSqM, getShapeAreaSqM, isExcludedVoidRoom, SQFT_PER_SQM, WALL_ALLOWANCE_FACTOR } from '../utils/cadCompiler';

interface AreaTrackerBarProps {
  stage: StageId;
  activeFloor: FloorLevel;
  site: SiteConfig;
  rooms: RoomNode[];
  massing: MassingBlock[];
  cad: CADFloorPlan;
  otherFloorData?: FloorDesignData;
  onUpdateClientTarget: (groundSqFt: number, firstSqFt: number) => void;
}

function estimateFloorBuiltUp(data?: FloorDesignData, floor?: FloorLevel): number {
  if (!data) return 0;
  if (data.cad?.rooms?.length) {
    const eff = getEffectiveFloorAreaSqM(data.cad.rooms, data.cad.cutouts, floor);
    const carpet = Math.round(eff.netSlabSqM * SQFT_PER_SQM);
    return Math.round(carpet * WALL_ALLOWANCE_FACTOR);
  }
  if (data.massing?.length) {
    const roomMap = new Map(data.rooms.map((r) => [r.id, r]));
    const netSqM = data.massing.reduce((s, b) => {
      const rm = roomMap.get(b.roomId);
      if (b.hidden || rm?.hidden || isExcludedVoidRoom({ category: rm?.category, floor: rm?.floor ?? floor, isStairVoid: b.isStairVoid ?? rm?.isStairVoid, excludeFromArea: b.excludeFromArea ?? rm?.excludeFromArea }, floor)) {
        return s;
      }
      return s + getShapeAreaSqM(b);
    }, 0);
    return Math.round(Math.round(netSqM * SQFT_PER_SQM) * WALL_ALLOWANCE_FACTOR);
  }
  const net = data.rooms.reduce((s, r) => (isExcludedVoidRoom(r, floor) ? s : s + (r.targetSqFt || 0)), 0);
  return Math.round(net * WALL_ALLOWANCE_FACTOR);
}

export const AreaTrackerBar: React.FC<AreaTrackerBarProps> = ({
  stage,
  activeFloor,
  site,
  rooms,
  massing,
  cad,
  otherFloorData,
  onUpdateClientTarget,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftGf, setDraftGf] = useState<string>(site.groundTargetSqFt ? String(site.groundTargetSqFt) : '');
  const [draftFf, setDraftFf] = useState<string>(site.firstTargetSqFt ? String(site.firstTargetSqFt) : '');

  const summary = useMemo(() => getClientTargetSummary(site, rooms, cad), [site, rooms, cad]);
  const massingNetSqFt = useMemo(() => {
    const rmMap = new Map(rooms.map((r) => [r.id, r]));
    const netM2 = massing.reduce((s, b) => {
      const rm = rmMap.get(b.roomId);
      if (b.hidden || rm?.hidden || isExcludedVoidRoom({ category: rm?.category, floor: rm?.floor ?? activeFloor, isStairVoid: b.isStairVoid ?? rm?.isStairVoid, excludeFromArea: b.excludeFromArea ?? rm?.excludeFromArea }, activeFloor)) {
        return s;
      }
      return s + getShapeAreaSqM(b);
    }, 0);
    return Math.round(netM2 * SQFT_PER_SQM);
  }, [massing, rooms, activeFloor]);
  const massingBuiltUpSqFt = Math.round(massingNetSqFt * WALL_ALLOWANCE_FACTOR);
  const hasCad = cad.rooms.length > 0;

  const activeBuiltUp =
    stage === 1 || stage === 2
      ? summary.programBuiltUpSqFt
      : stage === 3
      ? massingBuiltUpSqFt
      : stage === 4
      ? hasCad
        ? summary.cadBuiltUpSqFt
        : summary.gridBayBuiltUpSqFt
      : summary.cadBuiltUpSqFt;

  // Target for the currently active floor
  const activeFloorTarget = activeFloor === 'ground' ? summary.clientGfSqFt : summary.clientFfSqFt;
  const status = getAreaStatus(activeBuiltUp, activeFloorTarget);

  // Combined G+1 check (for 2-floor projects)
  const otherBuiltUp = useMemo(() => estimateFloorBuiltUp(otherFloorData, activeFloor === 'ground' ? 'first' : 'ground'), [otherFloorData, activeFloor]);
  const combinedBuiltUp = site.floorsCount === 2 ? activeBuiltUp + otherBuiltUp : activeBuiltUp;
  const combinedTarget = summary.clientTotalSqFt;

  // Alert-only condition: strictly when built-up exceeds client's entered requirement!
  const floorOverBy = activeFloorTarget > 0 && activeBuiltUp > activeFloorTarget ? activeBuiltUp - activeFloorTarget : 0;
  const combinedOverBy =
    site.floorsCount === 2 && combinedTarget > 0 && combinedBuiltUp > combinedTarget
      ? combinedBuiltUp - combinedTarget
      : 0;

  const startEdit = () => {
    setDraftGf(summary.clientGfSqFt ? String(summary.clientGfSqFt) : '');
    setDraftFf(summary.clientFfSqFt ? String(summary.clientFfSqFt) : '');
    setEditing(true);
  };

  const commitEdit = () => {
    const gf = Math.max(0, Math.round(Number(draftGf) || 0));
    const ff = site.floorsCount === 2 ? Math.max(0, Math.round(Number(draftFf) || 0)) : 0;
    onUpdateClientTarget(gf, ff);
    setEditing(false);
  };

  const segCls = (active: boolean) =>
    `flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-mono ${
      active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
    }`;

  // On Stage 05 (Final Sheet), show ONLY Developed Plan totals
  if (stage === 5) {
    const devCarpet = summary.cadCarpetSqFt;
    const devWalls = summary.cadWallAllowanceSqFt;
    const devTotal = summary.cadBuiltUpSqFt;
    const devSqM = (devTotal / SQFT_PER_SQM).toFixed(1);
    return (
      <div className="no-print border-b border-slate-200 bg-slate-50/95">
        <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                activeFloor === 'ground' ? 'bg-slate-900 text-teal-300' : 'bg-teal-700 text-white'
              }`}
            >
              {activeFloor === 'ground' ? 'GROUND FLOOR' : 'FIRST FLOOR'} — DEVELOPED PLAN
            </span>
            <span className="font-mono font-bold text-slate-900">
              Total Built-Up: <span className="text-emerald-700">{devTotal.toLocaleString()} sq.ft</span>{' '}
              <span className="text-slate-500">({devSqM} m²)</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600">
            <span>Carpet: <strong className="text-slate-900">{devCarpet.toLocaleString()} sf</strong></span>
            <span>·</span>
            <span>Wall Area: <strong className="text-slate-900">{devWalls.toLocaleString()} sf</strong></span>
            <span>·</span>
            <span>Rooms: <strong className="text-slate-900">{cad.rooms.length}</strong></span>
            {site.floorsCount === 2 && otherBuiltUp > 0 && (
              <>
                <span>·</span>
                <span className="font-bold text-teal-800">
                  G+1 Combined: {(devTotal + otherBuiltUp).toLocaleString()} sq.ft
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print border-b border-slate-200 bg-slate-50/95">
      <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2 px-3 py-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
              activeFloor === 'ground' ? 'bg-slate-900 text-teal-300' : 'bg-teal-700 text-white'
            }`}
          >
            {activeFloor === 'ground' ? 'GROUND FLOOR' : 'FIRST FLOOR'}
          </span>

          {editing ? (
            <div className="flex items-center gap-1.5 rounded border border-teal-500 bg-white px-2 py-0.5 text-[11px]">
              <Target className="h-3 w-3 text-teal-700" />
              <span className="font-semibold text-slate-700">GF (sf):</span>
              <input
                type="number"
                step="50"
                min="0"
                value={draftGf}
                onChange={(e) => setDraftGf(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && commitEdit()}
                placeholder="e.g. 1400"
                className="w-20 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                autoFocus
              />
              {site.floorsCount === 2 && (
                <>
                  <span className="font-semibold text-slate-700">FF (sf):</span>
                  <input
                    type="number"
                    step="50"
                    min="0"
                    value={draftFf}
                    onChange={(e) => setDraftFf(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && commitEdit()}
                    placeholder="e.g. 900"
                    className="w-20 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </>
              )}
              <button onClick={commitEdit} className="flex items-center gap-0.5 rounded bg-teal-700 px-2 py-0.5 font-bold text-white hover:bg-teal-800">
                <Check className="h-3 w-3" /> Set
              </button>
              <button onClick={() => setEditing(false)} className="text-slate-500 hover:text-slate-800">Cancel</button>
            </div>
          ) : (
            <button
              onClick={startEdit}
              className="group flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-800 hover:border-teal-600"
              title="Click to edit Client Target Sq.Ft"
            >
              <Target className="h-3 w-3 text-teal-700" />
              <span className="font-semibold text-slate-500">
                Client {activeFloor === 'ground' ? 'GF' : 'FF'} Need:
              </span>
              <span className="font-mono font-bold text-slate-900">
                {activeFloorTarget > 0 ? `~${activeFloorTarget.toLocaleString()} sq.ft` : 'Not set'}
              </span>
              {activeFloorTarget > 0 && (
                <span className="hidden font-mono text-[10px] text-slate-400 sm:inline">
                  ({(activeFloorTarget / SQFT_PER_SQM).toFixed(1)} m²)
                </span>
              )}
              {site.floorsCount === 2 && combinedTarget > 0 && (
                <span className="font-mono text-[10px] text-teal-700">
                  · G+1 Total ~{combinedTarget.toLocaleString()} sf
                </span>
              )}
              <Edit3 className="h-3 w-3 text-slate-400 group-hover:text-teal-700" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <div className={segCls(stage === 1)}>
            <span className="font-sans text-[10px] opacity-70">01 Brief:</span>
            <span className="font-bold">{summary.programBuiltUpSqFt > 0 ? `~${summary.programBuiltUpSqFt.toLocaleString()}` : '—'}</span>
          </div>
          <div className={segCls(stage === 2)}>
            <span className="font-sans text-[10px] opacity-70">02 Bubbles:</span>
            <span className="font-bold">{summary.programBuiltUpSqFt > 0 ? `~${summary.programBuiltUpSqFt.toLocaleString()}` : '—'}</span>
          </div>
          <div className={segCls(stage === 3)}>
            <span className="font-sans text-[10px] opacity-70">03 Massing:</span>
            <span className="font-bold">{massingBuiltUpSqFt > 0 ? `~${massingBuiltUpSqFt.toLocaleString()}` : '—'}</span>
          </div>
          <div className={segCls(stage === 4)}>
            <span className="font-sans text-[10px] opacity-70">04 CAD:</span>
            <span className="font-bold">
              {hasCad ? `~${summary.cadBuiltUpSqFt.toLocaleString()}` : summary.gridBayBuiltUpSqFt > 0 ? `~${summary.gridBayBuiltUpSqFt.toLocaleString()}` : '—'}
            </span>
          </div>
          <div className={segCls(false)}>
            <span className="font-sans text-[10px] opacity-70">05 Sheet:</span>
            <span className="font-bold">{hasCad ? `~${summary.cadBuiltUpSqFt.toLocaleString()} sf` : '—'}</span>
          </div>

          {activeFloorTarget > 0 && activeBuiltUp > 0 && (
            <div className={`flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] font-bold ${status.badgeClass}`}>
              <span>{status.label}</span>
              <span className="font-mono">{status.pct}%</span>
            </div>
          )}
        </div>
      </div>

      {/* NON-BLOCKING OVER-CLIENT-NEED SQ.FT ALERT STRIP (Alert Only — Never Blocks User!) */}
      {(floorOverBy > 0 || combinedOverBy > 0) && (
        <div className="border-t border-rose-200 bg-rose-50 px-3 py-1.5">
          <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2 text-[11px] text-rose-900">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              {floorOverBy > 0 ? (
                <span>
                  <strong>Area Alert:</strong> Current {activeFloor === 'ground' ? 'Ground Floor' : 'First Floor'} estimate (
                  <strong className="font-mono">~{activeBuiltUp.toLocaleString()} sq.ft</strong>) exceeds client requirement (
                  <strong className="font-mono">~{activeFloorTarget.toLocaleString()} sq.ft</strong>) by{' '}
                  <strong className="font-mono text-rose-700">
                    +{floorOverBy.toLocaleString()} sq.ft (+{Math.round((floorOverBy / activeFloorTarget) * 100)}%)
                  </strong>
                  .
                </span>
              ) : (
                <span>
                  <strong>G+1 Total Area Alert:</strong> Combined Ground + First Floor (
                  <strong className="font-mono">~{combinedBuiltUp.toLocaleString()} sq.ft</strong>) exceeds total client requirement (
                  <strong className="font-mono">~{combinedTarget.toLocaleString()} sq.ft</strong>) by{' '}
                  <strong className="font-mono text-rose-700">+{combinedOverBy.toLocaleString()} sq.ft</strong>.
                </span>
              )}
            </div>
            <span className="font-mono text-[10px] text-rose-700">Advisory alert only — you may continue editing freely</span>
          </div>
        </div>
      )}
    </div>
  );
};
