import { describe, expect, it } from 'vitest';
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
