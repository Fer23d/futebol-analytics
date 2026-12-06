import { useState, type MouseEvent, type ReactNode } from 'react';
import type { DataSource, MatchEvent, Player, TimeRange } from '../domain/types';
import { HEAT_COLS, HEAT_ROWS, eventsFor, formatClock, heatGrid } from '../data/metrics';
import { PITCH_L, PITCH_W } from '../data/simulator';
import { useApp } from '../state';
import { seqColor, useViz } from '../theme/theme';
import { Pitch } from './Pitch';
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
  const cw = PITCH_L / HEAT_COLS;
  const ch = PITCH_W / HEAT_ROWS;
  const { show, hide, el } = useTip();
  const minutes = (range.to - range.from) / 60;
  return (
    <div className="map-wrap">
      <Pitch onMouseLeave={hide}>
        {grid.map((v, i) => {
          if (v === 0) return null;
          const c = i % HEAT_COLS;
          const r = Math.floor(i / HEAT_COLS);
          return (
            <rect
              key={i}
              x={c * cw + 0.1}
              y={r * ch + 0.1}
              width={cw - 0.2}
              height={ch - 0.2}
              rx={0.4}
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
        <text x={PITCH_L / 2} y={PITCH_W + 1.6} className="pitch-note" textAnchor="middle">
          {player.team === 'home' ? 'ataca →' : '← ataca'}
        </text>
      </Pitch>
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
      <Pitch onMouseLeave={hide}>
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
                <line x1={e.x} y1={e.y} x2={e.toX} y2={e.toY} stroke="transparent" strokeWidth={2.5} />
                <line
                  x1={e.x} y1={e.y} x2={e.toX} y2={e.toY}
                  stroke={c} strokeWidth={0.35} opacity={0.75}
                  markerEnd={`url(#arrow-${e.success ? 0 : 1})`}
                  strokeDasharray={e.success ? undefined : '1 0.8'}
                />
              </g>
            );
          }
          if (e.type === 'shot' && layers.shot) {
            const r = 0.9 + (e.xg ?? 0) * 5;
            return (
              <g key={e.id} onMouseMove={(m) => show(m, describe(e))}>
                <line x1={e.x} y1={e.y} x2={e.toX} y2={e.toY} stroke={shotColor} strokeWidth={0.3} markerEnd="url(#arrow-2)" />
                <circle cx={e.x} cy={e.y} r={r} fill={e.goal ? shotColor : 'var(--pitch-bg)'} stroke={shotColor} strokeWidth={0.4} />
              </g>
            );
          }
          if ((e.type === 'tackle' || e.type === 'interception') && layers.defense) {
            return (
              <g key={e.id} onMouseMove={(m) => show(m, describe(e))}>
                <circle cx={e.x} cy={e.y} r={2} fill="transparent" />
                <path
                  d={`M ${e.x - 0.9} ${e.y - 0.9} L ${e.x + 0.9} ${e.y + 0.9} M ${e.x + 0.9} ${e.y - 0.9} L ${e.x - 0.9} ${e.y + 0.9}`}
                  stroke={defColor} strokeWidth={0.45} opacity={e.success ? 1 : 0.45}
                />
              </g>
            );
          }
          return null;
        })}
      </Pitch>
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
