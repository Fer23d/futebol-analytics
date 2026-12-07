/**
 * Arquivo de PARTIDA REAL: o formato que `services/merge/build_match.py` gera (a partir do
 * vídeo e dos sensores) e que o site importa. Também dá para exportar a partida simulada
 * neste formato, como modelo.
 *
 * Séries são colunas com uma amostra por segundo (1 Hz) desde o apito inicial; `null` = sem dado.
 * Coordenadas em metros, origem no canto superior esquerdo, o time da casa ataca para a direita.
 * Especificação completa: docs/schema/partida.schema.json
 */
import { MODALITIES, type Modality } from '../domain/modality';
import { DEFAULT_HR_MAX, DEFAULT_HR_REST } from '../domain/profile';
import { ROLE_LABEL, type EventType, type Match, type MatchEvent, type Player, type PlayerTrack, type Role, type TeamSide } from '../domain/types';

export const MATCH_FORMAT = 'futebol-analytics/partida';
export const MATCH_VERSION = 1;

type Series = (number | null)[];

export interface MatchFilePlayer {
  id: string;
  name: string;
  number: number;
  team: TeamSide;
  role: Role;
  hr_max?: number;
  hr_rest?: number;
  video?: { x: Series; y: Series };
  sensor?: { x: Series; y: Series; speed?: Series; accel?: Series; hr?: Series };
}

export interface MatchFileEvent {
  t: number;
  type: EventType;
  player_id: string;
  x: number;
  y: number;
  to_x?: number;
  to_y?: number;
  target_id?: string;
  success: boolean;
  xg?: number;
  goal?: boolean;
}

export interface MatchFile {
  format: typeof MATCH_FORMAT;
  version: number;
  date: string;
  venue?: string;
  modality: Modality;
  /** dimensões reais do campo/quadra (m); padrão: as da modalidade */
  length?: number;
  width?: number;
  /** segundos de jogo; padrão: tamanho das séries */
  duration?: number;
  half_time?: number;
  teams: Record<TeamSide, { name: string; short?: string }>;
  players: MatchFilePlayer[];
  ball?: { x: Series; y: Series };
  /** time com a bola a cada segundo: 0 = casa, 1 = visitante, null = desconhecido */
  possession?: (0 | 1 | null)[];
  events?: MatchFileEvent[];
}

/** Erro de leitura com mensagem pronta para mostrar ao usuário. */
export class MatchFileError extends Error {}

const fail = (msg: string): never => {
  throw new MatchFileError(msg);
};

function toFloat(series: Series | undefined, n: number, field: string): Float32Array {
  const out = new Float32Array(n).fill(NaN);
  if (!series) return out;
  if (!Array.isArray(series)) fail(`"${field}" precisa ser uma lista de números (uma amostra por segundo).`);
  const m = Math.min(n, series.length);
  for (let i = 0; i < m; i++) {
    const v = series[i];
    if (v === null || v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) fail(`"${field}" tem um valor inválido no segundo ${i}.`);
    out[i] = v;
  }
  return out;
}

const countFinite = (a: Float32Array) => a.reduce((s, v) => s + (Number.isNaN(v) ? 0 : 1), 0);

/** Preenche lacunas curtas por interpolação linear (até `maxGap` s); o resto fica NaN. */
function fillShortGaps(a: Float32Array, maxGap: number): Float32Array {
  const out = a.slice();
  let last = -1;
  for (let i = 0; i < a.length; i++) {
    if (Number.isNaN(a[i])) continue;
    if (last >= 0 && i - last > 1 && i - last - 1 <= maxGap) {
      for (let k = last + 1; k < i; k++) out[k] = a[last] + ((a[i] - a[last]) * (k - last)) / (i - last);
    }
    last = i;
  }
  return out;
}

function speedFrom(x: Float32Array, y: Float32Array): Float32Array {
  const n = x.length;
  const s = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    const v = Math.hypot(x[b] - x[a], y[b] - y[a]) / Math.max(1, b - a);
    if (Number.isFinite(v)) s[i] = v;
  }
  return s;
}

