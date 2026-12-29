import { PlanRoomZone, SiteConfig, StaircaseItem, StaircaseType } from '../types/architecture';
import { getSectorFromNormalized, normalizeDeg } from './vastuEngine';

export interface StairTypeMeta {
  type: StaircaseType;
  name: string;
  short: string;
  group: 'Residential' | 'Compact' | 'Grand / Custom';
  desc: string;
  defaultFlightW: number;
  defaultWellGap: number;
  defaultTreadMm: number;
  defaultRiserMm: number;
}

export const STAIRCASE_CATALOG: StairTypeMeta[] = [
  {
    type: 'dogleg',
    name: 'Dog-Legged (Half-Turn 180°)',
    short: 'Dog-Leg',
    group: 'Residential',
    desc: '2 parallel flights with half-landing — best Kerala & Indian residential standard.',
    defaultFlightW: 1.05,
    defaultWellGap: 0.15,
    defaultTreadMm: 260,
    defaultRiserMm: 175,
  },
  {
    type: 'l_shaped',
    name: 'L-Shaped (Quarter-Turn 90°)',
    short: 'L-Shape 90°',
    group: 'Residential',
    desc: '90° turn with square quarter-landing — ideal for living/dining corners.',
    defaultFlightW: 1.05,
    defaultWellGap: 0.12,
    defaultTreadMm: 260,
    defaultRiserMm: 175,
  },
  {
    type: 'open_well',
    name: 'U-Shaped Open-Well (3-Flight)',
    short: 'Open-Well',
    group: 'Residential',
    desc: '3-flight U-stair with central open shaft for skylight, chandelier, or future lift.',
    defaultFlightW: 1.0,
    defaultWellGap: 0.9,
    defaultTreadMm: 260,
    defaultRiserMm: 175,
  },
  {
    type: 'straight',
    name: 'Straight Single Flight',
    short: 'Straight',
    group: 'Residential',
    desc: 'Linear single run — sleek modern minimalism along a feature wall.',
    defaultFlightW: 1.0,
    defaultWellGap: 0.0,
    defaultTreadMm: 260,
    defaultRiserMm: 175,
  },
  {
    type: 'winder_l',
    name: 'L-Winder (90° Compact)',
    short: 'L-Winder',
    group: 'Compact',
    desc: '90° turn with 3 pie-shaped winders — saves ~1.0m length in compact plots.',
    defaultFlightW: 0.95,
    defaultWellGap: 0.1,
    defaultTreadMm: 255,
    defaultRiserMm: 175,
  },
  {
    type: 'winder_u',
    name: 'U-Winder (180° Ultra-Compact)',
    short: 'U-Winder',
    group: 'Compact',
    desc: '180° turn using 6 radiating winders — maximum space efficiency for 800–1200 sf homes.',
    defaultFlightW: 0.95,
    defaultWellGap: 0.12,
    defaultTreadMm: 255,
    defaultRiserMm: 175,
  },
  {
    type: 'spiral',
    name: 'Circular Spiral Stair',
    short: 'Spiral',
    group: 'Compact',
    desc: 'Central structural column with radiating steps — terrace, mezzanine, or secondary access.',
    defaultFlightW: 0.78,
    defaultWellGap: 0.24,
    defaultTreadMm: 240,
    defaultRiserMm: 180,
  },
  {
    type: 'curved',
    name: 'Curved / Sweeping Arch',
    short: 'Curved',
    group: 'Grand / Custom',
    desc: 'Architectural sweeping semi-circular arc stair for double-height foyers.',
    defaultFlightW: 1.15,
    defaultWellGap: 1.2,
    defaultTreadMm: 280,
    defaultRiserMm: 165,
  },
  {
    type: 'bifurcated',
    name: 'Bifurcated / Imperial Grand',
    short: 'Bifurcated',
    group: 'Grand / Custom',
    desc: 'Wide central lower flight splitting symmetrically at landing into two upper wings.',
    defaultFlightW: 1.0,
    defaultWellGap: 0.2,
    defaultTreadMm: 280,
    defaultRiserMm: 165,
  },
  {
    type: 'plinth_steps',
    name: 'Exterior / Plinth Entry Steps',
    short: 'Plinth Steps',
    group: 'Grand / Custom',
    desc: 'Front veranda / sit-out plinth transition steps (2 to 8 wide risers).',
    defaultFlightW: 1.8,
    defaultWellGap: 0.0,
    defaultTreadMm: 300,
    defaultRiserMm: 150,
  },
];

export interface TreadPoly {
  num: number;
  pts: [number, number][]; // local coordinates in meters (centered at 0,0)
  cx: number;
  cy: number;
  isWinder?: boolean;
  isLandingStep?: boolean;
  aboveCut: boolean;
}

export interface LandingPoly {
  pts: [number, number][];
  cx: number;
  cy: number;
  levelM: number;
  label: string;
}

