import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ROLE_LABEL, type DataSource, type MatchEvent, type Player, type TimeRange } from '../domain/types';
import {
  CORRIDORS,
  PHASE_LABEL,
  THIRDS,
  ZONE_COLS,
  ZONE_ROWS,
  contourPath,
  coreArea,
  eventsFor,
  formatClock,
  heatDensity,
  heatVsRole,
  zoneSummary,
  type HeatDensity,
  type HeatPhase,
} from '../data/metrics';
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

/** Pinta uma grade num canvas pequeno; o SVG amplia com suavização (bilinear). */
function gridImage(cols: number, rows: number, pixel: (i: number) => [number, number, number, number]): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i++) {
    const [r, g, b, a] = pixel(i);
    img.data.set([r, g, b, Math.round(a * 255)], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

function densityImage(d: HeatDensity, seq: string[]): string {
  if (d.max <= 0) return '';
  const ramp = seq.map(hexToRgb);
  return gridImage(d.cols, d.rows, (i) => {
    const v = d.values[i] / d.max;
    // pouco tempo = transparente (as linhas do campo continuam visíveis)
    const alpha = v < 0.03 ? 0 : Math.min(1, ((v - 0.03) / 0.3) ** 0.7) * 0.92;
    return [...rampRgb(ramp, 0.12 + v * 0.88), alpha];
  });
}

/** Divergente: vermelho = mais tempo que a média da posição, azul = menos; neutro = transparente. */
function diffImage(diff: Float64Array, cols: number, rows: number, maxAbs: number, more: string, less: string): string {
  if (maxAbs <= 0) return '';
  const pos = hexToRgb(more);
  const neg = hexToRgb(less);
  return gridImage(cols, rows, (i) => {
    const v = diff[i] / maxAbs;
    const m = Math.abs(v);
    const alpha = m < 0.06 ? 0 : Math.min(1, ((m - 0.06) / 0.5) ** 0.75) * 0.9;
    return [...(v > 0 ? pos : neg), alpha];
  });
}

/** Exporta o SVG do mapa como PNG, com estilos computados embutidos e um título. */
async function downloadPng(svg: SVGSVGElement, title: string, filename: string, surface: string, text: string) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = [svg, ...svg.querySelectorAll('*')];
  const dst = [clone, ...clone.querySelectorAll('*')];
  const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'fill-opacity', 'opacity', 'font-size', 'font-family', 'font-weight', 'paint-order'];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const target = dst[i] as SVGElement;
    for (const p of props) target.style.setProperty(p, cs.getPropertyValue(p));
  });
  const box = svg.getBoundingClientRect();
  const scale = 2;
  const w = Math.round(box.width * scale);
  const h = Math.round(box.height * scale);
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok();
      img.onerror = () => fail(new Error('Não foi possível gerar a imagem'));
      img.src = url;
    });
    const band = 28 * scale;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h + band;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = surface;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = text;
    ctx.font = `600 ${13 * scale}px system-ui, sans-serif`;
    ctx.fillText(title, 8 * scale, 19 * scale);
    ctx.drawImage(img, 0, band, w, h);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: v < 0.1 ? 1 : 0 })}%`;
const num = (v: number, d = 0) => v.toLocaleString('pt-BR', { maximumFractionDigits: d });
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();

type HeatMode = 'smooth' | 'zones' | 'role';

const MODE_LABEL: Record<HeatMode, string> = { smooth: 'Contínuo', zones: 'Zonas', role: 'vs. posição' };

export function Heatmap({ player, source, range }: { player: Player; source: DataSource; range: TimeRange }) {
  const { match } = useApp();
  const theme = useViz();
  const [mode, setMode] = useState<HeatMode>('smooth');
  const [phaseChoice, setPhase] = useState<HeatPhase>('all');
  const [showCore, setShowCore] = useState(false);
  const [busy, setBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const { show, hide, el } = useTip();
  const L = match.length;
  const W = match.width;
  const z = L / PITCH_L;
  const more = theme.series[7];
  const less = theme.series[0];

  const phase = match.possessionKnown ? phaseChoice : 'all';
  const density = useMemo(() => heatDensity(match, player.id, source, range, phase), [match, player.id, source, range, phase]);
  const summary = useMemo(() => zoneSummary(match, player.id, source, range, phase), [match, player.id, source, range, phase]);
  const vsRole = useMemo(
    () => (mode === 'role' ? heatVsRole(match, player.id, source, range, phase) : null),
    [mode, match, player.id, source, range, phase],
  );
  const peerZones = useMemo(() => {
    if (mode !== 'role') return null;
    const peers = match.players.filter((p) => p.id !== player.id && p.role === player.role);
    if (!peers.length) return null;
    const acc = new Array(ZONE_COLS * ZONE_ROWS).fill(0);
    for (const p of peers) zoneSummary(match, p.id, source, range, phase).zones.forEach((v, i) => (acc[i] += v / peers.length));
    return acc as number[];
  }, [mode, match, player.id, player.role, source, range, phase]);
  const image = useMemo(() => {
    if (mode === 'smooth') return densityImage(density, theme.seq);
    if (mode === 'role' && vsRole?.diff) return diffImage(vsRole.diff, vsRole.cols, vsRole.rows, vsRole.maxAbs, more, less);
    return '';
  }, [mode, density, theme.seq, vsRole, more, less]);
  const core = useMemo(() => {
    const c50 = coreArea(density, match, 0.5);
    const c80 = coreArea(density, match, 0.8);
    return {
      c50,
      c80,
      path50: contourPath(density, match, c50.level),
      path80: contourPath(density, match, c80.level),
    };
  }, [density, match]);

  const minutes = summary.seconds / 60;
  const empty = summary.seconds === 0;
  const zoneMax = Math.max(...summary.zones, 1e-9);
  const zw = L / ZONE_COLS;
  const zh = W / ZONE_ROWS;
  const roleName = ROLE_LABEL[player.role].toLowerCase();

  const zoneName = (zi: number) => {
    const c = zi % ZONE_COLS;
    const r = Math.floor(zi / ZONE_COLS);
    return `${THIRDS[Math.floor((c * 3) / ZONE_COLS)]} · ${CORRIDORS[r].toLowerCase()}`;
  };

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm || empty) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    if (p.x < 0 || p.y < 0 || p.x >= L || p.y >= W) return hide();
    const zi = Math.floor(p.y / zh) * ZONE_COLS + Math.floor(p.x / zw);
    const v = summary.zones[zi];
    const peer = peerZones?.[zi];
    show(
      e,
      <>
        <b>Zona: {zoneName(zi)}</b>
        <br />
        {pct(v)} do tempo · ≈ {num(v * minutes, 1)} min
        {peer !== undefined && (
          <>
            <br />
            média dos outros ({roleName}): {pct(peer)}
          </>
        )}
      </>,
    );
  };

  const exportPng = async () => {
    if (!svgRef.current) return;
    setBusy(true);
    try {
      const title = `${player.number} · ${player.name} — mapa de calor (${MODE_LABEL[mode]}, ${PHASE_LABEL[phase].toLowerCase()})`;
      await downloadPng(svgRef.current, title, `mapa-de-calor-${slug(player.name)}-${mode}.png`, theme.surface, theme.text);
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const noPeers = mode === 'role' && !vsRole?.diff;

  return (
    <div className="map-wrap">
      <div className="heat-toolbar no-print">
        <Segmented<HeatMode>
          label="Tipo de mapa de calor"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'smooth', label: MODE_LABEL.smooth, title: 'Densidade suavizada do tempo em cada ponto' },
            { value: 'zones', label: MODE_LABEL.zones, title: '18 zonas táticas com a % do tempo em cada uma' },
            { value: 'role', label: MODE_LABEL.role, title: `Onde fica mais (vermelho) ou menos (azul) que os outros de função ${roleName}` },
          ]}
        />
        <select
          className="heat-select"
          aria-label="Fase do jogo"
          value={match.possessionKnown ? phase : 'all'}
          disabled={!match.possessionKnown}
          title={match.possessionKnown ? undefined : 'Esta partida não tem a posse de bola (precisa da bola no vídeo ou da posse no arquivo)'}
          onChange={(e) => setPhase(e.target.value as HeatPhase)}
        >
          <option value="all">{PHASE_LABEL.all}</option>
          <option value="attack">{PHASE_LABEL.attack}</option>
          <option value="defense">{PHASE_LABEL.defense}</option>
        </select>
        <span className="heat-tools">
          {mode !== 'role' && (
            <button
              className={`icon-btn ${showCore ? 'on' : ''}`}
              aria-pressed={showCore}
              onClick={() => setShowCore((v) => !v)}
              title="Mostrar a área de atuação (onde o atleta passou 50% e 80% do tempo)"
            >
              ◎
            </button>
          )}
          <button className="icon-btn" onClick={exportPng} disabled={busy || empty} title="Baixar o mapa como imagem PNG" aria-label="Baixar PNG">
            {busy ? '…' : '⤓'}
          </button>
        </span>
      </div>

      <Field ref={svgRef} modality={match.modality} onMouseMove={onMove} onMouseLeave={hide} aria-label={`Mapa de calor de ${player.name}`}>
        {image && <image href={image} x={0} y={0} width={L} height={W} preserveAspectRatio="none" style={{ pointerEvents: 'none' }} />}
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
        {showCore && mode !== 'role' && !empty && (
          <g style={{ pointerEvents: 'none' }} fill="none" strokeLinecap="round">
            <path d={core.path80} stroke="var(--pitch-bg)" strokeWidth={0.9 * z} />
            <path d={core.path80} stroke="var(--text)" strokeWidth={0.35 * z} strokeDasharray={`${1.2 * z} ${0.9 * z}`} />
            <path d={core.path50} stroke="var(--pitch-bg)" strokeWidth={1 * z} />
            <path d={core.path50} stroke="var(--text)" strokeWidth={0.45 * z} />
          </g>
        )}
        {!empty && (
          <g transform={`translate(${summary.avgX} ${summary.avgY}) scale(${z})`} style={{ pointerEvents: 'none' }}>
            <circle r={1.9} fill="none" stroke="var(--pitch-bg)" strokeWidth={0.9} />
            <circle r={1.9} fill="none" stroke="var(--text)" strokeWidth={0.45} />
            <circle r={0.45} fill="var(--text)" />
          </g>
        )}
        <text x={L / 2} y={W + 1.6 * z} className="pitch-note" textAnchor="middle" style={{ fontSize: 1.6 * z }}>
          ataca →
        </text>
        {(empty || noPeers) && (
          <text x={L / 2} y={W / 2} textAnchor="middle" className="zone-label" style={{ fontSize: 2.6 * z, strokeWidth: 0.6 * z }}>
            {empty ? 'Sem dados nesta fase do jogo' : `Nenhum outro atleta de função ${roleName} na partida`}
          </text>
        )}
      </Field>
      {el}

      <div className="heat-foot">
        {mode === 'role' ? (
          <div className="scale">
            <span>menos que a posição</span>
            <div className="scale-bar" style={{ background: `linear-gradient(90deg, ${less}, transparent, ${more})` }} />
            <span>mais que a posição</span>
          </div>
        ) : (
          <div className="scale">
            <span>menos tempo</span>
            <div className="scale-bar" style={{ background: `linear-gradient(90deg, ${theme.seq.join(',')})` }} />
            <span>mais tempo</span>
          </div>
        )}
        <span className="heat-legend">
          <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden>
            <circle r={5} fill="none" stroke="var(--text)" strokeWidth={1.4} />
            <circle r={1.3} fill="var(--text)" />
          </svg>
          posição média
        </span>
        {showCore && mode !== 'role' && (
          <>
            <span className="heat-legend">
              <svg width="22" height="10" aria-hidden>
                <line x1="1" y1="5" x2="21" y2="5" stroke="var(--text)" strokeWidth="2" />
              </svg>
              50% do tempo
            </span>
            <span className="heat-legend">
              <svg width="22" height="10" aria-hidden>
                <line x1="1" y1="5" x2="21" y2="5" stroke="var(--text)" strokeWidth="1.5" strokeDasharray="4 3" />
              </svg>
              80% do tempo
            </span>
          </>
        )}
      </div>

      {!empty && (phase !== 'all' || (showCore && mode !== 'role')) && (
        <p className="heat-note">
          {phase !== 'all' && (
            <>
              {PHASE_LABEL[phase]}: {num(minutes, 1)} min considerados.{' '}
            </>
          )}
          {showCore && mode !== 'role' && (
            <>
              Metade do tempo em <b>{num(core.c50.areaM2)} m²</b> ({pct(core.c50.fieldShare)} do campo) · 80% em{' '}
              <b>{num(core.c80.areaM2)} m²</b> ({pct(core.c80.fieldShare)}).
            </>
          )}
        </p>
      )}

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
      {match.events.length === 0 && (
        <p className="heat-note">
          Esta partida não tem eventos (passes, finalizações, desarmes). O rastreamento por vídeo entrega posições;
          os eventos podem vir anotados no arquivo da partida, em <code>events</code>.
        </p>
      )}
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
