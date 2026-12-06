import { useState, type MouseEvent, type ReactNode } from 'react';
import type { DataSource, MatchEvent, Player, TimeRange } from '../domain/types';
import { HEAT_COLS, HEAT_ROWS, eventsFor, formatClock, heatGrid } from '../data/metrics';
import { PITCH_L } from '../data/simulator';
import { useApp } from '../state';
import { seqColor, useViz } from '../theme/theme';
import { Field } from './Field';
import { Legend } from './ui';

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (e: MouseEvent, content: ReactNode) => {
    const box = (e.currentTarget as Element).closest('.map-wrap')!.getBoundingClientRect();
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, content });
  };
  const el = tip && (
    <div className="tooltip" style={{ left: tip.x + 12, top: tip.y + 12 }}>
      {tip.content}
    </div>
  );
  return { show, hide: () => setTip(null), el };
}

export function Heatmap({ player, source, range }: { player: Player; source: DataSource; range: TimeRange }) {
  const { match } = useApp();
  const theme = useViz();
  const grid = heatGrid(match, player.id, source, range);
  const max = Math.max(...grid);
  const z = match.length / PITCH_L;
  const cw = match.length / HEAT_COLS;
  const ch = match.width / HEAT_ROWS;
  const { show, hide, el } = useTip();
  const minutes = (range.to - range.from) / 60;
  return (
    <div className="map-wrap">
      <Field modality={match.modality} onMouseLeave={hide}>
        {grid.map((v, i) => {
          if (v === 0) return null;
          const c = i % HEAT_COLS;
          const r = Math.floor(i / HEAT_COLS);
          return (
            <rect
              key={i}
              x={c * cw + 0.1 * z}
              y={r * ch + 0.1 * z}
              width={cw - 0.2 * z}
              height={ch - 0.2 * z}
              rx={0.4 * z}
              fill={seqColor(theme, Math.sqrt(v / max))}
              opacity={0.92}
              onMouseMove={(e) =>
                show(
                  e,
                  <>
                    <b>{(v * 100).toFixed(1)}% do tempo</b>
                    <br />≈ {(v * minutes).toFixed(1)} min nesta zona
                  </>,
                )
              }
            />
          );
        })}
        <text x={match.length / 2} y={match.width + 1.6 * z} className="pitch-note" textAnchor="middle" style={{ fontSize: 1.6 * z }}>
          {player.team === 'home' ? 'ataca →' : '← ataca'}
        </text>
      </Field>
      {el}
      <div className="scale">
        <span>menos tempo</span>
        <div className="scale-bar" style={{ background: `linear-gradient(90deg, ${theme.seq.join(',')})` }} />
        <span>mais tempo</span>
      </div>
    </div>
  );
}

type Layer = 'pass' | 'shot' | 'defense';

export function EventMap({ player, range }: { player: Player; range: TimeRange }) {
  const { match } = useApp();
  const theme = useViz();
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ pass: true, shot: true, defense: true });
  const evs = eventsFor(match, player.id, range);
  const { show, hide, el } = useTip();
  const okColor = theme.series[0];
  const failColor = theme.series[7];
  const defColor = theme.series[2];
  const shotColor = theme.series[3];
  /** marcas desenhadas em metros: escala com o tamanho do campo/quadra */
  const z = match.length / PITCH_L;

  const describe = (e: MatchEvent) => {
    const name = e.targetId ? match.players.find((p) => p.id === e.targetId)?.name : null;
    switch (e.type) {
      case 'pass':
        return `${formatClock(e.t)} · Passe ${e.success ? 'certo' : 'errado'}${name ? ` para ${name}` : ''}`;
      case 'shot':
        return `${formatClock(e.t)} · Finalização ${e.goal ? '— GOL' : ''} (xG ${e.xg?.toFixed(2)})`;
      case 'tackle':
        return `${formatClock(e.t)} · Desarme ${e.success ? 'ganho' : 'perdido'}`;
      default:
        return `${formatClock(e.t)} · Interceptação`;
    }
  };

  return (
    <div className="map-wrap">
      <div className="toggles">
        {(
          [
            ['pass', 'Passes'],
            ['shot', 'Finalizações'],
            ['defense', 'Ações defensivas'],
          ] as [Layer, string][]
        ).map(([k, l]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />
            {l}
          </label>
        ))}
      </div>
      <Field modality={match.modality} onMouseLeave={hide}>
        <defs>
          {[okColor, failColor, shotColor].map((c, i) => (
            <marker key={i} id={`arrow-${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
            </marker>
          ))}
        </defs>
        {evs.map((e) => {
          if (e.type === 'pass' && layers.pass) {
            const c = e.success ? okColor : failColor;
            return (
              <g key={e.id} onMouseMove={(m) => show(m, describe(e))}>
                <line x1={e.x} y1={e.y} x2={e.toX} y2={e.toY} stroke="transparent" strokeWidth={2.5 * z} />
                <line
                  x1={e.x} y1={e.y} x2={e.toX} y2={e.toY}
                  stroke={c} strokeWidth={0.35 * z} opacity={0.75}
                  markerEnd={`url(#arrow-${e.success ? 0 : 1})`}
                  strokeDasharray={e.success ? undefined : `${z} ${0.8 * z}`}
                />
              </g>
            );
          }
          if (e.type === 'shot' && layers.shot) {
            const r = (0.9 + (e.xg ?? 0) * 5) * z;
            return (
              <g key={e.id} onMouseMove={(m) => show(m, describe(e))}>
                <line x1={e.x} y1={e.y} x2={e.toX} y2={e.toY} stroke={shotColor} strokeWidth={0.3 * z} markerEnd="url(#arrow-2)" />
                <circle cx={e.x} cy={e.y} r={r} fill={e.goal ? shotColor : 'var(--pitch-bg)'} stroke={shotColor} strokeWidth={0.4 * z} />
              </g>
            );
          }
          if ((e.type === 'tackle' || e.type === 'interception') && layers.defense) {
            return (
              <g key={e.id} onMouseMove={(m) => show(m, describe(e))}>
                <circle cx={e.x} cy={e.y} r={2 * z} fill="transparent" />
                <path
                  d={`M ${e.x - 0.9 * z} ${e.y - 0.9 * z} L ${e.x + 0.9 * z} ${e.y + 0.9 * z} M ${e.x + 0.9 * z} ${e.y - 0.9 * z} L ${e.x - 0.9 * z} ${e.y + 0.9 * z}`}
                  stroke={defColor} strokeWidth={0.45 * z} opacity={e.success ? 1 : 0.45}
                />
              </g>
            );
          }
          return null;
        })}
      </Field>
      {el}
      <Legend
        items={[
          { label: 'Passe certo', color: okColor },
          { label: 'Passe errado', color: failColor, dashed: true },
          { label: 'Finalização (tamanho = xG, cheio = gol)', color: shotColor, shape: 'dot' },
          { label: 'Desarme / interceptação', color: defColor, shape: 'dot' },
        ]}
      />
    </div>
  );
}
