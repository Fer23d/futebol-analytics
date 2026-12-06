/**
 * Cálculo das estatísticas. Funções puras: (partida, atleta, fonte, intervalo) → métricas.
 * Limiares seguem o padrão usado por clubes/fornecedores de GPS:
 *   - HSR (corrida de alta velocidade): > 19,8 km/h
 *   - Sprint: > 25,2 km/h
 *   - Aceleração/desaceleração: |a| > 3 m/s²
 */
import type { DataSource, Match, MatchEvent, Player, TimeRange } from '../domain/types';
import { getSeries } from './sources';
import { PITCH_L } from './simulator';

export const HSR_MS = 19.8 / 3.6;
export const SPRINT_MS = 25.2 / 3.6;
export const ACCEL_MS2 = 3;

/** zonas de FC em % da FC máxima */
export const HR_ZONES = [
  { label: 'Z1', name: '< 60%', min: 0, max: 0.6 },
  { label: 'Z2', name: '60–70%', min: 0.6, max: 0.7 },
  { label: 'Z3', name: '70–80%', min: 0.7, max: 0.8 },
  { label: 'Z4', name: '80–90%', min: 0.8, max: 0.9 },
  { label: 'Z5', name: '> 90%', min: 0.9, max: Infinity },
] as const;

export interface PhysioMetrics {
  hrAvg: number;
  hrMax: number;
  /** segundos em cada zona */
  hrZones: number[];
  playerLoad: number;
}

export interface PlayerMetrics {
  minutes: number;
  distance: number;
  distPerMin: number;
  maxSpeedKmh: number;
  hsrDistance: number;
  sprintDistance: number;
  sprints: number;
  accels: number;
  decels: number;
  physio: PhysioMetrics | null;
  passes: number;
  passesOk: number;
  passPct: number;
  progressivePasses: number;
  shots: number;
  goals: number;
  xg: number;
  tackles: number;
  tacklesWon: number;
  interceptions: number;
}

export function eventsFor(match: Match, playerId: string, range: TimeRange): MatchEvent[] {
  return match.events.filter((e) => e.playerId === playerId && e.t >= range.from && e.t < range.to);
}

export function computeMetrics(
  match: Match,
  player: Player,
  source: DataSource,
  range: TimeRange,
): PlayerMetrics {
  const s = getSeries(match, player.id, source);
  const tr = match.tracks[player.id];
  let distance = 0;
  let hsr = 0;
  let sprintD = 0;
  let sprints = 0;
  let maxSpeed = 0;
  let accels = 0;
  let decels = 0;
  let inSprint = false;
  let inAcc = false;
  let inDec = false;
  let hrSum = 0;
  let hrMax = 0;
  let load = 0;
  const zones = [0, 0, 0, 0, 0];

  for (let t = range.from; t < range.to; t++) {
    const v = s.speed[t];
    distance += v;
    if (v > HSR_MS) hsr += v;
    if (v > SPRINT_MS) {
      sprintD += v;
      if (!inSprint) sprints++;
      inSprint = true;
    } else inSprint = false;
    if (v > maxSpeed) maxSpeed = v;

    const a = s.accel[t];
    if (a > ACCEL_MS2) {
      if (!inAcc) accels++;
      inAcc = true;
    } else inAcc = false;
    if (a < -ACCEL_MS2) {
      if (!inDec) decels++;
      inDec = true;
    } else inDec = false;

    if (s.physio) {
      const hr = tr.hr[t];
      hrSum += hr;
      if (hr > hrMax) hrMax = hr;
      const pct = hr / player.hrMax;
      const z = HR_ZONES.findIndex((zz) => pct >= zz.min && pct < zz.max);
      zones[z < 0 ? 4 : z]++;
      load += tr.load[t];
    }
  }

  const seconds = Math.max(1, range.to - range.from);
  const minutes = seconds / 60;
  const evs = eventsFor(match, player.id, range);
  const passes = evs.filter((e) => e.type === 'pass');
  const passesOk = passes.filter((e) => e.success).length;
  const dir = player.team === 'home' ? 1 : -1;
  const progressive = passes.filter((e) => e.success && ((e.toX ?? e.x) - e.x) * dir >= 10 * (match.length / PITCH_L)).length;
  const shots = evs.filter((e) => e.type === 'shot');
  const tackles = evs.filter((e) => e.type === 'tackle');

  return {
    minutes,
    distance,
    distPerMin: distance / minutes,
    maxSpeedKmh: maxSpeed * 3.6,
    hsrDistance: hsr,
    sprintDistance: sprintD,
    sprints,
    accels,
    decels,
    physio: s.physio
      ? { hrAvg: hrSum / seconds, hrMax, hrZones: zones, playerLoad: load }
      : null,
    passes: passes.length,
    passesOk,
    passPct: passes.length ? passesOk / passes.length : 0,
    progressivePasses: progressive,
    shots: shots.length,
    goals: shots.filter((e) => e.goal).length,
    xg: shots.reduce((a, e) => a + (e.xg ?? 0), 0),
    tackles: tackles.length,
    tacklesWon: tackles.filter((e) => e.success).length,
    interceptions: evs.filter((e) => e.type === 'interception').length,
  };
}

