import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2,
  Link2,
  PenTool,
  Eraser,
  Layers,
  Grid3X3,
  Wind,
  Sun,
  Camera,
  RotateCcw,
  RotateCw,
  Wand2,
  Sparkles,
  ArrowRight,
  Lock,
  Unlock,
  Paintbrush,
  Undo2,
  Trash2,
  Compass,
} from 'lucide-react';
import {
  CardinalDirection,
  LayoutSnapshot,
  MatrixRelation,
  PositionLock,
  ProjectState,
  RoadSide,
  RoomNode,
  SketchStroke,
  WallSegment,
} from '../types/architecture';
import { ZONE_META } from '../utils/presets';
import { VASTU_RULES } from '../utils/vastuEngine';
import {
  compassAtScreenAngle,
  computeScores,
  DIRECTION_AZIMUTH,
  evaluateRoom,
  getIdealCoord,
  makeMatrixKey,
  normalizeDeg,
  northAngleForFrontDirection,
  rotateNormalizedPoint,
  SECTOR_MAP,
  snapLockedRoomsToCompass,
  trueNorthToSheet,
} from '../utils/vastuEngine';
import { getAreaStatus, getClientTargetSummary, SQFT_PER_SQM } from '../utils/cadCompiler';
import { NorthCompassSVG } from './NorthCompassSVG';

interface BubbleStudioStepProps {
  project: ProjectState;
  setProject: React.Dispatch<React.SetStateAction<ProjectState>>;
  setProjectSilent?: React.Dispatch<React.SetStateAction<ProjectState>>;
  onOptimizeAI: () => void;
  aiLoading: boolean;
  onProceedToMassing: () => void;
  groundOverlayWalls?: WallSegment[];
}

type ToolMode = 'drag' | 'link' | 'pen' | 'marker' | 'eraser';
type PhysicsMode = 'freehand' | 'magnetic' | 'spring';

const CW = 940;
const CH = 620;

