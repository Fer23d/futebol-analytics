/**
 * Camada de FUSÃO: transforma as leituras brutas de cada fonte em uma série única
 * (posição + velocidade) por atleta.
 *
 * - video:  posições do rastreamento; lacunas (oclusão) preenchidas por interpolação linear,
 *           velocidade derivada da posição suavizada. Sem FC/aceleração.
 * - sensor: posição GPS + velocidade Doppler + IMU + FC.
 * - fusion: média ponderada pelo inverso da variância de cada fonte (um filtro de Kalman
 *           simplificado). Onde o vídeo some, o sensor sustenta; onde os dois existem,
 *           o vídeo corrige o viés do GPS.
 */
import type { DataSource, Match, PlayerTrack } from '../domain/types';

export interface SourceSeries {
  x: Float32Array;
  y: Float32Array;
  /** m/s */
  speed: Float32Array;
  /** m/s² (longitudinal) */
  accel: Float32Array;
  /** 1 = dado observado diretamente; 0 = preenchido */
  observed: Uint8Array;
  /** a fonte mede FC/carga? */
  physio: boolean;
}

const VAR_VIDEO = 0.15 ** 2;
const VAR_GPS = 0.4 ** 2;

function interpolateGaps(src: Float32Array, observed: Uint8Array): Float32Array {
  const out = new Float32Array(src.length);
  const n = src.length;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (observed[i]) {
      if (last >= 0 && i - last > 1) {
        for (let k = last + 1; k < i; k++) {
          const f = (k - last) / (i - last);
          out[k] = src[last] + (src[i] - src[last]) * f;
        }
      } else if (last < 0) {
        for (let k = 0; k < i; k++) out[k] = src[i];
      }
      out[i] = src[i];
      last = i;
    }
  }
  for (let k = last + 1; k < n; k++) out[k] = last >= 0 ? src[last] : 0;
  return out;
}

function smooth3(a: Float32Array): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const p = a[Math.max(0, i - 1)];
    const n = a[Math.min(a.length - 1, i + 1)];
    out[i] = (p + a[i] * 2 + n) / 4;
  }
  return out;
}

function speedFromPositions(x: Float32Array, y: Float32Array): Float32Array {
  const n = x.length;
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 1, i + 1);
    s[i] = Math.hypot(x[b] - x[a], y[b] - y[a]) / Math.max(1, b - a);
  }
  return s;
}

function diff(s: Float32Array): Float32Array {
  const out = new Float32Array(s.length);
  for (let i = 1; i < s.length; i++) out[i] = s[i] - s[i - 1];
  return out;
}

function videoSeries(tr: PlayerTrack): SourceSeries {
  const n = tr.videoX.length;
  const observed = new Uint8Array(n);
  for (let i = 0; i < n; i++) observed[i] = Number.isNaN(tr.videoX[i]) ? 0 : 1;
  const x = smooth3(interpolateGaps(tr.videoX, observed));
  const y = smooth3(interpolateGaps(tr.videoY, observed));
  const speed = speedFromPositions(x, y);
  return { x, y, speed, accel: diff(speed), observed, physio: false };
}

function sensorSeries(tr: PlayerTrack): SourceSeries {
  const n = tr.gpsX.length;
  const observed = new Uint8Array(n);
  let complete = true;
  for (let i = 0; i < n; i++) {
    observed[i] = Number.isNaN(tr.gpsX[i]) ? 0 : 1;
    if (!observed[i]) complete = false;
  }
  if (complete) {
    return { x: tr.gpsX, y: tr.gpsY, speed: tr.gpsSpeed, accel: tr.accel, observed, physio: tr.hasHr };
  }
  // partida real: colete desligado/sem sinal em parte do jogo
  const x = interpolateGaps(tr.gpsX, observed);
  const y = interpolateGaps(tr.gpsY, observed);
  const derived = speedFromPositions(x, y);
  const speed = new Float32Array(n);
  for (let i = 0; i < n; i++) speed[i] = observed[i] && Number.isFinite(tr.gpsSpeed[i]) ? tr.gpsSpeed[i] : derived[i];
  return { x, y, speed, accel: tr.accel, observed, physio: tr.hasHr };
}

function fusionSeries(tr: PlayerTrack, video: SourceSeries, sensor: SourceSeries): SourceSeries {
  const n = sensor.x.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const speed = new Float32Array(n);
  const wv = 1 / VAR_VIDEO;
  const wg = 1 / VAR_GPS;
  for (let i = 0; i < n; i++) {
    if (video.observed[i] && !sensor.observed[i]) {
      x[i] = video.x[i];
      y[i] = video.y[i];
      speed[i] = video.speed[i];
    } else if (video.observed[i]) {
      x[i] = (tr.videoX[i] * wv + tr.gpsX[i] * wg) / (wv + wg);
      y[i] = (tr.videoY[i] * wv + tr.gpsY[i] * wg) / (wv + wg);
      speed[i] = 0.25 * video.speed[i] + 0.75 * sensor.speed[i];
    } else {
      x[i] = sensor.x[i];
      y[i] = sensor.y[i];
      speed[i] = sensor.speed[i];
    }
  }
  return { x, y, speed, accel: sensor.accel, observed: new Uint8Array(n).fill(1), physio: sensor.physio };
}

const cache = new WeakMap<Match, Map<string, SourceSeries>>();

export function getSeries(match: Match, playerId: string, source: DataSource): SourceSeries {
  let m = cache.get(match);
  if (!m) {
    m = new Map();
    cache.set(match, m);
  }
  const key = `${playerId}|${source}`;
  const hit = m.get(key);
  if (hit) return hit;
  const tr = match.tracks[playerId];
  let s: SourceSeries;
  // em partida real o atleta pode ter só uma das fontes: a outra cai na disponível
  const eff: DataSource = !tr.hasVideo && tr.hasSensor ? 'sensor' : !tr.hasSensor && tr.hasVideo ? 'video' : source;
  if (eff !== source) s = getSeries(match, playerId, eff);
  else if (source === 'video') s = videoSeries(tr);
  else if (source === 'sensor') s = sensorSeries(tr);
  else s = fusionSeries(tr, getSeries(match, playerId, 'video'), getSeries(match, playerId, 'sensor'));
  m.set(key, s);
  return s;
}

/** Percentual de tempo em que o vídeo enxergou o atleta. */
export function videoCoverage(match: Match, playerId: string, from = 0, to = match.duration): number {
  const v = getSeries(match, playerId, 'video');
  let seen = 0;
  for (let i = from; i < to; i++) seen += v.observed[i];
  return seen / Math.max(1, to - from);
}
