import { ProjectState, WallSegment } from '../types/architecture';
import { staircaseToDXFSegments } from './staircaseEngine';
import { getShapeAreaSqFt, getShapePolygon, isExcludedVoidRoom, polygonCentroid } from './cadCompiler';

function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number, color = 7): string {
  return [
    '0', 'LINE',
    '8', layer,
    '62', String(color),
    '10', x1.toFixed(4),
    '20', (-y1).toFixed(4),
    '30', '0.0',
    '11', x2.toFixed(4),
    '21', (-y2).toFixed(4),
    '31', '0.0',
  ].join('\n');
}

function dxfRect(layer: string, x: number, y: number, w: number, h: number, color = 7): string {
  return [
    dxfLine(layer, x, y, x + w, y, color),
    dxfLine(layer, x + w, y, x + w, y + h, color),
    dxfLine(layer, x + w, y + h, x, y + h, color),
    dxfLine(layer, x, y + h, x, y, color),
  ].join('\n');
}

function dxfRotatedRect(layer: string, cx: number, cy: number, w: number, h: number, rotDeg: number, color = 8): string {
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([lx, ly]) => [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos]);
  return corners
    .map((p, i) => {
      const nxt = corners[(i + 1) % 4];
      return dxfLine(layer, p[0], p[1], nxt[0], nxt[1], color);
    })
    .join('\n');
}

function dxfText(layer: string, x: number, y: number, height: number, text: string, color = 7): string {
  return [
    '0', 'TEXT',
    '8', layer,
    '62', String(color),
    '10', x.toFixed(4),
    '20', (-y).toFixed(4),
    '30', '0.0',
    '40', height.toFixed(3),
    '1', text,
  ].join('\n');
}

function wallToDoubleLine(w: WallSegment): string {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return '';
  const nx = (-dy / len) * (w.thicknessM / 2);
  const ny = (dx / len) * (w.thicknessM / 2);
  const layer = w.type === 'railing' ? 'HANDRAIL' : w.type === 'exterior' || w.type === 'cavity' ? 'WALL_EXT' : 'WALL_INT';
  const color = w.type === 'railing' ? 30 : w.type === 'exterior' || w.type === 'cavity' ? 7 : 8;
  return [
    dxfLine(layer, w.x1 + nx, w.y1 + ny, w.x2 + nx, w.y2 + ny, color),
    dxfLine(layer, w.x1 - nx, w.y1 - ny, w.x2 - nx, w.y2 - ny, color),
    dxfLine(layer, w.x1 + nx, w.y1 + ny, w.x1 - nx, w.y1 - ny, color),
    dxfLine(layer, w.x2 + nx, w.y2 + ny, w.x2 - nx, w.y2 - ny, color),
  ].join('\n');
}

