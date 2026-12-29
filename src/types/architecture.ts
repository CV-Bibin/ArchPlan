export type CardinalDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export type RoadSide = 'N' | 'E' | 'S' | 'W';
export type PositionLock = 'FREE' | 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'CENTER';
export type FloorLevel = 'ground' | 'first';
export type RoomZone = 'public' | 'semi-public' | 'private' | 'service' | 'courtyard';
export type BoundaryCondition = 'Road' | 'Neighbor' | 'Open Land' | 'Compound Wall' | 'Water / Well' | 'None';

export type RoomCategory =
  | 'sitout'
  | 'foyer'
  | 'living'
  | 'family_living'
  | 'master_bedroom'
  | 'bedroom'
  | 'kitchen'
  | 'workarea'
  | 'pantry'
  | 'dining'
  | 'courtyard'
  | 'staircase'
  | 'pooja'
  | 'study'
  | 'office'
  | 'toilet'
  | 'dress'
  | 'store'
  | 'balcony'
  | 'car_porch';

export type SizePreset = 'XS' | 'Small' | 'Medium' | 'Large' | 'XL';
export type MatrixRelation = 'S' | 'W' | 'I' | '';

export interface PlotCorners {
  nw: [number, number];
  ne: [number, number];
  se: [number, number];
  sw: [number, number];
}

export interface SiteConfig {
  projectName: string;
  clientName: string;
  location: string;
  architectName: string;
  licenseNo: string;
  drawingNo: string;
  scaleText: string;
  // Clean 0 = not yet entered (no fake prefilled numbers on blank project!)
  plotWidthM: number;
  plotLengthM: number;
  houseWidthM: number;
  houseLengthM: number;
  floorsCount: 1 | 2;
  groundTargetSqFt: number;
  firstTargetSqFt: number;
  frontFacing: RoadSide;
  northAngle: number;
  boundaries: {
    N: BoundaryCondition;
    S: BoundaryCondition;
    E: BoundaryCondition;
    W: BoundaryCondition;
  };
  setbacks: {
    front: number;
    rear: number;
    left: number;
    right: number;
  };
  windDirection: CardinalDirection;
  westSunIntensity: 'high' | 'moderate' | 'shaded';
  vastuEnabled: boolean;
  courtyardEnabled: boolean;
  westBufferEnabled: boolean;
  crossVentilationPriority: boolean;
  clientNotes: string;
  plotCorners: PlotCorners;
}

export interface RoomNode {
  id: string;
  number: number;
  name: string;
  category: RoomCategory;
  floor: FloorLevel;
  zone: RoomZone;
  sizePreset: SizePreset;
  targetSqFt: number;
  needsWindow: boolean;
  isMainEntrance: boolean;
  lock: PositionLock;
  x: number; // normalized 0..1 inside house envelope
  y: number;
  vx?: number;
  vy?: number;
  isStairVoid?: boolean;
  excludeFromArea?: boolean;
  hidden?: boolean; // shelved in Stage 03 so user can add back later
}

export interface SketchStroke {
  id: string;
  layer: 1 | 2 | 3;
  tool: 'pen' | 'marker';
  color: string;
  width: number;
  points: { x: number; y: number }[];
}

export type StageId = 1 | 2 | 3 | 4 | 5;

// ---------------- STAGE 3: PROPORTIONAL RECTANGULAR MASSING ----------------

export type RoomShapeKind =
  | 'rect'
  | 'l_ne'
  | 'l_nw'
  | 'l_se'
  | 'l_sw'
  | 'u_shape'
  | 't_shape'
  | 'chamfer'
  | 'circle'
  | 'semicircle'
  | 'triangle'
  | 'trapezoid'
  | 'octagon'
  | 'custom';

export interface MassingBlock {
  roomId: string;
  xM: number; // bounding-box top-left X in meters
  yM: number; // bounding-box top-left Y in meters
  wM: number; // bounding-box width in meters
  hM: number; // bounding-box depth/height in meters
  polygon?: [number, number][]; // optional custom polygon vertices [[x,y], ...] for L-shape / U-shape / T-shape / angled / custom shapes
  shapeKind?: RoomShapeKind;
  lockArea?: boolean;
  locked?: boolean;
  isStairVoid?: boolean;
  excludeFromArea?: boolean;
  hidden?: boolean; // shelved in Stage 03 so user can add back later
}

export interface LayoutSnapshot {
  id: string;
  label: string;
  timestamp: string;
  vastuScore: number;
  climateScore: number;
  rooms: Pick<RoomNode, 'id' | 'x' | 'y' | 'targetSqFt' | 'lock' | 'zone' | 'name'>[];
}

export interface GridLine {
  id: string;
  label: string;
  axis: 'x' | 'y';
  posM: number;
}

