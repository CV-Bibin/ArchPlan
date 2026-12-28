import React from 'react';
import { CADFloorPlan, LandscapeKind, LandscapeTree, RenderTheme, SiteConfig } from '../types/architecture';

export interface LandscapeCatalogEntry {
  kind: LandscapeKind;
  label: string;
  group: 'Trees & Palms' | 'Plants & Hedges' | 'Water & Outdoor';
  defaultRadiusM: number;
  defaultColor: string;
  desc: string;
}

export const LANDSCAPE_CATALOG: LandscapeCatalogEntry[] = [
  { kind: 'canopy_lush', label: 'Watercolor Lush Tree', group: 'Trees & Palms', defaultRadiusM: 1.45, defaultColor: '#6f8f4e', desc: 'Multi-layered lush watercolor tree canopy with ink outline' },
  { kind: 'canopy_oak', label: 'Broad Shade Tree', group: 'Trees & Palms', defaultRadiusM: 1.75, defaultColor: '#587846', desc: 'Large tropical shade tree with radial branches' },
  { kind: 'palm_coconut', label: 'Coconut / Areca Palm', group: 'Trees & Palms', defaultRadiusM: 1.35, defaultColor: '#4f7a3e', desc: 'Radiating Kerala tropical palm fronds' },
  { kind: 'palm_fan', label: 'Ornamental Fan Palm', group: 'Trees & Palms', defaultRadiusM: 1.05, defaultColor: '#628a4f', desc: 'Compact starburst fan palm for corners & courtyards' },
  { kind: 'cypress_cluster', label: 'Cypress / Conifer', group: 'Trees & Palms', defaultRadiusM: 0.9, defaultColor: '#3f623d', desc: 'Dense architectural vertical conifer cluster' },
  { kind: 'flowering_tree', label: 'Flowering Tree', group: 'Trees & Palms', defaultRadiusM: 1.3, defaultColor: '#d9777b', desc: 'Tropical Plumeria / Gulmohar blossom canopy' },

  { kind: 'bush_cluster', label: 'Garden Shrubs', group: 'Plants & Hedges', defaultRadiusM: 0.72, defaultColor: '#7b9a54', desc: 'Layered foliage shrub cluster' },
  { kind: 'hedge_strip', label: 'Trimmed Hedge', group: 'Plants & Hedges', defaultRadiusM: 1.25, defaultColor: '#567844', desc: 'Linear boundary privacy hedge (rotatable)' },
  { kind: 'potted_plant', label: 'Indoor Potted Plant', group: 'Plants & Hedges', defaultRadiusM: 0.36, defaultColor: '#4d7c42', desc: 'Indoor fiddle-leaf / monstera pot for living/foyer/balcony' },
  { kind: 'planter_strip', label: 'Planter Bed', group: 'Plants & Hedges', defaultRadiusM: 1.05, defaultColor: '#648548', desc: 'Architectural masonry planter box with foliage' },

  { kind: 'koi_pond', label: 'Lily / Koi Pond', group: 'Water & Outdoor', defaultRadiusM: 1.35, defaultColor: '#6ab6c4', desc: 'Organic garden water body with lily pads' },
  { kind: 'swimming_pool', label: 'Plunge Pool / Tub', group: 'Water & Outdoor', defaultRadiusM: 1.85, defaultColor: '#5fb4d4', desc: 'Architectural rectangular plunge pool / deck water feature' },
  { kind: 'stepping_stones', label: 'Stepping Stones', group: 'Water & Outdoor', defaultRadiusM: 1.35, defaultColor: '#a8a29e', desc: 'Natural stone garden walkway path' },
  { kind: 'lawn_patch', label: 'Watercolor Lawn', group: 'Water & Outdoor', defaultRadiusM: 1.9, defaultColor: '#a4be7b', desc: 'Organic soft grass wash patch' },
  { kind: 'gazebo_deck', label: 'Timber Deck / Pergola', group: 'Water & Outdoor', defaultRadiusM: 1.65, defaultColor: '#b99770', desc: 'Slatted timber outdoor deck or pergola shadow' },
  { kind: 'outdoor_seating', label: 'Patio / Firepit Set', group: 'Water & Outdoor', defaultRadiusM: 1.15, defaultColor: '#8d7b68', desc: 'Round patio table / firepit with 4 garden chairs' },
];

