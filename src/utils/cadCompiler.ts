import {
  CADFloorPlan,
  FloorCutout,
  FloorDesignData,
  GridLine,
  LandscapeTree,
  MassingBlock,
  MatrixRelation,
  OpeningType,
  PlanRoomZone,
  RoomCategory,
  RoomNode,
  RoomShapeKind,
  RoomZone,
  SiteConfig,
  StaircaseItem,
  StructuralColumn,
  WallOpening,
  WallSegment,
} from '../types/architecture';
import { DEFAULT_FINISH_BY_CAT } from './presets';
import { makeMatrixKey } from './vastuEngine';

export const round2 = (v: number) => Math.round(v * 100) / 100;

// =========================================================================
// CUSTOM POLYGON / L-SHAPE / ANY-SHAPE GEOMETRY & EXACT SHOELACE AREA ENGINE
// =========================================================================

export interface PolyShapeLike {
  xM: number;
  yM: number;
  wM: number;
  hM: number;
  polygon?: [number, number][];
  exactAreaSqM?: number;
}

export function getShapePolygon(shape: PolyShapeLike): [number, number][] {
  if (shape.polygon && shape.polygon.length >= 3) {
    return shape.polygon;
  }
  const { xM, yM, wM, hM } = shape;
  return [
    [round2(xM), round2(yM)],
    [round2(xM + wM), round2(yM)],
    [round2(xM + wM), round2(yM + hM)],
    [round2(xM), round2(yM + hM)],
  ];
}

/** Exact polygon area in square meters via Shoelace formula */
export function polygonAreaSqM(pts: [number, number][]): number {
  if (!pts || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

/** Exact floor area in square meters for any rectangle, L-shape, U-shape, chamfer, or custom polygon */
export function getShapeAreaSqM(shape: PolyShapeLike): number {
  if (shape.polygon && shape.polygon.length >= 3) {
    return polygonAreaSqM(shape.polygon);
  }
  if (typeof shape.exactAreaSqM === 'number' && shape.exactAreaSqM > 0) {
    return shape.exactAreaSqM;
  }
  return Math.max(0, shape.wM * shape.hM);
}

export function getShapeAreaSqFt(shape: PolyShapeLike): number {
  return Math.round(getShapeAreaSqM(shape) * SQFT_PER_SQM);
}

export function polygonBounds(pts: [number, number][]): { xM: number; yM: number; wM: number; hM: number } {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    xM: round2(minX),
    yM: round2(minY),
    wM: round2(Math.max(0.45, maxX - minX)),
    hM: round2(Math.max(0.45, maxY - minY)),
  };
}

/** Ray-casting Point-in-Polygon test (supports concave L/U/T/custom polygons!) */
export function pointInPolygon(px: number, py: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Visual interior label anchor (guaranteed INSIDE concave L-shapes / U-shapes!) */
export function polygonCentroid(shape: PolyShapeLike): [number, number] {
  const pts = getShapePolygon(shape);
  if (pts.length < 3) return [shape.xM + shape.wM / 2, shape.yM + shape.hM / 2];

  // Geometric centroid via signed area
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const cross = x1 * y2 - x2 * y1;
    area2 += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(area2) > 1e-5) {
    const gx = cx / (3 * area2);
    const gy = cy / (3 * area2);
    if (pointInPolygon(gx, gy, pts)) return [round2(gx), round2(gy)];
  }

  // Fallback for strongly concave L/U shapes: probe grid inside bounding box and pick deepest interior point!
  const b = polygonBounds(pts);
  let bestPt: [number, number] = [b.xM + b.wM / 2, b.yM + b.hM / 2];
  let bestClearance = -1;
  const distToEdge = (px: number, py: number) => {
    let minD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const l2 = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
      const d = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
      if (d < minD) minD = d;
    }
    return minD;
  };
  for (let r = 1; r <= 7; r++) {
    for (let c = 1; c <= 7; c++) {
      const px = b.xM + (b.wM * c) / 8;
      const py = b.yM + (b.hM * r) / 8;
      if (pointInPolygon(px, py, pts)) {
        const d = distToEdge(px, py);
        if (d > bestClearance) {
          bestClearance = d;
          bestPt = [round2(px), round2(py)];
        }
      }
    }
  }
  return bestPt;
}

/** True polygon overlap test so interlocking L-shapes never trigger false overlap warnings! */
export function polygonsOverlap(a: PolyShapeLike, b: PolyShapeLike): boolean {
  const ox = Math.min(a.xM + a.wM, b.xM + b.wM) - Math.max(a.xM, b.xM);
  const oy = Math.min(a.yM + a.hM, b.yM + b.hM) - Math.max(a.yM, b.yM);
  if (ox <= 0.04 || oy <= 0.04) return false;

  const pA = getShapePolygon(a);
  const pB = getShapePolygon(b);
  if (pA.length === 4 && !a.polygon && pB.length === 4 && !b.polygon) return true;

  // Sample inside bounding-box intersection
  const ix0 = Math.max(a.xM, b.xM);
  const iy0 = Math.max(a.yM, b.yM);
  const steps = 6;
  for (let r = 1; r < steps; r++) {
    for (let c = 1; c < steps; c++) {
      const px = ix0 + (ox * c) / steps;
      const py = iy0 + (oy * r) / steps;
      if (pointInPolygon(px, py, pA) && pointInPolygon(px, py, pB)) {
        return true;
      }
    }
  }
  return false;
}

export function isOrthogonalPolygon(pts: [number, number][]): boolean {
  if (!pts || pts.length < 3) return true;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if (Math.abs(x1 - x2) > 0.04 && Math.abs(y1 - y2) > 0.04) return false;
  }
  return true;
}

export function translatePolygon(pts: [number, number][], dx: number, dy: number): [number, number][] {
  return pts.map(([x, y]) => [round2(x + dx), round2(y + dy)]);
}

export function scalePolygonToBox(
  pts: [number, number][],
  oldBox: { xM: number; yM: number; wM: number; hM: number },
  newBox: { xM: number; yM: number; wM: number; hM: number }
): [number, number][] {
  const ow = Math.max(0.05, oldBox.wM);
  const oh = Math.max(0.05, oldBox.hM);
  return pts.map(([x, y]) => [
    round2(newBox.xM + ((x - oldBox.xM) / ow) * newBox.wM),
    round2(newBox.yM + ((y - oldBox.yM) / oh) * newBox.hM),
  ]);
}

export function rotatePolygon90(pts: [number, number][]): [number, number][] {
  const b = polygonBounds(pts);
  const cx = b.xM + b.wM / 2;
  const cy = b.yM + b.hM / 2;
  return pts.map(([x, y]) => [round2(cx - (y - cy)), round2(cy + (x - cx))]);
}

export function normalizeBlockFromPolygon(block: MassingBlock, pts: [number, number][]): MassingBlock {
  const clean = pts.map(([x, y]) => [round2(x), round2(y)] as [number, number]);
  const b = polygonBounds(clean);
  return {
    ...block,
    xM: b.xM,
    yM: b.yM,
    wM: b.wM,
    hM: b.hM,
    polygon: clean,
  };
}

