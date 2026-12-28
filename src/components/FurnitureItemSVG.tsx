import React from 'react';
import { FurnitureItem, LandscapeTree } from '../types/architecture';

interface ItemProps {
  item: FurnitureItem;
  pxPerM: number;
  stroke: string;
  fill: string;
  accent: string;
  isPresentation: boolean;
  selected?: boolean;
  outOfBounds?: boolean;
  interactive?: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
  onRotateStart?: (e: React.PointerEvent) => void;
  onResizeStart?: (e: React.PointerEvent) => void;
}

function renderShrubCluster(r: number, color: string, isPresentation: boolean) {
  const spokes = 14;
  const pts: string[] = [];
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const rad = i % 2 === 0 ? r : r * 0.72;
    pts.push(`${(Math.cos(a) * rad).toFixed(1)},${(Math.sin(a) * rad).toFixed(1)}`);
  }
  return (
    <g opacity="0.92">
      {isPresentation && <circle cx={2} cy={2.5} r={r * 0.85} fill="rgba(30,38,28,0.22)" />}
      <polygon points={pts.join(' ')} fill={color} opacity={isPresentation ? 0.68 : 0.25} stroke={isPresentation ? 'none' : color} strokeWidth="0.9" />
      <circle r={r * 0.62} fill={color} opacity={isPresentation ? 0.78 : 0.35} />
      {isPresentation && <circle cx={-r * 0.16} cy={-r * 0.16} r={r * 0.3} fill="#8a9a80" opacity="0.55" />}
    </g>
  );
}

