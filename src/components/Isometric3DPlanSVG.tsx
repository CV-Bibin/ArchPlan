import React, { useMemo } from 'react';
import {
  CADFloorPlan,
  FloorFinish,
  PlanRoomZone,
  SiteConfig,
  WallSegment,
} from '../types/architecture';
import { computeStaircaseGeometry } from '../utils/staircaseEngine';
import { fmtDim, getShapePolygon, isExcludedVoidRoom, wallLength } from '../utils/cadCompiler';

interface Isometric3DPlanSVGProps {
  svgRef: React.Ref<SVGSVGElement>;
  site: SiteConfig;
  cad: CADFloorPlan;
  rooms: PlanRoomZone[];
  viewCorner: 0 | 1 | 2 | 3; // 0=SE, 1=SW, 2=NW, 3=NE
  wallCutHeightM: number; // 1.2..2.8m cutaway wall height
  unit: 'm' | 'ft';
  showFurniture: boolean;
  showStaircases: boolean;
  showTrees: boolean;
  totalBuiltUpSqFt: number;
  totalBuiltUpSqM: number;
  carpetSqFt: number;
  activeFloor: 'ground' | 'first';
}

const FLOOR_3D_BASE: Record<FloorFinish, { fill: string; line: string; kind: 'wood' | 'grid' | 'speck' | 'solid' }> = {
  teak: { fill: '#d6b081', line: '#b28755', kind: 'wood' },
  walnut: { fill: '#8e6d53', line: '#6c4f39', kind: 'wood' },
  oak: { fill: '#e5cb9f', line: '#caa873', kind: 'wood' },
  vitrified: { fill: '#f3f1ec', line: '#dfdcd5', kind: 'grid' },
  marble_grid: { fill: '#eceae5', line: '#c7c3ba', kind: 'grid' },
  wet_tile: { fill: '#eedec8', line: '#d4bfa2', kind: 'grid' },
  terracotta: { fill: '#c87355', line: '#a4563b', kind: 'grid' },
  pebble: { fill: '#cfd6c9', line: '#9ea897', kind: 'speck' },
  paver: { fill: '#cbc8c0', line: '#9c988f', kind: 'grid' },
  granite: { fill: '#d7d8d6', line: '#b5b8b4', kind: 'grid' },
  concrete: { fill: '#c9ccd0', line: '#a3a8ae', kind: 'solid' },
  solid: { fill: '#f4f0e8', line: '#d6cfc2', kind: 'solid' },
};

function darkenHex(hex: string, factor: number): string {
  const m = hex.replace('#', '');
  if (m.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(m.slice(4, 6), 16) * factor)));
  return `rgb(${r},${g},${b})`;
}

