import type { ReactNode, SVGProps } from 'react';
import { PITCH_L, PITCH_W } from '../data/simulator';

/** Campo em SVG, coordenadas em metros (105 × 68). Os filhos desenham por cima. */
export function Pitch({ children, ...rest }: { children?: ReactNode } & SVGProps<SVGSVGElement>) {
  const line = { fill: 'none', stroke: 'var(--pitch-line)', strokeWidth: 0.3 } as const;
  const cy = PITCH_W / 2;
  return (
    <svg viewBox={`-2 -2 ${PITCH_L + 4} ${PITCH_W + 4}`} className="pitch" {...rest}>
      <rect x={-2} y={-2} width={PITCH_L + 4} height={PITCH_W + 4} style={{ fill: 'var(--pitch-bg)' }} />
      <rect x={0} y={0} width={PITCH_L} height={PITCH_W} style={line} />
      <line x1={PITCH_L / 2} y1={0} x2={PITCH_L / 2} y2={PITCH_W} style={line} />
      <circle cx={PITCH_L / 2} cy={cy} r={9.15} style={line} />
      <circle cx={PITCH_L / 2} cy={cy} r={0.4} style={{ fill: 'var(--pitch-line)' }} />
      {[0, 1].map((side) => {
        const x0 = side === 0 ? 0 : PITCH_L;
        const s = side === 0 ? 1 : -1;
        return (
          <g key={side}>
            <rect x={side === 0 ? 0 : PITCH_L - 16.5} y={cy - 20.16} width={16.5} height={40.32} style={line} />
            <rect x={side === 0 ? 0 : PITCH_L - 5.5} y={cy - 9.16} width={5.5} height={18.32} style={line} />
            <circle cx={x0 + s * 11} cy={cy} r={0.4} style={{ fill: 'var(--pitch-line)' }} />
            <path
              d={`M ${x0 + s * 16.5} ${cy - 7.3} A 9.15 9.15 0 0 ${side === 0 ? 1 : 0} ${x0 + s * 16.5} ${cy + 7.3}`}
              style={line}
            />
            <rect x={side === 0 ? -1.5 : PITCH_L} y={cy - 3.66} width={1.5} height={7.32} style={line} />
          </g>
        );
      })}
      {children}
    </svg>
  );
}