export const FurnitureItemSVG: React.FC<ItemProps> = ({
  item,
  pxPerM,
  stroke,
  fill,
  accent,
  isPresentation,
  selected = false,
  outOfBounds = false,
  interactive = false,
  onPointerDown,
  onRotateStart,
  onResizeStart,
}) => {
  const w = Math.max(8, item.wM * pxPerM);
  const d = Math.max(8, item.dM * pxPerM);
  const hw = w / 2;
  const hd = d / 2;
  const thin = Math.max(0.75, 0.9);
  const fFill = isPresentation ? '#ffffff' : fill;
  const woodFill = isPresentation ? '#e0d2bc' : fill;
  const softFill = isPresentation ? '#f4f1ea' : fill;
  const cx = item.xM * pxPerM;
  const cy = item.yM * pxPerM;
  const fx = item.flipX ? -1 : 1;

  const drawBody = () => {
    switch (item.kind) {
      case 'rug':
        return (
          <g>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" fill={isPresentation ? '#ebe6dc' : 'rgba(148,163,184,0.1)'} stroke={isPresentation ? '#c8c0b1' : stroke} strokeWidth="0.7" strokeDasharray={isPresentation ? undefined : '4 3'} />
            {isPresentation && <rect x={-hw + 5} y={-hd + 5} width={Math.max(2, w - 10)} height={Math.max(2, d - 10)} fill="none" stroke="#d5cec1" strokeWidth="0.6" />}
          </g>
        );

      case 'sofa_3':
      case 'sofa_2': {
        const seats = item.kind === 'sofa_3' ? 3 : 2;
        const arm = Math.min(w * 0.08, 0.14 * pxPerM);
        const back = Math.min(d * 0.28, 0.2 * pxPerM);
        const seatW = (w - arm * 2) / seats;
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2.5" />
            <rect x={-hw} y={-hd} width={w} height={back} rx="2" fill={softFill} />
            <rect x={-hw} y={-hd} width={arm} height={d} rx="1.5" fill={softFill} />
            <rect x={hw - arm} y={-hd} width={arm} height={d} rx="1.5" fill={softFill} />
            {Array.from({ length: seats - 1 }).map((_, i) => (
              <line key={i} x1={-hw + arm + seatW * (i + 1)} y1={-hd + back} x2={-hw + arm + seatW * (i + 1)} y2={hd} strokeOpacity="0.65" />
            ))}
          </g>
        );
      }

      case 'l_sofa': {
        const leg = Math.min(w * 0.34, d * 0.52);
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <path d={`M ${-hw} ${-hd} H ${hw} V ${-hd + leg} H ${-hw + leg} V ${hd} H ${-hw} Z`} />
            <line x1={-hw} y1={-hd + leg * 0.28} x2={hw} y2={-hd + leg * 0.28} />
            <line x1={-hw + leg * 0.28} y1={-hd} x2={-hw + leg * 0.28} y2={hd} />
            <line x1={-hw + w * 0.5} y1={-hd + leg * 0.28} x2={-hw + w * 0.5} y2={-hd + leg} strokeOpacity="0.55" />
            <line x1={-hw + w * 0.74} y1={-hd + leg * 0.28} x2={-hw + w * 0.74} y2={-hd + leg} strokeOpacity="0.55" />
          </g>
        );
      }

      case 'armchair':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="3" />
            <rect x={-hw} y={-hd} width={w} height={d * 0.28} rx="2" fill={softFill} />
            <rect x={-hw} y={-hd + d * 0.1} width={w * 0.18} height={d * 0.88} rx="1.5" fill={softFill} />
            <rect x={hw - w * 0.18} y={-hd + d * 0.1} width={w * 0.18} height={d * 0.88} rx="1.5" fill={softFill} />
          </g>
        );

      case 'coffee_table':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={isPresentation ? '#fcfbf8' : fill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2.5" />
            <rect x={-hw + 4} y={-hd + 4} width={Math.max(2, w - 8)} height={Math.max(2, d - 8)} rx="1.5" fill="none" strokeOpacity="0.4" />
          </g>
        );

      case 'tv_unit':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={softFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="1.5" />
            <line x1={-hw * 0.65} y1={0} x2={hw * 0.65} y2={0} strokeWidth={Math.max(1.5, d * 0.14)} />
          </g>
        );

      case 'king_bed':
      case 'queen_bed':
      case 'single_bed': {
        const pillows = item.kind === 'single_bed' ? 1 : 2;
        const pH = d * 0.19;
        const pGap = w * 0.06;
        const pW = (w - pGap * (pillows + 1)) / pillows;
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2.5" />
            {/* Headboard bar */}
            <rect x={-hw} y={-hd} width={w} height={Math.max(3, d * 0.045)} fill={woodFill} />
            {Array.from({ length: pillows }).map((_, i) => (
              <rect
                key={i}
                x={-hw + pGap + i * (pW + pGap)}
                y={-hd + d * 0.08}
                width={pW}
                height={pH}
                rx="2.5"
                fill={softFill}
              />
            ))}
            {/* Folded duvet line */}
            <line x1={-hw} y1={-hd + d * 0.36} x2={hw} y2={-hd + d * 0.36} strokeDasharray="3 2" opacity="0.6" />
            <path d={`M ${-hw} ${-hd + d * 0.44} Q 0 ${-hd + d * 0.52} ${hw} ${-hd + d * 0.43}`} fill="none" strokeOpacity="0.65" />
          </g>
        );
      }

      case 'nightstand':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="1.5" />
            <circle r={Math.min(w, d) * 0.24} fill={softFill} />
          </g>
        );

      case 'wardrobe': {
        const panels = Math.max(3, Math.round(item.wM / 0.35));
        const pw = w / panels;
        return (
          <g stroke={stroke} strokeWidth={thin} fill={softFill}>
            <rect x={-hw} y={-hd} width={w} height={d} />
            {Array.from({ length: panels }).map((_, i) => (
              <line key={i} x1={-hw + (i + 0.5) * pw} y1={-hd + 2} x2={-hw + (i + 0.5) * pw} y2={hd - 2} strokeOpacity="0.55" />
            ))}
            <line x1={-hw} y1={hd - 3} x2={hw} y2={hd - 3} strokeOpacity="0.5" />
          </g>
        );
      }

      case 'study_desk':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d * 0.72} rx="1.5" fill={softFill} />
            <circle cx="0" cy={hd - d * 0.22} r={Math.min(w, d) * 0.22} />
            <rect x={-w * 0.2} y={-hd + 3} width={w * 0.4} height={d * 0.24} rx="1" />
          </g>
        );

      case 'dining_4':
      case 'dining_6':
      case 'dining_8': {
        const perSide = item.kind === 'dining_8' ? 4 : item.kind === 'dining_6' ? 3 : 2;
        const tw = w * 0.88;
        const td = d * 0.56;
        const chW = Math.min(tw / (perSide + 0.8), 0.36 * pxPerM);
        const chD = d * 0.19;
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            {Array.from({ length: perSide }).map((_, i) => {
              const cxOff = -tw / 2 + ((i + 0.5) / perSide) * tw;
              return (
                <React.Fragment key={i}>
                  <rect x={cxOff - chW / 2} y={-hd} width={chW} height={chD} rx="2" />
                  <rect x={cxOff - chW / 2} y={hd - chD} width={chW} height={chD} rx="2" />
                </React.Fragment>
              );
            })}
            <rect x={-tw / 2} y={-td / 2} width={tw} height={td} rx="3" />
            {isPresentation && <rect x={-tw / 2 + 6} y={-td * 0.18} width={Math.max(4, tw - 12)} height={td * 0.36} fill="#f1ece1" stroke="none" />}
          </g>
        );
      }

      case 'bar_stool':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <circle r={Math.min(hw, hd)} />
            <circle r={Math.min(hw, hd) * 0.42} strokeOpacity="0.45" fill="none" />
          </g>
        );

      case 'crockery':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={softFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="1" />
            <line x1={-hw} y1={0} x2={hw} y2={0} strokeOpacity="0.5" />
          </g>
        );

      case 'counter_straight':
        return <rect x={-hw} y={-hd} width={w} height={d} fill={isPresentation ? '#f7f5f0' : fill} stroke={stroke} strokeWidth={thin} />;

      case 'counter_l': {
        const s = Math.min(0.6 * pxPerM, Math.min(w, d) * 0.32);
        return (
          <path
            d={`M ${-hw} ${-hd} H ${hw} V ${-hd + s} H ${-hw + s} V ${hd} H ${-hw} Z`}
            fill={isPresentation ? '#f7f5f0' : fill}
            stroke={stroke}
            strokeWidth={thin}
          />
        );
      }

      case 'counter_u': {
        const s = Math.min(0.6 * pxPerM, Math.min(w, d) * 0.25);
        return (
          <path
            d={`M ${-hw} ${-hd} H ${hw} V ${hd} H ${hw - s} V ${-hd + s} H ${-hw + s} V ${hd} H ${-hw} Z`}
            fill={isPresentation ? '#f7f5f0' : fill}
            stroke={stroke}
            strokeWidth={thin}
          />
        );
      }

      case 'hob_4':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={isPresentation ? '#e5e7eb' : fill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            {[-0.25, 0.25].map((ox, i) =>
              [-0.24, 0.24].map((oy, j) => (
                <circle key={`${i}-${j}`} cx={ox * w} cy={oy * d} r={Math.min(w, d) * 0.16} fill="#ffffff" />
              ))
            )}
          </g>
        );

      case 'sink_double':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <rect x={-hw + 3} y={-hd + 3} width={w / 2 - 4.5} height={Math.max(4, d - 6)} rx="1.5" />
            <rect x={1.5} y={-hd + 3} width={w / 2 - 4.5} height={Math.max(4, d - 6)} rx="1.5" />
            <circle cx={-w * 0.24} cy={0} r={2} />
            <circle cx={w * 0.24} cy={0} r={2} />
          </g>
        );

      case 'fridge':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={isPresentation ? '#f3f4f6' : fill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <line x1={-hw} y1={hd - 4} x2={hw} y2={hd - 4} />
            <text y="3" textAnchor="middle" fill={stroke} fontSize="6.5" fontFamily="monospace" fontWeight="700" stroke="none">
              FR
            </text>
          </g>
        );

      case 'washing_machine':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <circle r={Math.min(hw, hd) * 0.6} fill="none" />
            <circle r={Math.min(hw, hd) * 0.28} strokeOpacity="0.4" fill="none" />
          </g>
        );

      case 'wc':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d * 0.3} rx="1.5" />
            <ellipse cx="0" cy={d * 0.14} rx={hw * 0.85} ry={hd * 0.66} />
          </g>
        );

      case 'washbasin':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <ellipse cx="0" cy={d * 0.06} rx={hw * 0.68} ry={hd * 0.6} />
            <circle cx="0" cy={-hd * 0.56} r="1.8" />
          </g>
        );

      case 'shower_zone':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={isPresentation ? 'rgba(226,232,240,0.45)' : 'none'}>
            <rect x={-hw} y={-hd} width={w} height={d} strokeDasharray="3 2" />
            <line x1={-hw} y1={-hd} x2={hw} y2={hd} strokeOpacity="0.4" />
            <line x1={hw} y1={-hd} x2={-hw} y2={hd} strokeOpacity="0.4" />
            <circle r={3} fill={fFill} />
          </g>
        );

      case 'bathtub':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="3" />
            <rect x={-hw + 4} y={-hd + 4} width={Math.max(4, w - 8)} height={Math.max(4, d - 8)} rx={Math.min(hw, hd) * 0.55} />
            <circle cx={hw - 10} cy="0" r="2.2" />
          </g>
        );

      case 'stair_dogleg': {
        const steps = 9;
        const stepW = w / steps;
        const gap = 3;
        return (
          <g stroke={stroke} strokeWidth={thin} fill="none">
            {/* Upper flight */}
            <rect x={-hw} y={-hd} width={w} height={hd - gap / 2} fill={isPresentation ? '#f8f6f2' : fill} />
            {Array.from({ length: steps - 1 }).map((_, i) => (
              <line key={`u-${i}`} x1={-hw + (i + 1) * stepW} y1={-hd} x2={-hw + (i + 1) * stepW} y2={-gap / 2} />
            ))}
            {/* Lower flight */}
            <rect x={-hw} y={gap / 2} width={w} height={hd - gap / 2} fill={woodFill} />
            {Array.from({ length: steps - 1 }).map((_, i) => (
              <line key={`l-${i}`} x1={-hw + (i + 1) * stepW} y1={gap / 2} x2={-hw + (i + 1) * stepW} y2={hd} />
            ))}
            {/* UP arrow */}
            <line x1={-hw + 8} y1={hd * 0.52} x2={hw - 10} y2={hd * 0.52} stroke={accent} strokeWidth="1.4" />
            <polyline points={`${hw - 16},${hd * 0.52 - 4} ${hw - 10},${hd * 0.52} ${hw - 16},${hd * 0.52 + 4}`} stroke={accent} strokeWidth="1.4" />
          </g>
        );
      }

      case 'stair_straight': {
        const steps = Math.max(6, Math.round(item.wM / 0.28));
        const stepW = w / steps;
        return (
          <g stroke={stroke} strokeWidth={thin} fill={woodFill}>
            <rect x={-hw} y={-hd} width={w} height={d} />
            {Array.from({ length: steps - 1 }).map((_, i) => (
              <line key={i} x1={-hw + (i + 1) * stepW} y1={-hd} x2={-hw + (i + 1) * stepW} y2={hd} />
            ))}
            <line x1={-hw + 8} y1={0} x2={hw - 10} y2={0} stroke={accent} strokeWidth="1.4" />
            <polyline points={`${hw - 16},-4 ${hw - 10},0 ${hw - 16},4`} stroke={accent} strokeWidth="1.4" fill="none" />
          </g>
        );
      }

      case 'entry_steps':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={isPresentation ? '#ebe8e1' : fill}>
            {[0, 1, 2].map((i) => (
              <rect key={i} x={-hw} y={-hd + (d / 3) * i} width={w} height={d / 3} />
            ))}
          </g>
        );

      case 'pooja_altar':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={woodFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <circle r={Math.min(hw, hd) * 0.4} fill={isPresentation ? '#fef3c7' : fill} />
            <circle r={Math.min(hw, hd) * 0.16} fill="#f59e0b" stroke="none" />
          </g>
        );

      case 'courtyard_shrub':
        return renderShrubCluster(Math.min(hw, hd), isPresentation ? '#5a6b52' : accent, isPresentation);

      case 'planter_box':
        return (
          <g>
            <rect x={-hw} y={-hd} width={w} height={d} fill={isPresentation ? '#d7dde2' : fill} stroke={stroke} strokeWidth={thin} />
            {renderShrubCluster(Math.min(hw, hd) * 0.72, isPresentation ? '#586852' : accent, isPresentation)}
          </g>
        );

      case 'veranda_bench':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={woodFill}>
            <rect x={-hw} y={-hd} width={w} height={d} rx="2" />
            <line x1={-hw + 3} y1={-hd + d * 0.35} x2={hw - 3} y2={-hd + d * 0.35} strokeOpacity="0.6" />
            <line x1={-hw + 3} y1={-hd + d * 0.68} x2={hw - 3} y2={-hd + d * 0.68} strokeOpacity="0.6" />
          </g>
        );

      case 'car_sedan':
      case 'car_suv': {
        const isSuv = item.kind === 'car_suv';
        return (
          <g>
            {isPresentation && (
              <rect x={-hw + 4} y={-hd + 5} width={w} height={d} rx={w * 0.3} fill="rgba(15,23,42,0.22)" />
            )}
            <rect x={-hw} y={-hd} width={w} height={d} rx={w * (isSuv ? 0.24 : 0.34)} fill={isPresentation ? '#fdfdfd' : fill} stroke={stroke} strokeWidth="1.2" />
            {/* Side mirrors */}
            <rect x={-hw - 4} y={-d * 0.22} width={5} height={7} rx="2" fill="#e4e4e7" stroke={stroke} strokeWidth="0.7" />
            <rect x={hw - 1} y={-d * 0.22} width={5} height={7} rx="2" fill="#e4e4e7" stroke={stroke} strokeWidth="0.7" />
            {/* Hood lines */}
            <path d={`M ${-w * 0.32} ${-d * 0.44} L ${-w * 0.24} ${-d * 0.2}`} stroke={stroke} strokeOpacity="0.4" strokeWidth="0.8" fill="none" />
            <path d={`M ${w * 0.32} ${-d * 0.44} L ${w * 0.24} ${-d * 0.2}`} stroke={stroke} strokeOpacity="0.4" strokeWidth="0.8" fill="none" />
            {/* Windscreen & Rear glass */}
            <path d={`M ${-w * 0.38} ${-d * 0.2} Q 0 ${-d * 0.27} ${w * 0.38} ${-d * 0.2} L ${w * 0.32} ${-d * 0.04} Q 0 ${-d * 0.08} ${-w * 0.32} ${-d * 0.04} Z`} fill="#cbd5e1" stroke={stroke} strokeWidth="0.75" />
            <path d={`M ${-w * 0.32} ${d * (isSuv ? 0.26 : 0.22)} Q 0 ${d * 0.3} ${w * 0.32} ${d * (isSuv ? 0.26 : 0.22)} L ${w * 0.36} ${d * (isSuv ? 0.4 : 0.35)} Q 0 ${d * 0.44} ${-w * 0.36} ${d * (isSuv ? 0.4 : 0.35)} Z`} fill="#cbd5e1" stroke={stroke} strokeWidth="0.75" />
            {/* Roof */}
            <rect x={-w * 0.31} y={-d * 0.03} width={w * 0.62} height={d * (isSuv ? 0.29 : 0.25)} rx="3" fill={isPresentation ? '#ffffff' : fill} stroke={stroke} strokeOpacity="0.55" strokeWidth="0.8" />
          </g>
        );
      }

      case 'scooter':
        return (
          <g stroke={stroke} strokeWidth={thin} fill={fFill}>
            <rect x={-hw * 0.55} y={-hd} width={w * 0.55} height={d} rx={hw * 0.35} />
            <line x1={-hw} y1={-d * 0.28} x2={hw} y2={-d * 0.28} strokeWidth="2.2" />
            <rect x={-hw * 0.42} y={-d * 0.05} width={w * 0.42} height={d * 0.42} rx="4" fill={softFill} />
          </g>
        );

      default:
        return <rect x={-hw} y={-hd} width={w} height={d} fill={fFill} stroke={stroke} strokeWidth={thin} />;
    }
  };

  return (
    <g
      transform={`translate(${cx}, ${cy}) rotate(${item.rotationDeg || 0}) scale(${fx}, 1)`}
      className={interactive ? (item.locked ? 'cursor-not-allowed' : 'cursor-move') : ''}
      onPointerDown={interactive ? onPointerDown : undefined}
    >
      {drawBody()}

      {/* Out-of-bounds warning border (editor only) */}
      {interactive && outOfBounds && !selected && (
        <rect
          data-export-ignore="true"
          x={-hw - 2}
          y={-hd - 2}
          width={w + 4}
          height={d + 4}
          fill="none"
          stroke="#f59e0b"
          strokeWidth="1.4"
          strokeDasharray="3 2"
          pointerEvents="none"
        />
      )}

      {/* Editor Selection Gizmo (NEVER exported to PNG/SVG/Print!) */}
      {interactive && selected && (
        <g data-export-ignore="true">
          <rect
            x={-hw - 3}
            y={-hd - 3}
            width={w + 6}
            height={d + 6}
            fill="rgba(2, 132, 199, 0.07)"
            stroke={item.locked ? '#f59e0b' : '#0284c7'}
            strokeWidth="1.6"
            strokeDasharray="4 2"
            pointerEvents="none"
          />
          {!item.locked && (
            <>
              {/* Rotation lollipop handle */}
              <line x1={0} y1={-hd - 3} x2={0} y2={-hd - 20} stroke="#0284c7" strokeWidth="1.4" />
              <circle
                cx={0}
                cy={-hd - 22}
                r="5.5"
                fill="#ffffff"
                stroke="#0284c7"
                strokeWidth="2"
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onRotateStart?.(e);
                }}
              />
              {/* Bottom-right resize handle (un-flip X visually) */}
              <rect
                x={hw - 1}
                y={hd - 1}
                width="9"
                height="9"
                rx="2"
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth="1.5"
                className="cursor-nwse-resize"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onResizeStart?.(e);
                }}
              />
            </>
          )}
        </g>
      )}
    </g>
  );
};

