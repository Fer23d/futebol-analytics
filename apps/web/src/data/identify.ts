/**
 * Lógica da tela "Identificar atletas": lê o rastreamento do vídeo (tracking.json), a configuração
 * da partida (partida.json) e, se houver, o relatório de pendentes (pendentes.csv) de
 * services/merge/build_match.py. Agrupa as trajetórias sem atleta, sugere candidatos e devolve a
 * configuração com "video.assign" preenchido para rodar o script de novo.
 *
 * Coordenadas como na imagem da câmera (sem girar o campo no intervalo).
 */
import { MODALITIES, type Modality } from '../domain/modality';

export type Side = 'home' | 'away';
export const IGNORE = 'ignorar';

export class IdentifyError extends Error {}

export interface VideoTrack {
  id: number;
  cluster: number;
  t: number[];
  x: number[];
  y: number[];
  start: number;
  end: number;
}

export interface IdPlayer {
  id: string;
  name: string;
  number?: number;
  team: Side;
  role?: string;
}

export interface IdConfig {
  /** o JSON original, para devolver com tudo que já tinha */
  raw: Record<string, unknown>;
  modality: Modality;
  length: number;
  width: number;
  halfTime?: number;
  teams: Record<Side, { name: string }>;
  players: IdPlayer[];
  /** track_id → atleta ou "ignorar" */
  assign: Record<string, string>;
  clusterSide: Record<number, Side>;
}

export interface PendingRow {
  chain: string;
  side?: Side;
  trackIds: number[];
}

export interface Group {
  id: string;
  trackIds: number[];
  cluster: number;
  side?: Side;
  start: number;
  end: number;
  t: number[];
  x: number[];
  y: number[];
  avgX: number;
  avgY: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isSide = (v: unknown): v is Side => v === 'home' || v === 'away';

export type FileKind = 'tracking' | 'config' | 'pending' | 'unknown';

/** Descobre o que é cada arquivo pelo conteúdo (o nome pode ser qualquer um). */
export function classifyFile(text: string): FileKind {
  const s = text.trimStart();
  if (s.startsWith('{')) {
    try {
      const j = JSON.parse(s);
      if (isObj(j) && Array.isArray(j.tracks)) return 'tracking';
      if (isObj(j) && Array.isArray(j.players) && isObj(j.teams) && j.format === undefined) return 'config';
    } catch {
      return 'unknown';
    }
    return 'unknown';
  }
  return /^trajetoria;/.test(s.replace(/^﻿/, '')) ? 'pending' : 'unknown';
}

export function parseTracking(raw: unknown): VideoTrack[] {
  if (!isObj(raw) || !Array.isArray(raw.tracks)) throw new IdentifyError('tracking.json: falta a lista "tracks" (saída de services/vision/pipeline.py).');
  const out: VideoTrack[] = [];
  for (const tr of raw.tracks) {
    if (!isObj(tr) || !Array.isArray(tr.samples)) continue;
    const ss = (tr.samples as unknown[])
      .filter((s): s is { t: number; x: number; y: number } => isObj(s) && [s.t, s.x, s.y].every((v) => typeof v === 'number'))
      .sort((a, b) => a.t - b.t);
    if (ss.length < 2) continue;
    out.push({
      id: Number(tr.track_id),
      cluster: Number(tr.team_cluster ?? 0),
      t: ss.map((s) => s.t),
      x: ss.map((s) => s.x),
      y: ss.map((s) => s.y),
      start: ss[0].t,
      end: ss[ss.length - 1].t,
    });
  }
  if (!out.length) throw new IdentifyError('tracking.json não tem nenhuma trajetória com 2 amostras ou mais.');
  return out;
}

export function parseConfig(raw: unknown): IdConfig {
  if (!isObj(raw)) throw new IdentifyError('partida.json: o arquivo precisa ser um objeto JSON.');
  const modality = (raw.modality ?? 'campo') as Modality;
  if (!(modality in MODALITIES)) throw new IdentifyError('partida.json: "modality" precisa ser campo, society ou futsal.');
  const teams = raw.teams;
  if (!isObj(teams) || !isObj(teams.home) || !isObj(teams.away)) throw new IdentifyError('partida.json: falta "teams" com "home" e "away".');
  if (!Array.isArray(raw.players) || !raw.players.length) throw new IdentifyError('partida.json: falta a lista "players".');
  const players: IdPlayer[] = raw.players.map((p, i) => {
    if (!isObj(p) || typeof p.id !== 'string' || !isSide(p.team)) throw new IdentifyError(`partida.json: o atleta ${i + 1} precisa de "id" e "team" (home ou away).`);
    return {
      id: p.id,
      name: typeof p.name === 'string' ? p.name : p.id,
      number: typeof p.number === 'number' ? p.number : undefined,
      team: p.team,
      role: typeof p.role === 'string' ? p.role : undefined,
    };
  });
  const video = isObj(raw.video) ? raw.video : {};
  const assign: Record<string, string> = {};
  if (isObj(video.assign)) for (const [k, v] of Object.entries(video.assign)) if (typeof v === 'string') assign[String(Number(k))] = v;
  const clusterSide: Record<number, Side> = {};
  if (isObj(video.team_cluster)) for (const [k, v] of Object.entries(video.team_cluster)) if (isSide(v)) clusterSide[Number(k)] = v;
  const name = (t: Record<string, unknown>, d: string) => (typeof t.name === 'string' ? t.name : d);
  return {
    raw,
    modality,
    length: typeof raw.length === 'number' ? raw.length : MODALITIES[modality].length,
    width: typeof raw.width === 'number' ? raw.width : MODALITIES[modality].width,
    halfTime: typeof raw.half_time === 'number' ? raw.half_time : undefined,
    teams: { home: { name: name(teams.home, 'Casa') }, away: { name: name(teams.away, 'Visitante') } },
    players,
    assign,
    clusterSide,
  };
}

/** pendentes.csv do build_match.py (separado por ";"). */
export function parsePendingCsv(text: string): PendingRow[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length || !lines[0].startsWith('trajetoria;')) throw new IdentifyError('pendentes.csv: cabeçalho inesperado (gere com build_match.py --report).');
  const head = lines[0].split(';');
  const iChain = head.indexOf('trajetoria');
  const iSide = head.indexOf('time_provavel');
  const iIds = head.indexOf('track_ids');
  return lines.slice(1).map((l) => {
    const c = l.split(';');
    const side = c[iSide];
    return {
      chain: c[iChain],
      side: isSide(side) ? side : undefined,
      trackIds: (c[iIds] ?? '').split(/\s+/).filter(Boolean).map(Number),
    };
  });
}

