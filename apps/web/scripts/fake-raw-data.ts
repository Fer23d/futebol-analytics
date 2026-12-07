/**
 * Gera dados BRUTOS de exemplo (como sairiam do vídeo e dos coletes) a partir de uma partida
 * simulada, para testar services/merge/build_match.py de ponta a ponta.
 *
 *   npx vite-node scripts/fake-raw-data.ts -- <pasta-de-saida> [campo|society|futsal]
 *
 * Saída: tracking.json (vídeo, trajetórias quebradas sem identidade, câmera fixa — os times trocam
 * de lado no intervalo), sensor-<id>.json (só o time da casa usa colete), partida.json (configuração)
 * e gabarito.json (track_id → atleta, para simular a identificação manual em video.assign).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Modality } from '../src/domain/modality';
import { simulateMatch } from '../src/data/simulator';

const [outDir = 'raw', modality = 'campo'] = process.argv.slice(2).filter((a) => a !== '--');
const m = simulateMatch(7, { modality: modality as Modality });
mkdirSync(outDir, { recursive: true });

// câmera fixa: no 2º tempo a casa ataca para a esquerda (o campo "gira" na imagem)
const cam = (t: number, x: number, y: number) => (t >= m.halfTime ? [m.length - x, m.width - y] : [x, y]);

let nextId = 1;
const tracks = [];
/** gabarito: qual atleta é cada track (o que você preencheria em video.assign) */
const answer: Record<number, string> = {};
for (const p of m.players) {
  const tr = m.tracks[p.id];
  let cur: { t: number; x: number; y: number }[] = [];
  const flush = () => {
    if (cur.length >= 2) {
      answer[nextId] = p.id;
      tracks.push({ track_id: nextId++, team_cluster: p.team === 'home' ? 0 : 1, samples: cur });
    }
    cur = [];
  };
  for (let t = 0; t < m.duration; t++) {
    // oclusão do vídeo e troca de lado quebram a trajetória: o rastreador dá um id novo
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
writeFileSync(join(outDir, 'tracking.json'), JSON.stringify({ source: 'video', sample_hz: 1, tracks, ball }));

for (const p of m.players.filter((pl) => pl.team === 'home')) {
  const tr = m.tracks[p.id];
  const samples = Array.from({ length: m.duration }, (_, t) => {
    const [x, y] = cam(t, tr.gpsX[t], tr.gpsY[t]);
    return { t, x: +x.toFixed(2), y: +y.toFixed(2), speed: +tr.gpsSpeed[t].toFixed(3), accel: +tr.accel[t].toFixed(3), hr: Math.round(tr.hr[t]) };
  });
  writeFileSync(join(outDir, `sensor-${p.id}.json`), JSON.stringify({ source: 'sensor', sample_hz: 1, player_id: p.id, samples }));
}

writeFileSync(
  join(outDir, 'partida.json'),
  JSON.stringify(
    {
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
      video: { assign: {} },
    },
    null,
    2,
  ),
);
writeFileSync(join(outDir, 'gabarito.json'), JSON.stringify(answer, null, 1));
console.log(`${tracks.length} trajetórias de vídeo, ${m.players.filter((p) => p.team === 'home').length} sensores → ${outDir}`);