/** 1-Click Preset Custom Shapes (L-Shapes in all 4 orientations, U-Shape, T-Shape, Chamfer, or Rect) */
export function makePresetPolygon(
  kind: RoomShapeKind,
  xM: number,
  yM: number,
  wM: number,
  hM: number,
  cutRatioX = 0.45,
  cutRatioY = 0.45
): [number, number][] | undefined {
  if (kind === 'rect') return undefined;
  const x0 = round2(xM);
  const y0 = round2(yM);
  const x1 = round2(xM + wM);
  const y1 = round2(yM + hM);
  const cw = snapValue(Math.max(0.6, Math.min(wM - 0.75, wM * cutRatioX)), 0.15);
  const ch = snapValue(Math.max(0.6, Math.min(hM - 0.75, hM * cutRatioY)), 0.15);

  switch (kind) {
    case 'l_ne': // Cut Top-Right corner
      return [
        [x0, y0],
        [round2(x1 - cw), y0],
        [round2(x1 - cw), round2(y0 + ch)],
        [x1, round2(y0 + ch)],
        [x1, y1],
        [x0, y1],
      ];
    case 'l_nw': // Cut Top-Left corner
      return [
        [round2(x0 + cw), y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
        [x0, round2(y0 + ch)],
        [round2(x0 + cw), round2(y0 + ch)],
      ];
    case 'l_se': // Cut Bottom-Right corner
      return [
        [x0, y0],
        [x1, y0],
        [x1, round2(y1 - ch)],
        [round2(x1 - cw), round2(y1 - ch)],
        [round2(x1 - cw), y1],
        [x0, y1],
      ];
    case 'l_sw': // Cut Bottom-Left corner
      return [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [round2(x0 + cw), y1],
        [round2(x0 + cw), round2(y1 - ch)],
        [x0, round2(y1 - ch)],
      ];
    case 'u_shape': {
      const arm = snapValue(Math.max(0.75, Math.min(wM * 0.3, wM / 3)), 0.15);
      const notchD = snapValue(Math.max(0.6, Math.min(hM - 0.9, hM * 0.45)), 0.15);
      return [
        [x0, y0],
        [round2(x0 + arm), y0],
        [round2(x0 + arm), round2(y0 + notchD)],
        [round2(x1 - arm), round2(y0 + notchD)],
        [round2(x1 - arm), y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
    }
    case 't_shape': {
      const stem = snapValue(Math.max(0.75, Math.min(wM * 0.25, (wM - 1.0) / 2)), 0.15);
      const barH = snapValue(Math.max(0.9, Math.min(hM - 0.75, hM * 0.45)), 0.15);
      return [
        [x0, y0],
        [x1, y0],
        [x1, round2(y0 + barH)],
        [round2(x1 - stem), round2(y0 + barH)],
        [round2(x1 - stem), y1],
        [round2(x0 + stem), y1],
        [round2(x0 + stem), round2(y0 + barH)],
        [x0, round2(y0 + barH)],
      ];
    }
    case 'chamfer': {
      const chf = snapValue(Math.min(wM, hM) * 0.32, 0.15);
      return [
        [x0, y0],
        [round2(x1 - chf), y0],
        [x1, round2(y0 + chf)],
        [x1, y1],
        [x0, y1],
      ];
    }
    case 'circle': {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = wM / 2;
      const ry = hM / 2;
      const segs = 24;
      const pts: [number, number][] = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push([round2(cx + Math.cos(a) * rx), round2(cy + Math.sin(a) * ry)]);
      }
      return pts;
    }
    case 'semicircle': {
      // Flat bottom wall + smooth arched top bay (perfect for circular bay living/dining/veranda!)
      const cx = (x0 + x1) / 2;
      const rx = wM / 2;
      const ry = Math.min(hM * 0.68, rx);
      const cy = y0 + ry;
      const pts: [number, number][] = [[x0, y1], [x0, round2(cy)]];
      const segs = 14;
      for (let i = 1; i < segs; i++) {
        const a = Math.PI + (i / segs) * Math.PI; // PI -> 2*PI (top arc)
        pts.push([round2(cx + Math.cos(a) * rx), round2(cy + Math.sin(a) * ry)]);
      }
      pts.push([x1, round2(cy)], [x1, y1]);
      return pts;
    }
    case 'triangle': {
      return [
        [round2((x0 + x1) / 2), y0],
        [x1, y1],
        [x0, y1],
      ];
    }
    case 'trapezoid': {
      // Inclined / angled side wall shape (common for tapered plots & angled rooms!)
      const inset = snapValue(Math.max(0.3, wM * 0.24), 0.15);
      return [
        [round2(x0 + inset), y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
    }
    case 'octagon': {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = wM / 2;
      const ry = hM / 2;
      const pts: [number, number][] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        pts.push([round2(cx + Math.cos(a) * rx), round2(cy + Math.sin(a) * ry)]);
      }
      return pts;
    }
    default:
      return [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
  }
}

/** Traces the exact outer boundary polygon of a connected set of orthogonal grid cells (e.g., an L-shape of 3 cells!). */
function traceMergedCellsPolygon(cellList: { xM: number; yM: number; wM: number; hM: number }[]): [number, number][] | undefined {
  if (cellList.length <= 1) return undefined;
  const keyPt = (x: number, y: number) => `${round2(x).toFixed(2)},${round2(y).toFixed(2)}`;
  const edges = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();

  const addDirected = (x1: number, y1: number, x2: number, y2: number) => {
    const rev = `${keyPt(x2, y2)}->${keyPt(x1, y1)}`;
    if (edges.has(rev)) {
      edges.delete(rev); // internal shared seam cancels out!
    } else {
      edges.set(`${keyPt(x1, y1)}->${keyPt(x2, y2)}`, { x1: round2(x1), y1: round2(y1), x2: round2(x2), y2: round2(y2) });
    }
  };

  for (const c of cellList) {
    const x1 = round2(c.xM);
    const y1 = round2(c.yM);
    const x2 = round2(c.xM + c.wM);
    const y2 = round2(c.yM + c.hM);
    addDirected(x1, y1, x2, y1);
    addDirected(x2, y1, x2, y2);
    addDirected(x2, y2, x1, y2);
    addDirected(x1, y2, x1, y1);
  }

  const byStart = new Map<string, { x1: number; y1: number; x2: number; y2: number }[]>();
  edges.forEach((e) => {
    const k = keyPt(e.x1, e.y1);
    const arr = byStart.get(k) || [];
    arr.push(e);
    byStart.set(k, arr);
  });

  const first = edges.values().next().value as { x1: number; y1: number; x2: number; y2: number } | undefined;
  if (!first) return undefined;

  const rawLoop: [number, number][] = [[first.x1, first.y1]];
  let cur = first;
  const visited = new Set<string>();
  let guard = 0;
  while (guard++ < 200) {
    const ek = `${keyPt(cur.x1, cur.y1)}->${keyPt(cur.x2, cur.y2)}`;
    visited.add(ek);
    const nextStartKey = keyPt(cur.x2, cur.y2);
    if (nextStartKey === keyPt(first.x1, first.y1)) break;
    rawLoop.push([cur.x2, cur.y2]);
    const cands = (byStart.get(nextStartKey) || []).filter(
      (e) => !visited.has(`${keyPt(e.x1, e.y1)}->${keyPt(e.x2, e.y2)}`)
    );
    if (!cands.length) return undefined;
    cur = cands[0];
  }

  // Simplify collinear mid-points so an L-shape has clean 6 vertices!
  if (rawLoop.length < 3) return undefined;
  const simplified: [number, number][] = [];
  for (let i = 0; i < rawLoop.length; i++) {
    const prev = rawLoop[(i - 1 + rawLoop.length) % rawLoop.length];
    const curr = rawLoop[i];
    const next = rawLoop[(i + 1) % rawLoop.length];
    const cross = (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
    if (Math.abs(cross) > 1e-4) {
      simplified.push(curr);
    }
  }
  return simplified.length >= 3 ? simplified : undefined;
}


// =========================================================================
// STAIR VOID EXCLUSION, TOP-FLOOR SLAB CUTOUT DEDUCTION & LIVE STAGE SYNC
// =========================================================================

export function isExcludedVoidRoom(
  r: { category?: RoomCategory; floor?: 'ground' | 'first'; isStairVoid?: boolean; excludeFromArea?: boolean; hidden?: boolean },
  activeFloor?: 'ground' | 'first'
): boolean {
  if (r.hidden) return true;
  if (r.excludeFromArea === false) return false;
  if (r.excludeFromArea === true || r.isStairVoid === true) return true;
  // On First / Upper Floor, staircase footprint was already counted on Ground Floor — exclude automatically!
  if ((r.floor === 'first' || activeFloor === 'first') && r.category === 'staircase') {
    return true;
  }
  return false;
}

/**
 * Computes the EXACT area (m²) deducted by manual FloorCutout openings that sit inside counted rooms.
 * Never double-subtracts an area that is ALREADY excluded via `isStairVoid` / `excludeFromArea`!
 */
export function computeCutoutDeductionSqM(
  rooms: PlanRoomZone[],
  cutouts?: FloorCutout[],
  activeFloor?: 'ground' | 'first'
): number {
  if (!cutouts || cutouts.length === 0) return 0;
  const countedRooms = rooms.filter((r) => !isExcludedVoidRoom(r, activeFloor));
  if (countedRooms.length === 0) return 0;

  let deductedSqM = 0;
  for (const cut of cutouts) {
    if (cut.excludeFromArea === false) continue;
    const cutPoly = getShapePolygon(cut);
    const cutArea = polygonAreaSqM(cutPoly);
    if (cutArea <= 0.02) continue;

    // Sample cutout area against counted rooms (10x10 grid inside cutout bounding box) for accurate non-rectangular overlap!
    const b = polygonBounds(cutPoly);
    const N = 10;
    let insideCut = 0;
    let insideCounted = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const px = b.xM + ((c + 0.5) / N) * b.wM;
        const py = b.yM + ((r + 0.5) / N) * b.hM;
        if (!pointInPolygon(px, py, cutPoly)) continue;
        insideCut++;
        if (countedRooms.some((rm) => pointInPolygon(px, py, getShapePolygon(rm)))) {
          insideCounted++;
        }
      }
    }
    if (insideCut > 0 && insideCounted > 0) {
      deductedSqM += cutArea * (insideCounted / insideCut);
    }
  }
  return round2(deductedSqM);
}

/** Effective net floor slab area in m² (respects exact polygons, excludes FF stair voids, deducts manual slab cutouts!) */
export function getEffectiveFloorAreaSqM(
  rooms: PlanRoomZone[],
  cutouts?: FloorCutout[],
  activeFloor?: 'ground' | 'first'
): { grossRoomSqM: number; excludedVoidSqM: number; cutoutDeductionSqM: number; netSlabSqM: number } {
  let grossRoomSqM = 0;
  let excludedVoidSqM = 0;
  for (const r of rooms) {
    const a = getShapeAreaSqM(r);
    if (isExcludedVoidRoom(r, activeFloor)) {
      excludedVoidSqM += a;
    } else {
      grossRoomSqM += a;
    }
  }
  const cutoutDeductionSqM = computeCutoutDeductionSqM(rooms, cutouts, activeFloor);
  const netSlabSqM = Math.max(0, round2(grossRoomSqM - cutoutDeductionSqM));
  return {
    grossRoomSqM: round2(grossRoomSqM),
    excludedVoidSqM: round2(excludedVoidSqM),
    cutoutDeductionSqM: round2(cutoutDeductionSqM),
    netSlabSqM,
  };
}

/**
 * Syncs Stage 03 Massing blocks cleanly with Stage 01/02 rooms WITHOUT destroying existing custom shapes!
 * - Preserves every existing room's exact custom polygon/L-shape/circle/triangle/size/position.
 * - Prunes blocks whose rooms were deleted in Stage 01/02.
 * - Generates & neatly places blocks for any newly added rooms!
 */
export function syncMassingWithRooms(
  site: SiteConfig,
  rooms: RoomNode[],
  existingMassing: MassingBlock[],
  groundFloor?: FloorDesignData,
  activeFloor?: 'ground' | 'first'
): MassingBlock[] {
  const houseW = Math.max(4.5, round2(site.houseWidthM || 10));
  const houseH = Math.max(4.5, round2(site.houseLengthM || 12));
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  // 1. Keep existing blocks for rooms that still exist (syncing void/exclude flags!)
  const kept: MassingBlock[] = [];
  const keptIds = new Set<string>();
  for (const b of existingMassing) {
    const rm = roomMap.get(b.roomId);
    if (!rm) continue;
    keptIds.add(b.roomId);
    kept.push({
      ...b,
      isStairVoid: rm.isStairVoid ?? b.isStairVoid,
      excludeFromArea: rm.excludeFromArea ?? b.excludeFromArea,
      hidden: rm.hidden ?? b.hidden,
    });
  }

  // 2. Find newly added rooms missing from massing
  const missingRooms = rooms.filter((r) => !keptIds.has(r.id));
  if (missingRooms.length === 0) {
    return kept;
  }

  // Generate fresh proportional rectangles ONLY for newly added rooms
  const freshMissing = generateMassingFromBubbles(site, missingRooms).map((b) => {
    const rm = roomMap.get(b.roomId);
    const isVoid = rm ? isExcludedVoidRoom(rm, activeFloor) : false;
    return {
      ...b,
      isStairVoid: rm?.isStairVoid ?? (isVoid && rm?.category === 'staircase' ? true : undefined),
      excludeFromArea: rm?.excludeFromArea ?? (isVoid ? true : undefined),
    };
  });

  let addedBlocks = freshMissing;
  if (activeFloor === 'first' && groundFloor) {
    const gfRefs = extractGroundFloorRefs(groundFloor);
    // Temporarily lock kept blocks so auto-fit only snaps the newly added rooms to open GF bays!
    const combined = [
      ...kept.map((b) => ({ ...b, locked: true })),
      ...freshMissing,
    ];
    const fitted = autoFitMassingToGroundWalls(combined, rooms, gfRefs, houseW, houseH);
    addedBlocks = fitted.slice(kept.length);
  }

  // Gently push only newly added blocks out of existing blocks (keeping existing user shapes 100% locked!)
  const lockedExisting = kept.map((b) => ({ ...b, locked: true }));
  const relaxed = relaxMassingOverlaps([...lockedExisting, ...addedBlocks], houseW, houseH, 28);
  return [
    ...kept, // restore original lock flags on existing blocks!
    ...relaxed.slice(kept.length),
  ];
}

/**
 * Syncs Stage 04/05 CAD rooms, cellAssignments & furniture whenever rooms are added, renamed, or deleted in Stage 01/02!
 */
export function syncCADWithRooms(
  rooms: RoomNode[],
  cad: CADFloorPlan,
  activeFloor?: 'ground' | 'first'
): CADFloorPlan {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  let changed = false;

  // Prune deleted rooms & propagate updated names/numbers/zones/void flags
  const nextRooms: PlanRoomZone[] = [];
  for (const r of cad.rooms) {
    const src = roomMap.get(r.id);
    if (!src || src.hidden) {
      changed = true;
      continue;
    }
    const isVoid = isExcludedVoidRoom(src, activeFloor);
    if (
      r.name !== src.name ||
      r.number !== src.number ||
      r.zone !== src.zone ||
      r.category !== src.category ||
      Boolean(r.excludeFromArea) !== isVoid
    ) {
      changed = true;
      nextRooms.push({
        ...r,
        name: src.name,
        number: src.number,
        zone: src.zone,
        category: src.category,
        isStairVoid: src.isStairVoid ?? r.isStairVoid,
        excludeFromArea: src.excludeFromArea ?? (isVoid ? true : undefined),
      });
    } else {
      nextRooms.push(r);
    }
  }

  // Prune deleted room IDs from cellAssignments
  const nextAssign: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(cad.cellAssignments || {})) {
    if (v && !roomMap.has(v)) {
      changed = true;
      nextAssign[k] = null;
    } else {
      nextAssign[k] = v;
    }
  }

  // Prune furniture belonging to deleted rooms
  const nextFurn = (cad.furniture || []).filter((f) => {
    if (f.roomId && !roomMap.has(f.roomId)) {
      changed = true;
      return false;
    }
    return true;
  });

  if (!changed) return cad;
  return {
    ...cad,
    rooms: nextRooms,
    cellAssignments: nextAssign,
    furniture: nextFurn,
  };
}

/**
 * Automatically creates an editable Top-Floor Stairwell Cutout + Protective Guardrails around a carried-over GF staircase!
 * Leaves 1 arrival side open for walking onto the top landing and enables guardrails on the 3 open drop-off edges.
 */
export function createDefaultStairCutout(
  stair: StaircaseItem,
  room?: { xM: number; yM: number; wM: number; hM: number }
): FloorCutout {
  const wM = room ? round2(room.wM) : round2(Math.max(1.6, stair.flightWidthM * 2 + stair.wellGapM + 0.2));
  const hM = room ? round2(room.hM) : round2(Math.max(2.4, 3.2));
  const xM = room ? round2(room.xM) : round2(stair.xM - wM / 2);
  const yM = room ? round2(room.yM) : round2(stair.yM - hM / 2);

  // Determine open entry side from stair rotation (default Top/North=0, Right/East=1, Bottom/South=2, Left/West=3)
  const rotNorm = (((stair.rotationDeg || 0) % 360) + 360) % 360;
  const openEdge = rotNorm >= 45 && rotNorm < 135 ? 0 : rotNorm >= 135 && rotNorm < 225 ? 1 : rotNorm >= 225 && rotNorm < 315 ? 2 : 3;
  const railingEdges = [0, 1, 2, 3].map((idx) => idx !== openEdge);

  return {
    id: `cut-${stair.id}`,
    label: 'STAIR VOID',
    xM,
    yM,
    wM,
    hM,
    railingEdges,
    railingStyle: 'glass_wood',
    railingHeightM: 1.05,
    excludeFromArea: true,
    linkedStairId: stair.id,
  };
}

export const snapValue = (v: number, step = 0.15) => (step > 0 ? round2(Math.round(v / step) * step) : round2(v));

export function wallLength(w: WallSegment): number {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
}

export function pointToSegmentDist(px: number, py: number, w: WallSegment) {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - w.x1, py - w.y1), t: 0, offsetM: 0, qx: w.x1, qy: w.y1 };
  const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / lenSq));
  const qx = w.x1 + t * dx;
  const qy = w.y1 + t * dy;
  return { dist: Math.hypot(px - qx, py - qy), t, offsetM: t * Math.sqrt(lenSq), qx, qy };
}

export function relabelGrids(gridsX: GridLine[], gridsY: GridLine[]) {
  const sx = [...gridsX].sort((a, b) => a.posM - b.posM).map((g, i) => ({
    ...g,
    label: i < 26 ? String.fromCharCode(65 + i) : `G${i + 1}`,
  }));
  const sy = [...gridsY].sort((a, b) => a.posM - b.posM).map((g, i) => ({
    ...g,
    label: `${i + 1}`,
  }));
  return { gridsX: sx, gridsY: sy };
}

export function bubbleCenterM(room: RoomNode, site: SiteConfig): { xM: number; yM: number } {
  return {
    xM: round2(room.x * (site.houseWidthM || 10)),
    yM: round2(room.y * (site.houseLengthM || 12)),
  };
}

export function bubbleRadiusM(room: RoomNode): number {
  const sqM = Math.max(3, room.targetSqFt * 0.092903);
  return Math.max(0.46, Math.min(1.85, Math.sqrt(sqM / Math.PI) * 0.58));
}

/**
 * 1D agglomerative clustering to group near-aligned bubbles into shared structural bay columns/rows.
 * Returns midpoint dividers between clusters so every distinct cluster lands in its own grid bay.
 */
