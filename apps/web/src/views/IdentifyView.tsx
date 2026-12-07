import { useEffect, useMemo, useRef, useState } from 'react';
import { Field } from '../components/Field';
import { Card, Segmented } from '../components/ui';
import { MODALITIES } from '../domain/modality';
import { fakeRawData } from '../data/fakeRaw';
import {
  IGNORE,
  IdentifyError,
  buildGroups,
  candidates,
  classifyFile,
  configWithAssign,
  draftKey,
  gameClock,
  groupValue,
  inferClusterSides,
  parseConfig,
  parsePendingCsv,
  parseTracking,
  positionAt,
  setGroup,
  stitch,
  type Group,
  type IdConfig,
  type PendingRow,
  type Side,
  type VideoTrack,
} from '../data/identify';
import { teamColor, useViz } from '../theme/theme';

const DOCS = 'https://github.com/Fer23d/futebol-analytics/tree/main/services/merge#6-identificar-quem-falta';

interface Loaded {
  tracking?: { name: string; tracks: VideoTrack[]; ball?: { t: number[]; x: number[]; y: number[] } };
  config?: { name: string; cfg: IdConfig };
  pending?: { name: string; rows: PendingRow[] };
}

function parseBall(raw: unknown) {
  const b = (raw as { ball?: { t: number; x: number; y: number }[] }).ball;
  if (!Array.isArray(b) || !b.length) return undefined;
  const ok = b.filter((s) => typeof s?.t === 'number' && typeof s.x === 'number' && typeof s.y === 'number').sort((a, c) => a.t - c.t);
  return { t: ok.map((s) => s.t), x: ok.map((s) => s.x), y: ok.map((s) => s.y) };
}

/** Caminho SVG de uma trajetória, quebrando onde o vídeo perdeu o atleta por mais de 3 s. */
function pathOf(s: { t: number[]; x: number[]; y: number[] }) {
  let d = '';
  for (let i = 0; i < s.t.length; i++) d += `${i === 0 || s.t[i] - s.t[i - 1] > 3 ? 'M' : 'L'}${s.x[i].toFixed(1)} ${s.y[i].toFixed(1)}`;
  return d;
}

/** rastro desenhado em volta do segundo escolhido (o caminho inteiro fica apagado ao fundo) */
const TRAIL_S = 20;

function windowOf(s: { t: number[]; x: number[]; y: number[] }, from: number, to: number) {
  const idx = s.t.map((v, i) => (v >= from && v <= to ? i : -1)).filter((i) => i >= 0);
  return { t: idx.map((i) => s.t[i]), x: idx.map((i) => s.x[i]), y: idx.map((i) => s.y[i]) };
}

/**
 * Identificar atletas do vídeo: as trajetórias que o build_match.py não reconheceu pelo sensor
 * (adversários sem colete, pedaços curtos) recebem um atleta com um clique. O resultado é a
 * configuração da partida com "video.assign" preenchido, para rodar o script de novo.
 */
