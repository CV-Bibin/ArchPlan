import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CADFloorPlan,
  FloorFinish,
  FurnitureItem,
  HandrailStyle,
  LandscapeTree,
  PlanRoomZone,
  SiteConfig,
  WallSegment,
} from '../types/architecture';
import { computeStaircaseGeometry } from '../utils/staircaseEngine';
import {
  fmtDim,
  getShapePolygon,
  isExcludedVoidRoom,
  pointInPolygon,
  polygonCentroid,
  wallLength,
} from '../utils/cadCompiler';
import { resolveLandscapeKind } from './LandscapeIconSVG';

export interface Isometric3DPlanSVGProps {
  svgRef?: React.Ref<SVGSVGElement>;
  site: SiteConfig;
  cad: CADFloorPlan;
  rooms: PlanRoomZone[];
  viewCorner: 0 | 1 | 2 | 3; // 0=SE, 1=SW, 2=NW, 3=NE
  wallCutHeightM: number; // 1.1..2.8m cutaway wall height
  unit: 'm' | 'ft';
  showFurniture: boolean;
  showStaircases: boolean;
  showTrees: boolean;
  totalBuiltUpSqFt: number;
  totalBuiltUpSqM: number;
  carpetSqFt: number;
  activeFloor: 'ground' | 'first';
  onNotify?: (msg: string) => void;
  onRegisterCapture?: (fn: ((scale?: number, filename?: string) => Promise<boolean>) | null) => void;
}

type LightingMood = 'daylight' | 'golden' | 'gallery';

const MOOD_CFG: Record<
  LightingMood,
  {
    label: string;
    bg: string;
    fog: string;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    fillColor: number;
    fillIntensity: number;
    envIntensity: number;
    exposure: number;
  }
> = {
  daylight: {
    label: 'Daylight',
    bg: '#e9e5dd',
    fog: '#e9e5dd',
    sunColor: 0xfff5e4,
    sunIntensity: 2.25,
    sunPos: [18, 28, 16],
    hemiSky: 0xdce8f7,
    hemiGround: 0x8f8372,
    hemiIntensity: 0.92,
    fillColor: 0xc9ddf5,
    fillIntensity: 0.45,
    envIntensity: 0.34,
    exposure: 1.04,
  },
  golden: {
    label: 'Golden',
    bg: '#ecdfd0',
    fog: '#ecdfd0',
    sunColor: 0xffc98b,
    sunIntensity: 2.65,
    sunPos: [26, 15, 10],
    hemiSky: 0xffebd6,
    hemiGround: 0x7d6552,
    hemiIntensity: 0.78,
    fillColor: 0xaec8e8,
    fillIntensity: 0.48,
    envIntensity: 0.28,
    exposure: 1.08,
  },
  gallery: {
    label: 'Gallery',
    bg: '#f2f3f5',
    fog: '#f2f3f5',
    sunColor: 0xffffff,
    sunIntensity: 2.0,
    sunPos: [16, 30, 18],
    hemiSky: 0xf4f7fc,
    hemiGround: 0xa8a8a8,
    hemiIntensity: 1.05,
    fillColor: 0xe6eef7,
    fillIntensity: 0.42,
    envIntensity: 0.36,
    exposure: 1.02,
  },
};

// =========================================================================
// PROCEDURAL CANVAS TEXTURE GENERATORS (Zero external assets, 100% offline!)
// =========================================================================