function clusterMidpointDividers(coords: number[], totalSpan: number, minClusterGap: number, minBay: number): number[] {
  if (coords.length < 2) return [];
  const sorted = [...coords].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];

  for (let i = 1; i < sorted.length; i++) {
    const cur = clusters[clusters.length - 1];
    const mean = cur.reduce((s, v) => s + v, 0) / cur.length;
    if (sorted[i] - mean < minClusterGap) {
      cur.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }

  const dividers: number[] = [];
  for (let i = 0; i < clusters.length - 1; i++) {
    const cA = clusters[i];
    const cB = clusters[i + 1];
    // Split directly between max of cluster A and min of cluster B so neither bubble gets crossed!
    const mid = (cA[cA.length - 1] + cB[0]) / 2;
    const snapped = snapValue(mid, 0.15);
    const prev = dividers.length ? dividers[dividers.length - 1] : 0;
    if (snapped - prev >= minBay && totalSpan - snapped >= minBay) {
      dividers.push(snapped);
    }
  }
  return dividers;
}

/**
 * Stage 2 -> Stage 3 primary builder:
 * Draws a clean Structural Grid DIRECTLY OVER the user's actual bubbles without moving or BSP-repacking them.
 * Keeps walls/openings/columns clean until the user arranges the grid and chooses to build walls & openings.
 */
export function createGridOverBubbles(
  site: SiteConfig,
  rooms: RoomNode[],
  existingTrees?: LandscapeTree[]
): CADFloorPlan {
  const houseW = Math.max(4.5, round2(site.houseWidthM || 10));
  const houseH = Math.max(4.5, round2(site.houseLengthM || 12));

  const centers = rooms.map((r) => bubbleCenterM(r, site));
  const xCoords = centers.map((c) => Math.max(0.3, Math.min(houseW - 0.3, c.xM)));
  const yCoords = centers.map((c) => Math.max(0.3, Math.min(houseH - 0.3, c.yM)));

  // Adaptive thresholds so stacked rooms (e.g. 6-7 rows) still separate neatly without sliver bays
  const minClusterX = Math.max(1.05, Math.min(2.1, houseW * 0.13));
  const minClusterY = Math.max(1.0, Math.min(1.9, houseH * 0.088));
  const minBay = 0.9;

  const midX = clusterMidpointDividers(xCoords, houseW, minClusterX, minBay);
  const midY = clusterMidpointDividers(yCoords, houseH, minClusterY, minBay);

  const rawX = [0, ...midX, houseW];
  const rawY = [0, ...midY, houseH];

  const { gridsX, gridsY } = relabelGrids(
    rawX.map((pos, i) => ({ id: `gx-${i}-${Date.now()}`, label: String.fromCharCode(65 + i), axis: 'x' as const, posM: round2(pos) })),
    rawY.map((pos, i) => ({ id: `gy-${i}-${Date.now()}`, label: `${i + 1}`, axis: 'y' as const, posM: round2(pos) }))
  );

  const trees: LandscapeTree[] =
    existingTrees && existingTrees.length
      ? existingTrees
      : [
          { id: 't1', xM: houseW + 2.0, yM: 1.8, radiusM: 1.35, variant: 1 },
          { id: 't2', xM: houseW + 2.2, yM: houseH * 0.45, radiusM: 1.5, variant: 2 },
          { id: 't3', xM: houseW + 1.5, yM: houseH * 0.68, radiusM: 0.95, variant: 3 },
          { id: 't4', xM: -1.6, yM: houseH - 1.2, radiusM: 1.25, variant: 1 },
          { id: 't5', xM: houseW - 1.4, yM: houseH + 1.8, radiusM: 1.05, variant: 2 },
        ];


  return {
    gridsX,
    gridsY,
    columns: [],
    walls: [],
    openings: [],
    rooms: [],
    trees,
    roofOverhangM: 0.72,
    furniture: [],
    staircases: [],
    labelOffsets: {},
    cellAssignments: {},
  };
}

export interface GridCellInfo {
  key: string; // `${leftGrid.id}::${topGrid.id}`
  ix: number;
  iy: number;
  leftGrid: GridLine;
  rightGrid: GridLine;
  topGrid: GridLine;
  bottomGrid: GridLine;
  xM: number;
  yM: number;
  wM: number;
  hM: number;
  bubblesInside: RoomNode[];
  /** 'single' = 1 bubble or manually assigned, 'collision' = 2+ bubbles unassigned, 'empty' = no bubble / passage */
  status: 'single' | 'collision' | 'empty';
  assignedRoomId: string | null;
  assignedRoom: RoomNode | null;
  isManual: boolean;
}

export function computeGridCells(cad: CADFloorPlan, rooms: RoomNode[], site: SiteConfig): GridCellInfo[] {
  const sx = [...cad.gridsX].sort((a, b) => a.posM - b.posM);
  const sy = [...cad.gridsY].sort((a, b) => a.posM - b.posM);
  const overrides = cad.cellAssignments || {};
  const cells: GridCellInfo[] = [];

  for (let iy = 0; iy < sy.length - 1; iy++) {
    for (let ix = 0; ix < sx.length - 1; ix++) {
      const leftGrid = sx[ix];
      const rightGrid = sx[ix + 1];
      const topGrid = sy[iy];
      const bottomGrid = sy[iy + 1];
      const xM = leftGrid.posM;
      const yM = topGrid.posM;
      const wM = round2(rightGrid.posM - xM);
      const hM = round2(bottomGrid.posM - yM);
      if (wM <= 0.05 || hM <= 0.05) continue;

      const key = `${leftGrid.id}::${topGrid.id}`;
      const bubblesInside = rooms.filter((r) => {
        const c = bubbleCenterM(r, site);
        const insideX = ix === sx.length - 2 ? c.xM >= xM - 0.01 && c.xM <= rightGrid.posM + 0.01 : c.xM >= xM - 0.01 && c.xM < rightGrid.posM;
        const insideY = iy === sy.length - 2 ? c.yM >= yM - 0.01 && c.yM <= bottomGrid.posM + 0.01 : c.yM >= yM - 0.01 && c.yM < bottomGrid.posM;
        return insideX && insideY;
      });

      const hasOverride = Object.prototype.hasOwnProperty.call(overrides, key);
      let assignedRoomId: string | null = null;
      let status: GridCellInfo['status'] = 'empty';
      let isManual = false;

      if (hasOverride) {
        isManual = true;
        const ov = overrides[key];
        if (ov && rooms.some((r) => r.id === ov)) {
          assignedRoomId = ov;
          status = 'single';
        } else {
          assignedRoomId = null;
          status = 'empty';
        }
      } else if (bubblesInside.length === 1) {
        assignedRoomId = bubblesInside[0].id;
        status = 'single';
      } else if (bubblesInside.length > 1) {
        assignedRoomId = null;
        status = 'collision';
      } else {
        assignedRoomId = null;
        status = 'empty';
      }

      const assignedRoom = assignedRoomId ? rooms.find((r) => r.id === assignedRoomId) || null : null;

      cells.push({
        key,
        ix,
        iy,
        leftGrid,
        rightGrid,
        topGrid,
        bottomGrid,
        xM,
        yM,
        wM,
        hM,
        bubblesInside,
        status,
        assignedRoomId,
        assignedRoom,
        isManual,
      });
    }
  }

  return cells;
}

/**
 * Generates clean non-overlapping Rooms, unified exterior/cavity/interior Walls, and RCC Columns
 * strictly from the arranged Grid Cells!
 * - Adjacent cells assigned to the SAME room merge cleanly (no wall drawn between them).
 * - Empty cells stay open (corridor / void / garden).
 * - Colliding cells (2+ bubbles unassigned) pick the first bubble ONLY as a warning fallback OR leave unassigned — we assign none unless single/manual so user notices collisions cleanly, OR wait: better assign the closest-to-center bubble if user insists on building! Let's actually use assignedRoomId (single/manual) AND fallback for collision = closest bubble so no room is silently dropped.
 */
export function buildRoomsAndWallsFromGrid(
  site: SiteConfig,
  rooms: RoomNode[],
  cad: CADFloorPlan,
  autoResolveCollisions = true
): CADFloorPlan {
  const cells = computeGridCells(cad, rooms, site);
  const sx = [...cad.gridsX].sort((a, b) => a.posM - b.posM);
  const sy = [...cad.gridsY].sort((a, b) => a.posM - b.posM);
  const cols = sx.length - 1;
  const rows = sy.length - 1;
  if (cols <= 0 || rows <= 0) return cad;

  // Map 2D cell grid -> resolved room (if autoResolveCollisions, pick bubble nearest cell center)
  const cellRoomMap = new Map<string, RoomNode | null>();
  const getGridKey = (ix: number, iy: number) => `${ix},${iy}`;

  cells.forEach((cell) => {
    let rm = cell.assignedRoom;
    if (!rm && cell.status === 'collision' && autoResolveCollisions && cell.bubblesInside.length > 0) {
      const cx = cell.xM + cell.wM / 2;
      const cy = cell.yM + cell.hM / 2;
      rm = [...cell.bubblesInside].sort((a, b) => {
        const ca = bubbleCenterM(a, site);
        const cb = bubbleCenterM(b, site);
        return Math.hypot(ca.xM - cx, ca.yM - cy) - Math.hypot(cb.xM - cx, cb.yM - cy);
      })[0];
    }
    cellRoomMap.set(getGridKey(cell.ix, cell.iy), rm);
  });

  // Build PlanRoomZone for each unique room using the union bounding box of its cells (accurate label centering + finish)
  const roomCells = new Map<string, { room: RoomNode; cellList: GridCellInfo[] }>();
  cells.forEach((cell) => {
    const rm = cellRoomMap.get(getGridKey(cell.ix, cell.iy));
    if (!rm) return;
    const entry = roomCells.get(rm.id);
    if (entry) entry.cellList.push(cell);
    else roomCells.set(rm.id, { room: rm, cellList: [cell] });
  });

  const planRooms: PlanRoomZone[] = [];
  roomCells.forEach(({ room, cellList }) => {
    const minX = Math.min(...cellList.map((c) => c.xM));
    const maxX = Math.max(...cellList.map((c) => c.xM + c.wM));
    const minY = Math.min(...cellList.map((c) => c.yM));
    const maxY = Math.max(...cellList.map((c) => c.yM + c.hM));
    const exactCellSqM = round2(cellList.reduce((s, c) => s + c.wM * c.hM, 0));
    const bboxSqM = (maxX - minX) * (maxY - minY);
    const isNonRect = Math.abs(exactCellSqM - bboxSqM) > 0.08;
    const tracedPoly = isNonRect ? traceMergedCellsPolygon(cellList) : undefined;
    planRooms.push({
      id: room.id,
      number: room.number,
      name: room.name,
      category: room.category,
      zone: room.zone,
      xM: round2(minX),
      yM: round2(minY),
      wM: round2(maxX - minX),
      hM: round2(maxY - minY),
      polygon: tracedPoly,
      shapeKind: tracedPoly ? 'custom' : 'rect',
      exactAreaSqM: exactCellSqM,
      isStairVoid: room.isStairVoid,
      excludeFromArea: room.excludeFromArea,
      floorFinish: DEFAULT_FINISH_BY_CAT[room.category] || 'vitrified',
      levelM: room.category === 'courtyard' ? 0.38 : room.category === 'toilet' ? 0.42 : room.category === 'car_porch' ? 0.15 : room.category === 'sitout' ? 0.3 : 0.45,
      showFurniture: room.category !== 'foyer' && room.category !== 'car_porch',
    });
  });

  // Build unified walls strictly along cell edges where left/top room !== right/bottom room!
  const minHouseX = sx[0].posM;
  const maxHouseX = sx[sx.length - 1].posM;
  const walls: WallSegment[] = [];
  let wNum = 1;

  const makeWall = (x1: number, y1: number, x2: number, y2: number, rA: RoomNode | null, rB: RoomNode | null) => {
    if ((rA?.id || null) === (rB?.id || null)) return; // same room or both empty -> NO wall!
    const isExterior = !rA || !rB;
    const onlyRoom = rA || rB;
    const isBalconyExt = isExterior && onlyRoom?.category === 'balcony';
    const isOpenPorchOrSitout =
      isExterior && onlyRoom && (onlyRoom.category === 'car_porch' || onlyRoom.category === 'sitout');
    const isWestFace = isExterior && Math.abs(x1 - x2) < 0.02 && Math.abs(x1 - minHouseX) < 0.05;
    const isEastFace = isExterior && Math.abs(x1 - x2) < 0.02 && Math.abs(x1 - maxHouseX) < 0.05;

    // West sun buffer applies to West side (left edge when North is up)
    const isWestBuffer = isWestFace && site.westBufferEnabled && !isOpenPorchOrSitout && !isBalconyExt && onlyRoom?.category !== 'courtyard';
    const isCourtyardEdge = (rA?.category === 'courtyard' || rB?.category === 'courtyard') && !isExterior;

    const type: WallSegment['type'] = isBalconyExt
      ? 'railing'
      : isOpenPorchOrSitout
      ? 'low'
      : isWestBuffer
      ? 'cavity'
      : isCourtyardEdge
      ? 'low'
      : isExterior
      ? 'exterior'
      : 'interior';
    const thicknessM = type === 'railing' ? 0.08 : type === 'cavity' ? 0.3 : type === 'exterior' ? 0.23 : 0.115;

    void isEastFace;
    walls.push({
      id: `gw-${wNum++}`,
      x1: round2(x1),
      y1: round2(y1),
      x2: round2(x2),
      y2: round2(y2),
      thicknessM,
      heightM: type === 'railing' ? 1.05 : type === 'low' ? 0.45 : 3.0,
      type,
      material: type === 'railing' ? 'railing' : type === 'cavity' ? 'porotherm' : type === 'exterior' ? 'laterite' : type === 'low' ? 'laterite' : 'brick',
      ...(type === 'railing' ? { railingStyle: 'glass_wood' as const } : {}),
    });
  };

  // Horizontal edges (between row iy-1 and iy)
  for (let iy = 0; iy <= rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const rTop = iy > 0 ? cellRoomMap.get(getGridKey(ix, iy - 1)) || null : null;
      const rBot = iy < rows ? cellRoomMap.get(getGridKey(ix, iy)) || null : null;
      makeWall(sx[ix].posM, sy[iy].posM, sx[ix + 1].posM, sy[iy].posM, rTop, rBot);
    }
  }

  // Vertical edges (between col ix-1 and ix)
  for (let ix = 0; ix <= cols; ix++) {
    for (let iy = 0; iy < rows; iy++) {
      const rLeft = ix > 0 ? cellRoomMap.get(getGridKey(ix - 1, iy)) || null : null;
      const rRight = ix < cols ? cellRoomMap.get(getGridKey(ix, iy)) || null : null;
      makeWall(sx[ix].posM, sy[iy].posM, sx[ix].posM, sy[iy + 1].posM, rLeft, rRight);
    }
  }

  // Auto-place RCC Columns ONLY at grid intersections touching at least one full-height/structural wall corner
  const columns: StructuralColumn[] = [];
  let cNum = 1;
  for (const gx of sx) {
    for (const gy of sy) {
      const touchesWall = walls.some(
        (w) =>
          (Math.hypot(w.x1 - gx.posM, w.y1 - gy.posM) < 0.05 ||
            Math.hypot(w.x2 - gx.posM, w.y2 - gy.posM) < 0.05) &&
          w.type !== 'low'
      );
      if (!touchesWall) continue;
      columns.push({
        id: `col-${cNum}`,
        label: `C${cNum}`,
        xM: gx.posM,
        yM: gy.posM,
        wM: 0.23,
        dM: 0.3,
        shape: 'rect',
      });
      cNum++;
    }
  }


  return {
    ...cad,
    walls,
    columns,
    rooms: planRooms,
    openings: [], // cleared so user adds/auto-places fresh openings cleanly onto these walls!
  };
}

