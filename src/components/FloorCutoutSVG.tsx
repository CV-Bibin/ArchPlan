import React from 'react';
import { FloorCutout } from '../types/architecture';
import { getShapeAreaSqFt, getShapePolygon, polygonCentroid } from '../utils/cadCompiler';

interface FloorCutoutSVGProps {
  cutout: FloorCutout;
  pxPerM: number;
  selected?: boolean;
  interactive?: boolean;
  showVoidFill?: boolean;
  onSelectMove?: (e: React.PointerEvent) => void;
  onToggleEdge?: (edgeIdx: number) => void;
  onResizeHandle?: (handle: 'nw' | 'ne' | 'se' | 'sw', e: React.PointerEvent) => void;
}

/**
 * Renders a Top-Floor Slab Cutout / Open-to-Below Void with crisp architectural
 * double-line Protective Handrails (Glass+Wood, Steel, or Parapet) & newel posts.
 * Clicking any edge in interactive mode toggles the protective handrail ON/OFF!
 */
export const FloorCutoutSVG: React.FC<FloorCutoutSVGProps> = ({
  cutout,
  pxPerM,
  selected = false,
  interactive = false,
  showVoidFill = true,
  onSelectMove,
  onToggleEdge,
  onResizeHandle,
}) => {
  const pts = getShapePolygon(cutout);
  const polyStr = pts.map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`).join(' ');
  const [cxM, cyM] = polygonCentroid(cutout);
  const areaSf = getShapeAreaSqFt(cutout);

  const isRect = !cutout.polygon || cutout.polygon.length === 4;
  const rx = cutout.xM * pxPerM;
  const ry = cutout.yM * pxPerM;
  const rw = cutout.wM * pxPerM;
  const rh = cutout.hM * pxPerM;

  // Handrail visual styling per railingStyle
  const railColor =
    cutout.railingStyle === 'glass_wood'
      ? '#7c4a21'
      : cutout.railingStyle === 'steel'
      ? '#334155'
      : '#475569';
  const railFill =
    cutout.railingStyle === 'glass_wood'
      ? '#bae6fd'
      : cutout.railingStyle === 'steel'
      ? '#cbd5e1'
      : '#94a3b8';
  const railHalfW = cutout.railingStyle === 'parapet' ? 3.8 : 2.6;

  return (
    <g>
      {/* Open-to-Below Slab Cutout Mask (only lightly tinted so reversed GF stair below stays crisp!) */}
      {showVoidFill && (
        <polygon
          points={polyStr}
          fill={selected ? 'rgba(225, 29, 72, 0.08)' : 'rgba(241, 245, 249, 0.28)'}
          stroke={selected ? '#e11d48' : '#64748b'}
          strokeWidth={selected ? 1.8 : 1.0}
          strokeDasharray="6 3"
          className={interactive ? 'cursor-move' : 'pointer-events-none'}
          onPointerDown={
            interactive
              ? (e) => {
                  e.stopPropagation();
                  onSelectMove?.(e);
                }
              : undefined
          }
        />
      )}

      {/* Subtle Architectural Cross-Void Diagonal Hairlines when NO stair is linked (e.g. Double-Height Void) */}
      {!cutout.linkedStairId && isRect && (
        <g stroke="#94a3b8" strokeWidth="0.7" strokeDasharray="4 4" opacity="0.65" pointerEvents="none">
          <line x1={rx} y1={ry} x2={rx + rw} y2={ry + rh} />
          <line x1={rx + rw} y1={ry} x2={rx} y2={ry + rh} />
        </g>
      )}

      {/* Cutout Tag Badge */}
      <g
        transform={`translate(${(cxM * pxPerM).toFixed(1)}, ${(ry + 11).toFixed(1)})`}
        className="pointer-events-none"
      >
        <rect
          x="-46"
          y="-7"
          width="92"
          height="13"
          rx="3"
          fill="rgba(255,255,255,0.88)"
          stroke={selected ? '#e11d48' : '#94a3b8'}
          strokeWidth="0.7"
        />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={selected ? '#be123c' : '#475569'}
          fontSize="6.7"
          fontFamily="monospace"
          fontWeight="800"
        >
          {(cutout.label || 'CUTOUT').slice(0, 12)} · -{areaSf}sf
        </text>
      </g>

      {/* Per-Edge Protective Handrails / Guardrails + Newel Posts */}
      {pts.map(([x1, y1], i) => {
        const [x2, y2] = pts[(i + 1) % pts.length];
        const sx1 = x1 * pxPerM;
        const sy1 = y1 * pxPerM;
        const sx2 = x2 * pxPerM;
        const sy2 = y2 * pxPerM;
        const dx = sx2 - sx1;
        const dy = sy2 - sy1;
        const lenPx = Math.hypot(dx, dy) || 1;
        const nx = (-dy / lenPx) * railHalfW;
        const ny = (dx / lenPx) * railHalfW;
        const enabled = Boolean(cutout.railingEdges[i]);
        const mx = (sx1 + sx2) / 2;
        const my = (sy1 + sy2) / 2;

        // Intermediate baluster posts every ~1.1m
        const segM = Math.hypot(x2 - x1, y2 - y1);
        const postCount = Math.max(2, Math.round(segM / 1.05) + 1);

        return (
          <g key={`re-${i}`}>
            {enabled ? (
              <g pointerEvents="none">
                {/* Double-line balustrade ribbon */}
                <polygon
                  points={`${(sx1 + nx).toFixed(1)},${(sy1 + ny).toFixed(1)} ${(sx2 + nx).toFixed(1)},${(sy2 + ny).toFixed(1)} ${(sx2 - nx).toFixed(1)},${(sy2 - ny).toFixed(1)} ${(sx1 - nx).toFixed(1)},${(sy1 - ny).toFixed(1)}`}
                  fill={railFill}
                  stroke={railColor}
                  strokeWidth="1.2"
                />
                {/* Center glass/rail core line */}
                {cutout.railingStyle !== 'parapet' && (
                  <line
                    x1={sx1}
                    y1={sy1}
                    x2={sx2}
                    y2={sy2}
                    stroke={railColor}
                    strokeWidth="0.9"
                    strokeDasharray={cutout.railingStyle === 'steel' ? '3 3' : undefined}
                  />
                )}
                {/* Newel / Baluster Posts */}
                {Array.from({ length: postCount }).map((_, pi) => {
                  const t = postCount === 1 ? 0.5 : pi / (postCount - 1);
                  const px = sx1 + dx * t;
                  const py = sy1 + dy * t;
                  return (
                    <rect
                      key={pi}
                      x={px - 2.6}
                      y={py - 2.6}
                      width="5.2"
                      height="5.2"
                      rx="0.8"
                      fill={railColor}
                      stroke="#ffffff"
                      strokeWidth="0.6"
                    />
                  );
                })}
              </g>
            ) : (
              /* Open arrival edge indicator when interactive */
              interactive && selected && (
                <line
                  data-export-ignore="true"
                  x1={sx1}
                  y1={sy1}
                  x2={sx2}
                  y2={sy2}
                  stroke="#10b981"
                  strokeWidth="2.2"
                  strokeDasharray="4 3"
                  pointerEvents="none"
                />
              )
            )}

            {/* Interactive clickable edge toggle chip (NEVER exported to PNG/SVG!) */}
            {interactive && selected && (
              <g
                data-export-ignore="true"
                transform={`translate(${mx.toFixed(1)}, ${my.toFixed(1)})`}
                className="cursor-pointer"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onToggleEdge?.(i);
                }}
              >
                <rect
                  x="-17"
                  y="-7"
                  width="34"
                  height="14"
                  rx="7"
                  fill={enabled ? '#0f172a' : '#ecfdf5'}
                  stroke={enabled ? '#2dd4bf' : '#059669'}
                  strokeWidth="1.2"
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={enabled ? '#2dd4bf' : '#047857'}
                  fontSize="6.6"
                  fontFamily="monospace"
                  fontWeight="800"
                >
                  {enabled ? 'RAIL' : 'OPEN'}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* 4-Corner Manual Slab-Cut Resize Handles (NEVER exported!) */}
      {interactive && selected && isRect && (
        <g data-export-ignore="true">
          {([
            { h: 'nw' as const, x: rx, y: ry, cur: 'cursor-nwse-resize' },
            { h: 'ne' as const, x: rx + rw, y: ry, cur: 'cursor-nesw-resize' },
            { h: 'se' as const, x: rx + rw, y: ry + rh, cur: 'cursor-nwse-resize' },
            { h: 'sw' as const, x: rx, y: ry + rh, cur: 'cursor-nesw-resize' },
          ]).map((pt) => (
            <rect
              key={pt.h}
              x={pt.x - 5}
              y={pt.y - 5}
              width="10"
              height="10"
              rx="2"
              fill="#ffffff"
              stroke="#e11d48"
              strokeWidth="2"
              className={pt.cur}
              onPointerDown={(e) => {
                e.stopPropagation();
                onResizeHandle?.(pt.h, e);
              }}
            />
          ))}
        </g>
      )}
    </g>
  );
};