function seededRand(seed: number): () => number {
  let s = Math.abs(Math.floor(seed)) || 1337;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [220, 215, 205];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function tintChannel(v: number, delta: number): number {
  return Math.max(0, Math.min(255, Math.round(v + delta)));
}

function createFloorCanvasTexture(
  finish: FloorFinish,
  customColor: string | undefined,
  rotate90: boolean
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = seededRand(finish.length * 91 + (rotate90 ? 19 : 7));

  const baseHexMap: Record<FloorFinish, string> = {
    teak: '#cfa575',
    walnut: '#8d6b50',
    oak: '#e1c69c',
    vitrified: '#f1eee8',
    marble_grid: '#f0ede7',
    wet_tile: '#e6d8c5',
    terracotta: '#c37758',
    pebble: '#cfd4c8',
    paver: '#cac6bd',
    granite: '#d4d5d2',
    concrete: '#c8cbcf',
    solid: '#f0ebe2',
  };

  const baseHex = customColor || baseHexMap[finish] || '#f0ede7';
  const [br, bg, bb] = hexToRgb(baseHex);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  if (finish === 'teak' || finish === 'walnut' || finish === 'oak') {
    const planks = 8;
    const ph = size / planks;
    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const d = (rnd() - 0.5) * 20;
      ctx.fillStyle = `rgb(${tintChannel(br, d)},${tintChannel(bg, d * 0.9)},${tintChannel(bb, d * 0.75)})`;
      ctx.fillRect(0, y, size, ph);

      // Subtle wood grain fibers
      ctx.strokeStyle = `rgba(${tintChannel(br, -38)},${tintChannel(bg, -38)},${tintChannel(bb, -36)},0.16)`;
      ctx.lineWidth = 1.1;
      for (let g = 0; g < 6; g++) {
        const gy = y + 6 + rnd() * (ph - 12);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + (rnd() - 0.5) * 5, size * 0.66, gy + (rnd() - 0.5) * 5, size, gy);
        ctx.stroke();
      }
      // Butt joint staggered
      const jx = Math.floor(((i * 173 + 90) % (size - 80)) + 40);
      ctx.strokeStyle = `rgba(${tintChannel(br, -55)},${tintChannel(bg, -55)},${tintChannel(bb, -50)},0.42)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(jx, y);
      ctx.lineTo(jx, y + ph);
      ctx.stroke();
      // Plank seam
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  } else if (finish === 'marble_grid' || finish === 'vitrified' || finish === 'granite') {
    const cells = finish === 'marble_grid' ? 2 : 4;
    const step = size / cells;
    // Slight slab tone variation
    for (let ry = 0; ry < cells; ry++) {
      for (let cx = 0; cx < cells; cx++) {
        const d = (rnd() - 0.5) * 6;
        ctx.fillStyle = `rgb(${tintChannel(br, d)},${tintChannel(bg, d)},${tintChannel(bb, d)})`;
        ctx.fillRect(cx * step, ry * step, step, step);
      }
    }
    if (finish === 'marble_grid') {
      // Soft organic Carrara veining
      ctx.strokeStyle = `rgba(${tintChannel(br, -46)},${tintChannel(bg, -44)},${tintChannel(bb, -40)},0.2)`;
      ctx.lineWidth = 2.0;
      for (let v = 0; v < 7; v++) {
        ctx.beginPath();
        const sy = rnd() * size;
        ctx.moveTo(0, sy);
        ctx.bezierCurveTo(size * 0.3, sy + (rnd() - 0.5) * 90, size * 0.7, sy + (rnd() - 0.5) * 90, size, sy + (rnd() - 0.5) * 40);
        ctx.stroke();
      }
    } else if (finish === 'granite') {
      for (let s = 0; s < 1400; s++) {
        const shade = rnd() > 0.5 ? -28 : 16;
        ctx.fillStyle = `rgba(${tintChannel(br, shade)},${tintChannel(bg, shade)},${tintChannel(bb, shade)},0.22)`;
        ctx.fillRect(rnd() * size, rnd() * size, 2.2, 2.2);
      }
    }
    // Crisp 2mm epoxy grout lines
    ctx.strokeStyle = `rgba(${tintChannel(br, -48)},${tintChannel(bg, -48)},${tintChannel(bb, -46)},0.48)`;
    ctx.lineWidth = 2.2;
    for (let i = 0; i <= cells; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  } else if (finish === 'terracotta' || finish === 'wet_tile' || finish === 'paver') {
    const cells = finish === 'wet_tile' ? 6 : 4;
    const step = size / cells;
    for (let ry = 0; ry < cells; ry++) {
      for (let cx = 0; cx < cells; cx++) {
        const d = (rnd() - 0.5) * (finish === 'terracotta' ? 22 : 12);
        ctx.fillStyle = `rgb(${tintChannel(br, d)},${tintChannel(bg, d * 0.9)},${tintChannel(bb, d * 0.8)})`;
        ctx.fillRect(cx * step + 1, ry * step + 1, step - 2, step - 2);
      }
    }
    ctx.strokeStyle = `rgba(${tintChannel(br, -55)},${tintChannel(bg, -52)},${tintChannel(bb, -48)},0.52)`;
    ctx.lineWidth = 3;
    for (let i = 0; i <= cells; i++) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  } else if (finish === 'pebble') {
    for (let p = 0; p < 550; p++) {
      const px = rnd() * size;
      const py = rnd() * size;
      const rx = 5 + rnd() * 9;
      const ry = 4 + rnd() * 7;
      const d = (rnd() - 0.5) * 44;
      ctx.fillStyle = `rgb(${tintChannel(br, d)},${tintChannel(bg, d)},${tintChannel(bb, d - 3)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // subtle micro-noise for concrete / solid matte finishes
    for (let i = 0; i < 900; i++) {
      const d = (rnd() - 0.5) * 14;
      ctx.fillStyle = `rgba(${tintChannel(br, d)},${tintChannel(bg, d)},${tintChannel(bb, d)},0.16)`;
      ctx.fillRect(rnd() * size, rnd() * size, 3, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.repeat.set(0.45, 0.45);
  if (rotate90) {
    tex.center.set(0.5, 0.5);
    tex.rotation = Math.PI / 2;
  }
  tex.needsUpdate = true;
  return tex;
}

function createLawnTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = seededRand(404);
  ctx.fillStyle = '#cdd4c2';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2200; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const shade = (rnd() - 0.5) * 20;
    ctx.fillStyle = `rgba(${tintChannel(196, shade)},${tintChannel(208, shade)},${tintChannel(180, shade)},0.35)`;
    ctx.fillRect(x, y, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 4;
  return tex;
}

function createPlasterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = seededRand(808);
  ctx.fillStyle = '#f2ede5';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1600; i++) {
    const d = (rnd() - 0.5) * 10;
    ctx.fillStyle = `rgba(${tintChannel(236, d)},${tintChannel(231, d)},${tintChannel(222, d)},0.35)`;
    ctx.fillRect(rnd() * size, rnd() * size, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  return tex;
}

// =========================================================================
// REUSABLE 3D GEOMETRY HELPERS (Walls, Railings, Furniture, Stairs, Trees)
// =========================================================================

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = true,
  receiveShadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.008, h), Math.max(0.01, d)), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

function buildRailingSegment(
  parent: THREE.Object3D,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  heightM: number,
  style: HandrailStyle,
  mats: {
    glass: THREE.Material;
    teak: THREE.Material;
    steel: THREE.Material;
    plaster: THREE.Material;
    cap: THREE.Material;
    skirting: THREE.Material;
  }
) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return;
  const grp = new THREE.Group();
  grp.position.set((x1 + x2) / 2, 0, (z1 + z2) / 2);
  grp.rotation.y = -Math.atan2(dz, dx);

  if (style === 'parapet') {
    addBox(grp, len, heightM - 0.04, 0.12, 0, (heightM - 0.04) / 2, 0, mats.plaster);
    addBox(grp, len + 0.02, 0.04, 0.145, 0, heightM - 0.02, 0, mats.cap);
    addBox(grp, len + 0.01, 0.07, 0.135, 0, 0.035, 0, mats.skirting, false, true);
  } else {
    const posts = Math.max(2, Math.round(len / 1.05) + 1);
    for (let i = 0; i < posts; i++) {
      const px = -len / 2 + (len * i) / (posts - 1);
      addBox(grp, 0.036, heightM - 0.04, 0.036, px, (heightM - 0.04) / 2, 0, mats.steel);
    }
    if (style === 'glass_wood') {
      // Tempered glass panel + bottom aluminum shoe + warm teak handrail cap
      addBox(grp, len, 0.055, 0.05, 0, 0.0275, 0, mats.steel);
      const glass = addBox(grp, Math.max(0.05, len - 0.04), Math.max(0.25, heightM - 0.13), 0.018, 0, 0.055 + (heightM - 0.13) / 2, 0, mats.glass, false, false);
      glass.renderOrder = 2;
      addBox(grp, len + 0.03, 0.055, 0.075, 0, heightM - 0.0275, 0, mats.teak);
    } else {
      // Brushed matte steel balustrade with 3 crisp horizontal mid-rails
      addBox(grp, len + 0.02, 0.042, 0.052, 0, heightM - 0.021, 0, mats.steel);
      for (const ratio of [0.25, 0.5, 0.74]) {
        addBox(grp, len, 0.02, 0.02, 0, heightM * ratio, 0, mats.steel);
      }
    }
  }
  parent.add(grp);
}

function buildDetailedFurniture(
  it: FurnitureItem,
  cx0: number,
  cy0: number,
  wallCutHeightM: number,
  mats: Record<string, THREE.Material>
): THREE.Group | null {
  const grp = new THREE.Group();
  grp.position.set(it.xM - cx0, 0, it.yM - cy0);
  grp.rotation.y = -((it.rotationDeg || 0) * Math.PI) / 180;
  if (it.flipX) grp.scale.x = -1;

  const w = Math.max(0.22, it.wM);
  const d = Math.max(0.22, it.dM);

  switch (it.kind) {
    case 'rug': {
      addBox(grp, w, 0.016, d, 0, 0.008, 0, mats.rug, false, true);
      addBox(grp, w * 0.94, 0.018, d * 0.92, 0, 0.009, 0, mats.rugInner, false, true);
      break;
    }
    case 'king_bed':
    case 'queen_bed':
    case 'single_bed': {
      const isSingle = it.kind === 'single_bed';
      // Wooden platform frame + feet
      addBox(grp, w, 0.22, d, 0, 0.14, 0, mats.walnut);
      addBox(grp, w * 0.96, 0.06, d * 0.96, 0, 0.03, 0, mats.darkWood);
      // Upholstered headboard against -Z edge
      addBox(grp, w + 0.04, 0.92, 0.11, 0, 0.46, -d / 2 + 0.055, mats.upholsteryTaupe);
      addBox(grp, w + 0.06, 0.06, 0.13, 0, 0.93, -d / 2 + 0.055, mats.walnut);
      // Crisp white mattress
      addBox(grp, w - 0.1, 0.2, d - 0.14, 0, 0.34, 0.04, mats.linen);
      // Folded sage/sand duvet throw across lower 58%
      addBox(grp, w - 0.06, 0.215, d * 0.56, 0, 0.348, d * 0.2, mats.sageFabric);
      addBox(grp, w - 0.05, 0.04, 0.26, 0, 0.465, d * 0.03, mats.linen);
      // Plump pillows
      const pCount = isSingle ? 1 : 2;
      for (let i = 0; i < pCount; i++) {
        const px = pCount === 1 ? 0 : (i === 0 ? -w * 0.22 : w * 0.22);
        const pil = new THREE.Mesh(new THREE.BoxGeometry(isSingle ? w * 0.58 : w * 0.36, 0.1, 0.36), mats.linen);
        pil.position.set(px, 0.49, -d / 2 + 0.31);
        pil.rotation.x = 0.16;
        pil.castShadow = true;
        grp.add(pil);
      }
      break;
    }
    case 'nightstand': {
      addBox(grp, w, 0.46, d, 0, 0.23, 0, mats.oak);
      addBox(grp, w * 0.85, 0.02, d * 0.06, 0, 0.32, d / 2 + 0.01, mats.brass);
      // Tiny bedside lamp
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.16, 12), mats.ceramic);
      base.position.set(0, 0.54, 0);
      grp.add(base);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.125, 0.17, 14), mats.lampGlow);
      shade.position.set(0, 0.69, 0);
      grp.add(shade);
      break;
    }
    case 'wardrobe':
    case 'crockery': {
      const h = Math.min(wallCutHeightM - 0.15, it.kind === 'wardrobe' ? 1.85 : 1.65);
      addBox(grp, w, h, d, 0, h / 2, 0, it.kind === 'wardrobe' ? mats.oak : mats.walnut);
      addBox(grp, w + 0.02, 0.04, d + 0.02, 0, h + 0.01, 0, mats.darkWood);
      const doors = Math.max(2, Math.round(w / 0.55));
      for (let i = 1; i < doors; i++) {
        addBox(grp, 0.014, h * 0.9, 0.02, -w / 2 + (w * i) / doors, h / 2, d / 2 + 0.008, mats.darkWood, false, false);
      }
      break;
    }
    case 'sofa_3':
    case 'sofa_2':
    case 'armchair': {
      const seatCount = it.kind === 'sofa_3' ? 3 : it.kind === 'sofa_2' ? 2 : 1;
      // Low wood plinth
      addBox(grp, w, 0.14, d, 0, 0.11, 0, mats.walnut);
      // Side armrests
      addBox(grp, 0.14, 0.56, d, -w / 2 + 0.07, 0.34, 0, mats.sofaFabric);
      addBox(grp, 0.14, 0.56, d, w / 2 - 0.07, 0.34, 0, mats.sofaFabric);
      // Back frame
      addBox(grp, w, 0.72, 0.18, 0, 0.42, -d / 2 + 0.09, mats.sofaFabric);
      // Individual seat & back cushions
      const innerW = Math.max(0.2, w - 0.3);
      const cw = innerW / seatCount;
      for (let i = 0; i < seatCount; i++) {
        const cx = -innerW / 2 + cw * (i + 0.5);
        addBox(grp, cw - 0.025, 0.17, d - 0.22, cx, 0.28, 0.06, mats.sofaLight);
        const bc = addBox(grp, cw - 0.03, 0.34, 0.14, cx, 0.56, -d / 2 + 0.22, mats.sofaLight);
        bc.rotation.x = -0.14;
      }
      // Accent throw pillow
      if (seatCount >= 2) {
        const tp = addBox(grp, 0.32, 0.28, 0.1, -innerW / 2 + 0.22, 0.52, -d / 2 + 0.32, mats.terracottaFabric);
        tp.rotation.z = 0.12;
      }
      break;
    }
    case 'l_sofa': {
      // Main horizontal wing
      const mainD = Math.min(d * 0.52, 0.92);
      const chaiseW = Math.min(w * 0.36, 0.96);
      addBox(grp, w, 0.14, mainD, 0, 0.11, -d / 2 + mainD / 2, mats.walnut);
      addBox(grp, w, 0.72, 0.17, 0, 0.42, -d / 2 + 0.085, mats.sofaFabric);
      addBox(grp, w - 0.14, 0.18, mainD - 0.2, 0, 0.28, -d / 2 + mainD / 2 + 0.06, mats.sofaLight);
      addBox(grp, 0.13, 0.56, mainD, w / 2 - 0.065, 0.34, -d / 2 + mainD / 2, mats.sofaFabric);
      // Chaise wing on -X side
      addBox(grp, chaiseW, 0.14, d - mainD + 0.04, -w / 2 + chaiseW / 2, 0.11, d / 2 - (d - mainD) / 2, mats.walnut);
      addBox(grp, chaiseW - 0.06, 0.18, d - mainD + 0.02, -w / 2 + chaiseW / 2 + 0.03, 0.28, d / 2 - (d - mainD) / 2, mats.sofaLight);
      addBox(grp, 0.13, 0.56, d, -w / 2 + 0.065, 0.34, 0, mats.sofaFabric);
      break;
    }
    case 'coffee_table': {
      addBox(grp, w, 0.045, d, 0, 0.38, 0, mats.teak);
      const lx = w / 2 - 0.08;
      const lz = d / 2 - 0.08;
      for (const sx of [-lx, lx]) {
        for (const sz of [-lz, lz]) {
          addBox(grp, 0.045, 0.36, 0.045, sx, 0.18, sz, mats.darkWood);
        }
      }
      addBox(grp, Math.min(0.45, w * 0.4), 0.025, Math.min(0.32, d * 0.45), 0.08, 0.415, 0, mats.ceramic);
      break;
    }
    case 'tv_unit': {
      addBox(grp, w, 0.44, d, 0, 0.24, 0, mats.oak);
      addBox(grp, Math.min(1.5, w * 0.72), 0.82, 0.045, 0, 0.94, -d / 2 + 0.08, mats.charcoal);
      break;
    }
    case 'dining_4':
    case 'dining_6':
    case 'dining_8': {
      const tw = w * 0.72;
      const td = d * 0.56;
      addBox(grp, tw, 0.05, td, 0, 0.74, 0, mats.teak);
      for (const sx of [-tw / 2 + 0.1, tw / 2 - 0.1]) {
        for (const sz of [-td / 2 + 0.1, td / 2 - 0.1]) {
          addBox(grp, 0.055, 0.72, 0.055, sx, 0.36, sz, mats.walnut);
        }
      }
      const perSide = it.kind === 'dining_4' ? 2 : it.kind === 'dining_6' ? 3 : 4;
      for (let i = 0; i < perSide; i++) {
        const cx = -tw * 0.38 + (perSide === 1 ? 0 : (tw * 0.76 * i) / (perSide - 1));
        for (const side of [-1, 1]) {
          const cz = side * (td / 2 + 0.18);
          addBox(grp, 0.4, 0.04, 0.38, cx, 0.44, cz, mats.sofaLight);
          addBox(grp, 0.38, 0.36, 0.04, cx, 0.62, cz + side * 0.18, mats.walnut);
          addBox(grp, 0.035, 0.43, 0.035, cx - 0.16, 0.215, cz - 0.15, mats.darkWood);
          addBox(grp, 0.035, 0.43, 0.035, cx + 0.16, 0.215, cz - 0.15, mats.darkWood);
          addBox(grp, 0.035, 0.43, 0.035, cx - 0.16, 0.215, cz + 0.15, mats.darkWood);
          addBox(grp, 0.035, 0.43, 0.035, cx + 0.16, 0.215, cz + 0.15, mats.darkWood);
        }
      }
      break;
    }
    case 'study_desk': {
      addBox(grp, w, 0.045, d, 0, 0.73, 0, mats.oak);
      addBox(grp, 0.045, 0.72, d - 0.08, -w / 2 + 0.04, 0.36, 0, mats.darkWood);
      addBox(grp, 0.32, 0.7, d - 0.08, w / 2 - 0.18, 0.35, 0, mats.oak);
      // Slim monitor
      addBox(grp, 0.52, 0.31, 0.028, 0, 0.96, -d * 0.22, mats.charcoal);
      addBox(grp, 0.06, 0.1, 0.04, 0, 0.8, -d * 0.22, mats.steel);
      break;
    }
    case 'counter_straight': {
      addBox(grp, w, 0.82, d - 0.04, 0, 0.41, 0, mats.cabinetSage);
      addBox(grp, w + 0.04, 0.045, d + 0.02, 0, 0.84, 0.01, mats.granite);
      addBox(grp, w + 0.02, 0.12, 0.03, 0, 0.91, -d / 2 + 0.015, mats.granite);
      break;
    }
    case 'counter_l': {
      const cd = Math.min(0.64, d * 0.42);
      // Back arm along -Z
      addBox(grp, w, 0.82, cd, 0, 0.41, -d / 2 + cd / 2, mats.cabinetSage);
      addBox(grp, w + 0.03, 0.045, cd + 0.03, 0, 0.84, -d / 2 + cd / 2, mats.granite);
      // Left arm along -X
      addBox(grp, cd, 0.82, d - cd, -w / 2 + cd / 2, 0.41, d / 2 - (d - cd) / 2, mats.cabinetSage);
      addBox(grp, cd + 0.03, 0.045, d - cd + 0.02, -w / 2 + cd / 2, 0.84, d / 2 - (d - cd) / 2, mats.granite);
      break;
    }
    case 'counter_u': {
      const cd = Math.min(0.62, Math.min(w, d) * 0.34);
      addBox(grp, w, 0.82, cd, 0, 0.41, -d / 2 + cd / 2, mats.cabinetSage);
      addBox(grp, w + 0.02, 0.045, cd + 0.02, 0, 0.84, -d / 2 + cd / 2, mats.granite);
      addBox(grp, cd, 0.82, d - cd, -w / 2 + cd / 2, 0.41, d / 2 - (d - cd) / 2, mats.cabinetSage);
      addBox(grp, cd + 0.02, 0.045, d - cd, -w / 2 + cd / 2, 0.84, d / 2 - (d - cd) / 2, mats.granite);
      addBox(grp, cd, 0.82, d - cd, w / 2 - cd / 2, 0.41, d / 2 - (d - cd) / 2, mats.cabinetSage);
      addBox(grp, cd + 0.02, 0.045, d - cd, w / 2 - cd / 2, 0.84, d / 2 - (d - cd) / 2, mats.granite);
      break;
    }
    case 'hob_4': {
      addBox(grp, w, 0.03, d, 0, 0.875, 0, mats.charcoal);
      for (const sx of [-w * 0.24, w * 0.24]) {
        for (const sz of [-d * 0.22, d * 0.22]) {
          const b = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.02, 16), mats.steel);
          b.position.set(sx, 0.895, sz);
          grp.add(b);
        }
      }
      break;
    }
    case 'sink_double': {
      addBox(grp, w, 0.025, d, 0, 0.87, 0, mats.steel);
      addBox(grp, w * 0.42, 0.03, d * 0.72, -w * 0.23, 0.862, 0.02, mats.charcoal);
      addBox(grp, w * 0.42, 0.03, d * 0.72, w * 0.23, 0.862, 0.02, mats.charcoal);
      const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.22, 10), mats.steel);
      faucet.position.set(0, 0.98, -d * 0.34);
      grp.add(faucet);
      break;
    }
    case 'fridge': {
      const h = Math.min(wallCutHeightM - 0.15, 1.75);
      addBox(grp, w, h, d, 0, h / 2, 0, mats.steelLight);
      addBox(grp, 0.018, h * 0.92, 0.025, 0, h / 2, d / 2 + 0.008, mats.charcoal, false, false);
      addBox(grp, 0.025, 0.45, 0.04, -0.05, h * 0.56, d / 2 + 0.025, mats.steel);
      addBox(grp, 0.025, 0.45, 0.04, 0.05, h * 0.56, d / 2 + 0.025, mats.steel);
      break;
    }
    case 'washing_machine': {
      addBox(grp, w, 0.84, d, 0, 0.42, 0, mats.linen);
      const door = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.035, 18), mats.glassDark);
      door.rotation.x = Math.PI / 2;
      door.position.set(0, 0.42, d / 2 + 0.01);
      grp.add(door);
      break;
    }
    case 'wc': {
      addBox(grp, w * 0.82, 0.72, d * 0.28, 0, 0.36, -d / 2 + d * 0.14, mats.ceramic);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.38, w * 0.28, 0.4, 16), mats.ceramic);
      bowl.position.set(0, 0.2, d * 0.12);
      bowl.castShadow = true;
      grp.add(bowl);
      break;
    }
    case 'washbasin': {
      addBox(grp, w, 0.14, d, 0, 0.76, 0, mats.oak);
      addBox(grp, w * 0.68, 0.12, d * 0.72, 0, 0.85, 0.02, mats.ceramic);
      break;
    }
    case 'shower_zone': {
      addBox(grp, w, 0.025, d, 0, 0.012, 0, mats.paverLight, false, true);
      // Subtle frameless glass partition along one edge
      addBox(grp, w * 0.62, Math.min(wallCutHeightM - 0.2, 1.8), 0.02, -w * 0.19, Math.min(wallCutHeightM - 0.2, 1.8) / 2, d / 2 - 0.02, mats.glass, false, false);
      break;
    }
    case 'bathtub': {
      addBox(grp, w, 0.52, d, 0, 0.26, 0, mats.ceramic);
      addBox(grp, w * 0.84, 0.38, d * 0.76, 0, 0.34, 0, mats.glass);
      break;
    }
    case 'pooja_altar': {
      addBox(grp, w, 0.9, d, 0, 0.45, 0, mats.teak);
      addBox(grp, w * 0.9, 0.08, d * 0.9, 0, 0.92, 0, mats.brass);
      break;
    }
    case 'bar_stool': {
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.42, w * 0.38, 0.06, 14), mats.oak);
      seat.position.set(0, 0.65, 0);
      seat.castShadow = true;
      grp.add(seat);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.64, 10), mats.charcoal);
      leg.position.set(0, 0.32, 0);
      grp.add(leg);
      break;
    }
    case 'veranda_bench': {
      addBox(grp, w, 0.07, d, 0, 0.42, 0, mats.teak);
      addBox(grp, 0.08, 0.42, d - 0.06, -w / 2 + 0.12, 0.21, 0, mats.darkWood);
      addBox(grp, 0.08, 0.42, d - 0.06, w / 2 - 0.12, 0.21, 0, mats.darkWood);
      break;
    }
    case 'courtyard_shrub':
    case 'planter_box': {
      addBox(grp, w, 0.42, d, 0, 0.21, 0, mats.terracotta);
      const soil = addBox(grp, w * 0.88, 0.06, d * 0.88, 0, 0.42, 0, mats.trunk);
      soil.castShadow = false;
      const count = Math.max(2, Math.round(Math.max(w, d) / 0.42));
      for (let i = 0; i < count; i++) {
        const px = count === 1 ? 0 : -w * 0.32 + (w * 0.64 * i) / (count - 1);
        const foliage = new THREE.Mesh(
          new THREE.IcosahedronGeometry(Math.min(0.28, Math.min(w, d) * 0.42), 1),
          i % 2 === 0 ? mats.leafMid : mats.leafLight
        );
        foliage.position.set(px, 0.56 + (i % 2) * 0.06, ((i % 2) - 0.5) * 0.06);
        foliage.castShadow = true;
        grp.add(foliage);
      }
      break;
    }
    case 'car_sedan':
    case 'car_suv': {
      const isSuv = it.kind === 'car_suv';
      addBox(grp, w * 0.94, 0.55, d * 0.96, 0, 0.52, 0, mats.carBody);
      addBox(grp, w * 0.84, isSuv ? 0.62 : 0.48, d * (isSuv ? 0.64 : 0.52), 0, isSuv ? 1.08 : 1.02, -d * 0.05, mats.carBody);
      addBox(grp, w * 0.86, isSuv ? 0.42 : 0.34, d * (isSuv ? 0.58 : 0.46), 0, isSuv ? 1.07 : 1.0, -d * 0.05, mats.glassDark);
      for (const sx of [-w * 0.46, w * 0.46]) {
        for (const sz of [-d * 0.3, d * 0.3]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.18, 16), mats.charcoal);
          wh.rotation.z = Math.PI / 2;
          wh.position.set(sx, 0.32, sz);
          wh.castShadow = true;
          grp.add(wh);
        }
      }
      break;
    }
    case 'scooter': {
      addBox(grp, 0.42, 0.62, 1.55, 0, 0.52, 0, mats.carBody);
      addBox(grp, 0.52, 0.06, 0.1, 0, 0.98, 0.55, mats.charcoal);
      break;
    }
    case 'entry_steps': {
      const steps = 3;
      for (let i = 0; i < steps; i++) {
        const h = (0.45 * (i + 1)) / steps;
        const dd = d - (d * 0.3 * i);
        addBox(grp, w, h, Math.max(0.28, dd), 0, h / 2, -d / 2 + dd / 2, mats.plaster);
      }
      break;
    }
    case 'stair_dogleg':
    case 'stair_straight':
      return null; // parametric staircases render cleanly from cad.staircases!
    default: {
      addBox(grp, w, 0.52, d, 0, 0.26, 0, mats.oak);
      break;
    }
  }
  return grp;
}

