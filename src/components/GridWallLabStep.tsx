import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MousePointer2,
  Grid3X3,
  Square,
  DoorOpen,
  Trash2,
  Undo2,
  Redo2,
  FlipHorizontal,
  FlipVertical,
  ArrowRight,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Hand,
  Box,
  Layers,
  CheckCircle2,
  Wand2,
  Tag,
  Sparkles,
  Minus,
  Eye,
  EyeOff,
  RotateCcw,
  Scissors,
  Footprints,
  Shapes,
  PenTool,
  Fence,
} from 'lucide-react';
import {
  CADFloorPlan,
  FloorCutout,
  FloorFinish,
  GridLine,
  HandrailStyle,
  OpeningType,
  ProjectState,
  StructuralColumn,
  WallMaterial,
  StaircaseType,
  PlanRoomZone,
  RoomShapeKind,
  WallOpening,
  WallSegment,
  WallType,
} from '../types/architecture';
import { DEFAULT_FINISH_BY_CAT, FINISH_LABELS, ZONE_META } from '../utils/presets';
import {
  analyzeWallTopologyAndArea,
  autoClassifyBoundaryWalls,
  autoPlaceOpeningsOnWalls,
  bubbleCenterM,
  bubbleRadiusM,
  buildCADDirectlyFromMassing,
  buildRoomsAndWallsFromGrid,
  computeGridCells,
  createGridOverBubbles,
  fmtDim,
  getAreaStatus,
  getCADMetrics,
  getClientTargetSummary,
  getShapeAreaSqFt,
  getShapeAreaSqM,
  getShapePolygon,
  isExcludedVoidRoom,
  makePresetPolygon,
  polygonBounds,
  polygonCentroid,
  SQFT_PER_SQM,
  pointToSegmentDist,
  relabelGrids,
  round2,
  snapValue,
  splitWallAtOffset,
  wallLength,
  wallRectPoints,
} from '../utils/cadCompiler';
import { compassAtScreenAngle, makeMatrixKey, normalizeDeg } from '../utils/vastuEngine';
import { NorthCompassSVG } from './NorthCompassSVG';
import { StaircaseSVG } from './StaircaseSVG';
import { StaircaseStudioPanel } from './StaircaseStudioPanel';
import { FloorCutoutSVG } from './FloorCutoutSVG';
import { createStaircaseFromCatalog, fitStaircaseToRoom } from '../utils/staircaseEngine';
import { autoPopulateFurnitureForCAD, fitPlotAndLandscapeToCAD } from '../utils/furnitureLibrary';

interface GridWallLabStepProps {
  project: ProjectState;
  setProject: React.Dispatch<React.SetStateAction<ProjectState>>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBackToMassing: () => void;
  onNext: () => void;
  groundOverlayWalls?: WallSegment[];
}

type SubPhase = 'grid' | 'walls' | 'openings';
type CADTool = 'select' | 'pan' | 'gridX' | 'gridY' | 'cell' | 'polyRoom' | 'segment' | 'wall' | 'split' | 'column' | 'opening' | 'staircase' | 'cutout';

type Selection =
  | { kind: 'grid'; id: string }
  | { kind: 'cell'; key: string }
  | { kind: 'column'; id: string }
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'stair'; id: string }
  | { kind: 'cutout'; id: string }
  | null;

const OPENING_PRESETS: { type: OpeningType; tag: string; label: string; widthM: number; heightM: number; sillM: number }[] = [
  { type: 'main_door', tag: 'MD', label: 'Main Door (1.25m)', widthM: 1.25, heightM: 2.1, sillM: 0 },
  { type: 'door', tag: 'D1', label: 'Room Door (0.95m)', widthM: 0.95, heightM: 2.1, sillM: 0 },
  { type: 'door', tag: 'D2', label: 'Toilet Door (0.75m)', widthM: 0.75, heightM: 2.1, sillM: 0 },
  { type: 'sliding_door', tag: 'SL', label: 'Sliding Glass (2.2m)', widthM: 2.2, heightM: 2.1, sillM: 0 },
  { type: 'arch', tag: 'AR', label: 'Open Arch (1.6m)', widthM: 1.6, heightM: 2.1, sillM: 0 },
  { type: 'window', tag: 'W1', label: 'Window (1.5m)', widthM: 1.5, heightM: 1.35, sillM: 0.85 },
  { type: 'window', tag: 'W2', label: 'Wide Window (2.0m)', widthM: 2.0, heightM: 1.45, sillM: 0.7 },
  { type: 'ventilator', tag: 'V1', label: 'Ventilator (0.65m)', widthM: 0.65, heightM: 0.5, sillM: 1.85 },
  { type: 'jali_screen', tag: 'J1', label: 'Terracotta Jali (1.3m)', widthM: 1.3, heightM: 2.1, sillM: 0.2 },
];

const WALL_PRESETS: { type: WallType; thicknessM: number; heightM: number; material: WallMaterial; label: string; railingStyle?: HandrailStyle }[] = [
  { type: 'exterior', thicknessM: 0.23, heightM: 3.0, material: 'laterite', label: 'Ext 230' },
  { type: 'cavity', thicknessM: 0.30, heightM: 3.0, material: 'porotherm', label: 'West 300' },
  { type: 'interior', thicknessM: 0.115, heightM: 3.0, material: 'brick', label: 'Int 115' },
  { type: 'low', thicknessM: 0.115, heightM: 0.45, material: 'laterite', label: 'Low Curb' },
  { type: 'railing', thicknessM: 0.08, heightM: 1.05, material: 'railing', label: 'Railing', railingStyle: 'glass_wood' },
  { type: 'jali', thicknessM: 0.15, heightM: 2.8, material: 'jali', label: 'Jali' },
];

interface GridSegmentHit {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dist: number;
}