/**
 * Probes rooms on both sides of any wall segment using geometric normal sampling.
 * Works for grid-generated walls, merged L-shaped rooms, AND manually drawn walls!
 */
export function autoPlaceOpeningsOnWalls(
  site: SiteConfig,
  rooms: RoomNode[],
  matrix: Record<string, MatrixRelation>,
  cad: CADFloorPlan
): WallOpening[] {
  const openings: WallOpening[] = [];
  let opIdx = 1;
  let mainDoorPlaced = false;

  const findRoomAt = (px: number, py: number): PlanRoomZone | null => {
    for (const r of cad.rooms) {
      if (r.polygon && r.polygon.length >= 3) {
        if (pointInPolygon(px, py, r.polygon)) return r;
      } else if (px >= r.xM + 0.02 && px <= r.xM + r.wM - 0.02 && py >= r.yM + 0.02 && py <= r.yM + r.hM - 0.02) {
        return r;
      }
    }
    return null;
  };

  const minX = cad.walls.length ? Math.min(...cad.walls.flatMap((w) => [w.x1, w.x2])) : 0;

  for (const w of cad.walls) {
    if (w.type === 'low' || w.type === 'jali' || w.type === 'railing') continue;
    const len = wallLength(w);
    if (len < 0.9) continue;

    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    const nx = -(w.y2 - w.y1) / len;
    const ny = (w.x2 - w.x1) / len;

    const sideA = findRoomAt(mx + nx * 0.25, my + ny * 0.25);
    const sideB = findRoomAt(mx - nx * 0.25, my - ny * 0.25);

    // Exterior wall
    if ((sideA && !sideB) || (!sideA && sideB)) {
      const rm = (sideA || sideB)!;
      if (rm.category === 'car_porch') continue;

      const orig = rooms.find((rn) => rn.id === rm.id);
      const isWest = Math.abs(w.x1 - w.x2) < 0.04 && Math.abs(w.x1 - minX) < 0.06;

      // Check Main Entrance door on entry-designated room
      if (!mainDoorPlaced && orig?.isMainEntrance && rm.category !== 'sitout') {
        const dw = Math.min(1.25, len - 0.25);
        if (dw >= 0.8) {
          openings.push({
            id: `op-${opIdx++}`,
            wallId: w.id,
            tag: 'MD',
            type: 'main_door',
            offsetM: round2(len / 2),
            widthM: round2(dw),
            heightM: 2.1,
            sillM: 0,
            flipSide: sideA ? 1 : -1,
            flipHinge: -1,
          });
          mainDoorPlaced = true;
          continue;
        }
      }

      if (rm.category === 'toilet') {
        const vw = Math.min(0.65, len - 0.2);
        if (vw >= 0.45) {
          openings.push({
            id: `op-${opIdx++}`,
            wallId: w.id,
            tag: 'V1',
            type: 'ventilator',
            offsetM: round2(len / 2),
            widthM: round2(vw),
            heightM: 0.5,
            sillM: 1.85,
            flipSide: 1,
            flipHinge: -1,
          });
        }
      } else if (rm.category === 'courtyard') {
        const jw = Math.min(1.5, len - 0.25);
        if (jw >= 0.6) {
          openings.push({
            id: `op-${opIdx++}`,
            wallId: w.id,
            tag: 'J1',
            type: 'jali_screen',
            offsetM: round2(len / 2),
            widthM: round2(jw),
            heightM: 2.1,
            sillM: 0.2,
            flipSide: 1,
            flipHinge: -1,
          });
        }
      } else if (
        orig?.needsWindow ||
        ['living', 'family_living', 'dining', 'kitchen', 'bedroom', 'master_bedroom', 'study', 'office', 'staircase'].includes(rm.category)
      ) {
        const reducedWest = isWest && site.westBufferEnabled;
        const ww = reducedWest
          ? Math.min(0.95, len * 0.42)
          : Math.min(rm.category === 'living' || rm.category === 'dining' ? 1.85 : 1.45, len * 0.55);
        if (ww >= 0.55) {
          openings.push({
            id: `op-${opIdx++}`,
            wallId: w.id,
            tag: ww >= 1.65 ? 'W2' : 'W1',
            type: 'window',
            offsetM: round2(len / 2),
            widthM: round2(ww),
            heightM: reducedWest ? 0.9 : 1.35,
            sillM: reducedWest ? 1.35 : 0.85,
            flipSide: 1,
            flipHinge: -1,
          });
        }
      }
      continue;
    }

    // Interior shared wall between two different rooms
    if (sideA && sideB && sideA.id !== sideB.id) {
      const rel = matrix[makeMatrixKey(sideA.id, sideB.id)];
      if (rel === 'I') continue; // Explicit Isolate — keep solid wall!

      const cats = [sideA.category, sideB.category];
      const hasSitout = cats.includes('sitout');
      const hasCourtyard = cats.includes('courtyard');
      const hasToilet = cats.includes('toilet');
      const hasDress = cats.includes('dress');
      const hasPantry = cats.includes('pantry');
      const isLivDin = cats.includes('living') && cats.includes('dining');
      const isFoyer = cats.includes('foyer');

      if (!(rel === 'S' || rel === 'W' || hasSitout || hasCourtyard || hasToilet || hasDress || hasPantry || isLivDin || isFoyer)) {
        continue;
      }

      let opType: OpeningType = 'door';
      let tag = 'D1';
      let widthM = Math.min(0.95, len - 0.25);

      if (hasSitout && !mainDoorPlaced) {
        opType = 'main_door';
        tag = 'MD';
        widthM = Math.min(1.25, len - 0.25);
        mainDoorPlaced = true;
      } else if (hasCourtyard && cats.includes('dining')) {
        opType = 'sliding_door';
        tag = 'SL';
        widthM = Math.min(2.2, len * 0.72);
      } else if (hasCourtyard || isLivDin || hasPantry || hasDress) {
        opType = 'arch';
        tag = 'AR';
        widthM = Math.min(1.75, len * 0.65);
      } else if (hasToilet) {
        opType = 'door';
        tag = 'D2';
        widthM = Math.min(0.75, len - 0.22);
      }

      if (widthM >= 0.6) {
        openings.push({
          id: `op-${opIdx++}`,
          wallId: w.id,
          tag,
          type: opType,
          offsetM: round2(Math.min(len - widthM / 2 - 0.1, Math.max(widthM / 2 + 0.1, len * (opType === 'door' ? 0.35 : 0.5)))),
          widthM: round2(widthM),
          heightM: 2.1,
          sillM: 0,
          flipSide: 1,
          flipHinge: -1,
        });
      }
    }
  }

  return openings;
}

/**
 * Legacy helper kept exported for compatibility with any caller wanting one-shot grid->walls->openings.
 */
export function compileBubblesToCAD(
  site: SiteConfig,
  rooms: RoomNode[],
  matrix: Record<string, MatrixRelation>
): CADFloorPlan {
  const gridded = createGridOverBubbles(site, rooms);
  const walled = buildRoomsAndWallsFromGrid(site, rooms, gridded, true);
  const openings = autoPlaceOpeningsOnWalls(site, rooms, matrix, walled);
  return { ...walled, openings };
}


// =========================================================================
// STAGE 04/05 INTELLIGENT WALL-GRAPH TOPOLOGY, BOUNDARY & SITOUT AREA ENGINE
// =========================================================================

export interface WallTopologyReport {
  hasWalls: boolean;
  /** True enclosed net floor area (m²) measured directly inside actual drafted walls (deducts stair voids & cutouts!) */
  enclosedNetSqM: number;
  enclosedNetSqFt: number;
  /** Semi-open area (sitout / balcony / car porch) enclosed by low walls or railings */
  semiOpenSqM: number;
  semiOpenSqFt: number;
  /** Actual drafted wall footprint area (m² & sq.ft) */
  wallFootprintSqM: number;
  wallFootprintSqFt: number;
  /** Total built-up = enclosedNet + semiOpen + wallFootprint */
  totalBuiltUpSqFt: number;
  boundaryWallIds: string[];
  interiorWallIds: string[];
  sitoutEdgeWallIds: string[];
  railingWallIds: string[];
  /** True if exterior flood-fill leaked into the entire canvas (means outer walls have an open gap!) */
  hasOpenGap: boolean;
}

const SEMI_OPEN_CATS = new Set<RoomCategory>(['sitout', 'balcony', 'car_porch', 'courtyard']);

/**
 * Flood-fills from outside the drafted wall graph at ~0.12m precision to determine:
 * 1. Exact enclosed area bounded by the user's ACTUAL Stage 04 walls (even after manual add/delete/split/custom shapes!)
 * 2. True outer boundary walls vs. interior partitions vs. semi-open sitout/balcony/porch edges.
 */
