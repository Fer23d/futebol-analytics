import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { MODALITIES } from '../domain/modality';
import type { AthleteProfile } from '../domain/profile';
import type { TeamData } from '../domain/team';
import { useViz } from '../theme/theme';
import { Field } from './Field';

interface Props {
  team: TeamData;
  selected: number | null;
  onSelect: (slot: number | null) => void;
  onMove: (slot: number, x: number, y: number) => void;
  onSwap: (a: number, b: number) => void;
}

interface Drag {
  slot: number;
  x: number;
  y: number;
  moved: boolean;
  /** slot que está embaixo do cursor (para trocar atletas) */
  over: number | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Prancheta tática interativa.
 * - arrastar um jogador: muda a posição (a função é deduzida pela região do campo)
 * - soltar um jogador sobre outro: troca os atletas das duas vagas
 * - clicar: seleciona (setas do teclado movem o selecionado; Shift = passo maior)
 */
export function TacticsBoard({ team, selected, onSelect, onMove, onSwap }: Props) {
  const theme = useViz();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const spec = MODALITIES[team.modality];
  const L = spec.length;
  const W = spec.width;
  // tamanho dos marcadores proporcional à quadra, com piso para quadras pequenas
  const r = Math.max(L * 0.028, W * 0.055);
  const byId = new Map<string, AthleteProfile>(team.athletes.map((a) => [a.id, a]));

  const toBoard = (e: PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: clamp(p.x / L, 0.01, 0.99), y: clamp(p.y / W, 0.02, 0.98) };
  };

  const slotAt = (x: number, y: number, except: number) => {
    let best: number | null = null;
    let bestD = Infinity;
    team.formation.slots.forEach((sl, i) => {
      if (i === except) return;
      const d = Math.hypot((sl.x - x) * L, (sl.y - y) * W);
      if (d < r * 1.1 && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
  };

  const onDown = (e: PointerEvent, slot: number) => {
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const sl = team.formation.slots[slot];
    setDrag({ slot, x: sl.x, y: sl.y, moved: false, over: null });
  };

  const onMovePtr = (e: PointerEvent) => {
    if (!drag) return;
    const p = toBoard(e);
    const sl = team.formation.slots[drag.slot];
    const moved = drag.moved || Math.hypot((p.x - sl.x) * L, (p.y - sl.y) * W) > r * 0.25;
    setDrag({ ...drag, ...p, moved, over: moved ? slotAt(p.x, p.y, drag.slot) : null });
  };

  const onUp = () => {
    if (!drag) return;
    if (!drag.moved) onSelect(selected === drag.slot ? null : drag.slot);
    else if (drag.over !== null) {
      onSwap(drag.slot, drag.over);
      onSelect(drag.over);
    } else {
      onMove(drag.slot, drag.x, drag.y);
      onSelect(drag.slot);
    }
    setDrag(null);
  };

  const onKey = (e: KeyboardEvent) => {
    if (selected === null) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const sl = team.formation.slots[selected];
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
    };
    if (e.key === 'Escape') onSelect(null);
    const d = delta[e.key];
    if (!d) return;
    e.preventDefault();
    onMove(selected, clamp(sl.x + d[0], 0.01, 0.99), clamp(sl.y + d[1], 0.02, 0.98));
  };

  return (
    <div className="board" tabIndex={0} onKeyDown={onKey} aria-label="Prancheta tática">
      <Field modality={team.modality} ref={svgRef} onPointerMove={onMovePtr} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}>
        {/* seta de ataque */}
        <g opacity={0.5}>
          <line x1={L * 0.42} y1={-L * 0.015} x2={L * 0.58} y2={-L * 0.015} stroke="var(--text-2)" strokeWidth={L / 300} />
          <path d={`M ${L * 0.58} ${-L * 0.015} l ${-L * 0.012} ${-L * 0.007} v ${L * 0.014} z`} fill="var(--text-2)" />
        </g>
        {team.formation.slots.map((sl, i) => {
          const dragging = drag?.slot === i;
          const x = (dragging ? drag.x : sl.x) * L;
          const y = (dragging ? drag.y : sl.y) * W;
          const athlete = team.lineup[i] ? byId.get(team.lineup[i]!) : undefined;
          const isGk = i === 0;
          const fill = athlete ? (isGk ? theme.series[3] : theme.series[0]) : 'var(--pitch-bg)';
          const ink = athlete ? (isGk ? '#0b0b0b' : '#fff') : 'var(--text-2)';
          const isTarget = drag?.over === i;
          const label = athlete ? athlete.nickname || athlete.name.split(' ')[0] : 'vaga livre';
          return (
            <g
              key={i}
              transform={`translate(${x} ${y})`}
              className={`token ${dragging ? 'dragging' : ''}`}
              onPointerDown={(e) => onDown(e, i)}
              role="button"
              aria-label={`${sl.role} ${label}`}
              aria-pressed={selected === i}
            >
              <circle r={r * 1.6} fill="transparent" />
              {(selected === i || isTarget) && (
                <circle r={r * 1.3} fill="none" stroke={isTarget ? theme.series[2] : 'var(--text)'} strokeWidth={r * 0.12} strokeDasharray={isTarget ? `${r * 0.3} ${r * 0.2}` : undefined} />
              )}
              <circle
                r={r}
                fill={fill}
                stroke={athlete ? 'var(--pitch-bg)' : 'var(--axis)'}
                strokeWidth={r * 0.1}
                strokeDasharray={athlete ? undefined : `${r * 0.35} ${r * 0.25}`}
              />
              <text y={r * 0.36} textAnchor="middle" style={{ fontSize: r * (athlete ? 1 : 0.7), fontWeight: 700, fill: ink, pointerEvents: 'none' }}>
                {athlete ? athlete.number : sl.role}
              </text>
              <text y={r * 2.05} textAnchor="middle" style={{ fontSize: r * 0.62, fill: 'var(--text)', pointerEvents: 'none', fontWeight: 500 }}>
                {label}
              </text>
              <text y={-r * 1.3} textAnchor="middle" style={{ fontSize: r * 0.5, fill: 'var(--text-2)', pointerEvents: 'none' }}>
                {athlete ? sl.role : ''}
              </text>
            </g>
          );
        })}
      </Field>
    </div>
  );
}
