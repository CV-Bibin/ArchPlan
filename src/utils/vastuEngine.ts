import { CardinalDirection, PositionLock, RoomCategory, RoomNode, SiteConfig } from '../types/architecture';

export interface SectorInfo {
  x: number;
  y: number;
  label: string;
  sanskrit: string;
  element: string;
}

export const SECTOR_MAP: Record<Exclude<PositionLock, 'FREE'>, SectorInfo> = {
  NW: { x: 0.19, y: 0.19, label: 'North-West', sanskrit: 'Vayavya', element: 'Air' },
  N: { x: 0.5, y: 0.17, label: 'North', sanskrit: 'Uttara', element: 'Water / Kubera' },
  NE: { x: 0.81, y: 0.19, label: 'North-East', sanskrit: 'Ishanya', element: 'Morning Light' },
  W: { x: 0.17, y: 0.5, label: 'West', sanskrit: 'Paschima', element: 'Heat Buffer' },
  CENTER: { x: 0.5, y: 0.5, label: 'Center', sanskrit: 'Brahmasthan', element: 'Open Sky / Air' },
  E: { x: 0.83, y: 0.5, label: 'East', sanskrit: 'Purva', element: 'Solar / Entry' },
  SW: { x: 0.19, y: 0.81, label: 'South-West', sanskrit: 'Nairutya', element: 'Earth / Stability' },
  S: { x: 0.5, y: 0.83, label: 'South', sanskrit: 'Dakshina', element: 'Thermal Mass' },
  SE: { x: 0.81, y: 0.81, label: 'South-East', sanskrit: 'Agneya', element: 'Fire / Kitchen' },
};

export const DIRECTION_AZIMUTH: Record<CardinalDirection, number> = {
  N: 0,
  NE: 45,
  E: 90,
  SE: 135,
  S: 180,
  SW: 225,
  W: 270,
  NW: 315,
};

export function normalizeDeg(deg: number): number {
  return ((Math.round(deg) % 360) + 360) % 360;
}

/**
 * Given `northAngle` (degrees clockwise from 12 o'clock where true North points on the sheet),
 * returns which compass direction sits at a given screen azimuth (0=Top, 90=Right, 180=Bottom/Front, 270=Left).
 */