export function analyzeWallTopologyAndArea(
  cad: CADFloorPlan,
  activeFloor?: 'ground' | 'first'
): WallTopologyReport {
  const walls = cad.walls || [];
  if (walls.length < 3) {
    return {
      hasWalls: walls.length > 0,
      enclosedNetSqM: 0,
      enclosedNetSqFt: 0,
      semiOpenSqM: 0,
      semiOpenSqFt: 0,
      wallFootprintSqM: 0,
      wallFootprintSqFt: 0,
      totalBuiltUpSqFt: 0,
      boundaryWallIds: [],
      interiorWallIds: [],
      sitoutEdgeWallIds: [],
      railingWallIds: walls.filter((w) => w.type === 'railing').map((w) => w.id),
      hasOpenGap: walls.length > 0,
    };
  }

  const xs = walls.flatMap((w) => [w.x1, w.x2]);
  const ys = walls.flatMap((w) => [w.y1, w.y2]);
  const pad = 0.6;
  const minX = Math.min(...xs) - pad;
  const maxX = Math.max(...xs) + pad;
  const minY = Math.min(...ys) - pad;
  const maxY = Math.max(...ys) + pad;

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const cell = Math.max(0.12, Math.min(0.25, Math.max(spanX, spanY) / 145));
  const cols = Math.ceil(spanX / cell) + 1;
  const rows = Math.ceil(spanY / cell) + 1;
  const total = cols * rows;

  const grid = new Uint8Array(total);
  const markWall = (wx1: number, wy1: number, wx2: number, wy2: number) => {
    const dist = Math.hypot(wx2 - wx1, wy2 - wy1);
    const steps = Math.max(2, Math.ceil(dist / (cell * 0.45)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = wx1 + (wx2 - wx1) * t;
      const y = wy1 + (wy2 - wy1) * t;
      const gx = Math.round((x - minX) / cell);
      const gy = Math.round((y - minY) / cell);
      if (gx >= 0 && gx < cols && gy >= 0 && gy < rows) {
        grid[gy * cols + gx] = 1;
      }
    }
  };

  for (const w of walls) {
    markWall(w.x1, w.y1, w.x2, w.y2);
  }

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const enqueue = (gx: number, gy: number) => {
    const idx = gy * cols + gx;
    if (grid[idx] === 0) {
      grid[idx] = 2;
      queue[tail++] = idx;
    }
  };
  for (let gx = 0; gx < cols; gx++) {
    enqueue(gx, 0);
    enqueue(gx, rows - 1);
  }
  for (let gy = 0; gy < rows; gy++) {
    enqueue(0, gy);
    enqueue(cols - 1, gy);
  }

  while (head < tail) {
    const idx = queue[head++];
    const gx = idx % cols;
    const gy = (idx - gx) / cols;
    if (gx > 0 && grid[idx - 1] === 0) { grid[idx - 1] = 2; queue[tail++] = idx - 1; }
    if (gx + 1 < cols && grid[idx + 1] === 0) { grid[idx + 1] = 2; queue[tail++] = idx + 1; }
    if (gy > 0 && grid[idx - cols] === 0) { grid[idx - cols] = 2; queue[tail++] = idx - cols; }
    if (gy + 1 < rows && grid[idx + cols] === 0) { grid[idx + cols] = 2; queue[tail++] = idx + cols; }
  }

  const isOutsideAt = (x: number, y: number): boolean => {
    const gx = Math.round((x - minX) / cell);
    const gy = Math.round((y - minY) / cell);
    if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return true;
    return grid[gy * cols + gx] === 2;
  };

  const voidPolys = cad.rooms
    .filter((r) => isExcludedVoidRoom(r, activeFloor))
    .map((r) => getShapePolygon(r));
  const cutoutPolys = (cad.cutouts || [])
    .filter((ct) => ct.excludeFromArea !== false)
    .map((ct) => getShapePolygon(ct));
  const semiOpenRooms = cad.rooms
    .filter((r) => !isExcludedVoidRoom(r, activeFloor) && SEMI_OPEN_CATS.has(r.category))
    .map((r) => ({ room: r, poly: getShapePolygon(r) }));

  let enclosedCells = 0;
  let semiOpenCells = 0;
  const cellArea = cell * cell;

  for (let gy = 0; gy < rows; gy++) {
    const py = minY + gy * cell;
    for (let gx = 0; gx < cols; gx++) {
      if (grid[gy * cols + gx] !== 0) continue;
      const px = minX + gx * cell;
      if (voidPolys.some((p) => pointInPolygon(px, py, p))) continue;
      if (cutoutPolys.some((p) => pointInPolygon(px, py, p))) continue;
      if (semiOpenRooms.some((sr) => pointInPolygon(px, py, sr.poly))) {
        semiOpenCells++;
      } else {
        enclosedCells++;
      }
    }
  }

  const hasOpenGap = enclosedCells + semiOpenCells < 4;

  const boundaryWallIds: string[] = [];
  const interiorWallIds: string[] = [];
  const sitoutEdgeWallIds: string[] = [];
  const railingWallIds: string[] = [];

  const roomAt = (px: number, py: number) =>
    cad.rooms.find((r) => pointInPolygon(px, py, getShapePolygon(r))) || null;

  for (const w of walls) {
    if (w.type === 'railing') railingWallIds.push(w.id);
    const len = wallLength(w) || 1;
    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    const nx = -(w.y2 - w.y1) / len;
    const ny = (w.x2 - w.x1) / len;
    const probe = Math.max(cell * 1.45, 0.24);
    const outA = isOutsideAt(mx + nx * probe, my + ny * probe);
    const outB = isOutsideAt(mx - nx * probe, my - ny * probe);

    if (outA !== outB) {
      const inX = outA ? mx - nx * probe : mx + nx * probe;
      const inY = outA ? my - ny * probe : my + ny * probe;
      const inRoom = roomAt(inX, inY);
      if (inRoom && SEMI_OPEN_CATS.has(inRoom.category)) {
        sitoutEdgeWallIds.push(w.id);
      } else {
        boundaryWallIds.push(w.id);
      }
    } else if (!outA && !outB) {
      interiorWallIds.push(w.id);
    } else {
      const rA = roomAt(mx + nx * probe, my + ny * probe);
      const rB = roomAt(mx - nx * probe, my - ny * probe);
      if ((rA && SEMI_OPEN_CATS.has(rA.category)) || (rB && SEMI_OPEN_CATS.has(rB.category))) {
        sitoutEdgeWallIds.push(w.id);
      } else {
        boundaryWallIds.push(w.id);
      }
    }
  }

  const enclosedNetSqM = round2(enclosedCells * cellArea);
  const semiOpenSqM = round2(semiOpenCells * cellArea);
  const wallFootprintSqM = round2(
    walls.reduce((s, w) => s + wallLength(w) * (w.type === 'railing' ? 0.08 : w.thicknessM), 0) * 0.92
  );
  const enclosedNetSqFt = Math.round(enclosedNetSqM * SQFT_PER_SQM);
  const semiOpenSqFt = Math.round(semiOpenSqM * SQFT_PER_SQM);
  const wallFootprintSqFt = Math.round(wallFootprintSqM * SQFT_PER_SQM);

  return {
    hasWalls: true,
    enclosedNetSqM,
    enclosedNetSqFt,
    semiOpenSqM,
    semiOpenSqFt,
    wallFootprintSqM,
    wallFootprintSqFt,
    totalBuiltUpSqFt: enclosedNetSqFt + semiOpenSqFt + wallFootprintSqFt,
    boundaryWallIds,
    interiorWallIds,
    sitoutEdgeWallIds,
    railingWallIds,
    hasOpenGap,
  };
}

/**
 * Automatically classifies all drafted walls using live flood-fill topology:
 * - Outer perimeter walls -> Exterior 230mm (or West 300mm cavity if westBufferEnabled)
 * - Outer balcony edges -> Railing (Glass+Wood)
 * - Outer sitout / car porch edges -> Low Curb (preserves Railing if user chose railing!)
 * - Interior shared walls -> Interior 115mm (preserves Railing / Jali if manually chosen!)
 */
export function autoClassifyBoundaryWalls(
  site: SiteConfig,
  cad: CADFloorPlan,
  activeFloor?: 'ground' | 'first'
): { walls: WallSegment[]; report: WallTopologyReport } {
  const report = analyzeWallTopologyAndArea(cad, activeFloor);
  if (!cad.walls.length) return { walls: cad.walls, report };

  const bndSet = new Set(report.boundaryWallIds);
  const sitSet = new Set(report.sitoutEdgeWallIds);
  const intSet = new Set(report.interiorWallIds);
  const minX = Math.min(...cad.walls.flatMap((w) => [w.x1, w.x2]));

  const roomAt = (px: number, py: number) =>
    cad.rooms.find((r) => pointInPolygon(px, py, getShapePolygon(r))) || null;

  const updated = cad.walls.map((w) => {
    if (w.type === 'jali') return w;
    if (sitSet.has(w.id)) {
      if (w.type === 'railing') return w;
      const len = wallLength(w) || 1;
      const mx = (w.x1 + w.x2) / 2;
      const my = (w.y1 + w.y2) / 2;
      const nx = -(w.y2 - w.y1) / len;
      const ny = (w.x2 - w.x1) / len;
      const rm = roomAt(mx + nx * 0.25, my + ny * 0.25) || roomAt(mx - nx * 0.25, my - ny * 0.25);
      if (rm?.category === 'balcony') {
        return { ...w, type: 'railing' as const, thicknessM: 0.08, heightM: 1.05, material: 'railing' as const, railingStyle: w.railingStyle || 'glass_wood' };
      }
      return { ...w, type: 'low' as const, thicknessM: 0.115, heightM: 0.45, material: 'laterite' as const };
    }
    if (bndSet.has(w.id)) {
      if (w.type === 'railing') return w;
      const isWest = Math.abs(w.x1 - w.x2) < 0.04 && Math.abs(w.x1 - minX) < 0.08;
      if (isWest && site.westBufferEnabled) {
        return { ...w, type: 'cavity' as const, thicknessM: 0.3, heightM: 3.0, material: 'porotherm' as const };
      }
      return { ...w, type: 'exterior' as const, thicknessM: 0.23, heightM: 3.0, material: 'laterite' as const };
    }
    if (intSet.has(w.id)) {
      if (w.type === 'railing' || w.type === 'low') return w;
      return { ...w, type: 'interior' as const, thicknessM: 0.115, heightM: 3.0, material: 'brick' as const };
    }
    return w;
  });

  return { walls: updated, report };
}

export function getCADMetrics(cad: CADFloorPlan) {
  const extWallM = cad.walls.filter((w) => w.type === 'exterior').reduce((s, w) => s + wallLength(w), 0);
  const cavWallM = cad.walls.filter((w) => w.type === 'cavity').reduce((s, w) => s + wallLength(w), 0);
  const intWallM = cad.walls.filter((w) => w.type === 'interior' || w.type === 'jali').reduce((s, w) => s + wallLength(w), 0);
  const lowWallM = cad.walls.filter((w) => w.type === 'low').reduce((s, w) => s + wallLength(w), 0);

  const openingAreaSqM = cad.openings.reduce((s, o) => s + o.widthM * o.heightM, 0);
  const grossWallSqM = (extWallM + cavWallM + intWallM) * 3.0 + lowWallM * 0.45;
  const netWallSqM = Math.max(0, grossWallSqM - openingAreaSqM);

  const railingWallM = cad.walls.filter((w) => w.type === 'railing').reduce((s, w) => s + wallLength(w), 0);
  const topo = analyzeWallTopologyAndArea(cad);
  const roomNetSqM = getEffectiveFloorAreaSqM(cad.rooms, cad.cutouts).netSlabSqM;
  const wallTracedNetSqM = !topo.hasOpenGap && topo.enclosedNetSqM + topo.semiOpenSqM > 1.5
    ? round2(topo.enclosedNetSqM + topo.semiOpenSqM)
    : roomNetSqM;
  const carpetSqM = cad.walls.length >= 3 && !topo.hasOpenGap ? wallTracedNetSqM : roomNetSqM;
  const carpetSqFt = Math.round(carpetSqM * 10.7639);
  const estBuiltUpSqFt = cad.walls.length >= 3 && !topo.hasOpenGap
    ? topo.totalBuiltUpSqFt
    : Math.round(carpetSqFt * 1.12);

  const sortedX = [...cad.gridsX].sort((a, b) => a.posM - b.posM);
  const sortedY = [...cad.gridsY].sort((a, b) => a.posM - b.posM);
  const longSpans: string[] = [];
  for (let i = 0; i < sortedX.length - 1; i++) {
    const span = sortedX[i + 1].posM - sortedX[i].posM;
    if (span > 5.0) longSpans.push(`Grid ${sortedX[i].label}–${sortedX[i + 1].label}: ${span.toFixed(2)}m (>5.0m)`);
  }
  for (let i = 0; i < sortedY.length - 1; i++) {
    const span = sortedY[i + 1].posM - sortedY[i].posM;
    if (span > 5.0) longSpans.push(`Grid ${sortedY[i].label}–${sortedY[i + 1].label}: ${span.toFixed(2)}m (>5.0m)`);
  }

  const colConcreteM3 = cad.columns.reduce(
    (s, c) => s + (c.shape === 'round' ? Math.PI * Math.pow(c.wM / 2, 2) : c.wM * c.dM) * 3.0,
    0
  );

  return {
    extWallM: round2(extWallM),
    cavWallM: round2(cavWallM),
    intWallM: round2(intWallM),
    lowWallM: round2(lowWallM),
    railingWallM: round2(railingWallM),
    enclosedNetSqFt: topo.enclosedNetSqFt,
    semiOpenSqFt: topo.semiOpenSqFt,
    hasOpenGap: topo.hasOpenGap,
    netWallSqM: round2(netWallSqM),
    openingAreaSqM: round2(openingAreaSqM),
    carpetSqM: round2(carpetSqM),
    carpetSqFt,
    estBuiltUpSqFt,
    longSpans,
    colCount: cad.columns.length,
    colConcreteM3: round2(colConcreteM3),
    doorCount: cad.openings.filter((o) => o.type === 'door' || o.type === 'main_door' || o.type === 'sliding_door').length,
    windowCount: cad.openings.filter((o) => o.type === 'window' || o.type === 'ventilator').length,
    archCount: cad.openings.filter((o) => o.type === 'arch' || o.type === 'jali_screen').length,
    approxBlocks200: Math.ceil((extWallM + cavWallM) * 3.0 * 12.5 * 1.05),
    approxBlocks100: Math.ceil(intWallM * 3.0 * 12.5 * 1.05),
  };
}

export function fmtDim(m: number, unit: 'm' | 'ft' | 'mm'): string {
  if (unit === 'mm') return `${Math.round(m * 1000)}`;
  if (unit === 'm') return `${m.toFixed(2)}m`;
  const totalIn = m * 39.3701;
  const ft = Math.floor(totalIn / 12);
  const inch = Math.round(totalIn % 12);
  if (inch === 12) return `${ft + 1}'-0"`;
  return `${ft}'-${inch}"`;
}

export const SQFT_PER_SQM = 10.7639;
export const WALL_ALLOWANCE_FACTOR = 1.12; // ~12% allowance for 230mm / 115mm walls over net room area

export type AreaBudgetStatus = 'on_target' | 'over' | 'under';

export interface AreaStatusInfo {
  diff: number;
  pct: number;
  toleranceSqFt: number;
  status: AreaBudgetStatus;
  label: string;
  badgeClass: string;
  barClass: string;
  textClass: string;
}

export function getAreaStatus(actualBuiltUpSqFt: number, clientTargetSqFt: number): AreaStatusInfo {
  if (clientTargetSqFt <= 0) {
    return {
      diff: 0,
      pct: 0,
      toleranceSqFt: 0,
      status: 'on_target',
      label: 'Set Target',
      badgeClass: 'border-slate-300 bg-slate-50 text-slate-600',
      barClass: 'bg-slate-400',
      textClass: 'text-slate-600',
    };
  }
  const target = Math.max(1, Math.round(clientTargetSqFt));
  const diff = Math.round(actualBuiltUpSqFt - target);
  const toleranceSqFt = Math.max(75, Math.round(target * 0.08)); // ±8% planning band (min ±75 sq.ft)
  const pct = Math.round((actualBuiltUpSqFt / target) * 100);

  if (Math.abs(diff) <= toleranceSqFt) {
    return {
      diff,
      pct,
      toleranceSqFt,
      status: 'on_target',
      label: 'On Target',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-800',
      barClass: 'bg-emerald-500',
      textClass: 'text-emerald-700',
    };
  }
  if (diff > 0) {
    return {
      diff,
      pct,
      toleranceSqFt,
      status: 'over',
      label: `Over +${diff.toLocaleString()} sf`,
      badgeClass: 'border-rose-300 bg-rose-50 text-rose-800',
      barClass: 'bg-rose-500',
      textClass: 'text-rose-700',
    };
  }
  return {
    diff,
    pct,
    toleranceSqFt,
    status: 'under',
    label: `Under ${diff.toLocaleString()} sf`,
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
    barClass: 'bg-amber-400',
    textClass: 'text-amber-700',
  };
}

export interface ClientTargetSummary {
  plotSqFt: number;
  cents: number;
  footprintSqFt: number;
  clientGfSqFt: number;
  clientFfSqFt: number;
  clientTotalSqFt: number;
  programNetSqFt: number;
  programBuiltUpSqFt: number;
  gridBayNetSqFt: number;
  gridBayBuiltUpSqFt: number;
  gridAssignedRoomCount: number;
  cadCarpetSqM: number;
  cadCarpetSqFt: number;
  cadBuiltUpSqFt: number;
  cadWallAllowanceSqFt: number;
  zoneTotals: Record<RoomZone, number>;
  cadZoneTotals: Record<RoomZone, number>;
}

const emptyZones = (): Record<RoomZone, number> => ({
  public: 0,
  'semi-public': 0,
  private: 0,
  service: 0,
  courtyard: 0,
});

export function getClientTargetSummary(
  site: SiteConfig,
  rooms: RoomNode[],
  cad: CADFloorPlan
): ClientTargetSummary {
  const plotSqM = Math.max(0, site.plotWidthM * site.plotLengthM);
  const plotSqFt = Math.round(plotSqM * SQFT_PER_SQM);
  const cents = Number((plotSqFt / 435.6).toFixed(2));
  const footprintSqFt = Math.round(Math.max(0, site.houseWidthM * site.houseLengthM) * SQFT_PER_SQM);

  const clientGfSqFt = Math.max(0, Math.round(site.groundTargetSqFt || 0));
  const clientFfSqFt = site.floorsCount === 2 ? Math.max(0, Math.round(site.firstTargetSqFt || 0)) : 0;
  const clientTotalSqFt = clientGfSqFt + clientFfSqFt;

  const zoneTotals = emptyZones();
  let programNetSqFt = 0;
  for (const r of rooms) {
    if (isExcludedVoidRoom(r)) continue;
    const sf = Math.max(0, Math.round(r.targetSqFt || 0));
    programNetSqFt += sf;
    zoneTotals[r.zone] = (zoneTotals[r.zone] || 0) + sf;
  }
  const programBuiltUpSqFt = Math.round(programNetSqFt * WALL_ALLOWANCE_FACTOR);

  // Stage 3A occupied grid bay totals
  const cells = computeGridCells(cad, rooms, site);
  let gridBayNetSqM = 0;
  const assignedIds = new Set<string>();
  for (const c of cells) {
    if (c.assignedRoomId || c.status === 'collision') {
      if (c.assignedRoom && isExcludedVoidRoom(c.assignedRoom)) {
        if (c.assignedRoomId) assignedIds.add(c.assignedRoomId);
        continue;
      }
      gridBayNetSqM += c.wM * c.hM;
      if (c.assignedRoomId) assignedIds.add(c.assignedRoomId);
    }
  }
  const gridBayNetSqFt = Math.round(gridBayNetSqM * SQFT_PER_SQM);
  const gridBayBuiltUpSqFt = Math.round(gridBayNetSqFt * WALL_ALLOWANCE_FACTOR);

  // Stage 3B/3C & Stage 4 CAD drafted totals
  const cadZoneTotals = emptyZones();
  let cadCarpetSqM = 0;
  for (const r of cad.rooms) {
    if (isExcludedVoidRoom(r)) continue;
    const aM = getShapeAreaSqM(r);
    cadCarpetSqM += aM;
    cadZoneTotals[r.zone] = (cadZoneTotals[r.zone] || 0) + Math.round(aM * SQFT_PER_SQM);
  }
  const cutoutDeductM = computeCutoutDeductionSqM(cad.rooms, cad.cutouts);
  const roomDerivedCarpetSqM = Math.max(0, round2(cadCarpetSqM - cutoutDeductM));
  const topo = cad.walls.length >= 3 ? analyzeWallTopologyAndArea(cad) : null;
  cadCarpetSqM =
    topo && !topo.hasOpenGap && topo.enclosedNetSqM + topo.semiOpenSqM > 1.5
      ? round2(topo.enclosedNetSqM + topo.semiOpenSqM)
      : roomDerivedCarpetSqM;
  const cadCarpetSqFt = Math.round(cadCarpetSqM * SQFT_PER_SQM);
  // Real engineering wall footprint area from drafted walls (with 8% junction deduction) when walls exist!
  const rawWallFootprintSqM = cad.walls.reduce((s, w) => s + wallLength(w) * w.thicknessM, 0) * 0.92;
  const cadWallAllowanceSqFt =
    cad.walls.length > 0
      ? Math.round(rawWallFootprintSqM * SQFT_PER_SQM)
      : Math.round(cadCarpetSqFt * (WALL_ALLOWANCE_FACTOR - 1));
  const cadBuiltUpSqFt = cadCarpetSqFt + cadWallAllowanceSqFt;

  return {
    plotSqFt,
    cents,
    footprintSqFt,
    clientGfSqFt,
    clientFfSqFt,
    clientTotalSqFt,
    programNetSqFt,
    programBuiltUpSqFt,
    gridBayNetSqFt,
    gridBayBuiltUpSqFt,
    gridAssignedRoomCount: assignedIds.size,
    cadCarpetSqM: round2(cadCarpetSqM),
    cadCarpetSqFt,
    cadBuiltUpSqFt,
    cadWallAllowanceSqFt,
    zoneTotals,
    cadZoneTotals,
  };
}

export function splitWallAtOffset(
  wall: WallSegment,
  offsetM: number,
  openings: WallOpening[]
): { walls: WallSegment[]; openings: WallOpening[] } | null {
  const len = wallLength(wall);
  if (offsetM < 0.35 || len - offsetM < 0.35) return null;
  const t = offsetM / len;
  const mx = round2(wall.x1 + (wall.x2 - wall.x1) * t);
  const my = round2(wall.y1 + (wall.y2 - wall.y1) * t);

  const wA: WallSegment = { ...wall, id: `${wall.id}-a-${Date.now()}`, x2: mx, y2: my };
  const wB: WallSegment = { ...wall, id: `${wall.id}-b-${Date.now()}`, x1: mx, y1: my };

  const updatedOpenings = openings
    .map((o) => {
      if (o.wallId !== wall.id) return o;
      if (o.offsetM <= offsetM) {
        return { ...o, wallId: wA.id, offsetM: Math.min(offsetM - o.widthM / 2, o.offsetM) };
      }
      return { ...o, wallId: wB.id, offsetM: round2(o.offsetM - offsetM) };
    })
    .filter((o) => o.offsetM >= 0.2);

  return { walls: [wA, wB], openings: updatedOpenings };
}

/**
 * Returns 4 exact polygon corners for a double-line architectural wall segment (with miter extension at ends
 * by half thickness so 90° L-corners and T-junctions join flush without notches or protruding caps).
 */
export function wallRectPoints(w: WallSegment, pxPerM: number): string {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const ht = w.thicknessM / 2;
  const nx = -uy * ht;
  const ny = ux * ht;
  // Extend ends by ht so perpendicular wall corners close cleanly!
  const ex1 = w.x1 - ux * ht;
  const ey1 = w.y1 - uy * ht;
  const ex2 = w.x2 + ux * ht;
  const ey2 = w.y2 + uy * ht;
  const pts = [
    [ex1 + nx, ey1 + ny],
    [ex2 + nx, ey2 + ny],
    [ex2 - nx, ey2 - ny],
    [ex1 - nx, ey1 - ny],
  ];
  return pts.map(([x, y]) => `${(x * pxPerM).toFixed(2)},${(y * pxPerM).toFixed(2)}`).join(' ');
}

// =========================================================================
// STAGE 03: PROPORTIONAL RECTANGULAR MASSING & MASSING -> STRUCTURAL GRID
// =========================================================================

const CATEGORY_ASPECT: Partial<Record<RoomNode['category'], number>> = {
  car_porch: 0.62,
  sitout: 1.45,
  foyer: 0.7,
  living: 1.25,
  family_living: 1.25,
  master_bedroom: 1.15,
  bedroom: 1.1,
  kitchen: 1.15,
  workarea: 1.35,
  pantry: 1.5,
  dining: 1.2,
  courtyard: 1.35,
  staircase: 1.35,
  pooja: 1.0,
  study: 1.15,
  office: 1.2,
  toilet: 0.72,
  dress: 1.45,
  store: 1.1,
  balcony: 2.1,
};

/**
 * Converts Stage 02 circular bubbles into true-to-scale metric rectangles (xM, yM, wM, hM)
 * matching each room's targetSqFt, then gently separates overlaps inside the house envelope.
 */
export function generateMassingFromBubbles(site: SiteConfig, rooms: RoomNode[]): MassingBlock[] {
  const houseW = Math.max(4.5, round2(site.houseWidthM || 10));
  const houseH = Math.max(4.5, round2(site.houseLengthM || 12));

  const blocks: MassingBlock[] = rooms.map((r) => {
    const areaM2 = Math.max(2.2, (r.targetSqFt || 100) / SQFT_PER_SQM);
    const aspect = CATEGORY_ASPECT[r.category] ?? 1.15;
    let wM = snapValue(Math.sqrt(areaM2 * aspect), 0.15);
    let hM = snapValue(areaM2 / Math.max(0.9, wM), 0.15);

    wM = Math.max(1.05, Math.min(houseW, wM));
    hM = Math.max(1.05, Math.min(houseH, hM));

    const c = bubbleCenterM(r, site);
    const xM = snapValue(Math.max(0, Math.min(houseW - wM, c.xM - wM / 2)), 0.15);
    const yM = snapValue(Math.max(0, Math.min(houseH - hM, c.yM - hM / 2)), 0.15);

    return {
      roomId: r.id,
      xM: round2(xM),
      yM: round2(yM),
      wM: round2(wM),
      hM: round2(hM),
      lockArea: false,
      locked: false,
    };
  });

  return relaxMassingOverlaps(blocks, houseW, houseH, 42);
}

/**
 * Iteratively pushes overlapping rectangles apart along their minimum penetration axis,
 * keeping every unlocked rectangle clamped inside [0..houseW] x [0..houseH].
 */
export function relaxMassingOverlaps(
  blocks: MassingBlock[],
  houseW: number,
  houseH: number,
  iterations = 35
): MassingBlock[] {
  const list = blocks.map((b) => ({
    ...b,
    polygon: b.polygon ? b.polygon.map(([x, y]) => [x, y] as [number, number]) : undefined,
  }));
  const shiftBlock = (blk: MassingBlock, dx: number, dy: number) => {
    blk.xM += dx;
    blk.yM += dy;
    if (blk.polygon) {
      blk.polygon = blk.polygon.map(([x, y]) => [x + dx, y + dy]);
    }
  };
  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (!polygonsOverlap(a, b)) continue;
        const ox = Math.min(a.xM + a.wM, b.xM + b.wM) - Math.max(a.xM, b.xM);
        const oy = Math.min(a.yM + a.hM, b.yM + b.hM) - Math.max(a.yM, b.yM);
        if (ox > 0.04 && oy > 0.04) {
          moved = true;
          if (ox < oy) {
            const dir = a.xM + a.wM / 2 <= b.xM + b.wM / 2 ? -1 : 1;
            const shift = ox * 0.52;
            if (!a.locked) shiftBlock(a, dir * shift, 0);
            if (!b.locked) shiftBlock(b, -dir * shift, 0);
          } else {
            const dir = a.yM + a.hM / 2 <= b.yM + b.hM / 2 ? -1 : 1;
            const shift = oy * 0.52;
            if (!a.locked) shiftBlock(a, 0, dir * shift);
            if (!b.locked) shiftBlock(b, 0, -dir * shift);
          }
        }
      }
    }
    for (const b of list) {
      if (b.locked) continue;
      const nx = Math.max(0, Math.min(Math.max(0, houseW - b.wM), b.xM));
      const ny = Math.max(0, Math.min(Math.max(0, houseH - b.hM), b.yM));
      shiftBlock(b, nx - b.xM, ny - b.yM);
    }
    if (!moved) break;
  }

  return list.map((b) => {
    const sx = snapValue(b.xM, 0.15);
    const sy = snapValue(b.yM, 0.15);
    const dx = sx - b.xM;
    const dy = sy - b.yM;
    return {
      ...b,
      xM: sx,
      yM: sy,
      wM: round2(Math.max(0.9, b.wM)),
      hM: round2(Math.max(0.9, b.hM)),
      polygon: b.polygon ? translatePolygon(b.polygon, dx, dy) : undefined,
    };
  });
}

