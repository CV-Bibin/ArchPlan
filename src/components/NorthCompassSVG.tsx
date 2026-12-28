import React from 'react';
import { normalizeDeg } from '../utils/vastuEngine';

interface NorthCompassSVGProps {
  northAngle: number; // degrees clockwise from 12 o'clock (0 = Up, 90 = Right, 180 = Down, 270 = Left)
  x?: number;
  y?: number;
  radius?: number;
  ink?: string;
  bg?: string;
  accent?: string;
  showDegree?: boolean;
}

/**
 * Precision Architectural North Point (true continuous 0–359° rotation, crisp drafting ink geometry).
 */
export const NorthCompassSVG: React.FC<NorthCompassSVGProps> = ({
  northAngle,
  x = 0,
  y = 0,
  radius = 24,
  ink = '#0f172a',
  bg = '#ffffff',
  accent = '#0f766e',
  showDegree = true,
}) => {
  const deg = normalizeDeg(northAngle);
  const r = radius;

  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Outer hairline dial */}
      <circle r={r} fill={bg} stroke={ink} strokeWidth="1.2" />
      <circle r={r * 0.84} fill="none" stroke={ink} strokeWidth="0.45" strokeDasharray="2 2" opacity="0.45" />

      {/* Rotating pointer assembly (points to True North) */}
      <g transform={`rotate(${deg})`}>
        {/* Cardinal crosshairs */}
        <line x1="0" y1={-r * 0.85} x2="0" y2={r * 0.85} stroke={ink} strokeWidth="0.65" opacity="0.45" />
        <line x1={-r * 0.85} y1="0" x2={r * 0.85} y2="0" stroke={ink} strokeWidth="0.65" opacity="0.45" />
        {/* North solid pointer (split drafting arrow) */}
        <polygon points={`0,${-r * 0.92} ${r * 0.24},${r * 0.08} 0,${-r * 0.1}`} fill={ink} />
        <polygon points={`0,${-r * 0.92} ${-r * 0.24},${r * 0.08} 0,${-r * 0.1}`} fill={bg} stroke={ink} strokeWidth="0.9" />
        {/* South tail */}
        <polygon points={`0,${r * 0.65} ${r * 0.12},0 ${-r * 0.12},0`} fill={ink} opacity="0.25" />
        {/* Center pivot */}
        <circle r={r * 0.09} fill={accent} />

        {/* Upright 'N' label anchored beyond the North tip */}
        <g transform={`translate(0, ${-r - 8}) rotate(${-deg})`}>
          <text textAnchor="middle" dominantBaseline="central" fill={ink} fontSize={Math.max(8.5, r * 0.42)} fontWeight="800" fontFamily="monospace">
            N
          </text>
        </g>
        <g transform={`translate(${r + 7}, 0) rotate(${-deg})`}>
          <text textAnchor="middle" dominantBaseline="central" fill={ink} opacity="0.55" fontSize={Math.max(7, r * 0.3)} fontWeight="700" fontFamily="monospace">
            E
          </text>
        </g>
        <g transform={`translate(0, ${r + 8}) rotate(${-deg})`}>
          <text textAnchor="middle" dominantBaseline="central" fill={ink} opacity="0.55" fontSize={Math.max(7, r * 0.3)} fontWeight="700" fontFamily="monospace">
            S
          </text>
        </g>
        <g transform={`translate(${-r - 7}, 0) rotate(${-deg})`}>
          <text textAnchor="middle" dominantBaseline="central" fill={ink} opacity="0.55" fontSize={Math.max(7, r * 0.3)} fontWeight="700" fontFamily="monospace">
            W
          </text>
        </g>
      </g>

      {showDegree && (
        <text y={r + 20} textAnchor="middle" fill={ink} opacity="0.65" fontSize="7.5" fontFamily="monospace" fontWeight="700">
          N {deg}°
        </text>
      )}
    </g>
  );
};
