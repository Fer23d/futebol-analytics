import { useMemo } from 'react';
import type { Player } from '../domain/types';
import { useApp } from '../state';
import { computeMetrics, type PlayerMetrics } from './metrics';

export interface Row {
  player: Player;
  m: PlayerMetrics;
}

/** Métricas de todos os atletas no período/fonte atuais (memoizado). */
export function useAllMetrics(): Row[] {
  const { match, source, range } = useApp();
  return useMemo(
    () => match.players.map((player) => ({ player, m: computeMetrics(match, player, source, range) })),
    [match, source, range],
  );
}

/** Média de um campo entre atletas da mesma função (para comparativos). */
export function roleAverage(rows: Row[], player: Player, pick: (m: PlayerMetrics) => number | undefined) {
  const peers = rows.filter((r) => r.player.role === player.role);
  const vals = peers.map((r) => pick(r.m)).filter((v): v is number => v !== undefined);
  return vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
}

export const RADAR_AXES: { key: string; label: string; get: (m: PlayerMetrics) => number; fmt: (v: number) => string }[] = [
  { key: 'dist', label: 'Distância/min', get: (m) => m.distPerMin, fmt: (v) => `${v.toFixed(0)} m/min` },
  { key: 'vmax', label: 'Vel. máxima', get: (m) => m.maxSpeedKmh, fmt: (v) => `${v.toFixed(1)} km/h` },
  { key: 'hsr', label: 'Alta intensidade', get: (m) => m.hsrDistance, fmt: (v) => `${Math.round(v)} m` },
  { key: 'spr', label: 'Sprints', get: (m) => m.sprints, fmt: (v) => `${v}` },
  { key: 'pass', label: 'Passes certos', get: (m) => m.passesOk, fmt: (v) => `${v}` },
  { key: 'prog', label: 'Passes progressivos', get: (m) => m.progressivePasses, fmt: (v) => `${v}` },
  { key: 'def', label: 'Ações defensivas', get: (m) => m.tacklesWon + m.interceptions, fmt: (v) => `${v}` },
  { key: 'xg', label: 'xG', get: (m) => m.xg, fmt: (v) => v.toFixed(2) },
];

/** Percentil (0–100) do atleta entre os jogadores de linha. */
export function percentile(rows: Row[], value: number, get: (m: PlayerMetrics) => number) {
  const vals = rows.filter((r) => r.player.role !== 'GOL').map((r) => get(r.m));
  const below = vals.filter((v) => v < value).length;
  const equal = vals.filter((v) => v === value).length;
  return Math.round(((below + equal / 2) / Math.max(1, vals.length)) * 100);
}