export function exportProjectToDXF(project: ProjectState) {
  const { cad, site } = project;
  const entities: string[] = [];

  const c = site.plotCorners;
  entities.push(dxfLine('PLOT_BOUNDARY', c.nw[0], c.nw[1], c.ne[0], c.ne[1], 3));
  entities.push(dxfLine('PLOT_BOUNDARY', c.ne[0], c.ne[1], c.se[0], c.se[1], 3));
  entities.push(dxfLine('PLOT_BOUNDARY', c.se[0], c.se[1], c.sw[0], c.sw[1], 3));
  entities.push(dxfLine('PLOT_BOUNDARY', c.sw[0], c.sw[1], c.nw[0], c.nw[1], 3));

  const minY = Math.min(...cad.gridsY.map((g) => g.posM), 0) - 1.2;
  const maxY = Math.max(...cad.gridsY.map((g) => g.posM), 10) + 1.2;
  const minX = Math.min(...cad.gridsX.map((g) => g.posM), 0) - 1.2;
  const maxX = Math.max(...cad.gridsX.map((g) => g.posM), 10) + 1.2;
  cad.gridsX.forEach((g) => {
    entities.push(dxfLine('GRID', g.posM, minY, g.posM, maxY, 1));
    entities.push(dxfText('GRID', g.posM - 0.12, minY - 0.4, 0.28, g.label, 1));
  });
  cad.gridsY.forEach((g) => {
    entities.push(dxfLine('GRID', minX, g.posM, maxX, g.posM, 1));
    entities.push(dxfText('GRID', minX - 0.5, g.posM + 0.1, 0.28, g.label, 1));
  });

  cad.columns.forEach((col) => {
    entities.push(dxfRect('COLUMNS', col.xM - col.wM / 2, col.yM - col.dM / 2, col.wM, col.dM, 2));
  });

  cad.walls.forEach((w) => {
    const seg = wallToDoubleLine(w);
    if (seg) entities.push(seg);
  });

  cad.openings.forEach((op) => {
    const w = cad.walls.find((wl) => wl.id === op.wallId);
    if (!w) return;
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const ux = (w.x2 - w.x1) / len;
    const uy = (w.y2 - w.y1) / len;
    const cx = w.x1 + ux * op.offsetM;
    const cy = w.y1 + uy * op.offsetM;
    const x1 = cx - ux * (op.widthM / 2);
    const y1 = cy - uy * (op.widthM / 2);
    const x2 = cx + ux * (op.widthM / 2);
    const y2 = cy + uy * (op.widthM / 2);
    const layer = op.type === 'window' || op.type === 'ventilator' ? 'WINDOWS' : 'DOORS';
    const color = layer === 'WINDOWS' ? 4 : 5;
    entities.push(dxfLine(layer, x1, y1, x2, y2, color));
    entities.push(dxfText(layer, cx, cy - 0.15, 0.18, op.tag, color));
  });

  // Export parametric staircases on dedicated STAIRCASE layer!
  (cad.staircases || []).forEach((st) => {
    staircaseToDXFSegments(st).forEach(([x1, y1, x2, y2]) => {
      entities.push(dxfLine('STAIRCASE', x1, y1, x2, y2, 6));
    });
    entities.push(dxfText('STAIRCASE', st.xM - 0.4, st.yM, 0.2, `${st.label.toUpperCase()} (${st.mode.toUpperCase()})`, 6));
  });

  // Export individually placed & rotated furniture items!
  (cad.furniture || []).forEach((item) => {
    entities.push(dxfRotatedRect('FURNITURE', item.xM, item.yM, item.wM, item.dM, item.rotationDeg || 0, 8));
  });

  // Export Top-Floor Slab Cutouts & Protective Handrails on dedicated DXF layers!
  (cad.cutouts || []).forEach((cut) => {
    const pts = getShapePolygon(cut);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      entities.push(dxfLine('FLOOR_CUTOUT', a[0], a[1], b[0], b[1], 1));
      if (cut.railingEdges[i]) {
        // Double-line handrail symbol on HANDRAIL layer
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 0.04;
        const ny = (dx / len) * 0.04;
        entities.push(dxfLine('HANDRAIL', a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny, 30));
        entities.push(dxfLine('HANDRAIL', a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny, 30));
      }
    }
    const [cx, cy] = polygonCentroid(cut);
    entities.push(dxfText('FLOOR_CUTOUT', cx - 0.55, cy, 0.18, `${cut.label || 'CUTOUT'} (OPEN)`, 1));
  });

  cad.rooms.forEach((r) => {
    const [cx, cy] = polygonCentroid(r);
    const isVoid = isExcludedVoidRoom(r, project.activeFloor);
    entities.push(dxfText('ROOM_TEXT', cx - 0.6, cy, 0.24, r.name.toUpperCase(), 7));
    entities.push(dxfText('ROOM_TEXT', cx - 0.55, cy + 0.35, 0.16, isVoid ? 'VOID (OPEN TO BELOW)' : `${getShapeAreaSqFt(r)} SQ.FT`, 8));
  });

  const dxf = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1009',
    '9', '$INSUNITS', '70', '6',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '12',
    '0', 'LAYER', '2', 'PLOT_BOUNDARY', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'GRID', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'COLUMNS', '70', '0', '62', '2', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'WALL_EXT', '70', '0', '62', '7', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'WALL_INT', '70', '0', '62', '8', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'DOORS', '70', '0', '62', '5', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'WINDOWS', '70', '0', '62', '4', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'FURNITURE', '70', '0', '62', '8', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'STAIRCASE', '70', '0', '62', '6', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'FLOOR_CUTOUT', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'HANDRAIL', '70', '0', '62', '30', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ROOM_TEXT', '70', '0', '62', '7', '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    ...entities,
    '0', 'ENDSEC',
    '0', 'EOF',
    '',
  ].join('\n');

  downloadBlob(dxf, `${safeFile(site.projectName)}_plan.dxf`, 'application/dxf');
}