export function compassAtScreenAngle(screenAzimuthDeg: number, northAngle: number): {
  dir: CardinalDirection;
  bearingDeg: number;
} {
  const bearing = normalizeDeg(screenAzimuthDeg - northAngle);
  const dirs: CardinalDirection[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(bearing / 45) % 8;
  return { dir: dirs[idx], bearingDeg: bearing };
}

/**
 * Computes the `northAngle` needed so that a target compass direction (e.g. 'N', 'S', 'E', 'W', 'NE')
 * sits at the FRONT (Bottom = 180° screen azimuth) of the drafting board!
 */
export function northAngleForFrontDirection(frontDir: CardinalDirection): number {
  return normalizeDeg(180 - DIRECTION_AZIMUTH[frontDir]);
}

/**
 * Rotates a normalized sheet point (x, y) around (0.5, 0.5) by `deltaDeg` clockwise in SVG Y-down space.
 */
export function rotateNormalizedPoint(x: number, y: number, deltaDeg: number): { x: number; y: number } {
  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - 0.5;
  const dy = y - 0.5;
  const rx = 0.5 + dx * cos - dy * sin;
  const ry = 0.5 + dx * sin + dy * cos;
  return {
    x: Math.min(0.92, Math.max(0.08, Number(rx.toFixed(4)))),
    y: Math.min(0.92, Math.max(0.08, Number(ry.toFixed(4)))),
  };
}

/**
 * Converts a normalized sheet point (x, y) into True-North-Up coordinates by rotating by `-northAngle`.
 */
export function sheetToTrueNorth(x: number, y: number, northAngle = 0): { x: number; y: number } {
  if (normalizeDeg(northAngle) === 0) return { x, y };
  return rotateNormalizedPoint(x, y, -northAngle);
}

/**
 * Converts a True-North-Up normalized point (x, y) into current sheet coordinates by rotating by `+northAngle`.
 */

/**
 * Re-anchors every compass-locked room (lock !== 'FREE') to its EXACT true-compass
 * sheet coordinates for the given `northAngle`.
 * If multiple rooms share the same locked sector (e.g., Kitchen + Work Area in SE),
 * fans them out slightly within that sector so they stay distinct and readable!
 */
export function snapLockedRoomsToCompass(rooms: RoomNode[], northAngle = 0): RoomNode[] {
  const na = normalizeDeg(northAngle);
  const sectorGroups = new Map<string, string[]>();
  for (const r of rooms) {
    if (r.lock !== 'FREE') {
      const arr = sectorGroups.get(r.lock) || [];
      arr.push(r.id);
      sectorGroups.set(r.lock, arr);
    }
  }

  return rooms.map((r) => {
    if (r.lock === 'FREE') return r;
    const info = SECTOR_MAP[r.lock];
    if (!info) return r;
    const group = sectorGroups.get(r.lock) || [r.id];
    const idx = group.indexOf(r.id);
    let tnX = info.x;
    let tnY = info.y;
    if (group.length > 1) {
      const angle = (idx / group.length) * Math.PI * 2;
      const rad = 0.055;
      tnX = Math.min(0.9, Math.max(0.1, info.x + Math.cos(angle) * rad));
      tnY = Math.min(0.9, Math.max(0.1, info.y + Math.sin(angle) * rad));
    }
    const pt = trueNorthToSheet(tnX, tnY, na);
    return { ...r, x: pt.x, y: pt.y, vx: 0, vy: 0 };
  });
}

export function trueNorthToSheet(x: number, y: number, northAngle = 0): { x: number; y: number } {
  if (normalizeDeg(northAngle) === 0) return { x, y };
  return rotateNormalizedPoint(x, y, northAngle);
}

interface RuleDef {
  ideal: Exclude<PositionLock, 'FREE'>[];
  acceptable: Exclude<PositionLock, 'FREE'>[];
  avoid: Exclude<PositionLock, 'FREE'>[];
  reason: string;
}

export const VASTU_RULES: Record<RoomCategory, RuleDef> = {
  sitout: { ideal: ['E', 'N', 'NE'], acceptable: ['W', 'S', 'NW'], avoid: ['SW'], reason: 'Welcoming front entry with shade and daylight.' },
  foyer: { ideal: ['E', 'N', 'NE'], acceptable: ['NW', 'W', 'S'], avoid: ['SW'], reason: 'Clean privacy buffer between exterior and living zone.' },
  living: { ideal: ['N', 'NE', 'E', 'NW'], acceptable: ['W', 'S'], avoid: ['SW'], reason: 'Bright, airy public space facing cool morning light.' },
  family_living: { ideal: ['CENTER', 'N', 'E', 'W'], acceptable: ['NW', 'S'], avoid: ['SW'], reason: 'Overlooking courtyard drives stack-effect airflow.' },
  courtyard: { ideal: ['CENTER', 'NE', 'N'], acceptable: ['E'], avoid: ['SW'], reason: 'Keep Brahmasthan open, light-filled & unencumbered.' },
  dining: { ideal: ['E', 'W', 'S'], acceptable: ['CENTER', 'SE', 'NW'], avoid: ['SW'], reason: 'Directly links Kitchen and Courtyard.' },
  kitchen: { ideal: ['SE', 'NW'], acceptable: ['E'], avoid: ['NE', 'SW', 'CENTER'], reason: 'Agneya (SE) is primary Fire zone; Vayavya (NW) secondary.' },
  pantry: { ideal: ['SE', 'E', 'S'], acceptable: ['NW', 'W'], avoid: ['NE', 'CENTER'], reason: 'Dry pantry buffers kitchen and dining cleanly.' },
  workarea: { ideal: ['SE', 'S', 'W'], acceptable: ['NW'], avoid: ['NE', 'CENTER'], reason: 'Absorbs afternoon heat & keeps smoke/wet work peripheral.' },
  store: { ideal: ['SW', 'W', 'S'], acceptable: ['NW', 'SE'], avoid: ['NE', 'CENTER'], reason: 'Heavy mass in W/SW improves thermal lag.' },
  master_bedroom: { ideal: ['SW'], acceptable: ['S', 'W'], avoid: ['NE', 'SE', 'CENTER'], reason: 'Nairutya (SW) gives quiet stability and grounding.' },
  bedroom: { ideal: ['NW', 'W', 'S', 'N'], acceptable: ['E'], avoid: ['CENTER'], reason: 'Balanced sleeping zone away from central Brahmasthan.' },
  dress: { ideal: ['SW', 'W', 'S'], acceptable: ['NW'], avoid: ['NE', 'CENTER'], reason: 'Walk-in wardrobe buffers outer heat wall for bedrooms.' },
  toilet: { ideal: ['NW', 'W', 'S'], acceptable: ['SE'], avoid: ['NE', 'SW', 'CENTER'], reason: 'Placing wet cores on W/NW keeps NE clean and blocks heat.' },
  staircase: { ideal: ['SW', 'W', 'S'], acceptable: ['NW'], avoid: ['NE', 'CENTER'], reason: 'Heavy vertical shaft acts as a West sun heat shield.' },
  pooja: { ideal: ['NE'], acceptable: ['N', 'E'], avoid: ['S', 'SW', 'NW'], reason: 'Ishanya (NE) captures soft sacred morning sunlight.' },
  study: { ideal: ['NE', 'E', 'N'], acceptable: ['W'], avoid: ['SW'], reason: 'Glare-free north/east light suits focused desk work.' },
  office: { ideal: ['NE', 'E', 'N', 'NW'], acceptable: ['W'], avoid: ['SW'], reason: 'Direct visitor access near front without disturbing private rooms.' },
  balcony: { ideal: ['N', 'E', 'NE'], acceptable: ['NW', 'S'], avoid: ['SW'], reason: 'Shaded outdoor sitting away from low afternoon glare.' },
  car_porch: { ideal: ['NW', 'SE', 'W'], acceptable: ['N', 'E'], avoid: ['NE', 'SW'], reason: 'Convenient vehicle bay without blocking NE daylight.' },
};

export const CLIMATE_TARGETS: Record<RoomCategory, Exclude<PositionLock, 'FREE'>> = {
  sitout: 'E', foyer: 'E', living: 'NE', family_living: 'CENTER', courtyard: 'CENTER',
  dining: 'E', kitchen: 'SE', pantry: 'SE', workarea: 'W', store: 'W',
  master_bedroom: 'S', bedroom: 'NE', dress: 'W', toilet: 'W', staircase: 'W',
  pooja: 'NE', study: 'N', office: 'E', balcony: 'NE', car_porch: 'W',
};

export function getSectorFromNormalized(x: number, y: number, northAngle = 0): Exclude<PositionLock, 'FREE'> {
  const tn = sheetToTrueNorth(x, y, northAngle);
  const col = tn.x < 0.36 ? 'W' : tn.x > 0.64 ? 'E' : 'C';
  const row = tn.y < 0.36 ? 'N' : tn.y > 0.64 ? 'S' : 'C';
  if (row === 'C' && col === 'C') return 'CENTER';
  if (row === 'C') return col as CardinalDirection;
  if (col === 'C') return row as CardinalDirection;
  return `${row}${col}` as CardinalDirection;
}

export function getIdealCoord(
  room: RoomNode,
  vastuEnabled: boolean,
  westBufferEnabled: boolean,
  northAngle = 0
): { x: number; y: number } {
  let tn: { x: number; y: number };
  if (room.lock !== 'FREE') {
    const info = SECTOR_MAP[room.lock];
    tn = { x: info.x, y: info.y };
  } else if (vastuEnabled) {
    const primary = VASTU_RULES[room.category]?.ideal[0] || 'CENTER';
    tn = { x: SECTOR_MAP[primary].x, y: SECTOR_MAP[primary].y };
  } else if (westBufferEnabled && ['staircase', 'toilet', 'store', 'workarea', 'dress'].includes(room.category)) {
    tn = { x: 0.17, y: room.category === 'staircase' ? 0.48 : room.category === 'workarea' ? 0.72 : 0.34 };
  } else {
    const t = CLIMATE_TARGETS[room.category] || 'CENTER';
    tn = { x: SECTOR_MAP[t].x, y: SECTOR_MAP[t].y };
  }
  return trueNorthToSheet(tn.x, tn.y, northAngle);
}

export function evaluateRoom(
  room: { category: RoomCategory; x: number; y: number },
  vastuEnabled: boolean,
  northAngle = 0
): { status: 'ideal' | 'acceptable' | 'conflict'; sector: Exclude<PositionLock, 'FREE'>; note: string } {
  const sector = getSectorFromNormalized(room.x, room.y, northAngle);
  if (!vastuEnabled) {
    const isWest = sector === 'W' || sector === 'SW' || sector === 'NW';
    if (isWest && ['staircase', 'toilet', 'store', 'workarea', 'dress'].includes(room.category)) {
      return { status: 'ideal', sector, note: `West thermal buffer in ${sector}.` };
    }
    if (room.category === 'courtyard' && (sector === 'CENTER' || sector === 'E' || sector === 'N')) {
      return { status: 'ideal', sector, note: `Central stack-effect ventilation in ${sector}.` };
    }
    if (sector === 'W' && ['living', 'bedroom', 'master_bedroom', 'dining'].includes(room.category)) {
      return { status: 'conflict', sector, note: `Direct West afternoon exposure — add louvers or buffer.` };
    }
    return { status: 'acceptable', sector, note: `Balanced tropical orientation (${sector}).` };
  }

  const rule = VASTU_RULES[room.category];
  if (!rule) return { status: 'acceptable', sector, note: `Placed in ${sector}.` };
  if (rule.ideal.includes(sector)) return { status: 'ideal', sector, note: `Vastu Ideal (${sector}): ${rule.reason}` };
  if (rule.avoid.includes(sector)) return { status: 'conflict', sector, note: `Vastu Conflict in ${sector}. Prefer ${rule.ideal.join(' / ')}.` };
  return { status: 'acceptable', sector, note: `Vastu Acceptable (${sector}). Ideal: ${rule.ideal.join(' / ')}.` };
}

export function computeScores(rooms: RoomNode[], vastuEnabled: boolean, northAngle = 0) {
  if (!rooms.length) return { vastuScore: 0, climateScore: 0 };
  let v = 0;
  let c = 0;
  for (const r of rooms) {
    const ev = evaluateRoom(r, true, northAngle);
    v += ev.status === 'ideal' ? 100 : ev.status === 'acceptable' ? 76 : 32;
    const ec = evaluateRoom(r, false, northAngle);
    c += ec.status === 'ideal' ? 100 : ec.status === 'acceptable' ? 82 : 42;
  }
  return {
    vastuScore: Math.round(v / rooms.length),
    climateScore: Math.round(c / rooms.length),
  };
}

export function makeMatrixKey(a: string, b: string) {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export interface SiteComplianceNote {
  level: 'ok' | 'warn';
  text: string;
}

export function checkSiteCompliance(site: SiteConfig): SiteComplianceNote[] {
  const notes: SiteComplianceNote[] = [];
  if (site.plotWidthM <= 0 || site.plotLengthM <= 0) {
    return [{ level: 'warn', text: 'Enter Plot Width and Plot Length to calculate site area, cents, and setbacks.' }];
  }
  const plotArea = site.plotWidthM * site.plotLengthM;
  const maxBuildW = Math.max(0, site.plotWidthM - site.setbacks.left - site.setbacks.right);
  const maxBuildL = Math.max(0, site.plotLengthM - site.setbacks.front - site.setbacks.rear);

  if (site.houseWidthM > maxBuildW + 0.01) {
    notes.push({ level: 'warn', text: `House width (${site.houseWidthM}m) exceeds buildable width (${maxBuildW.toFixed(2)}m) after side setbacks.` });
  }
  if (site.houseLengthM > maxBuildL + 0.01) {
    notes.push({ level: 'warn', text: `House length (${site.houseLengthM}m) exceeds buildable depth (${maxBuildL.toFixed(2)}m) after front/rear setbacks.` });
  }
  if (site.setbacks.front > 0 && site.setbacks.front < 3.0) {
    notes.push({ level: 'warn', text: `Front setback ${site.setbacks.front.toFixed(1)}m is below typical 3.0m road clearance (check local rules).` });
  }
  if (site.houseWidthM > 0 && site.houseLengthM > 0) {
    const cov = ((site.houseWidthM * site.houseLengthM) / plotArea) * 100;
    if (cov > 65) {
      notes.push({ level: 'warn', text: `Ground coverage ${cov.toFixed(1)}% exceeds typical 65% residential limit.` });
    } else {
      notes.push({ level: 'ok', text: `Ground coverage ${cov.toFixed(1)}% fits cleanly inside buildable envelope (${maxBuildW.toFixed(1)}m × ${maxBuildL.toFixed(1)}m).` });
    }
  }
  return notes;
}
