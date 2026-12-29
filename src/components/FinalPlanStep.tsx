import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileCode2,
  FileJson,
  Printer,
  Trees,
  Sparkles,
  Table,
  X,
  Plus,
  Trash2,
  Eye,
  Compass,
  SlidersHorizontal,
  Armchair,
  RotateCcw,
  RotateCw,
  FlipHorizontal,
  Lock,
  Unlock,
  Copy,
  Undo2,
  Redo2,
  Move,
  Tag,
  Maximize2,
  Wand2,
  ArrowUp,
  ArrowDown,
  Building2,
  ArrowRight,
  Footprints,
  Palette,
  Box,
  Fence,
} from 'lucide-react';
import {
  FloorCutout,
  FloorFinish,
  FurnitureCategory,
  FurnitureItem,
  FurnitureKind,
  HandrailStyle,
  LandscapeKind,
  LandscapeTree,
  PlanRoomZone,
  PlotCorners,
  ProjectState,
  RenderTheme,
  StaircaseItem,
  StaircaseType,
  WallType,
} from '../types/architecture';
import { DEFAULT_FINISH_BY_CAT, FINISH_LABELS } from '../utils/presets';
import {
  analyzeWallTopologyAndArea,
  autoClassifyBoundaryWalls,
  derivePlanRoomsForCAD,
  fmtDim,
  getCADMetrics,
  getShapeAreaSqFt,
  getEffectiveFloorAreaSqM,
  getShapeAreaSqM,
  getShapePolygon,
  isExcludedVoidRoom,
  polygonCentroid,
  SQFT_PER_SQM,
  wallLength,
  wallRectPoints,
} from '../utils/cadCompiler';
import {
  autoPopulateFurnitureForCAD,
  createFurnitureFromCatalog,
  fitPlotAndLandscapeToCAD,
  FURNITURE_CATALOG,
  FURNITURE_CATEGORIES,
  generateFurnitureForRoom,
} from '../utils/furnitureLibrary';
import {
  exportProjectJSON,
  exportProjectToDXF,
  exportSVGElement,
  exportSVGToPNG,
} from '../utils/exportUtils';
import { FurnitureItemSVG } from './FurnitureItemSVG';
import {
  generateLushLandscapeForCAD,
  LANDSCAPE_CATALOG,
  LandscapeIconSVG,
  resolveLandscapeKind,
} from './LandscapeIconSVG';
import { Isometric3DPlanSVG } from './Isometric3DPlanSVG';
import { NorthCompassSVG } from './NorthCompassSVG';
import { StaircaseSVG } from './StaircaseSVG';
import { StaircaseStudioPanel } from './StaircaseStudioPanel';
import { FloorCutoutSVG } from './FloorCutoutSVG';
import { createStaircaseFromCatalog, fitStaircaseToRoom } from '../utils/staircaseEngine';

interface FinalPlanStepProps {
  project: ProjectState;
  setProject: React.Dispatch<React.SetStateAction<ProjectState>>;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRunAudit: () => void;
  aiLoading: boolean;
  onNotify?: (msg: string) => void;
  onStartFirstFloor?: () => void;
  onSwitchFloor?: (floor: 'ground' | 'first') => void;
}

type PlanEditMode = 'view' | 'furniture' | 'staircase' | 'cutout' | 'floors' | 'labels' | 'site';

const FLOOR_SWATCHES: { label: string; hex: string }[] = [
  { label: 'Honey Oak', hex: '#e5ca9f' },
  { label: 'Warm Teak', hex: '#d4ae7e' },
  { label: 'Dark Walnut', hex: '#8e6d53' },
  { label: 'Ivory Tile', hex: '#f6f3ec' },
  { label: 'Marble Grey', hex: '#e7e5e0' },
  { label: 'Warm Sand', hex: '#eedec8' },
  { label: 'Terracotta', hex: '#c87355' },
  { label: 'Sage Tint', hex: '#d7e2d0' },
  { label: 'Soft Mint', hex: '#d4eae3' },
];

const THEME_CFG: Record<
  RenderTheme,
  {
    label: string;
    sheetBg: string;
    gardenFill: string;
    padFill: string;
    wallExt: string;
    wallInt: string;
    text: string;
    muted: string;
    accent: string;
    grid: string;
  }
> = {
  presentation: {
    label: 'Presentation',
    sheetBg: '#dde0d7',
    gardenFill: '#d6d9ce',
    padFill: '#ffffff',
    wallExt: '#3a3f44',
    wallInt: '#4f555b',
    text: '#1f2937',
    muted: '#6b7280',
    accent: '#4a5a44',
    grid: '#cbd5e1',
  },
  watercolor_ink: {
    label: 'Watercolor',
    sheetBg: '#f6f6f3',
    gardenFill: '#f7f7f4',
    padFill: '#ffffff',
    wallExt: '#1c2026',
    wallInt: '#2b3038',
    text: '#1c2026',
    muted: '#5c6470',
    accent: '#587846',
    grid: '#d5dbe3',
  },
  editorial_minimal: {
    label: 'Editorial Line',
    sheetBg: '#faf9f6',
    gardenFill: '#faf9f6',
    padFill: '#ffffff',
    wallExt: '#0f172a',
    wallInt: '#1e293b',
    text: '#0f172a',
    muted: '#64748b',
    accent: '#d9634c',
    grid: '#e2e8f0',
  },
  isometric_3d: {
    label: '3D Cutaway',
    sheetBg: '#c9d4e3',
    gardenFill: '#c9d4e3',
    padFill: '#f4f7fb',
    wallExt: '#1e293b',
    wallInt: '#334155',
    text: '#0f172a',
    muted: '#475569',
    accent: '#0f766e',
    grid: '#cbd5e1',
  },
  cad_working: {
    label: 'CAD Working',
    sheetBg: '#ffffff',
    gardenFill: '#ffffff',
    padFill: '#ffffff',
    wallExt: '#0f172a',
    wallInt: '#334155',
    text: '#0f172a',
    muted: '#64748b',
    accent: '#059669',
    grid: '#cbd5e1',
  },
  blueprint: {
    label: 'Blueprint',
    sheetBg: '#0b192c',
    gardenFill: '#0e223d',
    padFill: '#122b4c',
    wallExt: '#e2e8f0',
    wallInt: '#94a3b8',
    text: '#f8fafc',
    muted: '#94a3b8',
    accent: '#38bdf8',
    grid: '#1e3a5f',
  },
  tracing: {
    label: 'Tracing Paper',
    sheetBg: '#f6efe2',
    gardenFill: '#efe5d3',
    padFill: '#fbf7ee',
    wallExt: '#3b2f2a',
    wallInt: '#6b5b53',
    text: '#29211d',
    muted: '#7a6a60',
    accent: '#b45309',
    grid: '#dfd3be',
  },
};

const r2 = (v: number) => Math.round(v * 100) / 100;