/**
 * Snaps near-collinear rectangle edges within `tolM` to shared structural lines
 * so the resulting Stage 04 Structural Grid is clean, orthogonal, and economical!
 */
export function alignMassingEdgesFlush(
  blocks: MassingBlock[],
  houseW: number,
  houseH: number,
  tolM = 0.3
): MassingBlock[] {
  const clusterAxis = (vals: number[], anchorMax: number): number[] => {
    const all = [0, anchorMax, ...vals].sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const v of all) {
      const last = groups[groups.length - 1];
      if (last && Math.abs(v - last[last.length - 1]) <= tolM) last.push(v);
      else groups.push([v]);
    }
    return groups.map((g) => {
      if (g.includes(0)) return 0;
      if (g.includes(anchorMax)) return anchorMax;
      const avg = g.reduce((s, x) => s + x, 0) / g.length;
      return snapValue(avg, 0.15);
    });
  };

  const snapToNearest = (v: number, targets: number[]) => {
    let best = v;
    let bestD = tolM + 0.05;
    for (const t of targets) {
      const d = Math.abs(v - t);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return round2(best);
  };

  const xLines = clusterAxis(blocks.flatMap((b) => getShapePolygon(b).map((p) => p[0])), houseW);
  const yLines = clusterAxis(blocks.flatMap((b) => getShapePolygon(b).map((p) => p[1])), houseH);

  return blocks.map((b) => {
    if (b.locked) return b;
    if (b.polygon && b.polygon.length >= 3) {
      const snappedPts = b.polygon.map(([px, py]) => [snapToNearest(px, xLines), snapToNearest(py, yLines)] as [number, number]);
      return normalizeBlockFromPolygon(b, snappedPts);
    }
    const x1 = snapToNearest(b.xM, xLines);
    const x2 = snapToNearest(b.xM + b.wM, xLines);
    const y1 = snapToNearest(b.yM, yLines);
    const y2 = snapToNearest(b.yM + b.hM, yLines);
    return {
      ...b,
      xM: x1,
      yM: y1,
      wM: round2(Math.max(0.9, x2 - x1)),
      hM: round2(Math.max(0.9, y2 - y1)),
    };
  });
}