/** Posse estimada pela bola: o time do jogador mais próximo dela, se estiver a até 4 m. */
function possessionFromBall(match: Pick<Match, 'players' | 'tracks' | 'ballX' | 'ballY'>, n: number) {
  const pos = new Uint8Array(n);
  let known = 0;
  let last = 0;
  for (let t = 0; t < n; t++) {
    const bx = match.ballX[t];
    const by = match.ballY[t];
    let best = Infinity;
    let side: TeamSide | null = null;
    if (Number.isFinite(bx) && Number.isFinite(by)) {
      for (const p of match.players) {
        const tr = match.tracks[p.id];
        const x = Number.isNaN(tr.videoX[t]) ? tr.gpsX[t] : tr.videoX[t];
        const y = Number.isNaN(tr.videoY[t]) ? tr.gpsY[t] : tr.videoY[t];
        const d = Math.hypot(x - bx, y - by);
        if (d < best) {
          best = d;
          side = p.team;
        }
      }
    }
    if (side && best <= 4) {
      last = side === 'home' ? 0 : 1;
      known++;
    }
    pos[t] = last;
  }
  return { pos, known: known > n * 0.2 };
}

const ROLES = Object.keys(ROLE_LABEL) as Role[];
const EVENT_TYPES: EventType[] = ['pass', 'shot', 'tackle', 'interception'];

