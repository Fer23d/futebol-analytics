import { describe, expect, it } from 'vitest';
import { MatchFileError, parseMatchFile, toMatchFile, type MatchFile } from './matchFile';
import { computeMetrics, zoneSummary } from './metrics';
import { simulateMatch } from './simulator';

const sim = simulateMatch(7, { modality: 'futsal' });
const full = { from: 0, to: sim.duration };
/** ida e volta pelo JSON, como um arquivo real */
const roundTrip = (f: MatchFile) => parseMatchFile(JSON.parse(JSON.stringify(f)));

describe('arquivo de partida', () => {
  it('exporta e importa de volta com as mesmas estatísticas', () => {
    const m = roundTrip(toMatchFile(sim));
    expect(m.kind).toBe('imported');
    expect(m.modality).toBe('futsal');
    expect(m.duration).toBe(sim.duration);
    expect(m.players).toHaveLength(sim.players.length);
    expect(m.events).toHaveLength(sim.events.length);
    expect(m.possessionKnown).toBe(true);
    for (const p of sim.players.slice(0, 4)) {
      for (const src of ['video', 'sensor', 'fusion'] as const) {
        const a = computeMetrics(sim, p, src, full);
        const b = computeMetrics(m, m.players.find((x) => x.id === p.id)!, src, full);
        expect(Math.abs(a.distance - b.distance) / a.distance).toBeLessThan(0.01);
        expect(b.passes).toBe(a.passes);
      }
    }
  });

  it('aceita atleta só com vídeo (sem FC) e atleta só com sensor', () => {
    const f = toMatchFile(sim);
    delete f.players[1].sensor; // só vídeo
    delete f.players[2].video; // só sensor
    delete f.possession;
    const m = roundTrip(f);
    const onlyVideo = m.players[1];
    const onlySensor = m.players[2];
    const v = computeMetrics(m, onlyVideo, 'fusion', full);
    expect(v.distance).toBeGreaterThan(1000);
    expect(v.physio).toBeNull();
    const s = computeMetrics(m, onlySensor, 'video', full);
    expect(s.distance).toBeGreaterThan(1000);
    expect(s.physio).not.toBeNull();
    // posse estimada pela bola
    expect(m.possessionKnown).toBe(true);
    expect(zoneSummary(m, onlyVideo.id, 'fusion', full, 'attack').seconds).toBeGreaterThan(0);
  });

  it('partida só de vídeo, sem bola: funciona e marca a posse como desconhecida', () => {
    const f = toMatchFile(sim);
    for (const p of f.players) delete p.sensor;
    delete f.ball;
    delete f.possession;
    f.events = [];
    const m = roundTrip(f);
    expect(m.sources).toEqual({ video: true, sensor: false });
    expect(m.possessionKnown).toBe(false);
    expect(computeMetrics(m, m.players[3], 'sensor', full).distance).toBeGreaterThan(1000);
  });

  it('lacunas (null) do vídeo viram oclusão', () => {
    const f = toMatchFile(sim);
    const vx = f.players[3].video!.x;
    for (let t = 100; t < 160; t++) vx[t] = null;
    const m = roundTrip(f);
    expect(Number.isNaN(m.tracks[m.players[3].id].videoX[120])).toBe(true);
  });

  it.each([
    [{}, /Formato não reconhecido/],
    [{ format: 'futebol-analytics/partida', version: 1, modality: 'basquete', teams: {}, players: [] }, /modality/],
    [{ format: 'futebol-analytics/partida', version: 1, modality: 'campo', teams: { home: { name: 'A' }, away: { name: 'B' } }, players: [] }, /atletas/],
    [{ format: 'futebol-analytics/partida', version: 9, modality: 'campo' }, /Versão 9/],
  ])('rejeita arquivo inválido com mensagem clara (%#)', (raw, msg) => {
    expect(() => parseMatchFile(raw)).toThrow(MatchFileError);
    expect(() => parseMatchFile(raw)).toThrow(msg);
  });

  it('rejeita atleta sem nenhum dado', () => {
    const f = toMatchFile(sim);
    delete f.players[0].video;
    delete f.players[0].sensor;
    expect(() => roundTrip(f)).toThrow(/não tem dados de vídeo nem de sensor/);
  });
});