export function IdentifyView() {
  const [files, setFiles] = useState<Loaded>({});
  const [error, setError] = useState('');
  const [assign, setAssign] = useState<Record<string, string>>({});
  /** de qual jogo é o `assign` em memória (para não gravar o rascunho de um jogo no outro) */
  const [assignKey, setAssignKey] = useState('');
  const [restored, setRestored] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [filter, setFilter] = useState<'pend' | 'all'>('pend');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const theme = useViz();

  const tracks = files.tracking?.tracks;
  const cfg = files.config?.cfg;
  const ready = !!(tracks && cfg);

  const groups = useMemo(() => (tracks && cfg ? buildGroups(tracks, cfg, files.pending?.rows ?? null) : []), [tracks, cfg, files.pending]);
  const clusterSide = useMemo(() => (tracks && cfg ? inferClusterSides(tracks, cfg, files.pending?.rows ?? null) : {}), [tracks, cfg, files.pending]);
  const key = useMemo(() => (tracks && cfg ? draftKey(tracks, cfg) : ''), [tracks, cfg]);

  // começa do que já está na configuração; se houver rascunho deste jogo no navegador, retoma
  useEffect(() => {
    if (!key || !cfg) return;
    const saved = localStorage.getItem(key);
    const draft = saved ? (JSON.parse(saved) as Record<string, string>) : null;
    const useDraft = !!draft && JSON.stringify(draft) !== JSON.stringify(cfg.assign);
    setAssign(useDraft ? draft! : cfg.assign);
    setRestored(useDraft);
    setAssignKey(key);
  }, [key, cfg]);
  useEffect(() => {
    if (key && key === assignKey) localStorage.setItem(key, JSON.stringify(assign));
  }, [key, assignKey, assign]);

  const valueOf = (g: Group) => groupValue(g, assign);
  const doneCount = groups.filter((g) => valueOf(g) !== undefined).length;
  const listed = filter === 'pend' ? groups.filter((g) => valueOf(g) === undefined || g.id === selId) : groups;
  const sel = groups.find((g) => g.id === selId) ?? null;

  // seleciona a primeira pendente ao abrir
  useEffect(() => {
    if (!ready || (selId && groups.some((g) => g.id === selId))) return;
    const first = groups.find((g) => groupValue(g, assign) === undefined) ?? groups[0];
    if (first) select(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, groups]);

  function select(g: Group) {
    setSelId(g.id);
    setT(g.start);
  }

  async function readFiles(list: FileList | File[]) {
    setError('');
    const next: Loaded = { ...files };
    const problems: string[] = [];
    for (const f of Array.from(list)) {
      const text = await f.text();
      try {
        const kind = classifyFile(text);
        if (kind === 'tracking') {
          const raw = JSON.parse(text);
          next.tracking = { name: f.name, tracks: parseTracking(raw), ball: parseBall(raw) };
        } else if (kind === 'config') next.config = { name: f.name, cfg: parseConfig(JSON.parse(text)) };
        else if (kind === 'pending') next.pending = { name: f.name, rows: parsePendingCsv(text) };
        else problems.push(`${f.name}: não reconheci o arquivo (esperava tracking.json, partida.json ou pendentes.csv).`);
      } catch (err) {
        problems.push(err instanceof IdentifyError ? `${f.name}: ${err.message}` : `${f.name}: ${(err as Error).message}`);
      }
    }
    setFiles(next);
    setSelId(null);
    setError(problems.join(' '));
  }

  function loadExample() {
    const raw = fakeRawData('futsal');
    const tracksEx = parseTracking(raw.tracking);
    const cfgEx = parseConfig({ ...raw.config, video: { assign: {}, team_cluster: { 0: 'home', 1: 'away' } } });
    // como se o script já tivesse reconhecido a casa pelos coletes: sobram as trajetórias do visitante
    const rows = stitch(tracksEx.filter((tr) => tr.cluster === 1), cfgEx.halfTime).map((c, i) => ({
      chain: `c${i + 1}`,
      side: 'away' as Side,
      trackIds: c.map((tr) => tr.id),
    }));
    setFiles({
      tracking: { name: 'exemplo: tracking.json', tracks: tracksEx, ball: parseBall(raw.tracking) },
      config: { name: 'exemplo: partida.json', cfg: cfgEx },
      pending: { name: 'exemplo: pendentes.csv', rows },
    });
    setSelId(null);
    setError('');
  }

  function choose(value: string | null) {
    if (!sel) return;
    const next = setGroup(assign, sel, value);
    setAssign(next);
    if (value === null) return;
    // vai para a próxima pendente (na ordem da lista)
    const i = groups.indexOf(sel);
    const after = [...groups.slice(i + 1), ...groups.slice(0, i)].find((g) => groupValue(g, next) === undefined);
    if (after) select(after);
  }

  function download() {
    if (!cfg) return;
    const blob = new Blob([configWithAssign(cfg, assign)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = files.config?.name.replace(/^exemplo: /, '') || 'partida.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ------------------------------------------------------------------ tela de carregar arquivos
  const fileRow = (label: string, f: { name: string } | undefined, opt = false) => (
    <li className={f ? 'ok' : ''}>
      <span aria-hidden>{f ? '✓' : '○'}</span> <b>{label}</b> {opt && <span className="muted">(opcional)</span>}
      {f && <span className="muted"> · {f.name}</span>}
    </li>
  );
  const loader = (
    <div
      className={`id-drop ${drag ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void readFiles(e.dataTransfer.files);
      }}
    >
      <ul className="id-files">
        {fileRow('tracking.json', files.tracking)}
        {fileRow('partida.json', files.config)}
        {fileRow('pendentes.csv', files.pending, true)}
      </ul>
      <div className="row-actions">
        <button className="btn primary" onClick={() => fileRef.current?.click()}>
          Escolher arquivos
        </button>
        <button className="btn" onClick={loadExample}>
          Ver com dados de exemplo
        </button>
      </div>
      <p className="muted small">
        Arraste os arquivos para cá ou escolha vários de uma vez. Sem <code>pendentes.csv</code>, aparecem todas as trajetórias que ainda não
        estão em <code>video.assign</code>. Nada sai do seu computador.
      </p>
      {error && <p className="err">{error}</p>}
      <input
        ref={fileRef}
        type="file"
        multiple
        hidden
        accept=".json,.csv,application/json,text/csv"
        onChange={(e) => {
          if (e.target.files?.length) void readFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );

  if (!ready || !cfg || !tracks) {
    return (
      <div className="grid">
        <Card
          title="Identificar atletas do vídeo"
          subtitle="Para as trajetórias que o script não reconheceu pelo colete (adversários, pedaços curtos): veja onde cada uma anda e clique em quem é."
        >
          {loader}
          <p className="muted small">
            Os arquivos saem dos passos 2 a 5 do{' '}
            <a href={DOCS} target="_blank" rel="noreferrer">
              guia da partida real
            </a>
            . Ao terminar, baixe o <code>partida.json</code> atualizado e rode o <code>build_match.py</code> de novo.
          </p>
        </Card>
      </div>
    );
  }

  // ------------------------------------------------------------------ tela de identificação
  const std = MODALITIES[cfg.modality];
  const sx = std.length / cfg.length;
  const sy = std.width / cfg.width;
  const z = std.length / 105;
  const sideColor = (s?: Side) => (s ? teamColor(theme, s) : 'var(--text-2)');
  const sideName = (s?: Side) => (s ? cfg.teams[s].name : 'time não reconhecido');
  const playerById = new Map(cfg.players.map((p) => [p.id, p]));
  const label = (v: string | undefined) =>
    v === undefined ? '—' : v === IGNORE ? 'ignorada' : v === 'misto' ? 'pedaços com atletas diferentes' : (() => {
      const p = playerById.get(v);
      return p ? `${p.number ?? ''} ${p.name}`.trim() : v;
    })();

  const ownIds = new Set(sel?.trackIds ?? []);
  const others = tracks
    .filter((tr) => !ownIds.has(tr.id) && tr.start <= t && t <= tr.end)
    .map((tr) => ({ tr, pos: positionAt(tr, t) }))
    .filter((o): o is { tr: VideoTrack; pos: [number, number] } => !!o.pos);
  const here = sel ? positionAt(sel, t) : null;
  const ball = files.tracking?.ball ? positionAt(files.tracking.ball, t) : null;
  const value = sel ? valueOf(sel) : undefined;
  const cands = sel ? candidates(sel, cfg, tracks, assign) : [];
  const pieces = sel ? sel.trackIds.map((id) => tracks.find((tr) => tr.id === id)!).sort((a, b) => a.start - b.start) : [];

  return (
    <div className="grid replay id-view">
      <Card
        title={sel ? `Trajetória ${sel.id}` : 'Trajetória'}
        subtitle={
          sel
            ? `${sideName(sel.side)} (provável) · ${gameClock(sel.start, cfg.halfTime)} → ${gameClock(sel.end, cfg.halfTime)} · ${sel.trackIds.length > 1 ? `${sel.trackIds.length} pedaços` : `track ${sel.trackIds[0]}`}`
            : undefined
        }
      >
        <div className="map-wrap">
          <Field modality={cfg.modality}>
            <g transform={`scale(${sx} ${sy})`}>
              {sel && <path d={pathOf(sel)} fill="none" stroke="var(--text)" strokeWidth={0.2 * z} opacity={0.08} strokeLinejoin="round" />}
              {sel && <path d={pathOf(windowOf(sel, t - TRAIL_S, t + TRAIL_S))} fill="none" stroke="var(--text)" strokeWidth={0.35 * z} opacity={0.7} strokeLinejoin="round" strokeLinecap="round" />}
              {others.map(({ tr, pos }) => {
                const pid = assign[String(tr.id)];
                const p = pid && pid !== IGNORE ? playerById.get(pid) : undefined;
                const side = p?.team ?? clusterSide[tr.cluster];
                return (
                  <g key={tr.id} transform={`translate(${pos[0]} ${pos[1]}) scale(${z})`} opacity={pid === IGNORE ? 0.3 : 0.75}>
                    <title>{`track ${tr.id}${p ? ` · ${p.number ?? ''} ${p.name}` : pid === IGNORE ? ' · ignorada' : ''}`}</title>
                    <circle r={1.3} fill={sideColor(side)} stroke="var(--pitch-bg)" strokeWidth={0.2} />
                    {p?.number !== undefined && (
                      <text y={0.5} textAnchor="middle" className="dot-num" style={{ fontSize: 1.3 }}>
                        {p.number}
                      </text>
                    )}
                  </g>
                );
              })}
              {ball && <circle cx={ball[0]} cy={ball[1]} r={0.6 * z} fill="var(--text)" stroke="var(--pitch-bg)" strokeWidth={0.15 * z} />}
              {here && (
                <g transform={`translate(${here[0]} ${here[1]}) scale(${z})`}>
                  <circle r={3} fill="none" stroke="var(--text)" strokeWidth={0.45} />
                  <circle r={1.8} fill={sideColor(sel?.side)} stroke="var(--text)" strokeWidth={0.35} />
                </g>
              )}
            </g>
          </Field>
          <p className="heat-note">Como na imagem da câmera (o campo não é girado no intervalo). O ponto com anel é a trajetória escolhida, com o rastro de 20 s antes e depois; os pontos menores são os outros no mesmo segundo.</p>
        </div>
        {sel && (
          <>
            <div className="timeline">
              <button className="btn small" onClick={() => setT((v) => Math.max(sel.start, v - 5))} aria-label="Voltar 5 segundos">
                −5 s
              </button>
              <div className="track">
                <svg viewBox={`${sel.start} 0 ${Math.max(1, sel.end - sel.start)} 10`} preserveAspectRatio="none" className="marks" aria-hidden>
                  {pieces.map((p, i) => (
                    <rect key={p.id} x={p.start} width={Math.max(1, p.end - p.start)} y={2} height={6} fill="var(--accent)" opacity={i % 2 ? 0.45 : 0.8} />
                  ))}
                </svg>
                <input type="range" min={sel.start} max={sel.end} value={t} onChange={(e) => setT(+e.target.value)} aria-label="Segundo da trajetória" />
              </div>
              <button className="btn small" onClick={() => setT((v) => Math.min(sel.end, v + 5))} aria-label="Avançar 5 segundos">
                +5 s
              </button>
              <span className="clock id-clock" title={`segundo ${t} do arquivo`}>
                {gameClock(t, cfg.halfTime)}
              </span>
            </div>

            <div className="id-assign">
              <p className="id-q">
                Quem é? <span className="muted small">abra o vídeo em {gameClock(t, cfg.halfTime)} e veja quem está no ponto marcado</span>
              </p>
              <div className="chips">
                {cands
                  .filter((c) => c.sameSide)
                  .map((c) => (
                    <button
                      key={c.player.id}
                      className={`chip ${value === c.player.id ? 'active' : ''} ${c.conflict ? 'busy' : ''}`}
                      onClick={() => choose(c.player.id)}
                      title={c.conflict ? 'Este atleta já tem outra trajetória neste horário' : c.player.role}
                    >
                      <span className="id-dot" style={{ background: sideColor(c.player.team) }} />
                      {c.player.number !== undefined && <b>{c.player.number}</b>} {c.player.name}
                      {c.conflict && ' ⚠'}
                    </button>
                  ))}
                <button className={`chip ${value === IGNORE ? 'active' : ''}`} onClick={() => choose(IGNORE)} title="Árbitro, gandula, reserva aquecendo…">
                  Ignorar
                </button>
                {value !== undefined && (
                  <button className="chip" onClick={() => choose(null)}>
                    Desfazer
                  </button>
                )}
              </div>
              {cands.some((c) => !c.sameSide) && (
                <details className="id-more">
                  <summary className="muted small">Atletas do outro time</summary>
                  <div className="chips">
                    {cands
                      .filter((c) => !c.sameSide)
                      .map((c) => (
                        <button key={c.player.id} className={`chip ${value === c.player.id ? 'active' : ''}`} onClick={() => choose(c.player.id)}>
                          <span className="id-dot" style={{ background: sideColor(c.player.team) }} />
                          {c.player.number !== undefined && <b>{c.player.number}</b>} {c.player.name}
                          {c.conflict && ' ⚠'}
                        </button>
                      ))}
                  </div>
                </details>
              )}
              {pieces.length > 1 && (
                <details className="id-more" open={value === 'misto'}>
                  <summary className="muted small">Separar pedaços ({pieces.length}) — se a trajetória mistura dois atletas</summary>
                  <table className="table">
                    <tbody>
                      {pieces.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <button className="btn small" onClick={() => setT(p.start)}>
                              track {p.id}
                            </button>
                          </td>
                          <td className="muted">
                            {gameClock(p.start, cfg.halfTime)} → {gameClock(p.end, cfg.halfTime)}
                          </td>
                          <td>
                            <select
                              value={assign[String(p.id)] ?? ''}
                              onChange={(e) => {
                                const next = { ...assign };
                                if (e.target.value) next[String(p.id)] = e.target.value;
                                else delete next[String(p.id)];
                                setAssign(next);
                              }}
                              aria-label={`Atleta do track ${p.id}`}
                            >
                              <option value="">—</option>
                              {cands.map((c) => (
                                <option key={c.player.id} value={c.player.id}>
                                  {c.player.number ?? ''} {c.player.name}
                                  {c.conflict ? ' (ocupado)' : ''}
                                </option>
                              ))}
                              <option value={IGNORE}>Ignorar</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </div>
          </>
        )}
      </Card>

      <div className="stack">
        <Card
          title="Trajetórias"
          subtitle={`${doneCount} de ${groups.length} identificadas`}
          actions={
            <Segmented
              label="Mostrar"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'pend', label: 'Pendentes' },
                { value: 'all', label: 'Todas' },
              ]}
            />
          }
        >
          <div className="id-progress" aria-hidden>
            <span style={{ width: `${groups.length ? (doneCount / groups.length) * 100 : 0}%` }} />
          </div>
          {restored && (
            <p className="muted small">
              Continuando de onde você parou neste navegador.{' '}
              <button
                className="linklike"
                onClick={() => {
                  setAssign(cfg.assign);
                  setRestored(false);
                }}
              >
                Recomeçar do arquivo
              </button>
            </p>
          )}
          <div className="table-scroll id-list">
            <table className="table">
              <thead>
                <tr>
                  <th>Trajetória</th>
                  <th>Início</th>
                  <th className="num">Duração</th>
                  <th>Atleta</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((g) => {
                  const v = valueOf(g);
                  return (
                    <tr key={g.id} className={g.id === selId ? 'editing' : ''} onClick={() => select(g)} style={{ cursor: 'pointer' }}>
                      <td>
                        <span className="id-dot" style={{ background: sideColor(g.side) }} /> {g.id}
                      </td>
                      <td className="muted">{gameClock(g.start, cfg.halfTime)}</td>
                      <td className="num">{Math.round((g.end - g.start) / 60)} min</td>
                      <td className={v === undefined ? 'muted' : ''}>{label(v)}</td>
                    </tr>
                  );
                })}
                {!listed.length && (
                  <tr>
                    <td colSpan={4} className="muted">
                      Nenhuma pendente. Baixe a configuração e rode o script de novo.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Terminar">
          <p className="muted small">
            Baixe o <code>partida.json</code> com <code>video.assign</code> preenchido, substitua o antigo e rode de novo:
          </p>
          <pre className="id-cmd">python build_match.py --config partida.json --video tracking.json --sensor sensor-*.json --out partida-completa.json --report pendentes.csv</pre>
          <div className="row-actions">
            <button className="btn primary" onClick={download}>
              Baixar partida.json
            </button>
            <button
              className="btn"
              onClick={() => {
                setFiles({});
                setSelId(null);
              }}
            >
              Trocar arquivos
            </button>
          </div>
          <p className="muted small">
            Arquivos: {[files.tracking?.name, files.config?.name, files.pending?.name].filter(Boolean).join(' · ')}
          </p>
          {error && <p className="err">{error}</p>}
        </Card>
      </div>
    </div>
  );
}
