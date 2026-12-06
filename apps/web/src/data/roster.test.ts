import { describe, expect, it } from 'vitest';
import { exampleRoster } from './exampleRoster';
import { rosterToSimOptions } from './rosterContext';
import { parseRoster } from './rosterStore';
import { simulateMatch } from './simulator';

describe('elenco na partida', () => {
  it('substitui os atletas da casa e mantém a partida igual', () => {
    const roster = exampleRoster();
    const plain = simulateMatch(7);
    const withRoster = simulateMatch(7, rosterToSimOptions(roster));
    expect(withRoster.teams.home.name).toBe('Esporte Clube Exemplo');
    const home = withRoster.players.filter((p) => p.team === 'home');
    expect(home.map((p) => p.name)).toContain('Lucas Prado');
    // mesma seed → mesmos eventos e trajetórias
    expect(withRoster.events.length).toBe(plain.events.length);
    expect(withRoster.ballX[4000]).toBe(plain.ballX[4000]);
  });

  it('não gera ids repetidos quando o número real colide com um simulado', () => {
    const roster = exampleRoster();
    // só a vaga do goleiro com o atleta 9 (centroavante) → o centroavante simulado também seria 9
    const ata = roster.athletes.find((a) => a.number === 9)!;
    roster.lineup = roster.lineup.map((_, i) => (i === 0 ? ata.id : null));
    const m = simulateMatch(7, rosterToSimOptions(roster));
    const ids = m.players.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('desligado ou vazio não altera nada', () => {
    const roster = { ...exampleRoster(), useInMatch: false };
    expect(rosterToSimOptions(roster)).toEqual({});
  });

  it('importação rejeita arquivo inválido e limpa escalação órfã', () => {
    expect(() => parseRoster({ foo: 1 })).toThrow();
    const r = exampleRoster();
    r.lineup[0] = 'nao-existe';
    expect(parseRoster(JSON.parse(JSON.stringify(r))).lineup[0]).toBeNull();
  });
});