/** Lê e valida um arquivo de partida (já como objeto JSON) e monta a partida usada pelo site. */
export function parseMatchFile(raw: unknown): Match {
  if (!raw || typeof raw !== 'object') fail('O arquivo não é um JSON de partida.');
  const f = raw as Partial<MatchFile>;
  if (f.format !== MATCH_FORMAT) {
    fail(
      `Formato não reconhecido. O arquivo precisa ter "format": "${MATCH_FORMAT}" — gere-o com services/merge/build_match.py ou baixe o modelo no site.`,
    );
  }
  if (typeof f.version !== 'number' || f.version > MATCH_VERSION) fail(`Versão ${f.version} do arquivo não suportada (o site lê até a ${MATCH_VERSION}).`);
  const modality = f.modality as Modality;
  if (!MODALITIES[modality]) fail('"modality" precisa ser "campo", "society" ou "futsal".');
  const spec = MODALITIES[modality];
  const L = f.length ?? spec.length;
  const W = f.width ?? spec.width;
  if (!(L > 10 && L < 130 && W > 8 && W < 100)) fail('Dimensões do campo fora do esperado ("length"/"width" em metros).');
  if (!f.teams?.home?.name || !f.teams?.away?.name) fail('Faltam os nomes dos times ("teams.home.name" e "teams.away.name").');
  if (!Array.isArray(f.players) || !f.players.length) fail('O arquivo não tem atletas ("players").');
  const teams = f.teams as MatchFile['teams'];
  const filePlayers = f.players as MatchFilePlayer[];

  const longest = Math.max(
    0,
    ...filePlayers.flatMap((p) => [p.video?.x?.length ?? 0, p.sensor?.x?.length ?? 0, p.sensor?.hr?.length ?? 0]),
  );
  const n = Math.round(f.duration ?? longest);
  if (!(n >= 60 && n <= 4 * 3600)) fail('Duração inválida: a partida precisa ter entre 1 minuto e 4 horas de amostras (1 por segundo).');
  const half = Math.round(f.half_time ?? n / 2);

  const ids = new Set<string>();
  const players: Player[] = [];
  const tracks: Record<string, PlayerTrack> = {};
  let anyVideo = false;
  let anySensor = false;

  for (const [i, p] of filePlayers.entries()) {
    const label = `atleta ${i + 1}${p?.name ? ` (${p.name})` : ''}`;
    if (!p?.id || typeof p.id !== 'string') fail(`O ${label} está sem "id".`);
    if (ids.has(p.id)) fail(`O id "${p.id}" aparece duas vezes.`);
    ids.add(p.id);
    if (p.team !== 'home' && p.team !== 'away') fail(`O ${label} precisa ter "team": "home" ou "away".`);
    const role: Role = ROLES.includes(p.role) ? p.role : 'MEI';

    const videoX = toFloat(p.video?.x, n, `${p.id}.video.x`);
    const videoY = toFloat(p.video?.y, n, `${p.id}.video.y`);
    const gpsXRaw = toFloat(p.sensor?.x, n, `${p.id}.sensor.x`);
    const gpsYRaw = toFloat(p.sensor?.y, n, `${p.id}.sensor.y`);
    const hasVideo = countFinite(videoX) > 0;
    const hasSensor = countFinite(gpsXRaw) > 0;
    if (!hasVideo && !hasSensor) fail(`O ${label} não tem dados de vídeo nem de sensor.`);
    anyVideo ||= hasVideo;
    anySensor ||= hasSensor;

    // sensor: lacunas de até 5 s são interpoladas (perda de pacote); o resto fica sem dado
    const gpsX = fillShortGaps(gpsXRaw, 5);
    const gpsY = fillShortGaps(gpsYRaw, 5);
    let gpsSpeed = fillShortGaps(toFloat(p.sensor?.speed, n, `${p.id}.sensor.speed`), 5);
    if (hasSensor && countFinite(gpsSpeed) === 0) gpsSpeed = speedFrom(gpsX, gpsY);
    const hrRaw = fillShortGaps(toFloat(p.sensor?.hr, n, `${p.id}.sensor.hr`), 10);
    const hasHr = countFinite(hrRaw) > n * 0.1;
    let accel = toFloat(p.sensor?.accel, n, `${p.id}.sensor.accel`);
    if (countFinite(accel) === 0) {
      accel = new Float32Array(n);
      for (let t = 1; t < n; t++) {
        const d = gpsSpeed[t] - gpsSpeed[t - 1];
        accel[t] = Number.isFinite(d) ? d : 0;
      }
    }
    const hr = new Float32Array(n);
    const load = new Float32Array(n);
    let lastHr = p.hr_rest ?? DEFAULT_HR_REST;
    for (let t = 0; t < n; t++) {
      if (!Number.isNaN(hrRaw[t])) lastHr = hrRaw[t];
      hr[t] = lastHr;
      const a = Number.isFinite(accel[t]) ? accel[t] : 0;
      const s = Number.isFinite(gpsSpeed[t]) ? gpsSpeed[t] : 0;
      load[t] = Math.hypot(a, s * 0.35) * 0.2;
    }

    players.push({
      id: p.id,
      name: String(p.name ?? p.id),
      number: Number.isFinite(p.number) ? p.number : i + 1,
      team: p.team,
      role,
      hrMax: p.hr_max ?? DEFAULT_HR_MAX,
      hrRest: p.hr_rest ?? DEFAULT_HR_REST,
    });
    const nan = () => new Float32Array(n).fill(NaN);
    tracks[p.id] = {
      trueX: nan(),
      trueY: nan(),
      trueSpeed: nan(),
      videoX,
      videoY,
      gpsX,
      gpsY,
      gpsSpeed,
      accel,
      hr,
      load,
      hasVideo,
      hasSensor,
      hasHr: hasSensor && hasHr,
    };
  }

  const ballX = toFloat(f.ball?.x, n, 'ball.x');
  const ballY = toFloat(f.ball?.y, n, 'ball.y');

  const events: MatchEvent[] = [];
  for (const [i, e] of (f.events ?? []).entries()) {
    if (!EVENT_TYPES.includes(e?.type)) fail(`Evento ${i + 1}: tipo "${e?.type}" desconhecido (use pass, shot, tackle ou interception).`);
    const pl = players.find((p) => p.id === e.player_id);
    if (!pl) fail(`Evento ${i + 1}: atleta "${e.player_id}" não está na lista de atletas.`);
    events.push({
      id: i,
      t: Math.round(e.t),
      type: e.type,
      playerId: e.player_id,
      team: pl!.team,
      x: e.x,
      y: e.y,
      toX: e.to_x,
      toY: e.to_y,
      targetId: e.target_id,
      success: !!e.success,
      xg: e.xg,
      goal: e.goal,
    });
  }
  events.sort((a, b) => a.t - b.t);

  const partial = { players, tracks, ballX, ballY };
  let possession = new Uint8Array(n);
  let possessionKnown = false;
  if (Array.isArray(f.possession) && f.possession.some((v) => v === 0 || v === 1)) {
    let last = 0;
    for (let t = 0; t < n; t++) {
      const v = f.possession[t];
      if (v === 0 || v === 1) last = v;
      possession[t] = last;
    }
    possessionKnown = true;
  } else {
    const est = possessionFromBall(partial, n);
    possession = est.pos;
    possessionKnown = est.known;
  }

  return {
    id: `real-${f.date ?? ''}-${teams.home.name}-${teams.away.name}`,
    seed: 0,
    kind: 'imported',
    modality,
    length: L,
    width: W,
    date: f.date ?? new Date().toISOString().slice(0, 10),
    venue: f.venue ?? '',
    duration: n,
    halfTime: Math.min(n, Math.max(0, half)),
    teams: {
      home: { side: 'home', name: teams.home.name, short: teams.home.short ?? teams.home.name.slice(0, 3).toUpperCase() },
      away: { side: 'away', name: teams.away.name, short: teams.away.short ?? teams.away.name.slice(0, 3).toUpperCase() },
    },
    players,
    tracks,
    ballX,
    ballY,
    possession,
    possessionKnown,
    sources: { video: anyVideo, sensor: anySensor },
    events,
  };
}

