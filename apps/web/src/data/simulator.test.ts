import { describe, expect, it } from 'vitest';
import { MODALITIES } from '../domain/modality';
import { simulateMatch } from './simulator';
import { computeMetrics } from './metrics';
import { videoCoverage } from './sources';

const match = simulateMatch(7);
const full = { from: 0, to: match.duration };

describe('simulador', () => {
  it('é determinístico pela seed', () => {
    const again = simulateMatch(7);
    expect(again.events.length).toBe(match.events.length);
    expect(again.tracks['home-9'].trueX[1234]).toBe(match.tracks['home-9'].trueX[1234]);
  });

  it('gera volumes físicos plausíveis para jogadores de linha', () => {
    const rows = match.players.map((p) => {
      const m = computeMetrics(match, p, 'fusion', full);
      return { id: p.id, role: p.role, km: +(m.distance / 1000).toFixed(2), vmax: +m.maxSpeedKmh.toFixed(1), sprints: m.sprints, hsr: Math.round(m.hsrDistance), acc: m.accels, hr: Math.round(m.physio!.hrAvg) };
    });
    console.table(rows);
    for (const r of rows.filter((r) => r.role !== 'GOL')) {
      expect(r.km).toBeGreaterThan(7.5);
      expect(r.km).toBeLessThan(13.5);
      expect(r.vmax).toBeGreaterThan(24);
      expect(r.vmax).toBeLessThan(36);
    }
  });

  it('gera eventos de jogo plausíveis', () => {
    const count = (type: string, team: string) =>
      match.events.filter((e) => e.type === type && e.team === team).length;
    const summary = ['home', 'away'].map((team) => ({
      team,
      passes: count('pass', team),
      shots: count('shot', team),
      goals: match.events.filter((e) => e.type === 'shot' && e.goal && e.team === team).length,
      tackles: count('tackle', team),
    }));
    console.table(summary);
    for (const s of summary) {
      expect(s.passes).toBeGreaterThan(250);
      expect(s.shots).toBeGreaterThan(3);
      expect(s.shots).toBeLessThan(30);
    }
  });

  it('fusão fica mais próxima da referência que o vídeo sozinho', () => {
    const p = match.players.find((pl) => pl.id === 'home-7')!;
    const real = match.tracks[p.id].trueSpeed.reduce((a, b) => a + b, 0);
    const video = computeMetrics(match, p, 'video', full).distance;
    const fusion = computeMetrics(match, p, 'fusion', full).distance;
    expect(Math.abs(fusion - real)).toBeLessThan(Math.abs(video - real));
    expect(videoCoverage(match, p.id)).toBeGreaterThan(0.8);
  });
});

describe.each([
  // [modalidade, km mín, km máx, finalizações mín/máx por time, passes mín]
  ['society', 3.2, 7, 4, 30, 150],
  ['futsal', 3.2, 6.2, 6, 45, 150],
] as const)('simulador — %s', (modality, kmMin, kmMax, shotsMin, shotsMax, passesMin) => {
  const m = simulateMatch(7, { modality });
  const all = { from: 0, to: m.duration };

  it('usa as dimensões, a duração e o nº de atletas da modalidade', () => {
    expect(m.modality).toBe(modality);
    expect(m.players.filter((p) => p.team === 'home')).toHaveLength(MODALITIES[modality].players);
    expect(m.players.filter((p) => p.team === 'away')).toHaveLength(MODALITIES[modality].players);
    expect(m.length).toBe(MODALITIES[modality].length);
    for (const p of m.players) {
      const tr = m.tracks[p.id];
      expect(Math.max(...tr.trueX)).toBeLessThanOrEqual(m.length);
      expect(Math.min(...tr.trueY)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...tr.trueY)).toBeLessThanOrEqual(m.width);
    }
  });

  it('gera volumes físicos plausíveis', () => {
    const rows = m.players.map((p) => {
      const x = computeMetrics(m, p, 'fusion', all);
      return { id: p.id, role: p.role, km: +(x.distance / 1000).toFixed(2), vmax: +x.maxSpeedKmh.toFixed(1), sprints: x.sprints, acc: x.accels, hr: Math.round(x.physio!.hrAvg) };
    });
    console.table(rows);
    for (const r of rows.filter((r) => r.role !== 'GOL')) {
      expect(r.km).toBeGreaterThan(kmMin);
      expect(r.km).toBeLessThan(kmMax);
      expect(r.vmax).toBeGreaterThan(20);
      expect(r.vmax).toBeLessThan(34);
    }
  });

  it('gera eventos plausíveis', () => {
    const summary = (['home', 'away'] as const).map((team) => ({
      team,
      passes: m.events.filter((e) => e.type === 'pass' && e.team === team).length,
      shots: m.events.filter((e) => e.type === 'shot' && e.team === team).length,
      goals: m.events.filter((e) => e.type === 'shot' && e.goal && e.team === team).length,
    }));
    console.table(summary);
    for (const s of summary) {
      expect(s.passes).toBeGreaterThan(passesMin);
      expect(s.shots).toBeGreaterThanOrEqual(shotsMin);
      expect(s.shots).toBeLessThanOrEqual(shotsMax);
      expect(s.goals).toBeLessThan(12);
    }
  });
});
