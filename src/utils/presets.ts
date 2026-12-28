import {
  CADFloorPlan,
  FloorFinish,
  MatrixRelation,
  ProjectState,
  RoomCategory,
  RoomNode,
  RoomZone,
  SiteConfig,
  SizePreset,
  WallSegment,
  WallOpening,
  GridLine,
  StructuralColumn,
  PlanRoomZone,
  LandscapeTree,
} from '../types/architecture';
import { makeMatrixKey } from './vastuEngine';
import { buildReferenceVillaFurniture } from './furnitureLibrary';
import { createStaircaseFromCatalog } from './staircaseEngine';

export const ZONE_META: Record<RoomZone, { label: string; pillBg: string; pillText: string; bubbleFill: string; bubbleStroke: string }> = {
  public: { label: 'Public', pillBg: 'bg-emerald-100', pillText: 'text-emerald-800', bubbleFill: '#dcfce7', bubbleStroke: '#10b981' },
  'semi-public': { label: 'Semi-Public', pillBg: 'bg-amber-100', pillText: 'text-amber-800', bubbleFill: '#fef3c7', bubbleStroke: '#f59e0b' },
  private: { label: 'Private', pillBg: 'bg-purple-100', pillText: 'text-purple-800', bubbleFill: '#f3e8ff', bubbleStroke: '#a855f7' },
  service: { label: 'Service', pillBg: 'bg-slate-200', pillText: 'text-slate-700', bubbleFill: '#f1f5f9', bubbleStroke: '#64748b' },
  courtyard: { label: 'Courtyard', pillBg: 'bg-teal-100', pillText: 'text-teal-800', bubbleFill: '#ccfbf1', bubbleStroke: '#14b8a6' },
};

export const SIZE_TO_SQFT: Record<SizePreset, number> = {
  XS: 48,
  Small: 75,
  Medium: 135,
  Large: 195,
  XL: 260,
};

export const FINISH_LABELS: Record<FloorFinish, string> = {
  teak: 'Warm Teak Wood',
  walnut: 'Dark Walnut Wood',
  oak: 'Honey Oak Wood',
  vitrified: 'Matte White Vitrified',
  marble_grid: 'Large Marble Tile Grid',
  wet_tile: 'Beige Bathroom Tile',
  terracotta: 'Kerala Terracotta / Oxide',
  pebble: 'Courtyard Pebbles',
  paver: 'Interlocking Paver',
  granite: 'Kota / Granite',
  concrete: 'Exposed Concrete',
  solid: 'Custom Solid Color',
};

export interface QuickTemplate {
  name: string;
  category: RoomCategory;
  zone: RoomZone;
  sizePreset: SizePreset;
  needsWindow: boolean;
  isMainEntrance: boolean;
  defaultFinish: FloorFinish;
}

