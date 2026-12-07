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
import { fakeRawData } from '../src/data/fakeRaw';

const [outDir = 'raw', modality = 'campo'] = process.argv.slice(2).filter((a) => a !== '--');
const { tracking, sensors, config, answer } = fakeRawData(modality as Modality);
mkdirSync(outDir, { recursive: true });

writeFileSync(join(outDir, 'tracking.json'), JSON.stringify(tracking));
for (const s of sensors) writeFileSync(join(outDir, `sensor-${s.player_id}.json`), JSON.stringify(s));
writeFileSync(join(outDir, 'partida.json'), JSON.stringify(config, null, 2));
writeFileSync(join(outDir, 'gabarito.json'), JSON.stringify(answer, null, 1));
console.log(`${tracking.tracks.length} trajetórias de vídeo, ${sensors.length} sensores → ${outDir}`);