export const CanopyTreeSVG: React.FC<{
  tree: LandscapeTree;
  pxPerM: number;
  selected?: boolean;
  isPresentation: boolean;
  onPointerDown?: (e: React.PointerEvent) => void;
}> = ({ tree, pxPerM, selected, isPresentation, onPointerDown }) => {
  const cx = tree.xM * pxPerM;
  const cy = tree.yM * pxPerM;
  const r = tree.radiusM * pxPerM;

  if (!isPresentation) {
    return (
      <g transform={`translate(${cx}, ${cy})`} onPointerDown={onPointerDown} className="cursor-move">
        <circle r={r} fill="rgba(16,185,129,0.12)" stroke="#16a34a" strokeWidth="1" strokeDasharray="3 2" />
        <line x1={-r * 0.35} y1={0} x2={r * 0.35} y2={0} stroke="#16a34a" strokeWidth="0.8" />
        <line x1={0} y1={-r * 0.35} x2={0} y2={r * 0.35} stroke="#16a34a" strokeWidth="0.8" />
        {selected && <circle data-export-ignore="true" r={r + 4} fill="none" stroke="#0284c7" strokeWidth="1.5" strokeDasharray="4 3" />}
      </g>
    );
  }

  const spikes = tree.variant === 2 ? 32 : 24;
  const ring1: string[] = [];
  const ring2: string[] = [];
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2;
    const jitter = 0.78 + ((i * 37 + tree.variant * 13) % 10) * 0.032;
    ring1.push(`${(Math.cos(a) * r * jitter).toFixed(1)},${(Math.sin(a) * r * jitter).toFixed(1)}`);
    const j2 = 0.45 + ((i * 23 + tree.variant * 7) % 10) * 0.025;
    ring2.push(`${(Math.cos(a + 0.1) * r * j2).toFixed(1)},${(Math.sin(a + 0.1) * r * j2).toFixed(1)}`);
  }

  return (
    <g transform={`translate(${cx}, ${cy})`} onPointerDown={onPointerDown} className="cursor-move">
      <circle cx={r * 0.14} cy={r * 0.18} r={r * 0.85} fill="rgba(34, 40, 32, 0.25)" />
      <polygon points={ring1.join(' ')} fill="#5f665d" opacity="0.62" />
      <circle r={r * 0.68} fill="#4d544b" opacity="0.58" />
      <polygon points={ring2.join(' ')} fill="#8b9487" opacity="0.7" />
      <circle cx={-r * 0.15} cy={-r * 0.15} r={r * 0.26} fill="#a8b2a2" opacity="0.62" />
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={Math.cos(a) * r * 0.15}
            y1={Math.sin(a) * r * 0.15}
            x2={Math.cos(a) * r * 0.86}
            y2={Math.sin(a) * r * 0.86}
            stroke="#363c35"
            strokeWidth="0.65"
            opacity="0.38"
          />
        );
      })}
      {selected && <circle data-export-ignore="true" r={r + 5} fill="none" stroke="#0f172a" strokeWidth="1.8" strokeDasharray="4 3" />}
    </g>
  );
};
