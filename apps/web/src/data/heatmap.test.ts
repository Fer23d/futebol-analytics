import { describe, expect, it } from 'vitest';
import { contourPath, coreArea, heatDensity, heatVsRole, zoneSummary } from './metrics';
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

describe('mapa de calor — fases, área de atuação e comparação', () => {
  const m = simulateMatch(7);
  const range = { from: 0, to: m.duration };

  it('posse por segundo: com bola + sem bola = jogo todo', () => {
    expect(m.possession).toHaveLength(m.duration);
    const all = zoneSummary(m, 'home-9', 'fusion', range, 'all').seconds;
    const att = zoneSummary(m, 'home-9', 'fusion', range, 'attack').seconds;
    const def = zoneSummary(m, 'home-9', 'fusion', range, 'defense').seconds;
    expect(att + def).toBe(all);
    expect(att).toBeGreaterThan(0);
    expect(def).toBeGreaterThan(0);
  });

  it('com a bola o atacante joga mais à frente do que sem a bola', () => {
    const att = zoneSummary(m, 'home-9', 'fusion', range, 'attack');
    const def = zoneSummary(m, 'home-9', 'fusion', range, 'defense');
    expect(att.avgX).toBeGreaterThan(def.avgX);
  });

  it('área de 50% é menor que a de 80% e o contorno é desenhado', () => {
    const d = heatDensity(m, 'home-7', 'fusion', range);
    const a50 = coreArea(d, m, 0.5);
    const a80 = coreArea(d, m, 0.8);
    expect(a50.areaM2).toBeGreaterThan(0);
    expect(a50.areaM2).toBeLessThan(a80.areaM2);
    expect(a80.fieldShare).toBeLessThan(1);
    expect(contourPath(d, m, a50.level)).toMatch(/^M/);
  });

  it('diferença vs. posição soma zero e compara com os pares', () => {
    const r = heatVsRole(m, 'home-3', 'fusion', range);
    expect(r.peers).toBeGreaterThan(0);
    expect(sum(r.diff!)).toBeCloseTo(0, 6);
    expect(r.maxAbs).toBeGreaterThan(0);
  });
});