function sanitizeSVGForExport(svgEl: SVGSVGElement, backgroundHex?: string, stripFilters = false) {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;

  // Strip editor selection gizmos, resize handles, rotation lollipops & corner drag dots
  clone.querySelectorAll('[data-export-ignore="true"]').forEach((node) => node.remove());

  if (stripFilters) {
    clone.querySelectorAll('[filter]').forEach((node) => node.removeAttribute('filter'));
  } else {
    clone.querySelectorAll('filter').forEach((f) => {
      f.setAttribute('color-interpolation-filters', 'sRGB');
    });
  }

  // Normalize negative viewBox origin -> positive (0, 0, W, H) so Canvas rasterizers never clip or shift!
  const vb = svgEl.viewBox?.baseVal;
  const vbX = vb && Number.isFinite(vb.x) ? vb.x : 0;
  const vbY = vb && Number.isFinite(vb.y) ? vb.y : 0;
  const vbW = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 1200;
  const vbH = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 900;

  const ns = 'http://www.w3.org/2000/svg';
  const defs = clone.querySelector('defs');
  const wrapper = document.createElementNS(ns, 'g');
  wrapper.setAttribute('transform', `translate(${(-vbX).toFixed(2)}, ${(-vbY).toFixed(2)})`);

  // Move all non-<defs> children into the origin-normalized wrapper
  const children = Array.from(clone.childNodes);
  for (const child of children) {
    if (child === defs) continue;
    wrapper.appendChild(child);
  }

  if (backgroundHex) {
    const bgRect = document.createElementNS(ns, 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(Math.ceil(vbW)));
    bgRect.setAttribute('height', String(Math.ceil(vbH)));
    bgRect.setAttribute('fill', backgroundHex);
    clone.appendChild(bgRect);
  }
  clone.appendChild(wrapper);

  clone.setAttribute('xmlns', ns);
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('viewBox', `0 0 ${Math.ceil(vbW)} ${Math.ceil(vbH)}`);
  clone.setAttribute('width', String(Math.ceil(vbW)));
  clone.setAttribute('height', String(Math.ceil(vbH)));

  return { clone, width: Math.ceil(vbW), height: Math.ceil(vbH) };
}

export function exportSVGElement(svgEl: SVGSVGElement | null, filename: string, backgroundHex = '#ffffff') {
  if (!svgEl) return;
  const { clone } = sanitizeSVGForExport(svgEl, backgroundHex, false);
  const data = new XMLSerializer().serializeToString(clone);
  downloadBlob(data, filename, 'image/svg+xml;charset=utf-8');
}

export interface PNGExportResult {
  ok: boolean;
  width: number;
  height: number;
  fallbackUsed?: boolean;
  error?: string;
}

function rasterizeSVG(
  svgMarkup: string,
  width: number,
  height: number,
  scaleFactor: number,
  backgroundHex: string
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.decoding = 'sync';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scaleFactor);
        canvas.height = Math.round(height * scaleFactor);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas 2D context unavailable.'));
          return;
        }
        ctx.fillStyle = backgroundHex;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scaleFactor, scaleFactor);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (pngBlob) => {
            URL.revokeObjectURL(url);
            if (pngBlob) resolve(pngBlob);
            else reject(new Error('Failed to encode PNG blob.'));
          },
          'image/png',
          1.0
        );
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Browser could not rasterize SVG image (filter/size error).'));
    };
    img.src = url;
  });
}

export async function exportSVGToPNG(
  svgEl: SVGSVGElement | null,
  filename: string,
  scaleFactor = 2,
  backgroundHex = '#ffffff'
): Promise<PNGExportResult> {
  if (!svgEl) return { ok: false, width: 0, height: 0, error: 'Plan canvas not ready.' };

  // First try full-fidelity export (with watercolor filter & 2.5D wall shadow)
  try {
    const { clone, width, height } = sanitizeSVGForExport(svgEl, backgroundHex, false);
    const markup = new XMLSerializer().serializeToString(clone);
    const pngBlob = await rasterizeSVG(markup, width, height, scaleFactor, backgroundHex);
    const pUrl = URL.createObjectURL(pngBlob);
    triggerDownload(pUrl, filename);
    setTimeout(() => URL.revokeObjectURL(pUrl), 1500);
    return { ok: true, width: Math.round(width * scaleFactor), height: Math.round(height * scaleFactor) };
  } catch {
    // Fallback retry stripping SVG filters (fixes browsers blocking feTurbulence -> canvas)
    try {
      const { clone, width, height } = sanitizeSVGForExport(svgEl, backgroundHex, true);
      const markup = new XMLSerializer().serializeToString(clone);
      const pngBlob = await rasterizeSVG(markup, width, height, scaleFactor, backgroundHex);
      const pUrl = URL.createObjectURL(pngBlob);
      triggerDownload(pUrl, filename);
      setTimeout(() => URL.revokeObjectURL(pUrl), 1500);
      return {
        ok: true,
        width: Math.round(width * scaleFactor),
        height: Math.round(height * scaleFactor),
        fallbackUsed: true,
      };
    } catch (err2) {
      return {
        ok: false,
        width: 0,
        height: 0,
        error: err2 instanceof Error ? err2.message : String(err2),
      };
    }
  }
}

export function exportProjectJSON(project: ProjectState) {
  downloadBlob(
    JSON.stringify(project, null, 2),
    `${safeFile(project.site.projectName)}_archistudio.json`,
    'application/json'
  );
}

function safeFile(name: string) {
  return (name || 'archistudio_project').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function triggerDownload(url: string, filename: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