function buildBotanicalLandscape(
  tr: LandscapeTree,
  cx0: number,
  cy0: number,
  mats: Record<string, THREE.Material>
): THREE.Group {
  const grp = new THREE.Group();
  grp.position.set(tr.xM - cx0, 0, tr.yM - cy0);
  if (tr.rotationDeg) grp.rotation.y = -(tr.rotationDeg * Math.PI) / 180;

  const kind = resolveLandscapeKind(tr);
  const r = Math.max(0.28, tr.radiusM);
  const rnd = seededRand(Math.round((tr.xM * 73 + tr.yM * 139) * 10));

  if (kind === 'swimming_pool' || kind === 'koi_pond') {
    addBox(grp, r * 2.2, 0.1, r * 1.4, 0, -0.02, 0, kind === 'swimming_pool' ? mats.waterPool : mats.waterPond, false, true);
    addBox(grp, r * 2.4, 0.12, 0.18, 0, 0.04, -r * 0.78, mats.stoneCoping);
    addBox(grp, r * 2.4, 0.12, 0.18, 0, 0.04, r * 0.78, mats.stoneCoping);
    addBox(grp, 0.18, 0.12, r * 1.56, -r * 1.15, 0.04, 0, mats.stoneCoping);
    addBox(grp, 0.18, 0.12, r * 1.56, r * 1.15, 0.04, 0, mats.stoneCoping);
    return grp;
  }

  if (kind === 'stepping_stones') {
    for (let i = -2; i <= 2; i++) {
      addBox(grp, r * 0.65, 0.05, r * 0.42, (rnd() - 0.5) * 0.18, 0.025, i * r * 0.62, mats.stoneCoping, false, true);
    }
    return grp;
  }

  if (kind === 'lawn_patch') {
    const patch = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.03, 0.04, 24), mats.leafLight);
    patch.position.y = 0.02;
    patch.receiveShadow = true;
    grp.add(patch);
    return grp;
  }

  if (kind === 'gazebo_deck' || kind === 'outdoor_seating') {
    addBox(grp, r * 2, 0.14, r * 1.7, 0, 0.07, 0, mats.teak);
    if (kind === 'gazebo_deck') {
      for (const sx of [-r * 0.85, r * 0.85]) {
        for (const sz of [-r * 0.7, r * 0.7]) {
          addBox(grp, 0.09, 2.0, 0.09, sx, 1.07, sz, mats.walnut);
        }
      }
      addBox(grp, r * 2.15, 0.09, r * 1.85, 0, 2.1, 0, mats.walnut);
    }
    return grp;
  }

  if (kind === 'hedge_strip' || kind === 'planter_strip') {
    if (kind === 'planter_strip') addBox(grp, r * 2.2, 0.34, 0.55, 0, 0.17, 0, mats.stoneCoping);
    const puffs = 5;
    for (let i = 0; i < puffs; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rnd() * 0.12, 1), i % 2 === 0 ? mats.leafMid : mats.leafDark);
      m.position.set(-r * 0.85 + (r * 1.7 * i) / (puffs - 1), kind === 'planter_strip' ? 0.48 : 0.38, (rnd() - 0.5) * 0.12);
      m.scale.set(1.1, 0.85, 0.9);
      m.castShadow = true;
      grp.add(m);
    }
    return grp;
  }

  if (kind === 'potted_plant') {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.15, 0.36, 12), mats.terracotta);
    pot.position.y = 0.18;
    pot.castShadow = true;
    grp.add(pot);
    for (let i = 0; i < 3; i++) {
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18 + i * 0.03, 1), i === 1 ? mats.leafLight : mats.leafMid);
      leaf.position.set((rnd() - 0.5) * 0.12, 0.5 + i * 0.09, (rnd() - 0.5) * 0.12);
      leaf.castShadow = true;
      grp.add(leaf);
    }
    return grp;
  }

  if (kind === 'bush_cluster') {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const dist = r * 0.36;
      const puff = new THREE.Mesh(
        new THREE.IcosahedronGeometry(r * (0.34 + rnd() * 0.14), 1),
        i % 3 === 0 ? mats.leafDark : i % 3 === 1 ? mats.leafMid : mats.leafLight
      );
      puff.position.set(Math.cos(ang) * dist, r * 0.32 + rnd() * 0.12, Math.sin(ang) * dist);
      puff.scale.y = 0.78;
      puff.castShadow = true;
      grp.add(puff);
    }
    return grp;
  }

  if (kind === 'cypress_cluster') {
    for (const [ox, oz, s] of [
      [0, 0, 1.0],
      [r * 0.38, r * 0.25, 0.78],
      [-r * 0.32, r * 0.18, 0.66],
    ]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r * 0.28 * s, 2.25 * s, 10), s > 0.8 ? mats.leafDark : mats.leafMid);
      cone.position.set(ox, 1.15 * s, oz);
      cone.castShadow = true;
      grp.add(cone);
    }
    return grp;
  }

  if (kind === 'palm_coconut' || kind === 'palm_fan') {
    const h = Math.max(2.6, r * 2.1);
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.22, h * 0.45, 0.08),
      new THREE.Vector3(0.35, h, 0.12),
    ]);
    const trunk = new THREE.Mesh(new THREE.TubeGeometry(trunkCurve, 10, 0.11, 8, false), mats.trunk);
    trunk.castShadow = true;
    grp.add(trunk);
    const fronds = kind === 'palm_coconut' ? 9 : 11;
    for (let i = 0; i < fronds; i++) {
      const ang = (i / fronds) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.18, r * 1.45, 4), i % 2 === 0 ? mats.leafMid : mats.leafLight);
      frond.scale.set(1.2, 1, 0.16);
      frond.position.set(0.35 + Math.cos(ang) * r * 0.56, h - 0.12, 0.12 + Math.sin(ang) * r * 0.56);
      frond.rotation.z = -Math.cos(ang) * 1.15;
      frond.rotation.x = Math.sin(ang) * 1.15;
      frond.castShadow = true;
      grp.add(frond);
    }
    return grp;
  }

  // Default: Multi-cluster architectural botanical canopy tree (`canopy_lush`, `canopy_oak`, `flowering_tree`)
  const trunkH = Math.max(1.25, r * 1.15);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.09, r * 0.14, trunkH, 9), mats.trunk);
  trunk.position.y = trunkH / 2;
  trunk.castShadow = true;
  grp.add(trunk);

  const canopyColors =
    kind === 'flowering_tree'
      ? [mats.leafDark, mats.leafMid, mats.blossom]
      : [mats.leafDark, mats.leafMid, mats.leafLight];

  const clusters = 9;
  for (let i = 0; i < clusters; i++) {
    const isTop = i === 0;
    const ang = (i / (clusters - 1)) * Math.PI * 2 + rnd() * 0.4;
    const dist = isTop ? 0 : r * (0.28 + rnd() * 0.36);
    const cr = r * (isTop ? 0.58 : 0.38 + rnd() * 0.2);
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(cr, 1), canopyColors[i % canopyColors.length]);
    puff.position.set(
      Math.cos(ang) * dist,
      trunkH + (isTop ? cr * 0.85 : cr * 0.35 + rnd() * 0.38),
      Math.sin(ang) * dist
    );
    puff.scale.set(1.0 + rnd() * 0.18, 0.72 + rnd() * 0.2, 1.0 + rnd() * 0.18);
    puff.castShadow = true;
    puff.receiveShadow = true;
    grp.add(puff);
  }
  return grp;
}

