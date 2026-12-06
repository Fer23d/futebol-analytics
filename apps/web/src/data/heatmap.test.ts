import { describe, expect, it } from 'vitest';
import { heatDensity, zoneSummary } from './metrics';
import { simulateMatch } from './simulator';

const sum = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0);

describe('mapa de calor', () => {
  for (const modality of ['campo', 'futsal'] as const) {
    const m = simulateMatch(7, { modality });
    const range = { from: 0, to: m.duration };

    it(`${modality}: densidade suavizada soma 100% do tempo`, () => {
      const d = heatDensity(m, 'home-9', 'fusion', range);
      expect(sum(d.values)).toBeCloseTo(1, 6);
      expect(d.max).toBeGreaterThan(0);
      expect(d.rows).toBe(Math.round((d.cols * m.width) / m.length));
    });

    it(`${modality}: zonas, terços e corredores somam 100%`, () => {
      const z = zoneSummary(m, 'home-4', 'fusion', range);
      expect(z.zones).toHaveLength(18);
      expect(sum(z.zones)).toBeCloseTo(1, 6);
      expect(sum(z.thirds)).toBeCloseTo(1, 6);
      expect(sum(z.corridors)).toBeCloseTo(1, 6);
    });
  }

  it('visitante é visto atacando para a direita (goleiro no terço defensivo)', () => {
    const m = simulateMatch(7);
    const range = { from: 0, to: m.duration };
    for (const id of ['home-1', 'away-1']) {
      const z = zoneSummary(m, id, 'fusion', range);
      expect(z.thirds[0]).toBeGreaterThan(0.9);
      expect(z.avgX).toBeLessThan(m.length / 4);
    }
  });

  it('atacante passa mais tempo no terço ofensivo que o zagueiro', () => {
    const m = simulateMatch(7);
    const range = { from: 0, to: m.duration };
    const ata = zoneSummary(m, 'home-9', 'fusion', range);
    const zag = zoneSummary(m, 'home-3', 'fusion', range);
    expect(ata.thirds[2]).toBeGreaterThan(zag.thirds[2]);
  });
});
