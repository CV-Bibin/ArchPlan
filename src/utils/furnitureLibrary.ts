import {
  CADFloorPlan,
  FurnitureCategory,
  FurnitureItem,
  FurnitureKind,
  LandscapeTree,
  PlanRoomZone,
  SiteConfig,
  WallSegment,
} from '../types/architecture';

export interface FurnitureCatalogEntry {
  kind: FurnitureKind;
  label: string;
  category: FurnitureCategory;
  defaultW: number;
  defaultD: number;
  zIndex: number;
  hint: string;
}

export const FURNITURE_CATEGORIES: { id: FurnitureCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'living', label: 'Living' },
  { id: 'bedroom', label: 'Bedroom' },
  { id: 'dining', label: 'Dining' },
  { id: 'kitchen', label: 'Kitchen' },
  { id: 'bath', label: 'Bath' },
  { id: 'circulation', label: 'Stairs/Pooja' },
  { id: 'outdoor', label: 'Courtyard' },
  { id: 'vehicles', label: 'Vehicles' },
];

export const FURNITURE_CATALOG: FurnitureCatalogEntry[] = [
  // Living
  { kind: 'sofa_3', label: '3-Seater Sofa', category: 'living', defaultW: 2.0, defaultD: 0.8, zIndex: 12, hint: 'Standard 3-seater couch' },
  { kind: 'sofa_2', label: '2-Seater Sofa', category: 'living', defaultW: 1.5, defaultD: 0.78, zIndex: 12, hint: 'Compact loveseat' },
  { kind: 'l_sofa', label: 'L-Shape Sofa', category: 'living', defaultW: 2.35, defaultD: 1.65, zIndex: 12, hint: 'Corner sectional sofa' },
  { kind: 'armchair', label: 'Accent Chair', category: 'living', defaultW: 0.68, defaultD: 0.68, zIndex: 13, hint: 'Single lounge chair' },
  { kind: 'coffee_table', label: 'Coffee Table', category: 'living', defaultW: 1.15, defaultD: 0.65, zIndex: 14, hint: 'Center teapoy table' },
  { kind: 'tv_unit', label: 'TV Console', category: 'living', defaultW: 1.6, defaultD: 0.35, zIndex: 11, hint: 'Wall media console' },
  { kind: 'rug', label: 'Area Rug', category: 'living', defaultW: 2.4, defaultD: 1.8, zIndex: 2, hint: 'Under-sofa/bed carpet' },

  // Bedroom
  { kind: 'king_bed', label: 'King Bed', category: 'bedroom', defaultW: 1.85, defaultD: 2.0, zIndex: 10, hint: '1850 × 2000mm king' },
  { kind: 'queen_bed', label: 'Queen Bed', category: 'bedroom', defaultW: 1.55, defaultD: 1.95, zIndex: 10, hint: '1550 × 1950mm queen' },
  { kind: 'single_bed', label: 'Single Bed', category: 'bedroom', defaultW: 0.98, defaultD: 1.9, zIndex: 10, hint: 'Twin / kids bed' },
  { kind: 'nightstand', label: 'Side Table', category: 'bedroom', defaultW: 0.42, defaultD: 0.4, zIndex: 12, hint: 'Bedside table + lamp' },
  { kind: 'wardrobe', label: 'Wardrobe', category: 'bedroom', defaultW: 1.8, defaultD: 0.6, zIndex: 10, hint: '600mm deep built-in' },
  { kind: 'study_desk', label: 'Study Desk', category: 'bedroom', defaultW: 1.2, defaultD: 0.6, zIndex: 12, hint: 'Work desk + chair' },

  // Dining
  { kind: 'dining_6', label: '6-Seat Dining', category: 'dining', defaultW: 1.65, defaultD: 1.55, zIndex: 12, hint: 'Table + 6 chairs' },
  { kind: 'dining_4', label: '4-Seat Dining', category: 'dining', defaultW: 1.35, defaultD: 1.35, zIndex: 12, hint: 'Compact 4-seat set' },
  { kind: 'dining_8', label: '8-Seat Dining', category: 'dining', defaultW: 2.1, defaultD: 1.6, zIndex: 12, hint: 'Formal 8-seat set' },
  { kind: 'bar_stool', label: 'Breakfast Stool', category: 'dining', defaultW: 0.36, defaultD: 0.36, zIndex: 15, hint: 'Counter stool' },
  { kind: 'crockery', label: 'Crockery Unit', category: 'dining', defaultW: 1.2, defaultD: 0.4, zIndex: 11, hint: 'Dining sideboard' },

  // Kitchen
  { kind: 'counter_u', label: 'U-Kitchen Counter', category: 'kitchen', defaultW: 3.6, defaultD: 2.7, zIndex: 6, hint: '600mm U-shaped slab' },
  { kind: 'counter_l', label: 'L-Kitchen Counter', category: 'kitchen', defaultW: 2.6, defaultD: 2.0, zIndex: 6, hint: '600mm L-shaped slab' },
  { kind: 'counter_straight', label: 'Straight Counter', category: 'kitchen', defaultW: 2.2, defaultD: 0.6, zIndex: 6, hint: '600mm pantry/utility' },
  { kind: 'hob_4', label: '4-Burner Hob', category: 'kitchen', defaultW: 0.72, defaultD: 0.48, zIndex: 18, hint: 'Built-in cooktop' },
  { kind: 'sink_double', label: 'Kitchen Sink', category: 'kitchen', defaultW: 0.8, defaultD: 0.48, zIndex: 18, hint: 'SS single/double bowl' },
  { kind: 'fridge', label: 'Refrigerator', category: 'kitchen', defaultW: 0.68, defaultD: 0.68, zIndex: 16, hint: 'Fridge footprint' },
  { kind: 'washing_machine', label: 'Washing Machine', category: 'kitchen', defaultW: 0.62, defaultD: 0.62, zIndex: 16, hint: 'Front-load washer' },

  // Bathroom
  { kind: 'wc', label: 'Western WC', category: 'bath', defaultW: 0.42, defaultD: 0.68, zIndex: 14, hint: 'Cistern + bowl' },
  { kind: 'washbasin', label: 'Washbasin', category: 'bath', defaultW: 0.56, defaultD: 0.44, zIndex: 14, hint: 'Vanity basin' },
  { kind: 'shower_zone', label: 'Shower Zone', category: 'bath', defaultW: 0.95, defaultD: 0.95, zIndex: 5, hint: 'Wet shower cubicle' },
  { kind: 'bathtub', label: 'Bathtub', category: 'bath', defaultW: 1.6, defaultD: 0.75, zIndex: 10, hint: 'Standard soaking tub' },

  // Circulation & Spiritual
  { kind: 'stair_dogleg', label: 'Dog-Leg Stair', category: 'circulation', defaultW: 2.8, defaultD: 2.1, zIndex: 8, hint: 'Double flight + landing' },
  { kind: 'stair_straight', label: 'Straight Stair', category: 'circulation', defaultW: 2.9, defaultD: 1.0, zIndex: 8, hint: 'Single straight flight' },
  { kind: 'entry_steps', label: 'Entry Steps', category: 'circulation', defaultW: 2.1, defaultD: 0.75, zIndex: 7, hint: '3-tread plinth steps' },
  { kind: 'pooja_altar', label: 'Pooja Altar', category: 'circulation', defaultW: 1.1, defaultD: 0.55, zIndex: 12, hint: 'Altar + lamp plinth' },

  // Courtyard & Outdoor
  { kind: 'courtyard_shrub', label: 'Courtyard Shrub', category: 'outdoor', defaultW: 0.95, defaultD: 0.95, zIndex: 22, hint: 'Tropical foliage cluster' },
  { kind: 'planter_box', label: 'Planter Box', category: 'outdoor', defaultW: 0.85, defaultD: 0.75, zIndex: 11, hint: 'Built-in veranda planter' },
  { kind: 'veranda_bench', label: 'Sit-Out Bench', category: 'outdoor', defaultW: 1.45, defaultD: 0.5, zIndex: 12, hint: 'Teak veranda bench' },

  // Vehicles
  { kind: 'car_sedan', label: 'Sedan Car', category: 'vehicles', defaultW: 1.82, defaultD: 4.35, zIndex: 16, hint: 'Standard family car' },
  { kind: 'car_suv', label: 'Compact SUV', category: 'vehicles', defaultW: 1.88, defaultD: 4.18, zIndex: 16, hint: 'Coupe/compact SUV' },
  { kind: 'scooter', label: 'Two-Wheeler', category: 'vehicles', defaultW: 0.72, defaultD: 1.85, zIndex: 16, hint: 'Scooter / bike' },
];

