import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AIAuditResponse,
  AIConfig,
  FloorDesignData,
  FloorLevel,
  ProjectState,
  RoomNode,
  StageId,
  WallSegment,
} from './types/architecture';
import { createBlankProject, createReferenceVillaProject } from './utils/presets';
import {
  buildCADDirectlyFromMassing,
  createDefaultStairCutout,
  createGridFromMassing,
  derivePlanRoomsForCAD,
  isOrthogonalPolygon,
  syncCADWithRooms,
  syncMassingWithRooms,
} from './utils/cadCompiler';
import { autoPopulateFurnitureForCAD, fitPlotAndLandscapeToCAD } from './utils/furnitureLibrary';
import { createStaircaseFromCatalog, fitStaircaseToRoom } from './utils/staircaseEngine';
import { exportProjectJSON } from './utils/exportUtils';
import { loadAIConfig, optimizeAndAuditWithAI, saveAIConfigOverrides } from './services/aiService';
import { loadFirebaseStatus, saveProjectProgress } from './services/firebaseService';
import { Header } from './components/Header';
import { AreaTrackerBar } from './components/AreaTrackerBar';
import { AISettingsModal } from './components/AISettingsModal';
import { ProjectsModal } from './components/ProjectsModal';
import { AICopilotDrawer } from './components/AICopilotDrawer';
import { SiteProgramStep } from './components/SiteProgramStep';
import { BubbleStudioStep } from './components/BubbleStudioStep';
import { MassingBlockStep } from './components/MassingBlockStep';
import { GridWallLabStep } from './components/GridWallLabStep';
import { FinalPlanStep } from './components/FinalPlanStep';

const STORAGE_KEY = 'archistudio_pro_v8_project';
const ACTIVE_ID_KEY = 'archistudio_pro_v8_active_id';

function snapshotActiveFloor(p: ProjectState): FloorDesignData {
  return {
    rooms: p.rooms,
    matrix: p.matrix,
    sketches: p.sketches,
    snapshots: p.snapshots,
    massing: p.massing,
    cad: p.cad,
  };
}

function emptyFloorFromGround(prev: ProjectState): FloorDesignData {
  // Carry over Staircase room + Structural Grid & RCC Columns from Ground Floor for true G+1 structural alignment!
  const gfStairRoom = prev.rooms.find((r) => r.category === 'staircase');
  const gfStairMassing = gfStairRoom ? prev.massing.find((m) => m.roomId === gfStairRoom.id) : undefined;
  const gfStairCadRoom = gfStairRoom ? prev.cad.rooms.find((r) => r.id === gfStairRoom.id) : undefined;

  const carriedRooms: RoomNode[] = gfStairRoom
    ? [
        {
          ...gfStairRoom,
          id: `ff-stair-${Date.now()}`,
          number: 1,
          name: 'Stair Void (Open to Below)',
          floor: 'first',
          isMainEntrance: false,
          isStairVoid: true,
          excludeFromArea: true, // Already counted on Ground Floor — DO NOT double-count on First Floor!
        },
      ]
    : [];

  const carriedMassing =
    carriedRooms[0] && (gfStairMassing || gfStairCadRoom)
      ? [
          {
            roomId: carriedRooms[0].id,
            xM: gfStairMassing?.xM ?? gfStairCadRoom!.xM,
            yM: gfStairMassing?.yM ?? gfStairCadRoom!.yM,
            wM: gfStairMassing?.wM ?? gfStairCadRoom!.wM,
            hM: gfStairMassing?.hM ?? gfStairCadRoom!.hM,
            polygon: gfStairMassing?.polygon ?? gfStairCadRoom?.polygon,
            shapeKind: gfStairMassing?.shapeKind ?? gfStairCadRoom?.shapeKind,
            lockArea: false,
            locked: true, // locked vertically right above Ground Floor staircase!
            isStairVoid: true,
            excludeFromArea: true,
          },
        ]
      : [];

  // If GF had a stair room but user hasn't placed a parametric stair yet, synthesize one so FF shows reversed stair immediately!
  const sourceStairs =
    (prev.cad.staircases || []).length > 0
      ? prev.cad.staircases
      : carriedMassing[0]
      ? [
          fitStaircaseToRoom(
            createStaircaseFromCatalog(
              'dogleg',
              carriedMassing[0].xM + carriedMassing[0].wM / 2,
              carriedMassing[0].yM + carriedMassing[0].hM / 2,
              carriedRooms[0].id,
              { mode: 'down' }
            ),
            {
              id: carriedRooms[0].id,
              number: 1,
              name: carriedRooms[0].name,
              category: 'staircase',
              zone: 'semi-public',
              xM: carriedMassing[0].xM,
              yM: carriedMassing[0].yM,
              wM: carriedMassing[0].wM,
              hM: carriedMassing[0].hM,
              floorFinish: 'granite',
              levelM: 0.45,
              showFurniture: false,
            }
          ),
        ]
      : [];

  const reversedStairs = sourceStairs.map((st) => ({
    ...st,
    id: st.id.startsWith('ff-') ? st.id : `ff-${st.id}`,
    mode: 'down' as const,
    showCutLine: false, // Full descending look-down representation on First Floor!
    locked: true,
  }));

  const defaultCutouts = reversedStairs.map((st) =>
    createDefaultStairCutout(st, carriedMassing[0] || undefined)
  );

  return {
    rooms: carriedRooms,
    matrix: {},
    sketches: [],
    snapshots: [],
    massing: carriedMassing,
    cad: {
      gridsX: prev.cad.gridsX.map((g) => ({ ...g })),
      gridsY: prev.cad.gridsY.map((g) => ({ ...g })),
      columns: prev.cad.columns.map((c) => ({ ...c })),
      walls: [],
      openings: [],
      rooms: [],
      trees: prev.cad.trees.map((t) => ({ ...t })),
      roofOverhangM: prev.cad.roofOverhangM,
      cellAssignments: {},
      furniture: [],
      staircases: reversedStairs,
      cutouts: defaultCutouts,
      labelOffsets: {},
    },
  };
}