export const QUICK_FILL_TEMPLATES: QuickTemplate[] = [
  { name: 'Sit Out', category: 'sitout', zone: 'public', sizePreset: 'Small', needsWindow: false, isMainEntrance: true, defaultFinish: 'granite' },
  { name: 'Foyer', category: 'foyer', zone: 'public', sizePreset: 'Small', needsWindow: false, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Formal Living', category: 'living', zone: 'public', sizePreset: 'Large', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Family Living', category: 'family_living', zone: 'semi-public', sizePreset: 'Large', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Master Bed', category: 'master_bedroom', zone: 'private', sizePreset: 'Large', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Guest Bed', category: 'bedroom', zone: 'private', sizePreset: 'Medium', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Kitchen', category: 'kitchen', zone: 'service', sizePreset: 'Medium', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Work Area', category: 'workarea', zone: 'service', sizePreset: 'Small', needsWindow: true, isMainEntrance: false, defaultFinish: 'wet_tile' },
  { name: 'Pantry', category: 'pantry', zone: 'service', sizePreset: 'XS', needsWindow: false, isMainEntrance: false, defaultFinish: 'wet_tile' },
  { name: 'Dining', category: 'dining', zone: 'semi-public', sizePreset: 'Medium', needsWindow: true, isMainEntrance: false, defaultFinish: 'teak' },
  { name: 'Courtyard', category: 'courtyard', zone: 'courtyard', sizePreset: 'Small', needsWindow: true, isMainEntrance: false, defaultFinish: 'pebble' },
  { name: 'Staircase', category: 'staircase', zone: 'semi-public', sizePreset: 'Small', needsWindow: true, isMainEntrance: false, defaultFinish: 'granite' },
  { name: 'Prayer Room', category: 'pooja', zone: 'semi-public', sizePreset: 'XS', needsWindow: false, isMainEntrance: false, defaultFinish: 'teak' },
  { name: 'Study Room', category: 'study', zone: 'private', sizePreset: 'Small', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Office Room', category: 'office', zone: 'public', sizePreset: 'Medium', needsWindow: true, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Bath', category: 'toilet', zone: 'service', sizePreset: 'XS', needsWindow: true, isMainEntrance: false, defaultFinish: 'wet_tile' },
  { name: 'Dress', category: 'dress', zone: 'private', sizePreset: 'XS', needsWindow: false, isMainEntrance: false, defaultFinish: 'vitrified' },
  { name: 'Car Porch', category: 'car_porch', zone: 'public', sizePreset: 'Large', needsWindow: false, isMainEntrance: false, defaultFinish: 'paver' },
  { name: 'Balcony', category: 'balcony', zone: 'public', sizePreset: 'Small', needsWindow: true, isMainEntrance: false, defaultFinish: 'granite' },
];

export const DEFAULT_FINISH_BY_CAT: Record<RoomCategory, FloorFinish> = {
  sitout: 'granite',
  foyer: 'vitrified',
  living: 'vitrified',
  family_living: 'vitrified',
  master_bedroom: 'vitrified',
  bedroom: 'vitrified',
  kitchen: 'vitrified',
  workarea: 'wet_tile',
  pantry: 'wet_tile',
  dining: 'teak',
  courtyard: 'pebble',
  staircase: 'granite',
  pooja: 'teak',
  study: 'vitrified',
  office: 'vitrified',
  toilet: 'wet_tile',
  dress: 'vitrified',
  store: 'concrete',
  balcony: 'granite',
  car_porch: 'paver',
};

/**
 * Reference Kerala Courtyard Villa CAD Geometry (faithful to the publication-style presentation drawing):
 * Coordinate space: x = 0..11.4m (0..3.2 Car Porch, 3.2..11.4 Main House = 8.2m wide)
 *                   y = 0..14.4m (0 = Rear/Top, 14.4 = Front/Bottom)
 */
