import React, { useMemo } from 'react';
import { StaircaseItem, StaircaseType } from '../types/architecture';
import { computeStaircaseGeometry, createStaircaseFromCatalog } from '../utils/staircaseEngine';

interface StaircaseSVGProps {
  stair: StaircaseItem;
  pxPerM: number;
  stroke: string;
  fill: string;
  accent: string;
  isPresentation: boolean;
  selected?: boolean;
  interactive?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onRotateStart?: (e: React.PointerEvent) => void;
}

/**
 * Architect-grade Top-Down Parametric Staircase Renderer (ISO / IS 962 drafting standard).
 * Supports all 10 staircase types, 1.5m diagonal break cut-line, dashed upper flight,
 * numbered treads, handrails, landing level tags, and clean editor gizmos.
 */
export const StaircaseSVG: React.FC<StaircaseSVGProps> = ({
  stair,
  pxPerM,
  stroke,
  fill,
  accent,
  isPresentation,
  selected = false,
  interactive = false,
  onPointerDown,
  onRotateStart,
}) => {
  const geom = useMemo(() => computeStaircaseGeometry(stair), [stair]);
  const cx = stair.xM * pxPerM;
  const cy = stair.yM * pxPerM;
  const rot = stair.rotationDeg || 0;
  const hw = (geom.footprintW * pxPerM) / 2;
  const hh = (geom.footprintH * pxPerM) / 2;

  const isDown = stair.mode === 'down';
  const treadBelowFill = isPresentation ? (isDown ? '#dfd4c1' : '#e7dbc6') : fill;
  const treadAboveFill = isPresentation ? '#f7f4ee' : 'none';
  const landingFill = isPresentation ? (isDown ? '#e7dfd0' : '#efe6d6') : fill;
  const railColor = isPresentation ? '#3f3f46' : stroke;

  const polyStr = (pts: [number, number][]) =>
    pts.map(([x, y]) => `${(x * pxPerM).toFixed(1)},${(y * pxPerM).toFixed(1)}`).join(' ');

  // Walk-line arrow head geometry
  const wPts = geom.walkLine;
  const arrowInfo = useMemo(() => {
    if (wPts.length < 2) return null;
    const isUp = stair.mode === 'up';
    const startPt = isUp ? wPts[0] : wPts[wPts.length - 1];
    const endPt = isUp ? wPts[wPts.length - 1] : wPts[0];
    const prevPt = isUp ? wPts[wPts.length - 2] : wPts[1];
    const ang = (Math.atan2(endPt[1] - prevPt[1], endPt[0] - prevPt[0]) * 180) / Math.PI;
    return {
      start: [startPt[0] * pxPerM, startPt[1] * pxPerM] as [number, number],
      end: [endPt[0] * pxPerM, endPt[1] * pxPerM] as [number, number],
      ang,
    };
  }, [wPts, stair.mode, pxPerM]);

  // Architectural zig-zag cut line path
  const cutPath = useMemo(() => {
    if (!geom.cutLine) return null;
    const [x1, y1, x2, y2] = geom.cutLine.map((v) => v * pxPerM);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const p1x = mx - ux * 5;
    const p1y = my - uy * 5;
    const p2x = mx - ux * 1.5 + nx * 6;
    const p2y = my - uy * 1.5 + ny * 6;
    const p3x = mx + ux * 1.5 - nx * 6;
    const p3y = my + uy * 1.5 - ny * 6;
    const p4x = mx + ux * 5;
    const p4y = my + uy * 5;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)} L ${p3x.toFixed(1)} ${p3y.toFixed(1)} L ${p4x.toFixed(1)} ${p4y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }, [geom.cutLine, pxPerM]);

  return (
    <g
      transform={`translate(${cx.toFixed(2)}, ${cy.toFixed(2)}) rotate(${rot})`}
      className={interactive ? (stair.locked ? 'cursor-not-allowed' : 'cursor-move') : ''}
      onPointerDown={interactive ? onPointerDown : undefined}
    >
      {/* Subtle 2.5D architectural shadow in Presentation mode */}
      {isPresentation && (
        <rect
          x={-hw + 2.5}
          y={-hh + 3}
          width={hw * 2}
          height={hh * 2}
          rx={stair.type === 'spiral' ? hw : 2}
          fill="rgba(15,23,42,0.12)"
          pointerEvents="none"
        />
      )}

      {/* Landings */}
      {geom.landings.map((ld, idx) => (
        <g key={`ld-${idx}`}>
          <polygon
            points={polyStr(ld.pts)}
            fill={landingFill}
            stroke={stroke}
            strokeWidth="0.95"
          />
          {ld.label && (
            <g transform={`translate(${(ld.cx * pxPerM).toFixed(1)}, ${(ld.cy * pxPerM).toFixed(1)}) rotate(${-rot})`}>
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fill={stroke}
                opacity="0.72"
                fontSize="6.8"
                fontFamily="monospace"
                fontWeight="700"
                className="pointer-events-none"
              >
                {ld.label}
              </text>
            </g>
          )}
        </g>
      ))}

      {/* Upper-Floor Reversed Stairwell Void Rim (automatic top-floor descending look-down view) */}
      {isDown && (
        <rect
          x={-hw - 1}
          y={-hh - 1}
          width={hw * 2 + 2}
          height={hh * 2 + 2}
          rx={stair.type === 'spiral' ? hw : 1.5}
          fill="none"
          stroke={accent}
          strokeWidth="1.2"
          strokeDasharray="5 3"
          opacity="0.72"
          pointerEvents="none"
        />
      )}

      {/* Treads (GF UP: below cut-line solid, above dashed | FF DN: all treads solid with depth fade descending to GF!) */}
      {geom.treads.map((tr, idx) => {
        const depthFade = isDown && isPresentation ? Math.max(0.58, 0.98 - (tr.num / Math.max(1, geom.totalTreads)) * 0.36) : 0.96;
        return (
        <g key={`tr-${idx}`}>
          <polygon
            points={polyStr(tr.pts)}
            fill={tr.aboveCut ? treadAboveFill : treadBelowFill}
            fillOpacity={tr.aboveCut ? (isPresentation ? 0.65 : 0.2) : depthFade}
            stroke={stroke}
            strokeWidth={tr.aboveCut ? 0.7 : 0.95}
            strokeDasharray={tr.aboveCut ? '3 2' : undefined}
          />
          {stair.showStepNumbers && (tr.num === 1 || tr.num === geom.totalTreads || tr.num % 2 === 1) && (
            <g transform={`translate(${(tr.cx * pxPerM).toFixed(1)}, ${(tr.cy * pxPerM).toFixed(1)}) rotate(${-rot})`}>
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fill={stroke}
                opacity={tr.aboveCut ? 0.45 : 0.72}
                fontSize="6.2"
                fontFamily="monospace"
                fontWeight="700"
                className="pointer-events-none"
              >
                {tr.num}
              </text>
            </g>
          )}
        </g>
        );
      })}

      {/* Central Structural Pole for Spiral Staircase */}
      {geom.spiralCenter && (
        <circle
          cx="0"
          cy="0"
          r={geom.spiralCenter.rInner * pxPerM}
          fill={isPresentation ? '#475569' : stroke}
          stroke={stroke}
          strokeWidth="1.1"
        />
      )}

      {/* Handrails / Balustrades */}
      {stair.showHandrail &&
        geom.handrails.map((rail, idx) => (
          <polyline
            key={`hr-${idx}`}
            points={polyStr(rail)}
            fill="none"
            stroke={railColor}
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
          />
        ))}

      {/* Walk-Line Path + Start Circle + Directional Arrowhead + UP/DN Callout */}
      {wPts.length >= 2 && (
        <g className="pointer-events-none">
          <polyline
            points={polyStr(wPts)}
            fill="none"
            stroke={accent}
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          {arrowInfo && (
            <>
              <circle cx={arrowInfo.start[0]} cy={arrowInfo.start[1]} r="2.8" fill="#ffffff" stroke={accent} strokeWidth="1.4" />
              <g transform={`translate(${arrowInfo.end[0].toFixed(1)}, ${arrowInfo.end[1].toFixed(1)}) rotate(${arrowInfo.ang.toFixed(1)})`}>
                <polyline points="-6,-3.5 0,0 -6,3.5" fill="none" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </g>
              <g transform={`translate(${(arrowInfo.start[0]).toFixed(1)}, ${(arrowInfo.start[1] - 9).toFixed(1)}) rotate(${-rot})`}>
                <rect x="-14" y="-5.5" width="28" height="11" rx="2.5" fill={isDown ? '#0f172a' : 'rgba(255,255,255,0.92)'} stroke={accent} strokeWidth="0.7" />
                <text textAnchor="middle" dominantBaseline="central" fill={isDown ? '#2dd4bf' : accent} fontSize="7.2" fontFamily="monospace" fontWeight="800">
                  {stair.mode === 'up' ? 'UP' : 'DN ↓'}
                </text>
              </g>
            </>
          )}
        </g>
      )}

      {/* Architectural 1.5m Zig-Zag Cut Break Line */}
      {cutPath && (
        <path
          d={cutPath}
          fill="none"
          stroke={isPresentation ? '#0f172a' : stroke}
          strokeWidth="1.4"
          className="pointer-events-none"
        />
      )}

      {/* Editor Selection Gizmo (NEVER exported to PNG/SVG/Print!) */}
      {interactive && selected && (
        <g data-export-ignore="true">
          <rect
            x={-hw - 4}
            y={-hh - 4}
            width={hw * 2 + 8}
            height={hh * 2 + 8}
            fill="rgba(15, 118, 110, 0.08)"
            stroke={stair.locked ? '#f59e0b' : '#0f766e'}
            strokeWidth="1.7"
            strokeDasharray="4 2"
            pointerEvents="none"
          />
          {!stair.locked && (
            <>
              <line x1={0} y1={-hh - 4} x2={0} y2={-hh - 22} stroke="#0f766e" strokeWidth="1.5" />
              <circle
                cx={0}
                cy={-hh - 24}
                r="5.5"
                fill="#ffffff"
                stroke="#0f766e"
                strokeWidth="2"
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onRotateStart?.(e);
                }}
              />
            </>
          )}
        </g>
      )}
    </g>
  );
};