const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const col = (a: Float32Array) => Array.from(a, r2);

/** Exporta uma partida (simulada ou importada) no formato de arquivo — serve de modelo. */
export function toMatchFile(match: Match): MatchFile {
  return {
    format: MATCH_FORMAT,
    version: MATCH_VERSION,
    date: match.date,
    venue: match.venue,
    modality: match.modality,
    length: match.length,
    width: match.width,
    duration: match.duration,
    half_time: match.halfTime,
    teams: {
      home: { name: match.teams.home.name, short: match.teams.home.short },
      away: { name: match.teams.away.name, short: match.teams.away.short },
    },
    players: match.players.map((p) => {
      const tr = match.tracks[p.id];
      return {
        id: p.id,
        name: p.name,
        number: p.number,
        team: p.team,
        role: p.role,
        hr_max: p.hrMax,
        hr_rest: p.hrRest,
        ...(tr.hasVideo ? { video: { x: col(tr.videoX), y: col(tr.videoY) } } : {}),
        ...(tr.hasSensor
          ? {
              sensor: {
                x: col(tr.gpsX),
                y: col(tr.gpsY),
                speed: col(tr.gpsSpeed),
                accel: col(tr.accel),
                ...(tr.hasHr ? { hr: Array.from(tr.hr, (v) => Math.round(v)) } : {}),
              },
            }
          : {}),
      };
    }),
    ball: { x: col(match.ballX), y: col(match.ballY) },
    ...(match.possessionKnown ? { possession: Array.from(match.possession, (v) => (v ? 1 : 0) as 0 | 1) } : {}),
    events: match.events.map((e) => ({
      t: e.t,
      type: e.type,
      player_id: e.playerId,
      x: r2(e.x)!,
      y: r2(e.y)!,
      ...(e.toX !== undefined ? { to_x: r2(e.toX)!, to_y: r2(e.toY ?? e.y)! } : {}),
      ...(e.targetId ? { target_id: e.targetId } : {}),
      success: e.success,
      ...(e.xg !== undefined ? { xg: Math.round(e.xg * 1000) / 1000 } : {}),
      ...(e.goal ? { goal: true } : {}),
    })),
  };
}
