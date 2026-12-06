import { describe, expect, it } from 'vitest';
import { MODALITIES, PRESETS, detectShape, inferRole, type Modality } from '../domain/modality';
import { exampleTeam } from './exampleTeams';
import { simulateMatch } from './simulator';
import { teamToSimOptions } from './teamContext';
import { migrateLegacy, newTeam, normalizeTeam, parseTeam } from './teamStore';

const modalities = Object.keys(MODALITIES) as Modality[];

describe('regras das modalidades', () => {
  it('quantidade de atletas segue a regra', () => {
    expect(MODALITIES.campo.players).toBe(11);
    expect(MODALITIES.society.players).toBe(7);
    expect(MODALITIES.futsal.players).toBe(5);
    expect(MODALITIES.futsal.benchMax).toBe(9);
  });

  it.each(modalities)('todo esquema pré-definido de %s tem o nº exato de atletas e goleiro na vaga 1', (m) => {
    for (const f of PRESETS[m]) {
      expect(f.slots).toHaveLength(MODALITIES[m].players);
      expect(f.slots[0].role).toBe('GOL');
      expect(f.slots.slice(1).every((s) => s.role !== 'GOL')).toBe(true);
      expect(f.slots.every((s) => MODALITIES[m].roles.includes(s.role))).toBe(true);
    }
  });

  it('o desenho lido das posições bate com o nome do esquema', () => {
    for (const m of modalities) {
      for (const f of PRESETS[m]) {
        // "4-0" é lido como uma linha só ("4")
        const expected = f.name.split(' ')[0].replace(/-0$/, '');
        expect(detectShape(f.slots), `${m} ${f.name}`).toBe(expected);
      }
    }
  });

  it('deduz a função pela região do campo', () => {
    expect(inferRole('campo', 0.2, 0.5, false)).toBe('ZAG');
    expect(inferRole('campo', 0.3, 0.05, false)).toBe('LAT');
    expect(inferRole('campo', 0.85, 0.5, false)).toBe('ATA');
    expect(inferRole('futsal', 0.85, 0.5, false)).toBe('PIV');
    expect(inferRole('futsal', 0.9, 0.5, true)).toBe('GOL');
  });
});

describe('time', () => {
  it('novo time nasce com vagas = atletas em campo', () => {
    for (const m of modalities) {
      const t = newTeam('X', 'X', m);
      expect(t.lineup).toHaveLength(MODALITIES[m].players);
    }
  });

  it('exemplo de cada modalidade sai com escalação completa e banco no limite', () => {
    for (const m of modalities) {
      const t = exampleTeam(m);
      expect(t.lineup.filter(Boolean)).toHaveLength(MODALITIES[m].players);
      expect(t.bench.length).toBeLessThanOrEqual(MODALITIES[m].benchMax);
    }
  });

  it('normalização corta banco acima do limite, remove titular do banco e ids órfãos', () => {
    const t = exampleTeam('futsal');
    const ids = t.athletes.map((a) => a.id);
    const broken = { ...t, bench: [...ids, 'fantasma'], lineup: [...t.lineup.slice(0, 4), 'fantasma'] };
    const n = normalizeTeam(broken);
    expect(n.lineup[4]).toBeNull();
    expect(n.bench.length).toBeLessThanOrEqual(9);
    expect(n.bench.some((id) => n.lineup.includes(id))).toBe(false);
  });

  it('migra o elenco único da versão anterior para um time de campo', () => {
    const t = exampleTeam('campo');
    const legacy = { version: 1, team: { name: 'Velho', short: 'VEL' }, athletes: t.athletes, lineup: t.lineup, useInMatch: true };
    const s = migrateLegacy(legacy)!;
    expect(s.teams[0].name).toBe('Velho');
    expect(s.teams[0].modality).toBe('campo');
    expect(s.teams[0].lineup).toEqual(t.lineup);
  });

  it('elenco antigo vazio não vira time', () => {
    expect(migrateLegacy({ version: 1, team: { name: 'Meu Time', short: 'MEU' }, athletes: [], lineup: [], useInMatch: false })).toBeNull();
  });

  it('importação rejeita arquivo inválido', () => {
    expect(() => parseTeam({ foo: 1 })).toThrow();
  });
});

describe('time na partida', () => {
  it('campo: usa atletas e o desenho da prancheta', () => {
    const t = exampleTeam('campo');
    const opts = teamToSimOptions(t);
    expect(opts.home?.slots).toHaveLength(11);
    const m = simulateMatch(7, opts);
    expect(m.teams.home.name).toBe('Esporte Clube Exemplo');
    expect(m.players.filter((p) => p.team === 'home').map((p) => p.name)).toContain('Lucas Prado');
    const ids = m.players.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(['futsal', 'society'] as const)('%s: usa atletas e prancheta numa partida da modalidade', (m) => {
    const t = { ...exampleTeam(m), useInMatch: true };
    const opts = teamToSimOptions(t);
    expect(opts.modality).toBe(m);
    const match = simulateMatch(7, opts);
    expect(match.modality).toBe(m);
    const home = match.players.filter((p) => p.team === 'home');
    expect(home).toHaveLength(MODALITIES[m].players);
    expect(home.map((p) => p.name)).toContain(t.athletes.find((a) => a.id === t.lineup[1])!.nickname || t.athletes.find((a) => a.id === t.lineup[1])!.name);
  });

  it('sem "usar na partida", a partida ainda segue a modalidade do time ativo', () => {
    expect(teamToSimOptions({ ...exampleTeam('futsal'), useInMatch: false })).toEqual({ modality: 'futsal' });
    expect(teamToSimOptions({ ...exampleTeam('campo'), useInMatch: false })).toEqual({});
  });

  it('um esquema diferente muda o posicionamento médio', () => {
    const t = exampleTeam('campo');
    const f352 = PRESETS.campo.find((f) => f.name === '3-5-2')!;
    const a = simulateMatch(7, teamToSimOptions(t));
    const b = simulateMatch(7, teamToSimOptions({ ...t, formation: f352 }));
    const meanY = (mm: typeof a, i: number) => {
      const id = mm.players.filter((p) => p.team === 'home')[i].id;
      const ys = mm.tracks[id].trueY;
      return ys.reduce((s, v) => s + v, 0) / ys.length;
    };
    // vaga 1 (lateral no 4-3-3 → zagueiro aberto no 3-5-2) muda de lugar
    expect(Math.abs(meanY(a, 1) - meanY(b, 1))).toBeGreaterThan(3);
  });
});

describe('esquemas incomuns', () => {
  it('simula mesmo sem atacante nem goleiro de função "GOL" fora da vaga 1', () => {
    const t = exampleTeam('campo');
    const slots = t.formation.slots.map((s) => (s.role === 'ATA' ? { ...s, x: 0.45, role: 'MEI' as const } : s));
    expect(() => simulateMatch(7, teamToSimOptions({ ...t, formation: { ...t.formation, slots } }))).not.toThrow();
  });

  it('esquema com nº de vagas de outra modalidade cai no esquema padrão sem quebrar', () => {
    const campo = teamToSimOptions(exampleTeam('campo'));
    for (const m of ['futsal', 'society'] as const) {
      const match = simulateMatch(7, { ...campo, modality: m });
      expect(match.players.filter((p) => p.team === 'home')).toHaveLength(MODALITIES[m].players);
    }
  });
});
