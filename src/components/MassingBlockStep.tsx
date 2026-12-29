import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AlignHorizontalJustifyStart,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  RotateCw,
  Undo2,
  Redo2,
  Wand2,
  RefreshCw,
  Link2,
  Maximize2,
  ZoomIn,
  ZoomOut,
  Building2,
  Crosshair,
  Plus,
  Droplets,
  Shapes,
  PenTool,
} from 'lucide-react';
import {
  FloorDesignData,
  MassingBlock,
  ProjectState,
  RoomCategory,
  RoomNode,
  RoomShapeKind,
  RoomZone,
  SizePreset,
  WallSegment,
} from '../types/architecture';
import { ZONE_META } from '../utils/presets';
import {
  alignMassingEdgesFlush,
  analyzeBlockAgainstGround,
  autoFitMassingToGroundWalls,
  bubbleCenterM,
  bubbleRadiusM,
  extractGroundFloorRefs,
  fitBlockToGroundRoom,
  fmtDim,
  generateMassingFromBubbles,
  getAreaStatus,
  getClientTargetSummary,
  getShapeAreaSqFt,
  getShapeAreaSqM,
  getShapePolygon,
  GroundRoomRef,
  isExcludedVoidRoom,
  makePresetPolygon,
  normalizeBlockFromPolygon,
  polygonCentroid,
  polygonsOverlap,
  relaxMassingOverlaps,
  rotatePolygon90,
  round2,
  scalePolygonToBox,
  snapValue,
  SQFT_PER_SQM,
  translatePolygon,
  WALL_ALLOWANCE_FACTOR,
} from '../utils/cadCompiler';
import { compassAtScreenAngle, evaluateRoom, makeMatrixKey, normalizeDeg } from '../utils/vastuEngine';
import { NorthCompassSVG } from './NorthCompassSVG';

interface MassingBlockStepProps {
  project: ProjectState;
  setProject: React.Dispatch<React.SetStateAction<ProjectState>>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBackToBubbles: () => void;
  onGenerateGridFromMassing: () => void;
  onNotify?: (msg: string) => void;
  groundOverlayWalls?: WallSegment[];
  groundFloorData?: FloorDesignData;
}

type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

interface AlignGuide {
  axis: 'x' | 'y';
  posM: number;
  isGroundWall?: boolean;
}

const SHAPE_PRESET_BTNS: { kind: RoomShapeKind; label: string }[] = [
  { kind: 'rect', label: 'Rect' },
  { kind: 'l_ne', label: 'L-NE' },
  { kind: 'l_nw', label: 'L-NW' },
  { kind: 'l_se', label: 'L-SE' },
  { kind: 'l_sw', label: 'L-SW' },
  { kind: 'u_shape', label: 'U-Shape' },
  { kind: 't_shape', label: 'T-Shape' },
  { kind: 'chamfer', label: 'Chamfer' },
  { kind: 'circle', label: 'Circle' },
  { kind: 'semicircle', label: 'Arch Bay' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'trapezoid', label: 'Inclined' },
  { kind: 'octagon', label: 'Octagon' },
];

const QUICK_FF_SPACES: { label: string; category: RoomCategory; zone: RoomZone }[] = [
  { label: 'Bedroom', category: 'bedroom', zone: 'private' },
  { label: 'Master Bed', category: 'master_bedroom', zone: 'private' },
  { label: 'Upper Living', category: 'family_living', zone: 'semi-public' },
  { label: 'Balcony', category: 'balcony', zone: 'public' },
  { label: 'Toilet', category: 'toilet', zone: 'service' },
  { label: 'Study', category: 'study', zone: 'private' },
];