export interface StaircaseGeometry {
  totalRisers: number;
  actualRiserMm: number;
  totalTreads: number;
  treadMm: number;
  flight1Count: number;
  flight2Count: number;
  midFlightCount: number;
  landingStepCount: number;
  landingDepthM: number;
  blondelMm: number;
  blondelStatus: 'ideal' | 'acceptable' | 'warn';
  pitchDeg: number;
  pitchStatus: 'ideal' | 'acceptable' | 'warn';
  headroomM: number;
  headroomOk: boolean;
  footprintW: number;
  footprintH: number;
  footprintSqFt: number;
  cutStepNum: number;
  treads: TreadPoly[];
  landings: LandingPoly[];
  walkLine: [number, number][];
  handrails: [number, number][][];
  cutLine: [number, number, number, number] | null;
  outerPath?: string;
  spiralCenter?: { rInner: number; rOuter: number };
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const rectPts = (x: number, y: number, w: number, h: number): [number, number][] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

export function createStaircaseFromCatalog(
  type: StaircaseType,
  xM: number,
  yM: number,
  roomId?: string,
  overrides?: Partial<StaircaseItem>
): StaircaseItem {
  const meta = STAIRCASE_CATALOG.find((m) => m.type === type) || STAIRCASE_CATALOG[0];
  return {
    id: `st-${type}-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    label: meta.short,
    type,
    roomId,
    xM: r2(xM),
    yM: r2(yM),
    rotationDeg: 0,
    turnDirection: 'CW',
    floorHeightM: type === 'plinth_steps' ? 0.6 : 3.15,
    riserMm: meta.defaultRiserMm,
    treadMm: meta.defaultTreadMm,
    flightWidthM: meta.defaultFlightW,
    flight2WidthM: undefined,
    wellGapM: meta.defaultWellGap,
    firstFlightRatio: 0.5,
    midLandingM: 0,
    useManualSteps: false,
    flight1Steps: type === 'plinth_steps' ? 4 : type === 'straight' ? 17 : 8,
    flight2Steps: type === 'plinth_steps' || type === 'straight' ? 0 : 8,
    flight3Steps: type === 'open_well' ? 3 : 0,
    landingWidthM: meta.defaultFlightW,
    landingSteps: 0,
    showCutLine: type !== 'plinth_steps',
    showStepNumbers: true,
    showHandrail: true,
    mode: 'up',
    locked: false,
    ...overrides,
  };
}

/**
 * Core Parametric Staircase Geometry Compiler (v9 Detailed Manual Edition):
 * Supports exact user-specified Flight 1 steps, Flight 2 steps, Mid-Flight steps,
 * independent Landing Width/Depth, and Steps ON the Landing (0 = flat, 1 = split riser,
 * 2..4 = stepped / diagonal winder landing!).
 */
export function computeStaircaseGeometry(stair: StaircaseItem): StaircaseGeometry {
  const H = Math.max(0.3, stair.floorHeightM || 3.15);
  const targetR = Math.max(120, Math.min(210, stair.riserMm || 175));
  const Tmm = Math.max(200, Math.min(350, stair.treadMm || 260));
  const T = Tmm / 1000;
  const fw1 = Math.max(0.65, Math.min(2.6, stair.flightWidthM || 1.05));
  const fw2 = Math.max(0.65, Math.min(2.6, stair.flight2WidthM || fw1));
  const gap = Math.max(0, Math.min(2.4, stair.wellGapM ?? 0.15));
  const landW = Math.max(0.75, Math.min(2.8, stair.landingWidthM ?? Math.max(fw1, fw2, 1.0)));
  const landStepsRaw = Math.max(0, Math.min(4, Math.round(stair.landingSteps ?? 0)));
  const ratio = Math.max(0.3, Math.min(0.7, stair.firstFlightRatio || 0.5));

  // Auto riser count from floor height & target riser
  const autoRisers =
    stair.type === 'plinth_steps'
      ? Math.max(2, Math.min(10, Math.round((H * 1000) / targetR)))
      : Math.max(8, Math.min(32, Math.round((H * 1000) / targetR)));
  const autoTreads = stair.type === 'plinth_steps' ? autoRisers : Math.max(autoRisers - 1, 1);

  const manual = Boolean(stair.useManualSteps);

  // Determine exact flight step counts BEFORE computing actual riser height so actualRiserMm matches user's exact steps!
  let n1 = 0;
  let n2 = 0;
  let nMid = 0;
  let nLand = 0;

  if (stair.type === 'plinth_steps') {
    n1 = manual && stair.flight1Steps ? Math.max(1, Math.min(12, Math.round(stair.flight1Steps))) : autoTreads;
  } else if (stair.type === 'straight') {
    const hasMid = (stair.midLandingM || 0) >= 0.65;
    if (manual) {
      n1 = Math.max(1, Math.min(26, Math.round(stair.flight1Steps ?? autoTreads)));
      n2 = hasMid ? Math.max(0, Math.min(24, Math.round(stair.flight2Steps ?? 0))) : 0;
      nLand = hasMid ? Math.min(2, landStepsRaw) : 0;
    } else {
      nLand = hasMid ? Math.min(2, landStepsRaw) : 0;
      const rem = Math.max(2, autoTreads - nLand);
      n1 = hasMid ? Math.max(2, Math.round(rem * ratio)) : autoTreads;
      n2 = hasMid ? Math.max(1, rem - n1) : 0;
    }
  } else if (stair.type === 'dogleg') {
    nLand = landStepsRaw; // 0 = flat, 1 = split riser, 2 = 2-riser stepped, 3..4 = winders
    if (manual) {
      n1 = Math.max(1, Math.min(20, Math.round(stair.flight1Steps ?? 8)));
      n2 = Math.max(1, Math.min(20, Math.round(stair.flight2Steps ?? 8)));
    } else {
      const rem = Math.max(4, autoTreads - nLand);
      n1 = Math.max(2, Math.round(rem * ratio));
      n2 = Math.max(2, rem - n1);
    }
  } else if (stair.type === 'l_shaped') {
    nLand = Math.min(3, landStepsRaw); // 0 = flat, 1 = diagonal split (2 halves = +1 riser), 2 = 3 winders, 3 = 4 winders
    if (manual) {
      n1 = Math.max(1, Math.min(20, Math.round(stair.flight1Steps ?? 8)));
      n2 = Math.max(1, Math.min(20, Math.round(stair.flight2Steps ?? 8)));
    } else {
      const rem = Math.max(4, autoTreads - nLand);
      n1 = Math.max(2, Math.round(rem * ratio));
      n2 = Math.max(2, rem - n1);
    }
  } else if (stair.type === 'open_well') {
    const well = Math.max(0.55, gap);
    nLand = Math.min(2, landStepsRaw); // applies split step across landings if > 0
    if (manual) {
      n1 = Math.max(1, Math.min(18, Math.round(stair.flight1Steps ?? 6)));
      nMid = Math.max(1, Math.min(12, Math.round(stair.flight3Steps ?? Math.max(2, Math.floor(well / T)))));
      n2 = Math.max(1, Math.min(18, Math.round(stair.flight2Steps ?? 6)));
    } else {
      nMid = Math.max(2, Math.floor(well / T));
      const rem = Math.max(4, autoTreads - nMid - nLand);
      n1 = Math.max(2, Math.round(rem * ratio));
      n2 = Math.max(2, rem - n1);
    }
  } else if (stair.type === 'winder_l') {
    nLand = Math.max(2, Math.min(4, landStepsRaw || 3));
    if (manual) {
      n1 = Math.max(1, Math.min(18, Math.round(stair.flight1Steps ?? 7)));
      n2 = Math.max(1, Math.min(18, Math.round(stair.flight2Steps ?? 7)));
    } else {
      const rem = Math.max(4, autoTreads - nLand);
      n1 = Math.max(2, Math.round(rem * ratio));
      n2 = Math.max(2, rem - n1);
    }
  } else if (stair.type === 'winder_u') {
    nLand = Math.max(4, Math.min(6, landStepsRaw >= 4 ? landStepsRaw : 6));
    if (manual) {
      n1 = Math.max(1, Math.min(18, Math.round(stair.flight1Steps ?? 6)));
      n2 = Math.max(1, Math.min(18, Math.round(stair.flight2Steps ?? 6)));
    } else {
      const rem = Math.max(4, autoTreads - nLand);
      n1 = Math.max(2, Math.round(rem * ratio));
      n2 = Math.max(2, rem - n1);
    }
  } else if (stair.type === 'spiral' || stair.type === 'curved') {
    n1 = manual && stair.flight1Steps ? Math.max(6, Math.min(26, Math.round(stair.flight1Steps))) : autoTreads;
  } else if (stair.type === 'bifurcated') {
    nLand = Math.min(2, landStepsRaw);
    if (manual) {
      n1 = Math.max(2, Math.min(18, Math.round(stair.flight1Steps ?? 9)));
      n2 = Math.max(2, Math.min(16, Math.round(stair.flight2Steps ?? 8)));
    } else {
      const rem = Math.max(6, autoTreads - nLand);
      n1 = Math.max(3, Math.round(rem * ratio));
      n2 = Math.max(3, rem - n1);
    }
  }

  const totalTreads = Math.max(1, n1 + n2 + nMid + nLand);
  const totalRisers = stair.type === 'plinth_steps' ? totalTreads : totalTreads + 1;
  const actualRiserMm = (H * 1000) / totalRisers;

  const blondelMm = Math.round(2 * actualRiserMm + Tmm);
  const blondelStatus: 'ideal' | 'acceptable' | 'warn' =
    blondelMm >= 600 && blondelMm <= 640 ? 'ideal' : blondelMm >= 570 && blondelMm <= 660 ? 'acceptable' : 'warn';

  const pitchDeg = Number(((Math.atan2(actualRiserMm, Tmm) * 180) / Math.PI).toFixed(1));
  const pitchStatus: 'ideal' | 'acceptable' | 'warn' =
    stair.type === 'plinth_steps'
      ? 'ideal'
      : pitchDeg >= 27 && pitchDeg <= 37
      ? 'ideal'
      : pitchDeg >= 24 && pitchDeg <= 41
      ? 'acceptable'
      : 'warn';

  const isDownView = stair.mode === 'down';
  // On Ground Floor (UP), cut at ~1.5m height so upper flights above cut plane are dashed.
  // On First / Upper Floor (DOWN — automatic reverse view from top landing), ALL descending treads are below eye level and fully visible!
  const cutStepNum =
    !isDownView && stair.showCutLine && stair.type !== 'plinth_steps'
      ? Math.max(3, Math.min(totalTreads - 2, Math.round(1500 / actualRiserMm)))
      : 999;

  const slabDropM = 0.28;
  const headroomM =
    stair.type === 'plinth_steps'
      ? 3.0
      : stair.type === 'spiral'
      ? Number(Math.max(1.85, H * 0.72 - 0.18).toFixed(2))
      : Number(Math.max(1.9, H - slabDropM - (actualRiserMm / 1000) * 3.2).toFixed(2));
  const headroomOk = headroomM >= 2.1;

  const treads: TreadPoly[] = [];
  const landings: LandingPoly[] = [];
  let walkLine: [number, number][] = [];
  const handrails: [number, number][][] = [];
  let cutLine: [number, number, number, number] | null = null;
  let footprintW = 2.2;
  let footprintH = 3.0;
  let spiralCenter: { rInner: number; rOuter: number } | undefined;

  if (stair.type === 'plinth_steps') {
    const W = fw1;
    const D = n1 * T;
    footprintW = W;
    footprintH = D;
    for (let i = 0; i < n1; i++) {
      const y = D - (i + 1) * T;
      treads.push({ num: i + 1, pts: rectPts(0, y, W, T), cx: W / 2, cy: y + T / 2, aboveCut: false });
    }
    walkLine = [
      [W / 2, D - T * 0.3],
      [W / 2, T * 0.3],
    ];
    handrails.push(
      [
        [0.04, D],
        [0.04, 0],
      ],
      [
        [W - 0.04, D],
        [W - 0.04, 0],
      ]
    );
  } else if (stair.type === 'straight') {
    const hasMid = (stair.midLandingM || 0) >= 0.65;
    const midL = hasMid ? Math.max(0.65, stair.midLandingM) : 0;
    const L = (n1 + n2) * T + midL;
    footprintW = L;
    footprintH = fw1;

    let stepNo = 1;
    for (let i = 0; i < n1; i++) {
      const x = i * T;
      treads.push({ num: stepNo, pts: rectPts(x, 0, T, fw1), cx: x + T / 2, cy: fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    if (hasMid) {
      const lx = n1 * T;
      if (nLand === 0) {
        landings.push({
          pts: rectPts(lx, 0, midL, fw1),
          cx: lx + midL / 2,
          cy: fw1 / 2,
          levelM: r2((n1 * actualRiserMm) / 1000),
          label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
        });
      } else {
        // Split mid-landing into (nLand + 1) stepped sections!
        const segW = midL / (nLand + 1);
        for (let k = 0; k <= nLand; k++) {
          const sx = lx + k * segW;
          if (k === 0) {
            landings.push({
              pts: rectPts(sx, 0, segW, fw1),
              cx: sx + segW / 2,
              cy: fw1 / 2,
              levelM: r2((n1 * actualRiserMm) / 1000),
              label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
            });
          } else {
            treads.push({
              num: stepNo,
              pts: rectPts(sx, 0, segW, fw1),
              cx: sx + segW / 2,
              cy: fw1 / 2,
              isLandingStep: true,
              aboveCut: stepNo > cutStepNum,
            });
            stepNo++;
          }
        }
      }
      for (let j = 0; j < n2; j++) {
        const x = lx + midL + j * T;
        treads.push({ num: stepNo, pts: rectPts(x, 0, T, fw1), cx: x + T / 2, cy: fw1 / 2, aboveCut: stepNo > cutStepNum });
        stepNo++;
      }
    }
    walkLine = [
      [T * 0.35, fw1 / 2],
      [L - T * 0.35, fw1 / 2],
    ];
    handrails.push(
      [
        [0, 0.05],
        [L, 0.05],
      ],
      [
        [0, fw1 - 0.05],
        [L, fw1 - 0.05],
      ]
    );
    if (stair.showCutLine && cutStepNum < totalTreads) {
      const cx = Math.min(L - 0.2, (cutStepNum - 0.5) * T + (hasMid && cutStepNum > n1 ? midL : 0));
      cutLine = [cx - 0.14, -0.06, cx + 0.14, fw1 + 0.06];
    }
  } else if (stair.type === 'dogleg') {
    const runMax = Math.max(n1, n2) * T;
    const W = runMax + landW;
    const Hbox = fw1 + fw2 + gap;
    footprintW = W;
    footprintH = Hbox;

    const y1 = fw2 + gap;
    const f1StartX = runMax - n1 * T;
    let stepNo = 1;

    // Flight 1 (Bottom: climbs left -> right)
    for (let i = 0; i < n1; i++) {
      const x = f1StartX + i * T;
      treads.push({ num: stepNo, pts: rectPts(x, y1, T, fw1), cx: x + T / 2, cy: y1 + fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    // Half-Landing on Right (with optional 0..4 Landing Steps!)
    if (nLand === 0) {
      landings.push({
        pts: rectPts(runMax, 0, landW, Hbox),
        cx: runMax + landW / 2,
        cy: Hbox / 2,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
      });
    } else if (nLand === 1) {
      // Split-Level Half-Landing (1 riser dividing bottom half & top half of landing!)
      const midY = fw2 + gap / 2;
      landings.push({
        pts: rectPts(runMax, midY, landW, Hbox - midY),
        cx: runMax + landW / 2,
        cy: midY + (Hbox - midY) / 2,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: `L1 +${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
      });
      treads.push({
        num: stepNo,
        pts: rectPts(runMax, 0, landW, midY),
        cx: runMax + landW / 2,
        cy: midY / 2,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    } else if (nLand === 2) {
      // 3-part Stepped Landing (2 risers across the landing!)
      const hSeg = Hbox / 3;
      landings.push({
        pts: rectPts(runMax, Hbox - hSeg, landW, hSeg),
        cx: runMax + landW / 2,
        cy: Hbox - hSeg / 2,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
      });
      treads.push({
        num: stepNo,
        pts: rectPts(runMax, hSeg, landW, hSeg),
        cx: runMax + landW / 2,
        cy: hSeg * 1.5,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
      treads.push({
        num: stepNo,
        pts: rectPts(runMax, 0, landW, hSeg),
        cx: runMax + landW / 2,
        cy: hSeg * 0.5,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    } else {
      // 3 or 4 Diagonal Winder Steps radiating across the half-landing!
      const px = runMax;
      const py = fw2 + gap / 2;
      const perimeterPts: [number, number][] =
        nLand === 3
          ? [
              [px, Hbox],
              [W, Hbox],
              [W, py],
              [W, 0],
              [px, 0],
            ]
          : [
              [px, Hbox],
              [px + landW * 0.65, Hbox],
              [W, Hbox * 0.72],
              [W, Hbox * 0.28],
              [px + landW * 0.65, 0],
              [px, 0],
            ];
      // First wedge acts as entry landing pad, remaining `nLand` wedges are numbered steps
      for (let k = 0; k < perimeterPts.length - 1; k++) {
        const pA = perimeterPts[k];
        const pB = perimeterPts[k + 1];
        const poly: [number, number][] = [[px, py], pA, pB];
        const cx = (px + pA[0] + pB[0]) / 3;
        const cy = (py + pA[1] + pB[1]) / 3;
        if (k === 0) {
          landings.push({
            pts: poly,
            cx,
            cy,
            levelM: r2((n1 * actualRiserMm) / 1000),
            label: '',
          });
        } else {
          treads.push({
            num: stepNo,
            pts: poly,
            cx,
            cy,
            isWinder: true,
            isLandingStep: true,
            aboveCut: stepNo > cutStepNum,
          });
          stepNo++;
        }
      }
    }

    // Flight 2 (Top: climbs right -> left)
    for (let j = 0; j < n2; j++) {
      const x = runMax - (j + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(x, 0, T, fw2), cx: x + T / 2, cy: fw2 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    walkLine = [
      [f1StartX + T * 0.4, y1 + fw1 / 2],
      [runMax + landW * 0.5, y1 + fw1 / 2],
      [runMax + landW * 0.5, fw2 / 2],
      [runMax - n2 * T + T * 0.4, fw2 / 2],
    ];
    handrails.push(
      [
        [f1StartX, y1 + 0.04],
        [runMax, y1 + 0.04],
        [runMax, fw2 - 0.04],
        [runMax - n2 * T, fw2 - 0.04],
      ],
      [
        [f1StartX, Hbox - 0.04],
        [W - 0.04, Hbox - 0.04],
        [W - 0.04, 0.04],
        [runMax - n2 * T, 0.04],
      ]
    );
    if (stair.showCutLine) {
      const cx = f1StartX + Math.min(n1 - 0.4, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cx - 0.14, y1 - 0.06, cx + 0.14, Hbox + 0.06];
    }
  } else if (stair.type === 'l_shaped') {
    const landX = Math.max(fw2, landW);
    const landY = Math.max(fw1, landW);
    const W = n1 * T + landX;
    const Hbox = n2 * T + landY;
    footprintW = W;
    footprintH = Hbox;

    const y1 = Hbox - fw1;
    const x2 = W - fw2;
    const lx0 = n1 * T;
    const ly0 = Hbox - landY;
    let stepNo = 1;

    // Flight 1 (Bottom -> Right)
    for (let i = 0; i < n1; i++) {
      const x = i * T;
      treads.push({ num: stepNo, pts: rectPts(x, y1, T, fw1), cx: x + T / 2, cy: y1 + fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    // Corner Quarter-Landing (with optional 0..3 Landing Steps / Winders!)
    if (nLand === 0) {
      landings.push({
        pts: rectPts(lx0, ly0, landX, landY),
        cx: lx0 + landX / 2,
        cy: ly0 + landY / 2,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
      });
    } else if (nLand === 1) {
      // Diagonal split landing (1 riser across diagonal!)
      const pPivot: [number, number] = [lx0, ly0];
      const pBL: [number, number] = [lx0, Hbox];
      const pBR: [number, number] = [W, Hbox];
      const pTR: [number, number] = [W, ly0];
      landings.push({
        pts: [pPivot, pBL, pBR],
        cx: (lx0 + lx0 + W) / 3,
        cy: (ly0 + Hbox + Hbox) / 3,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: '',
      });
      treads.push({
        num: stepNo,
        pts: [pPivot, pBR, pTR],
        cx: (lx0 + W + W) / 3,
        cy: (ly0 + Hbox + ly0) / 3,
        isWinder: true,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    } else {
      // 2 or 3 corner winders on the quarter landing
      const pPivot: [number, number] = [lx0, ly0];
      const bPts: [number, number][] =
        nLand === 2
          ? [
              [lx0, Hbox],
              [lx0 + landX * 0.58, Hbox],
              [W, ly0 + landY * 0.42],
              [W, ly0],
            ]
          : [
              [lx0, Hbox],
              [lx0 + landX * 0.45, Hbox],
              [W, Hbox],
              [W, ly0 + landY * 0.55],
              [W, ly0],
            ];
      for (let k = 0; k < bPts.length - 1; k++) {
        const poly: [number, number][] =
          nLand === 2 && k === 1
            ? [pPivot, bPts[k], [W, Hbox], bPts[k + 1]]
            : [pPivot, bPts[k], bPts[k + 1]];
        const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
        const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
        if (k === 0) {
          landings.push({ pts: poly, cx, cy, levelM: r2((n1 * actualRiserMm) / 1000), label: '' });
        } else {
          treads.push({ num: stepNo, pts: poly, cx, cy, isWinder: true, isLandingStep: true, aboveCut: stepNo > cutStepNum });
          stepNo++;
        }
      }
    }

    // Flight 2 (Right going UP)
    for (let j = 0; j < n2; j++) {
      const y = ly0 - (j + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(x2, y, fw2, T), cx: x2 + fw2 / 2, cy: y + T / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    walkLine = [
      [T * 0.4, y1 + fw1 / 2],
      [lx0 + landX / 2, y1 + fw1 / 2],
      [x2 + fw2 / 2, T * 0.4],
    ];
    handrails.push(
      [
        [0, y1 + 0.04],
        [x2 + 0.04, y1 + 0.04],
        [x2 + 0.04, 0],
      ],
      [
        [0, Hbox - 0.04],
        [W - 0.04, Hbox - 0.04],
        [W - 0.04, 0],
      ]
    );
    if (stair.showCutLine) {
      const cx = Math.min(n1 - 0.5, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cx - 0.14, y1 - 0.06, cx + 0.14, Hbox + 0.06];
    }
  } else if (stair.type === 'open_well') {
    const runSide = Math.max(n1, n2) * T;
    const lw = Math.max(fw1, landW);
    const W = runSide + lw;
    const Hbox = fw1 + fw2 + nMid * T;
    footprintW = W;
    footprintH = Hbox;

    const yBot = Hbox - fw1;
    const f1StartX = runSide - n1 * T;
    let stepNo = 1;

    // Flight 1 (Bottom -> Right)
    for (let i = 0; i < n1; i++) {
      const x = f1StartX + i * T;
      treads.push({ num: stepNo, pts: rectPts(x, yBot, T, fw1), cx: x + T / 2, cy: yBot + fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    // Landing 1 (Bottom-Right; diagonal split if nLand >= 1)
    if (nLand >= 1) {
      landings.push({
        pts: [
          [runSide, yBot],
          [runSide, Hbox],
          [W, Hbox],
        ],
        cx: runSide + lw * 0.35,
        cy: yBot + fw1 * 0.68,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: '',
      });
      treads.push({
        num: stepNo,
        pts: [
          [runSide, yBot],
          [W, Hbox],
          [W, yBot],
        ],
        cx: runSide + lw * 0.68,
        cy: yBot + fw1 * 0.35,
        isWinder: true,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    } else {
      landings.push({
        pts: rectPts(runSide, yBot, lw, fw1),
        cx: runSide + lw / 2,
        cy: yBot + fw1 / 2,
        levelM: r2((n1 * actualRiserMm) / 1000),
        label: `L1 +${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
      });
    }

    // Middle Flight (Right side climbing UP)
    for (let k = 0; k < nMid; k++) {
      const y = yBot - (k + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(runSide, y, lw, T), cx: runSide + lw / 2, cy: y + T / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    // Landing 2 (Top-Right; diagonal split if nLand >= 2)
    if (nLand >= 2) {
      landings.push({
        pts: [
          [runSide, fw2],
          [W, fw2],
          [W, 0],
        ],
        cx: runSide + lw * 0.68,
        cy: fw2 * 0.65,
        levelM: r2(((stepNo - 1) * actualRiserMm) / 1000),
        label: '',
      });
      treads.push({
        num: stepNo,
        pts: [
          [runSide, fw2],
          [W, 0],
          [runSide, 0],
        ],
        cx: runSide + lw * 0.35,
        cy: fw2 * 0.35,
        isWinder: true,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    } else {
      landings.push({
        pts: rectPts(runSide, 0, lw, fw2),
        cx: runSide + lw / 2,
        cy: fw2 / 2,
        levelM: r2(((stepNo - 1) * actualRiserMm) / 1000),
        label: `L2 +${(((stepNo - 1) * actualRiserMm) / 1000).toFixed(2)}m`,
      });
    }

    // Flight 2 / Top Flight (Top climbing Left)
    for (let j = 0; j < n2; j++) {
      const x = runSide - (j + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(x, 0, T, fw2), cx: x + T / 2, cy: fw2 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    walkLine = [
      [f1StartX + T * 0.4, yBot + fw1 / 2],
      [runSide + lw / 2, yBot + fw1 / 2],
      [runSide + lw / 2, fw2 / 2],
      [runSide - n2 * T + T * 0.4, fw2 / 2],
    ];
    handrails.push(
      [
        [f1StartX, yBot + 0.04],
        [runSide + 0.04, yBot + 0.04],
        [runSide + 0.04, fw2 - 0.04],
        [runSide - n2 * T, fw2 - 0.04],
      ],
      [
        [f1StartX, Hbox - 0.04],
        [W - 0.04, Hbox - 0.04],
        [W - 0.04, 0.04],
        [runSide - n2 * T, 0.04],
      ]
    );
    if (stair.showCutLine) {
      const cx = f1StartX + Math.min(n1 - 0.4, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cx - 0.14, yBot - 0.06, cx + 0.14, Hbox + 0.06];
    }
  } else if (stair.type === 'winder_l') {
    const lw = Math.max(fw2, landW);
    const W = n1 * T + lw;
    const Hbox = n2 * T + Math.max(fw1, landW);
    footprintW = W;
    footprintH = Hbox;

    const y1 = Hbox - fw1;
    const xCorner = n1 * T;
    let stepNo = 1;
    for (let i = 0; i < n1; i++) {
      const x = i * T;
      treads.push({ num: stepNo, pts: rectPts(x, y1, T, fw1), cx: x + T / 2, cy: y1 + fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    const pPivot: [number, number] = [xCorner, y1];
    const wPolys: [number, number][][] =
      nLand === 2
        ? [
            [pPivot, [xCorner, Hbox], [W, Hbox]],
            [pPivot, [W, Hbox], [W, y1]],
          ]
        : nLand === 4
        ? [
            [pPivot, [xCorner, Hbox], [xCorner + lw * 0.48, Hbox]],
            [pPivot, [xCorner + lw * 0.48, Hbox], [W, Hbox]],
            [pPivot, [W, Hbox], [W, y1 + fw1 * 0.52]],
            [pPivot, [W, y1 + fw1 * 0.52], [W, y1]],
          ]
        : [
            [pPivot, [xCorner, Hbox], [xCorner + lw * 0.58, Hbox]],
            [pPivot, [xCorner + lw * 0.58, Hbox], [W, Hbox], [W, y1 + fw1 * 0.42]],
            [pPivot, [W, y1 + fw1 * 0.42], [W, y1]],
          ];
    wPolys.forEach((poly) => {
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
      const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      treads.push({ num: stepNo, pts: poly, cx, cy, isWinder: true, isLandingStep: true, aboveCut: stepNo > cutStepNum });
      stepNo++;
    });

    for (let j = 0; j < n2; j++) {
      const y = y1 - (j + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(W - fw2, y, fw2, T), cx: W - fw2 / 2, cy: y + T / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    walkLine = [
      [T * 0.4, y1 + fw1 / 2],
      [xCorner + lw * 0.48, y1 + fw1 * 0.52],
      [W - fw2 / 2, T * 0.4],
    ];
    handrails.push(
      [
        [0, y1 + 0.04],
        [xCorner + 0.04, y1 + 0.04],
        [xCorner + 0.04, 0],
      ],
      [
        [0, Hbox - 0.04],
        [W - 0.04, Hbox - 0.04],
        [W - 0.04, 0],
      ]
    );
    if (stair.showCutLine) {
      const cx = Math.min(n1 - 0.4, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cx - 0.14, y1 - 0.06, cx + 0.14, Hbox + 0.06];
    }
  } else if (stair.type === 'winder_u') {
    const runMax = Math.max(n1, n2) * T;
    const turnW = Math.max(fw1, landW);
    const W = runMax + turnW;
    const Hbox = fw1 + fw2 + gap;
    footprintW = W;
    footprintH = Hbox;

    const y1 = fw2 + gap;
    const f1StartX = runMax - n1 * T;
    let stepNo = 1;
    for (let i = 0; i < n1; i++) {
      const x = f1StartX + i * T;
      treads.push({ num: stepNo, pts: rectPts(x, y1, T, fw1), cx: x + T / 2, cy: y1 + fw1 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    const px = runMax;
    const py = fw2 + gap / 2;
    const boundaryPts: [number, number][] =
      nLand === 4
        ? [
            [px, Hbox],
            [W, Hbox],
            [W, py],
            [W, 0],
            [px, 0],
          ]
        : [
            [px, Hbox],
            [px + turnW * 0.58, Hbox],
            [W, Hbox],
            [W, py],
            [W, 0],
            [px + turnW * 0.58, 0],
            [px, 0],
          ];
    for (let k = 0; k < boundaryPts.length - 1; k++) {
      const pA = boundaryPts[k];
      const pB = boundaryPts[k + 1];
      const poly: [number, number][] = [[px, py], pA, pB];
      treads.push({
        num: stepNo,
        pts: poly,
        cx: (px + pA[0] + pB[0]) / 3,
        cy: (py + pA[1] + pB[1]) / 3,
        isWinder: true,
        isLandingStep: true,
        aboveCut: stepNo > cutStepNum,
      });
      stepNo++;
    }
    for (let j = 0; j < n2; j++) {
      const x = runMax - (j + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(x, 0, T, fw2), cx: x + T / 2, cy: fw2 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }

    walkLine = [
      [f1StartX + T * 0.4, y1 + fw1 / 2],
      [runMax + turnW * 0.5, y1 + fw1 * 0.45],
      [runMax + turnW * 0.5, fw2 * 0.55],
      [runMax - n2 * T + T * 0.4, fw2 / 2],
    ];
    handrails.push([
      [f1StartX, Hbox - 0.04],
      [W - 0.04, Hbox - 0.04],
      [W - 0.04, 0.04],
      [runMax - n2 * T, 0.04],
    ]);
    if (stair.showCutLine) {
      const cx = f1StartX + Math.min(n1 - 0.4, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cx - 0.14, y1 - 0.06, cx + 0.14, Hbox + 0.06];
    }
  } else if (stair.type === 'spiral') {
    const rInner = Math.max(0.09, Math.min(0.35, gap / 2 || 0.12));
    const rOuter = rInner + Math.max(0.65, Math.min(1.25, fw1));
    const dia = rOuter * 2;
    footprintW = dia;
    footprintH = dia;
    spiralCenter = { rInner, rOuter };

    const steps = Math.min(22, Math.max(8, n1));
    const sweepRad = Math.PI * 1.85;
    const dAng = sweepRad / steps;
    const startAng = Math.PI * 0.5;
    const cx0 = rOuter;
    const cy0 = rOuter;

    const wPts: [number, number][] = [];
    const outerRail: [number, number][] = [];
    for (let i = 0; i < steps; i++) {
      const a1 = startAng + i * dAng;
      const a2 = startAng + (i + 1) * dAng;
      const am = (a1 + a2) / 2;
      const poly: [number, number][] = [
        [cx0 + Math.cos(a1) * rInner, cy0 + Math.sin(a1) * rInner],
        [cx0 + Math.cos(a1) * rOuter, cy0 + Math.sin(a1) * rOuter],
        [cx0 + Math.cos(a2) * rOuter, cy0 + Math.sin(a2) * rOuter],
        [cx0 + Math.cos(a2) * rInner, cy0 + Math.sin(a2) * rInner],
      ];
      const rMid = (rInner + rOuter) * 0.55;
      treads.push({
        num: i + 1,
        pts: poly,
        cx: cx0 + Math.cos(am) * rMid,
        cy: cy0 + Math.sin(am) * rMid,
        isWinder: true,
        aboveCut: i + 1 > cutStepNum,
      });
      wPts.push([cx0 + Math.cos(am) * rMid, cy0 + Math.sin(am) * rMid]);
      outerRail.push([cx0 + Math.cos(a1) * (rOuter - 0.04), cy0 + Math.sin(a1) * (rOuter - 0.04)]);
    }
    outerRail.push([cx0 + Math.cos(startAng + sweepRad) * (rOuter - 0.04), cy0 + Math.sin(startAng + sweepRad) * (rOuter - 0.04)]);
    walkLine = wPts;
    handrails.push(outerRail);
    if (stair.showCutLine && cutStepNum < steps) {
      const ca = startAng + (cutStepNum - 0.5) * dAng;
      cutLine = [
        cx0 + Math.cos(ca) * (rInner - 0.05),
        cy0 + Math.sin(ca) * (rInner - 0.05),
        cx0 + Math.cos(ca) * (rOuter + 0.08),
        cy0 + Math.sin(ca) * (rOuter + 0.08),
      ];
    }
  } else if (stair.type === 'curved') {
    const rInner = Math.max(0.65, gap || 1.0);
    const rOuter = rInner + fw1;
    footprintW = rOuter * 2;
    footprintH = rOuter + 0.15;
    const cx0 = rOuter;
    const cy0 = rOuter;
    const dAng = Math.PI / n1;

    const wPts: [number, number][] = [];
    const rIn: [number, number][] = [];
    const rOut: [number, number][] = [];

    for (let i = 0; i < n1; i++) {
      const a1 = Math.PI + i * dAng;
      const a2 = Math.PI + (i + 1) * dAng;
      const am = (a1 + a2) / 2;
      const poly: [number, number][] = [
        [cx0 + Math.cos(a1) * rInner, cy0 + Math.sin(a1) * rInner],
        [cx0 + Math.cos(a1) * rOuter, cy0 + Math.sin(a1) * rOuter],
        [cx0 + Math.cos(a2) * rOuter, cy0 + Math.sin(a2) * rOuter],
        [cx0 + Math.cos(a2) * rInner, cy0 + Math.sin(a2) * rInner],
      ];
      const rMid = (rInner + rOuter) / 2;
      treads.push({
        num: i + 1,
        pts: poly,
        cx: cx0 + Math.cos(am) * rMid,
        cy: cy0 + Math.sin(am) * rMid,
        isWinder: true,
        aboveCut: i + 1 > cutStepNum,
      });
      wPts.push([cx0 + Math.cos(am) * rMid, cy0 + Math.sin(am) * rMid]);
      rIn.push([cx0 + Math.cos(a1) * (rInner + 0.04), cy0 + Math.sin(a1) * (rInner + 0.04)]);
      rOut.push([cx0 + Math.cos(a1) * (rOuter - 0.04), cy0 + Math.sin(a1) * (rOuter - 0.04)]);
    }
    walkLine = wPts;
    handrails.push(rIn, rOut);
    if (stair.showCutLine && cutStepNum < n1) {
      const ca = Math.PI + (cutStepNum - 0.5) * dAng;
      cutLine = [
        cx0 + Math.cos(ca) * (rInner - 0.06),
        cy0 + Math.sin(ca) * (rInner - 0.06),
        cx0 + Math.cos(ca) * (rOuter + 0.06),
        cy0 + Math.sin(ca) * (rOuter + 0.06),
      ];
    }
  } else if (stair.type === 'bifurcated') {
    const wideW = Math.max(1.3, fw1 * 1.4);
    const landD = Math.max(fw2, landW);
    const W = wideW + n2 * T * 2;
    const Hbox = n1 * T + landD;
    footprintW = W;
    footprintH = Hbox;

    const cStartX = n2 * T;
    let stepNo = 1;
    for (let i = 0; i < n1; i++) {
      const y = Hbox - (i + 1) * T;
      treads.push({ num: stepNo, pts: rectPts(cStartX, y, wideW, T), cx: cStartX + wideW / 2, cy: y + T / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    landings.push({
      pts: rectPts(cStartX, 0, wideW, landD),
      cx: cStartX + wideW / 2,
      cy: landD / 2,
      levelM: r2((n1 * actualRiserMm) / 1000),
      label: `+${((n1 * actualRiserMm) / 1000).toFixed(2)}m`,
    });
    for (let j = 0; j < n2; j++) {
      const xl = cStartX - (j + 1) * T;
      const xr = cStartX + wideW + j * T;
      treads.push({ num: stepNo, pts: rectPts(xl, 0, T, fw2), cx: xl + T / 2, cy: fw2 / 2, aboveCut: stepNo > cutStepNum });
      treads.push({ num: stepNo, pts: rectPts(xr, 0, T, fw2), cx: xr + T / 2, cy: fw2 / 2, aboveCut: stepNo > cutStepNum });
      stepNo++;
    }
    walkLine = [
      [W / 2, Hbox - T * 0.4],
      [W / 2, fw2 / 2],
      [W - T * 0.4, fw2 / 2],
    ];
    handrails.push(
      [
        [cStartX + 0.04, Hbox],
        [cStartX + 0.04, fw2],
        [0, fw2],
      ],
      [
        [cStartX + wideW - 0.04, Hbox],
        [cStartX + wideW - 0.04, fw2],
        [W, fw2],
      ]
    );
    if (stair.showCutLine) {
      const cy = Hbox - Math.min(n1 - 0.4, Math.max(2, cutStepNum - 0.5)) * T;
      cutLine = [cStartX - 0.06, cy - 0.14, cStartX + wideW + 0.06, cy + 0.14];
    }
  }

  // Center ALL geometry around (0, 0) and apply CCW flip if needed
  const ox = footprintW / 2;
  const oy = footprintH / 2;
  const flipY = stair.turnDirection === 'CCW' ? -1 : 1;
  const xform = ([x, y]: [number, number]): [number, number] => [r2(x - ox), r2((y - oy) * flipY)];

  const cTreads: TreadPoly[] = treads.map((t) => {
    const pts = t.pts.map(xform);
    const [cx, cy] = xform([t.cx, t.cy]);
    return { ...t, pts, cx, cy };
  });
  const cLandings: LandingPoly[] = landings.map((l) => {
    const pts = l.pts.map(xform);
    const [cx, cy] = xform([l.cx, l.cy]);
    return { ...l, pts, cx, cy };
  });
  const cWalk = walkLine.map(xform);
  const cRails = handrails.map((line) => line.map(xform));
  const cCut: [number, number, number, number] | null =
    !isDownView && cutLine
      ? [...xform([cutLine[0], cutLine[1]]), ...xform([cutLine[2], cutLine[3]])]
      : null;

  return {
    totalRisers,
    actualRiserMm: Number(actualRiserMm.toFixed(1)),
    totalTreads,
    treadMm: Tmm,
    flight1Count: n1,
    flight2Count: n2,
    midFlightCount: nMid,
    landingStepCount: nLand,
    landingDepthM: r2(landW),
    blondelMm,
    blondelStatus,
    pitchDeg,
    pitchStatus,
    headroomM,
    headroomOk,
    footprintW: r2(footprintW),
    footprintH: r2(footprintH),
    footprintSqFt: Math.round(footprintW * footprintH * 10.7639),
    cutStepNum,
    treads: isDownView
      ? cTreads.map((tr) => ({
          ...tr,
          num: Math.max(1, totalTreads - tr.num + 1),
          aboveCut: false,
        }))
      : cTreads,
    landings: isDownView
      ? cLandings.map((ld) => ({
          ...ld,
          label: ld.levelM
            ? `-${Math.max(0.1, r2(H - ld.levelM)).toFixed(2)}m`
            : ld.label,
        }))
      : cLandings,
    walkLine: cWalk,
    handrails: cRails,
    cutLine: cCut,
    spiralCenter,
  };
}

export function fitStaircaseToRoom(stair: StaircaseItem, room: PlanRoomZone): StaircaseItem {
  const clearW = Math.max(1.2, room.wM - 0.24);
  const clearH = Math.max(1.2, room.hM - 0.24);
  const cx = r2(room.xM + room.wM / 2);
  const cy = r2(room.yM + room.hM / 2);

  let next: StaircaseItem = { ...stair, roomId: room.id, xM: cx, yM: cy };
  const g0 = computeStaircaseGeometry(next);

  const fit0 = Math.min(clearW / Math.max(0.5, g0.footprintW), clearH / Math.max(0.5, g0.footprintH));
  const fit90 = Math.min(clearW / Math.max(0.5, g0.footprintH), clearH / Math.max(0.5, g0.footprintW));
  const rot = fit90 > fit0 * 1.05 ? 90 : 0;
  next.rotationDeg = rot;

  const availW = rot === 90 ? clearH : clearW;
  const availH = rot === 90 ? clearW : clearH;

  if (next.type === 'dogleg' || next.type === 'winder_u') {
    const fw = Math.max(0.85, Math.min(1.25, r2((availH - next.wellGapM) / 2)));
    next.flightWidthM = fw;
    next.flight2WidthM = fw;
    next.landingWidthM = Math.max(0.9, Math.min(1.3, fw));
    const g1 = computeStaircaseGeometry(next);
    if (g1.footprintW > availW) {
      const scale = availW / g1.footprintW;
      next.treadMm = Math.max(230, Math.round((next.treadMm * scale) / 5) * 5);
    }
  } else if (next.type === 'spiral') {
    const maxR = Math.min(availW, availH) / 2;
    next.flightWidthM = Math.max(0.65, Math.min(1.1, r2(maxR - next.wellGapM / 2)));
  } else if (next.type === 'straight') {
    next.flightWidthM = Math.max(0.85, Math.min(1.3, r2(availH)));
    const g1 = computeStaircaseGeometry(next);
    if (g1.footprintW > availW) {
      next.treadMm = Math.max(230, Math.round((next.treadMm * (availW / g1.footprintW)) / 5) * 5);
    }
  } else {
    const scale = Math.min(1, availW / Math.max(0.5, g0.footprintW), availH / Math.max(0.5, g0.footprintH));
    if (scale < 0.98) {
      next.flightWidthM = Math.max(0.85, r2(next.flightWidthM * scale));
      next.landingWidthM = Math.max(0.85, r2((next.landingWidthM ?? next.flightWidthM) * scale));
      next.treadMm = Math.max(230, Math.round((next.treadMm * scale) / 5) * 5);
    }
  }

  return next;
}

export function evaluateStaircaseVastu(stair: StaircaseItem, site: SiteConfig): {
  status: 'ideal' | 'acceptable' | 'conflict';
  sector: string;
  note: string;
} {
  const hw = Math.max(4, site.houseWidthM || 10);
  const hl = Math.max(4, site.houseLengthM || 12);
  const nx = Math.min(0.95, Math.max(0.05, stair.xM / hw));
  const ny = Math.min(0.95, Math.max(0.05, stair.yM / hl));
  const sector = getSectorFromNormalized(nx, ny, normalizeDeg(site.northAngle || 0));

  const cwOk = stair.turnDirection === 'CW' || stair.type === 'straight' || stair.type === 'plinth_steps';
  const goodSector = ['SW', 'W', 'S', 'NW'].includes(sector);
  const badSector = sector === 'NE' || sector === 'CENTER';

  if (badSector) {
    return { status: 'conflict', sector, note: `Staircase in ${sector} (avoid NE/Brahmasthan). Shift to SW, W, or S.` };
  }
  if (!cwOk) {
    return { status: 'acceptable', sector, note: `Sector ${sector} is fine, but Vastu prefers Clockwise (CW ↻) ascent.` };
  }
  if (goodSector) {
    return { status: 'ideal', sector, note: `Vastu Ideal: ${sector} heavy thermal zone with Clockwise ascent.` };
  }
  return { status: 'acceptable', sector, note: `Acceptable in ${sector} with Clockwise ascent (SW/W/S ideal).` };
}

export function staircaseToDXFSegments(stair: StaircaseItem): [number, number, number, number][] {
  const geom = computeStaircaseGeometry(stair);
  const rad = ((stair.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const toWorld = ([lx, ly]: [number, number]): [number, number] => [
    stair.xM + lx * cos - ly * sin,
    stair.yM + lx * sin + ly * cos,
  ];

  const segs: [number, number, number, number][] = [];
  const addPoly = (pts: [number, number][]) => {
    for (let i = 0; i < pts.length; i++) {
      const a = toWorld(pts[i]);
      const b = toWorld(pts[(i + 1) % pts.length]);
      segs.push([a[0], a[1], b[0], b[1]]);
    }
  };
  geom.treads.forEach((t) => addPoly(t.pts));
  geom.landings.forEach((l) => addPoly(l.pts));
  for (let i = 0; i < geom.walkLine.length - 1; i++) {
    const a = toWorld(geom.walkLine[i]);
    const b = toWorld(geom.walkLine[i + 1]);
    segs.push([a[0], a[1], b[0], b[1]]);
  }
  if (geom.cutLine) {
    const a = toWorld([geom.cutLine[0], geom.cutLine[1]]);
    const b = toWorld([geom.cutLine[2], geom.cutLine[3]]);
    segs.push([a[0], a[1], b[0], b[1]]);
  }
  return segs;
}