function buildReferenceVillaCAD(): CADFloorPlan {
  const gridsX: GridLine[] = [
    { id: 'gx-a', label: 'A', axis: 'x', posM: 0.0 },
    { id: 'gx-b', label: 'B', axis: 'x', posM: 3.2 },
    { id: 'gx-c', label: 'C', axis: 'x', posM: 6.5 },
    { id: 'gx-d', label: 'D', axis: 'x', posM: 8.0 },
    { id: 'gx-e', label: 'E', axis: 'x', posM: 11.4 },
  ];

  const gridsY: GridLine[] = [
    { id: 'gy-1', label: '1', axis: 'y', posM: 0.0 },
    { id: 'gy-2', label: '2', axis: 'y', posM: 3.3 },
    { id: 'gy-3', label: '3', axis: 'y', posM: 4.8 },
    { id: 'gy-4', label: '4', axis: 'y', posM: 7.4 },
    { id: 'gy-5', label: '5', axis: 'y', posM: 9.0 },
    { id: 'gy-6', label: '6', axis: 'y', posM: 10.6 },
    { id: 'gy-7', label: '7', axis: 'y', posM: 12.0 },
    { id: 'gy-8', label: '8', axis: 'y', posM: 14.6 },
  ];

  const columns: StructuralColumn[] = [
    { id: 'c1', label: 'C1', xM: 3.2, yM: 0.0, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c2', label: 'C2', xM: 6.5, yM: 0.0, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c3', label: 'C3', xM: 11.4, yM: 0.0, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c4', label: 'C4', xM: 3.2, yM: 3.3, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c5', label: 'C5', xM: 6.5, yM: 3.3, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c6', label: 'C6', xM: 11.4, yM: 3.3, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c7', label: 'C7', xM: 3.2, yM: 4.8, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c8', label: 'C8', xM: 6.5, yM: 4.8, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c9', label: 'C9', xM: 11.4, yM: 4.8, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c10', label: 'C10', xM: 3.2, yM: 7.4, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c11', label: 'C11', xM: 6.5, yM: 7.4, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c12', label: 'C12', xM: 11.4, yM: 7.4, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c13', label: 'C13', xM: 3.2, yM: 10.6, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c14', label: 'C14', xM: 6.5, yM: 10.6, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c15', label: 'C15', xM: 11.4, yM: 10.6, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c16', label: 'C16', xM: 8.0, yM: 14.6, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c17', label: 'C17', xM: 11.4, yM: 14.6, wM: 0.23, dM: 0.30, shape: 'rect' },
    { id: 'c18', label: 'C18', xM: 0.0, yM: 14.6, wM: 0.23, dM: 0.23, shape: 'rect' },
    { id: 'c19', label: 'C19', xM: 3.2, yM: 14.6, wM: 0.23, dM: 0.23, shape: 'rect' },
  ];

  // Unified walls (zero overlaps!)
  const walls: WallSegment[] = [
    // Exterior 230mm envelope
    { id: 'w-top', x1: 3.2, y1: 0.0, x2: 11.4, y2: 0.0, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'laterite' },
    { id: 'w-left', x1: 3.2, y1: 0.0, x2: 3.2, y2: 10.6, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'laterite' },
    { id: 'w-right', x1: 11.4, y1: 0.0, x2: 11.4, y2: 14.6, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'porotherm' },
    { id: 'w-liv-front', x1: 3.2, y1: 10.6, x2: 8.0, y2: 10.6, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'laterite' },
    { id: 'w-mas-left', x1: 8.0, y1: 10.6, x2: 8.0, y2: 14.6, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'laterite' },
    { id: 'w-mas-front', x1: 8.0, y1: 14.6, x2: 11.4, y2: 14.6, thicknessM: 0.23, heightM: 3.0, type: 'exterior', material: 'laterite' },

    // Interior 115mm / spine 200mm walls
    { id: 'w-bed2-div', x1: 6.5, y1: 0.0, x2: 6.5, y2: 3.3, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-kit-bot', x1: 6.5, y1: 3.3, x2: 11.4, y2: 3.3, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-bed2-bot', x1: 3.2, y1: 3.3, x2: 6.5, y2: 3.3, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-bath-mid', x1: 4.5, y1: 3.3, x2: 4.5, y2: 4.8, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'solid_block' },
    { id: 'w-bath-right', x1: 6.5, y1: 3.3, x2: 6.5, y2: 4.8, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-bath-bot', x1: 3.2, y1: 4.8, x2: 6.5, y2: 4.8, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-stair-bot', x1: 3.2, y1: 7.4, x2: 6.5, y2: 7.4, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },

    // Right wing (Pantry, Dining, Courtyard, Toilet 1, Dress)
    { id: 'w-pan-left', x1: 8.0, y1: 3.3, x2: 8.0, y2: 4.8, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-pan-bot', x1: 8.0, y1: 4.8, x2: 11.4, y2: 4.8, thicknessM: 0.115, heightM: 3.0, type: 'low', material: 'brick' },
    { id: 'w-din-bot', x1: 8.0, y1: 7.4, x2: 11.4, y2: 7.4, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'glass' },
    { id: 'w-cty-left', x1: 8.0, y1: 7.4, x2: 8.0, y2: 9.0, thicknessM: 0.115, heightM: 3.0, type: 'low', material: 'jali' },
    { id: 'w-cty-bot', x1: 8.0, y1: 9.0, x2: 11.4, y2: 9.0, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-t1-left', x1: 8.0, y1: 9.0, x2: 8.0, y2: 10.6, thicknessM: 0.15, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-t1-bot', x1: 8.0, y1: 10.6, x2: 11.4, y2: 10.6, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },
    { id: 'w-dress-bot', x1: 8.0, y1: 12.0, x2: 11.4, y2: 12.0, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },

    // Passage wall separating Bed2 entry / Hall
    { id: 'w-hall-top', x1: 6.5, y1: 4.8, x2: 6.5, y2: 5.5, thicknessM: 0.115, heightM: 3.0, type: 'interior', material: 'brick' },

    // Low plinth curb around Sit Out
    { id: 'w-sitout-l', x1: 5.6, y1: 10.6, x2: 5.6, y2: 14.0, thicknessM: 0.115, heightM: 0.45, type: 'low', material: 'laterite' },
  ];

  const openings: WallOpening[] = [
    // Main Entrance double door (Sit Out -> Living/Passage)
    { id: 'op-md', wallId: 'w-liv-front', tag: 'MD', type: 'main_door', offsetM: 3.55, widthM: 1.35, heightM: 2.1, sillM: 0, flipSide: -1, flipHinge: -1 },

    // Living front window
    { id: 'op-w-liv-f', wallId: 'w-liv-front', tag: 'W2', type: 'window', offsetM: 1.35, widthM: 1.75, heightM: 1.35, sillM: 0.85, flipSide: 1, flipHinge: -1 },
    // Living left window
    { id: 'op-w-liv-l', wallId: 'w-left', tag: 'W1', type: 'window', offsetM: 9.0, widthM: 1.5, heightM: 1.35, sillM: 0.85, flipSide: 1, flipHinge: -1 },

    // Bed 2 windows & door
    { id: 'op-w-bed2-t', wallId: 'w-top', tag: 'W1', type: 'window', offsetM: 1.65, widthM: 1.6, heightM: 1.35, sillM: 0.85, flipSide: 1, flipHinge: -1 },
    { id: 'op-d-bed2', wallId: 'w-bed2-div', tag: 'D1', type: 'door', offsetM: 2.75, widthM: 0.9, heightM: 2.1, sillM: 0, flipSide: -1, flipHinge: 1 },
    { id: 'op-d-bath-b', wallId: 'w-bed2-bot', tag: 'D2', type: 'door', offsetM: 2.65, widthM: 0.75, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: 1 },

    // Bath ventilators & common door
    { id: 'op-v-bath-a', wallId: 'w-left', tag: 'V1', type: 'ventilator', offsetM: 4.05, widthM: 0.6, heightM: 0.5, sillM: 1.85, flipSide: 1, flipHinge: -1 },
    { id: 'op-d-bath-a', wallId: 'w-bath-right', tag: 'D2', type: 'door', offsetM: 0.85, widthM: 0.75, heightM: 2.1, sillM: 0, flipSide: -1, flipHinge: -1 },

    // Kitchen door, window & rear exit
    { id: 'op-w-kit-t', wallId: 'w-top', tag: 'W1', type: 'window', offsetM: 5.2, widthM: 1.5, heightM: 1.2, sillM: 1.0, flipSide: 1, flipHinge: -1 },
    { id: 'op-d-kit-rear', wallId: 'w-top', tag: 'D1', type: 'door', offsetM: 7.1, widthM: 0.9, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },
    { id: 'op-w-kit-r', wallId: 'w-right', tag: 'W1', type: 'window', offsetM: 1.65, widthM: 1.5, heightM: 1.2, sillM: 1.0, flipSide: -1, flipHinge: -1 },
    { id: 'op-d-kit', wallId: 'w-kit-bot', tag: 'AR', type: 'arch', offsetM: 0.75, widthM: 1.25, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },

    // Dining wide sliding window & glass opening to courtyard
    { id: 'op-w-din-r', wallId: 'w-right', tag: 'W2', type: 'window', offsetM: 6.1, widthM: 2.1, heightM: 1.5, sillM: 0.65, flipSide: -1, flipHinge: -1 },
    { id: 'op-sl-din-cty', wallId: 'w-din-bot', tag: 'SL', type: 'sliding_door', offsetM: 1.7, widthM: 2.6, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },
    { id: 'op-ar-pantry', wallId: 'w-pan-bot', tag: 'AR', type: 'arch', offsetM: 1.7, widthM: 2.4, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },

    // Courtyard open skylight arch
    { id: 'op-ar-cty', wallId: 'w-cty-left', tag: 'AR', type: 'arch', offsetM: 0.8, widthM: 1.35, heightM: 2.1, sillM: 0, flipSide: -1, flipHinge: -1 },
    { id: 'op-j-cty-r', wallId: 'w-right', tag: 'J1', type: 'jali_screen', offsetM: 8.2, widthM: 1.3, heightM: 2.1, sillM: 0.2, flipSide: -1, flipHinge: -1 },

    // Master Suite, Dress & Toilet 1
    { id: 'op-d-mas', wallId: 'w-mas-left', tag: 'D1', type: 'door', offsetM: 0.65, widthM: 0.95, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },
    { id: 'op-d-t1', wallId: 'w-t1-bot', tag: 'D2', type: 'door', offsetM: 1.7, widthM: 0.75, heightM: 2.1, sillM: 0, flipSide: -1, flipHinge: -1 },
    { id: 'op-v-t1', wallId: 'w-right', tag: 'V1', type: 'ventilator', offsetM: 9.8, widthM: 0.65, heightM: 0.5, sillM: 1.85, flipSide: -1, flipHinge: -1 },
    { id: 'op-ar-dress', wallId: 'w-dress-bot', tag: 'AR', type: 'arch', offsetM: 0.85, widthM: 1.15, heightM: 2.1, sillM: 0, flipSide: 1, flipHinge: -1 },
    { id: 'op-w-mas-f', wallId: 'w-mas-front', tag: 'W2', type: 'window', offsetM: 1.7, widthM: 1.85, heightM: 1.45, sillM: 0.65, flipSide: -1, flipHinge: -1 },
    { id: 'op-w-mas-r', wallId: 'w-right', tag: 'W1', type: 'window', offsetM: 13.3, widthM: 1.5, heightM: 1.45, sillM: 0.65, flipSide: -1, flipHinge: -1 },

    // Staircase window
    { id: 'op-w-stair', wallId: 'w-left', tag: 'W1', type: 'window', offsetM: 6.1, widthM: 1.4, heightM: 2.0, sillM: 0.5, flipSide: 1, flipHinge: -1 },
  ];

  const rooms: PlanRoomZone[] = [
    { id: 'r-porch', number: 12, name: 'Car Porch', category: 'car_porch', zone: 'public', xM: 0.0, yM: 9.2, wM: 3.2, hM: 5.4, floorFinish: 'paver', levelM: 0.15, showFurniture: false },
    { id: 'r-sitout', number: 1, name: 'Sit Out', category: 'sitout', zone: 'public', xM: 5.6, yM: 10.6, wM: 2.4, hM: 3.4, floorFinish: 'granite', levelM: 0.30, showFurniture: true },
    { id: 'r-living', number: 2, name: 'Living', category: 'living', zone: 'public', xM: 3.2, yM: 7.4, wM: 3.3, hM: 3.2, floorFinish: 'vitrified', levelM: 0.45, showFurniture: true },
    { id: 'r-stair', number: 10, name: 'Staircase', category: 'staircase', zone: 'semi-public', xM: 3.2, yM: 4.8, wM: 3.3, hM: 2.6, floorFinish: 'granite', levelM: 0.45, showFurniture: true },
    { id: 'r-bath-c', number: 5, name: 'Toilet', category: 'toilet', zone: 'service', xM: 3.2, yM: 3.3, wM: 1.3, hM: 1.5, floorFinish: 'wet_tile', levelM: 0.42, showFurniture: true },
    { id: 'r-bath-2', number: 5, name: 'Toilet', category: 'toilet', zone: 'service', xM: 4.5, yM: 3.3, wM: 2.0, hM: 1.5, floorFinish: 'wet_tile', levelM: 0.42, showFurniture: true },
    { id: 'r-bed2', number: 3, name: 'Bedroom', category: 'bedroom', zone: 'private', xM: 3.2, yM: 0.0, wM: 3.3, hM: 3.3, floorFinish: 'vitrified', levelM: 0.45, showFurniture: true },
    { id: 'r-foyer', number: 11, name: 'Passage', category: 'foyer', zone: 'semi-public', xM: 6.5, yM: 3.3, wM: 1.5, hM: 7.3, floorFinish: 'vitrified', levelM: 0.45, showFurniture: false },
    { id: 'r-kitchen', number: 9, name: 'Kitchen', category: 'kitchen', zone: 'service', xM: 6.5, yM: 0.0, wM: 4.9, hM: 3.3, floorFinish: 'vitrified', levelM: 0.45, showFurniture: true },
    { id: 'r-pantry', number: 8, name: 'Pantry', category: 'pantry', zone: 'service', xM: 8.0, yM: 3.3, wM: 3.4, hM: 1.5, floorFinish: 'wet_tile', levelM: 0.45, showFurniture: true },
    { id: 'r-dining', number: 7, name: 'Dining', category: 'dining', zone: 'semi-public', xM: 8.0, yM: 4.8, wM: 3.4, hM: 2.6, floorFinish: 'teak', levelM: 0.45, showFurniture: true },
    { id: 'r-courtyard', number: 6, name: 'Courtyard', category: 'courtyard', zone: 'courtyard', xM: 8.0, yM: 7.4, wM: 3.4, hM: 1.6, floorFinish: 'pebble', levelM: 0.38, showFurniture: true },
    { id: 'r-t1', number: 5, name: 'Toilet', category: 'toilet', zone: 'service', xM: 8.0, yM: 9.0, wM: 3.4, hM: 1.6, floorFinish: 'wet_tile', levelM: 0.42, showFurniture: true },
    { id: 'r-dress', number: 4, name: 'Dress', category: 'dress', zone: 'private', xM: 8.0, yM: 10.6, wM: 3.4, hM: 1.4, floorFinish: 'vitrified', levelM: 0.45, showFurniture: true },
    { id: 'r-master', number: 3, name: 'Bedroom', category: 'master_bedroom', zone: 'private', xM: 8.0, yM: 12.0, wM: 3.4, hM: 2.6, floorFinish: 'vitrified', levelM: 0.45, showFurniture: true },
  ];

  const trees: LandscapeTree[] = [
    { id: 't1', xM: 13.6, yM: 2.2, radiusM: 1.35, variant: 1 },
    { id: 't2', xM: 13.9, yM: 5.5, radiusM: 1.55, variant: 2 },
    { id: 't3', xM: 13.0, yM: 7.7, radiusM: 0.95, variant: 3 },
    { id: 't4', xM: 10.7, yM: -1.3, radiusM: 1.25, variant: 2 },
    { id: 't5', xM: -1.1, yM: 14.3, radiusM: 1.35, variant: 1 },
    { id: 't6', xM: 10.2, yM: 16.4, radiusM: 1.05, variant: 3 },
    { id: 't7', xM: 11.7, yM: 16.5, radiusM: 0.95, variant: 1 },
  ];

  return {
    gridsX,
    gridsY,
    columns,
    walls,
    openings,
    rooms,
    trees,
    roofOverhangM: 0.72,
        cellAssignments: {},
    furniture: buildReferenceVillaFurniture(),
    staircases: [
      createStaircaseFromCatalog('dogleg', 4.85, 6.1, 'r-stair', {
        flightWidthM: 1.02,
        wellGapM: 0.14,
        treadMm: 260,
        riserMm: 175,
        floorHeightM: 3.15,
        turnDirection: 'CW',
        showStepNumbers: true,
        showCutLine: true,
      }),
    ],
    labelOffsets: {},
    legendPos: { xM: 13.7, yM: 10.6 },
  };
}

export function createReferenceVillaProject(): ProjectState {
  const site: SiteConfig = {
    projectName: 'Tropical Courtyard Villa',
    clientName: 'Private Residence',
    location: 'Kottarakkara, Kerala',
    architectName: import.meta.env.VITE_DEFAULT_ARCHITECT_NAME || 'ArchiStudio Practice',
    licenseNo: import.meta.env.VITE_DEFAULT_LICENSE_NO || 'REG-GR-A / KERALA',
    drawingNo: 'AR-GF-01',
    scaleText: '1:100 @ A3',
    plotWidthM: 15.2,
    plotLengthM: 17.8,
    houseWidthM: 8.2,
    houseLengthM: 14.6,
    floorsCount: 1,
    groundTargetSqFt: 1520,
    firstTargetSqFt: 0,
    frontFacing: 'W',
    northAngle: -90,
    boundaries: { N: 'Neighbor', S: 'Neighbor', E: 'Open Land', W: 'Road' },
    setbacks: { front: 3.0, rear: 1.4, left: 1.2, right: 1.8 },
    windDirection: 'SW',
    westSunIntensity: 'high',
    vastuEnabled: true,
    courtyardEnabled: true,
    westBufferEnabled: true,
    crossVentilationPriority: true,
    clientNotes: 'Minimalist tropical Kerala courtyard house with central Nadumuttam pebbles, warm teak wood dining, wet-zone service spine, interlocking paver car porch, and strong cross-ventilation.',
    plotCorners: {
      nw: [0.4, -1.5],
      ne: [13.2, -1.5],
      se: [13.2, 16.4],
      sw: [-0.8, 16.4],
    },
  };

  const rooms: RoomNode[] = [
    { id: 'r-porch', number: 12, name: 'Car Porch', category: 'car_porch', floor: 'ground', zone: 'public', sizePreset: 'Large', targetSqFt: 185, needsWindow: false, isMainEntrance: false, lock: 'NW', x: 0.16, y: 0.78 },
    { id: 'r-sitout', number: 1, name: 'Sit Out', category: 'sitout', floor: 'ground', zone: 'public', sizePreset: 'Small', targetSqFt: 90, needsWindow: false, isMainEntrance: true, lock: 'FREE', x: 0.42, y: 0.84 },
    { id: 'r-living', number: 2, name: 'Living', category: 'living', floor: 'ground', zone: 'public', sizePreset: 'Large', targetSqFt: 145, needsWindow: true, isMainEntrance: false, lock: 'FREE', x: 0.34, y: 0.61 },
    { id: 'r-stair', number: 10, name: 'Staircase', category: 'staircase', floor: 'ground', zone: 'semi-public', sizePreset: 'Small', targetSqFt: 95, needsWindow: true, isMainEntrance: false, lock: 'W', x: 0.32, y: 0.42 },
    { id: 'r-bath-c', number: 5, name: 'Toilet', category: 'toilet', floor: 'ground', zone: 'service', sizePreset: 'XS', targetSqFt: 45, needsWindow: true, isMainEntrance: false, lock: 'FREE', x: 0.3, y: 0.28 },
    { id: 'r-bed2', number: 3, name: 'Bedroom 2', category: 'bedroom', floor: 'ground', zone: 'private', sizePreset: 'Medium', targetSqFt: 135, needsWindow: true, isMainEntrance: false, lock: 'FREE', x: 0.34, y: 0.14 },
    { id: 'r-kitchen', number: 9, name: 'Kitchen', category: 'kitchen', floor: 'ground', zone: 'service', sizePreset: 'Medium', targetSqFt: 165, needsWindow: true, isMainEntrance: false, lock: 'SE', x: 0.72, y: 0.14 },
    { id: 'r-pantry', number: 8, name: 'Pantry', category: 'pantry', floor: 'ground', zone: 'service', sizePreset: 'XS', targetSqFt: 58, needsWindow: false, isMainEntrance: false, lock: 'FREE', x: 0.74, y: 0.29 },
    { id: 'r-dining', number: 7, name: 'Dining', category: 'dining', floor: 'ground', zone: 'semi-public', sizePreset: 'Medium', targetSqFt: 115, needsWindow: true, isMainEntrance: false, lock: 'FREE', x: 0.74, y: 0.43 },
    { id: 'r-courtyard', number: 6, name: 'Courtyard', category: 'courtyard', floor: 'ground', zone: 'courtyard', sizePreset: 'Small', targetSqFt: 65, needsWindow: true, isMainEntrance: false, lock: 'CENTER', x: 0.72, y: 0.57 },
    { id: 'r-t1', number: 5, name: 'Master Toilet', category: 'toilet', floor: 'ground', zone: 'service', sizePreset: 'XS', targetSqFt: 58, needsWindow: true, isMainEntrance: false, lock: 'FREE', x: 0.74, y: 0.69 },
    { id: 'r-dress', number: 4, name: 'Dress', category: 'dress', floor: 'ground', zone: 'private', sizePreset: 'XS', targetSqFt: 52, needsWindow: false, isMainEntrance: false, lock: 'FREE', x: 0.74, y: 0.79 },
    { id: 'r-master', number: 3, name: 'Master Bed', category: 'master_bedroom', floor: 'ground', zone: 'private', sizePreset: 'Large', targetSqFt: 145, needsWindow: true, isMainEntrance: false, lock: 'SW', x: 0.74, y: 0.89 },
  ];

  const matrix: Record<string, MatrixRelation> = {};
  const setRel = (a: string, b: string, val: MatrixRelation) => {
    matrix[makeMatrixKey(a, b)] = val;
  };
  setRel('r-porch', 'r-sitout', 'S');
  setRel('r-sitout', 'r-living', 'S');
  setRel('r-living', 'r-stair', 'W');
  setRel('r-living', 'r-courtyard', 'S');
  setRel('r-courtyard', 'r-dining', 'S');
  setRel('r-dining', 'r-pantry', 'S');
  setRel('r-pantry', 'r-kitchen', 'S');
  setRel('r-bed2', 'r-bath-c', 'S');
  setRel('r-master', 'r-dress', 'S');
  setRel('r-dress', 'r-t1', 'S');
  setRel('r-kitchen', 'r-t1', 'I');
  setRel('r-kitchen', 'r-bath-c', 'I');

  return {
    site,
    activeFloor: 'ground',
    groundCompleted: true,
    rooms,
    matrix,
    sketches: [],
    snapshots: [],
    massing: buildReferenceVillaCAD().rooms
      .filter((r) => rooms.some((rn) => rn.id === r.id))
      .map((r) => ({ roomId: r.id, xM: r.xM, yM: r.yM, wM: r.wM, hM: r.hM, lockArea: false, locked: false })),
    cad: buildReferenceVillaCAD(),
    floorStore: {},
    presetId: 'kerala-villa',
  };
}


export function createBlankProject(): ProjectState {
  return {
    site: {
      projectName: '',
      clientName: '',
      location: '',
      architectName: import.meta.env.VITE_DEFAULT_ARCHITECT_NAME || '',
      licenseNo: import.meta.env.VITE_DEFAULT_LICENSE_NO || '',
      drawingNo: 'AR-GF-01',
      scaleText: '1:100 @ A3',
      plotWidthM: 0,
      plotLengthM: 0,
      houseWidthM: 0,
      houseLengthM: 0,
      floorsCount: 1,
      groundTargetSqFt: 0,
      firstTargetSqFt: 0,
      frontFacing: 'E',
      northAngle: 0,
      boundaries: { N: 'None', S: 'None', E: 'None', W: 'None' },
      setbacks: { front: 3.0, rear: 1.5, left: 1.2, right: 1.2 },
      windDirection: 'SW',
      westSunIntensity: 'high',
      vastuEnabled: true,
      courtyardEnabled: false,
      westBufferEnabled: true,
      crossVentilationPriority: true,
      clientNotes: '',
      plotCorners: {
        nw: [-1.5, -1.5],
        ne: [11.5, -1.5],
        se: [11.5, 11.5],
        sw: [-1.5, 11.5],
      },
    },
    activeFloor: 'ground',
    groundCompleted: false,
    rooms: [],
    matrix: {},
    sketches: [],
    snapshots: [],
    massing: [],
    cad: {
      gridsX: [],
      gridsY: [],
      columns: [],
      walls: [],
      openings: [],
      rooms: [],
      trees: [],
      roofOverhangM: 0.6,
      cellAssignments: {},
      furniture: [],
      staircases: [],
      labelOffsets: {},
    },
    floorStore: {},
    presetId: 'blank',
  };
}
