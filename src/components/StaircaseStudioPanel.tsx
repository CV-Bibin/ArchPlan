import React, { useMemo, useState } from 'react';
import {
  RotateCcw,
  RotateCw,
  Trash2,
  Lock,
  Unlock,
  Maximize2,
  CheckCircle2,
  AlertTriangle,
  Compass,
  Plus,
  Minus,
} from 'lucide-react';
import { PlanRoomZone, SiteConfig, StaircaseItem, StaircaseType } from '../types/architecture';
import {
  computeStaircaseGeometry,
  evaluateStaircaseVastu,
  fitStaircaseToRoom,
  STAIRCASE_CATALOG,
} from '../utils/staircaseEngine';
import { StaircaseMiniIcon, StaircaseSectionPreview } from './StaircaseSVG';

interface StaircaseStudioPanelProps {
  site: SiteConfig;
  rooms: PlanRoomZone[];
  staircases: StaircaseItem[];
  selectedStairId: string | null;
  onSelectStair: (id: string | null) => void;
  onAddStair: (type: StaircaseType, roomId?: string) => void;
  onUpdateStair: (id: string, patch: Partial<StaircaseItem>) => void;
  onDeleteStair: (id: string) => void;
  onFitStairToRoom?: (stairId: string, room: PlanRoomZone) => void;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export const StaircaseStudioPanel: React.FC<StaircaseStudioPanelProps> = ({
  site,
  rooms,
  staircases,
  selectedStairId,
  onSelectStair,
  onAddStair,
  onUpdateStair,
  onDeleteStair,
  onFitStairToRoom,
}) => {
  const [groupFilter, setGroupFilter] = useState<'All' | 'Residential' | 'Compact' | 'Grand / Custom'>('All');
  const defaultStairRoom = rooms.find((r) => r.category === 'staircase' || r.name.toLowerCase().includes('stair'));
  const [targetRoomId, setTargetRoomId] = useState<string>(defaultStairRoom?.id || 'auto');

  const selected = useMemo(
    () => staircases.find((s) => s.id === selectedStairId) || staircases[0] || null,
    [staircases, selectedStairId]
  );

  const geom = useMemo(() => (selected ? computeStaircaseGeometry(selected) : null), [selected]);
  const vastu = useMemo(() => (selected ? evaluateStaircaseVastu(selected, site) : null), [selected, site]);

  const filteredTypes = useMemo(
    () => (groupFilter === 'All' ? STAIRCASE_CATALOG : STAIRCASE_CATALOG.filter((m) => m.group === groupFilter)),
    [groupFilter]
  );

  const handlePlaceType = (type: StaircaseType) => {
    const rid = targetRoomId === 'auto' ? defaultStairRoom?.id : targetRoomId;
    onAddStair(type, rid);
  };

  const handleFitNow = () => {
    if (!selected) return;
    const rm =
      rooms.find((r) => r.id === (targetRoomId !== 'auto' ? targetRoomId : selected.roomId || defaultStairRoom?.id)) ||
      rooms[0];
    if (!rm) return;
    if (onFitStairToRoom) {
      onFitStairToRoom(selected.id, rm);
    } else {
      const fitted = fitStaircaseToRoom(selected, rm);
      onUpdateStair(selected.id, fitted);
    }
  };

  // Helper to update a manual step count and automatically enable exact manual mode
  const patchSteps = (patch: Partial<StaircaseItem>) => {
    if (!selected || !geom) return;
    onUpdateStair(selected.id, {
      useManualSteps: true,
      flight1Steps: selected.useManualSteps ? selected.flight1Steps : geom.flight1Count,
      flight2Steps: selected.useManualSteps ? selected.flight2Steps : geom.flight2Count,
      flight3Steps: selected.useManualSteps ? selected.flight3Steps : geom.midFlightCount,
      landingSteps: selected.landingSteps ?? geom.landingStepCount,
      ...patch,
    });
  };

  const hasTwoFlights = selected
    ? ['dogleg', 'l_shaped', 'open_well', 'winder_l', 'winder_u', 'bifurcated'].includes(selected.type) ||
      (selected.type === 'straight' && (selected.midLandingM || 0) >= 0.65)
    : false;
  const hasLanding = selected
    ? ['dogleg', 'l_shaped', 'open_well', 'winder_l', 'winder_u', 'bifurcated'].includes(selected.type) ||
      (selected.type === 'straight' && (selected.midLandingM || 0) >= 0.65)
    : false;

  const StepperRow = ({
    label,
    value,
    min,
    max,
    onChange,
    hint,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    onChange: (n: number) => void;
    hint?: string;
  }) => (
    <div className="flex items-center justify-between gap-1.5">
      <div className="min-w-0">
        <div className="text-[10.5px] font-bold text-slate-700">{label}</div>
        {hint && <div className="text-[9px] text-slate-400">{hint}</div>}
      </div>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onChange(Math.max(min, value - 1))}
          className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
        >
          <Minus className="h-3 w-3" />
        </button>
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || min))))}
          className="h-6 w-11 rounded border border-slate-300 bg-white text-center font-mono text-[11px] font-extrabold text-slate-900"
        />
        <button
          onClick={() => onChange(Math.min(max, value + 1))}
          className="flex h-6 w-6 items-center justify-center rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5 text-xs">
      {/* 1. Target Room + All-Types Staircase Gallery */}
      <div className="space-y-2 border-b border-slate-100 pb-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Place Staircase ({staircases.length})
          </span>
          <div className="flex gap-1">
            {(['All', 'Residential', 'Compact', 'Grand / Custom'] as const).map((g) => (
              <button
                key={g}
                onClick={() => setGroupFilter(g)}
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                  groupFilter === g ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                }`}
              >
                {g === 'Grand / Custom' ? 'Grand' : g}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-slate-500">Room:</span>
          <select
            value={targetRoomId}
            onChange={(e) => setTargetRoomId(e.target.value)}
            className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
          >
            <option value="auto">{defaultStairRoom ? `Auto (${defaultStairRoom.name})` : 'Center of Plan'}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.number}. {r.name} ({r.wM.toFixed(1)}×{r.hM.toFixed(1)}m)
              </option>
            ))}
          </select>
        </div>

        <div className="grid max-h-[168px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
          {filteredTypes.map((meta) => {
            const isActive = selected?.type === meta.type;
            return (
              <button
                key={meta.type}
                onClick={() => handlePlaceType(meta.type)}
                className={`flex items-center gap-1.5 rounded-lg border p-1.5 text-left transition-all ${
                  isActive
                    ? 'border-teal-600 bg-teal-50/80'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-900 hover:bg-white'
                }`}
                title={meta.desc}
              >
                <StaircaseMiniIcon type={meta.type} active={isActive} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10.5px] font-bold text-slate-900">{meta.short}</div>
                  <div className="flex items-center gap-0.5 text-[9px] font-semibold text-teal-700">
                    <Plus className="h-2.5 w-2.5" /> Add
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Placed Staircases Selector (if >1) */}
      {staircases.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {staircases.map((st, idx) => (
            <button
              key={st.id}
              onClick={() => onSelectStair(st.id)}
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                selected?.id === st.id
                  ? 'border-slate-900 bg-slate-900 text-teal-300'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              S{idx + 1}: {st.label}
            </button>
          ))}
        </div>
      )}

      {/* 3. Pro Parametric + Exact Manual Staircase Editor */}
      {selected && geom ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-1">
            <div>
              <div className="text-xs font-bold text-slate-900">
                {STAIRCASE_CATALOG.find((m) => m.type === selected.type)?.name || selected.label}
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                Size: <strong className="text-slate-900">{geom.footprintW.toFixed(2)} × {geom.footprintH.toFixed(2)}m</strong> ({geom.footprintSqFt} sf)
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onUpdateStair(selected.id, { locked: !selected.locked })}
                className={`rounded border p-1 ${selected.locked ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-500'}`}
                title="Lock/Unlock position"
              >
                {selected.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              </button>
              <button
                onClick={() => onDeleteStair(selected.id)}
                className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-600 hover:bg-rose-100"
                title="Delete staircase"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Swap Type Live + Auto-Fit to Room */}
          <div className="grid grid-cols-12 gap-1.5">
            <select
              value={selected.type}
              onChange={(e) => {
                const nt = e.target.value as StaircaseType;
                const m = STAIRCASE_CATALOG.find((x) => x.type === nt)!;
                onUpdateStair(selected.id, {
                  type: nt,
                  label: m.short,
                  flightWidthM: m.defaultFlightW,
                  flight2WidthM: m.defaultFlightW,
                  landingWidthM: m.defaultFlightW,
                  wellGapM: m.defaultWellGap,
                  treadMm: m.defaultTreadMm,
                  riserMm: m.defaultRiserMm,
                  landingSteps: nt === 'winder_l' ? 3 : nt === 'winder_u' ? 6 : 0,
                  floorHeightM: nt === 'plinth_steps' ? 0.6 : selected.floorHeightM < 1.5 ? 3.15 : selected.floorHeightM,
                });
              }}
              className="col-span-7 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800"
            >
              {STAIRCASE_CATALOG.map((m) => (
                <option key={m.type} value={m.type}>{m.short} — {m.group}</option>
              ))}
            </select>
            <button
              onClick={handleFitNow}
              disabled={rooms.length === 0}
              className="col-span-5 flex items-center justify-center gap-1 rounded bg-teal-700 px-2 py-1 text-[10.5px] font-bold text-white hover:bg-teal-800 disabled:opacity-40"
              title="Automatically size & orient staircase to fit cleanly inside selected room"
            >
              <Maximize2 className="h-3 w-3" /> Fit Room
            </button>
          </div>

          {/* EXACT FLIGHT STEP COUNTS & LANDING STEP CONTROLS! */}
          <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/55 p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-900">
                Exact Flight & Landing Steps
              </span>
              <button
                onClick={() =>
                  onUpdateStair(selected.id, {
                    useManualSteps: !selected.useManualSteps,
                    flight1Steps: geom.flight1Count,
                    flight2Steps: geom.flight2Count,
                    flight3Steps: geom.midFlightCount,
                    landingSteps: geom.landingStepCount,
                  })
                }
                className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                  selected.useManualSteps
                    ? 'bg-teal-700 text-white'
                    : 'border border-teal-300 bg-white text-teal-800'
                }`}
              >
                {selected.useManualSteps ? 'MANUAL ON' : 'AUTO SPLIT'}
              </button>
            </div>

            <div className="space-y-1.5">
              <StepperRow
                label={hasTwoFlights ? 'Flight 1 Steps' : 'Total Steps'}
                value={geom.flight1Count}
                min={1}
                max={26}
                onChange={(n) => patchSteps({ flight1Steps: n })}
                hint={`Run: ${(geom.flight1Count * (geom.treadMm / 1000)).toFixed(2)}m`}
              />

              {selected.type === 'open_well' && (
                <StepperRow
                  label="Middle Flight Steps"
                  value={geom.midFlightCount}
                  min={1}
                  max={12}
                  onChange={(n) => patchSteps({ flight3Steps: n })}
                  hint={`Middle run: ${(geom.midFlightCount * (geom.treadMm / 1000)).toFixed(2)}m`}
                />
              )}

              {hasTwoFlights && (
                <StepperRow
                  label={selected.type === 'bifurcated' ? 'Upper Wings Steps' : 'Flight 2 Steps'}
                  value={geom.flight2Count}
                  min={1}
                  max={24}
                  onChange={(n) => patchSteps({ flight2Steps: n })}
                  hint={`Run: ${(geom.flight2Count * (geom.treadMm / 1000)).toFixed(2)}m`}
                />
              )}

              {/* Steps ON the Landing (0 = Flat, 1 = Split Riser, 2..4 = Stepped/Winders!) */}
              {hasLanding && (
                <div className="border-t border-teal-200/70 pt-1.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-slate-700">Steps on Landing</span>
                    <span className="font-mono text-[9.5px] font-bold text-teal-800">
                      {geom.landingStepCount === 0
                        ? 'Flat Landing'
                        : geom.landingStepCount === 1
                        ? '1 Split Riser'
                        : `${geom.landingStepCount} Stepped / Winders`}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 font-mono text-[10px]">
                    {([
                      { n: 0, lbl: 'Flat' },
                      { n: 1, lbl: '+1' },
                      { n: 2, lbl: '+2' },
                      { n: 3, lbl: '+3' },
                      { n: 4, lbl: '+4' },
                    ] as const).map((opt) => {
                      const disabled =
                        (selected.type === 'l_shaped' && opt.n > 3) ||
                        (selected.type === 'open_well' && opt.n > 2) ||
                        (selected.type === 'straight' && opt.n > 2) ||
                        (selected.type === 'bifurcated' && opt.n > 0);
                      if (disabled) return null;
                      const active = geom.landingStepCount === opt.n;
                      return (
                        <button
                          key={opt.n}
                          onClick={() => patchSteps({ landingSteps: opt.n })}
                          className={`rounded border py-1 font-bold ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-teal-300'
                              : 'border-teal-200 bg-white text-slate-700 hover:bg-teal-100'
                          }`}
                        >
                          {opt.lbl}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Live Exact Total Step Breakdown */}
            <div className="rounded bg-white px-2 py-1 font-mono text-[10px] font-bold text-slate-800 border border-teal-200/80">
              Total: {geom.totalTreads} Treads · {geom.totalRisers} Risers @ <span className="text-teal-700">{geom.actualRiserMm}mm</span>
            </div>
          </div>

          {/* Live 2D Side-Section Profile Preview */}
          <StaircaseSectionPreview stair={selected} />

          {/* Code & Ergonomics KPI Dashboard */}
          <div className="grid grid-cols-3 gap-1 text-center font-mono text-[10px]">
            <div className={`rounded border p-1.5 ${
              geom.blondelStatus === 'ideal' ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : geom.blondelStatus === 'acceptable' ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}>
              <div className="font-bold">{geom.blondelMm}mm</div>
              <div className="font-sans text-[8.5px]">2R+T (600-640)</div>
            </div>
            <div className={`rounded border p-1.5 ${
              geom.pitchStatus === 'ideal' ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : geom.pitchStatus === 'acceptable' ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}>
              <div className="font-bold">{geom.pitchDeg}°</div>
              <div className="font-sans text-[8.5px]">Pitch (28-37°)</div>
            </div>
            <div className={`rounded border p-1.5 ${
              geom.headroomOk ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}>
              <div className="font-bold">{geom.headroomM}m</div>
              <div className="font-sans text-[8.5px]">Headroom ≥2.1</div>
            </div>
          </div>

          {/* Detailed Dimensions: Landing Width, Flight 1 & 2 Widths, Tread, Floor Height, Well Gap */}
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="text-[9.5px] font-semibold text-slate-500">Flight 1 Width (m)</label>
              <input
                type="number"
                step="0.05"
                min="0.65"
                max="2.4"
                value={selected.flightWidthM}
                onChange={(e) => onUpdateStair(selected.id, { flightWidthM: Math.max(0.65, r2(Number(e.target.value) || 1.0)) })}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-bold"
              />
            </div>

            {hasTwoFlights ? (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">Flight 2 Width (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.65"
                  max="2.4"
                  value={selected.flight2WidthM ?? selected.flightWidthM}
                  onChange={(e) => onUpdateStair(selected.id, { flight2WidthM: Math.max(0.65, r2(Number(e.target.value) || selected.flightWidthM)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-bold"
                />
              </div>
            ) : (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">Floor Height (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.3"
                  max="5.0"
                  value={selected.floorHeightM}
                  onChange={(e) => onUpdateStair(selected.id, { floorHeightM: Math.max(0.3, r2(Number(e.target.value) || 3.15)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-bold"
                />
              </div>
            )}

            {hasLanding && (
              <div>
                <label className="text-[9.5px] font-bold text-teal-800">Landing Width (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.75"
                  max="2.8"
                  value={selected.landingWidthM ?? geom.landingDepthM}
                  onChange={(e) => onUpdateStair(selected.id, { landingWidthM: Math.max(0.75, r2(Number(e.target.value) || 1.05)) })}
                  className="w-full rounded border border-teal-400 bg-teal-50/40 px-2 py-1 font-mono text-[11px] font-bold text-teal-950"
                />
              </div>
            )}

            {hasTwoFlights && (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">Floor Height (m)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.3"
                  max="5.0"
                  value={selected.floorHeightM}
                  onChange={(e) => onUpdateStair(selected.id, { floorHeightM: Math.max(0.3, r2(Number(e.target.value) || 3.15)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-bold"
                />
              </div>
            )}

            <div>
              <label className="text-[9.5px] font-semibold text-slate-500">Tread / Going (mm)</label>
              <input
                type="number"
                step="5"
                min="200"
                max="340"
                value={selected.treadMm}
                onChange={(e) => onUpdateStair(selected.id, { treadMm: Math.max(200, Math.min(340, Number(e.target.value) || 260)) })}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
              />
            </div>

            {!selected.useManualSteps && (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">Target Riser (mm)</label>
                <input
                  type="number"
                  step="5"
                  min="120"
                  max="205"
                  value={selected.riserMm}
                  onChange={(e) => onUpdateStair(selected.id, { riserMm: Math.max(120, Math.min(205, Number(e.target.value) || 175)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
                />
              </div>
            )}

            {['dogleg', 'open_well', 'winder_u', 'spiral', 'curved'].includes(selected.type) && (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">
                  {selected.type === 'spiral' ? 'Center Pole (m)' : selected.type === 'curved' ? 'Inner Radius (m)' : 'Well Gap (m)'}
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="2.2"
                  value={selected.wellGapM}
                  onChange={(e) => onUpdateStair(selected.id, { wellGapM: Math.max(0, r2(Number(e.target.value) || 0)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
                />
              </div>
            )}

            {selected.type === 'straight' && (
              <div>
                <label className="text-[9.5px] font-semibold text-slate-500">Mid-Landing (m)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2.2"
                  value={selected.midLandingM}
                  onChange={(e) => onUpdateStair(selected.id, { midLandingM: Math.max(0, r2(Number(e.target.value) || 0)) })}
                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
                />
              </div>
            )}

            {/* Exact X & Y Placement Coordinates */}
            <div>
              <label className="text-[9.5px] font-semibold text-slate-500">Center X (m)</label>
              <input
                type="number"
                step="0.05"
                value={selected.xM}
                onChange={(e) => onUpdateStair(selected.id, { xM: r2(Number(e.target.value) || 0) })}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[9.5px] font-semibold text-slate-500">Center Y (m)</label>
              <input
                type="number"
                step="0.05"
                value={selected.yM}
                onChange={(e) => onUpdateStair(selected.id, { yM: r2(Number(e.target.value) || 0) })}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[11px]"
              />
            </div>
          </div>

          {/* Orientation: Clockwise / Counter-Clockwise, Rotation, UP / DN */}
          <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-2">
            <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
              <button
                onClick={() => onUpdateStair(selected.id, { turnDirection: selected.turnDirection === 'CW' ? 'CCW' : 'CW' })}
                className={`rounded border py-1 font-bold ${
                  selected.turnDirection === 'CW'
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {selected.turnDirection === 'CW' ? '↻ Clockwise (CW)' : '↺ Counter-CW'}
              </button>
              <button
                onClick={() => onUpdateStair(selected.id, { mode: selected.mode === 'up' ? 'down' : 'up' })}
                className="rounded border border-slate-300 bg-white py-1 font-mono font-bold text-slate-800 hover:bg-slate-100"
              >
                Arrow: {selected.mode === 'up' ? 'UP ↑' : 'DN ↓'}
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1 text-[10px] font-mono">
              <button onClick={() => onUpdateStair(selected.id, { rotationDeg: (selected.rotationDeg + 270) % 360 })} className="flex items-center justify-center rounded border border-slate-300 bg-white py-1 font-bold hover:bg-slate-100">
                <RotateCcw className="h-3 w-3" />90
              </button>
              <button onClick={() => onUpdateStair(selected.id, { rotationDeg: (selected.rotationDeg + 90) % 360 })} className="flex items-center justify-center rounded border border-slate-300 bg-white py-1 font-bold hover:bg-slate-100">
                <RotateCw className="h-3 w-3" />90
              </button>
              <button onClick={() => onUpdateStair(selected.id, { rotationDeg: (selected.rotationDeg + 180) % 360 })} className="rounded border border-slate-300 bg-white py-1 font-bold hover:bg-slate-100">
                180°
              </button>
              <span className="flex items-center justify-center rounded bg-slate-900 font-bold text-teal-300">
                {selected.rotationDeg}°
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px]">
              <label className="flex cursor-pointer items-center gap-1 font-semibold text-slate-600">
                <input type="checkbox" checked={selected.showCutLine} onChange={(e) => onUpdateStair(selected.id, { showCutLine: e.target.checked })} className="accent-teal-700" />
                Cut Line
              </label>
              <label className="flex cursor-pointer items-center gap-1 font-semibold text-slate-600">
                <input type="checkbox" checked={selected.showStepNumbers} onChange={(e) => onUpdateStair(selected.id, { showStepNumbers: e.target.checked })} className="accent-teal-700" />
                Step #
              </label>
              <label className="flex cursor-pointer items-center gap-1 font-semibold text-slate-600">
                <input type="checkbox" checked={selected.showHandrail} onChange={(e) => onUpdateStair(selected.id, { showHandrail: e.target.checked })} className="accent-teal-700" />
                Handrail
              </label>
            </div>
          </div>

          {/* Live Vastu Staircase Evaluation */}
          {site.vastuEnabled && vastu && (
            <div className={`flex items-start gap-1.5 rounded-md border p-2 text-[10.5px] ${
              vastu.status === 'ideal' ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : vastu.status === 'conflict' ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
            }`}>
              {vastu.status === 'ideal' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : vastu.status === 'conflict' ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              ) : (
                <Compass className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              )}
              <span>{vastu.note}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-[11px] text-slate-500">
          Pick any staircase type above to customize exact Flight 1 steps, Flight 2 steps, Landing Width, and Steps on the Landing!
        </div>
      )}
    </div>
  );
};