export const BubbleStudioStep: React.FC<BubbleStudioStepProps> = ({
  project,
  setProject,
  setProjectSilent,
  onOptimizeAI,
  aiLoading,
  onProceedToMassing,
  groundOverlayWalls = [],
}) => {
  const { site, rooms, matrix, sketches, snapshots } = project;
  const [tool, setTool] = useState<ToolMode>('drag');
  const [physics, setPhysics] = useState<PhysicsMode>('magnetic');
  const [constrained, setConstrained] = useState(true);
  const [rotateWithBubbles, setRotateWithBubbles] = useState(true);
  const [activeLayer, setActiveLayer] = useState<1 | 2 | 3>(1);
  const [onionOpacity, setOnionOpacity] = useState(0.28);
  const [showVastuGrid, setShowVastuGrid] = useState(true);
  const [showWind, setShowWind] = useState(true);
  const [showSun, setShowSun] = useState(true);
  const [penColor, setPenColor] = useState('#0f172a');
  const [markerColor, setMarkerColor] = useState('#facc15');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [linkFromId, setLinkFromId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [activeStroke, setActiveStroke] = useState<SketchStroke | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);

  const northAngle = normalizeDeg(site.northAngle || 0);
  const safeW = site.houseWidthM > 0 ? site.houseWidthM : 10;
  const safeL = site.houseLengthM > 0 ? site.houseLengthM : 12;
  const aspect = Math.max(0.5, Math.min(2.2, safeW / Math.max(1, safeL)));
  const maxBoxW = CW - 230;
  const maxBoxH = CH - 175;
  let boxW = maxBoxW;
  let boxH = boxW / aspect;
  if (boxH > maxBoxH) {
    boxH = maxBoxH;
    boxW = boxH * aspect;
  }
  const boxX = (CW - boxW) / 2;
  const boxY = (CH - boxH) / 2;

  const getR = (sqFt: number) => Math.max(24, Math.min(64, Math.sqrt(sqFt) * 3.2));
  const selectedRoom = rooms.find((r) => r.id === selectedId) || null;
  const scores = computeScores(rooms, site.vastuEnabled, northAngle);
  const areaSummary = useMemo(() => getClientTargetSummary(site, rooms, project.cad), [site, rooms, project.cad]);
  const bubbleStatus = getAreaStatus(areaSummary.programBuiltUpSqFt, areaSummary.clientGfSqFt);

  // Keep any compass-locked rooms accurately anchored to their exact true-compass sector whenever northAngle changes!
  useEffect(() => {
    const needsSnap = rooms.some((r) => {
      if (r.lock === 'FREE') return false;
      const ev = evaluateRoom(r, true, northAngle);
      return ev.sector !== r.lock;
    });
    if (needsSnap) {
      setProjectSilent((prev) => ({
        ...prev,
        rooms: snapLockedRoomsToCompass(prev.rooms, normalizeDeg(prev.site.northAngle || 0)),
      }));
    }
  }, [northAngle, rooms, setProjectSilent]);

  // Rotate whole bubble diagram + North Compass cleanly to ANY angle!
  // Locked rooms ALWAYS re-anchor to their EXACT true-compass sector (SE, SW, NE, etc.) — never drifting!
  const applyOrientation = (nextNorthAngle: number, syncFront?: RoadSide) => {
    const cleanNext = normalizeDeg(nextNorthAngle);
    const delta = cleanNext - northAngle;
    if (delta === 0 && (!syncFront || syncFront === site.frontFacing)) return;

    const rad = (delta * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    setProject((prev) => {
      const movedRooms = rotateWithBubbles
        ? prev.rooms.map((r) => {
            if (r.lock !== 'FREE') return r;
            const rot = rotateNormalizedPoint(r.x, r.y, delta);
            return { ...r, x: rot.x, y: rot.y, vx: 0, vy: 0 };
          })
        : prev.rooms;

      return {
        ...prev,
        site: {
          ...prev.site,
          northAngle: cleanNext,
          ...(syncFront ? { frontFacing: syncFront } : {}),
        },
        // ALWAYS snap locked rooms to exact true-compass coordinates for the new orientation!
        rooms: snapLockedRoomsToCompass(movedRooms, cleanNext),
        sketches: rotateWithBubbles
          ? prev.sketches.map((st) => ({
              ...st,
              points: st.points.map((pt) => {
                const dx = pt.x - CW / 2;
                const dy = pt.y - CH / 2;
                return { x: CW / 2 + dx * cos - dy * sin, y: CH / 2 + dx * sin + dy * cos };
              }),
            }))
          : prev.sketches,
      };
    });
  };

  const setFrontSideDirection = (dir: CardinalDirection) => {
    const roadSync: RoadSide | undefined = ['N', 'E', 'S', 'W'].includes(dir) ? (dir as RoadSide) : undefined;
    applyOrientation(northAngleForFrontDirection(dir), roadSync);
  };

  // Lock a specific bubble to ANY chosen true-compass zone (NW, N, NE, W, CENTER, E, SW, S, SE) or unlock (FREE)
  const lockRoomToSector = (roomId: string, sector: PositionLock) => {
    setProject((prev) => {
      const updated = prev.rooms.map((r) => (r.id === roomId ? { ...r, lock: sector } : r));
      return {
        ...prev,
        rooms: snapLockedRoomsToCompass(updated, normalizeDeg(prev.site.northAngle || 0)),
      };
    });
  };

  const lockAllToVastuRecs = () => {
    setProject((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => {
        const rec = VASTU_RULES[r.category]?.ideal[0] || 'CENTER';
        const info = SECTOR_MAP[rec];
        const pt = trueNorthToSheet(info.x, info.y, northAngle);
        return { ...r, lock: rec, x: pt.x, y: pt.y, vx: 0, vy: 0 };
      }),
    }));
  };

  const unlockAllRooms = () => {
    setProject((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => ({ ...r, lock: 'FREE' })),
    }));
  };

  const toCanvasCoords = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    if (!svg) return { x: CW / 2, y: CH / 2 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: CW / 2, y: CH / 2 };
    const local = pt.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  };

  // Physics loop (magnetic separation + matrix springs)
  useEffect(() => {
    if (physics === 'freehand') return;
    let raf = 0;

    const applyPhysics = setProjectSilent || setProject;
    const step = () => {
      applyPhysics((prev) => {
        const list = prev.rooms.map((r) => ({ ...r, vx: r.vx || 0, vy: r.vy || 0 }));
        let changed = false;

        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i];
            const b = list[j];
            const ax = boxX + a.x * boxW;
            const ay = boxY + a.y * boxH;
            const bx = boxX + b.x * boxW;
            const by = boxY + b.y * boxH;
            const dx = bx - ax;
            const dy = by - ay;
            const dist = Math.hypot(dx, dy) || 0.1;
            const minD = getR(a.targetSqFt) + getR(b.targetSqFt) + 8;
            if (dist < minD) {
              const push = (minD - dist) * 0.08;
              const ux = dx / dist;
              const uy = dy / dist;
              if (a.id !== draggingId && a.lock === 'FREE') {
                a.vx! -= (ux * push) / boxW;
                a.vy! -= (uy * push) / boxH;
                changed = true;
              }
              if (b.id !== draggingId && b.lock === 'FREE') {
                b.vx! += (ux * push) / boxW;
                b.vy! += (uy * push) / boxH;
                changed = true;
              }
            }
          }
        }

        if (physics === 'spring') {
          for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
              const a = list[i];
              const b = list[j];
              const rel = prev.matrix[makeMatrixKey(a.id, b.id)];
              if (!rel) continue;
              const dx = (b.x - a.x) * boxW;
              const dy = (b.y - a.y) * boxH;
              const dist = Math.hypot(dx, dy) || 1;
              const ux = dx / dist;
              const uy = dy / dist;
              const touch = getR(a.targetSqFt) + getR(b.targetSqFt) + 22;

              if (rel === 'S' && dist > touch) {
                const pull = (dist - touch) * 0.012;
                if (a.id !== draggingId && a.lock === 'FREE') {
                  a.vx! += (ux * pull) / boxW;
                  a.vy! += (uy * pull) / boxH;
                }
                if (b.id !== draggingId && b.lock === 'FREE') {
                  b.vx! -= (ux * pull) / boxW;
                  b.vy! -= (uy * pull) / boxH;
                }
              } else if (rel === 'I' && dist < touch + 170) {
                const push = (touch + 170 - dist) * 0.015;
                if (a.id !== draggingId && a.lock === 'FREE') {
                  a.vx! -= (ux * push) / boxW;
                  a.vy! -= (uy * push) / boxH;
                }
                if (b.id !== draggingId && b.lock === 'FREE') {
                  b.vx! += (ux * push) / boxW;
                  b.vy! += (uy * push) / boxH;
                }
              }
            }
          }
        }

        list.forEach((r) => {
          if (r.id === draggingId) {
            r.vx = 0;
            r.vy = 0;
            return;
          }
          r.vx = (r.vx || 0) * 0.74;
          r.vy = (r.vy || 0) * 0.74;
          if (Math.abs(r.vx) > 0.00025 || Math.abs(r.vy) > 0.00025) {
            const minX = constrained ? 0.06 : -0.18;
            const maxX = constrained ? 0.94 : 1.18;
            const minY = constrained ? 0.06 : -0.15;
            const maxY = constrained ? 0.94 : 1.15;
            r.x = Math.min(maxX, Math.max(minX, r.x + r.vx));
            r.y = Math.min(maxY, Math.max(minY, r.y + r.vy));
            changed = true;
          }
        });

        return changed ? { ...prev, rooms: list } : prev;
      });
      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [physics, constrained, draggingId, boxX, boxY, boxW, boxH, setProject, setProjectSilent]);

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'pen' || tool === 'marker') {
      const p = toCanvasCoords(e);
      setActiveStroke({
        id: `sk-${Date.now()}`,
        layer: activeLayer,
        tool,
        color: tool === 'pen' ? penColor : markerColor,
        width: tool === 'pen' ? 2.5 : 18,
        points: [p],
      });
    } else if (tool === 'drag') {
      setSelectedId(null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toCanvasCoords(e);
    if (activeStroke && (tool === 'pen' || tool === 'marker')) {
      setActiveStroke((prev) => (prev ? { ...prev, points: [...prev.points, p] } : null));
      return;
    }
    if (draggingId && tool === 'drag') {
      const minX = constrained ? 0.06 : -0.18;
      const maxX = constrained ? 0.94 : 1.18;
      const minY = constrained ? 0.06 : -0.15;
      const maxY = constrained ? 0.94 : 1.15;
      const nx = Math.min(maxX, Math.max(minX, (p.x - boxX) / boxW));
      const ny = Math.min(maxY, Math.max(minY, (p.y - boxY) / boxH));
      setProject((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) => (r.id === draggingId && r.lock === 'FREE' ? { ...r, x: nx, y: ny, vx: 0, vy: 0 } : r)),
      }));
    }
  };

  const handleCanvasPointerUp = () => {
    if (activeStroke) {
      setProject((prev) => ({ ...prev, sketches: [...prev.sketches, activeStroke] }));
      setActiveStroke(null);
    }
    setDraggingId(null);
  };

  const handleBubbleClick = (e: React.PointerEvent, room: RoomNode) => {
    e.stopPropagation();
    if (tool === 'link') {
      if (!linkFromId) {
        setLinkFromId(room.id);
      } else if (linkFromId === room.id) {
        setLinkFromId(null);
      } else {
        const key = makeMatrixKey(linkFromId, room.id);
        setProject((prev) => {
          const cur: MatrixRelation = prev.matrix[key] || '';
          const next: MatrixRelation = cur === '' ? 'S' : cur === 'S' ? 'W' : cur === 'W' ? 'I' : '';
          const m = { ...prev.matrix };
          if (next === '') delete m[key];
          else m[key] = next;
          return { ...prev, matrix: m };
        });
        setLinkFromId(null);
      }
      return;
    }
    if (tool === 'drag') {
      setSelectedId(room.id);
      setDraggingId(room.id);
    }
  };

  const snapToPrinciples = () => {
    setProject((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => {
        const target = getIdealCoord(r, prev.site.vastuEnabled, prev.site.westBufferEnabled, normalizeDeg(prev.site.northAngle || 0));
        return { ...r, x: r.x + (target.x - r.x) * 0.72, y: r.y + (target.y - r.y) * 0.72, vx: 0, vy: 0 };
      }),
    }));
  };

  const saveSnapshot = () => {
    const snap: LayoutSnapshot = {
      id: `snap-${Date.now()}`,
      label: `Option ${snapshots.length + 1}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      vastuScore: scores.vastuScore,
      climateScore: scores.climateScore,
      rooms: rooms.map((r) => ({ id: r.id, x: r.x, y: r.y, targetSqFt: r.targetSqFt, lock: r.lock, zone: r.zone, name: r.name })),
    };
    setProject((prev) => ({ ...prev, snapshots: [snap, ...prev.snapshots.slice(0, 5)] }));
  };

  const restoreSnapshot = (snap: LayoutSnapshot) => {
    setProject((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => {
        const s = snap.rooms.find((sr) => sr.id === r.id);
        return s ? { ...r, x: s.x, y: s.y, targetSqFt: s.targetSqFt, lock: s.lock, vx: 0, vy: 0 } : r;
      }),
    }));
  };

  // True rotated cardinal bearings for Top / Bottom / Left / Right edges of the sheet!
  const topCompass = compassAtScreenAngle(0, northAngle);
  const rightCompass = compassAtScreenAngle(90, northAngle);
  const bottomCompass = compassAtScreenAngle(180, northAngle);
  const leftCompass = compassAtScreenAngle(270, northAngle);

  const boundaryLabel = (dir: CardinalDirection) => {
    if (dir === 'N' || dir === 'S' || dir === 'E' || dir === 'W') {
      const b = site.boundaries[dir];
      return b && b !== 'None' ? `${dir} (${b})` : dir;
    }
    return dir;
  };

  // Dynamic rotated ENTRY arrow pointing from `site.frontFacing` edge into the house center!
  const entryScreenAzimuth = normalizeDeg(DIRECTION_AZIMUTH[site.frontFacing] + northAngle);
  const entryRad = ((entryScreenAzimuth - 90) * Math.PI) / 180;
  const rxEdge = boxW / 2 + 42;
  const ryEdge = boxH / 2 + 38;
  const entryX = CW / 2 + Math.cos(entryRad) * rxEdge;
  const entryY = CH / 2 + Math.sin(entryRad) * ryEdge;
  const entryArrowAngle = (Math.atan2(CH / 2 - entryY, CW / 2 - entryX) * 180) / Math.PI;

  // Dynamic rotated West Sun Heat Zone & Morning East Sun & Wind vectors!
  const westScreenAzimuth = normalizeDeg(270 + northAngle);
  const westRad = ((westScreenAzimuth - 90) * Math.PI) / 180;
  const eastRad = (((normalizeDeg(90 + northAngle) - 90) * Math.PI) / 180);
  const windAz = normalizeDeg(DIRECTION_AZIMUTH[site.windDirection] + northAngle);
  const windRad = ((windAz - 90) * Math.PI) / 180;

  return (
    <div className="mx-auto grid max-w-[1800px] grid-cols-1 gap-3.5 p-3.5 lg:grid-cols-12">
      {/* Main Interactive Bubble & Orientation Board */}
      <div className="flex flex-col rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-9">
        {/* DEDICATED PLAN ROTATION & FRONT-DIRECTION STUDIO BAR */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-900 px-3 py-2 text-white">
          <div className="flex flex-wrap items-center gap-1.5">
            <Compass className="h-4 w-4 text-teal-400" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">Front Side (Bottom):</span>
            {(['N', 'S', 'E', 'W'] as CardinalDirection[]).map((dir) => {
              const isFront = bottomCompass.dir === dir && bottomCompass.bearingDeg % 90 === 0;
              return (
                <button
                  key={dir}
                  onClick={() => setFrontSideDirection(dir)}
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold transition-all ${
                    isFront ? 'bg-teal-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  {dir} Front
                </button>
              );
            })}
            <button
              onClick={() => setFrontSideDirection(site.frontFacing)}
              className="rounded border border-teal-500/60 bg-teal-950/60 px-2 py-0.5 text-[11px] font-semibold text-teal-300 hover:bg-teal-900"
              title={`Rotate plan so your site entry (${site.frontFacing}) sits at the front bottom`}
            >
              Road ({site.frontFacing}) Front
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button onClick={() => applyOrientation(northAngle - 90)} className="flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono hover:bg-slate-700" title="Rotate 90° CCW">
              <RotateCcw className="h-3 w-3" /> 90°
            </button>
            <button onClick={() => applyOrientation(northAngle - 15)} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono hover:bg-slate-700">-15°</button>
            <input
              type="range"
              min="0"
              max="359"
              step="5"
              value={northAngle}
              onChange={(e) => applyOrientation(Number(e.target.value))}
              className="w-20 accent-teal-400"
              title="Rotate plan & North compass to any bearing (0°–359°)"
            />
            <span className="w-11 text-center font-mono text-[10px] font-bold text-teal-300">N {northAngle}°</span>
            <button onClick={() => applyOrientation(northAngle + 15)} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono hover:bg-slate-700">+15°</button>
            <button onClick={() => applyOrientation(northAngle + 90)} className="flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono hover:bg-slate-700" title="Rotate 90° CW">
              <RotateCw className="h-3 w-3" /> 90°
            </button>
            <label className="ml-1 flex cursor-pointer items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300" title="When ON, rotating rotates all bubbles together with North">
              <input type="checkbox" checked={rotateWithBubbles} onChange={(e) => setRotateWithBubbles(e.target.checked)} className="accent-teal-400" />
              Rotate Bubbles
            </label>
          </div>
        </div>

        {/* Drawing & Physics Toolbar */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'drag', icon: MousePointer2, label: 'Move' },
              { id: 'link', icon: Link2, label: 'Link' },
              { id: 'pen', icon: PenTool, label: 'Pen' },
              { id: 'marker', icon: Paintbrush, label: 'Marker' },
              { id: 'eraser', icon: Eraser, label: 'Erase' },
            ] as const).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => { setTool(t.id); setLinkFromId(null); }}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
                    tool === t.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}

            {(tool === 'pen' || tool === 'marker') && (
              <div className="ml-1 flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5">
                {(tool === 'pen' ? ['#0f172a', '#dc2626', '#0284c7', '#0f766e'] : ['#facc15', '#34d399', '#38bdf8', '#c084fc']).map((c) => (
                  <button
                    key={c}
                    onClick={() => (tool === 'pen' ? setPenColor(c) : setMarkerColor(c))}
                    className={`h-3.5 w-3.5 rounded-full border ${
                      (tool === 'pen' ? penColor : markerColor) === c ? 'scale-110 border-slate-900' : 'border-white'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <button onClick={() => setProject((p) => ({ ...p, sketches: p.sketches.slice(0, -1) }))} className="ml-1 text-slate-500 hover:text-slate-900" title="Undo stroke">
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button onClick={() => setProject((p) => ({ ...p, sketches: p.sketches.filter((s) => s.layer !== activeLayer) }))} className="text-rose-500 hover:text-rose-700" title="Clear Layer">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(['freehand', 'magnetic', 'spring'] as PhysicsMode[]).map((pm) => (
              <button
                key={pm}
                onClick={() => setPhysics(pm)}
                className={`rounded border px-2 py-0.5 font-semibold capitalize ${
                  physics === pm ? 'border-teal-600 bg-teal-50 text-teal-900' : 'border-slate-200 text-slate-500'
                }`}
              >
                {pm}
              </button>
            ))}

            <button onClick={() => setShowVastuGrid((v) => !v)} className={`flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${showVastuGrid ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-400'}`}>
              <Grid3X3 className="h-3 w-3" /> 3×3
            </button>
            <button onClick={() => setShowWind((v) => !v)} className={`flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${showWind ? 'border-sky-400 bg-sky-50 text-sky-900' : 'border-slate-200 text-slate-400'}`}>
              <Wind className="h-3 w-3" /> Wind
            </button>
            <button onClick={() => setShowSun((v) => !v)} className={`flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${showSun ? 'border-orange-400 bg-orange-50 text-orange-900' : 'border-slate-200 text-slate-400'}`}>
              <Sun className="h-3 w-3" /> Sun
            </button>

            <button onClick={() => setConstrained((v) => !v)} className={`rounded border px-2 py-0.5 font-semibold ${constrained ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-600'}`}>
              {constrained ? 'Inside Plot' : 'Free'}
            </button>

            <div className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
              <Layers className="h-3 w-3 text-slate-400" />
              {([1, 2, 3] as const).map((ly) => (
                <button key={ly} onClick={() => setActiveLayer(ly)} className={`rounded px-1 font-mono text-[10px] font-bold ${activeLayer === ly ? 'bg-slate-800 text-white' : 'text-slate-500'}`}>
                  L{ly}
                </button>
              ))}
              <input type="range" min="0" max="0.7" step="0.05" value={onionOpacity} onChange={(e) => setOnionOpacity(Number(e.target.value))} className="w-10 accent-slate-700" title="Trace layer opacity" />
            </div>

            <button onClick={saveSnapshot} className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50">
              <Camera className="h-3 w-3" /> Snap
            </button>
          </div>
        </div>

        {/* SVG Bubble Drafting Board */}
        <div className="cad-canvas-bg relative flex-1 overflow-hidden rounded-md border border-slate-200">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${CW} ${CH}`}
            className={`h-full min-h-[520px] w-full select-none touch-none ${
              tool === 'pen' || tool === 'marker' ? 'cursor-crosshair' : tool === 'link' ? 'cursor-pointer' : 'cursor-default'
            }`}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerLeave={handleCanvasPointerUp}
          >
            <defs>
              <marker id="flowArr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155" />
              </marker>
              <marker id="windArr2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
              </marker>
            </defs>

            {/* True Dynamically Rotated Edge Labels */}
            <text x={CW / 2} y="22" textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              REAR / {boundaryLabel(topCompass.dir)} ({topCompass.bearingDeg}°)
            </text>
            <text x={CW / 2} y={CH - 11} textAnchor="middle" fill="#0f766e" fontSize="10.5" fontWeight="800" fontFamily="monospace">
              FRONT / {boundaryLabel(bottomCompass.dir)} ({bottomCompass.bearingDeg}°)
            </text>
            <text x="16" y={CH / 2} textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="700" fontFamily="monospace" transform={`rotate(-90, 16, ${CH / 2})`}>
              {boundaryLabel(leftCompass.dir)} ({leftCompass.bearingDeg}°)
            </text>
            <text x={CW - 16} y={CH / 2} textAnchor="middle" fill="#334155" fontSize="10.5" fontWeight="700" fontFamily="monospace" transform={`rotate(90, ${CW - 16}, ${CH / 2})`}>
              {boundaryLabel(rightCompass.dir)} ({rightCompass.bearingDeg}°)
            </text>

            {/* Precision Synced Architectural North Compass Rose */}
            <NorthCompassSVG northAngle={northAngle} x={CW - 72} y={66} radius={24} ink="#0f172a" bg="#ffffff" accent="#0f766e" showDegree />

            {/* True Rotated Sun Exposure (PM West Heat + AM East Sun) */}
            {showSun && (
              <g opacity="0.88" className="pointer-events-none">
                <g transform={`translate(${CW / 2 + Math.cos(westRad) * (boxW / 2 + 24)}, ${CH / 2 + Math.sin(westRad) * (boxH / 2 + 24)})`}>
                  <circle r="13" fill="rgba(249,115,22,0.22)" stroke="#ea580c" strokeWidth="1.3" />
                  <text y="3" textAnchor="middle" fill="#c2410c" fontSize="7.5" fontWeight="800" fontFamily="monospace">PM W</text>
                </g>
                <g transform={`translate(${CW / 2 + Math.cos(eastRad) * (boxW / 2 + 24)}, ${CH / 2 + Math.sin(eastRad) * (boxH / 2 + 24)})`}>
                  <circle r="11" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.2" />
                  <text y="3" textAnchor="middle" fill="#854d0e" fontSize="7" fontWeight="800" fontFamily="monospace">AM E</text>
                </g>
              </g>
            )}

            {/* True Rotated Prevailing Wind Vector */}
            {showWind && (
              <g className="animate-wind pointer-events-none" stroke="#0284c7" strokeWidth="1.6" strokeDasharray="8 6" opacity="0.4">
                <line
                  x1={CW / 2 + Math.cos(windRad) * 280}
                  y1={CH / 2 + Math.sin(windRad) * 230}
                  x2={CW / 2 - Math.cos(windRad) * 280}
                  y2={CH / 2 - Math.sin(windRad) * 230}
                  markerEnd="url(#windArr2)"
                />
              </g>
            )}

            {/* House Envelope */}
            <rect
              x={boxX}
              y={boxY}
              width={boxW}
              height={boxH}
              fill="#ffffff"
              fillOpacity="0.94"
              stroke={constrained ? '#0f172a' : '#94a3b8'}
              strokeWidth={constrained ? 1.8 : 1.2}
              strokeDasharray={constrained ? undefined : '6 5'}
            />
            <text x={boxX + 6} y={boxY - 7} fill="#0f766e" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              ENVELOPE: {safeW}m × {safeL}m (~{areaSummary.footprintSqFt.toLocaleString()} sf){areaSummary.clientGfSqFt > 0 ? ` · TARGET ~${areaSummary.clientGfSqFt.toLocaleString()} sf` : ''}
            </text>

            {/* Ground Floor Structural Wall Underlay (when designing First Floor!) */}
            {groundOverlayWalls.length > 0 && (
              <g opacity="0.24" stroke="#475569" strokeWidth="2.5" strokeDasharray="4 3" className="pointer-events-none">
                {groundOverlayWalls.map((w) => (
                  <line
                    key={`gf-${w.id}`}
                    x1={boxX + (w.x1 / safeW) * boxW}
                    y1={boxY + (w.y1 / safeL) * boxH}
                    x2={boxX + (w.x2 / safeW) * boxW}
                    y2={boxY + (w.y2 / safeL) * boxH}
                  />
                ))}
              </g>
            )}

            {/* True Rotated Red Entry Arrow */}
            <g transform={`translate(${entryX}, ${entryY})`} className="pointer-events-none">
              <g transform={`rotate(${entryArrowAngle})`}>
                <line x1="-14" y1="0" x2="10" y2="0" stroke="#dc2626" strokeWidth="3" />
                <polygon points="10,-5 20,0 10,5" fill="#dc2626" />
              </g>
              <text y="-12" textAnchor="middle" fill="#dc2626" fontSize="8.5" fontWeight="800" fontFamily="monospace">
                ENTRY ({site.frontFacing})
              </text>
            </g>

            {/* True Rotated 3×3 Vastu Mandala Markers */}
            {showVastuGrid && (
              <g opacity="0.65" className="pointer-events-none">
                <line x1={boxX + boxW / 3} y1={boxY} x2={boxX + boxW / 3} y2={boxY + boxH} stroke="#cbd5e1" strokeDasharray="4 4" />
                <line x1={boxX + (boxW * 2) / 3} y1={boxY} x2={boxX + (boxW * 2) / 3} y2={boxY + boxH} stroke="#cbd5e1" strokeDasharray="4 4" />
                <line x1={boxX} y1={boxY + boxH / 3} x2={boxX + boxW} y2={boxY + boxH / 3} stroke="#cbd5e1" strokeDasharray="4 4" />
                <line x1={boxX} y1={boxY + (boxH * 2) / 3} x2={boxX + boxW} y2={boxY + (boxH * 2) / 3} stroke="#cbd5e1" strokeDasharray="4 4" />
                {(['NW', 'N', 'NE', 'W', 'CENTER', 'E', 'SW', 'S', 'SE'] as const).map((sec) => {
                  const s = SECTOR_MAP[sec];
                  const pt = trueNorthToSheet(s.x, s.y, northAngle);
                  return (
                    <g key={sec} transform={`translate(${boxX + pt.x * boxW}, ${boxY + pt.y * boxH})`}>
                      <text textAnchor="middle" fill="#64748b" fontSize="9.5" fontWeight="800" fontFamily="monospace">{sec}</text>
                      {site.vastuEnabled && <text y="11" textAnchor="middle" fill="#b45309" opacity="0.65" fontSize="7.8" fontWeight="600">{s.sanskrit}</text>}
                    </g>
                  );
                })}
              </g>
            )}

            {/* Tracing Sketches */}
            {sketches.map((st) => {
              if (st.points.length < 2) return null;
              const d = st.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
              const isCurrent = st.layer === activeLayer;
              return (
                <path
                  key={st.id}
                  d={d}
                  fill="none"
                  stroke={st.color}
                  strokeWidth={st.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={st.tool === 'marker' ? (isCurrent ? 0.35 : onionOpacity * 0.45) : isCurrent ? 0.9 : onionOpacity}
                  className={tool === 'eraser' ? 'cursor-pointer hover:opacity-30' : 'pointer-events-none'}
                  onClick={() => {
                    if (tool === 'eraser') setProject((p) => ({ ...p, sketches: p.sketches.filter((x) => x.id !== st.id) }));
                  }}
                />
              );
            })}
            {activeStroke && activeStroke.points.length > 1 && (
              <path
                d={activeStroke.points.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')}
                fill="none"
                stroke={activeStroke.color}
                strokeWidth={activeStroke.width}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={activeStroke.tool === 'marker' ? 0.35 : 0.9}
              />
            )}

            {/* Adjacency Flow Arrows */}
            {rooms.map((a, i) =>
              rooms.slice(i + 1).map((b) => {
                const rel = matrix[makeMatrixKey(a.id, b.id)];
                if (!rel) return null;
                const ax = boxX + a.x * boxW;
                const ay = boxY + a.y * boxH;
                const bx = boxX + b.x * boxW;
                const by = boxY + b.y * boxH;
                const dist = Math.hypot(bx - ax, by - ay) || 1;
                const rA = getR(a.targetSqFt);
                const rB = getR(b.targetSqFt);
                if (dist <= rA + rB + 8) return null;
                const ux = (bx - ax) / dist;
                const uy = (by - ay) / dist;
                return (
                  <line
                    key={`${a.id}-${b.id}`}
                    x1={ax + ux * rA}
                    y1={ay + uy * rA}
                    x2={bx - ux * (rB + 6)}
                    y2={by - uy * (rB + 6)}
                    stroke={rel === 'S' ? '#0f766e' : rel === 'W' ? '#d97706' : '#dc2626'}
                    strokeWidth={rel === 'S' ? 2.4 : 1.5}
                    strokeDasharray={rel === 'S' ? undefined : rel === 'W' ? '5 4' : '2 4'}
                    markerEnd={rel === 'S' ? 'url(#flowArr)' : undefined}
                    opacity={0.85}
                    className="pointer-events-none"
                  />
                );
              })
            )}

            {rooms.length === 0 && (
              <g className="pointer-events-none">
                <text x={CW / 2} y={CH / 2 - 6} textAnchor="middle" fill="#334155" fontSize="13.5" fontWeight="700">
                  No rooms defined yet
                </text>
                <text x={CW / 2} y={CH / 2 + 13} textAnchor="middle" fill="#64748b" fontSize="10.5">
                  Return to Stage 01 (Site & Program) to enter your plot size and add spaces.
                </text>
              </g>
            )}

            {/* Draggable Bubbles */}
            {rooms.map((r) => {
              const cx = boxX + r.x * boxW;
              const cy = boxY + r.y * boxH;
              const rad = getR(r.targetSqFt);
              const zm = ZONE_META[r.zone];
              const isSel = selectedId === r.id;
              const isLinkSrc = linkFromId === r.id;
              const ev = evaluateRoom(r, site.vastuEnabled, northAngle);

              return (
                <g
                  key={r.id}
                  transform={`translate(${cx}, ${cy})`}
                  onPointerDown={(e) => handleBubbleClick(e, r)}
                  className={tool === 'drag' ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
                >
                  {(isSel || isLinkSrc) && (
                    <circle r={rad + 5} fill="none" stroke={isLinkSrc ? '#0f766e' : '#0f172a'} strokeWidth="1.8" strokeDasharray="4 3" />
                  )}
                  <circle
                    r={rad}
                    fill={zm.bubbleFill}
                    stroke={r.isMainEntrance ? '#dc2626' : r.needsWindow ? '#0284c7' : zm.bubbleStroke}
                    strokeWidth={r.isMainEntrance || r.needsWindow ? 2.5 : 1.7}
                    fillOpacity="0.93"
                  />
                  <circle
                    cx={rad * 0.68}
                    cy={-rad * 0.68}
                    r="5"
                    fill={ev.status === 'ideal' ? '#059669' : ev.status === 'conflict' ? '#dc2626' : '#d97706'}
                    stroke="#ffffff"
                    strokeWidth="1.4"
                  />
                  <text y="-3" textAnchor="middle" fill="#0f172a" fontSize={rad < 32 ? '9' : '10.5'} fontWeight="700" className="pointer-events-none">
                    {r.name.length > 13 ? `${r.name.slice(0, 12)}…` : r.name}
                  </text>
                  <text y="10" textAnchor="middle" fill="#475569" fontSize="8.8" fontFamily="monospace" fontWeight="600" className="pointer-events-none">
                    {r.targetSqFt} sf · {r.lock !== 'FREE' ? `🔒${r.lock}` : ev.sector}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-teal-700">→ Strong</span>
            <span className="font-semibold text-amber-600">┄ Weak</span>
            <span className="font-semibold text-rose-600">··· Isolate</span>
            <span className="font-semibold text-sky-700">○ Exterior Window</span>
            <span className="font-semibold text-rose-600">○ Main Entry</span>
          </div>
          {tool === 'link' && (
            <span className="rounded bg-teal-50 px-2 py-0.5 font-semibold text-teal-800 border border-teal-200">
              {linkFromId ? 'Click second bubble to cycle S / W / I link' : 'Click first bubble to link'}
            </span>
          )}
        </div>
      </div>

      {/* Right Studio Inspector */}
      <div className="flex flex-col gap-3 lg:col-span-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{site.vastuEnabled ? 'Vastu Fit' : 'Vastu (OFF)'}</div>
            <div className="mt-0.5 font-mono text-xl font-bold text-amber-700">{scores.vastuScore}%</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Climate Fit</div>
            <div className="mt-0.5 font-mono text-xl font-bold text-teal-700">{scores.climateScore}%</div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Area Budget</span>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${bubbleStatus.badgeClass}`}>
              {bubbleStatus.label}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 text-center font-mono text-[11px]">
            <div className="rounded bg-slate-50 p-1.5">
              <div className="font-bold text-slate-900">{areaSummary.programNetSqFt.toLocaleString()}</div>
              <div className="font-sans text-[9px] text-slate-500">Net sf</div>
            </div>
            <div className="rounded bg-teal-50 p-1.5">
              <div className="font-bold text-teal-800">~{areaSummary.programBuiltUpSqFt.toLocaleString()}</div>
              <div className="font-sans text-[9px] text-teal-700">Est. Built</div>
            </div>
            <div className="rounded bg-sky-50 p-1.5">
              <div className="font-bold text-sky-800">{areaSummary.clientGfSqFt ? `~${areaSummary.clientGfSqFt.toLocaleString()}` : '—'}</div>
              <div className="font-sans text-[9px] text-sky-700">Target sf</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button onClick={snapToPrinciples} className="flex items-center justify-center gap-1 rounded-md border border-slate-300 bg-white py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50">
            <Wand2 className="h-3.5 w-3.5 text-amber-600" /> Auto-Snap
          </button>
          <button onClick={onOptimizeAI} disabled={aiLoading} className="flex items-center justify-center gap-1 rounded-md bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
            <Sparkles className="h-3.5 w-3.5 text-teal-400" /> {aiLoading ? 'Solving...' : 'Groq AI'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
          <button
            onClick={lockAllToVastuRecs}
            disabled={!site.vastuEnabled || rooms.length === 0}
            className="rounded border border-amber-300 bg-amber-50 py-1 font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
            title="Optional: lock every room to its recommended Vastu sector"
          >
            Lock All Vastu Recs
          </button>
          <button
            onClick={unlockAllRooms}
            disabled={rooms.length === 0}
            className="rounded border border-slate-200 bg-white py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            Unlock All Zones
          </button>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bubble Inspector</h3>
            {selectedRoom && (
              <button
                onClick={() =>
                  setProject((p) => ({
                    ...p,
                    rooms: snapLockedRoomsToCompass(p.rooms.map((r) => (r.id === selectedRoom.id ? { ...r, lock: r.lock === 'FREE' ? 'CENTER' : 'FREE' } : r)), normalizeDeg(p.site.northAngle || 0)),
                  }))
                }
                className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-700"
              >
                {selectedRoom.lock !== 'FREE' ? <Lock className="h-3 w-3 text-amber-600" /> : <Unlock className="h-3 w-3" />}
                {selectedRoom.lock}
              </button>
            )}
          </div>
          {selectedRoom ? (
            <div className="space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">{selectedRoom.name}</div>
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                  <span>Target Area</span>
                  <span className="font-mono font-bold text-slate-900">
                    {selectedRoom.targetSqFt} sf ({(selectedRoom.targetSqFt / SQFT_PER_SQM).toFixed(1)}m²)
                  </span>
                </div>
                <input
                  type="range"
                  min="30"
                  max="380"
                  step="5"
                  value={selectedRoom.targetSqFt}
                  onChange={(e) =>
                    setProject((p) => ({
                      ...p,
                      rooms: p.rooms.map((r) => (r.id === selectedRoom.id ? { ...r, targetSqFt: Number(e.target.value) } : r)),
                    }))
                  }
                  className="w-full accent-teal-700"
                />
              </div>
              {/* Vastu Recommendation (Advisory — Click to Lock ONLY if desired) */}
              {site.vastuEnabled && (() => {
                const rule = VASTU_RULES[selectedRoom.category];
                const primaryRec = rule?.ideal[0];
                if (!primaryRec) return null;
                return (
                  <div className="flex items-center justify-between gap-2 rounded border border-amber-200 bg-amber-50/80 px-2 py-1.5 text-[11px]">
                    <div>
                      <div className="font-bold text-amber-900">Vastu Rec: {rule.ideal.join(' / ')}</div>
                      <div className="text-[10px] text-amber-800/80">Advisory only — lock if desired</div>
                    </div>
                    <button
                      onClick={() => lockRoomToSector(selectedRoom.id, primaryRec)}
                      className="shrink-0 rounded bg-amber-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-700"
                    >
                      Lock {primaryRec}
                    </button>
                  </div>
                );
              })()}

              {/* Interactive 3×3 Compass Zone Lock Grid */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-500">
                  <span>Lock Room to Zone</span>
                  <button
                    onClick={() => lockRoomToSector(selectedRoom.id, 'FREE')}
                    className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                      selectedRoom.lock === 'FREE' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {selectedRoom.lock === 'FREE' ? '✓ Free' : 'Unlock'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1 font-mono text-[10px]">
                  {(['NW', 'N', 'NE', 'W', 'CENTER', 'E', 'SW', 'S', 'SE'] as Exclude<PositionLock, 'FREE'>[]).map((sec) => {
                    const isLockedHere = selectedRoom.lock === sec;
                    const isVastuRec = site.vastuEnabled && VASTU_RULES[selectedRoom.category]?.ideal.includes(sec);
                    return (
                      <button
                        key={sec}
                        onClick={() => lockRoomToSector(selectedRoom.id, isLockedHere ? 'FREE' : sec)}
                        className={`rounded border py-1 font-bold transition-all ${
                          isLockedHere
                            ? 'border-slate-900 bg-slate-900 text-teal-300'
                            : isVastuRec
                            ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                        title={isVastuRec ? `${sec} (Vastu Recommended — click to lock)` : `Click to lock ${selectedRoom.name} to ${sec}`}
                      >
                        {sec === 'CENTER' ? 'C' : sec}{isVastuRec && !isLockedHere ? '★' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
              {(() => {
                const ev = evaluateRoom(selectedRoom, site.vastuEnabled, northAngle);
                return (
                  <div className={`rounded border p-2 text-[11px] ${
                    ev.status === 'ideal' ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : ev.status === 'conflict' ? 'border-rose-200 bg-rose-50 text-rose-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}>
                    <strong>True {ev.sector}:</strong> {ev.note}
                  </div>
                );
              })()}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Select a bubble to adjust its area or compass lock. Use the top black bar to rotate the plan so North, South, East, West, or any bearing faces front.
            </p>
          )}
        </div>

        <div className="flex-1 rounded-lg border border-slate-200 bg-white p-3.5">
          <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">Snapshots ({snapshots.length})</h3>
          {snapshots.length ? (
            <div className="max-h-[140px] space-y-1.5 overflow-y-auto">
              {snapshots.map((sn) => (
                <button
                  key={sn.id}
                  onClick={() => restoreSnapshot(sn)}
                  className="flex w-full items-center justify-between rounded border border-slate-200 px-2.5 py-1.5 text-left text-xs hover:bg-slate-50"
                >
                  <div>
                    <div className="font-semibold text-slate-800">{sn.label}</div>
                    <div className="font-mono text-[10px] text-slate-400">{sn.timestamp} · V{sn.vastuScore}% C{sn.climateScore}%</div>
                  </div>
                  <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">Save layout options before trying alternate orientations.</p>
          )}
        </div>

        {/* PRIMARY NEXT CTA -> NEW STAGE 03: PROPORTIONAL RECTANGULAR MASSING! */}
        <button
          onClick={onProceedToMassing}
          disabled={rooms.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-xs font-bold text-white shadow-sm transition-all hover:bg-slate-800 disabled:opacity-40"
        >
          Stage 03: Shape & Size Rectangles <ArrowRight className="h-4 w-4 text-teal-400" />
        </button>
      </div>
    </div>
  );
};