const r2 = (v: number) => Math.round(v * 100) / 100;

export function createFurnitureFromCatalog(
  kind: FurnitureKind,
  xM: number,
  yM: number,
  roomId?: string,
  overrides?: Partial<FurnitureItem>
): FurnitureItem {
  const entry = FURNITURE_CATALOG.find((c) => c.kind === kind) || FURNITURE_CATALOG[0];
  return {
    id: `fn-${kind}-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    kind: entry.kind,
    label: entry.label,
    category: entry.category,
    roomId,
    xM: r2(xM),
    yM: r2(yM),
    wM: entry.defaultW,
    dM: entry.defaultD,
    rotationDeg: 0,
    flipX: false,
    locked: false,
    zIndex: entry.zIndex,
    ...overrides,
  };
}

/**
 * Exact, publication-quality furniture placement matching the Reference Courtyard Villa rooms.
 * Every piece is individually draggable, rotatable, resizable & deletable in Stage 4!
 */
export function buildReferenceVillaFurniture(): FurnitureItem[] {
  const f = (
    id: string,
    kind: FurnitureKind,
    roomId: string,
    xM: number,
    yM: number,
    wM: number,
    dM: number,
    rotationDeg = 0,
    zIndex?: number
  ): FurnitureItem => {
    const cat = FURNITURE_CATALOG.find((c) => c.kind === kind)!;
    return {
      id,
      kind,
      label: cat.label,
      category: cat.category,
      roomId,
      xM: r2(xM),
      yM: r2(yM),
      wM: r2(wM),
      dM: r2(dM),
      rotationDeg,
      flipX: false,
      locked: false,
      zIndex: zIndex ?? cat.zIndex,
    };
  };

  return [
    // Car Porch (0..3.2, 9.2..14.6)
    f('ref-car', 'car_sedan', 'r-porch', 1.6, 11.9, 1.82, 4.25, 0, 16),

    // Sit Out (5.6..8.0, 10.6..14.0)
    f('ref-steps', 'entry_steps', 'r-sitout', 6.8, 14.32, 2.2, 0.65, 0, 7),
    f('ref-planter', 'planter_box', 'r-sitout', 6.18, 13.45, 0.82, 0.72, 0, 11),
    f('ref-bench', 'veranda_bench', 'r-sitout', 6.08, 11.95, 1.55, 0.45, 90, 12),

    // Living (3.2..6.5, 7.4..10.6)
    f('ref-liv-rug', 'rug', 'r-living', 4.95, 9.0, 2.1, 1.6, 0, 2),
    f('ref-liv-sofa3', 'sofa_3', 'r-living', 4.95, 7.98, 1.9, 0.72, 0, 12),
    f('ref-liv-sofa2', 'sofa_2', 'r-living', 3.74, 9.15, 1.38, 0.66, 270, 12),
    f('ref-liv-ct', 'coffee_table', 'r-living', 4.95, 8.95, 1.0, 0.56, 0, 14),
    f('ref-liv-ch1', 'armchair', 'r-living', 4.6, 9.95, 0.6, 0.58, 180, 13),
    f('ref-liv-ch2', 'armchair', 'r-living', 5.42, 9.95, 0.6, 0.58, 180, 13),

    // Bath C (3.2..4.5, 3.3..4.8)
    f('ref-bc-wc', 'wc', 'r-bath-c', 3.65, 3.78, 0.42, 0.64, 0, 14),
    f('ref-bc-wb', 'washbasin', 'r-bath-c', 4.18, 3.68, 0.42, 0.36, 0, 14),

    // Bath 2 (4.5..6.5, 3.3..4.8)
    f('ref-b2-wc', 'wc', 'r-bath-2', 4.96, 3.78, 0.42, 0.64, 0, 14),
    f('ref-b2-wb', 'washbasin', 'r-bath-2', 5.6, 3.66, 0.5, 0.4, 0, 14),
    f('ref-b2-sh', 'shower_zone', 'r-bath-2', 6.08, 4.25, 0.72, 0.85, 0, 5),

    // Bedroom 2 — Twin Beds (3.2..6.5, 0.0..3.3)
    f('ref-bd2-b1', 'single_bed', 'r-bed2', 5.42, 0.72, 1.72, 0.9, 180, 10),
    f('ref-bd2-ns', 'nightstand', 'r-bed2', 6.05, 1.38, 0.42, 0.38, 0, 12),
    f('ref-bd2-b2', 'single_bed', 'r-bed2', 5.42, 2.02, 1.72, 0.9, 180, 10),
    f('ref-bd2-wr', 'wardrobe', 'r-bed2', 4.82, 2.94, 2.85, 0.52, 0, 10),

    // Kitchen (6.5..11.4, 0.0..3.3)
    f('ref-kit-cnt', 'counter_u', 'r-kitchen', 8.95, 1.62, 4.5, 2.85, 0, 6),
    f('ref-kit-hob', 'hob_4', 'r-kitchen', 8.95, 0.42, 0.74, 0.44, 0, 18),
    f('ref-kit-sink', 'sink_double', 'r-kitchen', 6.95, 1.55, 0.78, 0.44, 270, 18),
    f('ref-kit-fr', 'fridge', 'r-kitchen', 10.82, 2.68, 0.65, 0.65, 0, 16),
    f('ref-kit-wm', 'washing_machine', 'r-kitchen', 10.02, 2.7, 0.58, 0.58, 0, 16),

    // Pantry (8.0..11.4, 3.3..4.8)
    f('ref-pan-cnt', 'counter_straight', 'r-pantry', 9.7, 3.65, 3.0, 0.5, 0, 6),
    f('ref-pan-sink', 'sink_double', 'r-pantry', 10.65, 3.65, 0.62, 0.38, 0, 18),
    f('ref-pan-st1', 'bar_stool', 'r-pantry', 8.9, 4.52, 0.34, 0.34, 0, 15),
    f('ref-pan-st2', 'bar_stool', 'r-pantry', 9.55, 4.52, 0.34, 0.34, 0, 15),

    // Dining (8.0..11.4, 4.8..7.4)
    f('ref-din-6', 'dining_6', 'r-dining', 9.7, 6.1, 1.6, 1.68, 90, 12),

    // Courtyard (8.0..11.4, 7.4..9.0)
    f('ref-cty-1', 'courtyard_shrub', 'r-courtyard', 8.95, 8.2, 0.92, 0.92, 0, 22),
    f('ref-cty-2', 'courtyard_shrub', 'r-courtyard', 10.45, 8.22, 0.88, 0.88, 40, 22),

    // Master Toilet (8.0..11.4, 9.0..10.6)
    f('ref-t1-wc', 'wc', 'r-t1', 9.65, 9.52, 0.42, 0.64, 0, 14),
    f('ref-t1-wb', 'washbasin', 'r-t1', 10.72, 9.42, 0.52, 0.42, 0, 14),
    f('ref-t1-sh', 'shower_zone', 'r-t1', 8.6, 9.8, 0.95, 1.25, 0, 5),

    // Dress (8.0..11.4, 10.6..12.0)
    f('ref-dr-wr', 'wardrobe', 'r-dress', 9.95, 11.62, 2.55, 0.54, 0, 10),

    // Master Bedroom (8.0..11.4, 12.0..14.6)
    f('ref-ms-rug', 'rug', 'r-master', 9.95, 13.3, 2.2, 1.9, 0, 2),
    f('ref-ms-bed', 'king_bed', 'r-master', 10.12, 13.3, 1.76, 1.92, 270, 10),
    f('ref-ms-ns1', 'nightstand', 'r-master', 10.95, 12.34, 0.4, 0.36, 0, 12),
    f('ref-ms-ns2', 'nightstand', 'r-master', 10.95, 14.26, 0.4, 0.36, 0, 12),
    f('ref-ms-tv', 'tv_unit', 'r-master', 8.32, 13.3, 1.25, 0.3, 270, 11),
  ];
}

/**
 * Probes which edges of a PlanRoomZone have doors/openings so smart auto-arrange avoids blocking doorways!
 */
function detectOpeningEdges(room: PlanRoomZone, cad: CADFloorPlan): { top: boolean; bottom: boolean; left: boolean; right: boolean } {
  const res = { top: false, bottom: false, left: false, right: false };
  const tol = 0.25;

  for (const op of cad.openings) {
    if (op.type === 'window' || op.type === 'ventilator' || op.type === 'jali_screen') continue;
    const w: WallSegment | undefined = cad.walls.find((wl) => wl.id === op.wallId);
    if (!w) continue;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const ox = w.x1 + ((w.x2 - w.x1) / len) * op.offsetM;
    const oy = w.y1 + ((w.y2 - w.y1) / len) * op.offsetM;

    if (ox >= room.xM - tol && ox <= room.xM + room.wM + tol) {
      if (Math.abs(oy - room.yM) < tol) res.top = true;
      if (Math.abs(oy - (room.yM + room.hM)) < tol) res.bottom = true;
    }
    if (oy >= room.yM - tol && oy <= room.yM + room.hM + tol) {
      if (Math.abs(ox - room.xM) < tol) res.left = true;
      if (Math.abs(ox - (room.xM + room.wM)) < tol) res.right = true;
    }
  }
  return res;
}

/**
 * Generates clean, door-aware, room-scaled furniture strictly inside a single PlanRoomZone.
 */
export function generateFurnitureForRoom(room: PlanRoomZone, cad: CADFloorPlan): FurnitureItem[] {
  const { xM, yM, wM, hM, id } = room;
  const cx = xM + wM / 2;
  const cy = yM + hM / 2;
  const pad = 0.24; // wall thickness inner clearance
  const open = detectOpeningEdges(room, cad);
  const items: FurnitureItem[] = [];

  const add = (kind: FurnitureKind, fx: number, fy: number, fw: number, fd: number, rot = 0, z?: number) => {
    const cat = FURNITURE_CATALOG.find((c) => c.kind === kind)!;
    items.push({
      id: `auto-${id}-${kind}-${items.length}-${Math.floor(Math.random() * 999)}`,
      kind,
      label: cat.label,
      category: cat.category,
      roomId: id,
      xM: r2(fx),
      yM: r2(fy),
      wM: r2(Math.max(0.28, fw)),
      dM: r2(Math.max(0.28, fd)),
      rotationDeg: rot,
      flipX: false,
      locked: false,
      zIndex: z ?? cat.zIndex,
    });
  };

  if (wM < 0.9 || hM < 0.9) return items;

  const nm = (room.name || '').toLowerCase();
  let cat = room.category;
  if (nm.includes('master')) cat = 'master_bedroom';
  else if (nm.includes('bed') || nm.includes('kids') || nm.includes('guest')) cat = 'bedroom';
  else if (nm.includes('living') || nm.includes('hall') || nm.includes('drawing') || nm.includes('lounge')) cat = 'living';
  else if (nm.includes('din')) cat = 'dining';
  else if (nm.includes('kit')) cat = 'kitchen';
  else if (nm.includes('work') || nm.includes('utility') || nm.includes('laundry')) cat = 'workarea';
  else if (nm.includes('pantry')) cat = 'pantry';
  else if (nm.includes('bath') || nm.includes('toilet') || nm.includes('wc') || nm.includes('wash')) cat = 'toilet';
  else if (nm.includes('stair') || nm.includes('step')) cat = 'staircase';
  else if (nm.includes('court') || nm.includes('nadu') || nm.includes('patio')) cat = 'courtyard';
  else if (nm.includes('sit') || nm.includes('veranda') || nm.includes('porch') && !nm.includes('car')) cat = 'sitout';
  else if (nm.includes('car') || nm.includes('garage') || nm.includes('park')) cat = 'car_porch';
  else if (nm.includes('pooja') || nm.includes('prayer')) cat = 'pooja';
  else if (nm.includes('dress') || nm.includes('wardrobe') || nm.includes('closet')) cat = 'dress';
  else if (nm.includes('study') || nm.includes('office') || nm.includes('home office')) cat = 'study';
  else if (nm.includes('balcon') || nm.includes('terrace') || nm.includes('deck')) cat = 'balcony';

  switch (cat) {
    case 'master_bedroom':
    case 'bedroom': {
      // Choose a solid wall (no door) for headboard, preferring right/top
      const isKing = room.category === 'master_bedroom' && wM >= 2.9 && hM >= 2.9;
      const bedKind: FurnitureKind = isKing ? 'king_bed' : 'queen_bed';
      const bedW = Math.min(isKing ? 1.8 : 1.5, Math.min(wM, hM) - 0.9);
      const bedD = Math.min(isKing ? 1.92 : 1.85, Math.max(wM, hM) - 1.15);

      if (!open.top && hM >= bedD + 0.75) {
        add('rug', cx, yM + pad + bedD * 0.55, Math.min(wM - 0.6, bedW + 0.55), Math.min(hM - 0.7, bedD + 0.25), 0, 2);
        add(bedKind, cx, yM + pad + bedD / 2, bedW, bedD, 0, 10);
        if (wM > bedW + 1.05) {
          add('nightstand', cx - bedW / 2 - 0.28, yM + pad + 0.22, 0.38, 0.36, 0, 12);
          add('nightstand', cx + bedW / 2 + 0.28, yM + pad + 0.22, 0.38, 0.36, 0, 12);
        }
        if (!open.bottom && hM >= bedD + 1.45) {
          add('wardrobe', cx, yM + hM - pad - 0.27, Math.min(2.1, wM - 0.7), 0.52, 0, 10);
        }
      } else if (!open.right && wM >= bedD + 0.7) {
        add('rug', xM + wM - pad - bedD * 0.55, cy, Math.min(bedW + 0.5, hM - 0.6), Math.min(bedD + 0.25, wM - 0.6), 90, 2);
        add(bedKind, xM + wM - pad - bedD / 2, cy, bedW, bedD, 270, 10);
        if (hM > bedW + 1.0) {
          add('nightstand', xM + wM - pad - 0.22, cy - bedW / 2 - 0.28, 0.38, 0.36, 0, 12);
          add('nightstand', xM + wM - pad - 0.22, cy + bedW / 2 + 0.28, 0.38, 0.36, 0, 12);
        }
        if (!open.left && wM >= bedD + 1.3) {
          add('tv_unit', xM + pad + 0.16, cy, Math.min(1.2, hM * 0.42), 0.28, 270, 11);
        }
      } else {
        // Fallback centered safely
        add(bedKind, cx, cy, Math.min(bedW, wM - 0.65), Math.min(bedD, hM - 0.65), 0, 10);
      }
      break;
    }

    case 'living':
    case 'family_living': {
      const sW = Math.min(2.0, wM - 0.85);
      const sD = Math.min(0.74, hM * 0.26);
      add('rug', cx, cy, Math.min(2.2, wM - 0.9), Math.min(1.65, hM - 0.95), 0, 2);
      const sofaY = !open.top ? yM + pad + sD / 2 : yM + hM - pad - sD / 2;
      const sofaRot = !open.top ? 0 : 180;
      add('sofa_3', cx, sofaY, sW, sD, sofaRot, 12);
      add('coffee_table', cx, cy + (!open.top ? 0.12 : -0.12), Math.min(1.05, wM * 0.36), Math.min(0.58, hM * 0.2), 0, 14);
      if (wM >= 3.0 && hM >= 2.8 && !open.left) {
        add('sofa_2', xM + pad + sD / 2, cy + 0.15, Math.min(1.35, hM * 0.44), Math.min(0.66, sD), 270, 12);
      }
      if (hM >= 2.8) {
        const oppY = !open.top ? yM + hM - pad - 0.22 : yM + pad + 0.22;
        add('tv_unit', cx, oppY, Math.min(1.5, wM * 0.48), 0.3, 0, 11);
      }
      break;
    }

    case 'dining': {
      const isLarge = wM >= 3.1 && hM >= 3.1;
      const dKind: FurnitureKind = isLarge ? 'dining_6' : 'dining_4';
      const dw = Math.min(isLarge ? 1.65 : 1.35, wM - 0.65);
      const dd = Math.min(isLarge ? 1.55 : 1.25, hM - 0.65);
      add(dKind, cx, cy, dw, dd, hM > wM ? 90 : 0, 12);
      break;
    }

    case 'kitchen': {
      const cW = Math.max(1.4, wM - pad * 2);
      const cD = Math.max(1.2, hM - pad * 2);
      if (wM >= 2.8 && hM >= 2.3) {
        add('counter_u', cx, cy, cW, cD, 0, 6);
        add('hob_4', cx, yM + pad + 0.28, 0.72, 0.42, 0, 18);
        add('sink_double', xM + pad + 0.28, cy, 0.74, 0.42, 270, 18);
        add('fridge', xM + wM - pad - 0.32, yM + hM - pad - 0.32, 0.62, 0.62, 0, 16);
      } else {
        add('counter_l', cx, cy, cW, cD, 0, 6);
        add('hob_4', cx + cW * 0.15, yM + pad + 0.26, 0.66, 0.4, 0, 18);
        add('sink_double', xM + pad + 0.26, cy + cD * 0.12, 0.68, 0.4, 270, 18);
      }
      break;
    }

    case 'pantry':
    case 'workarea': {
      add('counter_straight', cx, yM + pad + 0.26, Math.max(1.1, wM - pad * 2), 0.5, 0, 6);
      if (wM >= 2.0) add('sink_double', cx + wM * 0.22, yM + pad + 0.26, 0.62, 0.38, 0, 18);
      if (room.category === 'workarea' && hM >= 1.7) {
        add('washing_machine', xM + pad + 0.32, yM + hM - pad - 0.32, 0.58, 0.58, 0, 16);
      } else if (room.category === 'pantry' && hM >= 1.35) {
        add('bar_stool', cx - 0.35, yM + hM - pad - 0.22, 0.34, 0.34, 0, 15);
        add('bar_stool', cx + 0.35, yM + hM - pad - 0.22, 0.34, 0.34, 0, 15);
      }
      break;
    }

    case 'toilet': {
      const wcY = yM + pad + 0.34;
      add('wc', Math.min(xM + wM - 0.45, xM + pad + 0.26), wcY, 0.4, 0.62, 0, 14);
      if (wM >= 1.45) {
        add('washbasin', xM + wM - pad - 0.28, yM + pad + 0.22, 0.46, 0.38, 0, 14);
      }
      if (wM >= 2.2 && hM >= 1.35) {
        add('shower_zone', cx, yM + hM - pad - 0.42, 0.78, 0.78, 0, 5);
      }
      break;
    }

    case 'dress': {
      const wd = Math.min(0.55, hM * 0.45);
      add('wardrobe', cx, yM + hM - pad - wd / 2, Math.max(1.0, wM - pad * 2), wd, 0, 10);
      break;
    }

    case 'staircase': {
      const hasParametricStair = (cad.staircases || []).some(
        (s) =>
          s.roomId === id ||
          (s.xM >= xM - 0.1 && s.xM <= xM + wM + 0.1 && s.yM >= yM - 0.1 && s.yM <= yM + hM + 0.1)
      );
      if (hasParametricStair) break;
      if (Math.min(wM, hM) >= 1.8) {
        add('stair_dogleg', cx, cy, Math.max(1.8, wM - 0.36), Math.max(1.6, hM - 0.36), hM > wM ? 90 : 0, 8);
      } else {
        add('stair_straight', cx, cy, Math.max(wM, hM) - 0.3, Math.min(wM, hM) - 0.25, hM > wM ? 90 : 0, 8);
      }
      break;
    }

    case 'courtyard': {
      const sr = Math.min(0.95, Math.min(wM, hM) * 0.56);
      if (wM >= hM * 1.4) {
        add('courtyard_shrub', xM + wM * 0.3, cy, sr, sr, 0, 22);
        add('courtyard_shrub', xM + wM * 0.7, cy, sr * 0.92, sr * 0.92, 35, 22);
      } else {
        add('courtyard_shrub', cx, cy, sr, sr, 0, 22);
      }
      break;
    }

    case 'sitout': {
      add('veranda_bench', xM + pad + 0.26, cy, Math.min(1.4, hM * 0.58), 0.46, 90, 12);
      add('planter_box', xM + wM - pad - 0.4, yM + hM - pad - 0.36, 0.72, 0.62, 0, 11);
      add('entry_steps', cx, yM + hM + 0.3, Math.min(2.1, wM * 0.85), 0.62, 0, 7);
      break;
    }

    case 'car_porch': {
      const isVertical = hM >= wM;
      add('car_sedan', cx, cy, Math.min(1.82, Math.min(wM, hM) - 0.45), Math.min(4.2, Math.max(wM, hM) - 0.6), isVertical ? 0 : 90, 16);
      break;
    }

    case 'pooja': {
      add('pooja_altar', cx, yM + pad + 0.28, Math.min(1.1, wM - 0.5), 0.5, 0, 12);
      break;
    }

    case 'study':
    case 'office': {
      add('study_desk', cx, yM + pad + 0.4, Math.min(1.4, wM - 0.7), 0.65, 0, 12);
      if (hM >= 2.6) add('armchair', cx, yM + hM - pad - 0.5, 0.65, 0.62, 180, 13);
      break;
    }

    case 'balcony': {
      add('planter_box', xM + pad + 0.42, cy, 0.75, 0.48, 0, 11);
      if (wM >= 2.2) add('armchair', xM + wM - pad - 0.45, cy, 0.6, 0.6, 270, 13);
      break;
    }

    case 'foyer': {
      add('rug', cx, cy, Math.min(1.4, wM - 0.5), Math.min(1.1, hM - 0.5), 0, 2);
      if (wM >= 1.5) add('tv_unit', cx, yM + pad + 0.18, Math.min(1.1, wM - 0.5), 0.3, 0, 11);
      break;
    }

    case 'store': {
      add('wardrobe', cx, yM + pad + 0.25, Math.max(0.9, wM - pad * 2), 0.45, 0, 10);
      break;
    }

    default: {
      if (wM >= 1.8 && hM >= 1.8) {
        add('rug', cx, cy, Math.min(1.6, wM - 0.6), Math.min(1.3, hM - 0.6), 0, 2);
        add('armchair', cx, cy, 0.65, 0.65, 0, 12);
      }
      break;
    }
  }

  return items;
}

export function autoPopulateFurnitureForCAD(cad: CADFloorPlan, overrideRooms?: PlanRoomZone[]): FurnitureItem[] {
  const list = overrideRooms && overrideRooms.length > 0 ? overrideRooms : cad.rooms;
  const all: FurnitureItem[] = [];
  for (const room of list) {
    if (room.category === 'foyer' && room.wM < 1.6) continue;
    all.push(...generateFurnitureForRoom(room, cad));
  }
  return all;
}

/**
 * Wraps Plot Boundary Pad, Landscape Trees, and Legend cleanly around ANY actual house wall bounding box!
 */
export function fitPlotAndLandscapeToCAD(site: SiteConfig, cad: CADFloorPlan): {
  plotCorners: SiteConfig['plotCorners'];
  trees: LandscapeTree[];
  legendPos: { xM: number; yM: number };
} {
  const xs = [
    ...cad.walls.flatMap((w) => [w.x1, w.x2]),
    ...cad.rooms.flatMap((r) => [r.xM, r.xM + r.wM]),
  ];
  const ys = [
    ...cad.walls.flatMap((w) => [w.y1, w.y2]),
    ...cad.rooms.flatMap((r) => [r.yM, r.yM + r.hM]),
  ];
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : site.houseWidthM;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : site.houseLengthM;

  const padL = Math.max(1.2, site.setbacks.left || 1.2);
  const padR = Math.max(1.8, site.setbacks.right || 1.8);
  const padT = Math.max(1.5, site.setbacks.rear || 1.5);
  const padB = Math.max(2.0, site.setbacks.front || 2.0);

  const plotCorners: SiteConfig['plotCorners'] = {
    nw: [r2(minX - padL), r2(minY - padT)],
    ne: [r2(maxX + padR), r2(minY - padT)],
    se: [r2(maxX + padR), r2(maxY + padB)],
    sw: [r2(minX - padL), r2(maxY + padB)],
  };

  const trees: LandscapeTree[] = [
    { id: 't1', xM: r2(maxX + padR + 0.9), yM: r2(minY + 1.8), radiusM: 1.35, variant: 1 },
    { id: 't2', xM: r2(maxX + padR + 1.1), yM: r2((minY + maxY) * 0.44), radiusM: 1.48, variant: 2 },
    { id: 't3', xM: r2(maxX + padR + 0.5), yM: r2((minY + maxY) * 0.65), radiusM: 0.92, variant: 3 },
    { id: 't4', xM: r2(minX - padL - 0.3), yM: r2(maxY + 0.5), radiusM: 1.2, variant: 1 },
    { id: 't5', xM: r2(maxX - 1.2), yM: r2(maxY + padB + 0.5), radiusM: 1.0, variant: 2 },
  ];

  const legendPos = {
    xM: r2(maxX + padR + 2.65),
    yM: r2(Math.max(minY + 1.2, minY + (maxY - minY) * 0.25)),
  };

  return { plotCorners, trees, legendPos };
}