function normalizeProject(parsed: ProjectState): ProjectState {
  return {
    ...parsed,
    activeFloor: parsed.activeFloor === 'first' ? 'first' : 'ground',
    groundCompleted: Boolean(parsed.groundCompleted),
    floorStore: parsed.floorStore || {},
    massing: Array.isArray(parsed.massing) ? parsed.massing : [],
    cad: {
      ...parsed.cad,
      cellAssignments: parsed.cad.cellAssignments || {},
      furniture: Array.isArray(parsed.cad.furniture) ? parsed.cad.furniture : [],
      staircases: Array.isArray(parsed.cad.staircases) ? parsed.cad.staircases : [],
      cutouts: Array.isArray(parsed.cad.cutouts) ? parsed.cad.cutouts : [],
      labelOffsets: parsed.cad.labelOffsets || {},
    },
  };
}

interface ProjectHistory {
  past: ProjectState[];
  present: ProjectState;
  future: ProjectState[];
}

function loadInitialProject(): ProjectState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProjectState;
      if (parsed?.site && Array.isArray(parsed?.rooms) && parsed?.cad) {
        return normalizeProject(parsed);
      }
    }
  } catch {
    // ignore corrupted storage
  }
  return createBlankProject();
}

export default function App() {
  const [stage, setStage] = useState<StageId>(1);
  const [hist, setHist] = useState<ProjectHistory>(() => ({
    past: [],
    present: loadInitialProject(),
    future: [],
  }));
  const project = hist.present;
  const histRef = useRef<ProjectHistory>(hist);
  histRef.current = hist;

  // Reliable burst coalescing:
  // - Continuous pointermove / slider drags fire every 16-80ms -> coalesced into ONE clean Undo step.
  // - Releasing the pointer (or pausing >360ms) seals the step so the next click ALWAYS gets its own Undo step.
  // - Never relies on a sticky pointerDown flag (native <select> / <input type="color"> can never break Undo!).
  // - Deep JSON comparison prevents no-op duplicate snapshots from ever polluting Undo history!
  const lastEditTimeRef = useRef(0);
  const presentJsonRef = useRef<string>('');
  if (!presentJsonRef.current) {
    try {
      presentJsonRef.current = JSON.stringify(hist.present);
    } catch {
      presentJsonRef.current = '';
    }
  }

  useEffect(() => {
    const sealBurst = () => {
      lastEditTimeRef.current = 0;
    };
    window.addEventListener('pointerup', sealBurst, true);
    window.addEventListener('pointercancel', sealBurst, true);
    window.addEventListener('keyup', sealBurst, true);
    return () => {
      window.removeEventListener('pointerup', sealBurst, true);
      window.removeEventListener('pointercancel', sealBurst, true);
      window.removeEventListener('keyup', sealBurst, true);
    };
  }, []);

  const setProject: React.Dispatch<React.SetStateAction<ProjectState>> = useCallback((action) => {
    const cur = histRef.current;
    const next = typeof action === 'function' ? action(cur.present) : action;
    if (next === cur.present) return;

    let nextJson = '';
    try {
      nextJson = JSON.stringify(next);
      if (nextJson === presentJsonRef.current) return; // identical data -> skip no-op!
    } catch {
      // fallback if unserializable
    }

    const now = Date.now();
    const isContinuousBurst = lastEditTimeRef.current > 0 && now - lastEditTimeRef.current < 360;
    lastEditTimeRef.current = now;

    // Deep-freeze snapshot pushed into `past` so later mutations can never corrupt history
    let snapshot: ProjectState = cur.present;
    try {
      if (presentJsonRef.current) snapshot = JSON.parse(presentJsonRef.current) as ProjectState;
    } catch {
      snapshot = cur.present;
    }

    const updated: ProjectHistory = isContinuousBurst
      ? { ...cur, present: next }
      : { past: [...cur.past.slice(-49), snapshot], present: next, future: [] };

    presentJsonRef.current = nextJson;
    histRef.current = updated;
    setHist(updated);
  }, []);

  // Silent updater for background physics / view-prep so it NEVER creates fake Undo steps
  const setProjectSilent: React.Dispatch<React.SetStateAction<ProjectState>> = useCallback((action) => {
    const cur = histRef.current;
    const next = typeof action === 'function' ? action(cur.present) : action;
    if (next === cur.present) return;
    try {
      const nextJson = JSON.stringify(next);
      if (nextJson === presentJsonRef.current) return;
      presentJsonRef.current = nextJson;
    } catch {
      // ignore
    }
    const updated: ProjectHistory = { ...cur, present: next };
    histRef.current = updated;
    setHist(updated);
  }, []);

  const resetProjectHistory = useCallback((nextProject: ProjectState) => {
    lastEditTimeRef.current = 0;
    try {
      presentJsonRef.current = JSON.stringify(nextProject);
    } catch {
      presentJsonRef.current = '';
    }
    const updated: ProjectHistory = { past: [], present: nextProject, future: [] };
    histRef.current = updated;
    setHist(updated);
  }, []);

  const [aiConfig, setAIConfig] = useState<AIConfig>(() => loadAIConfig());
  const [aiModalOpen, setAIModalOpen] = useState(false);
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_ID_KEY) || null;
    } catch {
      return null;
    }
  });
  const [savingProject, setSavingProject] = useState(false);
  const [firebaseConfigured, setFirebaseConfigured] = useState(() => loadFirebaseStatus().configured);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [aiLoading, setAILoading] = useState(false);
  const [audit, setAudit] = useState<AIAuditResponse | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      // ignore quota errors
    }
  }, [project]);

  useEffect(() => {
    try {
      if (activeProjectId) localStorage.setItem(ACTIVE_ID_KEY, activeProjectId);
      else localStorage.removeItem(ACTIVE_ID_KEY);
    } catch {
      // ignore
    }
  }, [activeProjectId]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3400);
  }, []);

  const handleUndo = useCallback(() => {
    const cur = histRef.current;
    if (cur.past.length === 0) return;
    const previous = cur.past[cur.past.length - 1];
    const updated: ProjectHistory = {
      past: cur.past.slice(0, -1),
      present: previous,
      future: [cur.present, ...cur.future.slice(0, 49)],
    };
    lastEditTimeRef.current = 0; // immediately allow next user edit to push a fresh Undo step!
    try {
      presentJsonRef.current = JSON.stringify(previous);
    } catch {
      presentJsonRef.current = '';
    }
    histRef.current = updated;
    setHist(updated);
    notify(`Undid (${updated.past.length} steps left)`);
  }, [notify]);

  const handleRedo = useCallback(() => {
    const cur = histRef.current;
    if (cur.future.length === 0) return;
    const next = cur.future[0];
    const updated: ProjectHistory = {
      past: [...cur.past.slice(-49), cur.present],
      present: next,
      future: cur.future.slice(1),
    };
    lastEditTimeRef.current = 0;
    try {
      presentJsonRef.current = JSON.stringify(next);
    } catch {
      presentJsonRef.current = '';
    }
    histRef.current = updated;
    setHist(updated);
    notify(`Redid (${updated.future.length} steps left)`);
  }, [notify]);

  // Global Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z across ALL 5 stages!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      // Preserve native text undo inside text fields & textareas; allow app Undo on buttons, sliders, color pickers, number boxes, canvas!
      if (
        tag === 'TEXTAREA' ||
        (tag === 'INPUT' && ['text', 'search', 'password', 'email', 'url'].includes((el as HTMLInputElement).type))
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // Prepares Stage 05 rooms + door-aware furniture + clean plot/trees/legend EVERY time Stage 05 is opened!
  const prepareFinalSheet = (prev: ProjectState): ProjectState => {
    const syncedMassing = syncMassingWithRooms(
      prev.site,
      prev.rooms,
      prev.massing,
      prev.activeFloor === 'first' ? prev.floorStore.ground : undefined,
      prev.activeFloor
    );
    const syncedCad = syncCADWithRooms(prev.rooms, prev.cad, prev.activeFloor);
    const activeRooms =
      syncedCad.rooms.length > 0
        ? syncedCad.rooms
        : derivePlanRoomsForCAD(prev.site, prev.rooms, syncedMassing, syncedCad);

    if (activeRooms.length === 0) return prev;

    let nextStairs = prev.cad.staircases || [];
    if (nextStairs.length === 0) {
      const stairRooms = activeRooms.filter(
        (r) => r.category === 'staircase' || r.name.toLowerCase().includes('stair')
      );
      if (stairRooms.length > 0) {
        nextStairs = stairRooms.map((sr) => {
          const base = createStaircaseFromCatalog('dogleg', sr.xM + sr.wM / 2, sr.yM + sr.hM / 2, sr.id, {
            mode: prev.activeFloor === 'first' ? 'down' : 'up',
          });
          return fitStaircaseToRoom(base, sr);
        });
      }
    }
    const needsFurn = !prev.cad.furniture || prev.cad.furniture.length === 0;
    const nextCutouts =
      prev.activeFloor === 'first' && (!syncedCad.cutouts || syncedCad.cutouts.length === 0) && nextStairs.length > 0
        ? nextStairs.map((st) => createDefaultStairCutout(st, activeRooms.find((r) => r.id === st.roomId)))
        : syncedCad.cutouts || [];
    const nextCadBase = { ...syncedCad, rooms: activeRooms, staircases: nextStairs, cutouts: nextCutouts };
    const furn = needsFurn ? autoPopulateFurnitureForCAD(nextCadBase, activeRooms) : prev.cad.furniture;
    const fit = fitPlotAndLandscapeToCAD(prev.site, nextCadBase);

    return {
      ...prev,
      groundCompleted: prev.activeFloor === 'ground' ? true : prev.groundCompleted,
      massing: syncedMassing,
      site: { ...prev.site, plotCorners: fit.plotCorners },
      cad: {
        ...nextCadBase,
        furniture: furn,
        trees: prev.cad.trees.length ? prev.cad.trees : fit.trees,
        legendPos: prev.cad.legendPos || fit.legendPos,
      },
    };
  };

  const handleNewBlank = () => {
    resetProjectHistory(createBlankProject());
    setActiveProjectId(null);
    setAudit(null);
    setStage(1);
    notify('Started clean blank project.');
  };

  const handleLoadSample = () => {
    resetProjectHistory(createReferenceVillaProject());
    setActiveProjectId(null);
    setAudit(null);
    notify('Loaded optional Sample Reference (Kerala Courtyard Villa). Navigate Stages 01–05 freely.');
  };

  const handleQuickSaveProject = async () => {
    setSavingProject(true);
    const res = await saveProjectProgress(project, stage, activeProjectId);
    setSavingProject(false);
    setActiveProjectId(res.id);
    setFirebaseConfigured(loadFirebaseStatus().configured);
    if (res.warning) {
      notify(res.warning);
    } else {
      notify(
        res.savedTo === 'firebase'
          ? `Saved "${project.site.projectName || 'Untitled Residence'}" to Firebase Cloud!`
          : `Saved "${project.site.projectName || 'Untitled Residence'}" to Saved Projects!`
      );
    }
  };

  // Seamless Ground <-> First Floor switching!
  const handleSwitchFloor = (targetFloor: FloorLevel, openStage?: StageId) => {
    if (targetFloor === project.activeFloor) {
      if (openStage) setStage(openStage);
      return;
    }

    setProject((prev) => {
      const savedCurrent = snapshotActiveFloor(prev);
      const nextStore = { ...prev.floorStore, [prev.activeFloor]: savedCurrent };
      const existingTarget = nextStore[targetFloor];
      let loadedTarget =
        existingTarget || (targetFloor === 'first' ? emptyFloorFromGround(prev) : createBlankProject());

      // If switching to First Floor when FF already existed, mirror any updated GF staircases in reverse (mode: 'down')!
      if (targetFloor === 'first' && existingTarget && prev.activeFloor === 'ground') {
        const gfStairs = prev.cad.staircases || [];
        if (gfStairs.length > 0) {
          const syncedReversed = gfStairs.map((st) => ({
            ...st,
            id: st.id.startsWith('ff-') ? st.id : `ff-${st.id}`,
            mode: 'down' as const,
            showCutLine: false,
            locked: true,
          }));
          const existingCutouts = loadedTarget.cad.cutouts || [];
          const nextCutouts =
            existingCutouts.length > 0
              ? existingCutouts
              : syncedReversed.map((st) => createDefaultStairCutout(st));
          loadedTarget = {
            ...loadedTarget,
            cad: {
              ...loadedTarget.cad,
              staircases: syncedReversed,
              cutouts: nextCutouts,
            },
          };
        }
      }

      return {
        ...prev,
        activeFloor: targetFloor,
        groundCompleted: targetFloor === 'first' ? true : prev.groundCompleted,
        rooms: loadedTarget.rooms,
        matrix: loadedTarget.matrix,
        sketches: loadedTarget.sketches,
        snapshots: loadedTarget.snapshots,
        massing: loadedTarget.massing,
        cad: loadedTarget.cad,
        floorStore: nextStore,
      };
    });

    if (openStage) setStage(openStage);
    notify(
      targetFloor === 'first'
        ? 'Switched to First Floor (FF) — Ground Floor structural grid & staircase carried over!'
        : 'Switched back to Ground Floor (GF).'
    );
  };

  const handleStartFirstFloor = () => {
    handleSwitchFloor('first', 1);
  };

  const handleProceedToMassing = () => {
    setProject((prev) => {
      const synced = syncMassingWithRooms(
        prev.site,
        prev.rooms,
        prev.massing,
        prev.activeFloor === 'first' ? prev.floorStore.ground : undefined,
        prev.activeFloor
      );
      const syncedCad = syncCADWithRooms(prev.rooms, prev.cad, prev.activeFloor);
      return { ...prev, massing: synced, cad: syncedCad };
    });
    setStage(3);
    notify(
      project.massing.length > 0
        ? 'Synced newly added/removed rooms with Stage 03 while preserving your custom room shapes!'
        : project.activeFloor === 'first'
        ? 'Generated First Floor shapes snapped to Ground Floor load-bearing walls!'
        : 'Generated proportional room shapes from your bubbles — customize to L/Circle/Triangle/Any shape!'
    );
  };

  const handleGenerateGridFromMassing = () => {
    const hasAngled = project.massing.some(
      (b) => b.polygon && b.polygon.length >= 3 && !isOrthogonalPolygon(b.polygon)
    );
    const nextCAD = hasAngled
      ? buildCADDirectlyFromMassing(project.site, project.rooms, project.matrix, project.massing, project.cad.trees)
      : createGridFromMassing(project.site, project.rooms, project.massing, project.cad.trees);
    setProject((prev) => ({
      ...prev,
      cad: {
        ...nextCAD,
        furniture: [],
        staircases: prev.cad.staircases || [],
        cutouts: prev.cad.cutouts || [],
        labelOffsets: {},
      },
    }));
    setStage(4);
    notify(
      hasAngled
        ? `Built exact custom-shape walls (${nextCAD.walls.length} segments) directly from your angled/custom room polygons!`
        : `Extracted ${nextCAD.gridsX.length}×${nextCAD.gridsY.length} structural grid directly from your room shapes (including L/U/T cutouts)!`
    );
  };

  const handleProceedToFinalPlan = () => {
    setProjectSilent((prev) => prepareFinalSheet(prev));
    setStage(5);
  };

  const handleSelectStage = (next: StageId) => {
    if (next === 3 && project.rooms.length > 0) {
      setProjectSilent((prev) => ({
        ...prev,
        massing: syncMassingWithRooms(
          prev.site,
          prev.rooms,
          prev.massing,
          prev.activeFloor === 'first' ? prev.floorStore.ground : undefined,
          prev.activeFloor
        ),
        cad: syncCADWithRooms(prev.rooms, prev.cad, prev.activeFloor),
      }));
    } else if (next === 4) {
      setProjectSilent((prev) => ({
        ...prev,
        massing: syncMassingWithRooms(
          prev.site,
          prev.rooms,
          prev.massing,
          prev.activeFloor === 'first' ? prev.floorStore.ground : undefined,
          prev.activeFloor
        ),
        cad: syncCADWithRooms(prev.rooms, prev.cad, prev.activeFloor),
      }));
    } else if (next === 5) {
      setProjectSilent((prev) => prepareFinalSheet(prev));
    }
    setStage(next);
  };

  const handleUpdateClientTarget = (groundSqFt: number, firstSqFt: number) => {
    setProject((prev) => ({
      ...prev,
      site: {
        ...prev.site,
        groundTargetSqFt: groundSqFt,
        firstTargetSqFt: firstSqFt,
      },
    }));
    notify(
      groundSqFt + firstSqFt > 0
        ? `Client target updated (~${(groundSqFt + firstSqFt).toLocaleString()} sq.ft)`
        : 'Client target cleared'
    );
  };

  const handleRunOptimize = async () => {
    if (project.rooms.length === 0) {
      notify('Add rooms in Stage 01 before running AI optimization.');
      return;
    }
    setAILoading(true);
    try {
      const res = await optimizeAndAuditWithAI(project, aiConfig, 'bubbles');
      setAudit(res);
      if (res.roomPositions) {
        setProject((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) => {
            const p = res.roomPositions?.[r.id];
            if (!p || r.lock !== 'FREE') return r;
            const tx = Math.min(0.88, Math.max(0.12, Number(p.x) || r.x));
            const ty = Math.min(0.88, Math.max(0.12, Number(p.y) || r.y));
            return { ...r, x: r.x + (tx - r.x) * 0.72, y: r.y + (ty - r.y) * 0.72, vx: 0, vy: 0 };
          }),
        }));
      }
      setCopilotOpen(true);
      notify(`Optimized via ${res.providerLabel}`);
    } finally {
      setAILoading(false);
    }
  };

  const handleRunAudit = async () => {
    setAILoading(true);
    try {
      const res = await optimizeAndAuditWithAI(project, aiConfig, 'cad_audit');
      setAudit(res);
      setCopilotOpen(true);
      notify(`CAD Audit complete (${res.providerLabel})`);
    } finally {
      setAILoading(false);
    }
  };

  const handleImportJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectState;
        if (parsed?.site && Array.isArray(parsed?.rooms) && parsed?.cad) {
          resetProjectHistory(normalizeProject(parsed));
          notify(`Opened "${parsed.site.projectName || 'Project'}"`);
        } else {
          notify('Invalid ArchiStudio JSON file.');
        }
      } catch {
        notify('Failed to parse JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleSaveAIConfig = (key: string, model: string, baseUrl: string) => {
    saveAIConfigOverrides(key, model, baseUrl);
    setAIConfig(loadAIConfig());
    notify('AI settings saved.');
  };

  // Ground Floor drafted walls passed as a structural reference trace while designing First Floor!
  const groundOverlayWalls: WallSegment[] =
    project.activeFloor === 'first' ? project.floorStore.ground?.cad?.walls || [] : [];
  const otherFloorData =
    project.activeFloor === 'ground' ? project.floorStore.first : project.floorStore.ground;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900">
      <Header
        currentStage={stage}
        setStage={handleSelectStage}
        projectName={project.site.projectName}
        floorsCount={project.site.floorsCount}
        activeFloor={project.activeFloor}
        groundCompleted={project.groundCompleted}
        onSwitchFloor={(fl) => handleSwitchFloor(fl)}
        vastuEnabled={project.site.vastuEnabled}
        onToggleVastu={() =>
          setProject((prev) => ({ ...prev, site: { ...prev.site, vastuEnabled: !prev.site.vastuEnabled } }))
        }
        aiConfig={aiConfig}
        onOpenAISettings={() => setAIModalOpen(true)}
        onToggleCopilot={() => setCopilotOpen((v) => !v)}
        copilotOpen={copilotOpen}
        firebaseConfigured={firebaseConfigured}
        savingProject={savingProject}
        onQuickSaveProject={handleQuickSaveProject}
        onOpenProjectsModal={() => {
          setFirebaseConfigured(loadFirebaseStatus().configured);
          setProjectsModalOpen(true);
        }}
        canUndo={hist.past.length > 0}
        canRedo={hist.future.length > 0}
        undoCount={hist.past.length}
        redoCount={hist.future.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onNewBlank={handleNewBlank}
        onLoadSample={handleLoadSample}
        onExportJSON={() => exportProjectJSON(project)}
        onImportJSON={handleImportJSON}
      />

      <AreaTrackerBar
        stage={stage}
        activeFloor={project.activeFloor}
        site={project.site}
        rooms={project.rooms}
        massing={project.massing}
        cad={project.cad}
        otherFloorData={otherFloorData}
        onUpdateClientTarget={handleUpdateClientTarget}
      />

      <main className="flex-1">
        {stage === 1 && (
          <SiteProgramStep
            project={project}
            setProject={setProject}
            onLoadSample={handleLoadSample}
            onNext={() => setStage(2)}
            onOptimizeAndNext={async () => {
              await handleRunOptimize();
              setStage(2);
            }}
          />
        )}

        {stage === 2 && (
          <BubbleStudioStep
            project={project}
            setProject={setProject}
            setProjectSilent={setProjectSilent}
            onOptimizeAI={handleRunOptimize}
            aiLoading={aiLoading}
            onProceedToMassing={handleProceedToMassing}
            groundOverlayWalls={groundOverlayWalls}
          />
        )}

        {stage === 3 && (
          <MassingBlockStep
            project={project}
            setProject={setProject}
            canUndo={hist.past.length > 0}
            canRedo={hist.future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onBackToBubbles={() => setStage(2)}
            onGenerateGridFromMassing={handleGenerateGridFromMassing}
            onNotify={notify}
            groundOverlayWalls={groundOverlayWalls}
            groundFloorData={project.activeFloor === 'first' ? project.floorStore.ground : undefined}
          />
        )}

        {stage === 4 && (
          <GridWallLabStep
            project={project}
            setProject={setProject}
            canUndo={hist.past.length > 0}
            canRedo={hist.future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onBackToMassing={() => setStage(3)}
            onNext={handleProceedToFinalPlan}
            groundOverlayWalls={groundOverlayWalls}
          />
        )}

        {stage === 5 && (
          <FinalPlanStep
            project={project}
            setProject={setProject}
            canUndo={hist.past.length > 0}
            canRedo={hist.future.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onRunAudit={handleRunAudit}
            aiLoading={aiLoading}
            onNotify={notify}
            onStartFirstFloor={handleStartFirstFloor}
            onSwitchFloor={(fl) => handleSwitchFloor(fl, 5)}
          />
        )}
      </main>

      <AISettingsModal
        open={aiModalOpen}
        onClose={() => setAIModalOpen(false)}
        config={aiConfig}
        onSave={handleSaveAIConfig}
      />

      <ProjectsModal
        open={projectsModalOpen}
        onClose={() => {
          setProjectsModalOpen(false);
          setFirebaseConfigured(loadFirebaseStatus().configured);
        }}
        project={project}
        stage={stage}
        activeProjectId={activeProjectId}
        onSaved={(id, savedTo, name, warning) => {
          setActiveProjectId(id);
          setProject((prev) => ({ ...prev, site: { ...prev.site, projectName: name } }));
          notify(warning || (savedTo === 'firebase' ? `Saved "${name}" to Firebase Cloud!` : `Saved "${name}" locally!`));
        }}
        onOpenProject={(loaded, loadedStage, id, name) => {
          resetProjectHistory(normalizeProject(loaded));
          setActiveProjectId(id);
          setStage(loadedStage);
          setAudit(null);
          notify(`Opened "${name}" (Stage 0${loadedStage})`);
        }}
      />

      <AICopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        project={project}
        aiConfig={aiConfig}
        audit={audit}
        aiLoading={aiLoading}
        onRunOptimize={handleRunOptimize}
        onRunAudit={handleRunAudit}
      />

      {toast && (
        <div className="no-print fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