export const MassingBlockStep: React.FC<MassingBlockStepProps> = ({
  project,
  setProject,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBackToBubbles,
  onGenerateGridFromMassing,
  onNotify,
  groundOverlayWalls = [],
  groundFloorData,
}) => {
  const { site, rooms, matrix, massing } = project;
  const visibleMassing = useMemo(() => {
    const hiddenRoomIds = new Set(rooms.filter((r) => r.hidden).map((r) => r.id));
    return massing.filter((b) => !b.hidden && !hiddenRoomIds.has(b.roomId));
  }, [massing, rooms]);
  const hiddenMassing = useMemo(() => {
    const hiddenRoomIds = new Set(rooms.filter((r) => r.hidden).map((r) => r.id));
    return massing.filter((b) => b.hidden || hiddenRoomIds.has(b.roomId));
  }, [massing, rooms]);
  const isFirstFloor = project.activeFloor === 'first';

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [vertexEditMode, setVertexEditMode] = useState<boolean>(false);
  const [drawPolyRoomId, setDrawPolyRoomId] = useState<string | null>(null);
  const [draftPolyPts, setDraftPolyPts] = useState<[number, number][]>([]);
  const [cursorPt, setCursorPt] = useState<[number, number] | null>(null);
  const [snapStep, setSnapStep] = useState<number>(0.15);
  const [unit, setUnit] = useState<'m' | 'ft'>('m');
  const [showBubbles, setShowBubbles] = useState(!isFirstFloor);
  const [bubbleOpacity, setBubbleOpacity] = useState(0.26);
  const [showGroundRef, setShowGroundRef] = useState(true);
  const [groundOpacity, setGroundOpacity] = useState(0.75);
  const [snapToGroundWalls, setSnapToGroundWalls] = useState(true);
  const [showAdjacency, setShowAdjacency] = useState(true);
  const [zoom, setZoom] = useState(1);



  const [guides, setGuides] = useState<AlignGuide[]>([]);
  const [dragOp, setDragOp] = useState<
    | { kind: 'move'; roomId: string; offsetX: number; offsetY: number }
    | { kind: 'resize'; roomId: string; handle: ResizeHandle; orig: MassingBlock }
    | { kind: 'vertex'; roomId: string; vertexIdx: number }
    | null
  >(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const houseW = Math.max(4.5, round2(site.houseWidthM || 10));
  const houseH = Math.max(4.5, round2(site.houseLengthM || 12));
  const northAngle = normalizeDeg(site.northAngle || 0);
  const pxPerM = 48;

  // Ground Floor structural wall lines & exact room shells (active for First Floor!)
  const gfRefs = useMemo(
    () => (isFirstFloor ? extractGroundFloorRefs(groundFloorData) : extractGroundFloorRefs(undefined)),
    [isFirstFloor, groundFloorData]
  );
  const hasGroundRefs = isFirstFloor && (gfRefs.rooms.length > 0 || gfRefs.wallLinesX.length > 0);

  // Non-passive wheel zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        setZoom((z) => Math.max(0.55, Math.min(2.6, Math.round(z * factor * 100) / 100)));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const commitMassing = useCallback(
    (updater: (prev: MassingBlock[]) => MassingBlock[]) => {
      setProject((prev) => ({ ...prev, massing: updater(prev.massing) }));
    },
    [setProject]
  );

  const toggleHideRoom = useCallback(
    (roomId: string, hide: boolean) => {
      setProject((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) => (r.id === roomId ? { ...r, hidden: hide } : r)),
        massing: prev.massing.map((b) => (b.roomId === roomId ? { ...b, hidden: hide } : b)),
      }));
      if (hide && selectedId === roomId) setSelectedId(null);
      if (!hide) setSelectedId(roomId);
      const rm = rooms.find((r) => r.id === roomId);
      onNotify?.(
        hide
          ? `Shelved "${rm?.name || 'Room'}" — excluded from area & next stages. Restore anytime from Hidden Rooms.`
          : `Restored "${rm?.name || 'Room'}" back onto the plan!`
      );
    },
    [setProject, selectedId, rooms, onNotify]
  );

  const selectedBlock = useMemo(() => massing.find((b) => b.roomId === selectedId) || null, [massing, selectedId]);
  const selectedRoom = useMemo(() => rooms.find((r) => r.id === selectedId) || null, [rooms, selectedId]);

  const selectedGroundAnalysis = useMemo(
    () => (hasGroundRefs && selectedBlock ? analyzeBlockAgainstGround(selectedBlock, gfRefs, selectedRoom?.category) : null),
    [hasGroundRefs, selectedBlock, gfRefs, selectedRoom?.category]
  );

  // Keyboard shortcuts: R = swap W<->H, Arrow keys = nudge, Ctrl+Z/Y = Undo/Redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (!selectedBlock || selectedBlock.locked) return;

      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        commitMassing((prev) =>
          prev.map((b) => {
            if (b.roomId !== selectedBlock.roomId) return b;
            if (b.polygon && b.polygon.length >= 3) {
              return normalizeBlockFromPolygon(b, rotatePolygon90(b.polygon));
            }
            const cx = b.xM + b.wM / 2;
            const cy = b.yM + b.hM / 2;
            const nw = b.hM;
            const nh = b.wM;
            return {
              ...b,
              wM: nw,
              hM: nh,
              xM: snapValue(Math.max(0, Math.min(houseW - nw, cx - nw / 2)), snapStep || 0.05),
              yM: snapValue(Math.max(0, Math.min(houseH - nh, cy - nh / 2)), snapStep || 0.05),
            };
          })
        );
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 0.15 : 0.05;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        commitMassing((prev) =>
          prev.map((b) => {
            if (b.roomId !== selectedBlock.roomId) return b;
            const nx = round2(Math.max(0, Math.min(houseW - b.wM, b.xM + dx)));
            const ny = round2(Math.max(0, Math.min(houseH - b.hM, b.yM + dy)));
            const adx = nx - b.xM;
            const ady = ny - b.yM;
            return {
              ...b,
              xM: nx,
              yM: ny,
              polygon: b.polygon ? translatePolygon(b.polygon, adx, ady) : undefined,
            };
          })
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedBlock, commitMassing, houseW, houseH, snapStep]);

  // Compute overlaps & adjacency satisfaction
  const overlapSet = useMemo(() => {
    const overlapping = new Set<string>();
    const rects: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < visibleMassing.length; i++) {
      for (let j = i + 1; j < visibleMassing.length; j++) {
        const a = visibleMassing[i];
        const b = visibleMassing[j];
        if (polygonsOverlap(a, b)) {
          const x1 = Math.max(a.xM, b.xM);
          const y1 = Math.max(a.yM, b.yM);
          const x2 = Math.min(a.xM + a.wM, b.xM + b.wM);
          const y2 = Math.min(a.yM + a.hM, b.yM + b.hM);
          overlapping.add(a.roomId);
          overlapping.add(b.roomId);
          rects.push({ x: x1, y: y1, w: Math.max(0.05, x2 - x1), h: Math.max(0.05, y2 - y1) });
        }
      }
    }
    return { ids: overlapping, rects };
  }, [visibleMassing]);

  const blocksTouch = (a: MassingBlock, b: MassingBlock, tol = 0.25) => {
    const hGap = Math.max(a.xM - (b.xM + b.wM), b.xM - (a.xM + a.wM));
    const vGap = Math.max(a.yM - (b.yM + b.hM), b.yM - (a.yM + a.hM));
    const overlapX = Math.min(a.xM + a.wM, b.xM + b.wM) - Math.max(a.xM, b.xM);
    const overlapY = Math.min(a.yM + a.hM, b.yM + b.hM) - Math.max(a.yM, b.yM);
    return (hGap <= tol && overlapY > 0.35) || (vGap <= tol && overlapX > 0.35);
  };

  const massingNetSqM = useMemo(() => {
    const rmMap = new Map(rooms.map((r) => [r.id, r]));
    return round2(
      visibleMassing.reduce((s, b) => {
        const rm = rmMap.get(b.roomId);
        const isVoid = isExcludedVoidRoom(
          {
            category: rm?.category,
            floor: rm?.floor ?? project.activeFloor,
            isStairVoid: b.isStairVoid ?? rm?.isStairVoid,
            excludeFromArea: b.excludeFromArea ?? rm?.excludeFromArea,
          },
          project.activeFloor
        );
        return isVoid ? s : s + getShapeAreaSqM(b);
      }, 0)
    );
  }, [visibleMassing, rooms, project.activeFloor]);
  const massingNetSqFt = Math.round(massingNetSqM * SQFT_PER_SQM);
  const massingBuiltUp = Math.round(massingNetSqFt * WALL_ALLOWANCE_FACTOR);
  const areaSummary = useMemo(() => getClientTargetSummary(site, rooms, project.cad), [site, rooms, project.cad]);
  const activeTarget = isFirstFloor ? areaSummary.clientFfSqFt : areaSummary.clientGfSqFt;
  const massingStatus = getAreaStatus(massingBuiltUp, activeTarget);

  // Track which GF rooms are currently covered by an FF room
  const occupiedGfIds = useMemo(() => {
    const s = new Set<string>();
    if (!hasGroundRefs) return s;
    for (const b of visibleMassing) {
      const an = analyzeBlockAgainstGround(b, gfRefs);
      if (an.bestRoom && an.overlapPct >= 45) s.add(an.bestRoom.id);
    }
    return s;
  }, [hasGroundRefs, massing, gfRefs]);

  // Viewport covers house envelope + GF footprint cleanly
  const padM = 2.0;
  const viewMaxX = Math.max(houseW, gfRefs.footprintBounds?.maxX || houseW);
  const viewMaxY = Math.max(houseH, gfRefs.footprintBounds?.maxY || houseH);
  const viewMinX = Math.min(0, gfRefs.footprintBounds?.minX || 0);
  const viewMinY = Math.min(0, gfRefs.footprintBounds?.minY || 0);
  const vbW = ((viewMaxX - viewMinX + padM * 2) * pxPerM) / zoom;
  const vbH = ((viewMaxY - viewMinY + padM * 2) * pxPerM) / zoom;
  const cxSheet = ((viewMinX + viewMaxX) / 2) * pxPerM;
  const cySheet = ((viewMinY + viewMaxY) / 2) * pxPerM;
  const vbX = cxSheet - vbW / 2;
  const vbY = cySheet - vbH / 2;

  const toMeters = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    if (!svg) return { xM: 0, yM: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { xM: 0, yM: 0 };
    const loc = pt.matrixTransform(ctm.inverse());
    return { xM: loc.x / pxPerM, yM: loc.y / pxPerM };
  };

  // Magnetic edge snapping against other blocks, house envelope, AND Ground Floor load-bearing walls!
  const snapWithGuides = (
    roomId: string,
    xM: number,
    yM: number,
    wM: number,
    hM: number,
    tol = 0.25
  ): { xM: number; yM: number; activeGuides: AlignGuide[] } => {
    const refX: { pos: number; isGf: boolean }[] = [
      { pos: 0, isGf: false },
      { pos: houseW, isGf: false },
    ];
    const refY: { pos: number; isGf: boolean }[] = [
      { pos: 0, isGf: false },
      { pos: houseH, isGf: false },
    ];

    if (hasGroundRefs && snapToGroundWalls) {
      gfRefs.wallLinesX.forEach((lx) => refX.push({ pos: lx, isGf: true }));
      gfRefs.wallLinesY.forEach((ly) => refY.push({ pos: ly, isGf: true }));
    }

    for (const o of visibleMassing) {
      if (o.roomId === roomId) continue;
      refX.push({ pos: o.xM, isGf: false }, { pos: round2(o.xM + o.wM), isGf: false });
      refY.push({ pos: o.yM, isGf: false }, { pos: round2(o.yM + o.hM), isGf: false });
    }

    let bestX = snapValue(xM, snapStep);
    let bestDx = tol;
    let gx: { pos: number; isGf: boolean } | null = null;
    for (const rx of refX) {
      const dLeft = Math.abs(xM - rx.pos);
      if (dLeft < bestDx) {
        bestDx = dLeft;
        bestX = rx.pos;
        gx = rx;
      }
      const dRight = Math.abs(xM + wM - rx.pos);
      if (dRight < bestDx) {
        bestDx = dRight;
        bestX = round2(rx.pos - wM);
        gx = rx;
      }
    }

    let bestY = snapValue(yM, snapStep);
    let bestDy = tol;
    let gy: { pos: number; isGf: boolean } | null = null;
    for (const ry of refY) {
      const dTop = Math.abs(yM - ry.pos);
      if (dTop < bestDy) {
        bestDy = dTop;
        bestY = ry.pos;
        gy = ry;
      }
      const dBot = Math.abs(yM + hM - ry.pos);
      if (dBot < bestDy) {
        bestDy = dBot;
        bestY = round2(ry.pos - hM);
        gy = ry;
      }
    }

    const activeGuides: AlignGuide[] = [];
    if (gx !== null) activeGuides.push({ axis: 'x', posM: gx.pos, isGroundWall: gx.isGf });
    if (gy !== null) activeGuides.push({ axis: 'y', posM: gy.pos, isGroundWall: gy.isGf });
    return {
      xM: round2(Math.max(viewMinX - 0.5, Math.min(viewMaxX - wM + 0.5, bestX))),
      yM: round2(Math.max(viewMinY - 0.5, Math.min(viewMaxY - hM + 0.5, bestY))),
      activeGuides,
    };
  };

  // Snap a single resized edge directly to Ground Floor wall lines if within 0.22m!
  const snapResizeEdge = (val: number, axis: 'x' | 'y'): { val: number; guide: AlignGuide | null } => {
    if (hasGroundRefs && snapToGroundWalls) {
      const lines = axis === 'x' ? gfRefs.wallLinesX : gfRefs.wallLinesY;
      let best = val;
      let bestD = 0.22;
      let hit = false;
      for (const ln of lines) {
        const d = Math.abs(val - ln);
        if (d < bestD) {
          bestD = d;
          best = ln;
          hit = true;
        }
      }
      if (hit) {
        return { val: round2(best), guide: { axis, posM: round2(best), isGroundWall: true } };
      }
    }
    return { val: snapValue(val, snapStep || 0.05), guide: null };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toMeters(e);
    if (drawPolyRoomId) {
      setCursorPt([snapValue(p.xM, snapStep || 0.05), snapValue(p.yM, snapStep || 0.05)]);
      return;
    }
    if (!dragOp) return;

    if (dragOp.kind === 'move') {
      const blk = massing.find((b) => b.roomId === dragOp.roomId);
      if (!blk || blk.locked) return;
      const rawX = p.xM - dragOp.offsetX;
      const rawY = p.yM - dragOp.offsetY;
      const snapped = snapWithGuides(blk.roomId, rawX, rawY, blk.wM, blk.hM);
      setGuides(snapped.activeGuides);
      const dx = snapped.xM - blk.xM;
      const dy = snapped.yM - blk.yM;
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return;
      setProject((prev) => ({
        ...prev,
        massing: prev.massing.map((b) =>
          b.roomId === blk.roomId
            ? {
                ...b,
                xM: snapped.xM,
                yM: snapped.yM,
                polygon: b.polygon ? translatePolygon(b.polygon, dx, dy) : undefined,
              }
            : b
        ),
      }));
    } else if (dragOp.kind === 'resize') {
      const { orig, handle, roomId } = dragOp;
      const room = rooms.find((r) => r.id === roomId);
      const targetAreaM2 = room ? room.targetSqFt / SQFT_PER_SQM : getShapeAreaSqM(orig);
      const minSide = 0.9;

      let x1 = orig.xM;
      let y1 = orig.yM;
      let x2 = round2(orig.xM + orig.wM);
      let y2 = round2(orig.yM + orig.hM);

      const rx = snapResizeEdge(p.xM, 'x');
      const ry = snapResizeEdge(p.yM, 'y');
      const activeGuides: AlignGuide[] = [];

      if (handle.includes('w')) {
        x1 = Math.min(x2 - minSide, rx.val);
        if (rx.guide) activeGuides.push(rx.guide);
      }
      if (handle.includes('e')) {
        x2 = Math.max(x1 + minSide, rx.val);
        if (rx.guide) activeGuides.push(rx.guide);
      }
      if (handle.includes('n')) {
        y1 = Math.min(y2 - minSide, ry.val);
        if (ry.guide) activeGuides.push(ry.guide);
      }
      if (handle.includes('s')) {
        y2 = Math.max(y1 + minSide, ry.val);
        if (ry.guide) activeGuides.push(ry.guide);
      }
      setGuides(activeGuides);

      let wM = round2(x2 - x1);
      let hM = round2(y2 - y1);

      if (orig.lockArea && (!orig.polygon || orig.polygon.length === 4)) {
        if (handle === 'e' || handle === 'w') {
          hM = round2(Math.max(minSide, targetAreaM2 / wM));
        } else if (handle === 'n' || handle === 's') {
          wM = round2(Math.max(minSide, targetAreaM2 / hM));
        } else {
          hM = round2(Math.max(minSide, targetAreaM2 / wM));
        }
      }

      const newBox = { xM: round2(x1), yM: round2(y1), wM, hM };
      const scaledPoly = orig.polygon && orig.polygon.length >= 3 ? scalePolygonToBox(orig.polygon, orig, newBox) : undefined;

      setProject((prev) => ({
        ...prev,
        massing: prev.massing.map((b) =>
          b.roomId === roomId ? { ...b, ...newBox, polygon: scaledPoly } : b
        ),
      }));
    } else if (dragOp.kind === 'vertex') {
      const blk = massing.find((b) => b.roomId === dragOp.roomId);
      if (!blk || blk.locked) return;
      const rx = snapResizeEdge(p.xM, 'x');
      const ry = snapResizeEdge(p.yM, 'y');
      const activeGuides: AlignGuide[] = [];
      if (rx.guide) activeGuides.push(rx.guide);
      if (ry.guide) activeGuides.push(ry.guide);

      // Also snap vertex to sibling vertices (for crisp L-shape 90° right angles!)
      const pts = getShapePolygon(blk).map(([x, y]) => [x, y] as [number, number]);
      let vx = rx.val;
      let vy = ry.val;
      const n = pts.length;
      const prevPt = pts[(dragOp.vertexIdx - 1 + n) % n];
      const nextPt = pts[(dragOp.vertexIdx + 1) % n];
      if (!e.shiftKey) {
        if (Math.abs(vx - prevPt[0]) < 0.14) { vx = prevPt[0]; activeGuides.push({ axis: 'x', posM: vx }); }
        else if (Math.abs(vx - nextPt[0]) < 0.14) { vx = nextPt[0]; activeGuides.push({ axis: 'x', posM: vx }); }
        if (Math.abs(vy - prevPt[1]) < 0.14) { vy = prevPt[1]; activeGuides.push({ axis: 'y', posM: vy }); }
        else if (Math.abs(vy - nextPt[1]) < 0.14) { vy = nextPt[1]; activeGuides.push({ axis: 'y', posM: vy }); }
      }
      setGuides(activeGuides);

      const curPt = pts[dragOp.vertexIdx];
      if (Math.abs(curPt[0] - vx) < 0.001 && Math.abs(curPt[1] - vy) < 0.001) return;
      pts[dragOp.vertexIdx] = [round2(vx), round2(vy)];
      const updatedBlock = normalizeBlockFromPolygon({ ...blk, shapeKind: 'custom' }, pts);
      setProject((prev) => ({
        ...prev,
        massing: prev.massing.map((b) => (b.roomId === blk.roomId ? updatedBlock : b)),
      }));
    }
  };

  const handlePointerUp = () => {
    setDragOp(null);
    setGuides([]);
  };

  const handleAlignFlush = () => {
    commitMassing((prev) => alignMassingEdgesFlush(prev, houseW, houseH, 0.3));
    onNotify?.('Aligned near-collinear rectangle edges flush for a clean Structural Grid!');
  };

  const handleAutoFitAllToGround = () => {
    if (!hasGroundRefs) return;
    commitMassing((prev) => autoFitMassingToGroundWalls(prev, rooms, gfRefs, houseW, houseH));
    onNotify?.('Fitted all unlocked First Floor rooms directly onto exact Ground Floor walls & room bays!');
  };

  const handleFitSelectedToGroundRoom = (gfRoom: GroundRoomRef) => {
    if (!selectedBlock || selectedBlock.locked) return;
    const fitted = fitBlockToGroundRoom(selectedBlock, gfRoom);
    commitMassing((prev) => prev.map((b) => (b.roomId === selectedBlock.roomId ? fitted : b)));
    // Sync room targetSqFt smoothly to exact GF room sq.ft if user wants? Keep targetSqFt intact so user sees exact diff, notify!
    onNotify?.(`Fitted to GF ${gfRoom.name} (${gfRoom.wM.toFixed(2)}m × ${gfRoom.hM.toFixed(2)}m = ${gfRoom.sqFt} sq.ft)`);
  };

  const handleSnapSelectedEdgesToGroundWalls = () => {
    if (!selectedBlock || !selectedGroundAnalysis || selectedBlock.locked) return;
    commitMassing((prev) =>
      prev.map((b) => (b.roomId === selectedBlock.roomId ? selectedGroundAnalysis.snappedToWalls : b))
    );
    onNotify?.('Snapped all 4 edges onto exact Ground Floor load-bearing walls!');
  };

  // Smooth Upper Floor Helper: 1-Click add a new FF space directly matched to an unoccupied GF room below!
  const handleQuickAddFFSpace = (tpl: { label: string; category: RoomCategory; zone: RoomZone }, targetGf?: GroundRoomRef) => {
    const candidateGf =
      targetGf ||
      gfRefs.rooms.find((g) => !occupiedGfIds.has(g.id) && g.category !== 'courtyard' && g.category !== 'staircase') ||
      gfRefs.rooms[0];

    const wM = candidateGf ? candidateGf.wM : 3.3;
    const hM = candidateGf ? candidateGf.hM : 3.0;
    const xM = candidateGf ? candidateGf.xM : 0.6;
    const yM = candidateGf ? candidateGf.yM : 0.6;
    const exactSf = Math.round(wM * hM * SQFT_PER_SQM);
    const nextNum = rooms.reduce((m, r) => Math.max(m, r.number), 0) + 1;
    const newId = `ff-rm-${Date.now()}-${Math.floor(Math.random() * 999)}`;

    const newRoom: RoomNode = {
      id: newId,
      number: nextNum,
      name: `${tpl.label} ${rooms.filter((r) => r.category === tpl.category).length + 1}`,
      category: tpl.category,
      floor: 'first',
      zone: tpl.zone,
      sizePreset: (exactSf < 60 ? 'XS' : exactSf < 100 ? 'Small' : exactSf < 165 ? 'Medium' : 'Large') as SizePreset,
      targetSqFt: exactSf,
      needsWindow: true,
      isMainEntrance: false,
      lock: 'FREE',
      x: Math.min(0.9, Math.max(0.1, (xM + wM / 2) / houseW)),
      y: Math.min(0.9, Math.max(0.1, (yM + hM / 2) / houseH)),
    };
    const newBlock: MassingBlock = {
      roomId: newId,
      xM: round2(xM),
      yM: round2(yM),
      wM: round2(wM),
      hM: round2(hM),
      lockArea: false,
      locked: false,
    };

    setProject((prev) => ({
      ...prev,
      rooms: [...prev.rooms, newRoom],
      massing: [...prev.massing, newBlock],
    }));
    setSelectedId(newId);
    onNotify?.(
      candidateGf
        ? `Placed ${newRoom.name} fitted directly above GF ${candidateGf.name} (${wM.toFixed(2)}×${hM.toFixed(2)}m · ${exactSf} sf)`
        : `Added ${newRoom.name} (${exactSf} sf)`
    );
  };

  const handleResolveOverlaps = () => {
    commitMassing((prev) => relaxMassingOverlaps(prev, houseW, houseH, 50));
    onNotify?.('Separated overlapping room blocks inside the house envelope.');
  };

  const handleResyncFromBubbles = () => {
    const fresh = generateMassingFromBubbles(site, rooms);
    const finalBlocks = hasGroundRefs
      ? autoFitMassingToGroundWalls(fresh, rooms, gfRefs, houseW, houseH)
      : fresh;
    commitMassing(() => finalBlocks);
    setSelectedId(null);
    onNotify?.(
      hasGroundRefs
        ? `Regenerated ${finalBlocks.length} First Floor blocks snapped to Ground Floor walls.`
        : `Regenerated ${finalBlocks.length} proportional rectangles from Stage 02 bubbles.`
    );
  };

  const patchSelected = (patch: Partial<MassingBlock>) => {
    if (!selectedId) return;
    commitMassing((prev) =>
      prev.map((b) => {
        if (b.roomId !== selectedId) return b;
        const nextBox = {
          xM: patch.xM ?? b.xM,
          yM: patch.yM ?? b.yM,
          wM: patch.wM ?? b.wM,
          hM: patch.hM ?? b.hM,
        };
        let nextPoly = patch.polygon !== undefined ? patch.polygon : b.polygon;
        if (
          patch.polygon === undefined &&
          b.polygon &&
          b.polygon.length >= 3 &&
          (patch.xM !== undefined || patch.yM !== undefined || patch.wM !== undefined || patch.hM !== undefined)
        ) {
          nextPoly = scalePolygonToBox(b.polygon, b, nextBox);
        }
        return { ...b, ...patch, polygon: nextPoly };
      })
    );
  };

  const applyShapePresetToSelected = (kind: RoomShapeKind) => {
    if (!selectedBlock || selectedBlock.locked) return;
    const poly = makePresetPolygon(kind, selectedBlock.xM, selectedBlock.yM, selectedBlock.wM, selectedBlock.hM);
    commitMassing((prev) =>
      prev.map((b) =>
        b.roomId === selectedBlock.roomId
          ? { ...b, shapeKind: kind, polygon: poly }
          : b
      )
    );
    if (kind !== 'rect') setVertexEditMode(true);
    else setVertexEditMode(false);
    onNotify?.(
      kind === 'rect'
        ? 'Reset room to Rectangle.'
        : `Converted to ${kind.toUpperCase()} — drag any corner or click (+) on any edge to reshape!`
    );
  };

  const insertVertexOnEdge = (roomId: string, edgeIdx: number) => {
    commitMassing((prev) =>
      prev.map((b) => {
        if (b.roomId !== roomId || b.locked) return b;
        const pts = getShapePolygon(b).map(([x, y]) => [x, y] as [number, number]);
        const a = pts[edgeIdx];
        const c = pts[(edgeIdx + 1) % pts.length];
        const mid: [number, number] = [round2((a[0] + c[0]) / 2), round2((a[1] + c[1]) / 2)];
        pts.splice(edgeIdx + 1, 0, mid);
        return normalizeBlockFromPolygon({ ...b, shapeKind: 'custom' }, pts);
      })
    );
    setVertexEditMode(true);
  };

  const removeVertexAt = (roomId: string, vertexIdx: number) => {
    commitMassing((prev) =>
      prev.map((b) => {
        if (b.roomId !== roomId || b.locked) return b;
        const pts = getShapePolygon(b).map(([x, y]) => [x, y] as [number, number]);
        if (pts.length <= 3) return b;
        pts.splice(vertexIdx, 1);
        return normalizeBlockFromPolygon({ ...b, shapeKind: 'custom' }, pts);
      })
    );
  };

  const finishDraftPolygon = (ptsToSave?: [number, number][]) => {
    const pts = ptsToSave || draftPolyPts;
    if (!drawPolyRoomId || pts.length < 3) {
      setDrawPolyRoomId(null);
      setDraftPolyPts([]);
      return;
    }
    commitMassing((prev) =>
      prev.map((b) =>
        b.roomId === drawPolyRoomId ? normalizeBlockFromPolygon({ ...b, shapeKind: 'custom' }, pts) : b
      )
    );
    setSelectedId(drawPolyRoomId);
    setVertexEditMode(true);
    setDrawPolyRoomId(null);
    setDraftPolyPts([]);
    onNotify?.(`Applied custom ${pts.length}-point polygon shape with exact Shoelace floor area!`);
  };

  const topCompass = compassAtScreenAngle(0, northAngle);
  const bottomCompass = compassAtScreenAngle(180, northAngle);
  const leftCompass = compassAtScreenAngle(270, northAngle);
  const rightCompass = compassAtScreenAngle(90, northAngle);

  return (
    <div className="mx-auto grid max-w-[1800px] grid-cols-1 gap-3.5 p-3.5 lg:grid-cols-12">
      {/* LEFT: Main Rectangular Massing Studio Canvas */}
      <div className="flex flex-col rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-9">
        {/* Top Precision Action Bar */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded px-2 py-1 font-mono text-[10px] font-bold ${isFirstFloor ? 'bg-teal-700 text-white' : 'bg-slate-900 text-teal-400'}`}>
              {isFirstFloor ? 'FIRST FLOOR · STAGE 03' : 'STAGE 03'}
            </span>
            <h2 className="text-xs font-bold text-slate-900">
              {isFirstFloor ? 'Upper Floor Shape Massing (Aligned to Ground Floor Walls)' : 'Proportional Rectangular Massing & Shape Study'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {hasGroundRefs && (
              <button
                onClick={handleAutoFitAllToGround}
                className="flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 font-bold text-white shadow-sm hover:bg-teal-800"
                title="Automatically fit all unlocked First Floor rooms onto exact Ground Floor rooms & load-bearing walls"
              >
                <Building2 className="h-3.5 w-3.5" /> Auto-Fit All to GF Walls
              </button>
            )}
            <button onClick={handleAlignFlush} className="flex items-center gap-1 rounded border border-teal-500 bg-teal-50 px-2.5 py-1 font-bold text-teal-900 hover:bg-teal-100">
              <AlignHorizontalJustifyStart className="h-3.5 w-3.5" /> Align Edges Flush
            </button>
            <button onClick={handleResolveOverlaps} className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50">
              <Wand2 className="h-3.5 w-3.5 text-amber-600" /> Separate Overlaps
            </button>
            <button onClick={handleResyncFromBubbles} className="flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50">
              <RefreshCw className="h-3 w-3" /> Sync Bubbles
            </button>
          </div>
        </div>

        {/* Dedicated Upper-Floor Quick-Add Bar (FF Only!) */}
        {isFirstFloor && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-teal-950">Quick Add onto GF Bay:</span>
              {QUICK_FF_SPACES.map((sp) => (
                <button
                  key={sp.label}
                  onClick={() => handleQuickAddFFSpace(sp)}
                  className="flex items-center gap-0.5 rounded border border-teal-300 bg-white px-2 py-0.5 text-[10.5px] font-bold text-teal-900 hover:bg-teal-700 hover:text-white"
                >
                  <Plus className="h-3 w-3" /> {sp.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] font-semibold text-teal-800">
              Tip: Select an FF block & click any dashed GF room below to match its exact size!
            </span>
          </div>
        )}

        {/* Sub-Toolbar: Ground Floor Trace, Bubbles, Snap, Adjacency, Zoom, Undo */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            {hasGroundRefs && (
              <>
                <button
                  onClick={() => setShowGroundRef((v) => !v)}
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 font-bold ${
                    showGroundRef ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 bg-white text-slate-500'
                  }`}
                >
                  {showGroundRef ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} GF Walls/Bays
                </button>
                {showGroundRef && (
                  <input
                    type="range"
                    min="0.2"
                    max="1"
                    step="0.05"
                    value={groundOpacity}
                    onChange={(e) => setGroundOpacity(Number(e.target.value))}
                    className="w-14 accent-teal-700"
                    title="Ground Floor structural reference opacity"
                  />
                )}
                <button
                  onClick={() => setSnapToGroundWalls((v) => !v)}
                  className={`flex items-center gap-1 rounded border px-2 py-0.5 font-bold ${
                    snapToGroundWalls ? 'border-emerald-500 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white text-slate-500'
                  }`}
                  title="Magnetically snap FF room edges directly to exact Ground Floor walls"
                >
                  <Crosshair className="h-3 w-3" /> Snap GF Walls
                </button>
              </>
            )}

            <button
              onClick={() => setShowBubbles((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                showBubbles ? 'border-teal-500 bg-teal-50 text-teal-900' : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {showBubbles ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} Bubbles
            </button>
            {showBubbles && (
              <input type="range" min="0.1" max="0.7" step="0.05" value={bubbleOpacity} onChange={(e) => setBubbleOpacity(Number(e.target.value))} className="w-12 accent-teal-700" />
            )}
            <button
              onClick={() => setShowAdjacency((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
                showAdjacency ? 'border-slate-800 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              <Link2 className="h-3 w-3" /> Links
            </button>
            <label className="flex items-center gap-1 font-semibold text-slate-600">
              Snap
              <select value={snapStep} onChange={(e) => setSnapStep(Number(e.target.value))} className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]">
                <option value={0}>Free</option>
                <option value={0.05}>50mm</option>
                <option value={0.15}>150mm</option>
                <option value={0.3}>300mm</option>
              </select>
            </label>
            <button onClick={() => setUnit(unit === 'm' ? 'ft' : 'm')} className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono font-bold text-slate-700">
              {unit === 'm' ? 'm' : 'ft-in'}
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button onClick={onUndo} disabled={!canUndo} className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-35" title="Undo (Ctrl+Z)"><Undo2 className="h-3.5 w-3.5" /></button>
            <button onClick={onRedo} disabled={!canRedo} className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-35" title="Redo (Ctrl+Y)"><Redo2 className="h-3.5 w-3.5" /></button>
            <button onClick={() => setZoom((z) => Math.min(2.6, round2(z + 0.15)))} className="rounded border border-slate-300 bg-white p-1 text-slate-600"><ZoomIn className="h-3.5 w-3.5" /></button>
            <button onClick={() => setZoom((z) => Math.max(0.55, round2(z - 0.15)))} className="rounded border border-slate-300 bg-white p-1 text-slate-600"><ZoomOut className="h-3.5 w-3.5" /></button>
            <button onClick={() => setZoom(1)} className="rounded border border-slate-300 bg-white p-1 text-slate-600"><Maximize2 className="h-3.5 w-3.5" /></button>
          </div>
        </div>

        {/* SVG Proportional Massing Canvas */}
        <div ref={containerRef} className="cad-canvas-bg relative flex-1 overflow-hidden rounded-md border border-slate-200">
          <svg
            ref={svgRef}
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            className={`h-[560px] w-full select-none touch-none ${drawPolyRoomId ? 'cursor-crosshair' : ''}`}
            onPointerDown={(e) => {
              if (drawPolyRoomId) {
                const p = toMeters(e);
                const sx = snapValue(p.xM, snapStep || 0.05);
                const sy = snapValue(p.yM, snapStep || 0.05);
                if (draftPolyPts.length >= 3 && Math.hypot(sx - draftPolyPts[0][0], sy - draftPolyPts[0][1]) < 0.35) {
                  finishDraftPolygon(draftPolyPts);
                  return;
                }
                setDraftPolyPts((prev) => [...prev, [sx, sy]]);
                return;
              }
              setSelectedId(null);
            }}
            onDoubleClick={() => {
              if (drawPolyRoomId && draftPolyPts.length >= 3) {
                finishDraftPolygon(draftPolyPts);
              }
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <defs>
              <pattern id="massOverlap" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="10" stroke="#dc2626" strokeWidth="2.5" strokeOpacity="0.45" />
              </pattern>
            </defs>

            {/* Cardinal Edge Headers matching Stage 02 Rotation */}
            <text x={((viewMinX + viewMaxX) / 2) * pxPerM} y={(viewMinY - 1.35) * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              REAR · {topCompass.dir} ({topCompass.bearingDeg}°)
            </text>
            <text x={((viewMinX + viewMaxX) / 2) * pxPerM} y={(viewMaxY + 1.45) * pxPerM} textAnchor="middle" fill="#0f766e" fontSize="9.5" fontWeight="800" fontFamily="monospace">
              FRONT · {bottomCompass.dir} ({bottomCompass.bearingDeg}°)
            </text>
            <text x={(viewMinX - 1.4) * pxPerM} y={((viewMinY + viewMaxY) / 2) * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="700" fontFamily="monospace" transform={`rotate(-90, ${(viewMinX - 1.4) * pxPerM}, ${((viewMinY + viewMaxY) / 2) * pxPerM})`}>
              {leftCompass.dir} ({leftCompass.bearingDeg}°)
            </text>
            <text x={(viewMaxX + 1.4) * pxPerM} y={((viewMinY + viewMaxY) / 2) * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="700" fontFamily="monospace" transform={`rotate(90, ${(viewMaxX + 1.4) * pxPerM}, ${((viewMinY + viewMaxY) / 2) * pxPerM})`}>
              {rightCompass.dir} ({rightCompass.bearingDeg}°)
            </text>

            {/* Synced Architectural North Compass Rose */}
            <NorthCompassSVG northAngle={northAngle} x={(viewMaxX + 1.15) * pxPerM} y={(viewMinY - 0.75) * pxPerM} radius={20} ink="#0f172a" bg="#ffffff" accent="#0f766e" showDegree />

            {/* Precision Metric Ruler Ticks */}
            <g className="pointer-events-none" stroke="#94a3b8" fill="#64748b" fontSize="7.5" fontFamily="monospace">
              {Array.from({ length: Math.floor(houseW) + 1 }).map((_, m) => (
                <g key={`rx-${m}`}>
                  <line x1={m * pxPerM} y1={-6} x2={m * pxPerM} y2={0} strokeWidth="0.9" />
                  <text x={m * pxPerM} y={-9} textAnchor="middle">{m}m</text>
                </g>
              ))}
              {Array.from({ length: Math.floor(houseH) + 1 }).map((_, m) => (
                <g key={`ry-${m}`}>
                  <line x1={-6} y1={m * pxPerM} x2={0} y2={m * pxPerM} strokeWidth="0.9" />
                  <text x={-10} y={m * pxPerM + 2.5} textAnchor="end">{m}m</text>
                </g>
              ))}
            </g>

            {/* House Footprint Envelope */}
            <rect
              x={0}
              y={0}
              width={houseW * pxPerM}
              height={houseH * pxPerM}
              fill="#ffffff"
              stroke="#0f172a"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />

            {/* INTERACTIVE GROUND FLOOR STRUCTURAL REFERENCE LAYER (FF ONLY!) */}
            {hasGroundRefs && showGroundRef && (
              <g opacity={groundOpacity}>
                {/* GF Room Bays (Click any GF bay when an FF room is selected to FIT EXACT SIZE!) */}
                {gfRefs.rooms.map((gr) => {
                  const isOccupied = occupiedGfIds.has(gr.id);
                  const isMatchTarget = selectedGroundAnalysis?.bestRoom?.id === gr.id;
                  return (
                    <g
                      key={`gfr-${gr.id}`}
                      className={selectedBlock && !selectedBlock.locked ? 'cursor-pointer' : ''}
                      onPointerDown={(e) => {
                        if (selectedBlock && !selectedBlock.locked) {
                          e.stopPropagation();
                          handleFitSelectedToGroundRoom(gr);
                        }
                      }}
                    >
                      <rect
                        x={gr.xM * pxPerM}
                        y={gr.yM * pxPerM}
                        width={gr.wM * pxPerM}
                        height={gr.hM * pxPerM}
                        fill={isMatchTarget ? 'rgba(13,148,136,0.12)' : isOccupied ? 'rgba(241,245,249,0.5)' : 'rgba(240,253,250,0.6)'}
                        stroke={isMatchTarget ? '#0f766e' : '#0d9488'}
                        strokeWidth={isMatchTarget ? 1.8 : 1.1}
                        strokeDasharray="5 3"
                      />
                      {/* GF Exact Room Name & Dimensions corner tag */}
                      <g className="pointer-events-none">
                        <text
                          x={(gr.xM + 0.08) * pxPerM}
                          y={(gr.yM + 0.24) * pxPerM}
                          fill="#0f766e"
                          fontSize="7.4"
                          fontFamily="monospace"
                          fontWeight="800"
                        >
                          GF: {gr.name.slice(0, 12)}
                        </text>
                        <text
                          x={(gr.xM + 0.08) * pxPerM}
                          y={(gr.yM + 0.44) * pxPerM}
                          fill="#475569"
                          fontSize="6.8"
                          fontFamily="monospace"
                          fontWeight="700"
                        >
                          {fmtDim(gr.wM, unit)}×{fmtDim(gr.hM, unit)} ({gr.sqFt} sf)
                        </text>
                      </g>
                    </g>
                  );
                })}

                {/* GF Load-Bearing Walls Trace */}
                <g stroke="#0f766e" strokeWidth="3.2" strokeLinecap="square" opacity="0.52" className="pointer-events-none">
                  {(gfRefs.walls.length > 0 ? gfRefs.walls : groundOverlayWalls).map((w) => (
                    <line key={`gfw-${w.id}`} x1={w.x1 * pxPerM} y1={w.y1 * pxPerM} x2={w.x2 * pxPerM} y2={w.y2 * pxPerM} />
                  ))}
                </g>
              </g>
            )}

            {/* Legacy wall ghost fallback if no GF rooms extracted */}
            {!hasGroundRefs && groundOverlayWalls.length > 0 && (
              <g opacity="0.26" stroke="#334155" strokeWidth="3.2" strokeDasharray="5 3" className="pointer-events-none">
                {groundOverlayWalls.map((w) => (
                  <line key={`gfm-${w.id}`} x1={w.x1 * pxPerM} y1={w.y1 * pxPerM} x2={w.x2 * pxPerM} y2={w.y2 * pxPerM} />
                ))}
              </g>
            )}

            {/* Optional Stage 02 Dimmed Bubble Underlay */}
            {showBubbles && (
              <g opacity={bubbleOpacity} className="pointer-events-none">
                {rooms.map((r) => {
                  const c = bubbleCenterM(r, site);
                  const rad = bubbleRadiusM(r) * pxPerM;
                  const zm = ZONE_META[r.zone];
                  return (
                    <circle
                      key={`ub-${r.id}`}
                      cx={c.xM * pxPerM}
                      cy={c.yM * pxPerM}
                      r={rad}
                      fill={zm.bubbleFill}
                      stroke={zm.bubbleStroke}
                      strokeWidth="1.2"
                      strokeDasharray="4 3"
                    />
                  );
                })}
              </g>
            )}

            {/* Proportional Room Shapes (Rectangles, L-Shapes, U-Shapes, T-Shapes, Chamfers & Custom Polygons!) */}
            {visibleMassing.map((b) => {
              const r = rooms.find((rm) => rm.id === b.roomId);
              if (!r) return null;
              const zm = ZONE_META[r.zone];
              const isSel = selectedId === b.roomId;
              const isOvl = overlapSet.ids.has(b.roomId);
              const pts = getShapePolygon(b);
              const isCustomPoly = Boolean(b.polygon && b.polygon.length >= 3);
              const polyPtsStr = pts.map(([px, py]) => `${(px * pxPerM).toFixed(1)},${(py * pxPerM).toFixed(1)}`).join(' ');
              const exactSqM = getShapeAreaSqM(b);
              const actualSf = Math.round(exactSqM * SQFT_PER_SQM);
              const approxBuiltSf = Math.round(actualSf * WALL_ALLOWANCE_FACTOR);
              const diff = actualSf - r.targetSqFt;
              const rx = b.xM * pxPerM;
              const ry = b.yM * pxPerM;
              const rw = b.wM * pxPerM;
              const rh = b.hM * pxPerM;
              const [centX, centY] = polygonCentroid(b);
              const lx = centX * pxPerM;
              const ly = centY * pxPerM;
              const ev = evaluateRoom(
                { category: r.category, x: centX / houseW, y: centY / houseH },
                site.vastuEnabled,
                northAngle
              );
              const gfCheck = hasGroundRefs ? analyzeBlockAgainstGround(b, gfRefs, r.category) : null;

              const handleHit = (handle: ResizeHandle) => (e: React.PointerEvent) => {
                e.stopPropagation();
                if (b.locked) return;
                setDragOp({ kind: 'resize', roomId: b.roomId, handle, orig: { ...b, polygon: b.polygon ? b.polygon.map(([x, y]) => [x, y] as [number, number]) : undefined } });
              };

              const showVertices = isSel && !b.locked && (vertexEditMode || isCustomPoly);

              return (
                <g key={b.roomId}>
                  <polygon
                    points={polyPtsStr}
                    fill={zm.bubbleFill}
                    fillOpacity={isFirstFloor ? 0.78 : 0.88}
                    stroke={isSel ? '#0f172a' : isOvl ? '#dc2626' : gfCheck?.wallAlignedEdges === 4 ? '#059669' : zm.bubbleStroke}
                    strokeWidth={isSel ? 2.4 : gfCheck?.wallAlignedEdges === 4 ? 2 : 1.5}
                    strokeLinejoin="round"
                    className={b.locked ? 'cursor-not-allowed' : 'cursor-move'}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedId(b.roomId);
                      if (!b.locked) {
                        const p = toMeters(e);
                        setDragOp({ kind: 'move', roomId: b.roomId, offsetX: p.xM - b.xM, offsetY: p.yM - b.yM });
                      }
                    }}
                  />

                  {/* Subtle bounding box outline when editing a custom shape */}
                  {isSel && isCustomPoly && (
                    <rect
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      fill="none"
                      stroke="#94a3b8"
                      strokeWidth="0.8"
                      strokeDasharray="3 3"
                      className="pointer-events-none"
                    />
                  )}

                  {/* Status dot */}
                  <circle
                    cx={lx + 24}
                    cy={ly - 16}
                    r="3.5"
                    fill={
                      gfCheck
                        ? gfCheck.wallAlignedEdges === 4
                          ? '#059669'
                          : gfCheck.maxCantileverM > 0.3
                          ? '#dc2626'
                          : '#d97706'
                        : ev.status === 'ideal'
                        ? '#059669'
                        : ev.status === 'conflict'
                        ? '#dc2626'
                        : '#d97706'
                    }
                    className="pointer-events-none"
                  />

                  {/* Crisp Architectural Room Callout Anchored Inside the True Polygon Centroid! */}
                  <g className="pointer-events-none">
                    <text x={lx} y={ly - 9} textAnchor="middle" fill="#0f172a" fontSize={rw < 75 ? '8' : '9.4'} fontWeight="800">
                      {r.number}. {r.name.toUpperCase()}
                    </text>
                    <text x={lx} y={ly + 3} textAnchor="middle" fill="#1e293b" fontSize="7.8" fontFamily="monospace" fontWeight="700">
                      {isCustomPoly ? `${exactSqM.toFixed(2)} m² (${pts.length} pts)` : `${fmtDim(b.wM, unit)} × ${fmtDim(b.hM, unit)}`}
                    </text>
                    <text
                      x={lx}
                      y={ly + 14}
                      textAnchor="middle"
                      fill={
                        isExcludedVoidRoom({ category: r.category, floor: r.floor ?? project.activeFloor, isStairVoid: b.isStairVoid ?? r.isStairVoid, excludeFromArea: b.excludeFromArea ?? r.excludeFromArea }, project.activeFloor)
                          ? '#be123c'
                          : Math.abs(diff) <= 18
                          ? '#047857'
                          : '#b45309'
                      }
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="800"
                    >
                      {isExcludedVoidRoom({ category: r.category, floor: r.floor ?? project.activeFloor, isStairVoid: b.isStairVoid ?? r.isStairVoid, excludeFromArea: b.excludeFromArea ?? r.excludeFromArea }, project.activeFloor)
                        ? `VOID (GF ${actualSf} sf · 0 FF)`
                        : `${actualSf} sf net (~${approxBuiltSf} sf)`}
                    </text>
                    {gfCheck && rh >= 56 && (
                      <text
                        x={lx}
                        y={ly + 24}
                        textAnchor="middle"
                        fill={gfCheck.wallAlignedEdges === 4 ? '#047857' : gfCheck.maxCantileverM > 0.25 ? '#dc2626' : '#0f766e'}
                        fontSize="6.7"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {gfCheck.wallAlignedEdges === 4
                          ? '✓ Exact GF Walls'
                          : gfCheck.maxCantileverM > 0.25
                          ? `⚠ +${gfCheck.maxCantileverM}m overhang`
                          : `${gfCheck.wallAlignedEdges}/4 GF walls`}
                      </text>
                    )}
                  </g>

                  {/* Edge Lengths + Interactive (+) Midpoint Insert + Draggable Corner Vertices! */}
                  {showVertices && (
                    <g>
                      {pts.map(([x1, y1], vi) => {
                        const [x2, y2] = pts[(vi + 1) % pts.length];
                        const segLen = Math.hypot(x2 - x1, y2 - y1);
                        const mx = ((x1 + x2) / 2) * pxPerM;
                        const my = ((y1 + y2) / 2) * pxPerM;
                        return (
                          <g key={`ed-${vi}`}>
                            {segLen >= 0.45 && (
                              <text
                                x={mx}
                                y={my - 7}
                                textAnchor="middle"
                                fill="#0f766e"
                                fontSize="7.2"
                                fontFamily="monospace"
                                fontWeight="800"
                                stroke="rgba(255,255,255,0.9)"
                                strokeWidth="2.5"
                                paintOrder="stroke"
                                className="pointer-events-none"
                              >
                                {fmtDim(segLen, unit)}
                              </text>
                            )}
                            {/* Clickable (+) Midpoint Handle to split edge into a new corner! */}
                            {segLen >= 0.5 && (
                              <g
                                transform={`translate(${mx}, ${my})`}
                                className="cursor-pointer"
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  insertVertexOnEdge(b.roomId, vi);
                                }}
                              >
                                <circle r="5.5" fill="#10b981" stroke="#ffffff" strokeWidth="1.4" />
                                <line x1="-2.5" y1="0" x2="2.5" y2="0" stroke="#ffffff" strokeWidth="1.4" />
                                <line x1="0" y1="-2.5" x2="0" y2="2.5" stroke="#ffffff" strokeWidth="1.4" />
                              </g>
                            )}
                          </g>
                        );
                      })}
                      {/* Draggable Corner Vertex Diamonds (Double-Click to remove corner when >3 pts) */}
                      {pts.map(([vx, vy], vi) => (
                        <circle
                          key={`vx-${vi}`}
                          cx={vx * pxPerM}
                          cy={vy * pxPerM}
                          r="6.2"
                          fill="#0f172a"
                          stroke="#2dd4bf"
                          strokeWidth="2"
                          className="cursor-move"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDragOp({ kind: 'vertex', roomId: b.roomId, vertexIdx: vi });
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (pts.length > 3) removeVertexAt(b.roomId, vi);
                          }}
                        />
                      ))}
                    </g>
                  )}

                  {/* 8-Point CAD Bounding Resize Handles when selected & NOT in vertex-only edit */}
                  {isSel && !b.locked && !showVertices && (
                    <g>
                      {([
                        { h: 'nw' as ResizeHandle, x: rx, y: ry, cur: 'cursor-nwse-resize' },
                        { h: 'n' as ResizeHandle, x: rx + rw / 2, y: ry, cur: 'cursor-ns-resize' },
                        { h: 'ne' as ResizeHandle, x: rx + rw, y: ry, cur: 'cursor-nesw-resize' },
                        { h: 'e' as ResizeHandle, x: rx + rw, y: ry + rh / 2, cur: 'cursor-ew-resize' },
                        { h: 'se' as ResizeHandle, x: rx + rw, y: ry + rh, cur: 'cursor-nwse-resize' },
                        { h: 's' as ResizeHandle, x: rx + rw / 2, y: ry + rh, cur: 'cursor-ns-resize' },
                        { h: 'sw' as ResizeHandle, x: rx, y: ry + rh, cur: 'cursor-nesw-resize' },
                        { h: 'w' as ResizeHandle, x: rx, y: ry + rh / 2, cur: 'cursor-ew-resize' },
                      ]).map((pt) => (
                        <rect
                          key={pt.h}
                          x={pt.x - 4}
                          y={pt.y - 4}
                          width="8"
                          height="8"
                          rx="1.5"
                          fill="#ffffff"
                          stroke="#0f766e"
                          strokeWidth="1.8"
                          className={pt.cur}
                          onPointerDown={handleHit(pt.h)}
                        />
                      ))}
                    </g>
                  )}
                </g>
              );
            })}

            {/* Overlap Highlight Hatching */}
            {overlapSet.rects.map((ov, i) => (
              <rect
                key={`ov-${i}`}
                x={ov.x * pxPerM}
                y={ov.y * pxPerM}
                width={ov.w * pxPerM}
                height={ov.h * pxPerM}
                fill="url(#massOverlap)"
                stroke="#dc2626"
                strokeWidth="1.2"
                className="pointer-events-none"
              />
            ))}

            {/* Adjacency Flow Verification Overlay */}
            {showAdjacency &&
              visibleMassing.map((a, i) =>
                visibleMassing.slice(i + 1).map((b) => {
                  const rel = matrix[makeMatrixKey(a.roomId, b.roomId)];
                  if (!rel) return null;
                  const touching = blocksTouch(a, b);
                  const ax = (a.xM + a.wM / 2) * pxPerM;
                  const ay = (a.yM + a.hM / 2) * pxPerM;
                  const bx = (b.xM + b.wM / 2) * pxPerM;
                  const by = (b.yM + b.hM / 2) * pxPerM;
                  if (rel === 'S') {
                    return (
                      <line
                        key={`ad-${a.roomId}-${b.roomId}`}
                        x1={ax}
                        y1={ay}
                        x2={bx}
                        y2={by}
                        stroke={touching ? '#0f766e' : '#d97706'}
                        strokeWidth={touching ? 2 : 1.6}
                        strokeDasharray={touching ? undefined : '4 3'}
                        opacity="0.72"
                        className="pointer-events-none"
                      />
                    );
                  }
                  if (rel === 'I' && touching) {
                    return (
                      <line
                        key={`ad-${a.roomId}-${b.roomId}`}
                        x1={ax}
                        y1={ay}
                        x2={bx}
                        y2={by}
                        stroke="#dc2626"
                        strokeWidth="2.4"
                        strokeDasharray="3 3"
                        className="pointer-events-none"
                      />
                    );
                  }
                  return null;
                })
              )}

            {/* Live Magnetic Alignment Guides (Emerald = Ground Floor Wall, Cyan = Sibling Block) */}
            {guides.map((g, idx) =>
              g.axis === 'x' ? (
                <g key={`gd-${idx}`} className="pointer-events-none">
                  <line
                    x1={g.posM * pxPerM}
                    y1={(viewMinY - 0.6) * pxPerM}
                    x2={g.posM * pxPerM}
                    y2={(viewMaxY + 0.6) * pxPerM}
                    stroke={g.isGroundWall ? '#059669' : '#0284c7'}
                    strokeWidth={g.isGroundWall ? 1.8 : 1.2}
                    strokeDasharray="4 3"
                  />
                  {g.isGroundWall && (
                    <text x={g.posM * pxPerM + 4} y={(viewMinY - 0.25) * pxPerM} fill="#047857" fontSize="7.5" fontFamily="monospace" fontWeight="800">
                      GF WALL
                    </text>
                  )}
                </g>
              ) : (
                <g key={`gd-${idx}`} className="pointer-events-none">
                  <line
                    x1={(viewMinX - 0.6) * pxPerM}
                    y1={g.posM * pxPerM}
                    x2={(viewMaxX + 0.6) * pxPerM}
                    y2={g.posM * pxPerM}
                    stroke={g.isGroundWall ? '#059669' : '#0284c7'}
                    strokeWidth={g.isGroundWall ? 1.8 : 1.2}
                    strokeDasharray="4 3"
                  />
                  {g.isGroundWall && (
                    <text x={(viewMinX - 0.5) * pxPerM} y={g.posM * pxPerM - 4} fill="#047857" fontSize="7.5" fontFamily="monospace" fontWeight="800">
                      GF WALL
                    </text>
                  )}
                </g>
              )
            )}
            {/* Live Free-Draw Custom Polygon Preview */}
            {drawPolyRoomId && draftPolyPts.length > 0 && (
              <g className="pointer-events-none">
                <polyline
                  points={[...draftPolyPts, ...(cursorPt ? [cursorPt] : [])]
                    .map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`)
                    .join(' ')}
                  fill="rgba(14,165,233,0.16)"
                  stroke="#0284c7"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                />
                {draftPolyPts.map(([px, py], i) => (
                  <circle
                    key={i}
                    cx={px * pxPerM}
                    cy={py * pxPerM}
                    r={i === 0 ? 7 : 4.5}
                    fill={i === 0 ? '#10b981' : '#0284c7'}
                    stroke="#ffffff"
                    strokeWidth="1.8"
                  />
                ))}
              </g>
            )}
          </svg>
        </div>

        {/* Bottom Status Bar */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span>Active: <strong>{visibleMassing.length}</strong>{hiddenMassing.length > 0 ? ` (${hiddenMassing.length} hidden)` : ''}</span>
            <span>
              {isFirstFloor ? 'FF' : 'GF'} Net: <strong>{massingNetSqFt.toLocaleString()} sf</strong> ({massingNetSqM} m²) · Est. Built-Up:{' '}
              <strong className="text-emerald-700">~{massingBuiltUp.toLocaleString()} sf</strong>
            </span>
            {hasGroundRefs && gfRefs.totalBuiltUpSqFt > 0 && (
              <span className="font-bold text-teal-800">
                G+1 Combined: ~{(massingBuiltUp + gfRefs.totalBuiltUpSqFt).toLocaleString()} sq.ft
              </span>
            )}
            <span className={overlapSet.ids.size > 0 ? 'font-bold text-rose-700' : 'font-bold text-emerald-700'}>
              {overlapSet.ids.size > 0 ? `⚠ ${overlapSet.rects.length} Overlap(s)` : '✓ Zero Overlaps'}
            </span>
          </div>
          <span className="font-sans text-[10px] text-slate-400">
            Shortcuts: <strong>R</strong> Swap W↔H · <strong>Arrows</strong> Nudge · <strong>Ctrl+Z</strong> Undo
          </span>
        </div>
      </div>

      {/* RIGHT: Massing Inspector, Exact Sq.Ft Summary & First Floor Wall-Match Assistant */}
      <div className="flex flex-col gap-3 lg:col-span-3">
        {/* Live Exact & Approx Sq.Ft Summary Card */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isFirstFloor ? 'Upper Floor Area Summary' : 'Massing Status'}
            </h3>
            <button onClick={onBackToBubbles} className="text-[10px] font-bold text-teal-700 hover:underline">
              ← Edit Bubbles
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-center font-mono">
            <div className="rounded border border-emerald-200 bg-emerald-50 p-2">
              <div className="text-sm font-bold text-emerald-900">~{massingBuiltUp.toLocaleString()} sf</div>
              <div className="font-sans text-[9px] font-semibold text-emerald-700">
                {isFirstFloor ? 'FF EST. BUILT-UP' : 'EST. BUILT-UP'}
              </div>
            </div>
            <div className="rounded border border-slate-200 bg-slate-50 p-2">
              <div className="text-sm font-bold text-slate-900">{massingNetSqFt.toLocaleString()} sf</div>
              <div className="font-sans text-[9px] text-slate-500">NET CARPET ({massingNetSqM} m²)</div>
            </div>
          </div>

          {hasGroundRefs && gfRefs.totalBuiltUpSqFt > 0 && (
            <div className="flex items-center justify-between rounded border border-teal-200 bg-teal-50/70 px-2.5 py-1.5 font-mono text-[10.5px] text-teal-950">
              <span className="font-sans font-semibold">GF ({gfRefs.totalBuiltUpSqFt.toLocaleString()}) + FF (~{massingBuiltUp.toLocaleString()})</span>
              <strong className="text-teal-800">~{(gfRefs.totalBuiltUpSqFt + massingBuiltUp).toLocaleString()} sf</strong>
            </div>
          )}

          {activeTarget > 0 && (
            <div className={`flex items-center justify-between rounded border px-2 py-1 text-[10.5px] font-bold ${massingStatus.badgeClass}`}>
              <span>vs Target ~{activeTarget.toLocaleString()} sf</span>
              <span className="font-mono">{massingStatus.label} ({massingStatus.pct}%)</span>
            </div>
          )}

          {overlapSet.ids.size > 0 ? (
            <div className="flex items-start gap-1.5 rounded border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              <span>Overlapping blocks detected — drag apart or click <strong>Separate Overlaps</strong>.</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-[11px] font-semibold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>Clean non-overlapping layout!</span>
            </div>
          )}
        </div>

        {/* Selected Rectangle Inspector + Below-Floor Exact Room Fit Suggestions */}
        <div className="flex-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Block Dimensions</h3>
            {selectedBlock && (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => toggleHideRoom(selectedBlock.roomId, true)}
                  className="flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                  title="Shelve this room for now (excluded from area & next stages; restore anytime)"
                >
                  <EyeOff className="h-3 w-3" /> Hide
                </button>
                <button
                  onClick={() => patchSelected({ locked: !selectedBlock.locked })}
                  className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                    selectedBlock.locked ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-600'
                  }`}
                >
                  {selectedBlock.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  {selectedBlock.locked ? 'Locked' : 'Unlocked'}
                </button>
              </div>
            )}
          </div>

          {selectedBlock && selectedRoom ? (
            <div className="space-y-3 text-xs">
              <div>
                <div className="text-sm font-bold text-slate-900">{selectedRoom.number}. {selectedRoom.name}</div>
                <div className="font-mono text-[11px] text-slate-600">
                  Exact Net: <strong className="text-slate-900">{getShapeAreaSqFt(selectedBlock)} sf</strong> ({getShapeAreaSqM(selectedBlock).toFixed(2)} m²) · Built-Up:{' '}
                  <strong className="text-emerald-700">~{Math.round(getShapeAreaSqFt(selectedBlock) * WALL_ALLOWANCE_FACTOR)} sf</strong>
                </div>
              </div>

              {/* CUSTOM SHAPE STUDIO: L-Shape, U-Shape, T-Shape, Chamfer & Free Polygon Corners! */}
              {!selectedBlock.locked && (
                <div className="space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/60 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-950">
                      <Shapes className="h-3.5 w-3.5 text-sky-700" /> Room Shape (L / U / Custom)
                    </span>
                    <button
                      onClick={() => setVertexEditMode((v) => !v)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                        vertexEditMode || (selectedBlock.polygon && selectedBlock.polygon.length >= 3)
                          ? 'bg-slate-900 text-teal-300'
                          : 'border border-sky-300 bg-white text-sky-900 hover:bg-sky-100'
                      }`}
                    >
                      {vertexEditMode || (selectedBlock.polygon && selectedBlock.polygon.length >= 3) ? 'Vertices ON' : 'Edit Corners'}
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1 font-mono text-[9.5px]">
                    {SHAPE_PRESET_BTNS.map((sp) => {
                      const active = (selectedBlock.shapeKind || 'rect') === sp.kind;
                      return (
                        <button
                          key={sp.kind}
                          onClick={() => applyShapePresetToSelected(sp.kind)}
                          className={`rounded border py-1 font-bold transition-all ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-teal-300'
                              : 'border-sky-200 bg-white text-slate-700 hover:border-sky-500 hover:bg-sky-100'
                          }`}
                        >
                          {sp.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-1.5 pt-0.5">
                    {drawPolyRoomId === selectedBlock.roomId ? (
                      <>
                        <button
                          onClick={() => finishDraftPolygon()}
                          disabled={draftPolyPts.length < 3}
                          className="flex-1 rounded bg-emerald-600 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                        >
                          Finish Shape ({draftPolyPts.length} pts)
                        </button>
                        <button
                          onClick={() => { setDrawPolyRoomId(null); setDraftPolyPts([]); }}
                          className="rounded border border-rose-300 bg-white px-2 py-1 text-[10px] font-bold text-rose-700"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => {
                          setDrawPolyRoomId(selectedBlock.roomId);
                          setDraftPolyPts([]);
                          onNotify?.('Click points on the canvas to trace ANY custom shape (inclined, triangle, irregular), then double-click or click the green start dot to close!');
                        }}
                        className="flex w-full items-center justify-center gap-1 rounded border border-sky-500 bg-white py-1 text-[10px] font-bold text-sky-900 hover:bg-sky-100"
                      >
                        <PenTool className="h-3 w-3" /> Draw Free Custom Polygon
                      </button>
                    )}
                  </div>
                  <div className="text-[9.5px] leading-snug text-sky-900/80">
                    Supports <strong>L, U, T, Circle, Arch, Triangle, Inclined, Octagon</strong> or any free polygon. Drag dark dots, click <strong>(+)</strong> on edges, or double-click a dot to delete.
                  </div>
                </div>
              )}

              {/* Void / Open-to-Below Area Exclusion Toggle (Prevents Double-Counting Stairwells on FF!) */}
              <label className="flex cursor-pointer items-center gap-2 rounded border border-rose-200 bg-rose-50/60 px-2.5 py-1.5 text-[10.5px] font-semibold text-rose-900">
                <input
                  type="checkbox"
                  checked={isExcludedVoidRoom(
                    { category: selectedRoom.category, floor: selectedRoom.floor ?? project.activeFloor, isStairVoid: selectedBlock.isStairVoid ?? selectedRoom.isStairVoid, excludeFromArea: selectedBlock.excludeFromArea ?? selectedRoom.excludeFromArea },
                    project.activeFloor
                  )}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setProject((prev) => ({
                      ...prev,
                      rooms: prev.rooms.map((rm) => (rm.id === selectedRoom.id ? { ...rm, excludeFromArea: checked } : rm)),
                      massing: prev.massing.map((b) => (b.roomId === selectedBlock.roomId ? { ...b, excludeFromArea: checked } : b)),
                    }));
                  }}
                  className="accent-rose-600"
                />
                Exclude from Floor Area (Stair Void / Double-Height)
              </label>

              {/* FIRST FLOOR EXCLUSIVE: Below-Floor Wall & Exact Room Match Box! */}
              {hasGroundRefs && selectedGroundAnalysis && (
                <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/60 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-teal-900">
                      <Building2 className="h-3.5 w-3.5 text-teal-700" /> Below-Floor Wall Match
                    </span>
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                      selectedGroundAnalysis.wallAlignedEdges === 4
                        ? 'bg-emerald-600 text-white'
                        : selectedGroundAnalysis.maxCantileverM > 0.25
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}>
                      {selectedGroundAnalysis.wallAlignedEdges}/4 Walls
                    </span>
                  </div>

                  {selectedGroundAnalysis.bestRoom && (
                    <div className="rounded bg-white px-2 py-1.5 text-[11px] border border-teal-100">
                      <div className="font-semibold text-slate-800">
                        Below: <strong className="text-teal-800">{selectedGroundAnalysis.bestRoom.name}</strong>
                      </div>
                      <div className="font-mono text-[10.5px] text-slate-600">
                        Exact Size: <strong>{selectedGroundAnalysis.bestRoom.wM.toFixed(2)}m × {selectedGroundAnalysis.bestRoom.hM.toFixed(2)}m</strong> ({selectedGroundAnalysis.bestRoom.sqFt} sq.ft)
                      </div>
                    </div>
                  )}

                  {selectedGroundAnalysis.maxCantileverM > 0.05 && (
                    <div className="text-[10px] font-semibold text-rose-700">
                      ⚠ Overhangs GF walls by {selectedGroundAnalysis.maxCantileverM.toFixed(2)}m (cantilever)
                    </div>
                  )}
                  {selectedGroundAnalysis.plumbingAligned && (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-sky-800">
                      <Droplets className="h-3 w-3 text-sky-600" /> Wet-over-Wet plumbing shaft aligned!
                    </div>
                  )}

                  {!selectedBlock.locked && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      {selectedGroundAnalysis.bestRoom && (
                        <button
                          onClick={() => handleFitSelectedToGroundRoom(selectedGroundAnalysis.bestRoom!)}
                          className="rounded bg-teal-700 px-2 py-1.5 text-[10px] font-bold text-white hover:bg-teal-800"
                        >
                          Fit Exact GF Room
                        </button>
                      )}
                      <button
                        onClick={handleSnapSelectedEdgesToGroundWalls}
                        className="rounded border border-teal-600 bg-white px-2 py-1.5 text-[10px] font-bold text-teal-900 hover:bg-teal-50"
                      >
                        Snap 4 Edges
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Width (m)</label>
                  <input
                    type="number"
                    step="0.15"
                    min="0.9"
                    value={selectedBlock.wM}
                    onChange={(e) => {
                      const wM = Math.max(0.9, round2(Number(e.target.value) || 1));
                      if (selectedBlock.lockArea) {
                        const hM = round2(Math.max(0.9, (selectedRoom.targetSqFt / SQFT_PER_SQM) / wM));
                        patchSelected({ wM, hM });
                      } else {
                        patchSelected({ wM });
                      }
                    }}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Length / Depth (m)</label>
                  <input
                    type="number"
                    step="0.15"
                    min="0.9"
                    value={selectedBlock.hM}
                    onChange={(e) => {
                      const hM = Math.max(0.9, round2(Number(e.target.value) || 1));
                      if (selectedBlock.lockArea) {
                        const wM = round2(Math.max(0.9, (selectedRoom.targetSqFt / SQFT_PER_SQM) / hM));
                        patchSelected({ wM, hM });
                      } else {
                        patchSelected({ hM });
                      }
                    }}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Origin X (m)</label>
                  <input
                    type="number"
                    step="0.15"
                    value={selectedBlock.xM}
                    onChange={(e) => patchSelected({ xM: round2(Number(e.target.value) || 0) })}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-semibold text-slate-500">Origin Y (m)</label>
                  <input
                    type="number"
                    step="0.15"
                    value={selectedBlock.yM}
                    onChange={(e) => patchSelected({ yM: round2(Number(e.target.value) || 0) })}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(selectedBlock.lockArea)}
                  onChange={(e) => patchSelected({ lockArea: e.target.checked })}
                  className="accent-teal-700"
                />
                Lock Target Area ({selectedRoom.targetSqFt} sf) while resizing
              </label>

              <button
                onClick={() => {
                  if (selectedBlock.polygon && selectedBlock.polygon.length >= 3) {
                    const rot = normalizeBlockFromPolygon(selectedBlock, rotatePolygon90(selectedBlock.polygon));
                    commitMassing((prev) => prev.map((b) => (b.roomId === selectedBlock.roomId ? rot : b)));
                  } else {
                    patchSelected({ wM: selectedBlock.hM, hM: selectedBlock.wM });
                  }
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded border border-slate-300 bg-white py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCw className="h-3.5 w-3.5" /> Swap Width ↔ Length (R)
              </button>

              {/* Quick List of All Ground Floor Rooms Below (1-Click Match Exact Room Size!) */}
              {hasGroundRefs && !selectedBlock.locked && gfRefs.rooms.length > 0 && (
                <div className="border-t border-slate-100 pt-2 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Click Any GF Room to Match Exact Size
                  </div>
                  <div className="max-h-[155px] space-y-1 overflow-y-auto pr-0.5">
                    {gfRefs.rooms.map((gr) => (
                      <button
                        key={gr.id}
                        onClick={() => handleFitSelectedToGroundRoom(gr)}
                        className="flex w-full items-center justify-between rounded border border-slate-200 bg-slate-50/70 px-2 py-1 text-left text-[10.5px] hover:border-teal-600 hover:bg-teal-50"
                      >
                        <span className="truncate font-semibold text-slate-800">
                          {gr.number}. {gr.name}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-bold text-teal-800">
                          {gr.wM.toFixed(1)}×{gr.hM.toFixed(1)}m · {gr.sqFt}sf
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 text-[11px] leading-relaxed text-slate-500">
              {hasGroundRefs ? (
                <>
                  <p>
                    <strong className="text-slate-800">Upper Floor Structural Assist Active:</strong> Drag or resize any First Floor rectangle and its edges will magnetically snap directly onto exact <strong className="text-emerald-700">Ground Floor load-bearing walls</strong>.
                  </p>
                  <p>
                    Select any FF room and click a dashed Ground Floor bay (or click <strong>Auto-Fit All to GF Walls</strong>) to match exact below-floor room measurements instantly.
                  </p>
                  {gfRefs.rooms.length > 0 && (
                    <div className="border-t border-slate-100 pt-2 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Ground Floor Reference Rooms ({gfRefs.rooms.length})
                      </div>
                      <div className="max-h-[180px] space-y-1 overflow-y-auto pr-0.5">
                        {gfRefs.rooms.map((gr) => {
                          const occ = occupiedGfIds.has(gr.id);
                          return (
                            <div
                              key={gr.id}
                              className={`flex items-center justify-between rounded border px-2 py-1 text-[10.5px] ${
                                occ ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span className="truncate font-semibold">{gr.name}</span>
                              <span className="font-mono text-[10px]">{gr.wM.toFixed(1)}×{gr.hM.toFixed(1)}m · {gr.sqFt}sf</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p>Click any room rectangle to edit its exact metric width & depth, lock its target sq.ft while stretching, or swap orientation.</p>
                  <p><strong>Pro Tip:</strong> Click <strong>Align Edges Flush</strong> once you are happy with the shape so your walls line up cleanly on the Stage 04 Structural Grid.</p>
                </>
              )}
            </div>
          )}
        </div>

        {/* HIDDEN / SHELVED ROOMS DRAWER (Add Back Anytime!) */}
        {hiddenMassing.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-950">
                <EyeOff className="h-3.5 w-3.5 text-amber-700" /> Hidden Rooms ({hiddenMassing.length})
              </span>
              <span className="font-mono text-[9.5px] text-amber-800">Excluded from area</span>
            </div>
            <div className="max-h-[130px] space-y-1 overflow-y-auto pr-0.5">
              {hiddenMassing.map((hb) => {
                const rm = rooms.find((r) => r.id === hb.roomId);
                if (!rm) return null;
                return (
                  <div
                    key={hb.roomId}
                    className="flex items-center justify-between rounded border border-amber-200 bg-white px-2 py-1 text-[10.5px]"
                  >
                    <span className="truncate font-semibold text-slate-700">
                      {rm.number}. {rm.name}{' '}
                      <span className="font-mono text-[9.5px] text-slate-400">({getShapeAreaSqFt(hb)} sf)</span>
                    </span>
                    <button
                      onClick={() => toggleHideRoom(hb.roomId, false)}
                      className="shrink-0 rounded bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-teal-800"
                    >
                      + Restore
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PRIMARY NEXT CTA -> STAGE 04: STRUCTURAL GRID, WALLS & OPENINGS */}
        <button
          onClick={onGenerateGridFromMassing}
          disabled={massing.length === 0}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-3 text-xs font-bold text-white shadow-sm hover:bg-slate-800 disabled:opacity-40"
        >
          Stage 04: Generate Grid from Rectangles <ArrowRight className="h-4 w-4 text-teal-400" />
        </button>
      </div>
    </div>
  );
};