export const Isometric3DPlanSVG: React.FC<Isometric3DPlanSVGProps> = ({
  svgRef,
  site,
  cad,
  rooms,
  viewCorner,
  wallCutHeightM,
  unit,
  showFurniture,
  showStaircases,
  showTrees,
  totalBuiltUpSqFt,
  totalBuiltUpSqM,
  carpetSqFt,
  activeFloor,
}) => {
  const houseBox = useMemo(() => {
    const xs = [...cad.walls.flatMap((w) => [w.x1, w.x2]), ...rooms.flatMap((r) => [r.xM, r.xM + r.wM])];
    const ys = [...cad.walls.flatMap((w) => [w.y1, w.y2]), ...rooms.flatMap((r) => [r.yM, r.yM + r.hM])];
    if (!xs.length || !ys.length) {
      return { minX: 0, maxX: site.houseWidthM || 10, minY: 0, maxY: site.houseLengthM || 12 };
    }
    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }, [cad.walls, rooms, site.houseWidthM, site.houseLengthM]);

  const cx0 = (houseBox.minX + houseBox.maxX) / 2;
  const cy0 = (houseBox.minY + houseBox.maxY) / 2;
  const scale = 38;
  const cos30 = 0.8660254;
  const sin30 = 0.5;

  // Rotate world (x,y) around house center based on viewCorner (0..3 -> 0°, 90°, 180°, 270°)
  const rotXY = (x: number, y: number): [number, number] => {
    const dx = x - cx0;
    const dy = y - cy0;
    if (viewCorner === 0) return [dx, dy];
    if (viewCorner === 1) return [dy, -dx];
    if (viewCorner === 2) return [-dx, -dy];
    return [-dy, dx];
  };

  // True Isometric Projection: world (x, y, z) -> screen (sx, sy)
  const proj = (x: number, y: number, z = 0): [number, number] => {
    const [rx, ry] = rotXY(x, y);
    const sx = (rx - ry) * cos30 * scale;
    const sy = (rx + ry) * sin30 * scale - z * scale;
    return [sx, sy];
  };

  const depthOf = (x: number, y: number): number => {
    const [rx, ry] = rotXY(x, y);
    return rx + ry;
  };

  const ptsStr = (pts: [number, number][]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  // Extruded 3D box primitive (with painter's depth key)
  interface Drawable3D {
    key: string;
    depth: number;
    node: React.ReactNode;
  }

  const makeBox = (
    key: string,
    corners4: [number, number][], // world XY 4 corners CCW/CW
    z0: number,
    z1: number,
    topCol: string,
    leftCol: string,
    rightCol: string,
    strokeCol = '#64748b',
    strokeW = 0.65
  ): Drawable3D => {
    const bot = corners4.map(([x, y]) => proj(x, y, z0));
    const top = corners4.map(([x, y]) => proj(x, y, z1));
    const avgX = corners4.reduce((s, p) => s + p[0], 0) / 4;
    const avgY = corners4.reduce((s, p) => s + p[1], 0) / 4;
    const depth = depthOf(avgX, avgY) + z0 * 0.05;

    // Determine visible side faces by edge midpoint screen Y (painter's order among the 4 sides!)
    const faces = [0, 1, 2, 3]
      .map((i) => {
        const j = (i + 1) % 4;
        const midX = (corners4[i][0] + corners4[j][0]) / 2;
        const midY = (corners4[i][1] + corners4[j][1]) / 2;
        const dx = bot[j][0] - bot[i][0];
        const fill = dx >= 0 ? leftCol : rightCol;
        return {
          i,
          d: depthOf(midX, midY),
          poly: [bot[i], bot[j], top[j], top[i]] as [number, number][],
          fill,
        };
      })
      .sort((a, b) => a.d - b.d);

    return {
      key,
      depth,
      node: (
        <g key={key}>
          {faces.map((f) => (
            <polygon
              key={f.i}
              points={ptsStr(f.poly)}
              fill={f.fill}
              stroke={strokeCol}
              strokeWidth={strokeW}
              strokeLinejoin="round"
            />
          ))}
          <polygon
            points={ptsStr(top)}
            fill={topCol}
            stroke={strokeCol}
            strokeWidth={strokeW}
            strokeLinejoin="round"
          />
        </g>
      ),
    };
  };

  // Build all 3D primitives (Walls split around Openings + Furniture Volumes + Stepped 3D Stairs + Trees!)
  const drawables = useMemo<Drawable3D[]>(() => {
    const items: Drawable3D[] = [];

    const wallCorners = (x1: number, y1: number, x2: number, y2: number, t: number): [number, number][] => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const ht = t / 2;
      const nx = -uy * ht;
      const ny = ux * ht;
      const ex1 = x1 - ux * ht * 0.45;
      const ey1 = y1 - uy * ht * 0.45;
      const ex2 = x2 + ux * ht * 0.45;
      const ey2 = y2 + uy * ht * 0.45;
      return [
        [ex1 + nx, ey1 + ny],
        [ex2 + nx, ey2 + ny],
        [ex2 - nx, ey2 - ny],
        [ex1 - nx, ey1 - ny],
      ];
    };

    // 1. Extruded Walls with Real 3D Door & Window Cutouts!
    cad.walls.forEach((w: WallSegment) => {
      const len = wallLength(w);
      if (len < 0.05) return;
      const ux = (w.x2 - w.x1) / len;
      const uy = (w.y2 - w.y1) / len;
      const hWall = w.type === 'low' ? 0.55 : Math.min(w.heightM || 3.0, wallCutHeightM);

      const hostOps = cad.openings
        .filter((o) => o.wallId === w.id)
        .sort((a, b) => a.offsetM - b.offsetM);

      const topCol = w.type === 'exterior' || w.type === 'cavity' ? '#f8fafc' : '#f1f5f9';
      const leftCol = w.type === 'exterior' || w.type === 'cavity' ? '#e2e8f0' : '#dde3ea';
      const rightCol = w.type === 'exterior' || w.type === 'cavity' ? '#bcc7d6' : '#c6d0dc';

      let cur = 0;
      hostOps.forEach((op, oi) => {
        const s0 = Math.max(cur, op.offsetM - op.widthM / 2);
        const s1 = Math.min(len, op.offsetM + op.widthM / 2);
        if (s0 - cur > 0.06) {
          const c4 = wallCorners(w.x1 + ux * cur, w.y1 + uy * cur, w.x1 + ux * s0, w.y1 + uy * s0, w.thicknessM);
          items.push(makeBox(`w-${w.id}-p${oi}`, c4, 0, hWall, topCol, leftCol, rightCol, '#64748b', 0.6));
        }
        // Sill wall below windows/ventilators + translucent glass pane!
        if (s1 - s0 > 0.06) {
          const ox1 = w.x1 + ux * s0;
          const oy1 = w.y1 + uy * s0;
          const ox2 = w.x1 + ux * s1;
          const oy2 = w.y1 + uy * s1;
          if ((op.type === 'window' || op.type === 'ventilator' || op.type === 'jali_screen') && op.sillM > 0.05) {
            const sillH = Math.min(op.sillM, hWall * 0.55);
            const cSill = wallCorners(ox1, oy1, ox2, oy2, w.thicknessM);
            items.push(makeBox(`w-${w.id}-sill${oi}`, cSill, 0, sillH, topCol, leftCol, rightCol, '#64748b', 0.55));
            // Translucent glass / jali infill
            const glassTop = Math.min(hWall - 0.08, sillH + Math.min(op.heightM, 1.3));
            if (glassTop > sillH + 0.1) {
              const cGlass = wallCorners(ox1, oy1, ox2, oy2, 0.06);
              items.push(
                makeBox(
                  `w-${w.id}-gl${oi}`,
                  cGlass,
                  sillH,
                  glassTop,
                  op.type === 'jali_screen' ? '#e7d5be' : '#bae6fd',
                  op.type === 'jali_screen' ? '#cbb294' : '#7dd3fc',
                  op.type === 'jali_screen' ? '#b09576' : '#38bdf8',
                  '#0369a1',
                  0.45
                )
              );
            }
          } else if (op.type === 'door' || op.type === 'main_door' || op.type === 'sliding_door') {
            // Subtle timber doorway threshold strip
            const cThr = wallCorners(ox1, oy1, ox2, oy2, w.thicknessM * 0.85);
            items.push(makeBox(`w-${w.id}-thr${oi}`, cThr, 0, 0.05, '#a9825a', '#8c6945', '#735334', '#6b4f35', 0.4));
          }
        }
        cur = Math.max(cur, s1);
      });

      if (len - cur > 0.06) {
        const c4 = wallCorners(w.x1 + ux * cur, w.y1 + uy * cur, w.x2, w.y2, w.thicknessM);
        items.push(makeBox(`w-${w.id}-tail`, c4, 0, hWall, topCol, leftCol, rightCol, '#64748b', 0.6));
      }
    });

    // 2. 3D Furniture Volumes!
    if (showFurniture) {
      (cad.furniture || []).forEach((it) => {
        if (it.kind === 'rug' || it.kind === 'shower_zone') return;
        const rad = ((it.rotationDeg || 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const hw = it.wM / 2;
        const hd = it.dM / 2;
        const c4: [number, number][] = [
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ].map(([lx, ly]) => [it.xM + lx * cos - ly * sin, it.yM + lx * sin + ly * cos]);

        let h = 0.55;
        let col = '#d9cbb8';
        if (it.kind.includes('bed')) { h = 0.52; col = '#e8e2d8'; }
        else if (it.kind.includes('sofa') || it.kind === 'armchair') { h = 0.68; col = '#cbd5e1'; }
        else if (it.kind.includes('dining') || it.kind === 'study_desk') { h = 0.74; col = '#c59b6d'; }
        else if (it.kind.includes('counter') || it.kind === 'hob_4' || it.kind === 'sink_double') { h = 0.84; col = '#475569'; }
        else if (it.kind === 'wardrobe' || it.kind === 'fridge' || it.kind === 'crockery') { h = Math.min(wallCutHeightM - 0.15, 1.75); col = '#c8ab87'; }
        else if (it.kind === 'wc' || it.kind === 'washbasin' || it.kind === 'bathtub') { h = 0.45; col = '#ffffff'; }
        else if (it.kind.includes('car')) { h = 1.25; col = '#e2e8f0'; }
        else if (it.kind === 'courtyard_shrub' || it.kind === 'planter_box') { h = 0.65; col = '#6f8f4e'; }
        else if (it.kind === 'coffee_table' || it.kind === 'tv_unit') { h = 0.42; col = '#b8946e'; }

        items.push(
          makeBox(
            `f3d-${it.id}`,
            c4,
            0.02,
            h,
            col,
            darkenHex(col, 0.86),
            darkenHex(col, 0.74),
            '#475569',
            0.45
          )
        );
      });
    }

    // 3. True Stepped 3D Staircases!
    if (showStaircases) {
      (cad.staircases || []).forEach((st) => {
        const g = computeStaircaseGeometry(st);
        const rad = ((st.rotationDeg || 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const toW = ([lx, ly]: [number, number]): [number, number] => [
          st.xM + lx * cos - ly * sin,
          st.yM + lx * sin + ly * cos,
        ];
        const rM = g.actualRiserMm / 1000;

        g.treads.forEach((tr, ti) => {
          const zTop = Math.min(wallCutHeightM + 0.25, tr.num * rM);
          const zBot = Math.max(0, zTop - Math.max(0.22, rM * 1.4));
          if (tr.pts.length >= 3) {
            const wPts = tr.pts.map(toW);
            const c4: [number, number][] = wPts.length === 4 ? wPts : [wPts[0], wPts[1], wPts[2], wPts[2]];
            items.push(
              makeBox(`st3d-${st.id}-t${ti}`, c4, zBot, zTop, '#e8d5bb', '#cbb291', '#b09472', '#5c4b37', 0.45)
            );
          }
        });
        g.landings.forEach((ld, li) => {
          const zTop = Math.min(wallCutHeightM + 0.1, ld.levelM || st.floorHeightM * 0.5);
          const wPts = ld.pts.map(toW);
          if (wPts.length >= 3) {
            const c4: [number, number][] = wPts.length === 4 ? wPts : [wPts[0], wPts[1], wPts[2], wPts[2]];
            items.push(
              makeBox(`st3d-${st.id}-l${li}`, c4, Math.max(0, zTop - 0.2), zTop, '#dfcaa9', '#c1a683', '#a68b67', '#5c4b37', 0.5)
            );
          }
        });
      });
    }

    // 3B. 3D Extruded Top-Floor Protective Handrails / Guardrails around Slab Cutouts!
    (cad.cutouts || []).forEach((cut) => {
      const pts = getShapePolygon(cut);
      const rH = Math.min(wallCutHeightM - 0.1, cut.railingHeightM || 1.05);
      for (let i = 0; i < pts.length; i++) {
        if (!cut.railingEdges[i]) continue;
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        const segLen = Math.hypot(x2 - x1, y2 - y1);
        if (segLen < 0.08) continue;

        if (cut.railingStyle === 'parapet') {
          const c4 = wallCorners(x1, y1, x2, y2, 0.12);
          items.push(makeBox(`cut3d-${cut.id}-p${i}`, c4, 0, rH, '#e2e8f0', '#cbd5e1', '#94a3b8', '#475569', 0.55));
        } else {
          // Glass/Steel translucent infill + solid top cap rail!
          const cPanel = wallCorners(x1, y1, x2, y2, 0.04);
          const panelCol = cut.railingStyle === 'glass_wood' ? '#bae6fd' : '#cbd5e1';
          items.push(
            makeBox(
              `cut3d-${cut.id}-g${i}`,
              cPanel,
              0.08,
              Math.max(0.25, rH - 0.08),
              panelCol,
              darkenHex(panelCol, 0.9),
              darkenHex(panelCol, 0.8),
              '#0369a1',
              0.45
            )
          );
          const cTop = wallCorners(x1, y1, x2, y2, 0.07);
          const topCol = cut.railingStyle === 'glass_wood' ? '#a1622d' : '#475569';
          items.push(
            makeBox(
              `cut3d-${cut.id}-r${i}`,
              cTop,
              Math.max(0.25, rH - 0.08),
              rH,
              topCol,
              darkenHex(topCol, 0.85),
              darkenHex(topCol, 0.72),
              '#1e293b',
              0.5
            )
          );
        }
      }
    });

    // 4. 3D Trees & Landscape Canopies around the Blueprint Base!
    if (showTrees) {
      cad.trees.forEach((tr) => {
        const [bx, by] = proj(tr.xM, tr.yM, 0);
        const [tx, ty] = proj(tr.xM, tr.yM, 1.35);
        const pr = Math.max(10, tr.radiusM * scale * 0.72);
        const col = tr.color || '#6a8f4c';
        items.push({
          key: `tr3d-${tr.id}`,
          depth: depthOf(tr.xM, tr.yM) + 0.1,
          node: (
            <g key={`tr3d-${tr.id}`}>
              <ellipse cx={bx + 8} cy={by + 5} rx={pr * 0.95} ry={pr * 0.52} fill="rgba(15,23,42,0.16)" />
              <line x1={bx} y1={by} x2={tx} y2={ty + pr * 0.3} stroke="#6b4f3a" strokeWidth="3.2" strokeLinecap="round" />
              <ellipse cx={tx} cy={ty + 4} rx={pr} ry={pr * 0.65} fill={darkenHex(col, 0.8)} opacity="0.92" />
              <ellipse cx={tx - 4} cy={ty - 4} rx={pr * 0.82} ry={pr * 0.54} fill={col} opacity="0.92" />
              <ellipse cx={tx - 8} cy={ty - 10} rx={pr * 0.45} ry={pr * 0.3} fill="#b7d487" opacity="0.55" />
            </g>
          ),
        });
      });
    }

    return items.sort((a, b) => a.depth - b.depth);
  }, [cad.walls, cad.openings, cad.furniture, cad.staircases, cad.cutouts, cad.trees, showFurniture, showStaircases, showTrees, wallCutHeightM, viewCorner]);

  // Compute Blueprint Base Sheet corners (padded around house)
  const pad = 2.8;
  const bpCorners: [number, number][] = [
    [houseBox.minX - pad, houseBox.minY - pad],
    [houseBox.maxX + pad, houseBox.minY - pad],
    [houseBox.maxX + pad, houseBox.maxY + pad],
    [houseBox.minX - pad, houseBox.maxY + pad],
  ];
  const bpScreen = bpCorners.map(([x, y]) => proj(x, y, -0.18));

  // Auto-fit viewBox cleanly around the isometric sheet & 3D walls!
  const allPts = [
    ...bpScreen,
    ...bpCorners.map(([x, y]) => proj(x, y, wallCutHeightM + 0.5)),
  ];
  const minSx = Math.min(...allPts.map((p) => p[0])) - 65;
  const maxSx = Math.max(...allPts.map((p) => p[0])) + 65;
  const minSy = Math.min(...allPts.map((p) => p[1])) - 55;
  const maxSy = Math.max(...allPts.map((p) => p[1])) + 55;
  const vbW = maxSx - minSx;
  const vbH = maxSy - minSy;

  const planW = Math.max(0, houseBox.maxX - houseBox.minX);
  const planD = Math.max(0, houseBox.maxY - houseBox.minY);

  return (
    <svg
      ref={svgRef}
      viewBox={`${minSx.toFixed(1)} ${minSy.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`}
      className="h-auto max-h-[820px] w-full max-w-[1200px] rounded-lg shadow-xl select-none"
      style={{ backgroundColor: '#c9d4e3' }}
    >
      <defs>
        <linearGradient id="isoStudioBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d7e1ee" />
          <stop offset="100%" stopColor="#b9c7db" />
        </linearGradient>
        <filter id="isoSheetShadow" x="-15%" y="-15%" width="130%" height="130%" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="14" stdDeviation="12" floodColor="#0f172a" floodOpacity="0.28" />
        </filter>
      </defs>

      {/* Studio Tabletop Backdrop */}
      <rect x={minSx} y={minSy} width={vbW} height={vbH} fill="url(#isoStudioBg)" />

      {/* Technical Blueprint Architectural Sheet Underneath the 3D Cutaway Model! */}
      <g filter="url(#isoSheetShadow)">
        <polygon points={ptsStr(bpScreen)} fill="#f4f7fb" stroke="#94a3b8" strokeWidth="1.5" />
      </g>

      {/* Subtle Isometric Technical Drafting Gridlines on the Base Sheet */}
      <g stroke="#94a3b8" strokeWidth="0.6" opacity="0.45">
        {cad.gridsX.map((gx) => {
          const p1 = proj(gx.posM, houseBox.minY - 2.1, -0.17);
          const p2 = proj(gx.posM, houseBox.maxY + 2.1, -0.17);
          return <line key={`igx-${gx.id}`} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} strokeDasharray="5 4" />;
        })}
        {cad.gridsY.map((gy) => {
          const p1 = proj(houseBox.minX - 2.1, gy.posM, -0.17);
          const p2 = proj(houseBox.maxX + 2.1, gy.posM, -0.17);
          return <line key={`igy-${gy.id}`} x1={p1[0]} y1={p1[1]} x2={p2[0]} y2={p2[1]} strokeDasharray="5 4" />;
        })}
      </g>

      {/* Plinth Base Slab Drop Shadow */}
      {(() => {
        const plTop = [
          proj(houseBox.minX - 0.15, houseBox.minY - 0.15, 0),
          proj(houseBox.maxX + 0.15, houseBox.minY - 0.15, 0),
          proj(houseBox.maxX + 0.15, houseBox.maxY + 0.15, 0),
          proj(houseBox.minX - 0.15, houseBox.maxY + 0.15, 0),
        ];
        const plBot = [
          proj(houseBox.minX - 0.15, houseBox.minY - 0.15, -0.16),
          proj(houseBox.maxX + 0.15, houseBox.minY - 0.15, -0.16),
          proj(houseBox.maxX + 0.15, houseBox.maxY + 0.15, -0.16),
          proj(houseBox.minX - 0.15, houseBox.maxY + 0.15, -0.16),
        ];
        return (
          <g>
            <polygon points={ptsStr(plBot)} fill="#64748b" opacity="0.32" />
            <polygon points={ptsStr(plTop)} fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />
          </g>
        );
      })()}

      {/* Per-Room Custom Textured 3D Floor Slabs (honors L-Shapes, Custom Polygons & Color Overrides!) */}
      {rooms.map((r) => {
        if (isExcludedVoidRoom(r, activeFloor)) return null;
        const cfg = FLOOR_3D_BASE[r.floorFinish] || FLOOR_3D_BASE.vitrified;
        const fillCol = r.floorColor || cfg.fill;
        const lineCol = r.floorColor ? darkenHex(r.floorColor, 0.82) : cfg.line;
        const polyPts = getShapePolygon(r);
        const corners = polyPts.map(([px, py]) => proj(px, py, 0.01));

        // Plank / tile surface lines projected in isometric space
        const lines: React.ReactNode[] = [];
        if (cfg.kind === 'wood') {
          const alongX = (r.floorRotate ?? 0) === 0;
          const step = 0.28;
          if (alongX) {
            for (let y = r.yM + step; y < r.yM + r.hM - 0.05; y += step) {
              const a = proj(r.xM, y, 0.015);
              const b = proj(r.xM + r.wM, y, 0.015);
              lines.push(<line key={`wy-${y.toFixed(2)}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={lineCol} strokeWidth="0.6" opacity="0.7" />);
            }
          } else {
            for (let x = r.xM + step; x < r.xM + r.wM - 0.05; x += step) {
              const a = proj(x, r.yM, 0.015);
              const b = proj(x, r.yM + r.hM, 0.015);
              lines.push(<line key={`wx-${x.toFixed(2)}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={lineCol} strokeWidth="0.6" opacity="0.7" />);
            }
          }
        } else if (cfg.kind === 'grid') {
          const tile = r.floorFinish === 'marble_grid' ? 0.85 : 0.6;
          for (let x = r.xM + tile; x < r.xM + r.wM - 0.05; x += tile) {
            const a = proj(x, r.yM, 0.015);
            const b = proj(x, r.yM + r.hM, 0.015);
            lines.push(<line key={`gx-${x.toFixed(2)}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={lineCol} strokeWidth="0.55" opacity="0.65" />);
          }
          for (let y = r.yM + tile; y < r.yM + r.hM - 0.05; y += tile) {
            const a = proj(r.xM, y, 0.015);
            const b = proj(r.xM + r.wM, y, 0.015);
            lines.push(<line key={`gy-${y.toFixed(2)}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={lineCol} strokeWidth="0.55" opacity="0.65" />);
          }
        }

        const clipId = `iso-clip-${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        return (
          <g key={`f3-${r.id}`}>
            <defs>
              <clipPath id={clipId}>
                <polygon points={ptsStr(corners)} />
              </clipPath>
            </defs>
            <polygon points={ptsStr(corners)} fill={fillCol} stroke="#cbd5e1" strokeWidth="0.5" />
            <g clipPath={`url(#${clipId})`}>{lines}</g>
          </g>
        );
      })}

      {/* Top-Floor Slab Cutout Openings (Open to Below!) */}
      {(cad.cutouts || []).map((cut) => {
        const polyPts = getShapePolygon(cut);
        const topC = polyPts.map(([px, py]) => proj(px, py, 0.015));
        return (
          <polygon
            key={`cut3-hole-${cut.id}`}
            points={ptsStr(topC)}
            fill="#cbd5e1"
            fillOpacity="0.55"
            stroke="#475569"
            strokeWidth="1.1"
            strokeDasharray="4 3"
          />
        );
      })}

      {/* Depth-Sorted 3D Walls, Cutout Windows, Furniture, Stepped Stairs & Trees! */}
      {drawables.map((d) => d.node)}

      {/* Architectural Sheet Header & Developed Plan Total Sq.Ft Badge (Top-Left Corner) */}
      <g transform={`translate(${(minSx + 18).toFixed(1)}, ${(minSy + 18).toFixed(1)})`}>
        <rect width="232" height="70" rx="5" fill="rgba(255,255,255,0.92)" stroke="#1e293b" strokeWidth="1.1" />
        <text x="12" y="18" fill="#475569" fontSize="8" fontFamily="monospace" fontWeight="700" letterSpacing="0.8">
          3D CUTAWAY · {activeFloor === 'first' ? 'FIRST FLOOR' : 'GROUND FLOOR'}
        </text>
        <text x="12" y="36" fill="#0f172a" fontSize="13" fontFamily="monospace" fontWeight="800">
          TOTAL: {totalBuiltUpSqFt.toLocaleString()} SQ.FT
        </text>
        <text x="220" y="36" textAnchor="end" fill="#0f766e" fontSize="9" fontFamily="monospace" fontWeight="700">
          {totalBuiltUpSqM} m²
        </text>
        <text x="12" y="51" fill="#334155" fontSize="8.5" fontFamily="monospace">
          Carpet: {carpetSqFt.toLocaleString()} sf · {fmtDim(planW, unit)} × {fmtDim(planD, unit)}
        </text>
        <text x="12" y="63" fill="#64748b" fontSize="8" fontFamily="monospace">
          {(site.projectName || 'RESIDENTIAL PLAN').toUpperCase()} · {rooms.length} ROOMS
        </text>
      </g>
    </svg>
  );
};