export const FinalPlanStep: React.FC<FinalPlanStepProps> = ({
  project,
  setProject,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRunAudit,
  aiLoading,
  onNotify,
  onStartFirstFloor,
  onSwitchFloor,
}) => {
  const { site, cad } = project;
  const [theme, setTheme] = useState<RenderTheme>('presentation');
  const [unit, setUnit] = useState<'m' | 'ft'>('m');
  const [mode, setMode] = useState<PlanEditMode>('furniture');
  const [panelTab, setPanelTab] = useState<'library' | 'staircase' | 'cutout' | 'floors' | 'landscape' | 'inspector'>('library');
  const [landscapeGroup, setLandscapeGroup] = useState<'All' | 'Trees & Palms' | 'Plants & Hedges' | 'Water & Outdoor'>('All');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [isoCorner, setIsoCorner] = useState<0 | 1 | 2 | 3>(0);
  const [isoWallHeight, setIsoWallHeight] = useState<number>(2.15);
  const [catFilter, setCatFilter] = useState<FurnitureCategory | 'all'>('all');
  const [targetRoomId, setTargetRoomId] = useState<string>('auto');
  const [furnSnap, setFurnSnap] = useState<number>(0.05);
  const [pngScale, setPngScale] = useState<2 | 3>(2);
  const [exportBusy, setExportBusy] = useState(false);

  const [showFurniture, setShowFurniture] = useState(true);
  const [showStaircases, setShowStaircases] = useState(true);
  const [showCutouts, setShowCutouts] = useState(true);
  const [showTextures, setShowTextures] = useState(true);
  const [showOverhang, setShowOverhang] = useState(true);
  const [showTrees, setShowTrees] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [showDims, setShowDims] = useState(false);
  const [showTags, setShowTags] = useState(false);
  const [labelMode, setLabelMode] = useState<'number' | 'name' | 'area'>('area');
  const [showLegend, setShowLegend] = useState(true);
  const [showAreaBox, setShowAreaBox] = useState(true);
  const [showTitleBlock, setShowTitleBlock] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [selectedFurnId, setSelectedFurnId] = useState<string | null>(null);
  const [selectedStairId, setSelectedStairId] = useState<string | null>(null);
  const [selectedCutoutId, setSelectedCutoutId] = useState<string | null>(null);
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [selectedTreeId, setSelectedTreeId] = useState<string | null>(null);



  const [dragOp, setDragOp] = useState<
    | { kind: 'furnMove'; id: string; dx: number; dy: number }
    | { kind: 'furnRotate'; id: string }
    | { kind: 'furnResize'; id: string }
    | { kind: 'stairMove'; id: string; dx: number; dy: number }
    | { kind: 'stairRotate'; id: string }
    | { kind: 'cutoutMove'; id: string; dx: number; dy: number }
    | { kind: 'cutoutResize'; id: string; handle: 'nw' | 'ne' | 'se' | 'sw'; orig: FloorCutout }
    | { kind: 'tree'; id: string }
    | { kind: 'corner'; key: keyof PlotCorners }
    | { kind: 'label'; roomId: string; startX: number; startY: number; origDx: number; origDy: number }
    | { kind: 'legend'; dx: number; dy: number }
    | null
  >(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const threeCaptureRef = useRef<((scale?: number, filename?: string) => Promise<boolean>) | null>(null);
  const registerThreeCapture = useCallback((fn: ((scale?: number, filename?: string) => Promise<boolean>) | null) => {
    threeCaptureRef.current = fn;
  }, []);
  const tc = THEME_CFG[theme];
  const isPres = theme === 'presentation' || theme === 'watercolor_ink';
  const isWatercolor = theme === 'watercolor_ink';
  const isEditorial = theme === 'editorial_minimal';
  const isIso3D = theme === 'isometric_3d';
  const furniture = cad.furniture || [];
  const staircases = cad.staircases || [];
  const cutouts = cad.cutouts || [];
  const labelOffsets = cad.labelOffsets || {};

  const resolvedRooms = useMemo(
    () => (cad.rooms.length > 0 ? cad.rooms : derivePlanRoomsForCAD(site, project.rooms, project.massing, cad)),
    [cad, site, project.rooms, project.massing]
  );
  const metrics = useMemo(() => getCADMetrics({ ...cad, rooms: resolvedRooms }), [cad, resolvedRooms]);

  // Exact Developed Plan Area Metrics (excludes FF stair voids & deducts manual slab cutouts!)
  const developedPlan = useMemo(() => {
    const eff = getEffectiveFloorAreaSqM(resolvedRooms, cutouts, project.activeFloor);
    const carpetSqM = eff.netSlabSqM;
    const carpetSqFt = Math.round(carpetSqM * SQFT_PER_SQM);
    const excludedVoidSqFt = Math.round(eff.excludedVoidSqM * SQFT_PER_SQM);
    const cutoutDeductSqM = eff.cutoutDeductionSqM;
    const cutoutDeductSqFt = Math.round(cutoutDeductSqM * SQFT_PER_SQM);

    const rawWallFootprintSqM = cad.walls.reduce((s, w) => s + wallLength(w) * w.thicknessM, 0) * 0.92;
    const wallAreaSqFt =
      cad.walls.length > 0 ? Math.round(rawWallFootprintSqM * SQFT_PER_SQM) : Math.round(carpetSqFt * 0.12);
    const wallAreaSqM = wallAreaSqFt / SQFT_PER_SQM;
    const totalBuiltUpSqFt = carpetSqFt + wallAreaSqFt;
    const totalBuiltUpSqM = totalBuiltUpSqFt / SQFT_PER_SQM;

    const otherKey = project.activeFloor === 'ground' ? 'first' : 'ground';
    const otherFloor = project.floorStore[otherKey];
    let otherBuiltUpSqFt = 0;
    if (site.floorsCount === 2 && otherFloor?.cad?.rooms?.length) {
      const oEff = getEffectiveFloorAreaSqM(otherFloor.cad.rooms, otherFloor.cad.cutouts, otherKey);
      const oCarpet = Math.round(oEff.netSlabSqM * SQFT_PER_SQM);
      const oWall =
        otherFloor.cad.walls.length > 0
          ? Math.round(otherFloor.cad.walls.reduce((s, w) => s + wallLength(w) * w.thicknessM, 0) * 0.92 * SQFT_PER_SQM)
          : Math.round(oCarpet * 0.12);
      otherBuiltUpSqFt = oCarpet + oWall;
    }

    return {
      carpetSqM: Number(carpetSqM.toFixed(1)),
      carpetSqFt,
      excludedVoidSqFt,
      cutoutDeductSqM: Number(cutoutDeductSqM.toFixed(1)),
      cutoutDeductSqFt,
      wallAreaSqM: Number(wallAreaSqM.toFixed(1)),
      wallAreaSqFt,
      totalBuiltUpSqFt,
      totalBuiltUpSqM: Number(totalBuiltUpSqM.toFixed(1)),
      otherBuiltUpSqFt,
      combinedBuiltUpSqFt: otherBuiltUpSqFt > 0 ? totalBuiltUpSqFt + otherBuiltUpSqFt : totalBuiltUpSqFt,
    };
  }, [resolvedRooms, cutouts, cad.walls, project.activeFloor, project.floorStore, site.floorsCount]);

  const pxPerM = 46;
  const c = site.plotCorners;

  const selectedFurn = useMemo(
    () => furniture.find((f) => f.id === selectedFurnId) || null,
    [furniture, selectedFurnId]
  );
  const selectedCutout = useMemo(
    () => cutouts.find((ct) => ct.id === selectedCutoutId) || null,
    [cutouts, selectedCutoutId]
  );
  const selectedWallObj = useMemo(
    () => cad.walls.find((w) => w.id === selectedWallId) || null,
    [cad.walls, selectedWallId]
  );
  const wallTopo = useMemo(
    () => analyzeWallTopologyAndArea({ ...cad, rooms: resolvedRooms }, project.activeFloor),
    [cad, resolvedRooms, project.activeFloor]
  );

  // House outer bounding box for roof overhang & bounds check
  const houseBox = useMemo(() => {
    const xs = [
      ...cad.walls.flatMap((w) => [w.x1, w.x2]),
      ...resolvedRooms.flatMap((r) => [r.xM, r.xM + r.wM]),
    ];
    const ys = [
      ...cad.walls.flatMap((w) => [w.y1, w.y2]),
      ...resolvedRooms.flatMap((r) => [r.yM, r.yM + r.hM]),
    ];
    if (!xs.length || !ys.length) return { minX: 0, maxX: site.houseWidthM || 10, minY: 0, maxY: site.houseLengthM || 12 };
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }, [cad.walls, cad.rooms, site.houseWidthM, site.houseLengthM]);

  const legendAnchor = cad.legendPos || {
    xM: Math.max(c.ne[0], c.se[0], houseBox.maxX) + 0.9,
    yM: Math.max(houseBox.minY + 0.5, houseBox.maxY - 4.2),
  };

  const planWidthM = Math.max(0, houseBox.maxX - houseBox.minX);
  const planDepthM = Math.max(0, houseBox.maxY - houseBox.minY);
  const showSidePanel = showLegend || showAreaBox;
  const uniqueLegendRows = useMemo(() => {
    const map = new Map<number, string>();
    resolvedRooms.forEach((r) => {
      if (!map.has(r.number) && r.category !== 'foyer') map.set(r.number, r.name.toUpperCase());
    });
    return map.size;
  }, [resolvedRooms]);
  const sidePanelHeightM =
    ((showLegend ? uniqueLegendRows * 15 + 14 : 0) +
      (showAreaBox ? (developedPlan.otherBuiltUpSqFt > 0 ? 114 : 98) : 0) +
      82) /
    pxPerM;

  // Compute sheet bounding box cleanly including plot pad, trees, legend, developed area card & title block
  const minXm = Math.min(c.nw[0], c.sw[0], houseBox.minX - 1.0, ...(showTrees ? cad.trees.map((t) => t.xM - t.radiusM) : [])) - 1.4;
  const maxXm =
    Math.max(
      c.ne[0],
      c.se[0],
      houseBox.maxX + 1.0,
      ...(showTrees ? cad.trees.map((t) => t.xM + t.radiusM) : []),
      ...(showSidePanel ? [legendAnchor.xM + 5.0] : [])
    ) + 1.2;
  const minYm = Math.min(c.nw[1], c.ne[1], houseBox.minY - 1.0, ...(showTrees ? cad.trees.map((t) => t.yM - t.radiusM) : [])) - 1.2;
  const maxYm =
    Math.max(
      c.sw[1],
      c.se[1],
      houseBox.maxY + 1.0,
      ...(showTrees ? cad.trees.map((t) => t.yM + t.radiusM) : []),
      ...(showSidePanel ? [legendAnchor.yM + sidePanelHeightM] : [])
    ) + (showTitleBlock ? 2.8 : 1.2);

  const vbX = minXm * pxPerM;
  const vbY = minYm * pxPerM;
  const vbW = (maxXm - minXm) * pxPerM;
  const vbH = (maxYm - minYm) * pxPerM;

  const commitFurniture = useCallback(
    (updater: (prev: FurnitureItem[]) => FurnitureItem[]) => {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          furniture: updater(prev.cad.furniture || []),
        },
      }));
    },
    [setProject]
  );

  const duplicateSelected = useCallback(() => {
    if (!selectedFurn) return;
    const copy: FurnitureItem = {
      ...selectedFurn,
      id: `fn-${selectedFurn.kind}-${Date.now()}`,
      xM: r2(selectedFurn.xM + 0.35),
      yM: r2(selectedFurn.yM + 0.35),
      locked: false,
    };
    commitFurniture((prev) => [...prev, copy]);
    setSelectedFurnId(copy.id);
    onNotify?.(`Duplicated ${copy.label}`);
  }, [selectedFurn, commitFurniture, onNotify]);

  const deleteSelected = useCallback(() => {
    if (selectedFurnId) {
      commitFurniture((prev) => prev.filter((f) => f.id !== selectedFurnId));
      setSelectedFurnId(null);
    } else if (selectedTreeId) {
      setProject((prev) => ({
        ...prev,
        cad: { ...prev.cad, trees: prev.cad.trees.filter((t) => t.id !== selectedTreeId) },
      }));
      setSelectedTreeId(null);
    }
  }, [selectedFurnId, selectedTreeId, commitFurniture, setProject]);

  // Keyboard shortcuts while arranging furniture!
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;


      if (!selectedFurn || selectedFurn.locked) return;

      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        const delta = e.shiftKey ? -90 : 90;
        commitFurniture((prev) =>
          prev.map((f) => (f.id === selectedFurn.id ? { ...f, rotationDeg: (f.rotationDeg + delta + 360) % 360 } : f))
        );
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 0.15 : 0.05;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        commitFurniture((prev) =>
          prev.map((f) => (f.id === selectedFurn.id ? { ...f, xM: r2(f.xM + dx), yM: r2(f.yM + dy) } : f))
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedFurn, commitFurniture, duplicateSelected, deleteSelected]);

  const snap = (v: number) => (furnSnap > 0 ? r2(Math.round(v / furnSnap) * furnSnap) : r2(v));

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

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragOp) return;
    const p = toMeters(e);

    if (dragOp.kind === 'furnMove') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          furniture: (prev.cad.furniture || []).map((f) =>
            f.id === dragOp.id && !f.locked
              ? { ...f, xM: snap(p.xM - dragOp.dx), yM: snap(p.yM - dragOp.dy) }
              : f
          ),
        },
      }));
    } else if (dragOp.kind === 'furnRotate') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          furniture: (prev.cad.furniture || []).map((f) => {
            if (f.id !== dragOp.id || f.locked) return f;
            const rawDeg = (Math.atan2(p.yM - f.yM, p.xM - f.xM) * 180) / Math.PI + 90;
            const snappedDeg = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
            return { ...f, rotationDeg: (snappedDeg + 360) % 360 };
          }),
        },
      }));
    } else if (dragOp.kind === 'furnResize') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          furniture: (prev.cad.furniture || []).map((f) => {
            if (f.id !== dragOp.id || f.locked) return f;
            const rad = (-(f.rotationDeg || 0) * Math.PI) / 180;
            const vx = p.xM - f.xM;
            const vy = p.yM - f.yM;
            const lx = Math.abs(vx * Math.cos(rad) - vy * Math.sin(rad));
            const ly = Math.abs(vx * Math.sin(rad) + vy * Math.cos(rad));
            return {
              ...f,
              wM: Math.max(0.28, Math.min(6.0, snap(lx * 2))),
              dM: Math.max(0.28, Math.min(6.0, snap(ly * 2))),
            };
          }),
        },
      }));
    } else if (dragOp.kind === 'tree') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          trees: prev.cad.trees.map((t) => (t.id === dragOp.id ? { ...t, xM: r2(p.xM), yM: r2(p.yM) } : t)),
        },
      }));
    } else if (dragOp.kind === 'corner') {
      setProject((prev) => ({
        ...prev,
        site: {
          ...prev.site,
          plotCorners: { ...prev.site.plotCorners, [dragOp.key]: [r2(p.xM), r2(p.yM)] },
        },
      }));
    } else if (dragOp.kind === 'label') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          labelOffsets: {
            ...(prev.cad.labelOffsets || {}),
            [dragOp.roomId]: {
              dxM: r2(dragOp.origDx + (p.xM - dragOp.startX)),
              dyM: r2(dragOp.origDy + (p.yM - dragOp.startY)),
            },
          },
        },
      }));
    } else if (dragOp.kind === 'legend') {
      setProject((prev) => ({
        ...prev,
        cad: { ...prev.cad, legendPos: { xM: r2(p.xM - dragOp.dx), yM: r2(p.yM - dragOp.dy) } },
      }));
    } else if (dragOp.kind === 'stairMove') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          staircases: (prev.cad.staircases || []).map((st) =>
            st.id === dragOp.id && !st.locked
              ? { ...st, xM: snap(p.xM - dragOp.dx), yM: snap(p.yM - dragOp.dy) }
              : st
          ),
        },
      }));
    } else if (dragOp.kind === 'stairRotate') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          staircases: (prev.cad.staircases || []).map((st) => {
            if (st.id !== dragOp.id || st.locked) return st;
            const rawDeg = (Math.atan2(p.yM - st.yM, p.xM - st.xM) * 180) / Math.PI + 90;
            const snappedDeg = e.shiftKey ? Math.round(rawDeg) : Math.round(rawDeg / 15) * 15;
            return { ...st, rotationDeg: (snappedDeg + 360) % 360 };
          }),
        },
      }));
    } else if (dragOp.kind === 'cutoutMove') {
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          cutouts: (prev.cad.cutouts || []).map((cut) =>
            cut.id === dragOp.id
              ? { ...cut, xM: snap(p.xM - dragOp.dx), yM: snap(p.yM - dragOp.dy) }
              : cut
          ),
        },
      }));
    } else if (dragOp.kind === 'cutoutResize') {
      const { orig, handle } = dragOp;
      let x1 = orig.xM;
      let y1 = orig.yM;
      let x2 = r2(orig.xM + orig.wM);
      let y2 = r2(orig.yM + orig.hM);
      if (handle.includes('w')) x1 = Math.min(x2 - 0.6, snap(p.xM));
      if (handle.includes('e')) x2 = Math.max(x1 + 0.6, snap(p.xM));
      if (handle.includes('n')) y1 = Math.min(y2 - 0.6, snap(p.yM));
      if (handle.includes('s')) y2 = Math.max(y1 + 0.6, snap(p.yM));
      setProject((prev) => ({
        ...prev,
        cad: {
          ...prev.cad,
          cutouts: (prev.cad.cutouts || []).map((cut) =>
            cut.id === dragOp.id
              ? { ...cut, xM: r2(x1), yM: r2(y1), wM: r2(x2 - x1), hM: r2(y2 - y1), polygon: undefined }
              : cut
          ),
        },
      }));
    }
  };

  const handlePointerUp = () => {
    setDragOp(null);
  };

  const addCatalogItem = (kind: FurnitureKind) => {
    const chosenRoom =
      targetRoomId !== 'auto'
        ? resolvedRooms.find((r) => r.id === targetRoomId)
        : selectedFurn?.roomId
        ? resolvedRooms.find((r) => r.id === selectedFurn.roomId)
        : cad.rooms[0];

    const cx = chosenRoom ? chosenRoom.xM + chosenRoom.wM / 2 : (houseBox.minX + houseBox.maxX) / 2;
    const cy = chosenRoom ? chosenRoom.yM + chosenRoom.hM / 2 : (houseBox.minY + houseBox.maxY) / 2;
    const item = createFurnitureFromCatalog(kind, cx, cy, chosenRoom?.id);
    commitFurniture((prev) => [...prev, item]);
    setSelectedFurnId(item.id);
    setMode('furniture');
    setPanelTab('inspector');
    setShowFurniture(true);
    onNotify?.(`Added ${item.label}${chosenRoom ? ` to ${chosenRoom.name}` : ''}`);
  };

  const handleAutoArrangeAll = () => {
    const activeRooms = cad.rooms.length > 0 ? cad.rooms : derivePlanRoomsForCAD(site, project.rooms, project.massing, cad);
    if (activeRooms.length === 0) {
      onNotify?.('Add rooms in Stage 01 first so Auto-Arrange knows what furniture belongs in each space.');
      return;
    }
    const nextCadBase = { ...cad, rooms: activeRooms };
    const fresh = autoPopulateFurnitureForCAD(nextCadBase, activeRooms);
    const fit = fitPlotAndLandscapeToCAD(site, nextCadBase);
    setProject((prev) => ({
      ...prev,
      site: { ...prev.site, plotCorners: fit.plotCorners },
      cad: {
        ...prev.cad,
        rooms: activeRooms,
        furniture: fresh,
        trees: prev.cad.trees.length ? prev.cad.trees : fit.trees,
        legendPos: fit.legendPos,
      },
    }));
    setShowFurniture(true);
    setSelectedFurnId(null);
    onNotify?.(`Auto-arranged ${fresh.length} furniture items across ${activeRooms.length} rooms!`);
  };

  const handleAutoArrangeRoom = (roomId: string) => {
    const activeRooms = cad.rooms.length > 0 ? cad.rooms : derivePlanRoomsForCAD(site, project.rooms, project.massing, cad);
    const rm = activeRooms.find((r) => r.id === roomId);
    if (!rm) return;
    const roomItems = generateFurnitureForRoom(rm, { ...cad, rooms: activeRooms });
    setProject((prev) => ({
      ...prev,
      cad: {
        ...prev.cad,
        rooms: activeRooms,
        furniture: [...(prev.cad.furniture || []).filter((f) => f.roomId !== roomId), ...roomItems],
      },
    }));
    setShowFurniture(true);
    setSelectedFurnId(null);
    onNotify?.(`Auto-arranged ${rm.name} (${roomItems.length} items)`);
  };

  const handleFitPlotAndLegend = () => {
    const fit = fitPlotAndLandscapeToCAD(site, cad);
    setProject((prev) => ({
      ...prev,
      site: { ...prev.site, plotCorners: fit.plotCorners },
      cad: { ...prev.cad, trees: fit.trees, legendPos: fit.legendPos },
    }));
    onNotify?.('Fitted plot boundary, garden trees & legend cleanly around your house!');
  };

  const handleClearFurniture = () => {
    commitFurniture(() => []);
    setSelectedFurnId(null);
    onNotify?.('Cleared all furniture items.');
  };

  const addTree = () => {
    const newT: LandscapeTree = {
      id: `t-${Date.now()}`,
      xM: r2(houseBox.maxX + 2.1),
      yM: r2((houseBox.minY + houseBox.maxY) / 2),
      radiusM: 1.25,
      variant: ((cad.trees.length % 3) + 1) as 1 | 2 | 3,
    };
    setProject((prev) => ({ ...prev, cad: { ...prev.cad, trees: [...prev.cad.trees, newT] } }));
    setSelectedTreeId(newT.id);
    setMode('site');
    setShowTrees(true);
  };

  const handleExportPNG = async () => {
    setSelectedFurnId(null);
    setSelectedStairId(null);
    setSelectedCutoutId(null);
    setSelectedWallId(null);
    setSelectedTreeId(null);
    setExportBusy(true);
    // Allow React to clear selection outline one frame before capturing
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (isIso3D && threeCaptureRef.current) {
      const ok = await threeCaptureRef.current(
        pngScale,
        `${(site.projectName || 'archistudio').replace(/\s+/g, '_')}_3d_cutaway.png`
      );
      setExportBusy(false);
      onNotify?.(ok ? 'Exported crisp 3D cutaway PNG!' : '3D PNG capture failed.');
      return;
    }
    const res = await exportSVGToPNG(
      svgRef.current,
      `${site.projectName.replace(/\s+/g, '_')}_plan_${pngScale}x.png`,
      pngScale,
      tc.sheetBg
    );
    setExportBusy(false);
    if (res.ok) {
      onNotify?.(
        res.fallbackUsed
          ? `Exported PNG (${res.width}×${res.height}px, safe flat-color fallback)`
          : `Exported crisp ${pngScale}× PNG (${res.width}×${res.height}px)!`
      );
    } else {
      onNotify?.(`PNG export failed: ${res.error || 'Unknown error'}`);
    }
  };

  const handleExportSVG = async () => {
    if (isIso3D) {
      onNotify?.('3D Cutaway is a live WebGL render — use HD PNG or .GLB export inside the 3D view.');
      return;
    }
    setSelectedFurnId(null);
    setSelectedStairId(null);
    setSelectedCutoutId(null);
    await new Promise((r) => requestAnimationFrame(r));
    exportSVGElement(svgRef.current, `${site.projectName.replace(/\s+/g, '_')}_plan.svg`, tc.sheetBg);
    onNotify?.('Exported clean vector SVG!');
  };

  const sortedFurniture = useMemo(
    () => [...furniture].sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10)),
    [furniture]
  );

  // Quick check whether an item center falls outside house bounding box (or car porch)
  const isFurnOutOfBounds = (it: FurnitureItem) => {
    if (it.kind === 'entry_steps' || it.kind === 'planter_box' || it.category === 'vehicles') return false;
    return (
      it.xM < houseBox.minX - 0.1 ||
      it.xM > houseBox.maxX + 0.1 ||
      it.yM < houseBox.minY - 0.1 ||
      it.yM > houseBox.maxY + 0.1
    );
  };

  const legendItems = useMemo(() => {
    const map = new Map<number, string>();
    resolvedRooms.forEach((r) => {
      if (!map.has(r.number) && r.category !== 'foyer') {
        map.set(r.number, r.name.toUpperCase());
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [resolvedRooms]);

  const openingSchedule = useMemo(() => {
    const g = new Map<string, { tag: string; type: string; w: number; h: number; sill: number; qty: number }>();
    cad.openings.forEach((op) => {
      const k = `${op.tag}-${op.widthM}-${op.heightM}-${op.sillM}`;
      const cur = g.get(k);
      if (cur) cur.qty += 1;
      else g.set(k, { tag: op.tag, type: op.type.replace('_', ' '), w: op.widthM, h: op.heightM, sill: op.sillM, qty: 1 });
    });
    return Array.from(g.values()).sort((a, b) => a.tag.localeCompare(b.tag));
  }, [cad.openings]);

  const selectedRoomObj = useMemo(
    () => resolvedRooms.find((r) => r.id === selectedRoomId) || resolvedRooms[0] || null,
    [resolvedRooms, selectedRoomId]
  );

  const selectedLandscapeObj = useMemo(
    () => cad.trees.find((t) => t.id === selectedTreeId) || null,
    [cad.trees, selectedTreeId]
  );

  const patchRoomStyle = (roomId: string, patch: Partial<PlanRoomZone>) => {
    setProject((prev) => {
      const baseRooms =
        prev.cad.rooms.length > 0
          ? prev.cad.rooms
          : derivePlanRoomsForCAD(prev.site, prev.rooms, prev.massing, prev.cad);
      return {
        ...prev,
        cad: {
          ...prev.cad,
          rooms: baseRooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)),
        },
      };
    });
  };

  const applyFloorPresetBatch = (preset: 'wood_beds' | 'marble_living' | 'reset') => {
    setProject((prev) => {
      const baseRooms =
        prev.cad.rooms.length > 0
          ? prev.cad.rooms
          : derivePlanRoomsForCAD(prev.site, prev.rooms, prev.massing, prev.cad);
      const next = baseRooms.map((r) => {
        if (preset === 'wood_beds') {
          if (r.category === 'master_bedroom' || r.category === 'bedroom' || r.category === 'study') {
            return { ...r, floorFinish: 'walnut' as FloorFinish, floorColor: undefined };
          }
          if (r.category === 'balcony' || r.category === 'dining') {
            return { ...r, floorFinish: 'teak' as FloorFinish, floorColor: undefined };
          }
          return r;
        }
        if (preset === 'marble_living') {
          if (['living', 'family_living', 'dining', 'foyer', 'kitchen'].includes(r.category)) {
            return { ...r, floorFinish: 'marble_grid' as FloorFinish, floorColor: undefined };
          }
          return r;
        }
        return {
          ...r,
          floorFinish: DEFAULT_FINISH_BY_CAT[r.category] || 'vitrified',
          floorColor: undefined,
          floorRotate: 0 as const,
        };
      });
      return { ...prev, cad: { ...prev.cad, rooms: next } };
    });
    onNotify?.(
      preset === 'wood_beds'
        ? 'Applied Walnut & Teak wooden floors to Bedrooms, Study & Dining!'
        : preset === 'marble_living'
        ? 'Applied Large Marble Tile Grid to Living, Dining, Foyer & Kitchen!'
        : 'Reset all room floors to default finishes.'
    );
  };

  const addLandscapeItem = (kind: LandscapeKind) => {
    const entry = LANDSCAPE_CATALOG.find((e) => e.kind === kind) || LANDSCAPE_CATALOG[0];
    const isIndoor = kind === 'potted_plant';
    const xM = isIndoor ? r2((houseBox.minX + houseBox.maxX) / 2) : r2(houseBox.maxX + 1.9);
    const yM = isIndoor ? r2((houseBox.minY + houseBox.maxY) / 2) : r2((houseBox.minY + houseBox.maxY) / 2 + (Math.random() - 0.5) * 3);
    const newItem: LandscapeTree = {
      id: `ls-${kind}-${Date.now()}`,
      kind,
      label: entry.label,
      xM,
      yM,
      radiusM: entry.defaultRadiusM,
      variant: ((cad.trees.length % 3) + 1) as 1 | 2 | 3,
      rotationDeg: 0,
      color: entry.defaultColor,
    };
    setProject((prev) => ({ ...prev, cad: { ...prev.cad, trees: [...prev.cad.trees, newItem] } }));
    setSelectedTreeId(newItem.id);
    setMode('site');
    setPanelTab('landscape');
    setShowTrees(true);
    onNotify?.(`Added ${entry.label} — drag it anywhere on the plan!`);
  };

  const patchSelectedLandscape = (patch: Partial<LandscapeTree>) => {
    if (!selectedTreeId) return;
    setProject((prev) => ({
      ...prev,
      cad: { ...prev.cad, trees: prev.cad.trees.map((t) => (t.id === selectedTreeId ? { ...t, ...patch } : t)) },
    }));
  };

  const handleAutoLushGarden = () => {
    const lush = generateLushLandscapeForCAD(site, cad);
    setProject((prev) => ({ ...prev, cad: { ...prev.cad, trees: lush } }));
    setShowTrees(true);
    setSelectedTreeId(null);
    onNotify?.(`Added ${lush.length} lush trees, coconut palms, shrubs & stepping stones around your home!`);
  };

  const floorPatternId = (finish: FloorFinish, rot?: 0 | 90) => {
    if (!showTextures) return 'none';
    const v = rot === 90 ? '-v' : '';
    if (finish === 'teak') return `url(#pat-teak${v})`;
    if (finish === 'walnut') return `url(#pat-walnut${v})`;
    if (finish === 'oak') return `url(#pat-oak${v})`;
    if (finish === 'marble_grid') return 'url(#pat-marble)';
    if (finish === 'terracotta') return 'url(#pat-terracotta)';
    if (finish === 'paver') return 'url(#pat-paver)';
    if (finish === 'wet_tile') return 'url(#pat-wet)';
    if (finish === 'pebble') return 'url(#pat-pebble)';
    if (finish === 'granite') return 'url(#pat-granite)';
    if (finish === 'concrete') return '#d4d7dc';
    if (finish === 'solid') return '#f5f0e6';
    return isPres ? '#fdfdfd' : tc.padFill;
  };

  const plotPolyPts = [
    `${c.nw[0] * pxPerM},${c.nw[1] * pxPerM}`,
    `${c.ne[0] * pxPerM},${c.ne[1] * pxPerM}`,
    `${c.se[0] * pxPerM},${c.se[1] * pxPerM}`,
    `${c.sw[0] * pxPerM},${c.sw[1] * pxPerM}`,
  ].join(' ');

  const filteredCatalog = useMemo(
    () => (catFilter === 'all' ? FURNITURE_CATALOG : FURNITURE_CATALOG.filter((it) => it.category === catFilter)),
    [catFilter]
  );

  const patchSelectedFurn = (patch: Partial<FurnitureItem>) => {
    if (!selectedFurnId) return;
    commitFurniture((prev) => prev.map((f) => (f.id === selectedFurnId ? { ...f, ...patch } : f)));
  };

  const addManualCutout = (aroundStair = false) => {
    const st = staircases[0];
    const wM = aroundStair && st ? r2(Math.max(1.8, st.flightWidthM * 2 + st.wellGapM + 0.25)) : 2.2;
    const hM = aroundStair && st ? 2.8 : 2.4;
    const xM = aroundStair && st ? r2(st.xM - wM / 2) : r2((houseBox.minX + houseBox.maxX) / 2 - wM / 2);
    const yM = aroundStair && st ? r2(st.yM - hM / 2) : r2((houseBox.minY + houseBox.maxY) / 2 - hM / 2);
    const nextCut: FloorCutout = {
      id: `cut-${Date.now()}`,
      label: project.activeFloor === 'first' ? 'LANDING CUT' : 'SLAB VOID',
      xM,
      yM,
      wM,
      hM,
      railingEdges: [true, true, false, true],
      railingStyle: 'glass_wood',
      railingHeightM: 1.05,
      excludeFromArea: true,
      linkedStairId: aroundStair && st ? st.id : undefined,
    };
    setProject((prev) => ({ ...prev, cad: { ...prev.cad, cutouts: [...(prev.cad.cutouts || []), nextCut] } }));
    setSelectedCutoutId(nextCut.id);
    setMode('cutout');
    setPanelTab('cutout');
    setShowCutouts(true);
    setDrawerOpen(true);
    onNotify?.('Added top-floor slab cutout with protective handrails — drag corners to cut & click edges to toggle RAIL/OPEN!');
  };

  const patchCutout = (id: string, patch: Partial<FloorCutout>) => {
    setProject((prev) => ({
      ...prev,
      cad: {
        ...prev.cad,
        cutouts: (prev.cad.cutouts || []).map((ct) => (ct.id === id ? { ...ct, ...patch } : ct)),
      },
    }));
  };

  const deleteCutout = (id: string) => {
    setProject((prev) => ({
      ...prev,
      cad: { ...prev.cad, cutouts: (prev.cad.cutouts || []).filter((ct) => ct.id !== id) },
    }));
    if (selectedCutoutId === id) setSelectedCutoutId(null);
    onNotify?.('Removed floor slab cutout.');
  };

  const patchWallSegment = (wallId: string, nextType: WallType, railingStyle?: HandrailStyle) => {
    const nextTh = nextType === 'railing' ? 0.08 : nextType === 'cavity' ? 0.3 : nextType === 'exterior' ? 0.23 : 0.115;
    const nextH = nextType === 'railing' ? 1.05 : nextType === 'low' ? 0.45 : 3.0;
    setProject((prev) => ({
      ...prev,
      cad: {
        ...prev.cad,
        walls: prev.cad.walls.map((w) =>
          w.id === wallId
            ? {
                ...w,
                type: nextType,
                thicknessM: nextTh,
                heightM: nextH,
                material: nextType === 'railing' ? 'railing' : nextType === 'cavity' ? 'porotherm' : nextType === 'exterior' ? 'laterite' : nextType === 'jali' ? 'jali' : 'brick',
                ...(nextType === 'railing' ? { railingStyle: railingStyle || w.railingStyle || 'glass_wood' } : {}),
              }
            : w
        ),
      },
    }));
  };

  const handleAutoDetectBoundaryStage5 = () => {
    const { walls: classified, report } = autoClassifyBoundaryWalls(site, { ...cad, rooms: resolvedRooms }, project.activeFloor);
    setProject((prev) => ({ ...prev, cad: { ...prev.cad, walls: classified } }));
    onNotify?.(
      `Detected ${report.boundaryWallIds.length} outer boundary walls & ${report.sitoutEdgeWallIds.length} sitout/balcony edges!`
    );
  };

  return (
    <div className="mx-auto flex max-w-[1800px] flex-col gap-3 overflow-x-hidden p-3.5">
      {/* 2-Floor G+1 Continuation Banner */}
      {site.floorsCount === 2 && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-300 bg-teal-50/90 px-4 py-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-teal-950">
            <Building2 className="h-4 w-4 text-teal-700" />
            {project.activeFloor === 'ground' ? (
              <span>
                <strong>Ground Floor Plan Complete?</strong> Carry your Structural Grid, RCC Columns, and Staircase directly to the First Floor (G+1).
              </span>
            ) : (
              <span>
                <strong>Designing First Floor (G+1)</strong> — aligned directly above your Ground Floor structural grid & staircase.
              </span>
            )}
          </div>
          {project.activeFloor === 'ground' ? (
            <button
              onClick={onStartFirstFloor}
              className="flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-slate-800"
            >
              Start First Floor (G+1) <ArrowRight className="h-3.5 w-3.5 text-teal-400" />
            </button>
          ) : (
            <button
              onClick={() => onSwitchFloor?.('ground')}
              className="rounded-md border border-teal-700 bg-white px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
            >
              ← View Ground Floor Sheet
            </button>
          )}
        </div>
      )}
      {/* Top Controls Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
        {/* 7 Architectural Output Styles (2D Presentation, Watercolor & Ink, Editorial Line, 3D Cutaway, CAD, Blueprint, Tracing) */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {(['presentation', 'watercolor_ink', 'editorial_minimal', 'isometric_3d', 'cad_working', 'blueprint', 'tracing'] as RenderTheme[]).map((tm) => (
            <button
              key={tm}
              onClick={() => {
                setTheme(tm);
                if (tm === 'cad_working') {
                  setShowGrid(true);
                  setShowDims(true);
                  setShowTags(true);
                  setLabelMode('area');
                  setShowTitleBlock(true);
                } else if (tm === 'presentation' || tm === 'watercolor_ink' || tm === 'editorial_minimal') {
                  setShowGrid(false);
                  setShowDims(false);
                  setShowTags(false);
                  setLabelMode('area');
                  if (tm === 'watercolor_ink') setShowTextures(true);
                }
              }}
              className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-all ${
                theme === tm
                  ? tm === 'isometric_3d'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tm === 'isometric_3d' && <Box className="h-3 w-3" />}
              {THEME_CFG[tm].label}
            </button>
          ))}
        </div>

        {/* Manual Arrangement Mode Switcher */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-[11px] font-bold">
          {([
            { id: 'view', label: 'View', icon: Eye },
            { id: 'furniture', label: 'Furniture', icon: Armchair },
            { id: 'staircase', label: 'Stairs', icon: Footprints },
            { id: 'cutout', label: 'Walls/Rail', icon: Fence },
            { id: 'floors', label: 'Floors', icon: Palette },
            { id: 'site', label: 'Plants & Plot', icon: Trees },
            { id: 'labels', label: 'Labels', icon: Tag },
          ] as const).map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                onClick={() => {
                  setMode(m.id);
                  if (m.id !== 'view' && m.id !== 'labels') setDrawerOpen(true);
                  if (m.id === 'staircase') setPanelTab('staircase');
                  else if (m.id === 'cutout') setPanelTab('cutout');
                  else if (m.id === 'floors') setPanelTab('floors');
                  else if (m.id === 'site') setPanelTab('landscape');
                  else if (m.id === 'furniture' && panelTab !== 'library' && panelTab !== 'inspector') setPanelTab('library');
                  if (m.id !== 'furniture') setSelectedFurnId(null);
                  if (m.id !== 'staircase') setSelectedStairId(null);
                  if (m.id !== 'cutout') setSelectedCutoutId(null);
                  if (m.id !== 'site') setSelectedTreeId(null);
                }}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 transition-all ${
                  mode === m.id ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {m.label}
              </button>
            );
          })}
        </div>

        {/* Sq.Ft Summary + Exports */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setScheduleOpen((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
            title="Open Developed Plan Area Statement & Takeoff"
          >
            <span className="font-mono">Total: {developedPlan.totalBuiltUpSqFt.toLocaleString()} sq.ft</span>
            <span className="hidden font-mono text-[10px] text-emerald-700 sm:inline">(Carpet {developedPlan.carpetSqFt.toLocaleString()} sf)</span>
          </button>

          <button
            onClick={() => setScheduleOpen((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Table className="h-3.5 w-3.5 text-emerald-600" /> Qty
          </button>

          <button
            onClick={onRunAudit}
            disabled={aiLoading}
            className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" /> {aiLoading ? 'Auditing...' : 'AI'}
          </button>

          <button
            onClick={() => exportProjectToDXF(project)}
            className="flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
            title="Export AutoCAD DXF with Furniture layer"
          >
            <FileCode2 className="h-3.5 w-3.5" /> DXF
          </button>

          <button
            onClick={handleExportSVG}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            SVG
          </button>

          <div className="flex overflow-hidden rounded-lg border border-slate-900">
            <button
              onClick={handleExportPNG}
              disabled={exportBusy}
              className="flex items-center gap-1 bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" /> {exportBusy ? 'Rendering...' : `PNG ${pngScale}×`}
            </button>
            <button
              onClick={() => setPngScale((s) => (s === 2 ? 3 : 2))}
              className="border-l border-slate-700 bg-slate-800 px-1.5 font-mono text-[10px] font-bold text-emerald-300 hover:bg-slate-700"
              title="Switch PNG resolution between 2× HD and 3× Ultra"
            >
              {pngScale === 2 ? '3×?' : '2×?'}
            </button>
          </div>

          <button
            onClick={() => window.print()}
            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
            title="Print / Save as PDF (A3 Landscape)"
          >
            <Printer className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => exportProjectJSON(project)}
            className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
            title="Save JSON"
          >
            <FileJson className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Layer Toggles & Quick Arrangement Strip */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <SlidersHorizontal className="mr-1 h-3.5 w-3.5 text-slate-400" />
          {[
            { label: 'Furniture', val: showFurniture, set: setShowFurniture },
            { label: 'Stairs', val: showStaircases, set: setShowStaircases },
            { label: 'Cutouts/Rails', val: showCutouts, set: setShowCutouts },
            { label: 'Textures', val: showTextures, set: setShowTextures },
            { label: 'Overhangs', val: showOverhang, set: setShowOverhang },
            { label: 'Trees', val: showTrees, set: setShowTrees },
            { label: 'Grid/Cols', val: showGrid, set: setShowGrid },
            { label: 'Dims', val: showDims, set: setShowDims },
            { label: 'Tags', val: showTags, set: setShowTags },
            { label: 'Legend', val: showLegend, set: setShowLegend },
            { label: 'Total Sq.Ft', val: showAreaBox, set: setShowAreaBox },
            { label: 'Title Block', val: showTitleBlock, set: setShowTitleBlock },
          ].map((l) => (
            <button
              key={l.label}
              onClick={() => l.set((v) => !v)}
              className={`rounded-md border px-2 py-0.5 font-semibold ${
                l.val ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-400'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setLabelMode((m) => (m === 'number' ? 'name' : m === 'name' ? 'area' : 'number'))}
            className="rounded border border-slate-300 px-2 py-0.5 font-semibold text-slate-700"
          >
            Labels: {labelMode === 'number' ? '01, 02…' : labelMode === 'name' ? 'Names + Size' : 'Names + sf'}
          </button>
          <button
            onClick={() => setUnit(unit === 'm' ? 'ft' : 'm')}
            className="rounded border border-slate-300 px-2 py-0.5 font-mono font-bold text-slate-700"
          >
            {unit === 'm' ? 'm' : 'ft-in'}
          </button>
          <button
            onClick={handleFitPlotAndLegend}
            className="flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-0.5 font-bold text-sky-800 hover:bg-sky-100"
            title="Auto-wrap plot pad, garden trees & legend around the current house"
          >
            <Maximize2 className="h-3 w-3" /> Fit Plot/Legend
          </button>
          <button onClick={() => { onUndo(); setSelectedFurnId(null); setSelectedStairId(null); setSelectedTreeId(null); }} disabled={!canUndo} className="rounded border border-slate-300 p-1 text-slate-600 disabled:opacity-35" title="Undo (Ctrl+Z)">
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => { onRedo(); setSelectedFurnId(null); setSelectedStairId(null); setSelectedTreeId(null); }} disabled={!canRedo} className="rounded border border-slate-300 p-1 text-slate-600 disabled:opacity-35" title="Redo (Ctrl+Y)">
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setDrawerOpen((o) => !o)}
            className={`rounded border px-2 py-0.5 font-bold ${drawerOpen ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700'}`}
          >
            {drawerOpen ? 'Hide Panel' : 'Furniture Panel'}
          </button>
        </div>
      </div>

      {/* 3D Cutaway Interactive View Controls (Visible only in 3D Cutaway theme!) */}
      {isIso3D && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-300 bg-teal-50/90 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 font-extrabold text-teal-950">
              <Box className="h-4 w-4 text-teal-700" /> 3D Cutaway Camera:
            </span>
            {([
              { id: 0, label: 'Front-Right (SE)' },
              { id: 1, label: 'Front-Left (SW)' },
              { id: 2, label: 'Rear-Left (NW)' },
              { id: 3, label: 'Rear-Right (NE)' },
            ] as const).map((v) => (
              <button
                key={v.id}
                onClick={() => setIsoCorner(v.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold ${
                  isoCorner === v.id ? 'bg-slate-900 text-teal-300' : 'border border-teal-200 bg-white text-teal-900 hover:bg-teal-100'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-teal-950">
            <span className="font-sans font-bold">Wall Cut Height:</span>
            <input
              type="range"
              min="1.1"
              max="2.8"
              step="0.15"
              value={isoWallHeight}
              onChange={(e) => setIsoWallHeight(Number(e.target.value))}
              className="w-24 accent-teal-700"
            />
            <strong>{isoWallHeight.toFixed(1)}m</strong>
          </div>
        </div>
      )}

      {/* Main Layout: Presentation Sheet + Manual Arrangement Sidebar */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className={`print-sheet min-w-0 flex justify-center overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-3 ${
            drawerOpen ? 'lg:col-span-9' : 'lg:col-span-12'
          }`}
        >
          {isIso3D ? (
            <Isometric3DPlanSVG
              svgRef={svgRef}
              site={site}
              cad={cad}
              rooms={resolvedRooms}
              viewCorner={isoCorner}
              wallCutHeightM={isoWallHeight}
              unit={unit}
              showFurniture={showFurniture}
              showStaircases={showStaircases}
              showTrees={showTrees}
              totalBuiltUpSqFt={developedPlan.totalBuiltUpSqFt}
              totalBuiltUpSqM={developedPlan.totalBuiltUpSqM}
              carpetSqFt={developedPlan.carpetSqFt}
              activeFloor={project.activeFloor}
              onNotify={onNotify}
              onRegisterCapture={registerThreeCapture}
            />
          ) : (
          <svg
            ref={svgRef}
            viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
            className={`h-auto max-h-[820px] w-full rounded-lg bg-white shadow-xl select-none touch-none ${
              drawerOpen ? 'max-w-[1160px]' : 'max-w-[1440px]'
            }`}
            style={{ backgroundColor: tc.sheetBg }}
            onPointerDown={() => {
              if (mode === 'furniture') setSelectedFurnId(null);
              if (mode === 'staircase') setSelectedStairId(null);
              if (mode === 'cutout') { setSelectedCutoutId(null); setSelectedWallId(null); }
              if (mode === 'site') setSelectedTreeId(null);
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <defs>
              <filter id="sageWash" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feTurbulence type="fractalNoise" baseFrequency="0.018" numOctaves="3" seed="7" result="noise" />
                <feColorMatrix
                  type="matrix"
                  values="0 0 0 0 0.72
                          0 0 0 0 0.75
                          0 0 0 0 0.68
                          0 0 0 0.28 0"
                  in="noise"
                  result="coloredNoise"
                />
                <feBlend mode="multiply" in="SourceGraphic" in2="coloredNoise" />
              </filter>

              <filter id="wallShadow" x="-10%" y="-10%" width="130%" height="130%" colorInterpolationFilters="sRGB">
                <feDropShadow dx="2.5" dy="3.5" stdDeviation="2.2" floodColor="#1e293b" floodOpacity="0.18" />
              </filter>

              <pattern id="pat-graph-paper" width="14" height="14" patternUnits="userSpaceOnUse">
                <rect width="14" height="14" fill="#f7f7f4" />
                <path d="M 14 0 L 0 0 0 14" fill="none" stroke="#dfe4ec" strokeWidth="0.65" />
              </pattern>

              <pattern id="pat-teak" width="46" height="10" patternUnits="userSpaceOnUse">
                <rect width="46" height="10" fill="#dfcbb0" />
                <line x1="0" y1="0" x2="46" y2="0" stroke="#c0a583" strokeWidth="0.95" />
                <line x1="0" y1="5" x2="46" y2="5" stroke="#cbb597" strokeWidth="0.55" opacity="0.75" />
                <line x1="22" y1="0" x2="22" y2="10" stroke="#b99e7d" strokeWidth="0.45" opacity="0.55" />
              </pattern>
              <pattern id="pat-teak-v" width="10" height="46" patternUnits="userSpaceOnUse">
                <rect width="10" height="46" fill="#dfcbb0" />
                <line x1="0" y1="0" x2="0" y2="46" stroke="#c0a583" strokeWidth="0.95" />
                <line x1="5" y1="0" x2="5" y2="46" stroke="#cbb597" strokeWidth="0.55" opacity="0.75" />
                <line x1="0" y1="22" x2="10" y2="22" stroke="#b99e7d" strokeWidth="0.45" opacity="0.55" />
              </pattern>

              <pattern id="pat-walnut" width="48" height="11" patternUnits="userSpaceOnUse">
                <rect width="48" height="11" fill="#a88b73" />
                <line x1="0" y1="0" x2="48" y2="0" stroke="#765c47" strokeWidth="1.0" />
                <line x1="0" y1="5.5" x2="48" y2="5.5" stroke="#8a6e57" strokeWidth="0.6" opacity="0.8" />
                <line x1="26" y1="0" x2="26" y2="11" stroke="#6f5541" strokeWidth="0.5" opacity="0.6" />
              </pattern>
              <pattern id="pat-walnut-v" width="11" height="48" patternUnits="userSpaceOnUse">
                <rect width="11" height="48" fill="#a88b73" />
                <line x1="0" y1="0" x2="0" y2="48" stroke="#765c47" strokeWidth="1.0" />
                <line x1="5.5" y1="0" x2="5.5" y2="48" stroke="#8a6e57" strokeWidth="0.6" opacity="0.8" />
                <line x1="0" y1="26" x2="11" y2="26" stroke="#6f5541" strokeWidth="0.5" opacity="0.6" />
              </pattern>

              <pattern id="pat-oak" width="44" height="10" patternUnits="userSpaceOnUse">
                <rect width="44" height="10" fill="#ecd8b5" />
                <line x1="0" y1="0" x2="44" y2="0" stroke="#d1b588" strokeWidth="0.9" />
                <line x1="0" y1="5" x2="44" y2="5" stroke="#dbc39b" strokeWidth="0.5" opacity="0.7" />
                <line x1="18" y1="0" x2="18" y2="10" stroke="#c9ac7d" strokeWidth="0.4" opacity="0.55" />
              </pattern>
              <pattern id="pat-oak-v" width="10" height="44" patternUnits="userSpaceOnUse">
                <rect width="10" height="44" fill="#ecd8b5" />
                <line x1="0" y1="0" x2="0" y2="44" stroke="#d1b588" strokeWidth="0.9" />
                <line x1="5" y1="0" x2="5" y2="44" stroke="#dbc39b" strokeWidth="0.5" opacity="0.7" />
                <line x1="0" y1="18" x2="10" y2="18" stroke="#c9ac7d" strokeWidth="0.4" opacity="0.55" />
              </pattern>

              <pattern id="pat-marble" width="32" height="32" patternUnits="userSpaceOnUse">
                <rect width="32" height="32" fill="#f3f1ec" />
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#c9c5bc" strokeWidth="0.95" />
                <path d="M 4 22 Q 14 14 26 18" fill="none" stroke="#e0ddd5" strokeWidth="0.8" opacity="0.7" />
              </pattern>

              <pattern id="pat-terracotta" width="22" height="22" patternUnits="userSpaceOnUse">
                <rect width="22" height="22" fill="#d4896c" />
                <path d="M 22 0 L 0 0 0 22" fill="none" stroke="#b36a4e" strokeWidth="0.9" />
              </pattern>

              <pattern id="pat-paver" width="24" height="24" patternUnits="userSpaceOnUse">
                <rect width="24" height="24" fill="#d8d6d0" />
                <path d="M 3 3 H 19 V 10 H 11 V 21 H 3 Z" fill="#cbcac3" stroke="#999992" strokeWidth="1" />
                <path d="M 14 14 H 22 V 22" fill="none" stroke="#999992" strokeWidth="1" />
              </pattern>

              <pattern id="pat-wet" width="18" height="18" patternUnits="userSpaceOnUse">
                <rect width="18" height="18" fill="#f3e6d6" />
                <path d="M 18 0 L 0 0 0 18" fill="none" stroke="#e2d1bc" strokeWidth="0.7" />
              </pattern>

              <pattern id="pat-pebble" width="16" height="16" patternUnits="userSpaceOnUse">
                <rect width="16" height="16" fill="#d8dcd3" />
                <circle cx="4" cy="4" r="2.2" fill="#bfc5b8" />
                <circle cx="11" cy="5" r="2.6" fill="#aeb5a6" />
                <circle cx="6" cy="12" r="2.4" fill="#c7ccbf" />
                <circle cx="13" cy="12" r="1.9" fill="#9ea696" />
              </pattern>

              <pattern id="pat-granite" width="22" height="22" patternUnits="userSpaceOnUse">
                <rect width="22" height="22" fill="#f1f1ed" />
                <path d="M 22 0 L 0 0 0 22" fill="none" stroke="#e0e0da" strokeWidth="0.6" />
              </pattern>
            </defs>

            {/* Sheet Backdrop (Watercolor Sage / Architectural Graph Paper / Crisp Editorial White) */}
            <rect
              x={vbX}
              y={vbY}
              width={vbW}
              height={vbH}
              fill={isWatercolor ? 'url(#pat-graph-paper)' : tc.gardenFill}
              filter={theme === 'presentation' ? 'url(#sageWash)' : undefined}
            />

            {/* Tapered White Site Pad (subtle or hidden in watercolor/editorial so garden flows seamlessly) */}
            {!isWatercolor && (
              <polygon
                points={plotPolyPts}
                fill={tc.padFill}
                stroke={isEditorial ? '#cbd5e1' : isPres ? '#5a5f58' : tc.muted}
                strokeWidth={isEditorial ? 0.9 : isPres ? 1.4 : 1.1}
                strokeDasharray={isEditorial ? '5 4' : undefined}
              />
            )}

            {/* Plot Corner Handles (Edit Site Mode — never exported!) */}
            {mode === 'site' &&
              (['nw', 'ne', 'se', 'sw'] as (keyof PlotCorners)[]).map((k) => (
                <circle
                  key={k}
                  data-export-ignore="true"
                  cx={c[k][0] * pxPerM}
                  cy={c[k][1] * pxPerM}
                  r="8"
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth="2.5"
                  className="cursor-move"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragOp({ kind: 'corner', key: k });
                  }}
                />
              ))}

            {/* Structural Grid Lines */}
            {showGrid && (
              <g opacity="0.7">
                {cad.gridsX.map((g) => (
                  <g key={g.id}>
                    <line x1={g.posM * pxPerM} y1={(houseBox.minY - 0.9) * pxPerM} x2={g.posM * pxPerM} y2={(houseBox.maxY + 0.9) * pxPerM} stroke={tc.grid} strokeWidth="0.9" strokeDasharray="5 4" />
                    <circle cx={g.posM * pxPerM} cy={(houseBox.minY - 1.15) * pxPerM} r="9" fill={tc.padFill} stroke={tc.muted} strokeWidth="1" />
                    <text x={g.posM * pxPerM} y={(houseBox.minY - 1.15) * pxPerM + 3} textAnchor="middle" fill={tc.text} fontSize="8.5" fontFamily="monospace" fontWeight="700">{g.label}</text>
                  </g>
                ))}
                {cad.gridsY.map((g) => (
                  <g key={g.id}>
                    <line x1={(houseBox.minX - 0.9) * pxPerM} y1={g.posM * pxPerM} x2={(houseBox.maxX + 0.9) * pxPerM} y2={g.posM * pxPerM} stroke={tc.grid} strokeWidth="0.9" strokeDasharray="5 4" />
                    <circle cx={(houseBox.minX - 1.15) * pxPerM} cy={g.posM * pxPerM} r="9" fill={tc.padFill} stroke={tc.muted} strokeWidth="1" />
                    <text x={(houseBox.minX - 1.15) * pxPerM} y={g.posM * pxPerM + 3} textAnchor="middle" fill={tc.text} fontSize="8.5" fontFamily="monospace" fontWeight="700">{g.label}</text>
                  </g>
                ))}
              </g>
            )}

            {/* Dashed Monsoon Roof Overhang Projection */}
            {showOverhang && (
              <rect
                x={(houseBox.minX - cad.roofOverhangM) * pxPerM}
                y={(houseBox.minY - cad.roofOverhangM) * pxPerM}
                width={(houseBox.maxX - houseBox.minX + cad.roofOverhangM * 2) * pxPerM}
                height={(houseBox.maxY - houseBox.minY + cad.roofOverhangM * 2) * pxPerM}
                fill="none"
                stroke={tc.muted}
                strokeWidth="0.85"
                strokeDasharray="4 3"
                opacity="0.6"
              />
            )}

            {/* Room Floor Finishes + Custom Per-Room Color Tint (True Polygon Fill; Open-to-Below Stair Voids stay open!) */}
            {resolvedRooms.map((r) => {
              if (isExcludedVoidRoom(r, project.activeFloor)) return null;
              const isRoomSel = mode === 'floors' && selectedRoomObj?.id === r.id;
              const polyPts = getShapePolygon(r)
                .map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`)
                .join(' ');
              return (
                <g
                  key={`fl-${r.id}`}
                  className={mode === 'floors' ? 'cursor-pointer' : ''}
                  onPointerDown={
                    mode === 'floors'
                      ? (e) => {
                          e.stopPropagation();
                          setSelectedRoomId(r.id);
                          setPanelTab('floors');
                        }
                      : undefined
                  }
                >
                  <polygon
                    points={polyPts}
                    fill={r.floorFinish === 'solid' && r.floorColor ? r.floorColor : floorPatternId(r.floorFinish, r.floorRotate)}
                  />
                  {/* Optional custom tint glaze over wood/tile texture */}
                  {r.floorColor && r.floorFinish !== 'solid' && (
                    <polygon
                      points={polyPts}
                      fill={r.floorColor}
                      fillOpacity="0.42"
                    />
                  )}
                  {isRoomSel && (
                    <polygon
                      data-export-ignore="true"
                      points={polyPts}
                      fill="rgba(2,132,199,0.08)"
                      stroke="#0284c7"
                      strokeWidth="2.2"
                      strokeDasharray="5 3"
                    />
                  )}
                </g>
              );
            })}

            {/* Individually Placed & Manually Editable Furniture Items */}
            {showFurniture &&
              sortedFurniture.map((it) => (
                <FurnitureItemSVG
                  key={it.id}
                  item={it}
                  pxPerM={pxPerM}
                  stroke={isPres ? '#52525b' : tc.muted}
                  fill={tc.padFill}
                  accent={tc.accent}
                  isPresentation={isPres}
                  interactive={mode === 'furniture'}
                  selected={selectedFurnId === it.id}
                  outOfBounds={isFurnOutOfBounds(it)}
                  onPointerDown={(e) => {
                    if (mode !== 'furniture') return;
                    e.stopPropagation();
                    const p = toMeters(e);
                    setSelectedFurnId(it.id);
                    setPanelTab('inspector');
                    if (!it.locked) {
                      setDragOp({ kind: 'furnMove', id: it.id, dx: p.xM - it.xM, dy: p.yM - it.yM });
                    }
                  }}
                  onRotateStart={() => {
                    setDragOp({ kind: 'furnRotate', id: it.id });
                  }}
                  onResizeStart={() => {
                    setDragOp({ kind: 'furnResize', id: it.id });
                  }}
                />
              ))}

            {/* Pro Parametric Staircases (All 10 Types, Drag/Rotate in Staircase Mode!) */}
            {showStaircases &&
              staircases.map((st) => (
                <StaircaseSVG
                  key={st.id}
                  stair={st}
                  pxPerM={pxPerM}
                  stroke={isPres ? '#3f3f46' : tc.text}
                  fill={tc.padFill}
                  accent={tc.accent}
                  isPresentation={isPres}
                  interactive={mode === 'staircase' || mode === 'furniture'}
                  selected={selectedStairId === st.id && mode === 'staircase'}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const p = toMeters(e);
                    setMode('staircase');
                    setPanelTab('staircase');
                    setSelectedFurnId(null);
                    setSelectedStairId(st.id);
                    if (!st.locked) {
                      setDragOp({ kind: 'stairMove', id: st.id, dx: p.xM - st.xM, dy: p.yM - st.yM });
                    }
                  }}
                  onRotateStart={() => {
                    setDragOp({ kind: 'stairRotate', id: st.id });
                  }}
                />
              ))}

            {/* Top-Floor Manual Slab Cutouts & Protective Handrails (Click edges to toggle RAIL / OPEN!) */}
            {showCutouts &&
              cutouts.map((cut) => (
                <FloorCutoutSVG
                  key={cut.id}
                  cutout={cut}
                  pxPerM={pxPerM}
                  interactive={mode === 'cutout' || mode === 'staircase'}
                  selected={selectedCutoutId === cut.id && (mode === 'cutout' || mode === 'staircase')}
                  onSelectMove={(e) => {
                    const p = toMeters(e);
                    setMode('cutout');
                    setPanelTab('cutout');
                    setSelectedFurnId(null);
                    setSelectedStairId(null);
                    setSelectedCutoutId(cut.id);
                    setDragOp({ kind: 'cutoutMove', id: cut.id, dx: p.xM - cut.xM, dy: p.yM - cut.yM });
                  }}
                  onToggleEdge={(edgeIdx) => {
                    const nextEdges = [...cut.railingEdges];
                    nextEdges[edgeIdx] = !nextEdges[edgeIdx];
                    patchCutout(cut.id, { railingEdges: nextEdges });
                  }}
                  onResizeHandle={(handle) => {
                    setSelectedCutoutId(cut.id);
                    setDragOp({ kind: 'cutoutResize', id: cut.id, handle, orig: { ...cut } });
                  }}
                />
              ))}

            {/* Thick Charcoal Poché Walls + Sitout/Balcony Railings (Clickable in Walls/Rail mode to set Boundary or Railing!) */}
            <g filter={isPres ? 'url(#wallShadow)' : undefined} pointerEvents={mode === 'cutout' ? 'auto' : 'none'}>
              {cad.walls.map((w) => {
                const isSelW = mode === 'cutout' && selectedWallId === w.id;
                const isRail = w.type === 'railing';
                const rStyle = w.railingStyle || 'glass_wood';
                const railStroke = rStyle === 'glass_wood' ? '#7c4a21' : rStyle === 'steel' ? '#334155' : '#475569';
                const railFill = rStyle === 'glass_wood' ? '#bae6fd' : rStyle === 'steel' ? '#cbd5e1' : '#94a3b8';
                const segM = wallLength(w);
                const posts = isRail ? Math.max(2, Math.round(segM / 1.05) + 1) : 0;

                return (
                  <g
                    key={w.id}
                    className={mode === 'cutout' ? 'cursor-pointer' : ''}
                    onPointerDown={
                      mode === 'cutout'
                        ? (e) => {
                            e.stopPropagation();
                            setSelectedWallId(w.id);
                            setSelectedCutoutId(null);
                            setPanelTab('cutout');
                          }
                        : undefined
                    }
                  >
                    <polygon
                      points={wallRectPoints(w, pxPerM)}
                      fill={
                        isRail
                          ? railFill
                          : w.type === 'low'
                          ? '#cbd5e1'
                          : w.type === 'exterior' || w.type === 'cavity'
                          ? tc.wallExt
                          : tc.wallInt
                      }
                      stroke={isSelW ? '#0284c7' : isRail ? railStroke : w.type === 'low' ? '#64748b' : tc.wallExt}
                      strokeWidth={isSelW ? 2.4 : isRail ? 1.1 : 0.7}
                      strokeDasharray={w.type === 'jali' ? '3 2' : undefined}
                    />
                    {isRail && (
                      <g pointerEvents="none">
                        {rStyle !== 'parapet' && (
                          <line
                            x1={w.x1 * pxPerM}
                            y1={w.y1 * pxPerM}
                            x2={w.x2 * pxPerM}
                            y2={w.y2 * pxPerM}
                            stroke={railStroke}
                            strokeWidth="0.9"
                            strokeDasharray={rStyle === 'steel' ? '3 3' : undefined}
                          />
                        )}
                        {Array.from({ length: posts }).map((_, pi) => {
                          const t = posts <= 1 ? 0.5 : pi / (posts - 1);
                          const px = (w.x1 + (w.x2 - w.x1) * t) * pxPerM;
                          const py = (w.y1 + (w.y2 - w.y1) * t) * pxPerM;
                          return (
                            <rect
                              key={pi}
                              x={px - 2.3}
                              y={py - 2.3}
                              width="4.6"
                              height="4.6"
                              rx="0.7"
                              fill={railStroke}
                              stroke="#ffffff"
                              strokeWidth="0.5"
                            />
                          );
                        })}
                      </g>
                    )}
                  </g>
                );
              })}
            </g>

            {/* Doors, Windows, Sliding Glass, Arches, Jali */}
            <g pointerEvents="none">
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
                const ot = host.thicknessM * pxPerM + 2;

                return (
                  <g key={op.id} transform={`translate(${cx}, ${cy}) rotate(${angleDeg})`}>
                    <rect x={-ow / 2} y={-ot / 2} width={ow} height={ot} fill={tc.padFill} />
                    {(op.type === 'window' || op.type === 'ventilator') && (
                      <>
                        <rect x={-ow / 2} y={-2.5} width={ow} height={5} fill={tc.padFill} stroke={tc.wallExt} strokeWidth="0.9" />
                        <line x1={-ow / 2} y1={0} x2={ow / 2} y2={0} stroke={tc.wallInt} strokeWidth="0.8" />
                      </>
                    )}
                    {op.type === 'jali_screen' && (
                      <rect x={-ow / 2} y={-3} width={ow} height={6} fill="#e8dfd1" stroke="#7a6a58" strokeWidth="1" strokeDasharray="2 2" />
                    )}
                    {op.type === 'sliding_door' && (
                      <>
                        <line x1={-ow / 2} y1={-1.5} x2={ow * 0.08} y2={-1.5} stroke={tc.wallExt} strokeWidth="1.6" />
                        <line x1={-ow * 0.08} y1={1.5} x2={ow / 2} y2={1.5} stroke={tc.wallInt} strokeWidth="1.6" />
                      </>
                    )}
                    {(op.type === 'door' || op.type === 'main_door') && (() => {
                      const hs = op.flipHinge === -1 ? -ow / 2 : ow / 2;
                      const tipX = op.flipHinge === -1 ? ow / 2 : -ow / 2;
                      const swingY = op.flipSide * (op.type === 'main_door' ? ow / 2 : ow);
                      return op.type === 'main_door' ? (
                        <>
                          <line x1={-ow / 2} y1={0} x2={-ow / 2} y2={swingY} stroke={tc.wallExt} strokeWidth="1.3" />
                          <line x1={ow / 2} y1={0} x2={ow / 2} y2={swingY} stroke={tc.wallExt} strokeWidth="1.3" />
                          <path d={`M ${-ow / 2} ${swingY} A ${ow / 2} ${ow / 2} 0 0 ${op.flipSide === 1 ? 0 : 1} 0 0`} fill="none" stroke={tc.muted} strokeWidth="0.7" />
                          <path d={`M ${ow / 2} ${swingY} A ${ow / 2} ${ow / 2} 0 0 ${op.flipSide === 1 ? 1 : 0} 0 0`} fill="none" stroke={tc.muted} strokeWidth="0.7" />
                        </>
                      ) : (
                        <>
                          <line x1={hs} y1={0} x2={hs} y2={swingY} stroke={tc.wallExt} strokeWidth="1.2" />
                          <path d={`M ${hs} ${swingY} A ${ow} ${ow} 0 0 ${op.flipHinge * op.flipSide === -1 ? 0 : 1} ${tipX} 0`} fill="none" stroke={tc.muted} strokeWidth="0.7" />
                        </>
                      );
                    })()}
                    {showTags && (
                      <text y={-8} textAnchor="middle" fill={tc.accent} fontSize="7.5" fontFamily="monospace" fontWeight="800">{op.tag}</text>
                    )}
                  </g>
                );
              })}
            </g>

            {/* RCC Columns */}
            {showGrid &&
              cad.columns.map((col) => (
                <rect
                  key={col.id}
                  x={(col.xM - col.wM / 2) * pxPerM}
                  y={(col.yM - col.dM / 2) * pxPerM}
                  width={col.wM * pxPerM}
                  height={col.dM * pxPerM}
                  fill={tc.wallExt}
                  pointerEvents="none"
                />
              ))}

            {/* Multi-Tier Architectural Exterior Dimensions (Overall + Bay-by-Bay) */}
            {showDims && cad.walls.length > 0 && (() => {
              const gx = [...cad.gridsX].sort((a, b) => a.posM - b.posM);
              const gy = [...cad.gridsY].sort((a, b) => a.posM - b.posM);
              return (
                <g stroke={tc.muted} fill={tc.text} fontSize="9" fontFamily="monospace" fontWeight="700" pointerEvents="none">
                  {/* Outer Total Width */}
                  <line x1={houseBox.minX * pxPerM} y1={(houseBox.maxY + 1.2) * pxPerM} x2={houseBox.maxX * pxPerM} y2={(houseBox.maxY + 1.2) * pxPerM} strokeWidth="0.9" />
                  <line x1={houseBox.minX * pxPerM} y1={(houseBox.maxY + 1.05) * pxPerM} x2={houseBox.minX * pxPerM} y2={(houseBox.maxY + 1.35) * pxPerM} />
                  <line x1={houseBox.maxX * pxPerM} y1={(houseBox.maxY + 1.05) * pxPerM} x2={houseBox.maxX * pxPerM} y2={(houseBox.maxY + 1.35) * pxPerM} />
                  <text x={((houseBox.minX + houseBox.maxX) / 2) * pxPerM} y={(houseBox.maxY + 1.52) * pxPerM} textAnchor="middle" stroke="none">
                    TOTAL {fmtDim(houseBox.maxX - houseBox.minX, unit)}
                  </text>
                  {/* Bay-by-Bay X string */}
                  {gx.length >= 2 && gx.slice(0, -1).map((g, i) => {
                    const nx = gx[i + 1];
                    const span = nx.posM - g.posM;
                    if (span < 0.4) return null;
                    const yDim = (houseBox.maxY + 0.65) * pxPerM;
                    return (
                      <g key={`dx-${g.id}`}>
                        <line x1={g.posM * pxPerM} y1={yDim} x2={nx.posM * pxPerM} y2={yDim} strokeWidth="0.7" />
                        <line x1={g.posM * pxPerM} y1={yDim - 4} x2={g.posM * pxPerM} y2={yDim + 4} strokeWidth="0.7" />
                        <line x1={nx.posM * pxPerM} y1={yDim - 4} x2={nx.posM * pxPerM} y2={yDim + 4} strokeWidth="0.7" />
                        <text x={((g.posM + nx.posM) / 2) * pxPerM} y={yDim - 4} textAnchor="middle" fontSize="7.5" stroke="none">{fmtDim(span, unit)}</text>
                      </g>
                    );
                  })}
                  {/* Outer Total Depth */}
                  <line x1={(houseBox.maxX + 1.2) * pxPerM} y1={houseBox.minY * pxPerM} x2={(houseBox.maxX + 1.2) * pxPerM} y2={houseBox.maxY * pxPerM} strokeWidth="0.9" />
                  <line x1={(houseBox.maxX + 1.05) * pxPerM} y1={houseBox.minY * pxPerM} x2={(houseBox.maxX + 1.35) * pxPerM} y2={houseBox.minY * pxPerM} />
                  <line x1={(houseBox.maxX + 1.05) * pxPerM} y1={houseBox.maxY * pxPerM} x2={(houseBox.maxX + 1.35) * pxPerM} y2={houseBox.maxY * pxPerM} />
                  <text
                    x={(houseBox.maxX + 1.52) * pxPerM}
                    y={((houseBox.minY + houseBox.maxY) / 2) * pxPerM}
                    textAnchor="middle"
                    stroke="none"
                    transform={`rotate(90, ${(houseBox.maxX + 1.52) * pxPerM}, ${((houseBox.minY + houseBox.maxY) / 2) * pxPerM})`}
                  >
                    TOTAL {fmtDim(houseBox.maxY - houseBox.minY, unit)}
                  </text>
                  {/* Bay-by-Bay Y string */}
                  {gy.length >= 2 && gy.slice(0, -1).map((g, i) => {
                    const ny = gy[i + 1];
                    const span = ny.posM - g.posM;
                    if (span < 0.4) return null;
                    const xDim = (houseBox.maxX + 0.65) * pxPerM;
                    const midY = ((g.posM + ny.posM) / 2) * pxPerM;
                    return (
                      <g key={`dy-${g.id}`}>
                        <line x1={xDim} y1={g.posM * pxPerM} x2={xDim} y2={ny.posM * pxPerM} strokeWidth="0.7" />
                        <line x1={xDim - 4} y1={g.posM * pxPerM} x2={xDim + 4} y2={g.posM * pxPerM} strokeWidth="0.7" />
                        <line x1={xDim - 4} y1={ny.posM * pxPerM} x2={xDim + 4} y2={ny.posM * pxPerM} strokeWidth="0.7" />
                        <text x={xDim - 5} y={midY + 2} textAnchor="middle" fontSize="7.5" stroke="none" transform={`rotate(-90, ${xDim - 5}, ${midY})`}>{fmtDim(span, unit)}</text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

            {/* Architectural Graphic Scale Bar (0 — 1 — 2 — 3 — 5m) */}
            {cad.walls.length > 0 && (
              <g transform={`translate(${(minXm + 0.6) * pxPerM}, ${(maxYm - (showTitleBlock ? 2.85 : 0.95)) * pxPerM})`} pointerEvents="none">
                {[0, 1, 2, 3, 4].map((m) => (
                  <rect
                    key={m}
                    x={m * pxPerM}
                    y="0"
                    width={pxPerM}
                    height="5"
                    fill={m % 2 === 0 ? tc.text : tc.padFill}
                    stroke={tc.text}
                    strokeWidth="0.8"
                  />
                ))}
                {[0, 1, 2, 5].map((m) => (
                  <text key={m} x={m * pxPerM} y="14" textAnchor="middle" fill={tc.text} fontSize="8" fontFamily="monospace" fontWeight="700">
                    {m}m
                  </text>
                ))}
              </g>
            )}

            {/* Clean Empty State if user opened Stage 04 before drafting walls */}
            {cad.walls.length === 0 && (
              <g pointerEvents="none">
                <text x={vbX + vbW / 2} y={vbY + vbH / 2 - 8} textAnchor="middle" fill={tc.text} fontSize="14" fontWeight="700">
                  No walls drafted yet
                </text>
                <text x={vbX + vbW / 2} y={vbY + vbH / 2 + 12} textAnchor="middle" fill={tc.muted} fontSize="10.5">
                  Complete Stage 01 → 02 → 03 → 04 (Build Walls from Grid) to generate your presentation floor plan.
                </text>
              </g>
            )}

            {/* Room Labels / Numbers (Draggable in Labels/Legend mode!) */}
            {resolvedRooms.map((r) => {
              if (r.category === 'foyer') return null;
              const off = labelOffsets[r.id] || { dxM: 0, dyM: 0 };
              const defaultOffsetY = r.category === 'master_bedroom' ? -0.65 : r.category === 'kitchen' ? 0.55 : 0;
              const defaultOffsetX = r.category === 'master_bedroom' ? -0.75 : 0;
              const [polyCx, polyCy] = polygonCentroid(r);
              const cx = (polyCx + defaultOffsetX + off.dxM) * pxPerM;
              const cy = (polyCy + defaultOffsetY + off.dyM) * pxPerM;
              const sf = getShapeAreaSqFt(r);
              const isVoidRoom = isExcludedVoidRoom(r, project.activeFloor);

              return (
                <g
                  key={`lbl-${r.id}`}
                  className={mode === 'labels' ? 'cursor-move' : 'pointer-events-none'}
                  onPointerDown={
                    mode === 'labels'
                      ? (e) => {
                          e.stopPropagation();
                          const p = toMeters(e);
                          setDragOp({
                            kind: 'label',
                            roomId: r.id,
                            startX: p.xM,
                            startY: p.yM,
                            origDx: off.dxM,
                            origDy: off.dyM,
                          });
                        }
                      : undefined
                  }
                >
                  {mode === 'labels' && (
                    <circle data-export-ignore="true" cx={cx} cy={cy} r="13" fill="rgba(2,132,199,0.12)" stroke="#0284c7" strokeWidth="1" strokeDasharray="3 2" />
                  )}
                  {labelMode === 'number' ? (
                    <text
                      x={cx}
                      y={cy + 4}
                      textAnchor="middle"
                      fill={tc.text}
                      fontSize="12"
                      fontWeight="800"
                      stroke={isPres ? 'rgba(255,255,255,0.9)' : 'none'}
                      strokeWidth="2.6"
                      paintOrder="stroke"
                    >
                      {r.number}
                    </text>
                  ) : labelMode === 'area' ? (
                    <>
                      <text x={cx} y={cy - 5} textAnchor="middle" fill={tc.text} fontSize="9.4" fontWeight="800" stroke={isPres ? 'rgba(255,255,255,0.94)' : 'none'} strokeWidth="3.2" paintOrder="stroke">
                        {r.name.toUpperCase()}
                      </text>
                      <text x={cx} y={cy + 6} textAnchor="middle" fill={tc.text} fontSize="7.8" fontFamily="monospace" fontWeight="700" stroke={isPres ? 'rgba(255,255,255,0.94)' : 'none'} strokeWidth="2.8" paintOrder="stroke">
                        {fmtDim(r.wM, unit)} × {fmtDim(r.hM, unit)}
                      </text>
                      <text x={cx} y={cy + 16} textAnchor="middle" fill={tc.accent} fontSize="8.2" fontFamily="monospace" fontWeight="800" stroke={isPres ? 'rgba(255,255,255,0.94)' : 'none'} strokeWidth="2.6" paintOrder="stroke">
                        {isVoidRoom ? 'OPEN TO BELOW (0 FF)' : `${sf} sq.ft`}
                      </text>
                    </>
                  ) : (
                    <>
                      <text x={cx} y={cy - 2} textAnchor="middle" fill={tc.text} fontSize="9.5" fontWeight="800" stroke={isPres ? 'rgba(255,255,255,0.9)' : 'none'} strokeWidth="2.5" paintOrder="stroke">
                        {r.name.toUpperCase()}
                      </text>
                      <text x={cx} y={cy + 9} textAnchor="middle" fill={tc.muted} fontSize="8" fontFamily="monospace" fontWeight="600">
                        {isVoidRoom ? 'OPEN TO BELOW (0 FF)' : `${fmtDim(r.wM, unit)} × ${fmtDim(r.hM, unit)} (${sf} sf)`}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {/* Rich Plants, Trees, Palms, Ponds, Pools & Landscape Icons (Draggable in Plants & Plot mode!) */}
            {showTrees &&
              cad.trees.map((t) => (
                <LandscapeIconSVG
                  key={t.id}
                  item={t}
                  pxPerM={pxPerM}
                  theme={theme}
                  selected={selectedTreeId === t.id && mode === 'site'}
                  interactive={mode === 'site'}
                  onPointerDown={
                    mode === 'site'
                      ? (e) => {
                          e.stopPropagation();
                          setSelectedTreeId(t.id);
                          setPanelTab('landscape');
                          setDragOp({ kind: 'tree', id: t.id });
                        }
                      : undefined
                  }
                />
              ))}

            {/* Right-Side Numbered Legend + Developed Plan Total Sq.Ft Card + North Compass (Draggable in Labels/Legend mode!) */}
            {showSidePanel && (() => {
              const legendBlockH = showLegend ? legendItems.length * 15 + 10 : 0;
              const areaBoxY = legendBlockH + 4;
              const areaBoxH = developedPlan.otherBuiltUpSqFt > 0 ? 104 : 88;
              const compassY = areaBoxY + (showAreaBox ? areaBoxH + 38 : 34);
              const totalBoxH = compassY + 46;

              return (
                <g
                  transform={`translate(${legendAnchor.xM * pxPerM}, ${legendAnchor.yM * pxPerM})`}
                  className={mode === 'labels' ? 'cursor-move' : ''}
                  onPointerDown={
                    mode === 'labels'
                      ? (e) => {
                          e.stopPropagation();
                          const p = toMeters(e);
                          setDragOp({ kind: 'legend', dx: p.xM - legendAnchor.xM, dy: p.yM - legendAnchor.yM });
                        }
                      : undefined
                  }
                >
                  {mode === 'labels' && (
                    <rect
                      data-export-ignore="true"
                      x="-10"
                      y="-18"
                      width="206"
                      height={totalBoxH}
                      rx="8"
                      fill="rgba(2,132,199,0.08)"
                      stroke="#0284c7"
                      strokeWidth="1.2"
                      strokeDasharray="4 2"
                    />
                  )}

                  {showLegend &&
                    legendItems.map(([num, name], idx) => (
                      <text key={num} x="0" y={idx * 15} fill={tc.text} fontSize="11" fontWeight="600" letterSpacing="0.5">
                        {String(num).padStart(2, '0')}. {name}
                      </text>
                    ))}

                  {/* Developed Plan Total Sq.Ft & Summary Card */}
                  {showAreaBox && resolvedRooms.length > 0 && (
                    <g transform={`translate(-2, ${areaBoxY})`}>
                      <rect
                        width="192"
                        height={areaBoxH}
                        rx="4"
                        fill={isPres ? 'rgba(255,255,255,0.92)' : tc.padFill}
                        stroke={tc.text}
                        strokeWidth="1.05"
                      />
                      <line x1="0" y1="22" x2="192" y2="22" stroke={tc.muted} strokeWidth="0.65" opacity="0.5" />
                      <text x="10" y="14.5" fill={tc.muted} fontSize="8" fontFamily="monospace" fontWeight="700" letterSpacing="0.6">
                        {project.activeFloor === 'first' ? 'FIRST FLOOR — DEVELOPED PLAN' : 'GROUND FLOOR — DEVELOPED PLAN'}
                      </text>
                      <text x="10" y="39" fill={tc.text} fontSize="12.5" fontFamily="monospace" fontWeight="800">
                        TOTAL: {developedPlan.totalBuiltUpSqFt.toLocaleString()} SQ.FT
                      </text>
                      <text x="182" y="39" textAnchor="end" fill={tc.accent} fontSize="8.5" fontFamily="monospace" fontWeight="700">
                        {developedPlan.totalBuiltUpSqM} m²
                      </text>
                      <text x="10" y="54" fill={tc.text} fontSize="8.2" fontFamily="monospace">
                        Carpet: {developedPlan.carpetSqFt.toLocaleString()} sf ({developedPlan.carpetSqM} m²)
                      </text>
                      <text x="10" y="66.5" fill={tc.muted} fontSize="8.2" fontFamily="monospace">
                        Wall Area: {developedPlan.wallAreaSqFt.toLocaleString()} sf · {resolvedRooms.length} Rooms
                      </text>
                      <text x="10" y="79" fill={tc.muted} fontSize="8.2" fontFamily="monospace">
                        Size: {fmtDim(planWidthM, unit)} × {fmtDim(planDepthM, unit)} · {metrics.doorCount}D/{metrics.windowCount}W
                      </text>
                      {developedPlan.otherBuiltUpSqFt > 0 && (
                        <text x="10" y="94" fill={tc.accent} fontSize="8.5" fontFamily="monospace" fontWeight="800">
                          G+1 COMBINED: {developedPlan.combinedBuiltUpSqFt.toLocaleString()} SQ.FT
                        </text>
                      )}
                    </g>
                  )}

                  {/* Precision Synced Architectural North Compass Rose */}
                  <NorthCompassSVG
                    northAngle={site.northAngle}
                    x={32}
                    y={compassY}
                    radius={20}
                    ink={tc.text}
                    bg={isPres ? '#ffffff' : tc.padFill}
                    accent={tc.accent}
                    showDegree
                  />
                </g>
              );
            })()}

            {/* Architectural Working Title Block (Developed Plan Details Only) */}
            {showTitleBlock && (
              <g transform={`translate(${(minXm + 0.5) * pxPerM}, ${(maxYm - 2.3) * pxPerM})`}>
                <rect width={vbW - pxPerM} height="68" fill={tc.padFill} stroke={tc.text} strokeWidth="1.4" />
                <text x="16" y="23" fill={tc.text} fontSize="13.5" fontWeight="800">
                  {(site.projectName || 'RESIDENTIAL PROJECT').toUpperCase()} — {project.activeFloor === 'first' ? 'FIRST FLOOR PLAN' : 'GROUND FLOOR PLAN'}
                </text>
                <text x={vbW - pxPerM - 16} y="23" textAnchor="end" fill={tc.accent} fontSize="12.5" fontFamily="monospace" fontWeight="800">
                  TOTAL: {developedPlan.totalBuiltUpSqFt.toLocaleString()} SQ.FT ({developedPlan.totalBuiltUpSqM} m²)
                </text>
                <text x="16" y="41" fill={tc.text} fontSize="9.2" fontFamily="monospace">
                  CARPET: {developedPlan.carpetSqFt.toLocaleString()} SQ.FT ({developedPlan.carpetSqM} m²) | WALL AREA: {developedPlan.wallAreaSqFt.toLocaleString()} SQ.FT | SIZE: {fmtDim(planWidthM, unit)} × {fmtDim(planDepthM, unit)} | ROOMS: {resolvedRooms.length} | OPENINGS: {metrics.doorCount}D / {metrics.windowCount}W{staircases.length ? ` | STAIRS: ${staircases.length}` : ''}
                </text>
                <text x="16" y="57" fill={tc.muted} fontSize="8.8" fontFamily="monospace">
                  {site.location ? `LOC: ${site.location} | ` : ''}{site.architectName ? `ARCHITECT: ${site.architectName}${site.licenseNo ? ` (${site.licenseNo})` : ''} | ` : ''}DWG NO: {project.activeFloor === 'first' ? 'AR-FF-02' : site.drawingNo} | SCALE: {site.scaleText} | VASTU: {site.vastuEnabled ? 'ON' : 'OFF'}
                </text>
              </g>
            )}
          </svg>
          )}
        </div>

        {/* Right-Side Manual Arrangement Panel (Furniture Library + Transform Inspector + Site Controls) */}
        {drawerOpen && (
          <aside className="no-print min-w-0 flex max-h-[820px] flex-col gap-3 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-3">
            {/* Quick Mode Actions */}
            <div className="space-y-2 border-b border-slate-100 pb-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  <Armchair className="h-4 w-4 text-emerald-600" /> Manual Studio
                </h3>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                  {furniture.length} items
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={handleAutoArrangeAll}
                  className="flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  <Wand2 className="h-3.5 w-3.5" /> Auto-Arrange
                </button>
                <button
                  onClick={handleFitPlotAndLegend}
                  className="flex items-center justify-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                >
                  <Maximize2 className="h-3.5 w-3.5" /> Fit Plot/Pad
                </button>
              </div>

              {mode === 'site' && (
                <div className="flex gap-1.5 pt-1">
                  <button onClick={addTree} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-50 border border-emerald-300 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
                    <Plus className="h-3 w-3" /> Add Tree
                  </button>
                  {selectedTreeId && (
                    <button onClick={deleteSelected} className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              {mode === 'labels' && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 p-2 text-[11px] text-sky-900">
                  <div className="font-bold flex items-center gap-1"><Move className="h-3 w-3" /> Drag Labels & Legend</div>
                  <p className="mt-0.5 text-[10px]">Drag any room number/label or the Legend + Compass box right on the sheet.</p>
                  <button
                    onClick={() => setProject((p) => ({ ...p, cad: { ...p.cad, labelOffsets: {} } }))}
                    className="mt-1.5 rounded bg-white border border-sky-300 px-2 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100"
                  >
                    Reset Label Positions
                  </button>
                </div>
              )}
            </div>

            {/* Tabs: Furn | Stairs | Cut/Rail | Floors | Plants | Item */}
            <div className="grid grid-cols-6 gap-0.5 rounded-lg bg-slate-100 p-1 text-[9.5px] font-bold">
              <button
                onClick={() => {
                  setPanelTab('library');
                  if (mode !== 'furniture') setMode('furniture');
                }}
                className={`rounded py-1 ${panelTab === 'library' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
              >
                Furn
              </button>
              <button
                onClick={() => {
                  setPanelTab('staircase');
                  setMode('staircase');
                  setSelectedFurnId(null);
                }}
                className={`rounded py-1 ${panelTab === 'staircase' ? 'bg-slate-900 text-teal-300 shadow-sm' : 'text-slate-600'}`}
              >
                Stairs
              </button>
              <button
                onClick={() => {
                  setPanelTab('cutout');
                  setMode('cutout');
                  setSelectedFurnId(null);
                }}
                className={`rounded py-1 ${panelTab === 'cutout' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-600'}`}
              >
                Walls
              </button>
              <button
                onClick={() => {
                  setPanelTab('floors');
                  setMode('floors');
                  setSelectedFurnId(null);
                }}
                className={`rounded py-1 ${panelTab === 'floors' ? 'bg-amber-700 text-white shadow-sm' : 'text-slate-600'}`}
              >
                Floors
              </button>
              <button
                onClick={() => {
                  setPanelTab('landscape');
                  setMode('site');
                  setSelectedFurnId(null);
                }}
                className={`rounded py-1 ${panelTab === 'landscape' ? 'bg-emerald-700 text-white shadow-sm' : 'text-slate-600'}`}
              >
                Plants
              </button>
              <button
                onClick={() => setPanelTab('inspector')}
                className={`rounded py-1 ${panelTab === 'inspector' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
              >
                Item{selectedFurn ? '•' : ''}
              </button>
            </div>

            {panelTab === 'cutout' ? (
              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5 text-xs">
                {/* Boundary Wall & Sitout Railing Selector (Click ANY wall on the plan!) */}
                <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/70 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-950">
                      Boundary Walls & Sitout Railings
                    </span>
                    <button
                      onClick={handleAutoDetectBoundaryStage5}
                      className="rounded bg-teal-700 px-2 py-0.5 text-[9.5px] font-bold text-white hover:bg-teal-800"
                    >
                      Auto-Detect
                    </button>
                  </div>
                  <div className="font-mono text-[9.5px] text-teal-900">
                    {wallTopo.boundaryWallIds.length} outer boundary · {wallTopo.sitoutEdgeWallIds.length} sitout/open · {wallTopo.railingWallIds.length} railing(s)
                  </div>
                  {selectedWallObj ? (
                    <div className="space-y-1.5 rounded border border-teal-200 bg-white p-2">
                      <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-900">
                        <span>Wall ({wallLength(selectedWallObj).toFixed(2)}m · {selectedWallObj.type})</span>
                        <button
                          onClick={() => {
                            setProject((p) => ({
                              ...p,
                              cad: {
                                ...p.cad,
                                walls: p.cad.walls.filter((w) => w.id !== selectedWallObj.id),
                                openings: p.cad.openings.filter((o) => o.wallId !== selectedWallObj.id),
                              },
                            }));
                            setSelectedWallId(null);
                          }}
                          className="text-rose-600 hover:underline text-[10px]"
                        >
                          Delete
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1 font-mono text-[9.5px]">
                        {([
                          { t: 'exterior', lbl: 'Boundary' },
                          { t: 'cavity', lbl: 'West 300' },
                          { t: 'interior', lbl: 'Interior' },
                          { t: 'railing', lbl: 'Railing' },
                          { t: 'low', lbl: 'Low Curb' },
                          { t: 'jali', lbl: 'Jali' },
                        ] as { t: WallType; lbl: string }[]).map((opt) => (
                          <button
                            key={opt.t}
                            onClick={() => patchWallSegment(selectedWallObj.id, opt.t)}
                            className={`rounded border py-1 font-bold ${
                              selectedWallObj.type === opt.t
                                ? 'border-slate-900 bg-slate-900 text-teal-300'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-500'
                            }`}
                          >
                            {opt.lbl}
                          </button>
                        ))}
                      </div>
                      {selectedWallObj.type === 'railing' && (
                        <select
                          value={selectedWallObj.railingStyle || 'glass_wood'}
                          onChange={(e) => patchWallSegment(selectedWallObj.id, 'railing', e.target.value as HandrailStyle)}
                          className="w-full rounded border border-slate-300 px-1.5 py-1 text-[10.5px] font-semibold"
                        >
                          <option value="glass_wood">Glass + Wood Handrail</option>
                          <option value="steel">SS Steel Balustrade</option>
                          <option value="parapet">Masonry Parapet</option>
                        </select>
                      )}
                    </div>
                  ) : (
                    <div className="text-[10px] text-teal-900/80">
                      Click <strong>any wall segment</strong> on the plan to set it as Outer Boundary, Sitout Railing, Low Curb, or Interior Wall.
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2 text-[10.5px] text-rose-950">
                  <strong>Top-Floor Slab Cutout & Handrails:</strong> Cut open the top landing or double-height void, drag corners to size, and click edges (<strong>RAIL / OPEN</strong>).
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={() => addManualCutout(false)}
                    className="flex items-center justify-center gap-1 rounded-lg bg-rose-600 py-1.5 text-[10.5px] font-bold text-white hover:bg-rose-700"
                  >
                    <Fence className="h-3.5 w-3.5" /> + Cut Floor Slab
                  </button>
                  <button
                    onClick={() => addManualCutout(true)}
                    disabled={staircases.length === 0}
                    className="flex items-center justify-center gap-1 rounded-lg border border-teal-600 bg-teal-50 py-1.5 text-[10.5px] font-bold text-teal-900 hover:bg-teal-100 disabled:opacity-40"
                  >
                    + Cut Around Stair
                  </button>
                </div>

                {/* List of active cutouts */}
                {cutouts.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Active Slab Cutouts ({cutouts.length})</div>
                    {cutouts.map((ct) => (
                      <button
                        key={ct.id}
                        onClick={() => {
                          setSelectedCutoutId(ct.id);
                          setMode('cutout');
                        }}
                        className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11px] ${
                          selectedCutoutId === ct.id
                            ? 'border-rose-500 bg-rose-50 font-bold text-rose-950'
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <span className="truncate">{ct.label || 'Slab Cutout'}</span>
                        <span className="font-mono text-[10px] text-rose-700">
                          {ct.wM.toFixed(1)}×{ct.hM.toFixed(1)}m (-{getShapeAreaSqFt(ct)} sf)
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {selectedCutout ? (
                  <div className="space-y-2.5 border-t border-slate-100 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">Edit Selected Cutout</span>
                      <button
                        onClick={() => deleteCutout(selectedCutout.id)}
                        className="flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Label</label>
                      <input
                        type="text"
                        value={selectedCutout.label}
                        onChange={(e) => patchCutout(selectedCutout.id, { label: e.target.value })}
                        className="w-full rounded border border-slate-300 px-2 py-1 text-xs font-bold"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500">Cut Width (m)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.6"
                          value={selectedCutout.wM}
                          onChange={(e) => patchCutout(selectedCutout.id, { wM: Math.max(0.6, r2(Number(e.target.value) || 1)), polygon: undefined })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">Cut Depth (m)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0.6"
                          value={selectedCutout.hM}
                          onChange={(e) => patchCutout(selectedCutout.id, { hM: Math.max(0.6, r2(Number(e.target.value) || 1)), polygon: undefined })}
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
                            onClick={() => {
                              const next = [...selectedCutout.railingEdges];
                              next[idx] = !next[idx];
                              patchCutout(selectedCutout.id, { railingEdges: next });
                            }}
                            className={`rounded border py-1 font-bold ${
                              selectedCutout.railingEdges[idx]
                                ? 'border-slate-900 bg-slate-900 text-teal-300'
                                : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            }`}
                          >
                            {side}: {selectedCutout.railingEdges[idx] ? 'RAIL' : 'OPEN'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500">Handrail Style</label>
                        <select
                          value={selectedCutout.railingStyle}
                          onChange={(e) => patchCutout(selectedCutout.id, { railingStyle: e.target.value as HandrailStyle })}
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
                          value={selectedCutout.railingHeightM}
                          onChange={(e) => patchCutout(selectedCutout.id, { railingHeightM: r2(Number(e.target.value) || 1.05) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={selectedCutout.excludeFromArea !== false}
                        onChange={(e) => patchCutout(selectedCutout.id, { excludeFromArea: e.target.checked })}
                        className="accent-rose-600"
                      />
                      Deduct cutout area from floor total
                    </label>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Click any cutout on the plan (or add one above) to resize the opening and toggle Glass/Steel/Parapet protective handrails on each side.
                  </p>
                )}
              </div>
            ) : panelTab === 'floors' ? (
              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5 text-xs">
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-[10.5px] text-amber-950">
                  <strong>Per-Room Floor Styling:</strong> Click any room directly on the plan (or pick below) to change wood planks, marble tiles, or custom floor color! Works in both 2D & 3D Cutaway.
                </div>

                {/* Quick Style Presets */}
                <div className="grid grid-cols-3 gap-1 text-[10px]">
                  <button
                    onClick={() => applyFloorPresetBatch('wood_beds')}
                    className="rounded border border-amber-300 bg-amber-50 py-1 font-bold text-amber-950 hover:bg-amber-100"
                  >
                    Wood Beds
                  </button>
                  <button
                    onClick={() => applyFloorPresetBatch('marble_living')}
                    className="rounded border border-slate-300 bg-slate-50 py-1 font-bold text-slate-800 hover:bg-slate-100"
                  >
                    Marble Hall
                  </button>
                  <button
                    onClick={() => applyFloorPresetBatch('reset')}
                    className="rounded border border-slate-200 bg-white py-1 font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Reset All
                  </button>
                </div>

                {/* Room Picker */}
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Selected Room</label>
                  <select
                    value={selectedRoomObj?.id || ''}
                    onChange={(e) => setSelectedRoomId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-900"
                  >
                    {resolvedRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {String(r.number).padStart(2, '0')}. {r.name} ({FINISH_LABELS[r.floorFinish] || r.floorFinish})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedRoomObj && (
                  <div className="space-y-3 border-t border-slate-100 pt-2">
                    {/* 12 Floor Material Textures */}
                    <div>
                      <div className="mb-1 text-[10px] font-bold uppercase text-slate-500">Floor Texture / Material</div>
                      <div className="grid grid-cols-2 gap-1">
                        {(Object.keys(FINISH_LABELS) as FloorFinish[]).map((fk) => {
                          const active = selectedRoomObj.floorFinish === fk;
                          return (
                            <button
                              key={fk}
                              onClick={() => {
                                setShowTextures(true);
                                patchRoomStyle(selectedRoomObj.id, { floorFinish: fk });
                              }}
                              className={`rounded-md border px-2 py-1 text-left text-[10.5px] font-semibold transition-all ${
                                active
                                  ? 'border-slate-900 bg-slate-900 text-white'
                                  : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-amber-500'
                              }`}
                            >
                              {FINISH_LABELS[fk]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Wood Plank / Tile Orientation */}
                    {['teak', 'walnut', 'oak'].includes(selectedRoomObj.floorFinish) && (
                      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                        <span className="text-[10.5px] font-bold text-slate-700">Wood Plank Grain</span>
                        <div className="flex gap-1 font-mono text-[10px]">
                          <button
                            onClick={() => patchRoomStyle(selectedRoomObj.id, { floorRotate: 0 })}
                            className={`rounded px-2 py-0.5 font-bold ${(selectedRoomObj.floorRotate ?? 0) === 0 ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
                          >
                            Horizontal
                          </button>
                          <button
                            onClick={() => patchRoomStyle(selectedRoomObj.id, { floorRotate: 90 })}
                            className={`rounded px-2 py-0.5 font-bold ${selectedRoomObj.floorRotate === 90 ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
                          >
                            Vertical
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Custom Floor Color Swatches + Native Color Wheel */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-slate-500">Custom Floor Color / Tint</span>
                        {selectedRoomObj.floorColor && (
                          <button
                            onClick={() => patchRoomStyle(selectedRoomObj.id, { floorColor: undefined })}
                            className="text-[10px] font-bold text-rose-600 hover:underline"
                          >
                            Clear Tint
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {FLOOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.label}
                            onClick={() => patchRoomStyle(selectedRoomObj.id, { floorColor: sw.hex })}
                            className={`flex flex-col items-center gap-0.5 rounded border p-1 ${
                              selectedRoomObj.floorColor === sw.hex ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'
                            }`}
                            title={sw.label}
                          >
                            <span className="h-4 w-full rounded-sm border border-black/10" style={{ backgroundColor: sw.hex }} />
                            <span className="w-full truncate text-center text-[8px] font-semibold text-slate-600">{sw.label.split(' ')[0]}</span>
                          </button>
                        ))}
                        <label
                          className="flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded border border-dashed border-slate-400 p-1 hover:bg-slate-50"
                          title="Pick any custom color"
                        >
                          <input
                            type="color"
                            value={selectedRoomObj.floorColor || '#d4ae7e'}
                            onChange={(e) => patchRoomStyle(selectedRoomObj.id, { floorColor: e.target.value })}
                            className="h-4 w-full cursor-pointer border-0 bg-transparent p-0"
                          />
                          <span className="text-[8px] font-bold text-slate-700">Custom</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : panelTab === 'landscape' ? (
              <div className="flex flex-1 flex-col gap-2 overflow-hidden text-xs">
                <div className="flex gap-1.5">
                  <button
                    onClick={handleAutoLushGarden}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-700 py-1.5 text-[10.5px] font-bold text-white hover:bg-emerald-800"
                  >
                    <Trees className="h-3.5 w-3.5" /> Auto-Lush Garden
                  </button>
                  <button
                    onClick={() => {
                      setProject((p) => ({ ...p, cad: { ...p.cad, trees: [] } }));
                      setSelectedTreeId(null);
                    }}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Clear
                  </button>
                </div>

                {/* Selected Landscape Element Controls */}
                {selectedLandscapeObj && (
                  <div className="space-y-2 rounded-lg border border-emerald-300 bg-emerald-50/60 p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-emerald-950">
                        {selectedLandscapeObj.label || LANDSCAPE_CATALOG.find((c) => c.kind === resolveLandscapeKind(selectedLandscapeObj))?.label}
                      </span>
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            const copy: LandscapeTree = {
                              ...selectedLandscapeObj,
                              id: `ls-cp-${Date.now()}`,
                              xM: r2(selectedLandscapeObj.xM + 0.8),
                              yM: r2(selectedLandscapeObj.yM + 0.6),
                            };
                            setProject((p) => ({ ...p, cad: { ...p.cad, trees: [...p.cad.trees, copy] } }));
                            setSelectedTreeId(copy.id);
                          }}
                          className="rounded border border-sky-300 bg-white p-1 text-sky-700 hover:bg-sky-50"
                          title="Duplicate"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          onClick={deleteSelected}
                          className="rounded border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                          title="Delete"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div>
                        <div className="flex justify-between font-semibold text-slate-600">
                          <span>Size</span>
                          <span className="font-mono font-bold">{selectedLandscapeObj.radiusM.toFixed(2)}m</span>
                        </div>
                        <input
                          type="range"
                          min="0.25"
                          max="3.0"
                          step="0.05"
                          value={selectedLandscapeObj.radiusM}
                          onChange={(e) => patchSelectedLandscape({ radiusM: r2(Number(e.target.value)) })}
                          className="w-full accent-emerald-700"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between font-semibold text-slate-600">
                          <span>Rotate</span>
                          <span className="font-mono font-bold">{selectedLandscapeObj.rotationDeg || 0}°</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="355"
                          step="5"
                          value={selectedLandscapeObj.rotationDeg || 0}
                          onChange={(e) => patchSelectedLandscape({ rotationDeg: Number(e.target.value) })}
                          className="w-full accent-emerald-700"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-semibold text-slate-600">Color Tint:</span>
                      <input
                        type="color"
                        value={selectedLandscapeObj.color || '#6f8f4e'}
                        onChange={(e) => patchSelectedLandscape({ color: e.target.value })}
                        className="h-5 w-14 cursor-pointer rounded border border-slate-300"
                      />
                    </div>
                  </div>
                )}

                {/* Group Filter Pills */}
                <div className="flex flex-wrap gap-1">
                  {(['All', 'Trees & Palms', 'Plants & Hedges', 'Water & Outdoor'] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => setLandscapeGroup(g)}
                      className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold ${
                        landscapeGroup === g ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {g === 'Trees & Palms' ? 'Trees' : g === 'Plants & Hedges' ? 'Plants' : g === 'Water & Outdoor' ? 'Outdoor' : 'All'}
                    </button>
                  ))}
                </div>

                {/* 16 Landscape Icons Catalog */}
                <div className="grid flex-1 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
                  {LANDSCAPE_CATALOG.filter((e) => landscapeGroup === 'All' || e.group === landscapeGroup).map((entry) => (
                    <button
                      key={entry.kind}
                      onClick={() => addLandscapeItem(entry.kind)}
                      className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-left transition-all hover:border-emerald-600 hover:bg-emerald-50/60"
                      title={entry.desc}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.defaultColor }} />
                        <span className="font-mono text-[9px] text-slate-400">r={entry.defaultRadiusM}m</span>
                      </div>
                      <span className="mt-1 text-[10.5px] font-bold text-slate-900 leading-tight">{entry.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : panelTab === 'staircase' ? (
              <StaircaseStudioPanel
                site={site}
                rooms={resolvedRooms}
                staircases={staircases}
                selectedStairId={selectedStairId}
                onSelectStair={(id) => {
                  setSelectedStairId(id);
                  setMode('staircase');
                }}
                onAddStair={(type: StaircaseType, roomId?: string) => {
                  const rm =
                    resolvedRooms.find((r) => r.id === roomId) ||
                    resolvedRooms.find((r) => r.category === 'staircase' || r.name.toLowerCase().includes('stair'));
                  const cx = rm ? rm.xM + rm.wM / 2 : (houseBox.minX + houseBox.maxX) / 2;
                  const cy = rm ? rm.yM + rm.hM / 2 : (houseBox.minY + houseBox.maxY) / 2;
                  const rawSt = createStaircaseFromCatalog(type, cx, cy, rm?.id, {
                    mode: project.activeFloor === 'first' ? 'down' : 'up',
                  });
                  const placed = rm ? fitStaircaseToRoom(rawSt, rm) : rawSt;
                  setProject((prev) => ({
                    ...prev,
                    cad: {
                      ...prev.cad,
                      staircases: [...(prev.cad.staircases || []), placed],
                      // Remove any legacy static stair furniture in that same room so there is zero overlap!
                      furniture: rm
                        ? (prev.cad.furniture || []).filter(
                            (f) => !(f.roomId === rm.id && (f.kind === 'stair_dogleg' || f.kind === 'stair_straight'))
                          )
                        : prev.cad.furniture || [],
                    },
                  }));
                  setSelectedStairId(placed.id);
                  setShowStaircases(true);
                  setMode('staircase');
                  onNotify?.(`Placed ${placed.label} staircase${rm ? ` fitted to ${rm.name}` : ''}!`);
                }}
                onUpdateStair={(id: string, patch: Partial<StaircaseItem>) =>
                  setProject((prev) => ({
                    ...prev,
                    cad: {
                      ...prev.cad,
                      staircases: (prev.cad.staircases || []).map((s) => (s.id === id ? { ...s, ...patch } : s)),
                    },
                  }))
                }
                onDeleteStair={(id: string) => {
                  setProject((prev) => ({
                    ...prev,
                    cad: { ...prev.cad, staircases: (prev.cad.staircases || []).filter((s) => s.id !== id) },
                  }));
                  setSelectedStairId(null);
                  onNotify?.('Removed staircase.');
                }}
              />
            ) : panelTab === 'library' ? (
              <div className="flex flex-1 flex-col gap-2 overflow-hidden">
                {/* Target Room Selector */}
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-500">Drop in:</span>
                  <select
                    value={targetRoomId}
                    onChange={(e) => setTargetRoomId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold"
                  >
                    <option value="auto">Active / First Room</option>
                    {resolvedRooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.number}. {r.name} ({getShapeAreaSqFt(r)} sf)
                      </option>
                    ))}
                  </select>
                </div>

                {targetRoomId !== 'auto' && (
                  <button
                    onClick={() => handleAutoArrangeRoom(targetRoomId)}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    Auto-Arrange Only This Room
                  </button>
                )}

                {/* Category Filter Pills */}
                <div className="flex flex-wrap gap-1">
                  {FURNITURE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setCatFilter(cat.id)}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        catFilter === cat.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Scrollable Catalog */}
                <div className="grid flex-1 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                  {filteredCatalog.map((entry) => (
                    <button
                      key={entry.kind}
                      onClick={() => addCatalogItem(entry.kind)}
                      className="flex flex-col items-start rounded-xl border border-slate-200 bg-slate-50/70 p-2 text-left transition-all hover:border-emerald-500 hover:bg-emerald-50/60"
                      title={entry.hint}
                    >
                      <span className="text-[11px] font-bold text-slate-900">{entry.label}</span>
                      <span className="font-mono text-[9.5px] text-slate-500">
                        {entry.defaultW.toFixed(2)}×{entry.defaultD.toFixed(2)}m
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  onClick={handleClearFurniture}
                  className="mt-1 rounded-lg border border-rose-200 bg-rose-50 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100"
                >
                  Clear All Furniture
                </button>
              </div>
            ) : (
              <div className="flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
                {/* Snap control */}
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                  <span className="font-semibold text-slate-600">Drag Snap Grid</span>
                  <select
                    value={furnSnap}
                    onChange={(e) => setFurnSnap(Number(e.target.value))}
                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold"
                  >
                    <option value={0}>Free</option>
                    <option value={0.05}>50mm</option>
                    <option value={0.1}>100mm</option>
                    <option value={0.15}>150mm</option>
                  </select>
                </div>

                {selectedFurn ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-extrabold text-slate-900">{selectedFurn.label}</div>
                        <div className="text-[10px] uppercase text-slate-400">{selectedFurn.category}</div>
                      </div>
                      <button
                        onClick={() => patchSelectedFurn({ locked: !selectedFurn.locked })}
                        className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold ${
                          selectedFurn.locked ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {selectedFurn.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                        {selectedFurn.locked ? 'Locked' : 'Unlock'}
                      </button>
                    </div>

                    {/* Position & Dimensions */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-500">Center X (m)</label>
                        <input
                          type="number"
                          step="0.05"
                          value={selectedFurn.xM}
                          onChange={(e) => patchSelectedFurn({ xM: r2(Number(e.target.value) || 0) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">Center Y (m)</label>
                        <input
                          type="number"
                          step="0.05"
                          value={selectedFurn.yM}
                          onChange={(e) => patchSelectedFurn({ yM: r2(Number(e.target.value) || 0) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">Width (m)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.25"
                          value={selectedFurn.wM}
                          onChange={(e) => patchSelectedFurn({ wM: Math.max(0.25, r2(Number(e.target.value) || 0.5)) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">Depth (m)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.25"
                          value={selectedFurn.dM}
                          onChange={(e) => patchSelectedFurn({ dM: Math.max(0.25, r2(Number(e.target.value) || 0.5)) })}
                          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Rotation Controls */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-[11px]">
                        <span className="font-semibold text-slate-600">Rotation</span>
                        <span className="font-mono font-bold text-slate-900">{selectedFurn.rotationDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="359"
                        step="5"
                        value={selectedFurn.rotationDeg}
                        onChange={(e) => patchSelectedFurn({ rotationDeg: Number(e.target.value) })}
                        className="w-full accent-emerald-600"
                      />
                      <div className="grid grid-cols-4 gap-1">
                        <button onClick={() => patchSelectedFurn({ rotationDeg: (selectedFurn.rotationDeg + 270) % 360 })} className="flex items-center justify-center rounded border border-slate-300 py-1 font-mono text-[10px] font-bold hover:bg-slate-50"><RotateCcw className="h-3 w-3" />90</button>
                        <button onClick={() => patchSelectedFurn({ rotationDeg: (selectedFurn.rotationDeg + 315) % 360 })} className="rounded border border-slate-300 py-1 font-mono text-[10px] font-bold hover:bg-slate-50">-45°</button>
                        <button onClick={() => patchSelectedFurn({ rotationDeg: (selectedFurn.rotationDeg + 45) % 360 })} className="rounded border border-slate-300 py-1 font-mono text-[10px] font-bold hover:bg-slate-50">+45°</button>
                        <button onClick={() => patchSelectedFurn({ rotationDeg: (selectedFurn.rotationDeg + 90) % 360 })} className="flex items-center justify-center rounded border border-slate-300 py-1 font-mono text-[10px] font-bold hover:bg-slate-50"><RotateCw className="h-3 w-3" />90</button>
                      </div>
                    </div>

                    {/* Flip, Layer Order, Duplicate, Delete */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        onClick={() => patchSelectedFurn({ flipX: !selectedFurn.flipX })}
                        className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 py-1.5 text-[10px] font-bold hover:bg-slate-50"
                      >
                        <FlipHorizontal className="h-3 w-3" /> Flip
                      </button>
                      <button
                        onClick={() => patchSelectedFurn({ zIndex: (selectedFurn.zIndex ?? 10) + 5 })}
                        className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 py-1.5 text-[10px] font-bold hover:bg-slate-50"
                        title="Bring Forward"
                      >
                        <ArrowUp className="h-3 w-3" /> Front
                      </button>
                      <button
                        onClick={() => patchSelectedFurn({ zIndex: Math.max(1, (selectedFurn.zIndex ?? 10) - 5) })}
                        className="flex items-center justify-center gap-1 rounded-lg border border-slate-300 py-1.5 text-[10px] font-bold hover:bg-slate-50"
                        title="Send Backward"
                      >
                        <ArrowDown className="h-3 w-3" /> Back
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={duplicateSelected}
                        className="flex items-center justify-center gap-1 rounded-lg border border-sky-300 bg-sky-50 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
                      >
                        <Copy className="h-3.5 w-3.5" /> Duplicate
                      </button>
                      <button
                        onClick={deleteSelected}
                        className="flex items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>

                    {isFurnOutOfBounds(selectedFurn) && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[10px] font-semibold text-amber-900">
                        Item extends outside main house walls — drag it inward or click Auto-Arrange.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 text-[11px] leading-relaxed text-slate-500">
                    <p>Click any bed, sofa, counter, dining table, WC, stair, shrub, or car on the plan to move, resize, rotate, flip, or delete it.</p>
                    <div className="rounded-lg bg-slate-50 p-2.5 font-mono text-[10px] text-slate-600 space-y-1">
                      <div><strong>R / Shift+R:</strong> Rotate ±90°</div>
                      <div><strong>Arrows:</strong> Nudge 50mm (Shift 150mm)</div>
                      <div><strong>Ctrl+D:</strong> Duplicate item</div>
                      <div><strong>Delete:</strong> Remove item</div>
                      <div><strong>Ctrl+Z / Y:</strong> Undo / Redo</div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Preliminary Schedules & Room-by-Room Area Statement Drawer */}
      {scheduleOpen && (
        <div className="no-print fixed inset-y-0 left-0 z-50 flex w-full max-w-lg flex-col border-r border-slate-200 bg-white p-5 shadow-2xl">
          <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Area Statement, Schedules & Qty</h3>
              <p className="text-[11px] text-slate-500">Preliminary planning figures from Stage 3 CAD walls, columns & rooms</p>
            </div>
            <button onClick={() => setScheduleOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto text-xs">
            {/* Developed Plan Area Statement */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Developed Plan Area Statement ({project.activeFloor === 'first' ? 'First Floor' : 'Ground Floor'})
                </h4>
                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                  {developedPlan.totalBuiltUpSqFt.toLocaleString()} sq.ft
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-center font-mono sm:grid-cols-4">
                <div>
                  <div className="text-sm font-bold text-emerald-700">{developedPlan.totalBuiltUpSqFt.toLocaleString()} sf</div>
                  <div className="font-sans text-[9px] text-slate-500">TOTAL BUILT-UP</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">{developedPlan.carpetSqFt.toLocaleString()} sf</div>
                  <div className="font-sans text-[9px] text-slate-500">NET CARPET</div>
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-700">{developedPlan.wallAreaSqFt.toLocaleString()} sf</div>
                  <div className="font-sans text-[9px] text-slate-500">WALL AREA</div>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">{fmtDim(planWidthM, unit)}×{fmtDim(planDepthM, unit)}</div>
                  <div className="font-sans text-[9px] text-slate-500">OVERALL SIZE</div>
                </div>
              </div>

              {developedPlan.otherBuiltUpSqFt > 0 && (
                <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 font-mono text-[11px] font-bold text-teal-900">
                  <span className="font-sans">G+1 Combined Built-Up Total</span>
                  <span>{developedPlan.combinedBuiltUpSqFt.toLocaleString()} sq.ft ({(developedPlan.combinedBuiltUpSqFt / SQFT_PER_SQM).toFixed(1)} m²)</span>
                </div>
              )}

              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-bold text-slate-600">
                    <th className="p-1.5">#</th>
                    <th className="p-1.5">Room</th>
                    <th className="p-1.5">W × H</th>
                    <th className="p-1.5 text-right">sq.ft</th>
                    <th className="p-1.5 text-right">m²</th>
                  </tr>
                </thead>
                <tbody>
                  {resolvedRooms.map((r) => {
                    const sqm = getShapeAreaSqM(r);
                    const sf = Math.round(sqm * SQFT_PER_SQM);
                    const isVoid = isExcludedVoidRoom(r, project.activeFloor);
                    return (
                      <tr key={r.id} className={`border-b border-slate-100 font-mono ${isVoid ? 'bg-rose-50/50 text-rose-800' : ''}`}>
                        <td className="p-1.5 text-slate-500">{String(r.number).padStart(2, '0')}</td>
                        <td className="p-1.5 font-sans font-semibold text-slate-800">
                          {r.name} {isVoid && <span className="ml-1 rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-700">VOID · EXCLUDED</span>}
                        </td>
                        <td className="p-1.5 text-slate-500">{fmtDim(r.wM, unit)}×{fmtDim(r.hM, unit)}</td>
                        <td className={`p-1.5 text-right font-bold ${isVoid ? 'line-through text-rose-400' : 'text-slate-900'}`}>{isVoid ? `0 (${sf})` : sf}</td>
                        <td className="p-1.5 text-right text-slate-500">{isVoid ? '0.0' : sqm.toFixed(1)}</td>
                      </tr>
                    );
                  })}
                  {developedPlan.cutoutDeductSqFt > 0 && (
                    <tr className="border-b border-rose-200 bg-rose-50/70 font-mono text-rose-800">
                      <td colSpan={3} className="p-1.5 font-sans font-semibold">− Manual Slab Cutout(s) Deduction</td>
                      <td className="p-1.5 text-right font-bold">−{developedPlan.cutoutDeductSqFt.toLocaleString()}</td>
                      <td className="p-1.5 text-right">−{developedPlan.cutoutDeductSqM.toFixed(1)}</td>
                    </tr>
                  )}
                  <tr className="border-t border-slate-300 bg-slate-50 font-mono font-bold">
                    <td colSpan={3} className="p-1.5 font-sans text-slate-700">Total Net Carpet Area</td>
                    <td className="p-1.5 text-right text-slate-900">{developedPlan.carpetSqFt.toLocaleString()}</td>
                    <td className="p-1.5 text-right text-slate-600">{developedPlan.carpetSqM}</td>
                  </tr>
                  <tr className="bg-slate-50/60 font-mono text-slate-600">
                    <td colSpan={3} className="p-1.5 font-sans">+ Wall Footprint Area</td>
                    <td className="p-1.5 text-right">{developedPlan.wallAreaSqFt.toLocaleString()}</td>
                    <td className="p-1.5 text-right">{developedPlan.wallAreaSqM}</td>
                  </tr>
                  <tr className="bg-emerald-50 font-mono font-extrabold text-emerald-900">
                    <td colSpan={3} className="p-1.5 font-sans">Total Developed Built-Up Area</td>
                    <td className="p-1.5 text-right">{developedPlan.totalBuiltUpSqFt.toLocaleString()}</td>
                    <td className="p-1.5 text-right">{developedPlan.totalBuiltUpSqM}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Door & Window Schedule */}
            <div>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Door & Window Schedule</h4>
              <table className="w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-bold text-slate-600">
                    <th className="p-2">Tag</th>
                    <th className="p-2">Type</th>
                    <th className="p-2">W × H (m)</th>
                    <th className="p-2">Sill</th>
                    <th className="p-2 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {openingSchedule.map((row) => (
                    <tr key={`${row.tag}-${row.w}-${row.sill}`} className="border-b border-slate-100 font-mono">
                      <td className="p-2 font-bold text-slate-900">{row.tag}</td>
                      <td className="p-2 font-sans capitalize text-slate-600">{row.type}</td>
                      <td className="p-2">{row.w.toFixed(2)}×{row.h.toFixed(2)}</td>
                      <td className="p-2">{row.sill.toFixed(2)}m</td>
                      <td className="p-2 text-right font-bold">{row.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Preliminary Masonry & Column Takeoff */}
            <div>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Preliminary Masonry & Concrete (3.0m Height)</h4>
              <div className="space-y-1.5 rounded-xl border border-slate-200 p-3 font-mono text-[11px]">
                <div className="flex justify-between"><span className="font-sans text-slate-600">230mm Exterior Walls</span><strong>{metrics.extWallM} rm</strong></div>
                <div className="flex justify-between"><span className="font-sans text-slate-600">300mm West Cavity Walls</span><strong>{metrics.cavWallM} rm</strong></div>
                <div className="flex justify-between"><span className="font-sans text-slate-600">115mm Interior Partitions</span><strong>{metrics.intWallM} rm</strong></div>
                <div className="flex justify-between"><span className="font-sans text-slate-600">Net Masonry Area (less openings)</span><strong>{metrics.netWallSqM} m²</strong></div>
                <div className="flex justify-between border-t border-slate-100 pt-1.5"><span className="font-sans text-slate-600">Approx. 200mm Blocks (Ext + 5%)</span><strong>~{metrics.approxBlocks200} nos</strong></div>
                <div className="flex justify-between"><span className="font-sans text-slate-600">Approx. 100mm Blocks (Int + 5%)</span><strong>~{metrics.approxBlocks100} nos</strong></div>
                <div className="flex justify-between border-t border-slate-100 pt-1.5"><span className="font-sans text-slate-600">RCC Columns ({metrics.colCount} nos)</span><strong>~{metrics.colConcreteM3} m³</strong></div>
              </div>
              <p className="mt-2 text-[10px] text-slate-400">
                Rough planning estimates only; verify structural steel, footing sizes, and exact deductions in final working drawings & BOQ.
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 border-t border-slate-200 pt-3">
            <Compass className="h-4 w-4 text-emerald-600" />
            <span className="text-[11px] font-medium text-slate-600">Tip: Export <strong>.DXF</strong> to open walls, grids, columns & furniture directly in AutoCAD.</span>
          </div>
        </div>
      )}
    </div>
  );
};
