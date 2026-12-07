import { useEffect, useMemo, useRef, useState } from 'react';
import { Field } from '../components/Field';
import { Card, Legend, Segmented } from '../components/ui';
import { ROLE_LABEL } from '../domain/types';
import { formatClock, scoreAt } from '../data/metrics';
import { getSeries } from '../data/sources';
import { useApp } from '../state';
import { teamColor, useViz } from '../theme/theme';

const RATES = [1, 4, 16, 60] as const;

function lerp(a: Float32Array, t: number) {
  const i = Math.floor(t);
  const f = t - i;
  const j = Math.min(a.length - 1, i + 1);
  return a[i] + (a[j] - a[i]) * f;
}

/** Replay 2D da partida com dados de fusão vídeo + sensor. */
export function ReplayView() {
  const { match, player, setPlayerId } = useApp();
  /** marcas desenhadas em metros: escala com o tamanho do campo/quadra */
  const z = match.length / 105;
  const theme = useViz();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<(typeof RATES)[number]>(4);
  const [trail, setTrail] = useState(true);
  const last = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    // setInterval (~30 fps) em vez de requestAnimationFrame: continua andando mesmo
    // quando a aba não está pintando (ex.: painel em segundo plano).
    last.current = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = (now - (last.current ?? now)) / 1000;
      last.current = now;
      setT((prev) => Math.min(match.duration - 1, prev + dt * rate));
    }, 33);
    return () => {
      window.clearInterval(id);
      last.current = null;
    };
  }, [playing, rate, match.duration]);

  useEffect(() => {
    if (t >= match.duration - 1) setPlaying(false);
  }, [t, match.duration]);

  // reinicia ao trocar de partida
  useEffect(() => {
    setT(0);
    setPlaying(false);
  }, [match]);

  const series = useMemo(
    () => Object.fromEntries(match.players.map((p) => [p.id, getSeries(match, p.id, 'fusion')])),
    [match],
  );

  // distância acumulada para o painel ao vivo
  const cumDist = useMemo(() => {
    const s = series[player.id];
    const c = new Float32Array(s.speed.length);
    let acc = 0;
    for (let i = 0; i < s.speed.length; i++) {
      acc += s.speed[i];
      c[i] = acc;
    }
    return c;
  }, [series, player.id]);

  const ti = Math.floor(t);
  const score = scoreAt(match, t);
  const keyEvents = match.events.filter((e) => e.type === 'shot');
  const feed = match.events
    .filter((e) => e.t <= t && (e.type === 'shot' || e.playerId === player.id))
    .slice(-7)
    .reverse();
  const sel = series[player.id];
  const tr = match.tracks[player.id];
  const speedNow = lerp(sel.speed, t) * 3.6;
  const hrNow = lerp(tr.hr, t);

  const spark = useMemo(() => {
    const from = Math.max(0, ti - 120);
    const pts: string[] = [];
    for (let i = from; i <= ti; i++) pts.push(`${((i - from) / 120) * 200},${40 - (sel.speed[i] * 3.6 / 36) * 40}`);
    return pts.join(' ');
  }, [ti, sel]);

  const trailPath = useMemo(() => {
    if (!trail) return '';
    const from = Math.max(0, ti - 15);
    const pts: string[] = [];
    for (let i = from; i <= ti; i++) pts.push(`${sel.x[i]},${sel.y[i]}`);
    return `M ${pts.join(' L ')}`;
  }, [trail, ti, sel]);

  const nameOf = (id: string) => match.players.find((p) => p.id === id);

  return (
    <div className="grid replay">
      <Card className="span-2">
        <div className="scoreboard">
          <span className="team-chip" style={{ background: teamColor(theme, 'home') }} />
          <b>{match.teams.home.name}</b>
          <span className="score">
            {score.home} × {score.away}
          </span>
          <b>{match.teams.away.name}</b>
          <span className="team-chip" style={{ background: teamColor(theme, 'away') }} />
          <span className="clock">{formatClock(t)}</span>
        </div>
        <div className="map-wrap">
          <Field modality={match.modality}>
            {trail && <path d={trailPath} fill="none" stroke={teamColor(theme, player.team)} strokeWidth={0.35 * z} opacity={0.7} />}
            {match.players.map((p) => {
              const s = series[p.id];
              const x = lerp(s.x, t);
              const y = lerp(s.y, t);
              const selected = p.id === player.id;
              const fill = teamColor(theme, p.team);
              return (
                <g
                  key={p.id}
                  className="dot"
                  transform={`translate(${x} ${y}) scale(${z})`}
                  onClick={() => setPlayerId(p.id)}
                  role="button"
                  aria-label={`${p.number} ${p.name}`}
                >
                  <title>{`${p.number} · ${p.name} (${ROLE_LABEL[p.role]})`}</title>
                  <circle r={3} fill="transparent" />
                  {selected && <circle r={2.6} fill="none" stroke="var(--text)" strokeWidth={0.35} />}
                  <circle r={1.7} fill={fill} stroke="var(--pitch-bg)" strokeWidth={0.25} />
                  <text y={0.65} textAnchor="middle" className="dot-num">
                    {p.number}
                  </text>
                </g>
              );
            })}
            {Number.isFinite(lerp(match.ballX, t)) && <circle cx={lerp(match.ballX, t)} cy={lerp(match.ballY, t)} r={0.7 * z} fill="var(--text)" stroke="var(--pitch-bg)" strokeWidth={0.2 * z} />}
          </Field>
        </div>
        <div className="timeline">
          <button className="btn primary" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pausar' : 'Reproduzir'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <div className="track">
            <svg viewBox={`0 0 ${match.duration} 10`} preserveAspectRatio="none" className="marks">
              <line x1={match.halfTime} x2={match.halfTime} y1={0} y2={10} stroke="var(--axis)" strokeWidth={6} />
              {keyEvents.map((e) => (
                <rect
                  key={e.id}
                  x={e.t - 8}
                  width={e.goal ? 26 : 12}
                  y={e.goal ? 0 : 4}
                  height={e.goal ? 10 : 6}
                  fill={teamColor(theme, e.team)}
                  onClick={() => setT(Math.max(0, e.t - 8))}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{`${formatClock(e.t)} ${e.goal ? 'GOL' : 'Finalização'} — ${nameOf(e.playerId)?.name}`}</title>
                </rect>
              ))}
            </svg>
            <input
              type="range"
              min={0}
              max={match.duration - 1}
              step={1}
              value={ti}
              onChange={(e) => setT(+e.target.value)}
              aria-label="Tempo de jogo"
            />
          </div>
          <Segmented
            label="Velocidade do replay"
            value={String(rate)}
            onChange={(v) => setRate(+v as (typeof RATES)[number])}
            options={RATES.map((r) => ({ value: String(r), label: `${r}×` }))}
          />
          <label className="check">
            <input type="checkbox" checked={trail} onChange={(e) => setTrail(e.target.checked)} /> Rastro
          </label>
        </div>
        <Legend
          items={[
            { label: match.teams.home.name, color: teamColor(theme, 'home'), shape: 'dot' },
            { label: match.teams.away.name, color: teamColor(theme, 'away'), shape: 'dot' },
            { label: 'Marcas na linha do tempo: finalizações (altas = gols) — clique para ir', color: 'var(--axis)', shape: 'dot' },
          ]}
        />
      </Card>

      <div className="stack">
        <Card title={`${player.number} · ${player.name}`} subtitle={`${ROLE_LABEL[player.role]} · ${match.teams[player.team].name} — clique em outro atleta no campo`}>
          <div className="live">
            <div>
              <span className="kpi-label">Velocidade agora</span>
              <span className="kpi-value">{speedNow.toFixed(1)}<small> km/h</small></span>
            </div>
            <div>
              <span className="kpi-label">FC agora</span>
              <span className="kpi-value">{Math.round(hrNow)}<small> bpm</small></span>
              <span className="muted small">{Math.round((hrNow / player.hrMax) * 100)}% da FC máx.</span>
            </div>
            <div>
              <span className="kpi-label">Distância até aqui</span>
              <span className="kpi-value">{(cumDist[ti] / 1000).toFixed(2)}<small> km</small></span>
            </div>
          </div>
          <span className="kpi-label">Velocidade — últimos 2 min</span>
          <svg viewBox="0 0 200 40" className="spark" preserveAspectRatio="none">
            <line x1={0} x2={200} y1={40 - (25.2 / 36) * 40} y2={40 - (25.2 / 36) * 40} stroke="var(--axis)" strokeDasharray="3 3" strokeWidth={0.6} />
            <polyline points={spark} fill="none" stroke={teamColor(theme, player.team)} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
          <span className="muted small">tracejado = limiar de sprint (25,2 km/h)</span>
        </Card>
        <Card title="Lances">
          <ul className="feed">
            {feed.length === 0 && <li className="muted">Nenhum lance ainda.</li>}
            {feed.map((e) => {
              const p = nameOf(e.playerId);
              const label =
                e.type === 'shot' ? (e.goal ? '⚽ GOL' : 'Finalização') :
                e.type === 'pass' ? (e.success ? 'Passe certo' : 'Passe errado') :
                e.type === 'tackle' ? (e.success ? 'Desarme' : 'Desarme perdido') : 'Interceptação';
              return (
                <li key={e.id} className={e.goal ? 'goal' : ''}>
                  <span className="mono">{formatClock(e.t)}</span>
                  <span className="team-chip" style={{ background: teamColor(theme, e.team) }} />
                  <span>
                    <b>{label}</b> — {p?.number} {p?.name}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </div>
  );
}