/**
 * Crisp Miniature Architectural Icon for each Staircase Type in the Catalog Gallery.
 */
export const StaircaseMiniIcon: React.FC<{ type: StaircaseType; active?: boolean }> = ({ type, active }) => {
  const sample = useMemo(
    () =>
      createStaircaseFromCatalog(type, 0, 0, undefined, {
        showStepNumbers: false,
        showCutLine: false,
        floorHeightM: type === 'plinth_steps' ? 0.6 : 2.7,
      }),
    [type]
  );
  const geom = useMemo(() => computeStaircaseGeometry(sample), [sample]);
  const maxDim = Math.max(geom.footprintW, geom.footprintH, 1.5);
  const sc = 34 / maxDim;
  const polyStr = (pts: [number, number][]) =>
    pts.map(([x, y]) => `${(x * sc).toFixed(1)},${(y * sc).toFixed(1)}`).join(' ');

  return (
    <svg viewBox="-22 -22 44 44" className="h-9 w-9 shrink-0">
      {geom.landings.map((l, i) => (
        <polygon key={`ml-${i}`} points={polyStr(l.pts)} fill={active ? '#ccfbf1' : '#f1f5f9'} stroke={active ? '#0f766e' : '#475569'} strokeWidth="0.9" />
      ))}
      {geom.treads.map((t, i) => (
        <polygon key={`mt-${i}`} points={polyStr(t.pts)} fill={active ? '#e6fffa' : '#ffffff'} stroke={active ? '#0f766e' : '#475569'} strokeWidth="0.8" />
      ))}
      {geom.spiralCenter && <circle r={geom.spiralCenter.rInner * sc} fill={active ? '#0f766e' : '#334155'} />}
      {geom.walkLine.length >= 2 && (
        <polyline points={polyStr(geom.walkLine)} fill="none" stroke={active ? '#0d9488' : '#0284c7'} strokeWidth="1.2" />
      )}
    </svg>
  );
};