/**
 * Stage 03 -> Stage 04 Structural Grid Builder:
 * Extracts exact X and Y structural gridlines from the arranged Rectangular Massing blocks
 * and pre-assigns every grid bay cleanly to the rectangle covering its center!
 */
export function createGridFromMassing(
  site: SiteConfig,
  rooms: RoomNode[],
  massing: MassingBlock[],
  existingTrees?: LandscapeTree[]
): CADFloorPlan {
  const hiddenIds = new Set(rooms.filter((r) => r.hidden).map((r) => r.id));
  const activeMassing = massing.filter((b) => !b.hidden && !hiddenIds.has(b.roomId));
  const activeRooms = rooms.filter((r) => !r.hidden);
  if (!activeMassing.length) {
    return createGridOverBubbles(site, activeRooms, existingTrees);
  }

  const houseW = Math.max(4.5, round2(site.houseWidthM || 10));
  const houseH = Math.max(4.5, round2(site.houseLengthM || 12));

  const mergeCoords = (vals: number[], tol = 0.2): number[] => {
    const sorted = [...vals].sort((a, b) => a - b);
    const out: number[] = [];
    for (const v of sorted) {
      if (!out.length || Math.abs(v - out[out.length - 1]) > tol) {
        out.push(round2(v));
      }
    }
    return out;
  };

  // Extract ALL polygon vertex coordinates so L-shape / U-shape / T-shape inner steps become exact grid lines!
  const rawX = mergeCoords([0, houseW, ...activeMassing.flatMap((b) => getShapePolygon(b).map((p) => p[0]))], 0.22);
  const rawY = mergeCoords([0, houseH, ...activeMassing.flatMap((b) => getShapePolygon(b).map((p) => p[1]))], 0.22);

  const now = Date.now();
  const { gridsX, gridsY } = relabelGrids(
    rawX.map((pos, i) => ({ id: `gx-${i}-${now}`, label: String.fromCharCode(65 + i), axis: 'x' as const, posM: pos })),
    rawY.map((pos, i) => ({ id: `gy-${i}-${now}`, label: `${i + 1}`, axis: 'y' as const, posM: pos }))
  );

  // Map every grid cell using true point-in-polygon so L-shape cutout corners stay EMPTY!
  const cellAssignments: Record<string, string | null> = {};
  for (let iy = 0; iy < gridsY.length - 1; iy++) {
    for (let ix = 0; ix < gridsX.length - 1; ix++) {
      const cx = (gridsX[ix].posM + gridsX[ix + 1].posM) / 2;
      const cy = (gridsY[iy].posM + gridsY[iy + 1].posM) / 2;
      const key = `${gridsX[ix].id}::${gridsY[iy].id}`;
      const owner = activeMassing.find((b) => {
        if (b.polygon && b.polygon.length >= 3) return pointInPolygon(cx, cy, b.polygon);
        return cx >= b.xM - 0.02 && cx <= b.xM + b.wM + 0.02 && cy >= b.yM - 0.02 && cy <= b.yM + b.hM + 0.02;
      });
      cellAssignments[key] = owner ? owner.roomId : null;
    }
  }

  const trees: LandscapeTree[] =
    existingTrees && existingTrees.length
      ? existingTrees
      : [
          { id: 't1', xM: houseW + 2.0, yM: 1.8, radiusM: 1.35, variant: 1 },
          { id: 't2', xM: houseW + 2.2, yM: houseH * 0.45, radiusM: 1.5, variant: 2 },
          { id: 't3', xM: houseW + 1.5, yM: houseH * 0.68, radiusM: 0.95, variant: 3 },
          { id: 't4', xM: -1.6, yM: houseH - 1.2, radiusM: 1.25, variant: 1 },
          { id: 't5', xM: houseW - 1.4, yM: houseH + 1.8, radiusM: 1.05, variant: 2 },
        ];

  return {
    gridsX,
    gridsY,
    columns: [],
    walls: [],
    openings: [],
    rooms: [],
    trees,
    roofOverhangM: 0.72,
    cellAssignments,
    furniture: [],
    staircases: [],
    labelOffsets: {},
  };
}

/**
 * Guarantees valid PlanRoomZone[] for Stage 05 labels, textures, Area Statement, and Auto-Arrange Furniture —
 * even when the user drew walls manually with Draw Wall / Toggle Wall instead of clicking Build Walls from Grid!
 */

/**
 * Builds exact CAD walls, columns, rooms (preserving exact custom/angled polygons!), and smart openings
 * directly from Stage 03 custom polygons — supports angled chamfers, diagonals, L/U/T/any polygon!
 */
export function buildCADDirectlyFromMassing(
  site: SiteConfig,
  rooms: RoomNode[],
  matrix: Record<string, MatrixRelation>,
  massing: MassingBlock[],
  existingTrees?: LandscapeTree[]
): CADFloorPlan {
  const baseGrid = createGridFromMassing(site, rooms, massing, existingTrees);
  const planRooms: PlanRoomZone[] = [];

  for (const b of massing) {
    if (b.hidden) continue;
    const r = rooms.find((rm) => rm.id === b.roomId);
    if (!r || r.hidden) continue;
    const pts = b.polygon && b.polygon.length >= 3 ? b.polygon : undefined;
    planRooms.push({
      id: r.id,
      number: r.number,
      name: r.name,
      category: r.category,
      zone: r.zone,
      xM: round2(b.xM),
      yM: round2(b.yM),
      wM: round2(b.wM),
      hM: round2(b.hM),
      polygon: pts,
      shapeKind: b.shapeKind || (pts ? 'custom' : 'rect'),
      exactAreaSqM: round2(getShapeAreaSqM(b)),
      isStairVoid: r.isStairVoid ?? b.isStairVoid,
      excludeFromArea: r.excludeFromArea ?? b.excludeFromArea,
      floorFinish: DEFAULT_FINISH_BY_CAT[r.category] || 'vitrified',
      levelM: r.category === 'courtyard' ? 0.38 : r.category === 'toilet' ? 0.42 : r.category === 'car_porch' ? 0.15 : r.category === 'sitout' ? 0.3 : 0.45,
      showFurniture: r.category !== 'foyer' && r.category !== 'car_porch',
    });
  }

  // Deduplicate shared edges between adjacent polygons so walls never double up!
  const edgeMap = new Map<string, { x1: number; y1: number; x2: number; y2: number; count: number; roomCat: RoomCategory }>();
  const ptKey = (x: number, y: number) => `${round2(x).toFixed(2)},${round2(y).toFixed(2)}`;

  for (const r of planRooms) {
    const pts = getShapePolygon(r);
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if (Math.hypot(x2 - x1, y2 - y1) < 0.1) continue;
      const kA = ptKey(x1, y1);
      const kB = ptKey(x2, y2);
      const key = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
      const existing = edgeMap.get(key);
      if (existing) existing.count += 1;
      else edgeMap.set(key, { x1: round2(x1), y1: round2(y1), x2: round2(x2), y2: round2(y2), count: 1, roomCat: r.category });
    }
  }

  const walls: WallSegment[] = [];
  let wNum = 1;
  const findRoomAt = (px: number, py: number) =>
    planRooms.find((r) => pointInPolygon(px, py, getShapePolygon(r))) || null;

  edgeMap.forEach((e) => {
    const len = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) || 1;
    const mx = (e.x1 + e.x2) / 2;
    const my = (e.y1 + e.y2) / 2;
    const nx = -(e.y2 - e.y1) / len;
    const ny = (e.x2 - e.x1) / len;
    const rA = findRoomAt(mx + nx * 0.2, my + ny * 0.2);
    const rB = findRoomAt(mx - nx * 0.2, my - ny * 0.2);
    const isExterior = e.count === 1 && (!rA || !rB);
    const isBalconyExt = isExterior && e.roomCat === 'balcony';
    const isLow = !isBalconyExt && ((isExterior && (e.roomCat === 'car_porch' || e.roomCat === 'sitout')) || rA?.category === 'courtyard' || rB?.category === 'courtyard');
    const type: WallSegment['type'] = isBalconyExt ? 'railing' : isLow ? 'low' : isExterior ? 'exterior' : 'interior';
    walls.push({
      id: `pw-${wNum++}`,
      x1: e.x1,
      y1: e.y1,
      x2: e.x2,
      y2: e.y2,
      thicknessM: type === 'railing' ? 0.08 : type === 'exterior' ? 0.23 : 0.115,
      heightM: type === 'railing' ? 1.05 : type === 'low' ? 0.45 : 3.0,
      type,
      material: type === 'railing' ? 'railing' : type === 'exterior' ? 'laterite' : 'brick',
      ...(type === 'railing' ? { railingStyle: 'glass_wood' as const } : {}),
    });
  });

  // Place RCC columns at unique polygon corners on exterior walls
  const colPts = new Map<string, [number, number]>();
  walls
    .filter((w) => w.type === 'exterior')
    .forEach((w) => {
      colPts.set(ptKey(w.x1, w.y1), [w.x1, w.y1]);
      colPts.set(ptKey(w.x2, w.y2), [w.x2, w.y2]);
    });
  const columns: StructuralColumn[] = Array.from(colPts.values()).map(([xM, yM], idx) => ({
    id: `pcol-${idx + 1}`,
    label: `C${idx + 1}`,
    xM,
    yM,
    wM: 0.23,
    dM: 0.3,
    shape: 'rect',
  }));

  const draftCad: CADFloorPlan = {
    ...baseGrid,
    walls,
    columns,
    rooms: planRooms,
    openings: [],
  };
  const openings = autoPlaceOpeningsOnWalls(site, rooms, matrix, draftCad);
  return { ...draftCad, openings };
}

export function derivePlanRoomsForCAD(
  site: SiteConfig,
  rooms: RoomNode[],
  massing: MassingBlock[],
  cad: CADFloorPlan
): PlanRoomZone[] {
  if (cad.rooms && cad.rooms.length > 0) return cad.rooms;

  // 1. Best source: Stage 03 Rectangular Massing blocks (exact metric xM, yM, wM, hM!)
  if (massing && massing.length > 0) {
    const out: PlanRoomZone[] = [];
    for (const b of massing) {
      if (b.hidden) continue;
      const r = rooms.find((rm) => rm.id === b.roomId);
      if (!r || r.hidden) continue;
      out.push({
        id: r.id,
        number: r.number,
        name: r.name,
        category: r.category,
        zone: r.zone,
        xM: round2(b.xM),
        yM: round2(b.yM),
        wM: round2(Math.max(0.8, b.wM)),
        hM: round2(Math.max(0.8, b.hM)),
        polygon: b.polygon,
        shapeKind: b.shapeKind,
        exactAreaSqM: round2(getShapeAreaSqM(b)),
        isStairVoid: r.isStairVoid ?? b.isStairVoid,
        excludeFromArea: r.excludeFromArea ?? b.excludeFromArea,
        floorFinish: DEFAULT_FINISH_BY_CAT[r.category] || 'vitrified',
        levelM: r.category === 'courtyard' ? 0.38 : r.category === 'toilet' ? 0.42 : r.category === 'car_porch' ? 0.15 : r.category === 'sitout' ? 0.3 : 0.45,
        showFurniture: true,
      });
    }
    if (out.length > 0) return out;
  }

  // 2. Second source: Stage 04 Structural Grid cells (if grids exist)
  if (cad.gridsX.length >= 2 && cad.gridsY.length >= 2 && rooms.length > 0) {
    const built = buildRoomsAndWallsFromGrid(site, rooms, cad, true);
    if (built.rooms.length > 0) return built.rooms;
  }

  // 3. Fallback: Proportional rectangles synthesized directly from Stage 02 bubbles
  if (rooms.length > 0) {
    const synth = generateMassingFromBubbles(site, rooms);
    return synth
      .map((b) => {
        const r = rooms.find((rm) => rm.id === b.roomId);
        if (!r) return null;
        return {
          id: r.id,
          number: r.number,
          name: r.name,
          category: r.category,
          zone: r.zone,
          xM: b.xM,
          yM: b.yM,
          wM: b.wM,
          hM: b.hM,
          floorFinish: DEFAULT_FINISH_BY_CAT[r.category] || 'vitrified',
          levelM: 0.45,
          showFurniture: true,
        } as PlanRoomZone;
      })
      .filter((x): x is PlanRoomZone => Boolean(x));
  }

  return [];
}


// =========================================================================
// UPPER FLOOR (FIRST FLOOR) STRUCTURAL WALL ALIGNMENT & EXACT ROOM FIT ENGINE
// =========================================================================

