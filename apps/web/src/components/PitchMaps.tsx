import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { DataSource, MatchEvent, Player, TimeRange } from '../domain/types';
import { CORRIDORS, THIRDS, ZONE_COLS, ZONE_ROWS, eventsFor, formatClock, heatDensity, zoneSummary, type HeatDensity } from '../data/metrics';
import { PITCH_L } from '../data/simulator';
import { useApp } from '../state';
import { seqColor, useViz } from '../theme/theme';
import { Field } from './Field';
import { Legend, Segmented } from './ui';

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

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Interpola a rampa sequencial (0 → 1) de forma contínua. */
function rampRgb(ramp: [number, number, number][], v: number): [number, number, number] {
  const f = Math.min(1, Math.max(0, v)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(f));
  const t = f - i;
  const a = ramp[i];
  const b = ramp[i + 1];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Desenha a densidade num canvas pequeno; o SVG amplia com suavização (bilinear). */
function densityImage(d: HeatDensity, seq: string[]): string {
  if (typeof document === 'undefined' || d.max <= 0) return '';
  const canvas = document.createElement('canvas');
  canvas.width = d.cols;
  canvas.height = d.rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const ramp = seq.map(hexToRgb);
  const img = ctx.createImageData(d.cols, d.rows);
  for (let i = 0; i < d.values.length; i++) {
    const v = d.values[i] / d.max;
    // pouco tempo = transparente (as linhas do campo continuam visíveis)
    const alpha = v < 0.03 ? 0 : Math.min(1, ((v - 0.03) / 0.3) ** 0.7) * 0.92;
    const [r, g, b] = rampRgb(ramp, 0.12 + v * 0.88);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = Math.round(alpha * 255);
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: v < 0.1 ? 1 : 0 })}%`;

type HeatMode = 'smooth' | 'zones';

export function Heatmap({ player, source, range }: { player: Player; source: DataSource; range: TimeRange }) {
  const { match } = useApp();
  const theme = useViz();
  const [mode, setMode] = useState<HeatMode>('smooth');
  const svgRef = useRef<SVGSVGElement>(null);
  const { show, hide, el } = useTip();
  const L = match.length;
  const W = match.width;
  const z = L / PITCH_L;
  const minutes = (range.to - range.from) / 60;

  const density = useMemo(() => heatDensity(match, player.id, source, range), [match, player.id, source, range]);
  const summary = useMemo(() => zoneSummary(match, player.id, source, range), [match, player.id, source, range]);
  const image = useMemo(() => (mode === 'smooth' ? densityImage(density, theme.seq) : ''), [mode, density, theme.seq]);
  const zoneMax = Math.max(...summary.zones, 1e-9);
  const zw = L / ZONE_COLS;
  const zh = W / ZONE_ROWS;

  const zoneName = (zi: number) => {
    const c = zi % ZONE_COLS;
    const r = Math.floor(zi / ZONE_COLS);
    return `${THIRDS[Math.floor((c * 3) / ZONE_COLS)]} · ${CORRIDORS[r].toLowerCase()}`;
  };

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    if (p.x < 0 || p.y < 0 || p.x >= L || p.y >= W) return hide();
    const zi = Math.floor(p.y / zh) * ZONE_COLS + Math.floor(p.x / zw);
    const v = summary.zones[zi];
    show(
      e,
      <>
        <b>Zona: {zoneName(zi)}</b>
        <br />
        {pct(v)} do tempo · ≈ {(v * minutes).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} min
      </>,
    );
  };

  return (
    <div className="map-wrap">
      <div className="toggles heat-head">
        <Segmented<HeatMode>
          label="Tipo de mapa de calor"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'smooth', label: 'Contínuo', title: 'Densidade suavizada do tempo em cada ponto' },
            { value: 'zones', label: 'Zonas', title: '18 zonas táticas com a % do tempo em cada uma' },
          ]}
        />
        <span className="muted small">sempre atacando para a direita →</span>
      </div>
      <Field ref={svgRef} modality={match.modality} onMouseMove={onMove} onMouseLeave={hide}>
        {mode === 'smooth' && image && (
          <image href={image} x={0} y={0} width={L} height={W} preserveAspectRatio="none" style={{ pointerEvents: 'none' }} />
        )}
        {mode === 'zones' &&
          summary.zones.map((v, i) => {
            const c = i % ZONE_COLS;
            const r = Math.floor(i / ZONE_COLS);
            const x = c * zw;
            const y = r * zh;
            return (
              <g key={i} style={{ pointerEvents: 'none' }}>
                <rect
                  x={x}
                  y={y}
                  width={zw}
                  height={zh}
                  fill={v >= 0.002 ? seqColor(theme, 0.1 + (v / zoneMax) * 0.9) : 'transparent'}
                  fillOpacity={0.3 + 0.62 * Math.sqrt(v / zoneMax)}
                  stroke="var(--pitch-bg)"
                  strokeWidth={0.5 * z}
                />
                {v >= 0.005 && (
                  <text x={x + zw / 2} y={y + zh / 2 + 1.1 * z} textAnchor="middle" className="zone-label" style={{ fontSize: 3.1 * z, strokeWidth: 0.6 * z }}>
                    {pct(v)}
                  </text>
                )}
              </g>
            );
          })}
        {/* posição média */}
        <g transform={`translate(${summary.avgX} ${summary.avgY}) scale(${z})`} style={{ pointerEvents: 'none' }}>
          <circle r={1.9} fill="none" stroke="var(--pitch-bg)" strokeWidth={0.9} />
          <circle r={1.9} fill="none" stroke="var(--text)" strokeWidth={0.45} />
          <circle r={0.45} fill="var(--text)" />
        </g>
      </Field>
      {el}
      <div className="heat-foot">
        <div className="scale">
          <span>menos tempo</span>
          <div className="scale-bar" style={{ background: `linear-gradient(90deg, ${theme.seq.join(',')})` }} />
          <span>mais tempo</span>
        </div>
        <span className="heat-legend">
          <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden>
            <circle r={5} fill="none" stroke="var(--text)" strokeWidth={1.4} />
            <circle r={1.3} fill="var(--text)" />
          </svg>
          posição média
        </span>
      </div>
      <div className="heat-split">
        {(
          [
            ['Terços do campo', THIRDS, summary.thirds],
            ['Corredores', CORRIDORS, summary.corridors],
          ] as const
        ).map(([title, labels, vals]) => (
          <div key={title}>
            <div className="split-title">{title}</div>
            {labels.map((l, i) => (
              <div key={l} className="split-row">
                <span>{l}</span>
                <div className="split-bar">
                  <i style={{ width: `${vals[i] * 100}%`, background: theme.series[0] }} />
                </div>
                <b>{pct(vals[i])}</b>
              </div>
            ))}
          </div>
        ))}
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