/**
 * Live 2D Side-Section Profile Preview for the Staircase Engineering Inspector.
 * Visualizes Floor-to-Floor Height, Step Profile, Pitch Angle, Landing Level, and Headroom Clearance!
 */
export const StaircaseSectionPreview: React.FC<{ stair: StaircaseItem }> = ({ stair }) => {
  const geom = useMemo(() => computeStaircaseGeometry(stair), [stair]);
  const isTurn = ['dogleg', 'l_shaped', 'open_well', 'winder_l', 'winder_u', 'bifurcated'].includes(stair.type);
  const stepsShown = isTurn ? Math.max(4, Math.round(geom.totalRisers * (stair.firstFlightRatio || 0.5))) : Math.min(18, geom.totalRisers);

  const W = 230;
  const H = 104;
  const padL = 26;
  const padB = 18;
  const padT = 14;
  const drawW = W - padL - 26;
  const drawH = H - padB - padT;

  const flightRunM = stepsShown * (geom.treadMm / 1000) + (isTurn ? 0.95 : 0);
  const flightRiseM = isTurn ? stepsShown * (geom.actualRiserMm / 1000) : stair.floorHeightM;
  const maxRise = Math.max(0.6, stair.floorHeightM);
  const scX = drawW / Math.max(1.2, flightRunM);
  const scY = drawH / maxRise;

  const pts: string[] = [`${padL},${H - padB}`];
  const rM = geom.actualRiserMm / 1000;
  const tM = geom.treadMm / 1000;
  for (let i = 0; i < stepsShown; i++) {
    const x0 = padL + i * tM * scX;
    const x1 = padL + (i + 1) * tM * scX;
    const yTop = H - padB - (i + 1) * rM * scY;
    pts.push(`${x0.toFixed(1)},${yTop.toFixed(1)}`);
    pts.push(`${x1.toFixed(1)},${yTop.toFixed(1)}`);
  }
  if (isTurn) {
    pts.push(`${(padL + flightRunM * scX).toFixed(1)},${(H - padB - flightRiseM * scY).toFixed(1)}`);
  }

  const topSlabY = H - padB - stair.floorHeightM * scY;

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
      <div className="mb-1 flex items-center justify-between text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
        <span>2D Section Profile</span>
        <span className="font-mono text-teal-700">
          {geom.totalRisers}R × {geom.actualRiserMm}mm · {geom.pitchDeg}°
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[92px] w-full">
        {/* Ground Floor Slab */}
        <line x1="8" y1={H - padB} x2={W - 8} y2={H - padB} stroke="#0f172a" strokeWidth="1.6" />
        <text x="10" y={H - 5} fill="#64748b" fontSize="7" fontFamily="monospace">FFL +0.00m</text>

        {/* Upper Floor Slab */}
        {stair.type !== 'plinth_steps' && (
          <>
            <line x1="8" y1={topSlabY} x2={W - 8} y2={topSlabY} stroke="#0f172a" strokeWidth="1.2" strokeDasharray="4 3" />
            <text x={W - 10} y={topSlabY - 3} textAnchor="end" fill="#0f766e" fontSize="7" fontFamily="monospace" fontWeight="700">
              +{stair.floorHeightM.toFixed(2)}m
            </text>
          </>
        )}

        {/* Stepped Flight Profile */}
        <polyline points={pts.join(' ')} fill="none" stroke="#0f172a" strokeWidth="1.6" strokeLinejoin="miter" />

        {/* Soffit Waist Slab Line */}
        <line
          x1={padL + 4}
          y1={H - padB}
          x2={padL + stepsShown * tM * scX}
          y2={H - padB - flightRiseM * scY + 7}
          stroke="#94a3b8"
          strokeWidth="1.1"
          strokeDasharray="3 2"
        />

        {/* Headroom Clearance Indicator */}
        {stair.type !== 'plinth_steps' && (
          <g>
            <line x1={padL + 14} y1={topSlabY + 2} x2={padL + 14} y2={H - padB - 2} stroke={geom.headroomOk ? '#059669' : '#dc2626'} strokeWidth="1" />
            <text x={padL + 18} y={(topSlabY + H - padB) / 2 + 2} fill={geom.headroomOk ? '#047857' : '#dc2626'} fontSize="7" fontFamily="monospace" fontWeight="700">
              CLR {geom.headroomM}m
            </text>
          </g>
        )}

        {/* Height Dimension on Left */}
        <line x1="16" y1={topSlabY} x2="16" y2={H - padB} stroke="#64748b" strokeWidth="0.8" />
        <text x="12" y={(topSlabY + H - padB) / 2} textAnchor="middle" fill="#475569" fontSize="7" fontFamily="monospace" transform={`rotate(-90, 12, ${(topSlabY + H - padB) / 2})`}>
          {stair.floorHeightM.toFixed(2)}m
        </text>
      </svg>
    </div>
  );
};
