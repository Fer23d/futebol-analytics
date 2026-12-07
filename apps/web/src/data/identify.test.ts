import { describe, expect, it } from 'vitest';
import { fakeRawData } from './fakeRaw';
import {
  IGNORE,
  IdentifyError,
  buildGroups,
  candidates,
  classifyFile,
  configWithAssign,
  gameClock,
  groupValue,
  inferClusterSides,
  parseConfig,
  parsePendingCsv,
  parseTracking,
  positionAt,
  setGroup,
  stitch,
} from './identify';

const raw = fakeRawData('futsal');
const tracks = parseTracking(raw.tracking);
const config = parseConfig(JSON.parse(JSON.stringify(raw.config)));

describe('identificação de atletas do vídeo', () => {
  it('reconhece cada arquivo pelo conteúdo', () => {
    expect(classifyFile(JSON.stringify(raw.tracking))).toBe('tracking');
    expect(classifyFile(JSON.stringify(raw.config))).toBe('config');
    expect(classifyFile('﻿trajetoria;time_provavel;inicio_s\n')).toBe('pending');
    expect(classifyFile(JSON.stringify({ format: 'futebol-analytics/partida', players: [], teams: {} }))).toBe('unknown');
    expect(classifyFile('{ quebrado')).toBe('unknown');
  });

  it('lê o relatório de pendentes do build_match.py', () => {
    const rows = parsePendingCsv('trajetoria;time_provavel;inicio_s;fim_s;duracao_s;x_medio;y_medio;track_ids\r\nc3;away;0;1081;1081;27.2;7.1;82 83 84\r\nc9;cor 1;5;9;4;1;1;7\r\n');
    expect(rows).toEqual([
      { chain: 'c3', side: 'away', trackIds: [82, 83, 84] },
      { chain: 'c9', side: undefined, trackIds: [7] },
    ]);
    expect(() => parsePendingCsv('a;b\n')).toThrow(IdentifyError);
  });

  it('a costura junta pedaços e quase nunca mistura atletas (confere com o gabarito)', () => {
    const chains = stitch(tracks, config.halfTime);
    expect(chains.length).toBeLessThan(tracks.length * 0.7);
    // atletas colados no futsal às vezes se misturam: por isso a tela deixa separar os pedaços
    const mixed = chains.filter((c) => new Set(c.map((t) => raw.answer[t.id])).size > 1);
    expect(mixed.length / chains.length).toBeLessThan(0.08);
    // nunca atravessa o intervalo
    for (const c of chains) {
      const firstHalf = c.some((t) => t.end < config.halfTime!);
      const secondHalf = c.some((t) => t.start >= config.halfTime!);
      expect(firstHalf && secondHalf).toBe(false);
    }
  });

  it('com o relatório, só mostra o que o script deixou pendente e tira o que já está em video.assign', () => {
    const away = tracks.filter((t) => t.cluster === 1);
    const pending = [
      { chain: 'c1', side: 'away' as const, trackIds: [away[0].id, away[1].id] },
      { chain: 'c2', side: 'away' as const, trackIds: [away[2].id] },
    ];
    const cfg = { ...config, assign: { [String(away[2].id)]: IGNORE } };
    const groups = buildGroups(tracks, cfg, pending);
    expect(groups.map((g) => g.id)).toEqual(['c1']);
    expect(groups[0].t).toEqual([...away[0].t, ...away[1].t].sort((a, b) => a - b));
  });

  it('sem relatório, agrupa todas as trajetórias livres, as mais longas primeiro', () => {
    const groups = buildGroups(tracks, config, null);
    expect(groups.flatMap((g) => g.trackIds).sort((a, b) => a - b)).toEqual(tracks.map((t) => t.id).sort((a, b) => a - b));
    for (let i = 1; i < groups.length; i++) expect(groups[i - 1].end - groups[i - 1].start).toBeGreaterThanOrEqual(groups[i].end - groups[i].start);
  });

  it('sugere o time provável e marca quem já está ocupado no mesmo horário', () => {
    const groups = buildGroups(tracks, { ...config, clusterSide: { 0: 'home', 1: 'away' } }, null);
    const g = groups.find((x) => x.side === 'away')!;
    const truth = raw.answer[g.trackIds[0]];
    // outra trajetória do mesmo atleta, no mesmo horário, já atribuída a ele por engano
    const other = tracks.find((t) => !g.trackIds.includes(t.id) && t.start <= g.end && g.start <= t.end && t.cluster === 1)!;
    const assign = { [String(other.id)]: truth };
    const list = candidates(g, config, tracks, assign);
    expect(list[0].player.team).toBe('away');
    expect(list.filter((c) => c.sameSide).every((c) => c.player.team === 'away')).toBe(true);
    expect(list.find((c) => c.player.id === truth)!.conflict).toBe(true);
    const firstConflict = list.findIndex((c) => c.conflict);
    expect(list.slice(0, firstConflict).every((c) => c.sameSide && !c.conflict)).toBe(true);
  });

  it('atribui o grupo inteiro e devolve a configuração com o resto intacto', () => {
    const g = buildGroups(tracks, config, null)[0];
    let assign = setGroup({}, g, 'away-9');
    expect(groupValue(g, assign)).toBe('away-9');
    if (g.trackIds.length > 1) {
      expect(groupValue(g, { [String(g.trackIds[0])]: 'x' })).toBe('misto');
    }
    assign = setGroup(assign, g, null);
    expect(groupValue(g, assign)).toBeUndefined();

    const cfg = parseConfig({ ...raw.config, sensor_offsets: { 'home-1': 2 }, video: { team_cluster: { 0: 'home' }, assign: { 5: 'home-1' } } });
    const out = JSON.parse(configWithAssign(cfg, { ...cfg.assign, 12: IGNORE, 3: 'away-9' }));
    expect(Object.keys(out.video.assign)).toEqual(['3', '5', '12']);
    expect(out.video.team_cluster).toEqual({ 0: 'home' });
    expect(out.sensor_offsets).toEqual({ 'home-1': 2 });
    expect(out.players).toHaveLength(raw.config.players.length);
  });

  it('deduz o time de cada cor de uniforme', () => {
    const away = tracks.find((t) => t.cluster === 1)!;
    expect(inferClusterSides(tracks, config, [{ chain: 'c1', side: 'away', trackIds: [away.id] }])).toEqual({ 0: 'home', 1: 'away' });
    expect(inferClusterSides(tracks, { ...config, clusterSide: { 0: 'away' } }, null)).toEqual({ 0: 'away', 1: 'home' });
    expect(inferClusterSides(tracks, config, null)).toEqual({});
  });

  it('posição no tempo e relógio de jogo', () => {
    const s = { t: [10, 11, 13, 20], x: [0, 1, 3, 10], y: [0, 0, 0, 0] };
    expect(positionAt(s, 12)).toEqual([2, 0]);
    expect(positionAt(s, 15)).toBeNull(); // buraco de 7 s
    expect(positionAt(s, 9)).toBeNull();
    expect(gameClock(754, 1200)).toBe('1º T 12:34');
    expect(gameClock(1265, 1200)).toBe('2º T 01:05');
  });

  it('mensagens claras para arquivos errados', () => {
    expect(() => parseTracking({})).toThrow(/tracks/);
    expect(() => parseConfig({ teams: { home: {}, away: {} } })).toThrow(/players/);
    expect(() => parseConfig({ ...raw.config, players: [{ id: 'x', team: 'casa' }] })).toThrow(/atleta 1/);
  });
});