function makeGroup(id: string, tracks: VideoTrack[], side?: Side): Group {
  const samples = tracks.flatMap((tr) => tr.t.map((t, i) => [t, tr.x[i], tr.y[i]] as const)).sort((a, b) => a[0] - b[0]);
  const x = samples.map((s) => s[1]);
  const y = samples.map((s) => s[2]);
  return {
    id,
    trackIds: tracks.map((t) => t.id),
    cluster: tracks[0].cluster,
    side,
    start: Math.min(...tracks.map((t) => t.start)),
    end: Math.max(...tracks.map((t) => t.end)),
    t: samples.map((s) => s[0]),
    x,
    y,
    avgX: x.reduce((a, b) => a + b, 0) / x.length,
    avgY: y.reduce((a, b) => a + b, 0) / y.length,
  };
}

/**
 * Costura conservadora (mesma regra do build_match.py): liga um pedaço ao fim de trajetória mais
 * plausível do mesmo time; na dúvida não liga; nunca atravessa o intervalo.
 */
export function stitch(tracks: VideoTrack[], half?: number): VideoTrack[][] {
  const chains: VideoTrack[][] = [];
  for (const f of [...tracks].sort((a, b) => a.start - b.start)) {
    const cands: [number, VideoTrack[]][] = [];
    for (const c of chains) {
      if (c[0].cluster !== f.cluster) continue;
      const last = c.reduce((a, b) => (b.end > a.end ? b : a));
      const gap = f.start - last.end;
      if (gap <= 0 || gap > 8) continue;
      if (half !== undefined && last.end < half && half <= f.start) continue;
      const d = Math.hypot(f.x[0] - last.x[last.x.length - 1], f.y[0] - last.y[last.y.length - 1]);
      if (d <= 8 * gap + 3) cands.push([d, c]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    const ambiguous = cands.length > 1 && cands[1][0] < cands[0][0] * 2 + 1.5;
    if (cands.length && !ambiguous) cands[0][1].push(f);
    else chains.push([f]);
  }
  return chains;
}

/**
 * Time de cada cor de uniforme do vídeo: o que a configuração disser; senão, o que o relatório de
 * pendentes indicar; com uma cor só conhecida, a outra é o outro time.
 */
export function inferClusterSides(tracks: VideoTrack[], config: IdConfig, pending: PendingRow[] | null): Record<number, Side> {
  const out: Record<number, Side> = { ...config.clusterSide };
  if (pending) {
    const cl = new Map(tracks.map((t) => [t.id, t.cluster]));
    for (const r of pending) {
      const c = cl.get(r.trackIds[0]);
      if (r.side && c !== undefined && out[c] === undefined) out[c] = r.side;
    }
  }
  const known = Object.entries(out);
  const clusters = [...new Set(tracks.map((t) => t.cluster))];
  if (known.length === 1 && clusters.length === 2) {
    const [c, side] = known[0];
    const other = clusters.find((x) => x !== Number(c))!;
    out[other] = side === 'home' ? 'away' : 'home';
  }
  return out;
}

/**
 * Trajetórias a identificar. Com o relatório de pendentes, usa os grupos do script (que já tirou o que
 * o sensor reconheceu); sem ele, costura todas as que não estão em video.assign.
 */
export function buildGroups(tracks: VideoTrack[], config: IdConfig, pending: PendingRow[] | null): Group[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const done = (id: number) => config.assign[String(id)] !== undefined;
  let groups: Group[];
  if (pending) {
    groups = pending
      .map((r) => {
        const trs = r.trackIds.filter((id) => !done(id)).map((id) => byId.get(id)).filter((t): t is VideoTrack => !!t);
        return trs.length ? makeGroup(r.chain, trs, r.side ?? config.clusterSide[trs[0].cluster]) : null;
      })
      .filter((g): g is Group => !!g);
  } else {
    const sides = inferClusterSides(tracks, config, null);
    groups = stitch(tracks.filter((t) => !done(t.id)), config.halfTime).map((c, i) => makeGroup(`c${i + 1}`, c, sides[c[0].cluster]));
  }
  return groups.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
}

/** Atleta de um grupo segundo as atribuições (undefined se nenhuma; "misto" se divergem). */
export function groupValue(g: Group, assign: Record<string, string>): string | undefined {
  const vals = g.trackIds.map((id) => assign[String(id)]);
  if (vals.every((v) => v === undefined)) return undefined;
  return vals.every((v) => v === vals[0]) ? vals[0] : 'misto';
}

export function setGroup(assign: Record<string, string>, g: Group, value: string | null): Record<string, string> {
  const next = { ...assign };
  for (const id of g.trackIds) {
    if (value === null) delete next[String(id)];
    else next[String(id)] = value;
  }
  return next;
}

export interface Candidate {
  player: IdPlayer;
  sameSide: boolean;
  /** o atleta já tem outra trajetória atribuída que cruza este intervalo */
  conflict: boolean;
}

/** Atletas para um grupo: do time provável primeiro, os livres no horário antes dos ocupados. */
export function candidates(g: Group, config: IdConfig, tracks: VideoTrack[], assign: Record<string, string>): Candidate[] {
  const own = new Set(g.trackIds);
  const busy = new Set<string>();
  for (const tr of tracks) {
    if (own.has(tr.id)) continue;
    const pid = assign[String(tr.id)];
    if (pid && pid !== IGNORE && tr.start <= g.end && g.start <= tr.end) busy.add(pid);
  }
  return config.players
    .map((p) => ({ player: p, sameSide: !g.side || p.team === g.side, conflict: busy.has(p.id) }))
    .sort(
      (a, b) =>
        Number(b.sameSide) - Number(a.sameSide) ||
        Number(a.conflict) - Number(b.conflict) ||
        (a.player.number ?? 999) - (b.player.number ?? 999),
    );
}

/** Configuração original com video.assign atualizado (track_ids em ordem numérica). */
export function configWithAssign(config: IdConfig, assign: Record<string, string>): string {
  const raw = config.raw;
  const video = isObj(raw.video) ? raw.video : {};
  const sorted = Object.fromEntries(Object.entries(assign).sort((a, b) => Number(a[0]) - Number(b[0])));
  return JSON.stringify({ ...raw, video: { ...video, assign: sorted } }, null, 2) + '\n';
}

/** Posição do grupo/trajetória no segundo t (interpola buracos de até 3 s). */
export function positionAt(s: { t: number[]; x: number[]; y: number[] }, t: number): [number, number] | null {
  const { t: ts } = s;
  if (!ts.length || t < ts[0] || t > ts[ts.length - 1]) return null;
  let lo = 0;
  let hi = ts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid;
    else hi = mid;
  }
  if (ts[lo] === t) return [s.x[lo], s.y[lo]];
  if (ts[hi] === t) return [s.x[hi], s.y[hi]];
  if (ts[hi] - ts[lo] > 3) return null;
  const f = (t - ts[lo]) / (ts[hi] - ts[lo]);
  return [s.x[lo] + (s.x[hi] - s.x[lo]) * f, s.y[lo] + (s.y[hi] - s.y[lo]) * f];
}

/** "1º T 12:34" — tempo de jogo contado a partir do apito de cada tempo. */
export function gameClock(t: number, half?: number) {
  const second = half !== undefined && t >= half;
  const s = second ? t - half! : t;
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(Math.floor(s % 60)).padStart(2, '0');
  return `${second ? '2º' : '1º'} T ${mm}:${ss}`;
}

/** Assinatura para guardar o rascunho da identificação no navegador. */
export function draftKey(tracks: VideoTrack[], config: IdConfig) {
  let h = tracks.length;
  for (const t of tracks) h = (h * 31 + t.id * 7 + t.start + t.end) % 1_000_000_007;
  return `identificar:${config.modality}:${config.players.map((p) => p.id).join(',')}:${h}`;
}