export interface StructuralColumn {
  id: string;
  label: string;
  xM: number;
  yM: number;
  wM: number;
  dM: number;
  shape: 'rect' | 'round';
}

export type WallType = 'exterior' | 'interior' | 'cavity' | 'low' | 'jali' | 'railing';
export type WallMaterial = 'laterite' | 'brick' | 'porotherm' | 'solid_block' | 'glass' | 'jali' | 'railing';

export interface WallSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thicknessM: number;
  heightM: number;
  type: WallType;
  material: WallMaterial;
  railingStyle?: HandrailStyle;
}

export type OpeningType = 'main_door' | 'door' | 'sliding_door' | 'arch' | 'window' | 'ventilator' | 'jali_screen';

export interface WallOpening {
  id: string;
  wallId: string;
  tag: string;
  type: OpeningType;
  offsetM: number;
  widthM: number;
  heightM: number;
  sillM: number;
  flipSide: 1 | -1;
  flipHinge: 1 | -1;
}

export type FloorFinish =
  | 'teak'
  | 'walnut'
  | 'oak'
  | 'vitrified'
  | 'marble_grid'
  | 'wet_tile'
  | 'terracotta'
  | 'pebble'
  | 'paver'
  | 'granite'
  | 'concrete'
  | 'solid';

export interface PlanRoomZone {
  id: string;
  number: number;
  name: string;
  category: RoomCategory;
  zone: RoomZone;
  xM: number;
  yM: number;
  wM: number;
  hM: number;
  polygon?: [number, number][]; // exact polygon vertices for L-shape / custom room shapes
  shapeKind?: RoomShapeKind;
  exactAreaSqM?: number; // exact non-bounding-box area (e.g. merged L-shaped grid bays)
  isStairVoid?: boolean; // true on upper floor for carried GF stairwell opening (not double-counted)
  excludeFromArea?: boolean; // true for open-to-below voids / cutouts excluded from floor slab area
  floorFinish: FloorFinish;
  floorColor?: string; // Custom per-room floor tint/color override
  floorRotate?: 0 | 90; // Plank/tile grain orientation (0° horizontal, 90° vertical)
  levelM: number;
  showFurniture: boolean;
}

export type LandscapeKind =
  | 'canopy_lush'
  | 'canopy_oak'
  | 'palm_coconut'
  | 'palm_fan'
  | 'cypress_cluster'
  | 'flowering_tree'
  | 'bush_cluster'
  | 'hedge_strip'
  | 'potted_plant'
  | 'planter_strip'
  | 'koi_pond'
  | 'swimming_pool'
  | 'stepping_stones'
  | 'lawn_patch'
  | 'gazebo_deck'
  | 'outdoor_seating';

export interface LandscapeTree {
  id: string;
  xM: number;
  yM: number;
  radiusM: number;
  variant: 1 | 2 | 3;
  kind?: LandscapeKind;
  rotationDeg?: number;
  color?: string;
  label?: string;
}

export type FurnitureCategory =
  | 'living'
  | 'bedroom'
  | 'dining'
  | 'kitchen'
  | 'bath'
  | 'circulation'
  | 'outdoor'
  | 'vehicles';

export type FurnitureKind =
  | 'sofa_3'
  | 'sofa_2'
  | 'l_sofa'
  | 'armchair'
  | 'coffee_table'
  | 'tv_unit'
  | 'rug'
  | 'king_bed'
  | 'queen_bed'
  | 'single_bed'
  | 'nightstand'
  | 'wardrobe'
  | 'study_desk'
  | 'dining_6'
  | 'dining_4'
  | 'dining_8'
  | 'bar_stool'
  | 'crockery'
  | 'counter_straight'
  | 'counter_l'
  | 'counter_u'
  | 'hob_4'
  | 'sink_double'
  | 'fridge'
  | 'washing_machine'
  | 'wc'
  | 'washbasin'
  | 'shower_zone'
  | 'bathtub'
  | 'stair_dogleg'
  | 'stair_straight'
  | 'entry_steps'
  | 'pooja_altar'
  | 'courtyard_shrub'
  | 'planter_box'
  | 'veranda_bench'
  | 'car_sedan'
  | 'car_suv'
  | 'scooter';

export interface FurnitureItem {
  id: string;
  kind: FurnitureKind;
  label: string;
  category: FurnitureCategory;
  roomId?: string;
  xM: number;
  yM: number;
  wM: number;
  dM: number;
  rotationDeg: number;
  flipX?: boolean;
  locked?: boolean;
  zIndex?: number;
}

export type StaircaseType =
  | 'straight'
  | 'dogleg'
  | 'l_shaped'
  | 'open_well'
  | 'winder_l'
  | 'winder_u'
  | 'spiral'
  | 'curved'
  | 'bifurcated'
  | 'plinth_steps';