export function resolveLandscapeKind(tree: LandscapeTree): LandscapeKind {
  if (tree.kind) return tree.kind;
  if (tree.variant === 2) return 'canopy_oak';
  if (tree.variant === 3) return 'bush_cluster';
  return 'canopy_lush';
}

function organicPoly(r: number, lobes: number, seed: number, jitterAmp = 0.14): string {
  const pts: string[] = [];
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const wave =
      Math.sin(a * 3 + seed) * (jitterAmp * 0.65) +
      Math.cos(a * 5 - seed * 1.7) * (jitterAmp * 0.45);
    const rad = r * (1 + wave);
    pts.push(`${(Math.cos(a) * rad).toFixed(1)},${(Math.sin(a) * rad).toFixed(1)}`);
  }
  return pts.join(' ');
}

interface LandscapeIconSVGProps {
  item: LandscapeTree;
  pxPerM: number;
  theme: RenderTheme;
  selected?: boolean;
  interactive?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
}

export const LandscapeIconSVG: React.FC<LandscapeIconSVGProps> = ({
  item,
  pxPerM,
  theme,
  selected = false,
  interactive = false,
  onPointerDown,
}) => {
  const kind = resolveLandscapeKind(item);
  const cx = item.xM * pxPerM;
  const cy = item.yM * pxPerM;
  const r = Math.max(10, item.radiusM * pxPerM);
  const rot = item.rotationDeg || 0;
  const seed = (item.variant || 1) * 2.1 + (item.id.charCodeAt(item.id.length - 1) % 7);

  const isWatercolor = theme === 'watercolor_ink';
  const isEditorial = theme === 'editorial_minimal';
  const isPres = theme === 'presentation' || theme === 'tracing';
  const isBlueprint = theme === 'blueprint';
  const isLineArt = isEditorial || theme === 'cad_working' || isBlueprint;

  const ink = isBlueprint ? '#94a3b8' : isEditorial ? '#334155' : '#1f2937';
  const baseCol = item.color || LANDSCAPE_CATALOG.find((c) => c.kind === kind)?.defaultColor || '#6f8f4e';

  const drawBody = () => {
    switch (kind) {
      case 'canopy_lush': {
        if (isLineArt) {
          return (
            <g fill="none" stroke={ink} strokeWidth="0.95" opacity="0.72">
              <polygon points={organicPoly(r, 26, seed, 0.12)} fill={isEditorial ? 'rgba(255,255,255,0.45)' : 'none'} />
              <polygon points={organicPoly(r * 0.62, 16, seed + 1.1, 0.14)} strokeOpacity="0.45" strokeDasharray="2 2" />
              <circle r={r * 0.12} fill={ink} opacity="0.4" />
            </g>
          );
        }
        return (
          <g>
            {/* Soft cast shadow */}
            <circle cx={r * 0.15} cy={r * 0.18} r={r * 0.9} fill="rgba(30,38,24,0.22)" />
            {/* Deep outer watercolor wash */}
            <polygon points={organicPoly(r, 24, seed, 0.14)} fill={isWatercolor ? baseCol : '#5b6656'} opacity={isWatercolor ? 0.78 : 0.64} />
            {/* Mid lush olive canopy blob */}
            <polygon points={organicPoly(r * 0.76, 18, seed + 1.4, 0.15)} fill={isWatercolor ? '#96b365' : '#7b8773'} opacity="0.72" transform={`translate(${-r * 0.08}, ${-r * 0.08})`} />
            {/* Sunlit top-left watercolor highlight */}
            <circle cx={-r * 0.22} cy={-r * 0.22} r={r * 0.42} fill={isWatercolor ? '#c3d98c' : '#9eab95'} opacity="0.62" />
            {/* Deep shadow crescent bottom-right */}
            <path d={`M ${r * 0.25} ${-r * 0.55} A ${r * 0.75} ${r * 0.75} 0 0 1 ${-r * 0.45} ${r * 0.55} A ${r * 0.68} ${r * 0.68} 0 0 0 ${r * 0.25} ${-r * 0.55} Z`} fill="#2d4421" opacity="0.28" />
            {/* Signature hand-drawn offset ink outline ring (inspired by watercolor_ink reference!) */}
            {isWatercolor && (
              <polygon
                points={organicPoly(r * 0.98, 28, seed + 0.5, 0.11)}
                fill="none"
                stroke="#1f2937"
                strokeWidth="1.05"
                opacity="0.72"
                transform={`translate(${r * 0.04}, ${-r * 0.03})`}
              />
            )}
          </g>
        );
      }

      case 'canopy_oak': {
        if (isLineArt) {
          return (
            <g fill="none" stroke={ink} strokeWidth="0.9" opacity="0.75">
              <polygon points={organicPoly(r, 32, seed, 0.16)} />
              {Array.from({ length: 8 }).map((_, i) => {
                const a = (i / 8) * Math.PI * 2 + 0.2;
                return <line key={i} x1={Math.cos(a) * r * 0.12} y1={Math.sin(a) * r * 0.12} x2={Math.cos(a) * r * 0.78} y2={Math.sin(a) * r * 0.78} strokeOpacity="0.45" />;
              })}
              <circle r="2.2" fill={ink} />
            </g>
          );
        }
        return (
          <g>
            <circle cx={r * 0.16} cy={r * 0.2} r={r * 0.88} fill="rgba(25,35,20,0.24)" />
            <polygon points={organicPoly(r, 30, seed, 0.15)} fill={isWatercolor ? '#4c6d39' : '#535e50'} opacity="0.76" />
            <polygon points={organicPoly(r * 0.72, 22, seed + 2.0, 0.14)} fill={isWatercolor ? '#7fa053' : '#7a8774'} opacity="0.74" />
            <circle cx={-r * 0.18} cy={-r * 0.18} r={r * 0.34} fill={isWatercolor ? '#b4cc7a' : '#a4b09d'} opacity="0.6" />
            {Array.from({ length: 10 }).map((_, i) => {
              const a = (i / 10) * Math.PI * 2;
              return <line key={i} x1={Math.cos(a) * r * 0.14} y1={Math.sin(a) * r * 0.14} x2={Math.cos(a) * r * 0.84} y2={Math.sin(a) * r * 0.84} stroke="#23311d" strokeWidth="0.75" opacity="0.35" />;
            })}
            {isWatercolor && <polygon points={organicPoly(r * 1.01, 30, seed + 0.3, 0.13)} fill="none" stroke="#1e293b" strokeWidth="1" opacity="0.65" />}
          </g>
        );
      }

      case 'palm_coconut':
      case 'palm_fan': {
        const fronds = kind === 'palm_coconut' ? 9 : 13;
        const frondW = kind === 'palm_coconut' ? r * 0.24 : r * 0.16;
        return (
          <g>
            {!isLineArt && <circle cx={r * 0.12} cy={r * 0.15} r={r * 0.78} fill="rgba(25,35,20,0.16)" />}
            {Array.from({ length: fronds }).map((_, i) => {
              const aDeg = (i / fronds) * 360 + (seed * 17) % 30;
              const len = r * (0.86 + ((i * 7) % 3) * 0.06);
              return (
                <g key={i} transform={`rotate(${aDeg})`}>
                  <path
                    d={`M 0 0 Q ${len * 0.45} ${-frondW} ${len} 0 Q ${len * 0.45} ${frondW} 0 0 Z`}
                    fill={isLineArt ? (isEditorial ? 'rgba(255,255,255,0.5)' : 'none') : i % 2 === 0 ? baseCol : '#82a356'}
                    fillOpacity={isLineArt ? 1 : 0.78}
                    stroke={isLineArt ? ink : '#26381e'}
                    strokeWidth={isLineArt ? 0.85 : 0.7}
                  />
                  <line x1="0" y1="0" x2={len * 0.94} y2="0" stroke={isLineArt ? ink : '#23361b'} strokeWidth="0.75" opacity="0.65" />
                </g>
              );
            })}
            <circle r={r * 0.12} fill={isLineArt ? ink : '#4e3b28'} opacity="0.8" />
          </g>
        );
      }

      case 'cypress_cluster': {
        const spikes = 18;
        const pts: string[] = [];
        for (let i = 0; i < spikes * 2; i++) {
          const a = (i / (spikes * 2)) * Math.PI * 2;
          const rad = i % 2 === 0 ? r : r * 0.62;
          pts.push(`${(Math.cos(a) * rad).toFixed(1)},${(Math.sin(a) * rad).toFixed(1)}`);
        }
        return (
          <g>
            {!isLineArt && <circle cx={r * 0.12} cy={r * 0.14} r={r * 0.85} fill="rgba(20,35,20,0.22)" />}
            <polygon points={pts.join(' ')} fill={isLineArt ? 'none' : baseCol} fillOpacity="0.82" stroke={isLineArt ? ink : '#1f351e'} strokeWidth="0.9" />
            <circle r={r * 0.42} fill={isLineArt ? 'none' : '#739860'} stroke={isLineArt ? ink : 'none'} strokeWidth="0.6" opacity="0.75" />
            <circle r={r * 0.12} fill={isLineArt ? ink : '#253c24'} />
          </g>
        );
      }

      case 'flowering_tree': {
        const blossoms = [
          [-0.35, -0.25], [0.28, -0.32], [0.36, 0.18], [-0.24, 0.34], [0.02, -0.05], [-0.46, 0.08], [0.1, 0.42],
        ];
        return (
          <g>
            {!isLineArt && <circle cx={r * 0.14} cy={r * 0.16} r={r * 0.85} fill="rgba(35,30,30,0.2)" />}
            <polygon points={organicPoly(r, 24, seed, 0.14)} fill={isLineArt ? 'none' : '#749454'} fillOpacity="0.76" stroke={isLineArt ? ink : '#2b3f22'} strokeWidth="0.9" />
            {blossoms.map(([bx, by], i) => (
              <circle
                key={i}
                cx={bx * r}
                cy={by * r}
                r={r * (0.14 + (i % 3) * 0.03)}
                fill={isLineArt ? 'none' : i % 2 === 0 ? baseCol : '#f6c5c9'}
                stroke={isLineArt ? '#d9777b' : '#ffffff'}
                strokeWidth="0.65"
                opacity="0.9"
              />
            ))}
          </g>
        );
      }

      case 'bush_cluster':
        return (
          <g>
            {!isLineArt && <circle cx={r * 0.1} cy={r * 0.12} r={r * 0.85} fill="rgba(25,38,20,0.18)" />}
            <polygon points={organicPoly(r, 16, seed, 0.18)} fill={isLineArt ? 'none' : baseCol} fillOpacity="0.75" stroke={isLineArt ? ink : '#2d4024'} strokeWidth="0.85" />
            {!isLineArt && <circle cx={-r * 0.18} cy={-r * 0.18} r={r * 0.42} fill="#b2ca7d" opacity="0.58" />}
          </g>
        );

      case 'hedge_strip': {
        const hw = r * 1.4;
        const hh = r * 0.42;
        return (
          <g>
            {!isLineArt && <rect x={-hw + 2} y={-hh + 3} width={hw * 2} height={hh * 2} rx={hh} fill="rgba(20,32,18,0.2)" />}
            <rect x={-hw} y={-hh} width={hw * 2} height={hh * 2} rx={hh} fill={isLineArt ? 'none' : baseCol} fillOpacity="0.82" stroke={isLineArt ? ink : '#263820'} strokeWidth="1" />
            {[-0.65, -0.22, 0.22, 0.65].map((fx, i) => (
              <circle key={i} cx={fx * hw} cy={0} r={hh * 0.72} fill={isLineArt ? 'none' : '#8caf62'} stroke={isLineArt ? ink : 'none'} strokeWidth="0.6" opacity="0.55" />
            ))}
          </g>
        );
      }

      case 'potted_plant': {
        const leaves = 7;
        return (
          <g>
            <circle r={r * 0.64} fill={isLineArt ? '#ffffff' : '#d6b892'} stroke={ink} strokeWidth="0.95" />
            <circle r={r * 0.46} fill={isLineArt ? 'none' : '#5e4934'} opacity="0.5" />
            {Array.from({ length: leaves }).map((_, i) => {
              const a = (i / leaves) * 360;
              return (
                <ellipse
                  key={i}
                  cx={r * 0.52}
                  cy="0"
                  rx={r * 0.45}
                  ry={r * 0.22}
                  transform={`rotate(${a})`}
                  fill={isLineArt ? 'none' : i % 2 === 0 ? baseCol : '#7ba65b'}
                  stroke={isLineArt ? ink : '#213a1c'}
                  strokeWidth="0.7"
                  opacity="0.9"
                />
              );
            })}
            <circle r={r * 0.14} fill={isLineArt ? ink : '#2a4d24'} />
          </g>
        );
      }

      case 'planter_strip': {
        const hw = r * 1.15;
        const hh = r * 0.36;
        return (
          <g>
            <rect x={-hw} y={-hh} width={hw * 2} height={hh * 2} rx="2" fill={isLineArt ? '#ffffff' : '#e5e0d8'} stroke={ink} strokeWidth="1.05" />
            <rect x={-hw + 3} y={-hh + 3} width={Math.max(4, hw * 2 - 6)} height={Math.max(4, hh * 2 - 6)} fill={isLineArt ? 'none' : '#78624d'} opacity="0.45" />
            {[-0.58, 0, 0.58].map((fx, i) => (
              <polygon
                key={i}
                points={organicPoly(hh * 0.85, 10, seed + i, 0.2)}
                transform={`translate(${fx * hw}, 0)`}
                fill={isLineArt ? 'none' : baseCol}
                stroke={isLineArt ? ink : '#2a4122'}
                strokeWidth="0.75"
                opacity="0.88"
              />
            ))}
          </g>
        );
      }

      case 'koi_pond': {
        return (
          <g>
            <polygon points={organicPoly(r, 20, seed + 0.4, 0.22)} fill={isLineArt ? 'none' : baseCol} fillOpacity="0.58" stroke={isLineArt ? ink : '#3b8294'} strokeWidth="1.2" />
            <polygon points={organicPoly(r * 0.72, 16, seed + 0.9, 0.18)} fill={isLineArt ? 'none' : '#96d5e0'} fillOpacity="0.45" stroke={isLineArt ? ink : '#ffffff'} strokeWidth="0.7" strokeDasharray="3 3" />
            {/* Lily pads */}
            {[[-0.32, -0.2], [0.28, 0.22], [-0.12, 0.35]].map(([lx, ly], i) => (
              <circle key={i} cx={lx * r} cy={ly * r} r={r * 0.16} fill={isLineArt ? 'none' : '#588547'} stroke={isLineArt ? ink : '#2d4b23'} strokeWidth="0.75" />
            ))}
          </g>
        );
      }

      case 'swimming_pool': {
        const hw = r * 1.2;
        const hh = r * 0.72;
        return (
          <g>
            {/* Coping edge */}
            <rect x={-hw - 4} y={-hh - 4} width={hw * 2 + 8} height={hh * 2 + 8} rx="2" fill={isLineArt ? '#ffffff' : '#edeae4'} stroke={ink} strokeWidth="0.95" />
            {/* Water surface */}
            <rect x={-hw} y={-hh} width={hw * 2} height={hh * 2} fill={isLineArt ? 'none' : baseCol} fillOpacity="0.65" stroke={isLineArt ? ink : '#2d7ea1'} strokeWidth="1" />
            {/* Water ripple lines */}
            <path d={`M ${-hw * 0.7} ${-hh * 0.25} Q ${-hw * 0.3} ${-hh * 0.45} ${hw * 0.1} ${-hh * 0.25} T ${hw * 0.7} ${-hh * 0.25}`} fill="none" stroke={isLineArt ? ink : '#ffffff'} strokeWidth="0.85" opacity="0.7" />
            <path d={`M ${-hw * 0.65} ${hh * 0.25} Q ${-hw * 0.2} ${hh * 0.05} ${hw * 0.25} ${hh * 0.25} T ${hw * 0.72} ${hh * 0.25}`} fill="none" stroke={isLineArt ? ink : '#ffffff'} strokeWidth="0.85" opacity="0.6" />
            {/* Corner entry steps */}
            {[0, 1, 2].map((i) => (
              <line key={i} x1={-hw + (i + 1) * 7} y1={-hh} x2={-hw + (i + 1) * 7} y2={-hh + hh * 0.55} stroke={isLineArt ? ink : '#ffffff'} strokeWidth="0.8" opacity="0.8" />
            ))}
          </g>
        );
      }

      case 'stepping_stones': {
        const stones = [
          [-0.85, -0.1, 0.38, 0.24],
          [-0.3, 0.12, 0.4, 0.25],
          [0.28, -0.08, 0.38, 0.24],
          [0.84, 0.1, 0.36, 0.23],
        ];
        return (
          <g>
            {stones.map(([sx, sy, sw, sh], i) => (
              <rect
                key={i}
                x={(sx - sw / 2) * r}
                y={(sy - sh / 2) * r}
                width={sw * r}
                height={sh * r}
                rx="3"
                fill={isLineArt ? '#ffffff' : baseCol}
                fillOpacity="0.82"
                stroke={ink}
                strokeWidth="0.85"
              />
            ))}
          </g>
        );
      }

      case 'lawn_patch':
        return (
          <g>
            <polygon points={organicPoly(r, 18, seed, 0.22)} fill={isLineArt ? 'none' : baseCol} fillOpacity={isWatercolor ? 0.42 : 0.35} stroke={isLineArt ? ink : 'none'} strokeWidth="0.8" strokeDasharray={isLineArt ? '4 3' : undefined} />
          </g>
        );

      case 'gazebo_deck': {
        const hw = r * 0.95;
        const hh = r * 0.75;
        const slats = 7;
        return (
          <g>
            <rect x={-hw} y={-hh} width={hw * 2} height={hh * 2} fill={isLineArt ? '#ffffff' : baseCol} fillOpacity="0.62" stroke={ink} strokeWidth="1.05" />
            {Array.from({ length: slats }).map((_, i) => {
              const x = -hw + ((i + 1) / (slats + 1)) * hw * 2;
              return <line key={i} x1={x} y1={-hh} x2={x} y2={hh} stroke={ink} strokeWidth="0.65" opacity="0.55" />;
            })}
            {/* 4 corner pergola posts */}
            {[[-hw + 3, -hh + 3], [hw - 3, -hh + 3], [hw - 3, hh - 3], [-hw + 3, hh - 3]].map(([px, py], i) => (
              <rect key={i} x={px - 2.5} y={py - 2.5} width="5" height="5" fill={ink} />
            ))}
          </g>
        );
      }

      case 'outdoor_seating': {
        const tr = r * 0.44;
        const cr = r * 0.24;
        return (
          <g stroke={ink} strokeWidth="0.9">
            {[0, 90, 180, 270].map((deg) => (
              <g key={deg} transform={`rotate(${deg})`}>
                <rect x={-cr} y={-tr - cr * 1.45} width={cr * 2} height={cr * 1.15} rx="2" fill={isLineArt ? '#ffffff' : '#ede6db'} />
              </g>
            ))}
            <circle r={tr} fill={isLineArt ? '#ffffff' : baseCol} fillOpacity="0.85" />
            <circle r={tr * 0.32} fill={isLineArt ? 'none' : '#e07a5f'} opacity="0.8" />
          </g>
        );
      }

      default:
        return <circle r={r} fill={isPres ? baseCol : 'none'} stroke={ink} />;
    }
  };

  return (
    <g
      transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${rot})`}
      className={interactive ? 'cursor-move' : ''}
      onPointerDown={interactive ? onPointerDown : undefined}
    >
      {drawBody()}
      {interactive && selected && (
        <circle
          data-export-ignore="true"
          r={r + 6}
          fill="none"
          stroke="#0284c7"
          strokeWidth="1.8"
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
    </g>
  );
};

/**
 * 1-Click Lush Architectural Garden Surround Generator (inspired by watercolor & tropical presentation plans!)
 */
export function generateLushLandscapeForCAD(site: SiteConfig, cad: CADFloorPlan): LandscapeTree[] {
  const xs = [
    ...cad.walls.flatMap((w) => [w.x1, w.x2]),
    ...cad.rooms.flatMap((r) => [r.xM, r.xM + r.wM]),
  ];
  const ys = [
    ...cad.walls.flatMap((w) => [w.y1, w.y2]),
    ...cad.rooms.flatMap((r) => [r.yM, r.yM + r.hM]),
  ];
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : site.houseWidthM || 10;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : site.houseLengthM || 12;

  const r2 = (v: number) => Math.round(v * 100) / 100;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const now = Date.now();

  return [
    // Rich upper/rear tree canopy border
    { id: `ls-${now}-1`, kind: 'canopy_lush', xM: r2(minX - 1.5), yM: r2(minY - 1.6), radiusM: 1.55, variant: 1, color: '#6f8f4e' },
    { id: `ls-${now}-2`, kind: 'canopy_oak', xM: r2(minX + 1.2), yM: r2(minY - 1.9), radiusM: 1.35, variant: 2, color: '#587846' },
    { id: `ls-${now}-3`, kind: 'palm_coconut', xM: r2(midX), yM: r2(minY - 1.75), radiusM: 1.3, variant: 1, rotationDeg: 20, color: '#4f7a3e' },
    { id: `ls-${now}-4`, kind: 'canopy_lush', xM: r2(maxX - 0.6), yM: r2(minY - 1.7), radiusM: 1.45, variant: 3, color: '#7b9a54' },
    { id: `ls-${now}-5`, kind: 'flowering_tree', xM: r2(maxX + 1.9), yM: r2(minY - 0.9), radiusM: 1.25, variant: 2, color: '#e07a7e' },

    // Right garden edge
    { id: `ls-${now}-6`, kind: 'canopy_oak', xM: r2(maxX + 2.3), yM: r2(minY + 2.1), radiusM: 1.6, variant: 2, color: '#587846' },
    { id: `ls-${now}-7`, kind: 'palm_fan', xM: r2(maxX + 1.85), yM: r2(midY), radiusM: 1.05, variant: 1, color: '#628a4f' },
    { id: `ls-${now}-8`, kind: 'bush_cluster', xM: r2(maxX + 1.55), yM: r2(midY + 1.6), radiusM: 0.72, variant: 3, color: '#7b9a54' },

    // Left garden border & shrubs
    { id: `ls-${now}-9`, kind: 'canopy_lush', xM: r2(minX - 2.1), yM: r2(minY + 1.8), radiusM: 1.45, variant: 1, color: '#6f8f4e' },
    { id: `ls-${now}-10`, kind: 'palm_coconut', xM: r2(minX - 2.0), yM: r2(midY + 0.5), radiusM: 1.35, variant: 2, rotationDeg: 45, color: '#4f7a3e' },
    { id: `ls-${now}-11`, kind: 'hedge_strip', xM: r2(minX - 1.5), yM: r2(maxY - 2.2), radiusM: 1.15, variant: 1, rotationDeg: 90, color: '#567844' },
    { id: `ls-${now}-12`, kind: 'canopy_lush', xM: r2(minX - 1.4), yM: r2(maxY + 1.5), radiusM: 1.45, variant: 2, color: '#6f8f4e' },

    // Front entry framing & stepping stones
    { id: `ls-${now}-13`, kind: 'stepping_stones', xM: r2(midX), yM: r2(maxY + 1.45), radiusM: 1.25, variant: 1, rotationDeg: 90, color: '#a8a29e' },
    { id: `ls-${now}-14`, kind: 'bush_cluster', xM: r2(midX - 2.2), yM: r2(maxY + 1.85), radiusM: 0.85, variant: 3, color: '#7b9a54' },
    { id: `ls-${now}-15`, kind: 'canopy_oak', xM: r2(maxX + 1.3), yM: r2(maxY + 1.7), radiusM: 1.4, variant: 1, color: '#587846' },
    { id: `ls-${now}-16`, kind: 'palm_fan', xM: r2(maxX - 1.4), yM: r2(maxY + 2.05), radiusM: 0.95, variant: 2, color: '#628a4f' },
  ];
}
