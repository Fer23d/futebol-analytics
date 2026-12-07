/**
 * Dados BRUTOS de exemplo (como sairiam do vídeo e dos coletes) gerados a partir de uma partida
 * simulada. Usado por scripts/fake-raw-data.ts (teste do services/merge de ponta a ponta) e pelo
 * exemplo da tela "Identificar atletas".
 *
 * Câmera fixa: no 2º tempo a casa ataca para a esquerda (o campo "gira" na imagem). A oclusão do
 * vídeo e a troca de lado quebram as trajetórias (o rastreador dá um id novo). Só a casa usa colete.
 */
import type { Modality } from '../domain/modality';
import { simulateMatch } from './simulator';

export interface RawSample {
  t: number;
  x: number;
  y: number;
}
export interface RawTrack {
  track_id: number;
  team_cluster: number;
  samples: RawSample[];
}

export function fakeRawData(modality: Modality, seed = 7) {
  const m = simulateMatch(seed, { modality });
  const cam = (t: number, x: number, y: number) => (t >= m.halfTime ? [m.length - x, m.width - y] : [x, y]);

  let nextId = 1;
  const tracks: RawTrack[] = [];
  /** gabarito: qual atleta é cada track (o que se preencheria em video.assign) */
  const answer: Record<number, string> = {};
  for (const p of m.players) {
    const tr = m.tracks[p.id];
    let cur: RawSample[] = [];
    const flush = () => {
      if (cur.length >= 2) {
        answer[nextId] = p.id;
        tracks.push({ track_id: nextId++, team_cluster: p.team === 'home' ? 0 : 1, samples: cur });
      }
      cur = [];
    };
    for (let t = 0; t < m.duration; t++) {
      if (Number.isNaN(tr.videoX[t]) || t === m.halfTime) {
        flush();
        if (Number.isNaN(tr.videoX[t])) continue;
      }
      const [x, y] = cam(t, tr.videoX[t], tr.videoY[t]);
      cur.push({ t, x: +x.toFixed(2), y: +y.toFixed(2) });
    }
    flush();
  }
  const ball = Array.from({ length: m.duration }, (_, t) => {
    const [x, y] = cam(t, m.ballX[t], m.ballY[t]);
    return { t, x: +x.toFixed(2), y: +y.toFixed(2) };
  });
  const tracking = { source: 'video', sample_hz: 1, tracks, ball };

  const sensors = m.players
    .filter((pl) => pl.team === 'home')
    .map((p) => {
      const tr = m.tracks[p.id];
      const samples = Array.from({ length: m.duration }, (_, t) => {
        const [x, y] = cam(t, tr.gpsX[t], tr.gpsY[t]);
        return { t, x: +x.toFixed(2), y: +y.toFixed(2), speed: +tr.gpsSpeed[t].toFixed(3), accel: +tr.accel[t].toFixed(3), hr: Math.round(tr.hr[t]) };
      });
      return { source: 'sensor', sample_hz: 1, player_id: p.id, samples };
    });

  const config = {
    date: m.date,
    venue: m.venue,
    modality: m.modality,
    length: m.length,
    width: m.width,
    duration: m.duration,
    half_time: m.halfTime,
    home_attacks_first_half: 'right',
    teams: { home: { name: m.teams.home.name, short: m.teams.home.short }, away: { name: m.teams.away.name, short: m.teams.away.short } },
    players: m.players.map((p) => ({ id: p.id, name: p.name, number: p.number, team: p.team, role: p.role, hr_max: p.hrMax, hr_rest: p.hrRest })),
    video: { assign: {} as Record<string, string> },
  };

  return { tracking, sensors, config, answer };
}
