/**
 * Elenco salvo no navegador (localStorage).
 *
 * O site é estático (GitHub Pages): não há servidor, então os cadastros ficam só neste
 * navegador/computador. Para levar para outro lugar: Exportar/Importar JSON.
 * Quando houver backend, este módulo vira chamadas à API — a interface de uso não muda.
 */
import { useCallback, useEffect, useState } from 'react';
import type { AthleteProfile, RosterData } from '../domain/profile';
import { LINEUP_SLOTS } from './simulator';

const KEY = 'futebol-analytics.roster.v1';

export function emptyRoster(): RosterData {
  return {
    version: 1,
    team: { name: 'Meu Time', short: 'MEU' },
    athletes: [],
    lineup: LINEUP_SLOTS.map(() => null),
    useInMatch: false,
  };
}

export function parseRoster(raw: unknown): RosterData {
  const r = raw as Partial<RosterData>;
  if (!r || r.version !== 1 || !Array.isArray(r.athletes) || !r.team) {
    throw new Error('Arquivo não é um elenco válido do Futebol Analytics');
  }
  const ids = new Set(r.athletes.map((a) => a.id));
  const lineup = LINEUP_SLOTS.map((_, i) => {
    const id = r.lineup?.[i] ?? null;
    return id && ids.has(id) ? id : null;
  });
  return { version: 1, team: r.team, athletes: r.athletes, lineup, useInMatch: !!r.useInMatch };
}

function load(): RosterData {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseRoster(JSON.parse(raw)) : emptyRoster();
  } catch {
    return emptyRoster();
  }
}

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface RosterStore {
  roster: RosterData;
  setTeam: (team: RosterData['team']) => void;
  upsertAthlete: (a: AthleteProfile) => void;
  removeAthlete: (id: string) => void;
  setSlot: (slot: number, athleteId: string | null) => void;
  autoLineup: () => void;
  setUseInMatch: (v: boolean) => void;
  replace: (r: RosterData) => void;
}

export function useRosterStore(): RosterStore {
  const [roster, setRoster] = useState<RosterData>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(roster));
  }, [roster]);

  const setTeam = useCallback((team: RosterData['team']) => setRoster((r) => ({ ...r, team })), []);

  const upsertAthlete = useCallback(
    (a: AthleteProfile) =>
      setRoster((r) => {
        const exists = r.athletes.some((x) => x.id === a.id);
        return { ...r, athletes: exists ? r.athletes.map((x) => (x.id === a.id ? a : x)) : [...r.athletes, a] };
      }),
    [],
  );

  const removeAthlete = useCallback(
    (id: string) =>
      setRoster((r) => ({
        ...r,
        athletes: r.athletes.filter((x) => x.id !== id),
        lineup: r.lineup.map((x) => (x === id ? null : x)),
      })),
    [],
  );

  const setSlot = useCallback(
    (slot: number, athleteId: string | null) =>
      setRoster((r) => ({
        ...r,
        // um atleta só ocupa uma vaga
        lineup: r.lineup.map((x, i) => (i === slot ? athleteId : x === athleteId ? null : x)),
      })),
    [],
  );

  /** Preenche vagas livres com atletas da mesma posição ainda não escalados. */
  const autoLineup = useCallback(
    () =>
      setRoster((r) => {
        const lineup = [...r.lineup];
        const used = new Set(lineup.filter(Boolean));
        LINEUP_SLOTS.forEach((slot, i) => {
          if (lineup[i]) return;
          const pick = r.athletes.find((a) => a.role === slot.role && !used.has(a.id));
          if (pick) {
            lineup[i] = pick.id;
            used.add(pick.id);
          }
        });
        return { ...r, lineup };
      }),
    [],
  );

  const setUseInMatch = useCallback((v: boolean) => setRoster((r) => ({ ...r, useInMatch: v })), []);
  const replace = useCallback((r: RosterData) => setRoster(r), []);

  return { roster, setTeam, upsertAthlete, removeAthlete, setSlot, autoLineup, setUseInMatch, replace };
}