export interface StaircaseItem {
  id: string;
  label: string;
  type: StaircaseType;
  roomId?: string;
  xM: number; // center X in meters
  yM: number; // center Y in meters
  rotationDeg: number; // 0, 90, 180, 270 or continuous
  turnDirection: 'CW' | 'CCW'; // Clockwise (Vastu-recommended) vs Counter-Clockwise
  floorHeightM: number; // floor-to-floor height (e.g. 3.15m)
  riserMm: number; // target riser height (150-190mm)
  treadMm: number; // tread/going depth (230-320mm)
  flightWidthM: number; // clear flight width (0.85-1.50m)
  wellGapM: number; // central well gap / spiral pole diameter in meters
  firstFlightRatio: number; // 0.3..0.7 split ratio between Flight 1 and Flight 2 (auto mode)
  midLandingM: number; // optional mid-landing length for straight flights (0 = none)
  // Detailed Manual Staircase Engineering Overrides
  useManualSteps?: boolean; // true = exact flight1Steps / flight2Steps / landingSteps control!
  flight1Steps?: number; // exact number of treads in Flight 1
  flight2Steps?: number; // exact number of treads in Flight 2 (or upper wings)
  flight3Steps?: number; // exact number of treads in middle flight (Open-Well 3-flight)
  landingWidthM?: number; // exact landing depth/width in meters (independent of flight width)
  landingSteps?: number; // steps ON the landing: 0 = flat, 1 = split riser, 2..4 = stepped/winder landing!
  flight2WidthM?: number; // optional independent Flight 2 width in meters
  showCutLine: boolean; // architectural 1.5m diagonal break line
  showStepNumbers: boolean; // numbered treads 1, 2, 3...
  showHandrail: boolean;
  mode: 'up' | 'down'; // 'up' on Ground Floor, 'down' on upper floor
  locked?: boolean;
}

export type HandrailStyle = 'glass_wood' | 'steel' | 'parapet';

export interface FloorCutout {
  id: string;
  label: string;
  xM: number;
  yM: number;
  wM: number;
  hM: number;
  polygon?: [number, number][]; // optional custom polygon cutout (defaults to rectangle xM,yM,wM,hM)
  /** Per-edge guardrail toggle (rect order: [Top/N, Right/E, Bottom/S, Left/W]; polygon order: edge i -> i+1) */
  railingEdges: boolean[];
  railingStyle: HandrailStyle;
  railingHeightM: number;
  excludeFromArea: boolean;
  linkedStairId?: string;
}

export interface CADFloorPlan {
  gridsX: GridLine[];
  gridsY: GridLine[];
  columns: StructuralColumn[];
  walls: WallSegment[];
  openings: WallOpening[];
  rooms: PlanRoomZone[];
  trees: LandscapeTree[];
  roofOverhangM: number;
  cellAssignments: Record<string, string | null>;
  furniture: FurnitureItem[];
  staircases: StaircaseItem[];
  cutouts?: FloorCutout[];
  labelOffsets: Record<string, { dxM: number; dyM: number }>;
  legendPos?: { xM: number; yM: number };
}

export type RenderTheme = 'presentation' | 'watercolor_ink' | 'editorial_minimal' | 'isometric_3d' | 'cad_working' | 'blueprint' | 'tracing';

export interface FloorDesignData {
  rooms: RoomNode[];
  matrix: Record<string, MatrixRelation>;
  sketches: SketchStroke[];
  snapshots: LayoutSnapshot[];
  massing: MassingBlock[];
  cad: CADFloorPlan;
}

export interface ProjectState {
  site: SiteConfig;
  activeFloor: FloorLevel;
  groundCompleted: boolean;
  /** Live active-floor working fields */
  rooms: RoomNode[];
  matrix: Record<string, MatrixRelation>;
  sketches: SketchStroke[];
  snapshots: LayoutSnapshot[];
  massing: MassingBlock[];
  cad: CADFloorPlan;
  /** Stored snapshot of each floor for seamless Ground <-> First floor switching in G+1 projects */
  floorStore: Partial<Record<FloorLevel, FloorDesignData>>;
  presetId: 'blank' | 'kerala-villa';
}

export interface AIConfig {
  apiKey: string;
  model: string;
  fallbackModel: string;
  baseUrl: string;
  source: 'localStorage' | 'env' | 'none';
}

export interface AIAuditResponse {
  summary: string;
  vastuScore: number;
  climateScore: number;
  circulationScore: number;
  structuralScore: number;
  highlights: string[];
  warnings: string[];
  suggestions: string[];
  roomPositions?: Record<string, { x: number; y: number; reason?: string }>;
  providerLabel: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}