function makeRoomShape(pts: [number, number][], cx0: number, cy0: number): THREE.Shape {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => {
    const u = x - cx0;
    const v = cy0 - y;
    if (i === 0) s.moveTo(u, v);
    else s.lineTo(u, v);
  });
  s.closePath();
  return s;
}

// =========================================================================
// MAIN INTERACTIVE THREE.JS ARCHITECTURAL DOLLHOUSE COMPONENT
// =========================================================================

interface RoomLabelAnchor {
  id: string;
  name: string;
  size: string;
  worldPos: THREE.Vector3;
}

interface WallCutEntry {
  fullGroup: THREE.Group;
  cutGroup: THREE.Group;
  outwardNormal: { x: number; z: number };
  corners: string[];
}

interface CornerCutEntry {
  key: string;
  fullGroup: THREE.Group;
  cutGroup: THREE.Group;
}

export const Isometric3DPlanSVG: React.FC<Isometric3DPlanSVGProps> = ({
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
  onNotify,
  onRegisterCapture,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelRootRef = useRef<THREE.Group | null>(null);
  const wallCutEntriesRef = useRef<WallCutEntry[]>([]);
  const cornerCutEntriesRef = useRef<CornerCutEntry[]>([]);
  const labelAnchorsRef = useRef<RoomLabelAnchor[]>([]);
  const labelNodesRef = useRef<Record<string, HTMLDivElement | null>>({});

  const [mood, setMood] = useState<LightingMood>('daylight');
  const [autoCutFront, setAutoCutFront] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const autoCutRef = useRef<boolean>(autoCutFront);
  autoCutRef.current = autoCutFront;
  const showLabelsRef = useRef<boolean>(showLabels);
  showLabelsRef.current = showLabels;

  // Compute bounding box center of house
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
  const planW = Math.max(4, houseBox.maxX - houseBox.minX);
  const planD = Math.max(4, houseBox.maxY - houseBox.minY);
  const maxSpan = Math.max(planW, planD);

  const cornerCameraPos = (corner: 0 | 1 | 2 | 3): [number, number, number] => {
    const dist = Math.max(15, maxSpan * 1.68);
    const elev = Math.max(12.5, maxSpan * 1.18);
    if (corner === 0) return [dist * 0.72, elev, dist * 0.72]; // SE Front-Right
    if (corner === 1) return [-dist * 0.72, elev, dist * 0.72]; // SW Front-Left
    if (corner === 2) return [-dist * 0.72, elev, -dist * 0.72]; // NW Rear-Left
    return [dist * 0.72, elev, -dist * 0.72]; // NE Rear-Right
  };

  // Update dynamic smart front-wall cutaway based on camera position (lowers front corner pillars cleanly too!)
  const applySmartCutaway = () => {
    const cam = cameraRef.current;
    if (!cam) return;
    const vx = cam.position.x;
    const vz = cam.position.z;
    const cutCornerKeys = new Set<string>();
    const fullCornerKeys = new Set<string>();
    for (const entry of wallCutEntriesRef.current) {
      if (!autoCutRef.current) {
        entry.fullGroup.visible = true;
        entry.cutGroup.visible = false;
        entry.corners.forEach((ck) => fullCornerKeys.add(ck));
      } else {
        const dot = entry.outwardNormal.x * vx + entry.outwardNormal.z * vz;
        const isFacingCam = dot > 0.28;
        entry.fullGroup.visible = !isFacingCam;
        entry.cutGroup.visible = isFacingCam;
        entry.corners.forEach((ck) => (isFacingCam ? cutCornerKeys.add(ck) : fullCornerKeys.add(ck)));
      }
    }
    for (const ce of cornerCutEntriesRef.current) {
      // Only lower a corner when it belongs solely to cut front walls (keeps tall corners where side/interior walls meet!)
      const shouldCut = autoCutRef.current && cutCornerKeys.has(ce.key) && !fullCornerKeys.has(ce.key);
      ce.fullGroup.visible = !shouldCut;
      ce.cutGroup.visible = shouldCut;
    }
  };

  const updateRoomLabelPositions = () => {
    if (!showLabelsRef.current) return;
    const cam = cameraRef.current;
    const container = mountRef.current;
    if (!cam || !container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    const tmp = new THREE.Vector3();
    for (const anchor of labelAnchorsRef.current) {
      const el = labelNodesRef.current[anchor.id];
      if (!el) continue;
      tmp.copy(anchor.worldPos).project(cam);
      if (tmp.z > 1) {
        el.style.display = 'none';
      } else {
        el.style.display = 'block';
        el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * h).toFixed(1)}px) translate(-50%, -50%)`;
      }
    }
  };

  // Register HQ PNG capture hook for FinalPlanStep's top PNG button
  const capturePNG = async (_scale = 2, filename?: string): Promise<boolean> => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return false;
    renderer.render(scene, camera);
    try {
      const dataUrl = renderer.domElement.toDataURL('image/png', 1.0);
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename || `${(site.projectName || 'archistudio').replace(/\s+/g, '_')}_3d_cutaway.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    onRegisterCapture?.(capturePNG);
    return () => onRegisterCapture?.(null);
  }, [onRegisterCapture, site.projectName]);

  const handleExportGLB = () => {
    const root = modelRootRef.current;
    if (!root) return;
    const exporter = new GLTFExporter();
    exporter.parse(
      root,
      (result) => {
        const isArrayBuffer = result instanceof ArrayBuffer;
        const blob = isArrayBuffer
          ? new Blob([result], { type: 'model/gltf-binary' })
          : new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(site.projectName || 'archistudio').replace(/\s+/g, '_')}_3d.${isArrayBuffer ? 'glb' : 'gltf'}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onNotify?.('Exported 3D model (.GLB) — open directly in SketchUp, Blender, or Lumion!');
      },
      (err) => {
        onNotify?.(`GLB export error: ${String(err)}`);
      },
      { binary: true }
    );
  };

  const resetCamera = () => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const [x, y, z] = cornerCameraPos(viewCorner);
    cam.position.set(x, y, z);
    ctrl.target.set(0, 0.55, 0);
    ctrl.update();
    applySmartCutaway();
    updateRoomLabelPositions();
  };

  // Re-position camera when user clicks corner preset buttons in FinalPlanStep bar
  useEffect(() => {
    resetCamera();
  }, [viewCorner, maxSpan]);

  useEffect(() => {
    applySmartCutaway();
  }, [autoCutFront]);

  useEffect(() => {
    updateRoomLabelPositions();
  }, [showLabels]);

  // Build Three.js Renderer, Scene, Lights, Geometry & Cleanup
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch (e) {
      setWebglError(e instanceof Error ? e.message : 'WebGL is unavailable in this browser.');
      return;
    }

    setWebglError(null);
    const width = container.clientWidth || 960;
    const height = Math.max(540, Math.min(720, container.clientHeight || 620));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Soft PCFShadowMap (Three.js r182+ replacement for deprecated PCFSoftShadowMap)
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    rendererRef.current = renderer;

    const mc = MOOD_CFG[mood];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(mc.bg);
    scene.fog = new THREE.Fog(mc.fog, maxSpan * 3.8, maxSpan * 8.5);
    renderer.toneMappingExposure = mc.exposure;
    sceneRef.current = scene;

    // Subtle indirect bounce lighting via PMREMGenerator + RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = mc.envIntensity;

    const camera = new THREE.PerspectiveCamera(28, width / height, 0.1, 260);
    const [cxCam, cyCam, czCam] = cornerCameraPos(viewCorner);
    camera.position.set(cxCam, cyCam, czCam);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.55, 0);
    controls.minDistance = 4.5;
    controls.maxDistance = Math.max(45, maxSpan * 4.5);
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();
    controlsRef.current = controls;

    // Architectural Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(mc.hemiSky, mc.hemiGround, mc.hemiIntensity);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(mc.sunColor, mc.sunIntensity);
    sun.position.set(mc.sunPos[0], mc.sunPos[1], mc.sunPos[2]);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const shPad = Math.max(12, maxSpan * 1.15);
    sun.shadow.camera.left = -shPad;
    sun.shadow.camera.right = shPad;
    sun.shadow.camera.top = shPad;
    sun.shadow.camera.bottom = -shPad;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 85;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    const fill = new THREE.DirectionalLight(mc.fillColor, mc.fillIntensity);
    fill.position.set(-16, 12, -14);
    scene.add(fill);

    // Track disposable textures
    const texturesToDispose: THREE.Texture[] = [envTex];
    const plasterTex = createPlasterTexture();
    const lawnTex = createLawnTexture();
    texturesToDispose.push(plasterTex, lawnTex);

    // Shared Architectural Dollhouse Materials
    const mats: Record<string, THREE.Material> = {
      wallExt: new THREE.MeshStandardMaterial({ color: 0xeee9e0, map: plasterTex, roughness: 0.92, metalness: 0.0 }),
      wallInt: new THREE.MeshStandardMaterial({ color: 0xf6f3ed, roughness: 0.9, metalness: 0.0 }),
      cutCap: new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.84, metalness: 0.05 }),
      skirting: new THREE.MeshStandardMaterial({ color: 0xc2b9ac, roughness: 0.82 }),
      plinthTop: new THREE.MeshStandardMaterial({ color: 0xdedad2, roughness: 0.9 }),
      plinthSide: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.85 }),
      plinthBase: new THREE.MeshStandardMaterial({ color: 0x3b414a, roughness: 0.8 }),
      lawn: new THREE.MeshStandardMaterial({ color: 0xd0d7c5, map: lawnTex, roughness: 0.96 }),
      frameAlu: new THREE.MeshStandardMaterial({ color: 0x2c323a, roughness: 0.42, metalness: 0.45 }),
      sillStone: new THREE.MeshStandardMaterial({ color: 0xbcb6ac, roughness: 0.7 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xaad3ea,
        transparent: true,
        opacity: 0.3,
        roughness: 0.06,
        metalness: 0.08,
        depthWrite: false,
      }),
      glassDark: new THREE.MeshPhysicalMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.68,
        roughness: 0.08,
        metalness: 0.15,
      }),
      teak: new THREE.MeshStandardMaterial({ color: 0xb78452, roughness: 0.62 }),
      walnut: new THREE.MeshStandardMaterial({ color: 0x7c593f, roughness: 0.65 }),
      oak: new THREE.MeshStandardMaterial({ color: 0xd7b78c, roughness: 0.66 }),
      darkWood: new THREE.MeshStandardMaterial({ color: 0x4f3b2c, roughness: 0.7 }),
      linen: new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.88 }),
      sageFabric: new THREE.MeshStandardMaterial({ color: 0x8ea085, roughness: 0.9 }),
      sofaFabric: new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.92 }),
      sofaLight: new THREE.MeshStandardMaterial({ color: 0xe6e1d8, roughness: 0.9 }),
      upholsteryTaupe: new THREE.MeshStandardMaterial({ color: 0x9c9286, roughness: 0.9 }),
      terracottaFabric: new THREE.MeshStandardMaterial({ color: 0xc2775a, roughness: 0.88 }),
      cabinetSage: new THREE.MeshStandardMaterial({ color: 0x6f7f73, roughness: 0.56 }),
      granite: new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.28, metalness: 0.08 }),
      ceramic: new THREE.MeshStandardMaterial({ color: 0xfafaf8, roughness: 0.22, metalness: 0.04 }),
      lampGlow: new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffd28a, emissiveIntensity: 0.45, roughness: 0.6 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xc6a15b, roughness: 0.34, metalness: 0.72 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.38, metalness: 0.68 }),
      steelLight: new THREE.MeshStandardMaterial({ color: 0xd5d8dc, roughness: 0.3, metalness: 0.55 }),
      charcoal: new THREE.MeshStandardMaterial({ color: 0x282d34, roughness: 0.48, metalness: 0.2 }),
      rug: new THREE.MeshStandardMaterial({ color: 0xd7cfc2, roughness: 0.96 }),
      rugInner: new THREE.MeshStandardMaterial({ color: 0xe9e3d8, roughness: 0.96 }),
      paverLight: new THREE.MeshStandardMaterial({ color: 0xdad5cc, roughness: 0.88 }),
      jali: new THREE.MeshStandardMaterial({ color: 0xb97151, roughness: 0.85 }),
      trunk: new THREE.MeshStandardMaterial({ color: 0x6c5442, roughness: 0.94 }),
      leafDark: new THREE.MeshStandardMaterial({ color: 0x566c45, roughness: 0.88, flatShading: true }),
      leafMid: new THREE.MeshStandardMaterial({ color: 0x6f8658, roughness: 0.88, flatShading: true }),
      leafLight: new THREE.MeshStandardMaterial({ color: 0x8ea171, roughness: 0.9, flatShading: true }),
      blossom: new THREE.MeshStandardMaterial({ color: 0xe6c3bc, roughness: 0.86, flatShading: true }),
      terracotta: new THREE.MeshStandardMaterial({ color: 0xb67054, roughness: 0.86 }),
      stoneCoping: new THREE.MeshStandardMaterial({ color: 0xd6d1c8, roughness: 0.85 }),
      waterPool: new THREE.MeshPhysicalMaterial({ color: 0x5cb3cc, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.05 }),
      waterPond: new THREE.MeshPhysicalMaterial({ color: 0x4d8280, transparent: true, opacity: 0.76, roughness: 0.1 }),
      carBody: new THREE.MeshStandardMaterial({ color: 0xe6e8eb, roughness: 0.28, metalness: 0.35 }),
      stairTread: new THREE.MeshStandardMaterial({ color: 0xd2b086, roughness: 0.62 }),
      stairRiser: new THREE.MeshStandardMaterial({ color: 0xebe6de, roughness: 0.88 }),
      stairSoffit: new THREE.MeshStandardMaterial({ color: 0xc8c2b9, roughness: 0.9 }),
    };

    const root = new THREE.Group();
    root.name = 'ArchiStudio_3D_Cutaway';
    scene.add(root);
    modelRootRef.current = root;

    // 1. ARCHITECTURAL MODEL PLINTH & DESATURATED SAGE LAWN PAD
    const padPad = 3.2;
    const baseW = planW + padPad * 2;
    const baseD = planD + padPad * 2;
    addBox(root, baseW + 0.12, 0.26, baseD + 0.12, 0, -0.35, 0, mats.plinthBase, false, true);
    addBox(root, baseW, 0.06, baseD, 0, -0.19, 0, mats.lawn, false, true);
    // Subtle ground building plinth
    addBox(root, planW + 0.34, 0.16, planD + 0.34, 0, -0.08, 0, mats.plinthTop, true, true);

    // Subtle matte tabletop plane to catch soft directional shadows outside the plinth
    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.ShadowMaterial({ opacity: 0.12 })
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.y = -0.485;
    shadowCatcher.receiveShadow = true;
    scene.add(shadowCatcher);

    // 2. ROOM FLOOR SLABS (Exact Custom Polygons + Punched Holes for Manual Slab Cutouts!)
    const floorTexCache = new Map<string, THREE.Material>();
    const getRoomFloorMat = (finish: FloorFinish, customColor?: string, rot?: 0 | 90) => {
      const key = `${finish}|${customColor || ''}|${rot || 0}`;
      const hit = floorTexCache.get(key);
      if (hit) return hit;
      const tex = createFloorCanvasTexture(finish, customColor, rot === 90);
      texturesToDispose.push(tex);
      const isGlossy = finish === 'marble_grid' || finish === 'vitrified' || finish === 'granite';
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: isGlossy ? 0.36 : 0.8,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      floorTexCache.set(key, mat);
      return mat;
    };

    const nextAnchors: RoomLabelAnchor[] = [];
    rooms.forEach((r) => {
      if (isExcludedVoidRoom(r, activeFloor)) return;
      const polyPts = getShapePolygon(r);
      if (polyPts.length < 3) return;
      const shape = makeRoomShape(polyPts, cx0, cy0);

      // Punch real slab holes for any floor cutouts located inside this room
      (cad.cutouts || []).forEach((cut) => {
        const [ccx, ccy] = polygonCentroid(cut);
        if (pointInPolygon(ccx, ccy, polyPts)) {
          const cPts = getShapePolygon(cut);
          if (cPts.length >= 3) {
            const hole = new THREE.Path();
            cPts.forEach(([x, y], hi) => {
              const u = x - cx0;
              const v = cy0 - y;
              if (hi === 0) hole.moveTo(u, v);
              else hole.lineTo(u, v);
            });
            hole.closePath();
            shape.holes.push(hole);
          }
        }
      });

      const floorGeo = new THREE.ShapeGeometry(shape);
      const floorMesh = new THREE.Mesh(floorGeo, getRoomFloorMat(r.floorFinish, r.floorColor, r.floorRotate));
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = 0.006;
      floorMesh.receiveShadow = true;
      root.add(floorMesh);

      const [lx, ly] = polygonCentroid(r);
      nextAnchors.push({
        id: r.id,
        name: r.name,
        size: `${fmtDim(r.wM, unit)} × ${fmtDim(r.hM, unit)}`,
        worldPos: new THREE.Vector3(lx - cx0, 0.9, ly - cy0),
      });
    });
    labelAnchorsRef.current = nextAnchors;

    // 3. SEAMLESS WALLS WITH DARK CHARCOAL CUT CAPS, FLUSH CORNERS, REAL FRAMED WINDOWS & SMART AUTO-CUTAWAY!
    const cutEntries: WallCutEntry[] = [];
    const capThickness = 0.036;
    const cornerKey = (wx: number, wy: number) => `${Math.round(wx * 20)},${Math.round(wy * 20)}`;
    const cornerHeightMap = new Map<string, { x: number; z: number; h: number; t: number; isExt: boolean; hasInterior: boolean }>();

    const registerCorner = (wx: number, wy: number, h: number, t: number, isExt: boolean) => {
      const k = cornerKey(wx, wy);
      const cur = cornerHeightMap.get(k);
      if (!cur || h > cur.h || t > cur.t) {
        cornerHeightMap.set(k, {
          x: wx - cx0,
          z: wy - cy0,
          h: Math.max(cur?.h || 0, h),
          t: Math.max(cur?.t || 0, t),
          isExt: cur?.isExt || isExt,
          hasInterior: (cur?.hasInterior || false) || !isExt,
        });
      }
    };

    const buildWallSlice = (
      target: THREE.Object3D,
      cx: number,
      cz: number,
      segLen: number,
      angle: number,
      thick: number,
      y0: number,
      y1: number,
      mat: THREE.Material,
      addCap: boolean
    ) => {
      const h = y1 - y0;
      if (segLen < 0.02 || h < 0.02) return;
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      g.rotation.y = angle;
      const bodyH = addCap ? Math.max(0.02, h - capThickness) : h;
      addBox(g, segLen, bodyH, thick, 0, y0 + bodyH / 2, 0, mat);
      if (addCap) {
        addBox(g, segLen + 0.004, capThickness, thick + 0.006, 0, y1 - capThickness / 2, 0, mats.cutCap);
      }
      if (y0 < 0.02) {
        // Grounded baseboard skirting strip along floor edge
        addBox(g, segLen, 0.075, thick + 0.014, 0, 0.0375, 0, mats.skirting, false, true);
      }
      target.add(g);
    };

    cad.walls.forEach((w: WallSegment) => {
      const len = wallLength(w);
      if (len < 0.05) return;

      if (w.type === 'railing') {
        buildRailingSegment(
          root,
          w.x1 - cx0,
          w.y1 - cy0,
          w.x2 - cx0,
          w.y2 - cy0,
          Math.min(wallCutHeightM - 0.06, w.heightM || 1.05),
          w.railingStyle || 'glass_wood',
          {
            glass: mats.glass,
            teak: mats.teak,
            steel: mats.frameAlu,
            plaster: mats.wallExt,
            cap: mats.cutCap,
            skirting: mats.skirting,
          }
        );
        return;
      }

      const isExt = w.type === 'exterior' || w.type === 'cavity';
      const wMat = isExt ? mats.wallExt : mats.wallInt;
      const ux = (w.x2 - w.x1) / len;
      const uy = (w.y2 - w.y1) / len;
      const angle = -Math.atan2(uy, ux);
      const hWall = w.type === 'low' ? 0.56 : Math.min(w.heightM || 3.0, wallCutHeightM);

      // Register flush corner fill nodes for seamless L/T wall joints
      if (w.type !== 'low') {
        registerCorner(w.x1, w.y1, hWall, w.thicknessM, isExt);
        registerCorner(w.x2, w.y2, hWall, w.thicknessM, isExt);
      }

      const fullGroup = new THREE.Group();
      const hostOps = cad.openings
        .filter((o) => o.wallId === w.id)
        .sort((a, b) => a.offsetM - b.offsetM);

      let cur = 0;
      hostOps.forEach((op) => {
        const s0 = Math.max(cur, op.offsetM - op.widthM / 2);
        const s1 = Math.min(len, op.offsetM + op.widthM / 2);
        if (s0 - cur > 0.04) {
          const mid = (cur + s0) / 2;
          buildWallSlice(
            fullGroup,
            w.x1 + ux * mid - cx0,
            w.y1 + uy * mid - cy0,
            s0 - cur,
            angle,
            w.thicknessM,
            0,
            hWall,
            wMat,
            true
          );
        }

        const opLen = s1 - s0;
        if (opLen > 0.08) {
          const mid = (s0 + s1) / 2;
          const ox = w.x1 + ux * mid - cx0;
          const oz = w.y1 + uy * mid - cy0;
          const opGrp = new THREE.Group();
          opGrp.position.set(ox, 0, oz);
          opGrp.rotation.y = angle;

          if (op.type === 'window' || op.type === 'ventilator') {
            const sillH = Math.min(Math.max(0.15, op.sillM), hWall - 0.25);
            const openTop = Math.min(hWall, sillH + op.heightM);
            // Solid sill wall below window
            addBox(opGrp, opLen, sillH, w.thicknessM, 0, sillH / 2, 0, wMat);
            addBox(opGrp, opLen, 0.075, w.thicknessM + 0.014, 0, 0.0375, 0, mats.skirting, false, true);
            // Overhanging stone sill ledge
            addBox(opGrp, opLen + 0.05, 0.042, w.thicknessM + 0.06, 0, sillH + 0.012, 0, mats.sillStone);
            // Top lintel header wall if cut height rises above window
            const hasHeader = hWall - openTop > 0.1;
            const frameTop = hasHeader ? openTop : hWall - 0.01;
            const frameH = Math.max(0.18, frameTop - sillH - 0.03);
            const fy = sillH + 0.03 + frameH / 2;
            // Slim aluminum outer window frame + mullions
            const fThick = 0.052;
            addBox(opGrp, opLen, 0.04, 0.065, 0, sillH + 0.05, 0, mats.frameAlu);
            addBox(opGrp, opLen, 0.04, 0.065, 0, frameTop - 0.02, 0, mats.frameAlu);
            addBox(opGrp, fThick, frameH, 0.065, -opLen / 2 + fThick / 2, fy, 0, mats.frameAlu);
            addBox(opGrp, fThick, frameH, 0.065, opLen / 2 - fThick / 2, fy, 0, mats.frameAlu);
            if (opLen > 0.9) {
              addBox(opGrp, 0.032, frameH, 0.055, 0, fy, 0, mats.frameAlu);
            }
            // Real translucent glass pane (no opaque cyan block!)
            const gMesh = addBox(opGrp, Math.max(0.05, opLen - 0.08), Math.max(0.1, frameH - 0.06), 0.016, 0, fy, 0, mats.glass, false, false);
            gMesh.renderOrder = 2;

            if (hasHeader) {
              const hdrH = hWall - openTop;
              addBox(opGrp, opLen, hdrH - capThickness, w.thicknessM, 0, openTop + (hdrH - capThickness) / 2, 0, wMat);
              addBox(opGrp, opLen + 0.004, capThickness, w.thicknessM + 0.006, 0, hWall - capThickness / 2, 0, mats.cutCap);
            }
          } else if (op.type === 'jali_screen') {
            const sillH = Math.max(0.1, op.sillM);
            addBox(opGrp, opLen, sillH, w.thicknessM, 0, sillH / 2, 0, wMat);
            const slats = Math.max(4, Math.floor(opLen / 0.18));
            for (let si = 0; si < slats; si++) {
              const sx = -opLen / 2 + 0.09 + ((opLen - 0.18) * si) / Math.max(1, slats - 1);
              addBox(opGrp, 0.04, Math.max(0.3, hWall - sillH - 0.08), w.thicknessM * 0.72, sx, (sillH + hWall) / 2, 0, mats.jali);
            }
            addBox(opGrp, opLen + 0.004, capThickness, w.thicknessM + 0.006, 0, hWall - capThickness / 2, 0, mats.cutCap);
          } else if (op.type === 'sliding_door') {
            const dH = Math.min(hWall, op.heightM || 2.1);
            addBox(opGrp, opLen, 0.04, w.thicknessM * 0.8, 0, 0.02, 0, mats.frameAlu);
            addBox(opGrp, 0.045, dH, 0.065, -opLen / 2 + 0.022, dH / 2, 0, mats.frameAlu);
            addBox(opGrp, 0.045, dH, 0.065, opLen / 2 - 0.022, dH / 2, 0, mats.frameAlu);
            addBox(opGrp, 0.04, dH, 0.065, 0, dH / 2, 0, mats.frameAlu);
            addBox(opGrp, opLen / 2 - 0.04, dH - 0.06, 0.018, -opLen / 4, dH / 2, -0.02, mats.glass, false, false).renderOrder = 2;
            addBox(opGrp, opLen / 2 - 0.04, dH - 0.06, 0.018, opLen / 4, dH / 2, 0.02, mats.glass, false, false).renderOrder = 2;
          } else if (op.type === 'door' || op.type === 'main_door') {
            const dH = Math.min(hWall - 0.02, op.heightM || 2.1);
            // Warm teak door jambs + threshold + partially ajar door leaf!
            addBox(opGrp, opLen, 0.03, w.thicknessM * 0.85, 0, 0.015, 0, mats.darkWood);
            addBox(opGrp, 0.055, dH, w.thicknessM + 0.02, -opLen / 2 + 0.027, dH / 2, 0, mats.teak);
            addBox(opGrp, 0.055, dH, w.thicknessM + 0.02, opLen / 2 - 0.027, dH / 2, 0, mats.teak);
            if (op.type === 'main_door') {
              const leafW = opLen / 2 - 0.05;
              const l1 = new THREE.Group();
              l1.position.set(-opLen / 2 + 0.05, 0, 0);
              l1.rotation.y = op.flipSide * 0.55;
              addBox(l1, leafW, dH - 0.04, 0.045, leafW / 2, dH / 2, 0, mats.teak);
              grpAddHandle(l1, leafW - 0.08, 0.95, 0.038, mats.brass);
              opGrp.add(l1);
              const l2 = new THREE.Group();
              l2.position.set(opLen / 2 - 0.05, 0, 0);
              l2.rotation.y = -op.flipSide * 0.35;
              addBox(l2, leafW, dH - 0.04, 0.045, -leafW / 2, dH / 2, 0, mats.teak);
              opGrp.add(l2);
            } else {
              const leafW = Math.max(0.45, opLen - 0.1);
              const leaf = new THREE.Group();
              leaf.position.set(op.flipHinge === -1 ? -opLen / 2 + 0.05 : opLen / 2 - 0.05, 0, 0);
              leaf.rotation.y = op.flipHinge * op.flipSide * 0.72;
              addBox(leaf, leafW, dH - 0.04, 0.04, op.flipHinge === -1 ? leafW / 2 : -leafW / 2, dH / 2, 0, mats.oak);
              opGrp.add(leaf);
            }
          } else {
            // Archway / open passage
            addBox(opGrp, opLen, 0.025, w.thicknessM * 0.85, 0, 0.012, 0, mats.sillStone);
          }

          fullGroup.add(opGrp);
        }

        cur = Math.max(cur, s1);
      });

      if (len - cur > 0.04) {
        const mid = (cur + len) / 2;
        buildWallSlice(
          fullGroup,
          w.x1 + ux * mid - cx0,
          w.y1 + uy * mid - cy0,
          len - cur,
          angle,
          w.thicknessM,
          0,
          hWall,
          wMat,
          true
        );
      }

      root.add(fullGroup);

      // Register outer perimeter walls for Smart Camera-Facing Cutaway!
      if (isExt && w.type !== 'low') {
        const midX = (w.x1 + w.x2) / 2;
        const midY = (w.y1 + w.y2) / 2;
        const nearE = Math.abs(midX - houseBox.maxX) < 0.35;
        const nearW = Math.abs(midX - houseBox.minX) < 0.35;
        const nearS = Math.abs(midY - houseBox.maxY) < 0.35;
        const nearN = Math.abs(midY - houseBox.minY) < 0.35;
        if (nearE || nearW || nearS || nearN) {
          const cutGroup = new THREE.Group();
          cutGroup.visible = false;
          buildWallSlice(
            cutGroup,
            midX - cx0,
            midY - cy0,
            len,
            angle,
            w.thicknessM,
            0,
            Math.min(hWall, 0.82),
            wMat,
            true
          );
          root.add(cutGroup);
          cutEntries.push({
            fullGroup,
            cutGroup,
            outwardNormal: {
              x: nearE ? 1 : nearW ? -1 : 0,
              z: nearS ? 1 : nearN ? -1 : 0,
            },
            corners: [cornerKey(w.x1, w.y1), cornerKey(w.x2, w.y2)],
          });
        }
      }
    });

    // Place flush seamless wall corner fills (paired full/cut groups so front corners lower cleanly!)
    const cornerEntries: CornerCutEntry[] = [];
    cornerHeightMap.forEach((cNode, key) => {
      const capH = capThickness;
      const fullGrp = new THREE.Group();
      const bodyH = Math.max(0.05, cNode.h - capH);
      addBox(fullGrp, cNode.t, bodyH, cNode.t, cNode.x, bodyH / 2, cNode.z, cNode.isExt ? mats.wallExt : mats.wallInt);
      addBox(fullGrp, cNode.t + 0.005, capH, cNode.t + 0.005, cNode.x, cNode.h - capH / 2, cNode.z, mats.cutCap);
      root.add(fullGrp);

      if (cNode.isExt && !cNode.hasInterior) {
        const cutGrp = new THREE.Group();
        cutGrp.visible = false;
        const cutH = Math.min(cNode.h, 0.82);
        const cBodyH = Math.max(0.05, cutH - capH);
        addBox(cutGrp, cNode.t, cBodyH, cNode.t, cNode.x, cBodyH / 2, cNode.z, mats.wallExt);
        addBox(cutGrp, cNode.t + 0.005, capH, cNode.t + 0.005, cNode.x, cutH - capH / 2, cNode.z, mats.cutCap);
        root.add(cutGrp);
        cornerEntries.push({ key, fullGroup: fullGrp, cutGroup: cutGrp });
      }
    });

    wallCutEntriesRef.current = cutEntries;
    cornerCutEntriesRef.current = cornerEntries;
    applySmartCutaway();

    // 4. TOP-FLOOR SLAB CUTOUT PROTECTIVE HANDRAILS
    (cad.cutouts || []).forEach((cut) => {
      const pts = getShapePolygon(cut);
      const rH = Math.min(wallCutHeightM - 0.06, cut.railingHeightM || 1.05);
      for (let i = 0; i < pts.length; i++) {
        if (!cut.railingEdges[i]) continue;
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[(i + 1) % pts.length];
        buildRailingSegment(root, x1 - cx0, y1 - cy0, x2 - cx0, y2 - cy0, rH, cut.railingStyle || 'glass_wood', {
          glass: mats.glass,
          teak: mats.teak,
          steel: mats.frameAlu,
          plaster: mats.wallExt,
          cap: mats.cutCap,
          skirting: mats.skirting,
        });
      }
    });

    // 5. DETAILED MULTI-PART FURNITURE
    if (showFurniture) {
      (cad.furniture || []).forEach((it) => {
        const node = buildDetailedFurniture(it, cx0, cy0, wallCutHeightM, mats);
        if (node) root.add(node);
      });
    }

    // 6. TRUE STEPPED 3D STAIRCASES (ALL 10 PARAMETRIC TYPES!)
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
        const isDown = st.mode === 'down';

        g.treads.forEach((tr) => {
          if (tr.pts.length < 3) return;
          const wPts = tr.pts.map(toW);
          const shape = makeRoomShape(wPts, cx0, cy0);
          const zTop = isDown
            ? -Math.max(0.08, (tr.num - 1) * rM) * 0.65
            : Math.min(wallCutHeightM + 0.12, tr.num * rM);
          const stepH = Math.max(0.06, rM);
          // Warm solid riser carriage
          const riserGeo = new THREE.ExtrudeGeometry(shape, { depth: isDown ? 0.14 : Math.max(0.12, zTop - 0.04), bevelEnabled: false });
          const riserMesh = new THREE.Mesh(riserGeo, isDown ? mats.stairSoffit : mats.stairRiser);
          riserMesh.rotation.x = -Math.PI / 2;
          riserMesh.position.y = isDown ? zTop - 0.14 : 0;
          riserMesh.castShadow = !isDown;
          riserMesh.receiveShadow = true;
          root.add(riserMesh);
          // Solid teak timber tread nosing cap
          const treadGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.042, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
          const treadMesh = new THREE.Mesh(treadGeo, mats.stairTread);
          treadMesh.rotation.x = -Math.PI / 2;
          treadMesh.position.y = zTop - 0.04;
          treadMesh.castShadow = true;
          treadMesh.receiveShadow = true;
          root.add(treadMesh);
          void stepH;
        });

        g.landings.forEach((ld) => {
          if (ld.pts.length < 3) return;
          const wPts = ld.pts.map(toW);
          const shape = makeRoomShape(wPts, cx0, cy0);
          const zTop = isDown
            ? -(ld.levelM || st.floorHeightM * 0.5) * 0.65
            : Math.min(wallCutHeightM + 0.05, ld.levelM || st.floorHeightM * 0.5);
          const ldGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false });
          const ldMesh = new THREE.Mesh(ldGeo, mats.stairTread);
          ldMesh.rotation.x = -Math.PI / 2;
          ldMesh.position.y = zTop - 0.18;
          ldMesh.castShadow = true;
          ldMesh.receiveShadow = true;
          root.add(ldMesh);
        });

        // Slim steel & teak handrails rising along staircase flights
        if (st.showHandrail && !isDown && g.handrails?.length) {
          const maxRise = Math.min(wallCutHeightM + 0.12, g.totalTreads * rM);
          g.handrails.forEach((line) => {
            if (line.length < 2) return;
            for (let i = 0; i < line.length - 1; i++) {
              const [wx1, wy1] = toW(line[i]);
              const [wx2, wy2] = toW(line[i + 1]);
              const h1 = Math.min(maxRise, (maxRise * i) / Math.max(1, line.length - 1)) + 0.88;
              const h2 = Math.min(maxRise, (maxRise * (i + 1)) / Math.max(1, line.length - 1)) + 0.88;
              const p1 = new THREE.Vector3(wx1 - cx0, h1, wy1 - cy0);
              const p2 = new THREE.Vector3(wx2 - cx0, h2, wy2 - cy0);
              const segLen = p1.distanceTo(p2);
              if (segLen < 0.08) continue;
              const mid = p1.clone().add(p2).multiplyScalar(0.5);
              const railGeo = new THREE.CylinderGeometry(0.024, 0.024, segLen, 8);
              const rail = new THREE.Mesh(railGeo, mats.teak);
              rail.position.copy(mid);
              rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p2.clone().sub(p1).normalize());
              rail.castShadow = true;
              root.add(rail);
              // Newel / vertical baluster post at start point
              const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.88, 6), mats.frameAlu);
              post.position.set(p1.x, p1.y - 0.44, p1.z);
              root.add(post);
            }
          });
        }
      });
    }

    // 7. BOTANICAL MULTI-CLUSTER TREES, PALMS, HEDGES & WATER FEATURES
    if (showTrees) {
      cad.trees.forEach((tr) => {
        root.add(buildBotanicalLandscape(tr, cx0, cy0, mats));
      });
    }

    // Handle Resize cleanly
    const resizeObserver = new ResizeObserver(() => {
      if (!mountRef.current) return;
      const rw = mountRef.current.clientWidth || 960;
      const rh = Math.max(540, Math.min(720, mountRef.current.clientHeight || 620));
      camera.aspect = rw / rh;
      camera.updateProjectionMatrix();
      renderer.setSize(rw, rh);
    });
    resizeObserver.observe(container);

    // Smooth Render Loop
    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      applySmartCutaway();
      updateRoomLabelPositions();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      Object.values(mats).forEach((m) => m.dispose());
      floorTexCache.forEach((m) => m.dispose());
      texturesToDispose.forEach((t) => t.dispose());
      shadowCatcher.geometry.dispose();
      (shadowCatcher.material as THREE.Material).dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [
    cad.walls,
    cad.openings,
    cad.furniture,
    cad.staircases,
    cad.cutouts,
    cad.trees,
    rooms,
    wallCutHeightM,
    showFurniture,
    showStaircases,
    showTrees,
    activeFloor,
    mood,
    cx0,
    cy0,
    planW,
    planD,
    maxSpan,
  ]);

  if (webglError) {
    return (
      <div className="flex h-[540px] w-full flex-col items-center justify-center rounded-xl border border-amber-300 bg-amber-50 p-6 text-center text-xs text-amber-950">
        <p className="text-sm font-extrabold">WebGL 3D View Unavailable</p>
        <p className="mt-1 max-w-md text-amber-800">{webglError}. Try enabling hardware acceleration in your browser settings.</p>
      </div>
    );
  }

  return (
    <div className="relative h-[660px] w-full max-w-[1240px] overflow-hidden rounded-xl border border-slate-300/80 shadow-xl">
      {/* Live Three.js WebGL Mount */}
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Projected Floating Room Labels (toggleable) */}
      {showLabels && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {rooms
            .filter((r) => !isExcludedVoidRoom(r, activeFloor))
            .map((r) => (
              <div
                key={`lbl3-${r.id}`}
                ref={(el) => {
                  labelNodesRef.current[r.id] = el;
                }}
                className="absolute left-0 top-0 whitespace-nowrap rounded border border-slate-900/20 bg-white/88 px-1.5 py-0.5 text-center shadow-sm backdrop-blur-sm"
                style={{ display: 'none' }}
              >
                <div className="text-[9.5px] font-extrabold leading-tight text-slate-900">
                  {r.name.toUpperCase()}
                </div>
                <div className="font-mono text-[8px] font-semibold text-teal-800">
                  {fmtDim(r.wM, unit)} × {fmtDim(r.hM, unit)}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Architectural Sheet Title & Developed Area Badge (Top-Left) */}
      <div className="pointer-events-none absolute left-3.5 top-3.5 rounded-lg border border-slate-900/15 bg-white/90 px-3.5 py-2.5 shadow-sm backdrop-blur-md">
        <div className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-500">
          3D Dollhouse Cutaway · {activeFloor === 'first' ? 'First Floor' : 'Ground Floor'}
        </div>
        <div className="mt-0.5 flex items-baseline gap-2">
          <span className="font-mono text-sm font-extrabold text-slate-900">
            {totalBuiltUpSqFt.toLocaleString()} SQ.FT
          </span>
          <span className="font-mono text-[10px] font-bold text-teal-700">{totalBuiltUpSqM} m²</span>
        </div>
        <div className="mt-0.5 font-mono text-[9.5px] text-slate-600">
          Carpet: {carpetSqFt.toLocaleString()} sf · {fmtDim(planW, unit)} × {fmtDim(planD, unit)} · {rooms.length} rooms
        </div>
      </div>

      {/* Sleek Interactive 3D Studio HUD Bar (Bottom-Center) */}
      <div className="no-print absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-xl border border-slate-900/15 bg-white/90 p-1 text-[10.5px] font-bold shadow-lg backdrop-blur-md">
        {(['daylight', 'golden', 'gallery'] as LightingMood[]).map((mk) => (
          <button
            key={mk}
            onClick={() => setMood(mk)}
            className={`rounded-lg px-2 py-1 transition-all ${
              mood === mk ? 'bg-slate-900 text-amber-200' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {MOOD_CFG[mk].label}
          </button>
        ))}
        <span className="mx-0.5 h-4 w-px bg-slate-300" />
        <button
          onClick={() => setAutoCutFront((v) => !v)}
          className={`rounded-lg px-2 py-1 ${
            autoCutFront ? 'bg-teal-700 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
          title="Automatically lower front camera-facing walls so interior rooms stay completely visible"
        >
          Auto-Cut Front
        </button>
        <button
          onClick={() => setShowLabels((v) => !v)}
          className={`rounded-lg px-2 py-1 ${
            showLabels ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          Labels
        </button>
        <button
          onClick={resetCamera}
          className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100"
          title="Reset camera angle"
        >
          Reset
        </button>
        <span className="mx-0.5 h-4 w-px bg-slate-300" />
        <button
          onClick={handleExportGLB}
          className="rounded-lg border border-sky-300 bg-sky-50 px-2 py-1 text-sky-900 hover:bg-sky-100"
          title="Export 3D model (.GLB) for SketchUp, Blender, or Lumion"
        >
          .GLB
        </button>
        <button
          onClick={async () => {
            const ok = await capturePNG(2);
            onNotify?.(ok ? 'Exported crisp 3D cutaway PNG!' : 'Could not capture 3D PNG.');
          }}
          className="rounded-lg bg-slate-900 px-2.5 py-1 text-emerald-300 hover:bg-slate-800"
          title="Capture high-res 3D PNG render"
        >
          HD PNG
        </button>
      </div>

      {/* Subtle Orbit Hint */}
      <div className="pointer-events-none absolute right-3.5 top-3.5 rounded-md bg-slate-900/70 px-2 py-1 font-mono text-[9px] font-semibold text-white/90 backdrop-blur-sm">
        Drag: Orbit · Scroll: Zoom · Right-Drag: Pan
      </div>
    </div>
  );
};

function grpAddHandle(parent: THREE.Object3D, x: number, y: number, z: number, mat: THREE.Material) {
  const knob = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.03), mat);
  knob.position.set(x, y, z);
  parent.add(knob);
}