export const GridWallLabStep: React.FC<GridWallLabStepProps> = ({
  project,
  setProject,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBackToMassing,
  onNext,
  groundOverlayWalls = [],
}) => {
  const { site, rooms, matrix, massing, cad } = project;
  const northAngle = normalizeDeg(site.northAngle || 0);

  // Smart default phase: if walls already exist (e.g. Reference Villa), open in 'walls'; otherwise start in 'grid' over bubbles!
  const [phase, setPhase] = useState<SubPhase>(cad.walls.length > 0 ? 'walls' : 'grid');
  const [tool, setTool] = useState<CADTool>('select');
  const [unit, setUnit] = useState<'m' | 'ft' | 'mm'>('m');
  const [snapStep, setSnapStep] = useState<number>(0.15);
  const [ortho, setOrtho] = useState(true);
  const [followGrid, setFollowGrid] = useState(true);
  const [selection, setSelection] = useState<Selection>(null);

  // Bubble Underlay controls (trace paper right under the structural grid!)
  const [showMassingTrace, setShowMassingTrace] = useState(massing.length > 0);
  const [showBubbles, setShowBubbles] = useState(massing.length === 0);
  const [bubbleOpacity, setBubbleOpacity] = useState(cad.walls.length > 0 ? 0.32 : 0.65);
  const [showMatrixLinks, setShowMatrixLinks] = useState(true);
  const [showCellBadges, setShowCellBadges] = useState(true);

  // Active drafting presets
  const [wallPresetIdx, setWallPresetIdx] = useState(0);
  const [openingPresetIdx, setOpeningPresetIdx] = useState(5);

  // Pan & Zoom
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Drafting cursor & state
  const [wallStart, setWallStart] = useState<{ xM: number; yM: number } | null>(null);
  const [cursorM, setCursorM] = useState<{ xM: number; yM: number }>({ xM: 0, yM: 0 });
  const [typedLength, setTypedLength] = useState<string>('');
  const [polyRoomTargetId, setPolyRoomTargetId] = useState<string>(rooms[0]?.id || '');
  const [polyDraftPts, setPolyDraftPts] = useState<[number, number][]>([]);
  const [dragState, setDragState] = useState<
    | { kind: 'grid'; id: string; axis: 'x' | 'y' }
    | { kind: 'wallEnd'; id: string; end: 1 | 2 }
    | { kind: 'opening'; id: string }
    | { kind: 'stairMove'; id: string; dx: number; dy: number }
    | { kind: 'stairRotate'; id: string }
    | { kind: 'cutoutMove'; id: string; dx: number; dy: number }
    | { kind: 'cutoutResize'; id: string; handle: 'nw' | 'ne' | 'se' | 'sw'; orig: FloorCutout }
    | null
  >(null);

  const prevGridPosRef = useRef<number>(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 2800);
  };

  // Non-passive wheel zoom so Chrome never logs passive listener warnings
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        setZoom((z) => Math.max(0.45, Math.min(3.2, Math.round(z * factor * 100) / 100)));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // AutoCAD-style Direct Distance Entry (type exact meters while drawing a wall + Enter!) & keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        setWallStart(null);
        setTypedLength('');
        setTypedLength('');
        setTool('select');
        return;
      }

      if (tool === 'wall' && wallStart) {
        if (/^[0-9.]$/.test(e.key)) {
          e.preventDefault();
          setTypedLength((prev) => (prev.length < 7 ? prev + e.key : prev));
          return;
        }
        if (e.key === 'Backspace') {
          e.preventDefault();
          setTypedLength((prev) => prev.slice(0, -1));
          return;
        }
        if (e.key === 'Enter' && typedLength) {
          e.preventDefault();
          const dist = parseFloat(typedLength);
          if (Number.isFinite(dist) && dist >= 0.3 && dist <= 50) {
            let dx = cursorM.xM - wallStart.xM;
            let dy = cursorM.yM - wallStart.yM;
            if (ortho) {
              if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
              else dx = 0;
            }
            const len = Math.hypot(dx, dy) || 1;
            const tx = round2(wallStart.xM + (dx / len) * dist);
            const ty = round2(wallStart.yM + (dy / len) * dist);
            const wp = WALL_PRESETS[wallPresetIdx];
            const nw: WallSegment = {
              id: `w-${Date.now()}`,
              x1: wallStart.xM,
              y1: wallStart.yM,
              x2: tx,
              y2: ty,
              thicknessM: wp.thicknessM,
              heightM: wp.heightM,
              type: wp.type,
              material: wp.material,
              ...(wp.railingStyle ? { railingStyle: wp.railingStyle } : {}),
            };
            commitCAD((prev) => ({ ...prev, walls: [...prev.walls, nw] }));
            setSelection({ kind: 'wall', id: nw.id });
            setWallStart({ xM: tx, yM: ty }); // Chain next wall continuously like AutoCAD!
            setTypedLength('');
            flash(`Placed exact ${dist.toFixed(2)}m wall (continue chaining or press Esc)`);
          }
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, wallStart, typedLength, cursorM, ortho, wallPresetIdx]);

  const commitCAD = (updater: (prev: CADFloorPlan) => CADFloorPlan) => {
    setProject((prev) => ({ ...prev, cad: updater(prev.cad) }));
  };

  const silentUpdateCAD = (updater: (prev: CADFloorPlan) => CADFloorPlan) => {
    setProject((prev) => ({ ...prev, cad: updater(prev.cad) }));
  };

  const houseW = Math.max(4.5, site.houseWidthM || 10);
  const houseH = Math.max(4.5, site.houseLengthM || 12);

  const sortedX = useMemo(() => [...cad.gridsX].sort((a, b) => a.posM - b.posM), [cad.gridsX]);
  const sortedY = useMemo(() => [...cad.gridsY].sort((a, b) => a.posM - b.posM), [cad.gridsY]);

  const cells = useMemo(() => computeGridCells(cad, rooms, site), [cad, rooms, site]);
  const metrics = useMemo(() => getCADMetrics(cad), [cad]);
  const wallTopo = useMemo(() => analyzeWallTopologyAndArea(cad, project.activeFloor), [cad, project.activeFloor]);
  const areaSummary = useMemo(() => getClientTargetSummary(site, rooms, cad), [site, rooms, cad]);
  const stage3BuiltUp = cad.rooms.length > 0 ? areaSummary.cadBuiltUpSqFt : areaSummary.gridBayBuiltUpSqFt;
  const stage3Status = getAreaStatus(stage3BuiltUp, areaSummary.clientGfSqFt);

  const separationStats = useMemo(() => {
    const singleCells = cells.filter((c) => c.status === 'single').length;
    const collisionCells = cells.filter((c) => c.status === 'collision').length;
    const emptyCells = cells.filter((c) => c.status === 'empty').length;
    const assignedRoomIds = new Set(cells.filter((c) => c.assignedRoomId).map((c) => c.assignedRoomId!));
    const missingRooms = rooms.filter((r) => !assignedRoomIds.has(r.id));
    return { singleCells, collisionCells, emptyCells, assignedCount: assignedRoomIds.size, missingRooms };
  }, [cells, rooms]);

  // Viewport bounds cover house envelope + grids + walls + labels
  const bounds = useMemo(() => {
    const xs = [0, houseW, ...cad.gridsX.map((g) => g.posM), ...cad.walls.flatMap((w) => [w.x1, w.x2])];
    const ys = [0, houseH, ...cad.gridsY.map((g) => g.posM), ...cad.walls.flatMap((w) => [w.y1, w.y2])];
    const minX = Math.min(...xs) - 2.6;
    const maxX = Math.max(...xs) + 2.4;
    const minY = Math.min(...ys) - 2.5;
    const maxY = Math.max(...ys) + 2.2;
    return { minX, maxX, minY, maxY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };
  }, [houseW, houseH, cad.gridsX, cad.gridsY, cad.walls]);

  const pxPerM = 46;
  const vbW = (bounds.w * pxPerM) / zoom;
  const vbH = (bounds.h * pxPerM) / zoom;
  const centerX = ((bounds.minX + bounds.maxX) / 2) * pxPerM;
  const centerY = ((bounds.minY + bounds.maxY) / 2) * pxPerM;
  const vbX = centerX - vbW / 2 - pan.x;
  const vbY = centerY - vbH / 2 - pan.y;

  const snap = (v: number) => snapValue(v, snapStep);

  const clientToMeters = (e: { clientX: number; clientY: number }) => {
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

  // Snap cursor to nearest grid intersection or wall endpoint (for drawing walls & placing columns)
  const snapPointToGrid = (xM: number, yM: number, tol = 0.45): { xM: number; yM: number; snapped: boolean } => {
    let bx = snap(xM);
    let by = snap(yM);
    let snappedX = false;
    let snappedY = false;
    let bestDx = tol;
    let bestDy = tol;

    for (const g of sortedX) {
      const d = Math.abs(g.posM - xM);
      if (d < bestDx) {
        bestDx = d;
        bx = g.posM;
        snappedX = true;
      }
    }
    for (const g of sortedY) {
      const d = Math.abs(g.posM - yM);
      if (d < bestDy) {
        bestDy = d;
        by = g.posM;
        snappedY = true;
      }
    }
    // Also snap to existing wall endpoints
    for (const w of cad.walls) {
      if (Math.hypot(w.x1 - xM, w.y1 - yM) < tol) return { xM: w.x1, yM: w.y1, snapped: true };
      if (Math.hypot(w.x2 - xM, w.y2 - yM) < tol) return { xM: w.x2, yM: w.y2, snapped: true };
    }
    return { xM: round2(bx), yM: round2(by), snapped: snappedX || snappedY };
  };

  // Hover nearest grid segment (for fast 1-click Segment Wall Toggle tool)
  const hoveredGridSegment = useMemo<GridSegmentHit | null>(() => {
    if (tool !== 'segment') return null;
    let best: GridSegmentHit | null = null;
    // Horizontal grid segments
    for (const gy of sortedY) {
      for (let i = 0; i < sortedX.length - 1; i++) {
        const x1 = sortedX[i].posM;
        const x2 = sortedX[i + 1].posM;
        if (cursorM.xM >= x1 - 0.1 && cursorM.xM <= x2 + 0.1) {
          const d = Math.abs(cursorM.yM - gy.posM);
          if (d < 0.45 && (!best || d < best.dist)) {
            best = { x1, y1: gy.posM, x2, y2: gy.posM, dist: d };
          }
        }
      }
    }
    // Vertical grid segments
    for (const gx of sortedX) {
      for (let j = 0; j < sortedY.length - 1; j++) {
        const y1 = sortedY[j].posM;
        const y2 = sortedY[j + 1].posM;
        if (cursorM.yM >= y1 - 0.1 && cursorM.yM <= y2 + 0.1) {
          const d = Math.abs(cursorM.xM - gx.posM);
          if (d < 0.45 && (!best || d < best.dist)) {
            best = { x1: gx.posM, y1, x2: gx.posM, y2, dist: d };
          }
        }
      }
    }
    return best;
  }, [tool, cursorM, sortedX, sortedY]);

  // Hover nearest wall host for opening snap placement
  const hoveredOpeningHost = useMemo(() => {
    if (tool !== 'opening') return null;
    let best: { wall: WallSegment; offsetM: number; dist: number; qx: number; qy: number } | null = null;
    for (const w of cad.walls) {
      const hit = pointToSegmentDist(cursorM.xM, cursorM.yM, w);
      if (hit.dist < 0.7 && (!best || hit.dist < best.dist)) {
        best = { wall: w, offsetM: round2(hit.offsetM), dist: hit.dist, qx: hit.qx, qy: hit.qy };
      }
    }
    return best;
  }, [tool, cursorM, cad.walls]);

  const snappedColumnPt = useMemo(() => {
    if (tool !== 'column') return null;
    return snapPointToGrid(cursorM.xM, cursorM.yM, 0.7);
  }, [tool, cursorM, sortedX, sortedY, cad.walls, snapStep]);

  const switchPhase = (next: SubPhase) => {
    setPhase(next);
    setWallStart(null);
    if (next === 'grid') {
      setShowBubbles(true);
      if (bubbleOpacity < 0.35) setBubbleOpacity(0.62);
      setTool('select');
    } else if (next === 'walls') {
      setTool(cad.walls.length > 0 ? 'segment' : 'select');
    } else {
      setTool('opening');
      if (bubbleOpacity > 0.35) setBubbleOpacity(0.24);
    }
  };

  // Core Stage 3 Actions
  const handleAutoFitGrid = () => {
    const fitted = createGridOverBubbles(site, rooms, cad.trees);
    commitCAD((prev) => ({
      ...prev,
      gridsX: fitted.gridsX,
      gridsY: fitted.gridsY,
      cellAssignments: {},
      // keep existing walls only if user wants? safer to clear stale walls if they re-fit the grid over new bubbles
      walls: [],
      columns: [],
      rooms: [],
      openings: [],
    }));
    setSelection(null);
    setShowBubbles(true);
    setBubbleOpacity(0.65);
    setPhase('grid');
    flash(`Auto-fitted ${fitted.gridsX.length}×${fitted.gridsY.length} grid directly over your bubbles!`);
  };

  const handleBuildWallsFromGrid = () => {
    const built = buildRoomsAndWallsFromGrid(site, rooms, cad, true);
    const furn = autoPopulateFurnitureForCAD(built);
    const fit = fitPlotAndLandscapeToCAD(site, built);
    const nextCad: CADFloorPlan = {
      ...built,
      furniture: furn,
      trees: fit.trees,
      legendPos: fit.legendPos,
      labelOffsets: {},
    };
    setProject((prev) => ({
      ...prev,
      site: { ...prev.site, plotCorners: fit.plotCorners },
      cad: nextCad,
    }));
    setPhase('walls');
    setBubbleOpacity(0.28);
    setTool('segment');
    setSelection(null);
    flash(`Built ${built.rooms.length} rooms, ${built.walls.length} walls, ${built.columns.length} cols & ${furn.length} furniture items!`);
  };

  const handleBuildWallsFromShapes = () => {
    const built = buildCADDirectlyFromMassing(site, rooms, matrix, massing, cad.trees);
    const furn = autoPopulateFurnitureForCAD(built);
    const fit = fitPlotAndLandscapeToCAD(site, built);
    const nextCad: CADFloorPlan = {
      ...built,
      furniture: furn,
      staircases: cad.staircases || [],
      cutouts: cad.cutouts || [],
      trees: fit.trees,
      legendPos: fit.legendPos,
      labelOffsets: {},
    };
    setProject((prev) => ({
      ...prev,
      site: { ...prev.site, plotCorners: fit.plotCorners },
      cad: nextCad,
    }));
    setPhase('walls');
    setBubbleOpacity(0.24);
    setTool('select');
    setSelection(null);
    flash(`Built ${built.rooms.length} custom-shape rooms & ${built.walls.length} exact polygon walls!`);
  };

  const commitPolygonRoomShape = (roomId: string, pts: [number, number][], shapeKind: RoomShapeKind = 'custom') => {
    const rm = rooms.find((r) => r.id === roomId);
    if (!rm || pts.length < 3) return;
    const b = polygonBounds(pts);
    const areaSqM = round2(getShapeAreaSqM({ ...b, polygon: pts }));
    const newZone: PlanRoomZone = {
      id: rm.id,
      number: rm.number,
      name: rm.name,
      category: rm.category,
      zone: rm.zone,
      xM: b.xM,
      yM: b.yM,
      wM: b.wM,
      hM: b.hM,
      polygon: pts,
      shapeKind,
      exactAreaSqM: areaSqM,
      isStairVoid: rm.isStairVoid,
      excludeFromArea: rm.excludeFromArea,
      floorFinish: DEFAULT_FINISH_BY_CAT[rm.category] || 'vitrified',
      levelM: rm.category === 'toilet' ? 0.42 : rm.category === 'sitout' ? 0.3 : 0.45,
      showFurniture: true,
    };

    // Build perimeter walls for this custom shape (avoiding exact duplicate walls)
    const wp = WALL_PRESETS[wallPresetIdx];
    const newWalls: WallSegment[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if (Math.hypot(x2 - x1, y2 - y1) < 0.12) continue;
      const dup = cad.walls.some(
        (w) =>
          (Math.hypot(w.x1 - x1, w.y1 - y1) < 0.08 && Math.hypot(w.x2 - x2, w.y2 - y2) < 0.08) ||
          (Math.hypot(w.x1 - x2, w.y1 - y2) < 0.08 && Math.hypot(w.x2 - x1, w.y2 - y1) < 0.08)
      );
      if (!dup) {
        newWalls.push({
          id: `prw-${Date.now()}-${i}`,
          x1,
          y1,
          x2,
          y2,
          thicknessM: wp.thicknessM,
          heightM: wp.heightM,
          type: wp.type,
          material: wp.material,
        });
      }
    }

    setProject((prev) => ({
      ...prev,
      massing: prev.massing.some((m) => m.roomId === rm.id)
        ? prev.massing.map((m) => (m.roomId === rm.id ? { ...m, ...b, polygon: pts, shapeKind } : m))
        : [...prev.massing, { roomId: rm.id, ...b, polygon: pts, shapeKind }],
      cad: {
        ...prev.cad,
        rooms: [...prev.cad.rooms.filter((r) => r.id !== rm.id), newZone],
        walls: [...prev.cad.walls, ...newWalls],
      },
    }));
    setPolyDraftPts([]);
    setSelection({ kind: 'room', id: rm.id });
    flash(`Created ${shapeKind.toUpperCase()} room "${rm.name}" (${Math.round(areaSqM * SQFT_PER_SQM)} sq.ft exact) + ${newWalls.length} walls!`);
  };

  const handleInsertPresetShapeRoom = (kind: RoomShapeKind) => {
    const targetId = polyRoomTargetId || rooms[0]?.id;
    const rm = rooms.find((r) => r.id === targetId);
    if (!rm) {
      flash('Add a room in Stage 01 first.');
      return;
    }
    const existing = massing.find((m) => m.roomId === rm.id) || cad.rooms.find((r) => r.id === rm.id);
    const areaM2 = Math.max(4, (rm.targetSqFt || 120) / SQFT_PER_SQM);
    const side = round2(Math.sqrt(areaM2));
    const bx = existing ? existing.xM : round2(Math.max(0.5, houseW / 2 - side / 2));
    const by = existing ? existing.yM : round2(Math.max(0.5, houseH / 2 - side / 2));
    const bw = existing ? existing.wM : side;
    const bh = existing ? existing.hM : side;
    const poly = makePresetPolygon(kind, bx, by, bw, bh) || [
      [bx, by],
      [round2(bx + bw), by],
      [round2(bx + bw), round2(by + bh)],
      [bx, round2(by + bh)],
    ];
    commitPolygonRoomShape(rm.id, poly, kind);
  };

  const handleAddFloorCutout = () => {
    const st = (cad.staircases || [])[0];
    const wM = 2.1;
    const hM = 2.6;
    const xM = st ? round2(st.xM - wM / 2) : round2(houseW / 2 - wM / 2);
    const yM = st ? round2(st.yM - hM / 2) : round2(houseH / 2 - hM / 2);
    const newCut: FloorCutout = {
      id: `cut-${Date.now()}`,
      label: project.activeFloor === 'first' ? 'LANDING CUT' : 'FLOOR VOID',
      xM,
      yM,
      wM,
      hM,
      railingEdges: [true, true, false, true],
      railingStyle: 'glass_wood',
      railingHeightM: 1.05,
      excludeFromArea: true,
    };
    commitCAD((prev) => ({ ...prev, cutouts: [...(prev.cutouts || []), newCut] }));
    setSelection({ kind: 'cutout', id: newCut.id });
    setTool('cutout');
    flash('Added manual floor slab cutout with protective handrails — drag corners to cut & click edges to toggle rails!');
  };

  const handleAutoOpenings = () => {
    if (!cad.walls.length) {
      flash('Build or draw walls first before adding doors & windows.');
      return;
    }
    const ops = autoPlaceOpeningsOnWalls(site, rooms, matrix, cad);
    const nextWithOps = { ...cad, openings: ops };
    const furn = autoPopulateFurnitureForCAD(nextWithOps);
    commitCAD((prev) => ({ ...prev, openings: ops, furniture: furn }));
    setPhase('openings');
    setSelection(null);
    flash(`Auto-placed ${ops.length} smart openings from your Matrix & West-sun rules!`);
  };

  const handleAutoClassifyBoundary = () => {
    if (!cad.walls.length) {
      flash('Draw or build walls first.');
      return;
    }
    const { walls: classified, report } = autoClassifyBoundaryWalls(site, cad, project.activeFloor);
    commitCAD((prev) => ({ ...prev, walls: classified }));
    flash(
      report.hasOpenGap
        ? `Classified ${report.boundaryWallIds.length} boundary & ${report.sitoutEdgeWallIds.length} sitout walls — note: outer wall loop has an open gap!`
        : `Auto-classified ${report.boundaryWallIds.length} outer boundary walls, ${report.sitoutEdgeWallIds.length} sitout/balcony edges & ${report.interiorWallIds.length} interior walls · Exact Enclosed Area: ${report.enclosedNetSqFt + report.semiOpenSqFt} sf net (~${report.totalBuiltUpSqFt} sf built-up)!`
    );
  };

  const handleAutoRelabel = () => {
    commitCAD((prev) => {
      const { gridsX, gridsY } = relabelGrids(prev.gridsX, prev.gridsY);
      return { ...prev, gridsX, gridsY };
    });
    flash('Relabeled grids sequentially (A, B, C… / 1, 2, 3…).');
  };

  const handleAutoColumns = () => {
    commitCAD((prev) => {
      const cols: StructuralColumn[] = [];
      let n = 1;
      for (const gx of sortedX) {
        for (const gy of sortedY) {
          const touchesWall =
            prev.walls.length === 0
              ? true
              : prev.walls.some(
                  (w) =>
                    (Math.hypot(w.x1 - gx.posM, w.y1 - gy.posM) < 0.06 ||
                      Math.hypot(w.x2 - gx.posM, w.y2 - gy.posM) < 0.06) &&
                    w.type !== 'low'
                );
          if (!touchesWall) continue;
          cols.push({ id: `col-${n}`, label: `C${n}`, xM: gx.posM, yM: gy.posM, wM: 0.23, dM: 0.3, shape: 'rect' });
          n++;
        }
      }
      return { ...prev, columns: cols };
    });
    flash('Placed RCC columns at structural wall intersections.');
  };

  const handleClearWallsAndOpenings = () => {
    commitCAD((prev) => ({ ...prev, walls: [], openings: [], columns: [], rooms: [] }));
    setSelection(null);
    setPhase('grid');
    setShowBubbles(true);
    setBubbleOpacity(0.65);
    flash('Cleared walls & openings — arrange your grid freely over the bubbles.');
  };

  // SVG Pointer Events
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = clientToMeters(e);

    if (tool === 'pan' || e.button === 1) {
      setPanning({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
      return;
    }

    if (tool === 'polyRoom') {
      const sp = snapPointToGrid(raw.xM, raw.yM, 0.25);
      let tx = sp.xM;
      let ty = sp.yM;
      if (ortho && polyDraftPts.length > 0) {
        const last = polyDraftPts[polyDraftPts.length - 1];
        if (Math.abs(tx - last[0]) >= Math.abs(ty - last[1])) ty = last[1];
        else tx = last[0];
      }
      if (polyDraftPts.length >= 3 && Math.hypot(tx - polyDraftPts[0][0], ty - polyDraftPts[0][1]) < 0.35) {
        commitPolygonRoomShape(polyRoomTargetId || rooms[0]?.id || '', polyDraftPts, 'custom');
        return;
      }
      setPolyDraftPts((prev) => [...prev, [round2(tx), round2(ty)]]);
      return;
    }

    if (tool === 'gridX') {
      const pos = snap(raw.xM);
      if (sortedX.some((g) => Math.abs(g.posM - pos) < 0.35)) {
        flash('Gridline too close to an existing vertical grid.');
        return;
      }
      const newId = `gx-${Date.now()}`;
      const newG: GridLine = { id: newId, label: '?', axis: 'x', posM: pos };
      commitCAD((prev) => {
        const next = relabelGrids([...prev.gridsX, newG], prev.gridsY);
        return { ...prev, gridsX: next.gridsX };
      });
      setSelection({ kind: 'grid', id: newId });
      return;
    }

    if (tool === 'gridY') {
      const pos = snap(raw.yM);
      if (sortedY.some((g) => Math.abs(g.posM - pos) < 0.35)) {
        flash('Gridline too close to an existing horizontal grid.');
        return;
      }
      const newId = `gy-${Date.now()}`;
      const newG: GridLine = { id: newId, label: '?', axis: 'y', posM: pos };
      commitCAD((prev) => {
        const next = relabelGrids(prev.gridsX, [...prev.gridsY, newG]);
        return { ...prev, gridsY: next.gridsY };
      });
      setSelection({ kind: 'grid', id: newId });
      return;
    }

    if (tool === 'segment' && hoveredGridSegment) {
      const s = hoveredGridSegment;
      const existing = cad.walls.find(
        (w) =>
          (Math.hypot(w.x1 - s.x1, w.y1 - s.y1) < 0.08 && Math.hypot(w.x2 - s.x2, w.y2 - s.y2) < 0.08) ||
          (Math.hypot(w.x1 - s.x2, w.y1 - s.y2) < 0.08 && Math.hypot(w.x2 - s.x1, w.y2 - s.y1) < 0.08)
      );
      if (existing) {
        commitCAD((prev) => ({
          ...prev,
          walls: prev.walls.filter((w) => w.id !== existing.id),
          openings: prev.openings.filter((o) => o.wallId !== existing.id),
        }));
        if (selection?.kind === 'wall' && selection.id === existing.id) setSelection(null);
      } else {
        const wp = WALL_PRESETS[wallPresetIdx];
        const nw: WallSegment = {
          id: `w-${Date.now()}`,
          x1: s.x1,
          y1: s.y1,
          x2: s.x2,
          y2: s.y2,
          thicknessM: wp.thicknessM,
          heightM: wp.heightM,
          type: wp.type,
          material: wp.material,
          ...(wp.railingStyle ? { railingStyle: wp.railingStyle } : {}),
        };
        commitCAD((prev) => ({ ...prev, walls: [...prev.walls, nw] }));
        setSelection({ kind: 'wall', id: nw.id });
      }
      return;
    }

    if (tool === 'wall') {
      const sp = snapPointToGrid(raw.xM, raw.yM, 0.45);
      if (!wallStart) {
        setWallStart({ xM: sp.xM, yM: sp.yM });
      } else {
        let tx = sp.xM;
        let ty = sp.yM;
        if (ortho) {
          if (Math.abs(tx - wallStart.xM) >= Math.abs(ty - wallStart.yM)) ty = wallStart.yM;
          else tx = wallStart.xM;
        }
        if (Math.hypot(tx - wallStart.xM, ty - wallStart.yM) >= 0.3) {
          const wp = WALL_PRESETS[wallPresetIdx];
          const nw: WallSegment = {
            id: `w-${Date.now()}`,
            x1: wallStart.xM,
            y1: wallStart.yM,
            x2: tx,
            y2: ty,
            thicknessM: wp.thicknessM,
            heightM: wp.heightM,
            type: wp.type,
            material: wp.material,
          };
          commitCAD((prev) => ({ ...prev, walls: [...prev.walls, nw] }));
          setSelection({ kind: 'wall', id: nw.id });
        }
        setWallStart(null);
        setTypedLength('');
      }
      return;
    }

    if (tool === 'split') {
      let hitWall: WallSegment | null = null;
      let hitOff = 0;
      let minDist = 0.55;
      for (const w of cad.walls) {
        const h = pointToSegmentDist(raw.xM, raw.yM, w);
        if (h.dist < minDist) {
          minDist = h.dist;
          hitWall = w;
          hitOff = snap(h.offsetM);
        }
      }
      if (hitWall) {
        const res = splitWallAtOffset(hitWall, hitOff, cad.openings);
        if (res) {
          commitCAD((prev) => ({
            ...prev,
            walls: [...prev.walls.filter((w) => w.id !== hitWall!.id), ...res.walls],
            openings: res.openings,
          }));
          setSelection({ kind: 'wall', id: res.walls[0].id });
          flash(`Split wall at ${hitOff.toFixed(2)}m`);
        } else {
          flash('Click further from wall endpoints to split cleanly.');
        }
      }
      return;
    }

    if (tool === 'column' && snappedColumnPt) {
      const exists = cad.columns.find((c) => Math.hypot(c.xM - snappedColumnPt.xM, c.yM - snappedColumnPt.yM) < 0.25);
      if (exists) {
        commitCAD((prev) => ({ ...prev, columns: prev.columns.filter((c) => c.id !== exists.id) }));
        setSelection(null);
      } else {
        const col: StructuralColumn = {
          id: `col-${Date.now()}`,
          label: `C${cad.columns.length + 1}`,
          xM: snappedColumnPt.xM,
          yM: snappedColumnPt.yM,
          wM: 0.23,
          dM: 0.3,
          shape: 'rect',
        };
        commitCAD((prev) => ({ ...prev, columns: [...prev.columns, col] }));
        setSelection({ kind: 'column', id: col.id });
      }
      return;
    }

    if (tool === 'opening' && hoveredOpeningHost) {
      const pr = OPENING_PRESETS[openingPresetIdx];
      const wLen = wallLength(hoveredOpeningHost.wall);
      const clampedW = Math.min(pr.widthM, Math.max(0.45, wLen - 0.1));
      const clampedOff = Math.max(clampedW / 2, Math.min(wLen - clampedW / 2, hoveredOpeningHost.offsetM));
      const op: WallOpening = {
        id: `op-${Date.now()}`,
        wallId: hoveredOpeningHost.wall.id,
        tag: pr.tag,
        type: pr.type,
        offsetM: round2(clampedOff),
        widthM: round2(clampedW),
        heightM: pr.heightM,
        sillM: pr.sillM,
        flipSide: 1,
        flipHinge: -1,
      };
      commitCAD((prev) => ({ ...prev, openings: [...prev.openings, op] }));
      setSelection({ kind: 'opening', id: op.id });
      return;
    }

    if (tool === 'select' || tool === 'cell') {
      // Check if click landed inside a grid cell
      const hitCell = cells.find(
        (c) => raw.xM >= c.xM && raw.xM <= c.xM + c.wM && raw.yM >= c.yM && raw.yM <= c.yM + c.hM
      );
      if (hitCell && (tool === 'cell' || phase === 'grid')) {
        setSelection({ kind: 'cell', key: hitCell.key });
      } else {
        setSelection(null);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (panning) {
      const dx = e.clientX - panning.startX;
      const dy = e.clientY - panning.startY;
      const svg = svgRef.current;
      const scaleX = svg ? vbW / Math.max(1, svg.clientWidth) : 1;
      const scaleY = svg ? vbH / Math.max(1, svg.clientHeight) : 1;
      setPan({ x: panning.origX + dx * scaleX, y: panning.origY + dy * scaleY });
      return;
    }

    const raw = clientToMeters(e);
    setCursorM(raw);

    if (!dragState) return;

    if (dragState.kind === 'grid') {
      const nextPos = snap(dragState.axis === 'x' ? raw.xM : raw.yM);
      const prevPos = prevGridPosRef.current;
      if (Math.abs(nextPos - prevPos) < 0.001) return;

      // Avoid crossing identically onto another gridline
      const siblings = dragState.axis === 'x' ? cad.gridsX : cad.gridsY;
      if (siblings.some((g) => g.id !== dragState.id && Math.abs(g.posM - nextPos) < 0.25)) return;

      prevGridPosRef.current = nextPos;
      const tol = 0.06;

      silentUpdateCAD((prev) => {
        const gridsX = prev.gridsX.map((g) => (g.id === dragState.id ? { ...g, posM: nextPos } : g));
        const gridsY = prev.gridsY.map((g) => (g.id === dragState.id ? { ...g, posM: nextPos } : g));

        if (!followGrid) {
          return { ...prev, gridsX, gridsY };
        }

        const walls = prev.walls.map((w) => {
          if (dragState.axis === 'x') {
            return {
              ...w,
              x1: Math.abs(w.x1 - prevPos) < tol ? nextPos : w.x1,
              x2: Math.abs(w.x2 - prevPos) < tol ? nextPos : w.x2,
            };
          } else {
            return {
              ...w,
              y1: Math.abs(w.y1 - prevPos) < tol ? nextPos : w.y1,
              y2: Math.abs(w.y2 - prevPos) < tol ? nextPos : w.y2,
            };
          }
        });

        const columns = prev.columns.map((c) => {
          if (dragState.axis === 'x' && Math.abs(c.xM - prevPos) < tol) return { ...c, xM: nextPos };
          if (dragState.axis === 'y' && Math.abs(c.yM - prevPos) < tol) return { ...c, yM: nextPos };
          return c;
        });

        const roomsNext = prev.rooms.map((r) => {
          if (dragState.axis === 'x') {
            const x2 = r.xM + r.wM;
            const moveL = Math.abs(r.xM - prevPos) < tol;
            const moveR = Math.abs(x2 - prevPos) < tol;
            if (moveL && !moveR) return { ...r, xM: nextPos, wM: Math.max(0.45, round2(x2 - nextPos)) };
            if (moveR && !moveL) return { ...r, wM: Math.max(0.45, round2(nextPos - r.xM)) };
          } else {
            const y2 = r.yM + r.hM;
            const moveT = Math.abs(r.yM - prevPos) < tol;
            const moveB = Math.abs(y2 - prevPos) < tol;
            if (moveT && !moveB) return { ...r, yM: nextPos, hM: Math.max(0.45, round2(y2 - nextPos)) };
            if (moveB && !moveT) return { ...r, hM: Math.max(0.45, round2(nextPos - r.yM)) };
          }
          return r;
        });

        return { ...prev, gridsX, gridsY, walls, columns, rooms: roomsNext };
      });
    } else if (dragState.kind === 'wallEnd') {
      const sp = snapPointToGrid(raw.xM, raw.yM, 0.35);
      silentUpdateCAD((prev) => ({
        ...prev,
        walls: prev.walls.map((w) => {
          if (w.id !== dragState.id) return w;
          let tx = sp.xM;
          let ty = sp.yM;
          if (ortho) {
            const ox = dragState.end === 1 ? w.x2 : w.x1;
            const oy = dragState.end === 1 ? w.y2 : w.y1;
            if (Math.abs(tx - ox) >= Math.abs(ty - oy)) ty = oy;
            else tx = ox;
          }
          return dragState.end === 1 ? { ...w, x1: tx, y1: ty } : { ...w, x2: tx, y2: ty };
        }),
      }));
    } else if (dragState.kind === 'opening') {
      silentUpdateCAD((prev) => ({
        ...prev,
        openings: prev.openings.map((o) => {
          if (o.id !== dragState.id) return o;
          const host = prev.walls.find((wl) => wl.id === o.wallId);
          if (!host) return o;
          const hit = pointToSegmentDist(raw.xM, raw.yM, host);
          const len = wallLength(host);
          const off = Math.max(o.widthM / 2, Math.min(len - o.widthM / 2, hit.offsetM));
          return { ...o, offsetM: round2(off) };
        }),
      }));
    } else if (dragState.kind === 'stairMove') {
      silentUpdateCAD((prev) => ({
        ...prev,
        staircases: (prev.staircases || []).map((st) =>
          st.id === dragState.id && !st.locked
            ? { ...st, xM: snap(raw.xM - dragState.dx), yM: snap(raw.yM - dragState.dy) }
            : st
        ),
      }));
    } else if (dragState.kind === 'stairRotate') {
      silentUpdateCAD((prev) => ({
        ...prev,
        staircases: (prev.staircases || []).map((st) => {
          if (st.id !== dragState.id || st.locked) return st;
          const rawDeg = (Math.atan2(raw.yM - st.yM, raw.xM - st.xM) * 180) / Math.PI + 90;
          const snappedDeg = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
          return { ...st, rotationDeg: (snappedDeg + 360) % 360 };
        }),
      }));
    } else if (dragState.kind === 'cutoutMove') {
      silentUpdateCAD((prev) => ({
        ...prev,
        cutouts: (prev.cutouts || []).map((cut) =>
          cut.id === dragState.id
            ? { ...cut, xM: snap(raw.xM - dragState.dx), yM: snap(raw.yM - dragState.dy) }
            : cut
        ),
      }));
    } else if (dragState.kind === 'cutoutResize') {
      const { orig, handle } = dragState;
      let x1 = orig.xM;
      let y1 = orig.yM;
      let x2 = round2(orig.xM + orig.wM);
      let y2 = round2(orig.yM + orig.hM);
      if (handle.includes('w')) x1 = Math.min(x2 - 0.6, snap(raw.xM));
      if (handle.includes('e')) x2 = Math.max(x1 + 0.6, snap(raw.xM));
      if (handle.includes('n')) y1 = Math.min(y2 - 0.6, snap(raw.yM));
      if (handle.includes('s')) y2 = Math.max(y1 + 0.6, snap(raw.yM));
      silentUpdateCAD((prev) => ({
        ...prev,
        cutouts: (prev.cutouts || []).map((cut) =>
          cut.id === dragState.id
            ? { ...cut, xM: round2(x1), yM: round2(y1), wM: round2(x2 - x1), hM: round2(y2 - y1), polygon: undefined }
            : cut
        ),
      }));
    }
  };

  const handlePointerUp = () => {
    setPanning(null);
    setDragState(null);
  };

  const assignCell = (cellKey: string, roomId: string | null | 'AUTO') => {
    commitCAD((prev) => {
      const next = { ...(prev.cellAssignments || {}) };
      if (roomId === 'AUTO') delete next[cellKey];
      else next[cellKey] = roomId;
      return { ...prev, cellAssignments: next };
    });
  };

  const deleteSelection = () => {
    if (!selection) return;
    commitCAD((prev) => {
      if (selection.kind === 'grid') {
        const nextGrids = relabelGrids(
          prev.gridsX.filter((g) => g.id !== selection.id),
          prev.gridsY.filter((g) => g.id !== selection.id)
        );
        return { ...prev, gridsX: nextGrids.gridsX, gridsY: nextGrids.gridsY };
      }
      if (selection.kind === 'column') return { ...prev, columns: prev.columns.filter((c) => c.id !== selection.id) };
      if (selection.kind === 'wall') {
        return {
          ...prev,
          walls: prev.walls.filter((w) => w.id !== selection.id),
          openings: prev.openings.filter((o) => o.wallId !== selection.id),
        };
      }
      if (selection.kind === 'opening') return { ...prev, openings: prev.openings.filter((o) => o.id !== selection.id) };
      if (selection.kind === 'room') return { ...prev, rooms: prev.rooms.filter((r) => r.id !== selection.id) };
      if (selection.kind === 'stair') return { ...prev, staircases: (prev.staircases || []).filter((s) => s.id !== selection.id) };
      if (selection.kind === 'cutout') return { ...prev, cutouts: (prev.cutouts || []).filter((c) => c.id !== selection.id) };
      return prev;
    });
    setSelection(null);
  };

  // Selected entity lookups
  const selGrid = selection?.kind === 'grid' ? [...cad.gridsX, ...cad.gridsY].find((g) => g.id === selection.id) : null;
  const selCell = selection?.kind === 'cell' ? cells.find((c) => c.key === selection.key) : null;
  const selCol = selection?.kind === 'column' ? cad.columns.find((c) => c.id === selection.id) : null;
  const selWall = selection?.kind === 'wall' ? cad.walls.find((w) => w.id === selection.id) : null;
  const selOp = selection?.kind === 'opening' ? cad.openings.find((o) => o.id === selection.id) : null;
  const selRoom = selection?.kind === 'room' ? cad.rooms.find((r) => r.id === selection.id) : null;
  const selCutout = selection?.kind === 'cutout' ? (cad.cutouts || []).find((c) => c.id === selection.id) : null;

  // Front entry arrow coordinates
  const entrySide = site.frontFacing;
  const entryArrow =
    entrySide === 'W'
      ? { x: -0.95 * pxPerM, y: (houseH / 2) * pxPerM, rot: 0 }
      : entrySide === 'E'
      ? { x: (houseW + 0.95) * pxPerM, y: (houseH / 2) * pxPerM, rot: 180 }
      : entrySide === 'N'
      ? { x: (houseW / 2) * pxPerM, y: -0.95 * pxPerM, rot: 90 }
      : { x: (houseW / 2) * pxPerM, y: (houseH + 0.95) * pxPerM, rot: -90 };

  return (
    <div className="mx-auto grid max-w-[1720px] grid-cols-1 gap-4 p-4 lg:grid-cols-12">
      {/* LEFT: Main Interactive Trace-Over-Bubbles Grid / Wall / Opening Canvas */}
      <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-3.5 shadow-studio lg:col-span-9">
        {/* Guided 3-Sub-Step Architect Strip */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'grid', num: '3A', label: 'Arrange Structural Grid', badge: separationStats.collisionCells > 0 ? `${separationStats.collisionCells} split!` : `${separationStats.assignedCount}/${rooms.length}` },
              { id: 'walls', num: '3B', label: 'Walls & Columns', badge: `${cad.walls.length}w` },
              { id: 'openings', num: '3C', label: 'Doors & Windows', badge: `${cad.openings.length}op` },
            ] as const).map((sp) => (
              <button
                key={sp.id}
                onClick={() => switchPhase(sp.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                  phase === sp.id ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${phase === sp.id ? 'bg-emerald-500 text-slate-950' : 'bg-slate-200 text-slate-700'}`}>
                  {sp.num}
                </span>
                <span>{sp.label}</span>
                <span className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                  sp.id === 'grid' && separationStats.collisionCells > 0
                    ? 'bg-amber-400 text-slate-950'
                    : phase === sp.id
                    ? 'bg-slate-800 text-slate-300'
                    : 'bg-white text-slate-500'
                }`}>
                  {sp.badge}
                </span>
              </button>
            ))}
          </div>

          {/* Primary Phase Quick Action */}
          <div className="flex items-center gap-1.5">
            {phase === 'grid' && (
              <>
                <button
                  onClick={handleAutoFitGrid}
                  className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Wand2 className="h-3.5 w-3.5 text-amber-600" /> Auto-Fit Grid
                </button>
                <button
                  onClick={handleBuildWallsFromShapes}
                  className="flex items-center gap-1 rounded-lg border border-sky-400 bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                  title="Build exact walls directly from L/Circle/Triangle/Inclined/Custom shapes without snapping to rectangles"
                >
                  <Shapes className="h-3.5 w-3.5 text-sky-700" /> Build from Shapes
                </button>
                <button
                  onClick={handleBuildWallsFromGrid}
                  className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  Build Walls from Grid →
                </button>
              </>
            )}
            {phase === 'walls' && (
              <>
                <button
                  onClick={handleAutoClassifyBoundary}
                  className="flex items-center gap-1 rounded-lg border border-teal-500 bg-teal-50 px-2.5 py-1.5 text-[11px] font-bold text-teal-900 hover:bg-teal-100"
                  title="Flood-fill actual drafted walls to auto-detect outer boundary walls, sitout/balcony edges & accurate enclosed area"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" /> Auto-Detect Boundary & Area
                </button>
                <button
                  onClick={handleBuildWallsFromGrid}
                  className="flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Wand2 className="h-3.5 w-3.5" /> Rebuild Walls from Grid
                </button>
                <button
                  onClick={handleAutoOpenings}
                  className="flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700"
                >
                  Auto-Place Openings →
                </button>
              </>
            )}
            {phase === 'openings' && (
              <button
                onClick={handleAutoOpenings}
                className="flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700"
              >
                <Sparkles className="h-3.5 w-3.5" /> Auto-Place Smart Openings
              </button>
            )}
          </div>
        </div>

        {/* Drafting Tools Row */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
          <div className="flex flex-wrap items-center gap-1">
            {([
              { id: 'select', icon: MousePointer2, label: 'Select/Drag' },
              { id: 'gridX', icon: Grid3X3, label: '+ Grid X' },
              { id: 'gridY', icon: Grid3X3, label: '+ Grid Y' },
              { id: 'cell', icon: Layers, label: 'Assign Bay' },
              { id: 'polyRoom', icon: PenTool, label: 'Shape Room' },
              { id: 'segment', icon: Minus, label: 'Toggle Wall' },
              { id: 'wall', icon: Box, label: 'Draw Wall' },
              { id: 'split', icon: Scissors, label: 'Split Wall' },
              { id: 'column', icon: Square, label: 'Column' },
              { id: 'opening', icon: DoorOpen, label: 'Door/Win' },
              { id: 'staircase', icon: Footprints, label: 'Staircase' },
              { id: 'cutout', icon: Fence, label: 'Cutout/Rail' },
              { id: 'pan', icon: Hand, label: 'Pan' },
            ] as const).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    setTool(t.id);
                    setWallStart(null);
        setTypedLength('');
                  }}
                  className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-all ${
                    tool === t.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <button onClick={() => { onUndo(); setSelection(null); }} disabled={!canUndo} className="rounded border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-35" title="Undo (Ctrl+Z)">
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button onClick={() => { onRedo(); setSelection(null); }} disabled={!canRedo} className="rounded border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-35" title="Redo (Ctrl+Y)">
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button onClick={() => setZoom((z) => Math.min(3, round2(z + 0.2)))} className="rounded border border-slate-300 p-1.5 text-slate-600"><ZoomIn className="h-3.5 w-3.5" /></button>
            <button onClick={() => setZoom((z) => Math.max(0.45, round2(z - 0.2)))} className="rounded border border-slate-300 p-1.5 text-slate-600"><ZoomOut className="h-3.5 w-3.5" /></button>
            <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="rounded border border-slate-300 p-1.5 text-slate-600" title="Fit View"><Maximize2 className="h-3.5 w-3.5" /></button>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as 'm' | 'ft' | 'mm')}
              className="rounded border border-slate-300 bg-white px-1.5 py-1 font-mono font-bold text-slate-800"
            >
              <option value="m">m</option>
              <option value="mm">mm</option>
              <option value="ft">ft-in</option>
            </select>
          </div>
        </div>

        {/* Context Options Strip: Bubble Underlay Opacity + Snap/Ortho + Presets */}
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            {/* Stage 03 Rectangular Massing Trace Control */}
            <button
              onClick={() => setShowMassingTrace((v) => !v)}
              className={`flex items-center gap-1 rounded-md border px-2 py-0.5 font-bold ${
                showMassingTrace ? 'border-teal-500 bg-teal-50 text-teal-900' : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {showMassingTrace ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              Massing
            </button>
            {/* Bubble Underlay Trace Control */}
            <button
              onClick={() => setShowBubbles((v) => !v)}
              className={`flex items-center gap-1 rounded-md border px-2 py-0.5 font-bold ${
                showBubbles ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {showBubbles ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              Bubbles Trace
            </button>
            {showBubbles && (
              <input
                type="range"
                min="0.1"
                max="1"
                step="0.05"
                value={bubbleOpacity}
                onChange={(e) => setBubbleOpacity(Number(e.target.value))}
                className="w-16 accent-emerald-600"
                title="Bubble underlay opacity"
              />
            )}
            <button
              onClick={() => setShowMatrixLinks((v) => !v)}
              className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                showMatrixLinks ? 'border-slate-400 bg-white text-slate-800' : 'border-slate-200 text-slate-400'
              }`}
            >
              Links
            </button>
            <button
              onClick={() => setShowCellBadges((v) => !v)}
              className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                showCellBadges ? 'border-slate-400 bg-white text-slate-800' : 'border-slate-200 text-slate-400'
              }`}
            >
              Bays
            </button>

            <span className="h-3.5 w-px bg-slate-300" />
            <label className="flex items-center gap-1 font-semibold text-slate-600">
              Snap
              <select
                value={snapStep}
                onChange={(e) => setSnapStep(Number(e.target.value))}
                className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]"
              >
                <option value={0}>Off</option>
                <option value={0.05}>50mm</option>
                <option value={0.15}>150mm</option>
                <option value={0.3}>300mm</option>
                <option value={0.6}>600mm</option>
              </select>
            </label>
            <button
              onClick={() => setOrtho((o) => !o)}
              className={`rounded border px-1.5 py-0.5 font-bold ${ortho ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-500'}`}
            >
              ORTHO
            </button>
            <button
              onClick={() => setFollowGrid((f) => !f)}
              className={`rounded border px-1.5 py-0.5 font-bold ${followGrid ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-300 bg-white text-slate-500'}`}
              title="Drag attached walls/columns when moving a gridline"
            >
              Link Walls
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(tool === 'wall' || tool === 'segment') && (
              <div className="flex flex-wrap items-center gap-1">
                {WALL_PRESETS.map((wp, idx) => (
                  <button
                    key={wp.label}
                    onClick={() => setWallPresetIdx(idx)}
                    className={`rounded px-2 py-0.5 font-semibold ${wallPresetIdx === idx ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}
                  >
                    {wp.label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'opening' && (
              <select
                value={openingPresetIdx}
                onChange={(e) => setOpeningPresetIdx(Number(e.target.value))}
                className="rounded border border-sky-400 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900"
              >
                {OPENING_PRESETS.map((op, idx) => (
                  <option key={`${op.tag}-${idx}`} value={idx}>{op.label}</option>
                ))}
              </select>
            )}
            {tool === 'polyRoom' && (
              <div className="flex flex-wrap items-center gap-1">
                <select
                  value={polyRoomTargetId || rooms[0]?.id || ''}
                  onChange={(e) => setPolyRoomTargetId(e.target.value)}
                  className="rounded border border-sky-400 bg-sky-50 px-1.5 py-0.5 font-bold text-sky-950"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.number}. {r.name}</option>
                  ))}
                </select>
                {(['circle', 'semicircle', 'triangle', 'trapezoid', 'l_ne', 'octagon'] as RoomShapeKind[]).map((sk) => (
                  <button
                    key={sk}
                    onClick={() => handleInsertPresetShapeRoom(sk)}
                    className="rounded border border-sky-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-900 hover:bg-sky-100"
                  >
                    +{sk === 'semicircle' ? 'Arch' : sk === 'trapezoid' ? 'Inclined' : sk.toUpperCase()}
                  </button>
                ))}
                {polyDraftPts.length >= 3 && (
                  <button
                    onClick={() => commitPolygonRoomShape(polyRoomTargetId || rooms[0]?.id || '', polyDraftPts, 'custom')}
                    className="rounded bg-emerald-600 px-2 py-0.5 font-bold text-white"
                  >
                    Close & Fill ({polyDraftPts.length})
                  </button>
                )}
              </div>
            )}
            {tool === 'cutout' && (
              <button
                onClick={handleAddFloorCutout}
                className="flex items-center gap-1 rounded bg-rose-600 px-2.5 py-0.5 font-bold text-white hover:bg-rose-700"
              >
                <Fence className="h-3 w-3" /> + Cut Floor & Add Handrail
              </button>
            )}
          </div>
        </div>

        {/* Main SVG Drafting Viewport */}
        <div
          ref={containerRef}
          className="drafting-grid-light relative flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white"
        >
          <svg
            ref={svgRef}
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            className={`h-[560px] w-full select-none touch-none ${
              tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
            }`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <defs>
              <marker id="gwFlow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
              </marker>
              <marker id="gwWind" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
              </marker>
              <pattern id="collisionHatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="12" stroke="#f59e0b" strokeWidth="2.5" strokeOpacity="0.26" />
              </pattern>
            </defs>

            {/* House Envelope Guide & Cardinal Directions */}
            <rect
              x={0}
              y={0}
              width={houseW * pxPerM}
              height={houseH * pxPerM}
              fill="rgba(248,250,252,0.55)"
              stroke="#38bdf8"
              strokeWidth="1.6"
              strokeDasharray="6 4"
            />
            <text x={4} y={-8} fill="#0284c7" fontSize="8.8" fontWeight="800" fontFamily="monospace" className="pointer-events-none">
              ENVELOPE: {houseW}m × {houseH}m (~{areaSummary.footprintSqFt.toLocaleString()} sf) • CLIENT ~{areaSummary.clientGfSqFt.toLocaleString()} sf
            </text>

            {/* Dynamically Rotated Compass Labels + North Rose */}
            <text x={(houseW / 2) * pxPerM} y={-1.95 * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="800" fontFamily="monospace">
              REAR · {compassAtScreenAngle(0, northAngle).dir} ({compassAtScreenAngle(0, northAngle).bearingDeg}°)
            </text>
            <text x={(houseW / 2) * pxPerM} y={(houseH + 1.75) * pxPerM} textAnchor="middle" fill="#0f766e" fontSize="9.5" fontWeight="800" fontFamily="monospace">
              FRONT · {compassAtScreenAngle(180, northAngle).dir} ({compassAtScreenAngle(180, northAngle).bearingDeg}°)
            </text>
            <text x={-2.1 * pxPerM} y={(houseH / 2) * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="800" fontFamily="monospace" transform={`rotate(-90, ${-2.1 * pxPerM}, ${(houseH / 2) * pxPerM})`}>
              {compassAtScreenAngle(270, northAngle).dir} ({compassAtScreenAngle(270, northAngle).bearingDeg}°)
            </text>
            <text x={(houseW + 1.95) * pxPerM} y={(houseH / 2) * pxPerM} textAnchor="middle" fill="#475569" fontSize="9.5" fontWeight="800" fontFamily="monospace" transform={`rotate(90, ${(houseW + 1.95) * pxPerM}, ${(houseH / 2) * pxPerM})`}>
              {compassAtScreenAngle(90, northAngle).dir} ({compassAtScreenAngle(90, northAngle).bearingDeg}°)
            </text>
            <NorthCompassSVG northAngle={northAngle} x={(houseW + 1.45) * pxPerM} y={-1.1 * pxPerM} radius={18} ink="#0f172a" bg="#ffffff" accent="#0f766e" showDegree />

            {/* West Sun Heat Strip indicator */}
            {site.westBufferEnabled && (
              <rect x={-0.28 * pxPerM} y={0} width={0.2 * pxPerM} height={houseH * pxPerM} fill="rgba(249,115,22,0.22)" />
            )}

            {/* Red Entry Arrow */}
            <g transform={`translate(${entryArrow.x}, ${entryArrow.y}) rotate(${entryArrow.rot})`}>
              <line x1="-14" y1="0" x2="8" y2="0" stroke="#ef4444" strokeWidth="3" />
              <polygon points="8,-5 18,0 8,5" fill="#ef4444" />
            </g>

            {/* Subtle Wind Line when Bubbles Trace ON */}
            {showBubbles && site.crossVentilationPriority && (
              <g opacity="0.24" stroke="#0284c7" strokeWidth="1.4" strokeDasharray="8 6" className="animate-wind pointer-events-none">
                <line x1={-0.4 * pxPerM} y1={(houseH + 0.3) * pxPerM} x2={(houseW + 0.4) * pxPerM} y2={-0.3 * pxPerM} markerEnd="url(#gwWind)" />
              </g>
            )}

            {/* Ground Floor Walls Ghost Underlay (when designing First Floor!) */}
            {groundOverlayWalls.length > 0 && (
              <g opacity="0.22" stroke="#0f766e" strokeWidth="4" strokeDasharray="5 3" className="pointer-events-none">
                {groundOverlayWalls.map((w) => (
                  <line key={`gfc-${w.id}`} x1={w.x1 * pxPerM} y1={w.y1 * pxPerM} x2={w.x2 * pxPerM} y2={w.y2 * pxPerM} />
                ))}
              </g>
            )}

            {/* 1. GRID CELL STATUS SHADING (shows which bubbles are separated vs colliding!) */}
            {showCellBadges &&
              cells.map((cell) => {
                const isSel = selection?.kind === 'cell' && selection.key === cell.key;
                const fill =
                  cell.status === 'collision'
                    ? 'url(#collisionHatch)'
                    : cell.assignedRoom
                    ? `${ZONE_META[cell.assignedRoom.zone].bubbleFill}88`
                    : 'rgba(241,245,249,0.35)';
                const stroke = isSel
                  ? '#0284c7'
                  : cell.status === 'collision'
                  ? '#f59e0b'
                  : 'transparent';

                return (
                  <g key={cell.key} className={tool === 'cell' || phase === 'grid' ? 'cursor-pointer' : 'pointer-events-none'}>
                    <rect
                      x={cell.xM * pxPerM}
                      y={cell.yM * pxPerM}
                      width={cell.wM * pxPerM}
                      height={cell.hM * pxPerM}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={isSel ? 2.5 : 1.5}
                      strokeDasharray={cell.status === 'collision' && !isSel ? '5 3' : undefined}
                    />
                    {/* Compact Bay Corner Status Chip (clear of center bubbles) */}
                    {cell.wM >= 0.9 && cell.hM >= 0.7 && (
                      <g transform={`translate(${(cell.xM + 0.08) * pxPerM}, ${(cell.yM + 0.14) * pxPerM})`} className="pointer-events-none">
                        <text
                          fill={cell.status === 'collision' ? '#b45309' : cell.assignedRoom ? '#047857' : '#94a3b8'}
                          fontSize="7.2"
                          fontWeight="800"
                          fontFamily="monospace"
                        >
                          {cell.status === 'collision'
                            ? `⚠ ${cell.bubblesInside.length} ROOMS — SPLIT!`
                            : cell.assignedRoom
                            ? `✓ ${cell.assignedRoom.name.slice(0, 12)}${cell.isManual ? '*' : ''}`
                            : `${cell.leftGrid.label}${cell.topGrid.label} empty`}
                        </text>
                        <text y="8.5" fill="#64748b" fontSize="6.4" fontFamily="monospace">
                          {Math.round(cell.wM * cell.hM * 10.7639)} sf
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

            {/* 2. BUILT ROOM ZONES (Supports L-Shapes & Custom Polygons with Exact Shoelace Area!) */}
            {cad.rooms.map((r) => {
              const isSel = selection?.kind === 'room' && selection.id === r.id;
              const polyStr = getShapePolygon(r).map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`).join(' ');
              const [cxM, cyM] = polygonCentroid(r);
              const exactSf = getShapeAreaSqFt(r);
              return (
                <g
                  key={`rm-${r.id}`}
                  onPointerDown={(e) => {
                    if (tool !== 'select' || phase === 'grid') return;
                    e.stopPropagation();
                    setSelection({ kind: 'room', id: r.id });
                  }}
                >
                  <polygon
                    points={polyStr}
                    fill="transparent"
                    stroke={isSel ? '#0284c7' : 'none'}
                    strokeWidth="2.5"
                  />
                  {!showBubbles && (
                    <>
                      <text
                        x={cxM * pxPerM}
                        y={cyM * pxPerM - 2}
                        textAnchor="middle"
                        fill="#1e293b"
                        fontSize="9.5"
                        fontWeight="800"
                        className="pointer-events-none"
                      >
                        {r.number}. {r.name}
                      </text>
                      <text
                        x={cxM * pxPerM}
                        y={cyM * pxPerM + 9}
                        textAnchor="middle"
                        fill="#64748b"
                        fontSize="8"
                        fontFamily="monospace"
                        className="pointer-events-none"
                      >
                        {isExcludedVoidRoom(r, project.activeFloor) ? 'VOID (OPEN TO BELOW · 0 FF sf)' : `${r.polygon && r.polygon.length > 4 ? `${getShapeAreaSqM(r).toFixed(2)} m²` : `${fmtDim(r.wM, unit)} × ${fmtDim(r.hM, unit)}`} • ${exactSf} sf`}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {/* 2B. STAGE 03 CUSTOM SHAPE MASSING TRACE UNDERLAY */}
            {showMassingTrace && massing.length > 0 && (
              <g opacity={Math.max(0.28, bubbleOpacity)} className="pointer-events-none">
                {massing.map((b) => {
                  const r = rooms.find((rm) => rm.id === b.roomId);
                  if (!r) return null;
                  const zm = ZONE_META[r.zone];
                  const polyStr = getShapePolygon(b).map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`).join(' ');
                  const [cxM, cyM] = polygonCentroid(b);
                  return (
                    <g key={`mt-${b.roomId}`}>
                      <polygon
                        points={polyStr}
                        fill={zm.bubbleFill}
                        fillOpacity="0.45"
                        stroke={zm.bubbleStroke}
                        strokeWidth="1.4"
                        strokeDasharray="4 3"
                      />
                      <text
                        x={cxM * pxPerM}
                        y={cyM * pxPerM + 3}
                        textAnchor="middle"
                        fill="#0f172a"
                        fontSize="8.5"
                        fontWeight="700"
                      >
                        {r.number}. {r.name}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* 3. BUBBLE DIAGRAM TRACE UNDERLAY (exact Stage 2 bubbles!) */}
            {showBubbles && (
              <g opacity={bubbleOpacity} className="pointer-events-none">
                {/* Matrix Relationship Links */}
                {showMatrixLinks &&
                  rooms.map((a, i) =>
                    rooms.slice(i + 1).map((b) => {
                      const rel = matrix[makeMatrixKey(a.id, b.id)];
                      if (!rel) return null;
                      const ca = bubbleCenterM(a, site);
                      const cb = bubbleCenterM(b, site);
                      return (
                        <line
                          key={`lk-${a.id}-${b.id}`}
                          x1={ca.xM * pxPerM}
                          y1={ca.yM * pxPerM}
                          x2={cb.xM * pxPerM}
                          y2={cb.yM * pxPerM}
                          stroke={rel === 'S' ? '#10b981' : rel === 'W' ? '#f59e0b' : '#ef4444'}
                          strokeWidth={rel === 'S' ? 2.2 : 1.4}
                          strokeDasharray={rel === 'S' ? undefined : rel === 'W' ? '5 4' : '2 4'}
                          markerEnd={rel === 'S' ? 'url(#gwFlow)' : undefined}
                        />
                      );
                    })
                  )}

                {/* Proportional Bubbles */}
                {rooms.map((r) => {
                  const c = bubbleCenterM(r, site);
                  const rad = bubbleRadiusM(r) * pxPerM;
                  const zm = ZONE_META[r.zone];
                  return (
                    <g key={`bub-${r.id}`} transform={`translate(${c.xM * pxPerM}, ${c.yM * pxPerM})`}>
                      <circle
                        r={rad}
                        fill={zm.bubbleFill}
                        stroke={r.isMainEntrance ? '#ef4444' : r.needsWindow ? '#0ea5e9' : zm.bubbleStroke}
                        strokeWidth={r.isMainEntrance || r.needsWindow ? 2.2 : 1.6}
                      />
                      {/* Exact bubble center crosshair so you see clearly which grid bay owns it! */}
                      <circle r="2.6" fill={zm.bubbleStroke} />
                      <text y="-4" textAnchor="middle" fill="#0f172a" fontSize={rad < 28 ? '7.5' : '9.2'} fontWeight="800">
                        {r.number}. {r.name.length > 11 ? `${r.name.slice(0, 10)}…` : r.name}
                      </text>
                      <text y="8" textAnchor="middle" fill="#334155" fontSize="7.4" fontFamily="monospace" fontWeight="700">
                        {r.targetSqFt}sf{r.lock !== 'FREE' ? ` • ${r.lock}` : ''}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* 4. STRUCTURAL GRID LINES (Draggable right over bubbles!) */}
            {sortedX.map((g, i) => {
              const isSel = selection?.kind === 'grid' && selection.id === g.id;
              const topY = -1.15 * pxPerM;
              const botY = (houseH + 0.9) * pxPerM;
              return (
                <g key={g.id}>
                  <line
                    x1={g.posM * pxPerM}
                    y1={topY}
                    x2={g.posM * pxPerM}
                    y2={botY}
                    stroke={isSel ? '#0284c7' : '#ef4444'}
                    strokeWidth={isSel ? 2.2 : 1.15}
                    strokeDasharray="6 4"
                    opacity={isSel ? 1 : 0.72}
                    className={tool === 'select' ? 'cursor-ew-resize' : 'pointer-events-none'}
                    onPointerDown={(e) => {
                      if (tool !== 'select') return;
                      e.stopPropagation();
                      prevGridPosRef.current = g.posM;
                      setSelection({ kind: 'grid', id: g.id });
                      setDragState({ kind: 'grid', id: g.id, axis: 'x' });
                    }}
                  />
                  {/* Grid Bubble Head */}
                  <g
                    transform={`translate(${g.posM * pxPerM}, ${topY - 12})`}
                    className="cursor-ew-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      prevGridPosRef.current = g.posM;
                      setSelection({ kind: 'grid', id: g.id });
                      setDragState({ kind: 'grid', id: g.id, axis: 'x' });
                    }}
                  >
                    <circle r="11" fill={isSel ? '#0284c7' : '#ffffff'} stroke={isSel ? '#0284c7' : '#ef4444'} strokeWidth="1.6" />
                    <text y="3.5" textAnchor="middle" fill={isSel ? '#ffffff' : '#b91c1c'} fontSize="9.5" fontWeight="800" fontFamily="monospace">
                      {g.label}
                    </text>
                  </g>
                  {/* Live Bay Span Dimension */}
                  {i < sortedX.length - 1 && (() => {
                    const span = sortedX[i + 1].posM - g.posM;
                    const midX = ((g.posM + sortedX[i + 1].posM) / 2) * pxPerM;
                    const warn = span > 5.0;
                    return (
                      <g className="pointer-events-none">
                        <line x1={g.posM * pxPerM} y1={topY + 12} x2={sortedX[i + 1].posM * pxPerM} y2={topY + 12} stroke={warn ? '#d97706' : '#475569'} strokeWidth="1" />
                        <rect x={midX - 20} y={topY + 2} width="40" height="12" rx="3" fill={warn ? '#fef3c7' : '#ffffff'} />
                        <text x={midX} y={topY + 11} textAnchor="middle" fill={warn ? '#b45309' : '#0f172a'} fontSize="8.2" fontWeight="800" fontFamily="monospace">
                          {fmtDim(span, unit)}
                        </text>
                      </g>
                    );
                  })()}
                </g>
              );
            })}

            {sortedY.map((g, i) => {
              const isSel = selection?.kind === 'grid' && selection.id === g.id;
              const leftX = -1.15 * pxPerM;
              const rightX = (houseW + 0.9) * pxPerM;
              return (
                <g key={g.id}>
                  <line
                    x1={leftX}
                    y1={g.posM * pxPerM}
                    x2={rightX}
                    y2={g.posM * pxPerM}
                    stroke={isSel ? '#0284c7' : '#ef4444'}
                    strokeWidth={isSel ? 2.2 : 1.15}
                    strokeDasharray="6 4"
                    opacity={isSel ? 1 : 0.72}
                    className={tool === 'select' ? 'cursor-ns-resize' : 'pointer-events-none'}
                    onPointerDown={(e) => {
                      if (tool !== 'select') return;
                      e.stopPropagation();
                      prevGridPosRef.current = g.posM;
                      setSelection({ kind: 'grid', id: g.id });
                      setDragState({ kind: 'grid', id: g.id, axis: 'y' });
                    }}
                  />
                  <g
                    transform={`translate(${leftX - 12}, ${g.posM * pxPerM})`}
                    className="cursor-ns-resize"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      prevGridPosRef.current = g.posM;
                      setSelection({ kind: 'grid', id: g.id });
                      setDragState({ kind: 'grid', id: g.id, axis: 'y' });
                    }}
                  >
                    <circle r="11" fill={isSel ? '#0284c7' : '#ffffff'} stroke={isSel ? '#0284c7' : '#ef4444'} strokeWidth="1.6" />
                    <text y="3.5" textAnchor="middle" fill={isSel ? '#ffffff' : '#b91c1c'} fontSize="9.5" fontWeight="800" fontFamily="monospace">
                      {g.label}
                    </text>
                  </g>
                  {i < sortedY.length - 1 && (() => {
                    const span = sortedY[i + 1].posM - g.posM;
                    const midY = ((g.posM + sortedY[i + 1].posM) / 2) * pxPerM;
                    const warn = span > 5.0;
                    return (
                      <text
                        x={leftX + 10}
                        y={midY + 3}
                        textAnchor="middle"
                        fill={warn ? '#b45309' : '#0f172a'}
                        fontSize="8.2"
                        fontWeight="800"
                        fontFamily="monospace"
                        transform={`rotate(-90, ${leftX + 10}, ${midY})`}
                        className="pointer-events-none"
                      >
                        {fmtDim(span, unit)}
                      </text>
                    );
                  })()}
                </g>
              );
            })}

            {/* 5. WALL SEGMENT HOVER PREVIEW (Toggle Wall Tool) */}
            {tool === 'segment' && hoveredGridSegment && (
              <line
                x1={hoveredGridSegment.x1 * pxPerM}
                y1={hoveredGridSegment.y1 * pxPerM}
                x2={hoveredGridSegment.x2 * pxPerM}
                y2={hoveredGridSegment.y2 * pxPerM}
                stroke="#0284c7"
                strokeWidth="10"
                strokeOpacity="0.45"
                strokeLinecap="round"
                className="pointer-events-none"
              />
            )}

            {/* 6. WALLS & SITOUT/BALCONY RAILINGS */}
            {cad.walls.map((w) => {
              const isSel = selection?.kind === 'wall' && selection.id === w.id;
              const isRail = w.type === 'railing';
              const strokeCol = isSel
                ? '#0284c7'
                : w.type === 'cavity'
                ? '#c2410c'
                : w.type === 'exterior'
                ? '#1e293b'
                : w.type === 'low'
                ? '#94a3b8'
                : w.type === 'jali'
                ? '#b45309'
                : isRail
                ? '#7c4a21'
                : '#475569';
              return (
                <g key={w.id}>
                  <polygon
                    points={wallRectPoints(w, pxPerM)}
                    fill={isRail ? '#bae6fd' : w.type === 'low' ? '#cbd5e1' : strokeCol}
                    stroke={isSel ? '#0284c7' : isRail ? '#7c4a21' : '#0f172a'}
                    strokeWidth={isSel ? 1.8 : isRail ? 1.2 : 0.8}
                    strokeDasharray={w.type === 'jali' ? '4 2' : undefined}
                    className={tool === 'select' ? 'cursor-pointer' : 'pointer-events-none'}
                    onPointerDown={(e) => {
                      if (tool !== 'select') return;
                      e.stopPropagation();
                      setSelection({ kind: 'wall', id: w.id });
                    }}
                  />
                  {isRail && (
                    <g pointerEvents="none">
                      <line x1={w.x1 * pxPerM} y1={w.y1 * pxPerM} x2={w.x2 * pxPerM} y2={w.y2 * pxPerM} stroke="#7c4a21" strokeWidth="1" />
                      <circle cx={w.x1 * pxPerM} cy={w.y1 * pxPerM} r="2.6" fill="#7c4a21" />
                      <circle cx={w.x2 * pxPerM} cy={w.y2 * pxPerM} r="2.6" fill="#7c4a21" />
                    </g>
                  )}
                  {isSel && (
                    <>
                      <circle
                        cx={w.x1 * pxPerM}
                        cy={w.y1 * pxPerM}
                        r="6.5"
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth="2.5"
                        className="cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDragState({ kind: 'wallEnd', id: w.id, end: 1 });
                        }}
                      />
                      <circle
                        cx={w.x2 * pxPerM}
                        cy={w.y2 * pxPerM}
                        r="6.5"
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth="2.5"
                        className="cursor-move"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDragState({ kind: 'wallEnd', id: w.id, end: 2 });
                        }}
                      />
                    </>
                  )}
                </g>
              );
            })}

            {/* 7. OPENINGS (Doors, Windows, Sliding, Arch, Vents, Jali) */}
            {cad.openings.map((op) => {
              const host = cad.walls.find((wl) => wl.id === op.wallId);
              if (!host) return null;
              const len = wallLength(host) || 1;
              const ux = (host.x2 - host.x1) / len;
              const uy = (host.y2 - host.y1) / len;
              const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
              const cx = (host.x1 + ux * op.offsetM) * pxPerM;
              const cy = (host.y1 + uy * op.offsetM) * pxPerM;
              const ow = op.widthM * pxPerM;
              const ot = Math.max(host.thicknessM * pxPerM + 2, 9);
              const isSel = selection?.kind === 'opening' && selection.id === op.id;

              return (
                <g
                  key={op.id}
                  transform={`translate(${cx}, ${cy}) rotate(${angleDeg})`}
                  className={tool === 'select' || tool === 'opening' ? 'cursor-ew-resize' : ''}
                  onPointerDown={(e) => {
                    if (tool !== 'select') return;
                    e.stopPropagation();
                    setSelection({ kind: 'opening', id: op.id });
                    setDragState({ kind: 'opening', id: op.id });
                  }}
                >
                  <rect x={-ow / 2} y={-ot / 2} width={ow} height={ot} fill="#ffffff" stroke={isSel ? '#0284c7' : 'none'} strokeWidth="1.5" />
                  {(op.type === 'window' || op.type === 'ventilator' || op.type === 'jali_screen') && (
                    <>
                      <rect
                        x={-ow / 2}
                        y={-3}
                        width={ow}
                        height={6}
                        fill={op.type === 'jali_screen' ? '#fef3c7' : '#e0f2fe'}
                        stroke={op.type === 'jali_screen' ? '#d97706' : '#0284c7'}
                        strokeWidth="1.2"
                      />
                      <line x1={-ow / 2} y1={0} x2={ow / 2} y2={0} stroke={op.type === 'jali_screen' ? '#b45309' : '#0369a1'} strokeWidth="1" />
                    </>
                  )}
                  {(op.type === 'door' || op.type === 'main_door') && (() => {
                    const hs = op.flipHinge === -1 ? -ow / 2 : ow / 2;
                    const tipX = op.flipHinge === -1 ? ow / 2 : -ow / 2;
                    const swingY = op.flipSide * (op.type === 'main_door' ? ow / 2 : ow);
                    return op.type === 'main_door' ? (
                      <g>
                        <line x1={-ow / 2} y1={0} x2={-ow / 2} y2={swingY} stroke="#0f172a" strokeWidth="1.6" />
                        <line x1={ow / 2} y1={0} x2={ow / 2} y2={swingY} stroke="#0f172a" strokeWidth="1.6" />
                        <path d={`M ${-ow / 2} ${swingY} A ${ow / 2} ${ow / 2} 0 0 ${op.flipSide === 1 ? 0 : 1} 0 0`} fill="none" stroke="#64748b" strokeWidth="0.9" strokeDasharray="3 2" />
                        <path d={`M ${ow / 2} ${swingY} A ${ow / 2} ${ow / 2} 0 0 ${op.flipSide === 1 ? 1 : 0} 0 0`} fill="none" stroke="#64748b" strokeWidth="0.9" strokeDasharray="3 2" />
                      </g>
                    ) : (
                      <g>
                        <line x1={hs} y1={0} x2={hs} y2={swingY} stroke="#0f172a" strokeWidth="1.6" />
                        <path d={`M ${hs} ${swingY} A ${ow} ${ow} 0 0 ${op.flipHinge * op.flipSide === -1 ? 0 : 1} ${tipX} 0`} fill="none" stroke="#64748b" strokeWidth="0.9" strokeDasharray="3 2" />
                      </g>
                    );
                  })()}
                  {op.type === 'sliding_door' && (
                    <>
                      <line x1={-ow / 2} y1={-1.5} x2={ow * 0.1} y2={-1.5} stroke="#0284c7" strokeWidth="2" />
                      <line x1={-ow * 0.1} y1={1.5} x2={ow / 2} y2={1.5} stroke="#0369a1" strokeWidth="2" />
                    </>
                  )}
                  {op.type === 'arch' && <line x1={-ow / 2} y1={0} x2={ow / 2} y2={0} stroke="#64748b" strokeWidth="1.2" strokeDasharray="4 3" />}
                  <text y={-8} textAnchor="middle" fill={isSel ? '#0284c7' : '#0f172a'} fontSize="7.4" fontWeight="800" fontFamily="monospace">
                    {op.tag}
                  </text>
                </g>
              );
            })}

            {/* 7B. PARAMETRIC STAIRCASES (Draggable & Rotatable right inside CAD!) */}
            {(cad.staircases || []).map((st) => (
              <StaircaseSVG
                key={st.id}
                stair={st}
                pxPerM={pxPerM}
                stroke="#0f172a"
                fill="#ffffff"
                accent="#0f766e"
                isPresentation={false}
                interactive={tool === 'select' || tool === 'staircase'}
                selected={selection?.kind === 'stair' && selection.id === st.id}
                onPointerDown={(e) => {
                  if (tool !== 'select' && tool !== 'staircase') return;
                  e.stopPropagation();
                  const p = clientToMeters(e);
                  setSelection({ kind: 'stair', id: st.id });
                  if (!st.locked) {
                    setDragState({ kind: 'stairMove', id: st.id, dx: p.xM - st.xM, dy: p.yM - st.yM });
                  }
                }}
                onRotateStart={() => {
                  setDragState({ kind: 'stairRotate', id: st.id });
                }}
              />
            ))}

            {/* 7C. TOP-FLOOR SLAB CUTOUTS & PROTECTIVE HANDRAILS */}
            {(cad.cutouts || []).map((cut) => (
              <FloorCutoutSVG
                key={cut.id}
                cutout={cut}
                pxPerM={pxPerM}
                interactive={tool === 'select' || tool === 'cutout'}
                selected={selection?.kind === 'cutout' && selection.id === cut.id}
                onSelectMove={(e) => {
                  const p = clientToMeters(e);
                  setSelection({ kind: 'cutout', id: cut.id });
                  setDragState({ kind: 'cutoutMove', id: cut.id, dx: p.xM - cut.xM, dy: p.yM - cut.yM });
                }}
                onToggleEdge={(edgeIdx) => {
                  commitCAD((prev) => ({
                    ...prev,
                    cutouts: (prev.cutouts || []).map((c) => {
                      if (c.id !== cut.id) return c;
                      const nextEdges = [...c.railingEdges];
                      nextEdges[edgeIdx] = !nextEdges[edgeIdx];
                      return { ...c, railingEdges: nextEdges };
                    }),
                  }));
                }}
                onResizeHandle={(handle) => {
                  setSelection({ kind: 'cutout', id: cut.id });
                  setDragState({ kind: 'cutoutResize', id: cut.id, handle, orig: { ...cut } });
                }}
              />
            ))}

            {/* 7D. LIVE FREE-DRAW CUSTOM SHAPE ROOM PREVIEW (Circle / Triangle / Inclined / Any Polygon!) */}
            {tool === 'polyRoom' && polyDraftPts.length > 0 && (
              <g className="pointer-events-none">
                <polyline
                  points={[...polyDraftPts, [snap(cursorM.xM), snap(cursorM.yM)]]
                    .map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`)
                    .join(' ')}
                  fill="rgba(14,165,233,0.16)"
                  stroke="#0284c7"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                />
                {polyDraftPts.map(([px, py], idx) => (
                  <circle
                    key={idx}
                    cx={px * pxPerM}
                    cy={py * pxPerM}
                    r={idx === 0 ? 7 : 4.5}
                    fill={idx === 0 ? '#10b981' : '#0284c7'}
                    stroke="#ffffff"
                    strokeWidth="1.6"
                  />
                ))}
              </g>
            )}

            {/* 8. RCC STRUCTURAL COLUMNS */}
            {cad.columns.map((c) => {
              const isSel = selection?.kind === 'column' && selection.id === c.id;
              return (
                <g
                  key={c.id}
                  onPointerDown={(e) => {
                    if (tool !== 'select') return;
                    e.stopPropagation();
                    setSelection({ kind: 'column', id: c.id });
                  }}
                  className={tool === 'select' ? 'cursor-pointer' : ''}
                >
                  {c.shape === 'round' ? (
                    <circle cx={c.xM * pxPerM} cy={c.yM * pxPerM} r={(c.wM / 2) * pxPerM} fill={isSel ? '#0284c7' : '#0f172a'} stroke="#ffffff" strokeWidth="1" />
                  ) : (
                    <rect
                      x={(c.xM - c.wM / 2) * pxPerM}
                      y={(c.yM - c.dM / 2) * pxPerM}
                      width={c.wM * pxPerM}
                      height={c.dM * pxPerM}
                      fill={isSel ? '#0284c7' : '#0f172a'}
                      stroke="#ffffff"
                      strokeWidth="0.9"
                    />
                  )}
                </g>
              );
            })}

            {/* 9. LIVE DRAFTING GHOSTS (GridX/GridY guide, Wall rubber-band, Opening host preview, Column ghost) */}
            {tool === 'gridX' && (
              <line x1={snap(cursorM.xM) * pxPerM} y1={-1.15 * pxPerM} x2={snap(cursorM.xM) * pxPerM} y2={(houseH + 0.9) * pxPerM} stroke="#0284c7" strokeWidth="1.8" strokeDasharray="4 3" className="pointer-events-none" />
            )}
            {tool === 'gridY' && (
              <line x1={-1.15 * pxPerM} y1={snap(cursorM.yM) * pxPerM} x2={(houseW + 0.9) * pxPerM} y2={snap(cursorM.yM) * pxPerM} stroke="#0284c7" strokeWidth="1.8" strokeDasharray="4 3" className="pointer-events-none" />
            )}

            {tool === 'wall' && (() => {
              const cur = snapPointToGrid(cursorM.xM, cursorM.yM, 0.45);
              if (!wallStart) {
                return <circle cx={cur.xM * pxPerM} cy={cur.yM * pxPerM} r="5" fill={cur.snapped ? '#0284c7' : '#64748b'} opacity="0.7" className="pointer-events-none" />;
              }
              let tx = cur.xM;
              let ty = cur.yM;
              if (ortho) {
                if (Math.abs(tx - wallStart.xM) >= Math.abs(ty - wallStart.yM)) ty = wallStart.yM;
                else tx = wallStart.xM;
              }
              const len = Math.hypot(tx - wallStart.xM, ty - wallStart.yM);
              return (
                <g className="pointer-events-none">
                  <line x1={wallStart.xM * pxPerM} y1={wallStart.yM * pxPerM} x2={tx * pxPerM} y2={ty * pxPerM} stroke="#0284c7" strokeWidth="7" strokeDasharray="5 3" />
                  <circle cx={wallStart.xM * pxPerM} cy={wallStart.yM * pxPerM} r="5" fill="#0284c7" />
                  <text x={((wallStart.xM + tx) / 2) * pxPerM} y={((wallStart.yM + ty) / 2) * pxPerM - 10} textAnchor="middle" fill="#0369a1" fontSize="10" fontWeight="800" fontFamily="monospace">
                    {fmtDim(len, unit)}
                  </text>
                </g>
              );
            })()}

            {tool === 'column' && snappedColumnPt && (
              <rect
                x={(snappedColumnPt.xM - 0.115) * pxPerM}
                y={(snappedColumnPt.yM - 0.15) * pxPerM}
                width={0.23 * pxPerM}
                height={0.3 * pxPerM}
                fill="rgba(2,132,199,0.35)"
                stroke="#0284c7"
                strokeWidth="1.6"
                className="pointer-events-none"
              />
            )}

            {tool === 'opening' && hoveredOpeningHost && (() => {
              const pr = OPENING_PRESETS[openingPresetIdx];
              const wLen = wallLength(hoveredOpeningHost.wall);
              const clampedW = Math.min(pr.widthM, Math.max(0.45, wLen - 0.1));
              const dStart = Math.max(0, hoveredOpeningHost.offsetM - clampedW / 2);
              const dEnd = Math.max(0, wLen - (hoveredOpeningHost.offsetM + clampedW / 2));
              return (
                <g className="pointer-events-none">
                  <circle cx={hoveredOpeningHost.qx * pxPerM} cy={hoveredOpeningHost.qy * pxPerM} r="7" fill="#0ea5e9" opacity="0.85" />
                  <text x={hoveredOpeningHost.qx * pxPerM} y={hoveredOpeningHost.qy * pxPerM - 12} textAnchor="middle" fill="#0369a1" fontSize="8.8" fontWeight="800" fontFamily="monospace">
                    {pr.tag} ({fmtDim(dStart, unit)} | {fmtDim(clampedW, unit)} | {fmtDim(dEnd, unit)})
                  </text>
                </g>
              );
            })()}
          </svg>

          {statusMsg && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-1.5 text-[11px] font-semibold text-white shadow-lg">
              {statusMsg}
            </div>
          )}
        </div>

        {/* Bottom Status Metrics */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-900">X: <strong>{cursorM.xM.toFixed(2)}m</strong> Y: <strong>{cursorM.yM.toFixed(2)}m</strong></span>
            {typedLength && <span className="rounded bg-teal-700 px-2 py-0.5 text-white">Length: {typedLength}m ↵</span>}
            <span>Grid: <strong>{cad.gridsX.length}×{cad.gridsY.length}</strong></span>
            <span>Separated: <strong className={separationStats.collisionCells > 0 ? 'text-amber-700' : 'text-emerald-700'}>{separationStats.assignedCount}/{rooms.length}</strong></span>
            <span>Walls: <strong>{cad.walls.length}</strong> ({metrics.extWallM}m ext · {metrics.cavWallM}m cav · {metrics.intWallM}m int)</span>
            <span>Cols: <strong>{metrics.colCount}</strong></span>
            <span>Area: <strong>{cad.rooms.length > 0 ? areaSummary.cadCarpetSqFt.toLocaleString() : areaSummary.gridBayNetSqFt.toLocaleString()} sf net</strong> (~{stage3BuiltUp.toLocaleString()} / Client ~{areaSummary.clientGfSqFt.toLocaleString()} sf)</span>
            <span>Openings: <strong>{metrics.doorCount}D / {metrics.windowCount}W / {metrics.archCount}A</strong></span>
          </div>
          {metrics.longSpans.length > 0 && (
            <span className="flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 font-sans font-semibold text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" /> {metrics.longSpans.length} bay &gt; 5.0m
            </span>
          )}
        </div>
      </div>

      {/* RIGHT: Step-Aware Inspector & Quick Room Separation Checklist */}
      <div className="flex flex-col gap-3.5 lg:col-span-3">
        {/* Room Separation Scorecard (Always live when tracing bubbles!) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-studio space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">Massing → Grid Fit</h3>
            <button
              onClick={onBackToMassing}
              className="text-[10px] font-bold text-sky-700 hover:underline"
            >
              ← Edit Massing
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-xs">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 py-1.5">
              <div className="font-extrabold text-emerald-700">{separationStats.singleCells}</div>
              <div className="text-[9px] text-emerald-800">OK BAYS</div>
            </div>
            <div className={`rounded-lg border py-1.5 ${separationStats.collisionCells > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
              <div className={`font-extrabold ${separationStats.collisionCells > 0 ? 'text-amber-700' : 'text-slate-600'}`}>{separationStats.collisionCells}</div>
              <div className="text-[9px] text-slate-600">COLLISIONS</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5">
              <div className="font-extrabold text-slate-700">{separationStats.emptyCells}</div>
              <div className="text-[9px] text-slate-500">EMPTY/PASS</div>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold uppercase tracking-wider text-slate-600">Stage 3 Sq.Ft Check</span>
              <span className={`rounded-full border px-1.5 py-0.5 font-bold ${stage3Status.badgeClass}`}>
                {stage3Status.label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 text-center font-mono text-[10px]">
              <div className="rounded bg-white py-1">
                <div className="font-bold text-slate-900">~{areaSummary.gridBayBuiltUpSqFt.toLocaleString()}</div>
                <div className="font-sans text-[8.5px] text-slate-500">Grid Est.</div>
              </div>
              <div className="rounded bg-white py-1">
                <div className="font-bold text-emerald-700">{cad.rooms.length ? `~${areaSummary.cadBuiltUpSqFt.toLocaleString()}` : '—'}</div>
                <div className="font-sans text-[8.5px] text-slate-500">CAD Est.</div>
              </div>
              <div className="rounded bg-white py-1">
                <div className="font-bold text-sky-700">~{areaSummary.clientGfSqFt.toLocaleString()}</div>
                <div className="font-sans text-[8.5px] text-slate-500">Client sf</div>
              </div>
            </div>
            {wallTopo.hasWalls && (
              <div className={`flex flex-wrap items-center justify-between gap-1 rounded px-2 py-1 font-mono text-[9.5px] ${
                wallTopo.hasOpenGap ? 'bg-amber-100 text-amber-950' : 'bg-emerald-50 text-emerald-900'
              }`}>
                {wallTopo.hasOpenGap ? (
                  <span>⚠ Outer boundary has an open gap — close walls for live enclosed area</span>
                ) : (
                  <>
                    <span>Enclosed: <strong>{wallTopo.enclosedNetSqFt} sf</strong>{wallTopo.semiOpenSqFt > 0 ? ` + Sitout/Open: ${wallTopo.semiOpenSqFt} sf` : ''}</span>
                    <span>{wallTopo.boundaryWallIds.length} ext · {wallTopo.sitoutEdgeWallIds.length} sitout</span>
                  </>
                )}
              </div>
            )}
          </div>

          {cad.walls.length > 0 && rooms.some((rm) => !cad.rooms.some((cr) => cr.id === rm.id)) && (
            <div className="space-y-1.5 rounded-xl border border-sky-300 bg-sky-50 p-2.5 text-[11px] text-sky-950">
              <div className="font-bold">New room(s) added in Bubbles/Massing!</div>
              <button
                onClick={handleBuildWallsFromShapes}
                className="w-full rounded-lg bg-sky-700 py-1 font-bold text-white hover:bg-sky-800"
              >
                Sync & Rebuild Walls from Latest Rooms
              </button>
            </div>
          )}

          {separationStats.collisionCells > 0 ? (
            <div className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>Use <strong>+ Grid X</strong> or <strong>+ Grid Y</strong> between colliding bubbles (hatched bays) or drag gridlines to isolate every room!</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-[11px] font-semibold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              <span>Every occupied bay holds one room cleanly!</span>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            <button onClick={handleAutoRelabel} className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">
              <Tag className="h-3 w-3" /> Relabel A/B/1/2
            </button>
            <button onClick={handleAutoColumns} className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50">
              <Square className="h-3 w-3" /> Auto Columns
            </button>
            {cad.walls.length > 0 && (
              <button onClick={handleClearWallsAndOpenings} className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100">
                <RotateCcw className="h-3 w-3" /> Reset Walls
              </button>
            )}
          </div>
        </div>

        {/* Context Inspector (Cell / Grid / Wall / Opening / Column / Room) */}
        <div className="flex-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-studio space-y-3 overflow-y-auto">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              {tool === 'staircase' || selection?.kind === 'stair' ? 'Pro Staircase Designer' : 'Inspector'}
            </h3>
            {selection && selection.kind !== 'cell' && selection.kind !== 'stair' && (
              <button onClick={deleteSelection} className="flex items-center gap-1 rounded bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-100">
                <Trash2 className="h-3 w-3" /> Delete
              </button>
            )}
          </div>

          {(tool === 'staircase' || selection?.kind === 'stair') && (
            <StaircaseStudioPanel
              site={site}
              rooms={cad.rooms}
              staircases={cad.staircases || []}
              selectedStairId={selection?.kind === 'stair' ? selection.id : null}
              onSelectStair={(id) => setSelection(id ? { kind: 'stair', id } : null)}
              onAddStair={(type: StaircaseType, roomId?: string) => {
                const rm = cad.rooms.find((r) => r.id === roomId) || cad.rooms.find((r) => r.category === 'staircase');
                const cx = rm ? rm.xM + rm.wM / 2 : houseW / 2;
                const cy = rm ? rm.yM + rm.hM / 2 : houseH / 2;
                const rawSt = createStaircaseFromCatalog(type, cx, cy, rm?.id, {
                  mode: project.activeFloor === 'first' ? 'down' : 'up',
                });
                const placed = rm ? fitStaircaseToRoom(rawSt, rm) : rawSt;
                commitCAD((p) => ({ ...p, staircases: [...(p.staircases || []), placed] }));
                setSelection({ kind: 'stair', id: placed.id });
                flash(`Placed ${placed.label} staircase${rm ? ` in ${rm.name}` : ''}`);
              }}
              onUpdateStair={(id, patch) =>
                commitCAD((p) => ({
                  ...p,
                  staircases: (p.staircases || []).map((s) => (s.id === id ? { ...s, ...patch } : s)),
                }))
              }
              onDeleteStair={(id) => {
                commitCAD((p) => ({ ...p, staircases: (p.staircases || []).filter((s) => s.id !== id) }));
                setSelection(null);
              }}
            />
          )}

          {!(tool === 'staircase' || selection?.kind === 'stair') && selCell && (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">
                  Bay {selCell.leftGrid.label}–{selCell.rightGrid.label} × {selCell.topGrid.label}–{selCell.bottomGrid.label}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {Math.round(selCell.wM * selCell.hM * 10.7639)} sf
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-600">
                {fmtDim(selCell.wM, unit)} × {fmtDim(selCell.hM, unit)}
              </div>
              {selCell.assignedRoom && (() => {
                const baySf = Math.round(selCell.wM * selCell.hM * SQFT_PER_SQM);
                const diff = baySf - selCell.assignedRoom.targetSqFt;
                return (
                  <div className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold ${
                    Math.abs(diff) <= 25 ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : diff > 0 ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}>
                    Target {selCell.assignedRoom.targetSqFt} sf vs Bay {baySf} sf ({diff >= 0 ? `+${diff}` : diff} sf)
                  </div>
                );
              })()}
              {selCell.bubblesInside.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-2 text-[11px]">
                  <div className="font-semibold text-slate-600">Bubble(s) inside:</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selCell.bubblesInside.map((b) => (
                      <span key={b.id} className="rounded bg-white px-1.5 py-0.5 font-semibold text-slate-800 border border-slate-200">
                        {b.number}. {b.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="mb-1 block text-[10px] font-semibold text-slate-500">Assign Room to this Bay</label>
                <select
                  value={selCell.isManual ? (selCell.assignedRoomId ?? '__EMPTY__') : '__AUTO__'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '__AUTO__') assignCell(selCell.key, 'AUTO');
                    else if (v === '__EMPTY__') assignCell(selCell.key, null);
                    else assignCell(selCell.key, v);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                >
                  <option value="__AUTO__">Auto (Follow Bubble Center)</option>
                  <option value="__EMPTY__">Empty / Open Passage / Void</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.number}. {r.name} ({r.targetSqFt} sf)
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[10px] text-slate-400">
                  Tip: Assign two adjacent bays to the same room to merge them seamlessly with no divider wall!
                </p>
              </div>
            </div>
          )}

          {selGrid && (
            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-900">Grid Line {selGrid.label} ({selGrid.axis.toUpperCase()}-Axis)</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500">Label</label>
                  <input
                    type="text"
                    value={selGrid.label}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        gridsX: p.gridsX.map((g) => (g.id === selGrid.id ? { ...g, label: e.target.value } : g)),
                        gridsY: p.gridsY.map((g) => (g.id === selGrid.id ? { ...g, label: e.target.value } : g)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Position (m)</label>
                  <input
                    type="number"
                    step="0.15"
                    value={selGrid.posM}
                    onChange={(e) => {
                      const val = round2(Number(e.target.value) || 0);
                      commitCAD((p) => ({
                        ...p,
                        gridsX: p.gridsX.map((g) => (g.id === selGrid.id ? { ...g, posM: val } : g)),
                        gridsY: p.gridsY.map((g) => (g.id === selGrid.id ? { ...g, posM: val } : g)),
                      }));
                    }}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {selWall && (
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between font-bold text-slate-900">
                <span>Wall Segment</span>
                <span className="font-mono text-emerald-700">{fmtDim(wallLength(selWall), unit)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500">Thickness</label>
                  <select
                    value={selWall.thicknessM}
                    onChange={(e) => commitCAD((p) => ({ ...p, walls: p.walls.map((w) => (w.id === selWall.id ? { ...w, thicknessM: Number(e.target.value) } : w)) }))}
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  >
                    <option value={0.115}>115mm (4.5")</option>
                    <option value={0.15}>150mm (6")</option>
                    <option value={0.2}>200mm (8")</option>
                    <option value={0.23}>230mm (9")</option>
                    <option value={0.3}>300mm Cavity</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Type</label>
                  <select
                    value={selWall.type}
                    onChange={(e) => {
                      const nextT = e.target.value as WallType;
                      const nextTh = nextT === 'railing' ? 0.08 : nextT === 'cavity' ? 0.3 : nextT === 'exterior' ? 0.23 : 0.115;
                      const nextH = nextT === 'railing' ? 1.05 : nextT === 'low' ? 0.45 : 3.0;
                      commitCAD((p) => ({
                        ...p,
                        walls: p.walls.map((w) =>
                          w.id === selWall.id
                            ? { ...w, type: nextT, thicknessM: nextTh, heightM: nextH, ...(nextT === 'railing' ? { material: 'railing', railingStyle: w.railingStyle || 'glass_wood' } : {}) }
                            : w
                        ),
                      }));
                    }}
                    className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="exterior">Exterior</option>
                    <option value="cavity">West Cavity</option>
                    <option value="interior">Interior</option>
                    <option value="low">Low Curb (Sitout)</option>
                    <option value="railing">Railing / Balustrade</option>
                    <option value="jali">Jali Screen</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[10px] text-slate-500">Material</label>
                <select
                  value={selWall.material}
                  onChange={(e) => commitCAD((p) => ({ ...p, walls: p.walls.map((w) => (w.id === selWall.id ? { ...w, material: e.target.value as WallMaterial } : w)) }))}
                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                >
                  <option value="laterite">Laterite Stone</option>
                  <option value="porotherm">Porotherm Block</option>
                  <option value="brick">Burnt Clay Brick</option>
                  <option value="solid_block">Solid Block</option>
                  <option value="glass">Glass Partition</option>
                  <option value="jali">Terracotta Jali</option>
                  <option value="railing">Glass / Steel Railing</option>
                </select>
              </div>
              {selWall.type === 'railing' && (
                <div>
                  <label className="text-[10px] text-slate-500">Railing Style</label>
                  <select
                    value={selWall.railingStyle || 'glass_wood'}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        walls: p.walls.map((w) => (w.id === selWall.id ? { ...w, railingStyle: e.target.value as HandrailStyle } : w)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-semibold"
                  >
                    <option value="glass_wood">Glass + Wood Handrail</option>
                    <option value="steel">SS Steel Balustrade</option>
                    <option value="parapet">Masonry Parapet (1.05m)</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {selOp && (
            <div className="space-y-2.5 text-xs">
              <div className="font-bold text-slate-900">Opening: {selOp.tag} ({selOp.type.replace('_', ' ')})</div>
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="text-[10px] text-slate-500">Width (m)</label>
                  <input type="number" step="0.05" min="0.45" value={selOp.widthM} onChange={(e) => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, widthM: Number(e.target.value) || 0.9 } : o)) }))} className="w-full rounded border border-slate-300 px-1.5 py-1 font-mono text-xs" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Height (m)</label>
                  <input type="number" step="0.05" min="0.4" value={selOp.heightM} onChange={(e) => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, heightM: Number(e.target.value) || 2.1 } : o)) }))} className="w-full rounded border border-slate-300 px-1.5 py-1 font-mono text-xs" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Sill (m)</label>
                  <input type="number" step="0.05" min="0" value={selOp.sillM} onChange={(e) => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, sillM: Number(e.target.value) || 0 } : o)) }))} className="w-full rounded border border-slate-300 px-1.5 py-1 font-mono text-xs" />
                </div>
              </div>
              <div>
                <label className="text-[10px] text-slate-500">Offset along host wall (m)</label>
                <input type="number" step="0.05" value={selOp.offsetM} onChange={(e) => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, offsetM: Number(e.target.value) || 0.5 } : o)) }))} className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs" />
              </div>
              {(selOp.type === 'door' || selOp.type === 'main_door') && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, flipSide: o.flipSide === 1 ? -1 : 1 } : o)) }))}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-slate-50 py-1.5 font-semibold hover:bg-slate-100"
                  >
                    <FlipVertical className="h-3.5 w-3.5" /> Flip Swing
                  </button>
                  <button
                    onClick={() => commitCAD((p) => ({ ...p, openings: p.openings.map((o) => (o.id === selOp.id ? { ...o, flipHinge: o.flipHinge === 1 ? -1 : 1 } : o)) }))}
                    className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-slate-50 py-1.5 font-semibold hover:bg-slate-100"
                  >
                    <FlipHorizontal className="h-3.5 w-3.5" /> Flip Hinge
                  </button>
                </div>
              )}
            </div>
          )}

          {selCol && (
            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-900">RCC Column {selCol.label}</div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500">Width (m)</label>
                  <input type="number" step="0.01" value={selCol.wM} onChange={(e) => commitCAD((p) => ({ ...p, columns: p.columns.map((c) => (c.id === selCol.id ? { ...c, wM: Number(e.target.value) || 0.23 } : c)) }))} className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Depth (m)</label>
                  <input type="number" step="0.01" value={selCol.dM} onChange={(e) => commitCAD((p) => ({ ...p, columns: p.columns.map((c) => (c.id === selCol.id ? { ...c, dM: Number(e.target.value) || 0.3 } : c)) }))} className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs" />
                </div>
              </div>
              <select
                value={selCol.shape}
                onChange={(e) => commitCAD((p) => ({ ...p, columns: p.columns.map((c) => (c.id === selCol.id ? { ...c, shape: e.target.value as 'rect' | 'round' } : c)) }))}
                className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="rect">Rectangular RCC</option>
                <option value="round">Circular RCC</option>
              </select>
            </div>
          )}

          {selCutout && (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between font-bold text-rose-900">
                <span>Floor Slab Cutout & Rail</span>
                <span className="font-mono text-rose-700">-{getShapeAreaSqFt(selCutout)} sf</span>
              </div>
              <input
                type="text"
                value={selCutout.label}
                onChange={(e) =>
                  commitCAD((p) => ({
                    ...p,
                    cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, label: e.target.value } : c)),
                  }))
                }
                className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-bold"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500">Cut Width (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.6"
                    value={selCutout.wM}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, wM: Math.max(0.6, round2(Number(e.target.value) || 1)), polygon: undefined } : c)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Cut Depth (m)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.6"
                    value={selCutout.hM}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, hM: Math.max(0.6, round2(Number(e.target.value) || 1)), polygon: undefined } : c)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">Protective Handrail Edges</div>
                <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
                  {['Top', 'Right', 'Bot', 'Left'].map((side, idx) => (
                    <button
                      key={side}
                      onClick={() =>
                        commitCAD((p) => ({
                          ...p,
                          cutouts: (p.cutouts || []).map((c) => {
                            if (c.id !== selCutout.id) return c;
                            const next = [...c.railingEdges];
                            next[idx] = !next[idx];
                            return { ...c, railingEdges: next };
                          }),
                        }))
                      }
                      className={`rounded border py-1 font-bold ${
                        selCutout.railingEdges[idx]
                          ? 'border-slate-900 bg-slate-900 text-teal-300'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {side}: {selCutout.railingEdges[idx] ? 'RAIL' : 'OPEN'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500">Handrail Style</label>
                  <select
                    value={selCutout.railingStyle}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, railingStyle: e.target.value as HandrailStyle } : c)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-1.5 py-1 text-xs"
                  >
                    <option value="glass_wood">Glass + Wood</option>
                    <option value="steel">SS Steel Rail</option>
                    <option value="parapet">Masonry Parapet</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-slate-500">Height (m)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.75"
                    max="1.4"
                    value={selCutout.railingHeightM}
                    onChange={(e) =>
                      commitCAD((p) => ({
                        ...p,
                        cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, railingHeightM: round2(Number(e.target.value) || 1.05) } : c)),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={selCutout.excludeFromArea !== false}
                  onChange={(e) =>
                    commitCAD((p) => ({
                      ...p,
                      cutouts: (p.cutouts || []).map((c) => (c.id === selCutout.id ? { ...c, excludeFromArea: e.target.checked } : c)),
                    }))
                  }
                  className="accent-rose-600"
                />
                Deduct cutout area from floor total
              </label>
            </div>
          )}

          {selRoom && (
            <div className="space-y-2 text-xs">
              <div className="font-bold text-slate-900">Room Zone #{selRoom.number}</div>
              {(() => {
                const actualSf = getShapeAreaSqFt(selRoom);
                const bubble = rooms.find((rm) => rm.id === selRoom.id);
                const diff = bubble ? actualSf - bubble.targetSqFt : 0;
                return (
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-700">
                    {fmtDim(selRoom.wM, unit)} × {fmtDim(selRoom.hM, unit)} = <strong>{actualSf} sf</strong> ({getShapeAreaSqM(selRoom).toFixed(2)} m²)
                    {bubble && (
                      <div className={Math.abs(diff) <= 25 ? 'text-emerald-700' : 'text-amber-700'}>
                        vs Target {bubble.targetSqFt} sf ({diff >= 0 ? `+${diff}` : diff} sf)
                      </div>
                    )}
                  </div>
                );
              })()}
              <input
                type="text"
                value={selRoom.name}
                onChange={(e) => commitCAD((p) => ({ ...p, rooms: p.rooms.map((r) => (r.id === selRoom.id ? { ...r, name: e.target.value } : r)) }))}
                className="w-full rounded border border-slate-300 px-2 py-1 font-semibold text-xs"
              />
              <select
                value={selRoom.floorFinish}
                onChange={(e) => commitCAD((p) => ({ ...p, rooms: p.rooms.map((r) => (r.id === selRoom.id ? { ...r, floorFinish: e.target.value as FloorFinish } : r)) }))}
                className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
              >
                {(Object.keys(FINISH_LABELS) as FloorFinish[]).map((fk) => (
                  <option key={fk} value={fk}>{FINISH_LABELS[fk]}</option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={selRoom.showFurniture}
                  onChange={(e) => commitCAD((p) => ({ ...p, rooms: p.rooms.map((r) => (r.id === selRoom.id ? { ...r, showFurniture: e.target.checked } : r)) }))}
                  className="accent-emerald-600"
                />
                Show Furniture in Final Plan
              </label>
            </div>
          )}

          {!selection && tool !== 'staircase' && (
            <ol className="space-y-1.5 text-[11px] leading-relaxed text-slate-600">
              <li><strong className="text-slate-900">3A. Grid over Bubbles:</strong> Drag red dashed gridlines or use <strong>+ Grid X / + Grid Y</strong> until every bubble sits in its own bay. Click any bay to assign or merge rooms.</li>
              <li><strong className="text-slate-900">3B. Walls & Columns:</strong> Click <strong>Build Walls from Grid</strong> (or use <strong>Toggle Wall</strong> on any grid edge & <strong>Draw Wall</strong>).</li>
              <li><strong className="text-slate-900">3C. Doors & Windows:</strong> Click <strong>Auto-Place Openings</strong> or snap doors/windows/arches manually onto any wall, then slide or flip swing!</li>
            </ol>
          )}
        </div>

        {/* Roof Overhang & Continue */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-studio space-y-2.5 text-xs">
          <div className="flex justify-between text-[11px]">
            <span className="font-semibold text-slate-600">Monsoon Chajja Overhang</span>
            <span className="font-mono font-bold text-slate-900">{Math.round(cad.roofOverhangM * 1000)}mm</span>
          </div>
          <input
            type="range"
            min="0.3"
            max="1.2"
            step="0.05"
            value={cad.roofOverhangM}
            onChange={(e) => silentUpdateCAD((p) => ({ ...p, roofOverhangM: Number(e.target.value) }))}
            className="w-full accent-emerald-600"
          />

          <button
            onClick={onNext}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-xs font-extrabold text-white shadow hover:bg-slate-800"
          >
            Stage 05: Presentation & Working Sheet <ArrowRight className="h-4 w-4 text-emerald-400" />
          </button>
        </div>
      </div>
    </div>
  );
};