export interface GroundRoomRef {
  id: string;
  number: number;
  name: string;
  category: RoomCategory;
  xM: number;
  yM: number;
  wM: number;
  hM: number;
  polygon?: [number, number][];
  sqFt: number;
}

export interface GroundFloorRefs {
  rooms: GroundRoomRef[];
  walls: WallSegment[];
  wallLinesX: number[];
  wallLinesY: number[];
  footprintBounds: { minX: number; maxX: number; minY: number; maxY: number } | null;
  totalBuiltUpSqFt: number;
}

function dedupeCoords(values: number[], tol = 0.06): number[] {
  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!out.length || Math.abs(v - out[out.length - 1]) > tol) {
      out.push(round2(v));
    }
  }
  return out;
}

/**
 * Extracts exact Ground Floor room shells, load-bearing wall lines (X & Y), and total built-up area
 * so First Floor (FF) shape massing can suggest & snap directly to below-floor walls!
 */
export function extractGroundFloorRefs(groundFloor?: FloorDesignData): GroundFloorRefs {
  if (!groundFloor) {
    return { rooms: [], walls: [], wallLinesX: [], wallLinesY: [], footprintBounds: null, totalBuiltUpSqFt: 0 };
  }

  const walls = groundFloor.cad?.walls || [];
  let rooms: GroundRoomRef[] = [];

  if (groundFloor.cad?.rooms && groundFloor.cad.rooms.length > 0) {
    rooms = groundFloor.cad.rooms.map((r) => ({
      id: r.id,
      number: r.number,
      name: r.name,
      category: r.category,
      xM: round2(r.xM),
      yM: round2(r.yM),
      wM: round2(r.wM),
      hM: round2(r.hM),
      polygon: r.polygon,
      sqFt: getShapeAreaSqFt(r),
    }));
  } else if (groundFloor.massing && groundFloor.massing.length > 0) {
    rooms = groundFloor.massing
      .map((b, idx) => {
        const rm = groundFloor.rooms.find((r) => r.id === b.roomId);
        if (!rm) return null;
        return {
          id: rm.id,
          number: rm.number || idx + 1,
          name: rm.name,
          category: rm.category,
          xM: round2(b.xM),
          yM: round2(b.yM),
          wM: round2(b.wM),
          hM: round2(b.hM),
          polygon: b.polygon,
          sqFt: getShapeAreaSqFt(b),
        };
      })
      .filter((x): x is GroundRoomRef => Boolean(x));
  }

  const rawX: number[] = [];
  const rawY: number[] = [];

  walls.forEach((w) => {
    if (Math.abs(w.x1 - w.x2) < 0.05) rawX.push(w.x1);
    if (Math.abs(w.y1 - w.y2) < 0.05) rawY.push(w.y1);
  });
  rooms.forEach((r) => {
    rawX.push(r.xM, round2(r.xM + r.wM));
    rawY.push(r.yM, round2(r.yM + r.hM));
  });
  (groundFloor.cad?.gridsX || []).forEach((g) => rawX.push(g.posM));
  (groundFloor.cad?.gridsY || []).forEach((g) => rawY.push(g.posM));

  const wallLinesX = dedupeCoords(rawX, 0.06);
  const wallLinesY = dedupeCoords(rawY, 0.06);

  const xs = [...walls.flatMap((w) => [w.x1, w.x2]), ...rooms.flatMap((r) => [r.xM, r.xM + r.wM])];
  const ys = [...walls.flatMap((w) => [w.y1, w.y2]), ...rooms.flatMap((r) => [r.yM, r.yM + r.hM])];
  const footprintBounds =
    xs.length && ys.length
      ? {
          minX: round2(Math.min(...xs)),
          maxX: round2(Math.max(...xs)),
          minY: round2(Math.min(...ys)),
          maxY: round2(Math.max(...ys)),
        }
      : null;

  const carpetSqFt = rooms.reduce((s, r) => s + r.sqFt, 0);
  const wallSqFt =
    walls.length > 0
      ? Math.round(walls.reduce((s, w) => s + wallLength(w) * w.thicknessM, 0) * 0.92 * SQFT_PER_SQM)
      : Math.round(carpetSqFt * (WALL_ALLOWANCE_FACTOR - 1));

  return {
    rooms,
    walls,
    wallLinesX,
    wallLinesY,
    footprintBounds,
    totalBuiltUpSqFt: carpetSqFt + wallSqFt,
  };
}

export function fitBlockToGroundRoom(block: MassingBlock, gfRoom: GroundRoomRef): MassingBlock {
  return {
    ...block,
    xM: round2(gfRoom.xM),
    yM: round2(gfRoom.yM),
    wM: round2(Math.max(0.9, gfRoom.wM)),
    hM: round2(Math.max(0.9, gfRoom.hM)),
  };
}

export interface GroundFitAnalysis {
  bestRoom: GroundRoomRef | null;
  overlapPct: number;
  wallAlignedEdges: number; // 0..4 edges resting directly over GF wall lines
  maxCantileverM: number; // max overhang outside GF footprint
  plumbingAligned: boolean;
  snappedToWalls: MassingBlock;
}

function snapCoordToLines(val: number, lines: number[], maxDist: number): { val: number; snapped: boolean } {
  let best = val;
  let bestD = maxDist;
  let snapped = false;
  for (const ln of lines) {
    const d = Math.abs(val - ln);
    if (d <= bestD) {
      bestD = d;
      best = ln;
      snapped = true;
    }
  }
  return { val: round2(best), snapped };
}

/**
 * Analyzes an upper-floor block against Ground Floor walls & rooms below:
 * - Finds the primary Ground Floor room directly underneath (with exact W × H & sq.ft)
 * - Counts how many of its 4 edges sit directly over GF load-bearing walls
 * - Computes structural cantilever/overhang outside GF footprint
 * - Checks wet-over-wet plumbing shaft alignment for toilets/kitchens
 */
export function analyzeBlockAgainstGround(
  block: MassingBlock,
  gfRefs: GroundFloorRefs,
  category?: RoomCategory
): GroundFitAnalysis {
  const bArea = Math.max(0.01, block.wM * block.hM);
  let bestRoom: GroundRoomRef | null = null;
  let bestOverlapArea = 0;
  let plumbingAligned = false;

  for (const gr of gfRefs.rooms) {
    const ox = Math.max(0, Math.min(block.xM + block.wM, gr.xM + gr.wM) - Math.max(block.xM, gr.xM));
    const oy = Math.max(0, Math.min(block.yM + block.hM, gr.yM + gr.hM) - Math.max(block.yM, gr.yM));
    const ov = ox * oy;
    if (ov > bestOverlapArea) {
      bestOverlapArea = ov;
      bestRoom = gr;
    }
    if (
      ov > 0.4 &&
      (category === 'toilet' || category === 'kitchen' || category === 'workarea') &&
      (gr.category === 'toilet' || gr.category === 'kitchen' || gr.category === 'workarea')
    ) {
      plumbingAligned = true;
    }
  }

  // If no direct overlap yet, suggest the closest GF room by center distance
  if (!bestRoom && gfRefs.rooms.length > 0) {
    const bcx = block.xM + block.wM / 2;
    const bcy = block.yM + block.hM / 2;
    bestRoom = [...gfRefs.rooms].sort((a, b) => {
      const da = Math.hypot(a.xM + a.wM / 2 - bcx, a.yM + a.hM / 2 - bcy);
      const db = Math.hypot(b.xM + b.wM / 2 - bcx, b.yM + b.hM / 2 - bcy);
      return da - db;
    })[0];
  }

  const tolCheck = 0.08;
  const x1Aligned = gfRefs.wallLinesX.some((l) => Math.abs(l - block.xM) <= tolCheck);
  const x2Aligned = gfRefs.wallLinesX.some((l) => Math.abs(l - (block.xM + block.wM)) <= tolCheck);
  const y1Aligned = gfRefs.wallLinesY.some((l) => Math.abs(l - block.yM) <= tolCheck);
  const y2Aligned = gfRefs.wallLinesY.some((l) => Math.abs(l - (block.yM + block.hM)) <= tolCheck);
  const wallAlignedEdges = [x1Aligned, x2Aligned, y1Aligned, y2Aligned].filter(Boolean).length;

  let maxCantileverM = 0;
  if (gfRefs.footprintBounds) {
    const fb = gfRefs.footprintBounds;
    maxCantileverM = round2(
      Math.max(
        0,
        fb.minX - block.xM,
        block.xM + block.wM - fb.maxX,
        fb.minY - block.yM,
        block.yM + block.hM - fb.maxY
      )
    );
  }

  // Compute exact 4-edge snap to GF walls (within 0.75m search band)
  const sx1 = snapCoordToLines(block.xM, gfRefs.wallLinesX, 0.75);
  const sx2 = snapCoordToLines(block.xM + block.wM, gfRefs.wallLinesX, 0.75);
  const sy1 = snapCoordToLines(block.yM, gfRefs.wallLinesY, 0.75);
  const sy2 = snapCoordToLines(block.yM + block.hM, gfRefs.wallLinesY, 0.75);

  const nx1 = sx1.val;
  const nx2 = sx2.val - nx1 >= 0.9 ? sx2.val : round2(nx1 + block.wM);
  const ny1 = sy1.val;
  const ny2 = sy2.val - ny1 >= 0.9 ? sy2.val : round2(ny1 + block.hM);

  return {
    bestRoom,
    overlapPct: Math.min(100, Math.round((bestOverlapArea / bArea) * 100)),
    wallAlignedEdges,
    maxCantileverM,
    plumbingAligned,
    snappedToWalls: {
      ...block,
      xM: nx1,
      yM: ny1,
      wM: round2(Math.max(0.9, nx2 - nx1)),
      hM: round2(Math.max(0.9, ny2 - ny1)),
    },
  };
}

/**
 * Smooth 1-click Auto-Fit for First Floor (FF) Massing:
 * Matches each unlocked FF room to the exact Ground Floor room bay below (or snaps all 4 edges cleanly
 * onto Ground Floor load-bearing wall lines) so measurements & load paths align seamlessly!
 */
export function autoFitMassingToGroundWalls(
  blocks: MassingBlock[],
  rooms: RoomNode[],
  gfRefs: GroundFloorRefs,
  houseW: number,
  houseH: number
): MassingBlock[] {
  if (!gfRefs.rooms.length && !gfRefs.wallLinesX.length) {
    return alignMassingEdgesFlush(blocks, houseW, houseH, 0.3);
  }

  const claimedGfIds = new Set<string>();
  // Pre-claim GF rooms occupied by locked FF blocks (like Stair Landing)
  blocks.forEach((b) => {
    if (!b.locked) return;
    const analysis = analyzeBlockAgainstGround(b, gfRefs);
    if (analysis.bestRoom && analysis.overlapPct >= 45) {
      claimedGfIds.add(analysis.bestRoom.id);
    }
  });

  const fitted = blocks.map((b) => {
    if (b.locked) return b;
    const rm = rooms.find((r) => r.id === b.roomId);
    const targetSf = rm?.targetSqFt || Math.round(b.wM * b.hM * SQFT_PER_SQM);
    const bcx = b.xM + b.wM / 2;
    const bcy = b.yM + b.hM / 2;

    // Score unclaimed GF rooms below by overlap + proximity + category/area match
    let bestCandidate: GroundRoomRef | null = null;
    let bestScore = -Infinity;

    for (const gr of gfRefs.rooms) {
      if (claimedGfIds.has(gr.id)) continue;
      if (gr.category === 'courtyard') continue; // keep double-height courtyard open by default unless user clicks it!

      const ox = Math.max(0, Math.min(b.xM + b.wM, gr.xM + gr.wM) - Math.max(b.xM, gr.xM));
      const oy = Math.max(0, Math.min(b.yM + b.hM, gr.yM + gr.hM) - Math.max(b.yM, gr.yM));
      const ovRatio = (ox * oy) / Math.max(0.01, Math.min(b.wM * b.hM, gr.wM * gr.hM));
      const dist = Math.hypot(gr.xM + gr.wM / 2 - bcx, gr.yM + gr.hM / 2 - bcy);
      const areaDiffRatio = Math.abs(gr.sqFt - targetSf) / Math.max(40, targetSf);

      // Strong bonus for wet-over-wet or bedroom-over-bedroom or balcony-over-porch/sitout
      let catBonus = 0;
      if (rm?.category === 'toilet' && gr.category === 'toilet') catBonus = 2.4;
      else if ((rm?.category === 'bedroom' || rm?.category === 'master_bedroom') && (gr.category === 'bedroom' || gr.category === 'master_bedroom' || gr.category === 'living' || gr.category === 'kitchen')) catBonus = 0.8;
      else if (rm?.category === 'balcony' && (gr.category === 'sitout' || gr.category === 'car_porch')) catBonus = 1.6;
      else if (rm?.category === 'family_living' && (gr.category === 'living' || gr.category === 'dining')) catBonus = 1.0;

      const score = ovRatio * 3.5 + catBonus - dist * 0.45 - areaDiffRatio * 1.1;
      if (score > bestScore && areaDiffRatio < 0.75 && dist < 5.5) {
        bestScore = score;
        bestCandidate = gr;
      }
    }

    if (bestCandidate) {
      claimedGfIds.add(bestCandidate.id);
      return fitBlockToGroundRoom(b, bestCandidate);
    }

    // Fallback: snap 4 edges cleanly to GF load-bearing wall lines!
    return analyzeBlockAgainstGround(b, gfRefs, rm?.category).snappedToWalls;
  });

  return relaxMassingOverlaps(fitted, houseW, houseH, 16);
}