export interface MinutePoint {
  minute: number;
  /** metros no minuto */
  distance: number;
  avgKmh: number;
  maxKmh: number;
  hr: number | null;
}

/** Série agregada em blocos de `step` minutos. */
export function minuteSeries(
  match: Match,
  player: Player,
  source: DataSource,
  range: TimeRange,
  step = 1,
): MinutePoint[] {
  const s = getSeries(match, player.id, source);
  const tr = match.tracks[player.id];
  const out: MinutePoint[] = [];
  const block = step * 60;
  for (let start = range.from; start < range.to; start += block) {
    const end = Math.min(range.to, start + block);
    let d = 0;
    let mx = 0;
    let hr = 0;
    for (let t = start; t < end; t++) {
      d += s.speed[t];
      if (s.speed[t] > mx) mx = s.speed[t];
      hr += tr.hr[t];
    }
    const n = end - start;
    out.push({
      minute: Math.round(start / 60),
      distance: Math.round(d),
      avgKmh: +((d / n) * 3.6).toFixed(1),
      maxKmh: +(mx * 3.6).toFixed(1),
      hr: s.physio ? Math.round(hr / n) : null,
    });
  }
  return out;
}

export const HEAT_COLS = 21;
export const HEAT_ROWS = 14;

/** Mapa de calor: fração do tempo em cada célula da grade. */
export function heatGrid(match: Match, playerId: string, source: DataSource, range: TimeRange): number[] {
  const s = getSeries(match, playerId, source);
  const g = new Array(HEAT_COLS * HEAT_ROWS).fill(0);
  const n = Math.max(1, range.to - range.from);
  for (let t = range.from; t < range.to; t++) {
    const c = Math.min(HEAT_COLS - 1, Math.max(0, Math.floor((s.x[t] / match.length) * HEAT_COLS)));
    const r = Math.min(HEAT_ROWS - 1, Math.max(0, Math.floor((s.y[t] / match.width) * HEAT_ROWS)));
    g[r * HEAT_COLS + c]++;
  }
  return g.map((v) => v / n);
}

/** Posição média (para o "mapa de posicionamento" da equipe). */
export function averagePosition(match: Match, playerId: string, source: DataSource, range: TimeRange) {
  const s = getSeries(match, playerId, source);
  let x = 0;
  let y = 0;
  for (let t = range.from; t < range.to; t++) {
    x += s.x[t];
    y += s.y[t];
  }
  const n = Math.max(1, range.to - range.from);
  return { x: x / n, y: y / n };
}

export function scoreAt(match: Match, t: number) {
  const score = { home: 0, away: 0 };
  for (const e of match.events) {
    if (e.t > t) break;
    if (e.type === 'shot' && e.goal) score[e.team]++;
  }
  return score;
}

export function formatClock(t: number) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const fmt = {
  km: (m: number) => `${(m / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km`,
  m: (m: number) => `${Math.round(m).toLocaleString('pt-BR')} m`,
  pct: (v: number) => `${Math.round(v * 100)}%`,
  dec: (v: number, d = 1) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }),
};
