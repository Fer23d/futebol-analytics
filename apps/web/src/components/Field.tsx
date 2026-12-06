import { forwardRef, type ReactNode, type SVGProps } from 'react';
import { MODALITIES, type Modality } from '../domain/modality';

/**
 * Campo/quadra em SVG na escala real da modalidade (metros). Os filhos desenham por cima,
 * em metros. Marcações de society variam por liga: aqui usamos medidas típicas.
 */
export const Field = forwardRef<SVGSVGElement, { modality: Modality; children?: ReactNode } & SVGProps<SVGSVGElement>>(
  function Field({ modality, children, ...rest }, ref) {
    const { length: L, width: W } = MODALITIES[modality];
    const pad = L * 0.03;
    const sw = L / 350;
    const line = { fill: 'none', stroke: 'var(--pitch-line)', strokeWidth: sw } as const;
    const dot = { fill: 'var(--pitch-line)' } as const;
    const cy = W / 2;

    const ends = (draw: (x0: number, s: 1 | -1) => ReactNode) => (
      <>
        <g>{draw(0, 1)}</g>
        <g>{draw(L, -1)}</g>
      </>
    );

    let marks: ReactNode;
    if (modality === 'campo') {
      marks = (
        <>
          <circle cx={L / 2} cy={cy} r={9.15} style={line} />
          {ends((x0, s) => (
            <>
              <rect x={s > 0 ? 0 : L - 16.5} y={cy - 20.16} width={16.5} height={40.32} style={line} />
              <rect x={s > 0 ? 0 : L - 5.5} y={cy - 9.16} width={5.5} height={18.32} style={line} />
              <circle cx={x0 + s * 11} cy={cy} r={0.4} style={dot} />
              <path d={`M ${x0 + s * 16.5} ${cy - 7.3} A 9.15 9.15 0 0 ${s > 0 ? 1 : 0} ${x0 + s * 16.5} ${cy + 7.3}`} style={line} />
              <rect x={s > 0 ? -1.5 : L} y={cy - 3.66} width={1.5} height={7.32} style={line} />
            </>
          ))}
        </>
      );
    } else if (modality === 'society') {
      marks = (
        <>
          <circle cx={L / 2} cy={cy} r={5} style={line} />
          {ends((x0, s) => (
            <>
              <rect x={s > 0 ? 0 : L - 9} y={cy - 9} width={9} height={18} style={line} />
              <circle cx={x0 + s * 8} cy={cy} r={0.25} style={dot} />
              <rect x={s > 0 ? -0.9 : L} y={cy - 2.5} width={0.9} height={5} style={line} />
            </>
          ))}
        </>
      );
    } else {
      // futsal: área = dois quartos de círculo (r 6 m) a partir das traves + reta de 3,16 m
      const r = 6;
      const p1 = cy - 1.5;
      const p2 = cy + 1.5;
      marks = (
        <>
          <circle cx={L / 2} cy={cy} r={3} style={line} />
          {ends((x0, s) => {
            const sweep1 = s > 0 ? 1 : 0;
            return (
              <>
                <path
                  d={`M ${x0} ${p1 - r} A ${r} ${r} 0 0 ${sweep1} ${x0 + s * r} ${p1} L ${x0 + s * r} ${p2} A ${r} ${r} 0 0 ${sweep1} ${x0} ${p2 + r}`}
                  style={line}
                />
                <circle cx={x0 + s * 6} cy={cy} r={0.15} style={dot} />
                <circle cx={x0 + s * 10} cy={cy} r={0.15} style={dot} />
                <rect x={s > 0 ? -0.8 : L} y={cy - 1.5} width={0.8} height={3} style={line} />
              </>
            );
          })}
        </>
      );
    }

    return (
      <svg ref={ref} viewBox={`${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}`} className="pitch" {...rest}>
        <rect x={-pad} y={-pad} width={L + 2 * pad} height={W + 2 * pad} style={{ fill: 'var(--pitch-bg)' }} />
        <rect x={0} y={0} width={L} height={W} style={line} />
        <line x1={L / 2} y1={0} x2={L / 2} y2={W} style={line} />
        <circle cx={L / 2} cy={cy} r={L / 250} style={dot} />
        {marks}
        {children}
      </svg>
    );
  },
);
