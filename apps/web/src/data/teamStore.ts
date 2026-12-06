/**
 * Times salvos no navegador (localStorage).
 *
 * O site é estático (GitHub Pages): não há servidor, então os cadastros ficam só neste
 * navegador. Para levar para outro lugar, use Exportar/Importar JSON. Quando houver backend,
 * este módulo vira chamadas à API e a interface de uso não muda.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  MODALITIES, cloneFormation, defaultFormation, inferRole,
  type Formation, type Modality,
} from '../domain/modality';
import type { AthleteProfile } from '../domain/profile';
import type { TeamData, TeamsState } from '../domain/team';
import type { Role } from '../domain/types';

const KEY = 'futebol-analytics.teams.v2';
const LEGACY_KEY = 'futebol-analytics.roster.v1';

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newTeam(name: string, short: string, modality: Modality): TeamData {
  const formation = cloneFormation(defaultFormation(modality), { id: newId(), preset: false });
  return {
    id: newId(),
    name,
    short,
    modality,
    athletes: [],
    formation,
    lineup: formation.slots.map(() => null),
    bench: [],
    customFormations: [],
    useInMatch: false,
    createdAt: new Date().toISOString(),
  };
}

/** Garante coerência: tamanho da escalação, ids que existem, banco sem titulares e no limite. */
export function normalizeTeam(t: TeamData): TeamData {
  const spec = MODALITIES[t.modality] ?? MODALITIES.campo;
  const formation = t.formation?.slots?.length === spec.players ? t.formation : cloneFormation(defaultFormation(spec.id), { id: newId(), preset: false });
  const ids = new Set(t.athletes.map((a) => a.id));
  const seen = new Set<string>();
  const lineup = formation.slots.map((_, i) => {
    const id = t.lineup?.[i] ?? null;
    if (!id || !ids.has(id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  const bench = (t.bench ?? []).filter((id) => ids.has(id) && !seen.has(id)).slice(0, spec.benchMax);
  return {
    ...t,
    modality: spec.id,
    formation,
    lineup,
    bench,
    customFormations: (t.customFormations ?? []).filter((f) => f.modality === spec.id && f.slots.length === spec.players),
    useInMatch: !!t.useInMatch,
  };
}

export function parseTeam(raw: unknown): TeamData {
  const t = raw as Partial<TeamData>;
  if (!t || typeof t.name !== 'string' || !Array.isArray(t.athletes) || !t.modality || !(t.modality in MODALITIES)) {
    throw new Error('Arquivo não é um time válido do Futebol Analytics');
  }
  return normalizeTeam({ ...newTeam(t.name, t.short ?? '', t.modality), ...t, id: t.id ?? newId() } as TeamData);
}

/** Migra o elenco único da versão anterior (sempre futebol de campo, 4-3-3). */
export function migrateLegacy(raw: unknown): TeamsState | null {
  const r = raw as { version?: number; team?: { name: string; short: string }; athletes?: AthleteProfile[]; lineup?: (string | null)[]; useInMatch?: boolean };
  // elenco antigo vazio (só abriu a página): nada para migrar
  if (!r || r.version !== 1 || !Array.isArray(r.athletes) || r.athletes.length === 0) return null;
  const team = newTeam(r.team?.name ?? 'Meu Time', r.team?.short ?? 'MEU', 'campo');
  const migrated = normalizeTeam({ ...team, athletes: r.athletes, lineup: r.lineup ?? [], useInMatch: !!r.useInMatch });
  return { version: 2, teams: [migrated], activeTeamId: migrated.id };
}

function load(): TeamsState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as TeamsState;
      if (s.version === 2 && Array.isArray(s.teams)) {
        const teams = s.teams.map(normalizeTeam);
        return { version: 2, teams, activeTeamId: teams.some((t) => t.id === s.activeTeamId) ? s.activeTeamId : teams[0]?.id ?? null };
      }
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const m = migrateLegacy(JSON.parse(legacy));
      if (m) return m;
    }
  } catch {
    /* dado corrompido: começa vazio */
  }
  return { version: 2, teams: [], activeTeamId: null };
}

export interface TeamStore {
  state: TeamsState;
  team: TeamData | null;
  createTeam: (name: string, short: string, modality: Modality) => void;
  updateTeam: (patch: Partial<Pick<TeamData, 'name' | 'short'>>) => void;
  changeModality: (m: Modality) => void;
  deleteTeam: (id: string) => void;
  setActive: (id: string) => void;
  addTeam: (t: TeamData) => void;
  upsertAthlete: (a: AthleteProfile) => void;
  removeAthlete: (id: string) => void;
  setSlot: (slot: number, athleteId: string | null) => void;
  swapSlots: (a: number, b: number) => void;
  moveSlot: (slot: number, x: number, y: number) => void;
  setSlotRole: (slot: number, role: Role) => void;
  applyFormation: (f: Formation) => void;
  saveFormation: (name: string) => Formation | null;
  deleteFormation: (id: string) => void;
  toggleBench: (athleteId: string) => void;
  autoLineup: () => void;
  setUseInMatch: (v: boolean) => void;
  /** apaga todos os times, atletas e esquemas gravados neste navegador */
  clearAll: () => void;
}

export function useTeamStore(): TeamStore {
  const [state, setState] = useState<TeamsState>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  const patchActive = useCallback((fn: (t: TeamData) => TeamData) => {
    setState((s) => ({ ...s, teams: s.teams.map((t) => (t.id === s.activeTeamId ? normalizeTeam(fn(t)) : t)) }));
  }, []);

  const team = state.teams.find((t) => t.id === state.activeTeamId) ?? null;

  const createTeam = useCallback((name: string, short: string, modality: Modality) => {
    const t = newTeam(name, short, modality);
    setState((s) => ({ ...s, teams: [...s.teams, t], activeTeamId: t.id }));
  }, []);

  const addTeam = useCallback((t: TeamData) => {
    const n = normalizeTeam({ ...t, id: newId() });
    setState((s) => ({ ...s, teams: [...s.teams, n], activeTeamId: n.id }));
  }, []);

  const updateTeam = useCallback((patch: Partial<Pick<TeamData, 'name' | 'short'>>) => patchActive((t) => ({ ...t, ...patch })), [patchActive]);

  const changeModality = useCallback(
    (m: Modality) =>
      patchActive((t) => {
        const formation = cloneFormation(defaultFormation(m), { id: newId(), preset: false });
        return { ...t, modality: m, formation, lineup: formation.slots.map(() => null), bench: [], customFormations: [] };
      }),
    [patchActive],
  );

  const deleteTeam = useCallback((id: string) => {
    setState((s) => {
      const teams = s.teams.filter((t) => t.id !== id);
      return { ...s, teams, activeTeamId: s.activeTeamId === id ? teams[0]?.id ?? null : s.activeTeamId };
    });
  }, []);

  const setActive = useCallback((id: string) => setState((s) => ({ ...s, activeTeamId: id })), []);

  const upsertAthlete = useCallback(
    (a: AthleteProfile) =>
      patchActive((t) => ({
        ...t,
        athletes: t.athletes.some((x) => x.id === a.id) ? t.athletes.map((x) => (x.id === a.id ? a : x)) : [...t.athletes, a],
      })),
    [patchActive],
  );

  const removeAthlete = useCallback(
    (id: string) =>
      patchActive((t) => ({
        ...t,
        athletes: t.athletes.filter((x) => x.id !== id),
        lineup: t.lineup.map((x) => (x === id ? null : x)),
        bench: t.bench.filter((x) => x !== id),
      })),
    [patchActive],
  );

  const setSlot = useCallback(
    (slot: number, athleteId: string | null) =>
      patchActive((t) => ({
        ...t,
        // um atleta só ocupa uma vaga e, titular, sai do banco
        lineup: t.lineup.map((x, i) => (i === slot ? athleteId : x === athleteId ? null : x)),
        bench: t.bench.filter((x) => x !== athleteId),
      })),
    [patchActive],
  );

  const swapSlots = useCallback(
    (a: number, b: number) =>
      patchActive((t) => {
        const lineup = [...t.lineup];
        [lineup[a], lineup[b]] = [lineup[b], lineup[a]];
        return { ...t, lineup };
      }),
    [patchActive],
  );

  const moveSlot = useCallback(
    (slot: number, x: number, y: number) =>
      patchActive((t) => {
        const slots = t.formation.slots.map((sl, i) =>
          i === slot ? { x, y, role: inferRole(t.modality, x, y, i === 0) } : sl,
        );
        return { ...t, formation: { ...t.formation, slots, preset: false } };
      }),
    [patchActive],
  );

  const setSlotRole = useCallback(
    (slot: number, role: Role) =>
      patchActive((t) => ({
        ...t,
        formation: { ...t.formation, slots: t.formation.slots.map((sl, i) => (i === slot ? { ...sl, role } : sl)) },
      })),
    [patchActive],
  );

  const applyFormation = useCallback(
    (f: Formation) => patchActive((t) => ({ ...t, formation: cloneFormation(f, { id: newId(), preset: false, name: f.name }) })),
    [patchActive],
  );

  const saveFormation = useCallback(
    (name: string): Formation | null => {
      if (!team) return null;
      const f = cloneFormation(team.formation, { id: newId(), name, preset: false, modality: team.modality });
      patchActive((t) => ({
        ...t,
        // mesmo nome substitui o anterior
        customFormations: [...t.customFormations.filter((x) => x.name !== name), f],
        formation: { ...t.formation, name },
      }));
      return f;
    },
    [team, patchActive],
  );

  const deleteFormation = useCallback(
    (id: string) => patchActive((t) => ({ ...t, customFormations: t.customFormations.filter((f) => f.id !== id) })),
    [patchActive],
  );

  const toggleBench = useCallback(
    (athleteId: string) =>
      patchActive((t) => {
        if (t.bench.includes(athleteId)) return { ...t, bench: t.bench.filter((x) => x !== athleteId) };
        if (t.bench.length >= MODALITIES[t.modality].benchMax || t.lineup.includes(athleteId)) return t;
        return { ...t, bench: [...t.bench, athleteId] };
      }),
    [patchActive],
  );

  /** Preenche vagas livres com atletas da mesma função; depois completa o banco. */
  const autoLineup = useCallback(
    () =>
      patchActive((t) => {
        const lineup = [...t.lineup];
        const used = new Set(lineup.filter(Boolean) as string[]);
        t.formation.slots.forEach((slot, i) => {
          if (lineup[i]) return;
          const pick = t.athletes.find((a) => a.role === slot.role && !used.has(a.id));
          if (pick) {
            lineup[i] = pick.id;
            used.add(pick.id);
          }
        });
        // vagas que sobraram: qualquer atleta de linha (goleiro só no gol)
        t.formation.slots.forEach((_, i) => {
          if (lineup[i]) return;
          const pick = t.athletes.find((a) => !used.has(a.id) && (i === 0 ? a.role === 'GOL' : a.role !== 'GOL'));
          if (pick) {
            lineup[i] = pick.id;
            used.add(pick.id);
          }
        });
        const max = MODALITIES[t.modality].benchMax;
        const bench = [...t.bench.filter((id) => !used.has(id))];
        for (const a of t.athletes) {
          if (bench.length >= max) break;
          if (!used.has(a.id) && !bench.includes(a.id)) bench.push(a.id);
        }
        return { ...t, lineup, bench };
      }),
    [patchActive],
  );

  const setUseInMatch = useCallback((v: boolean) => patchActive((t) => ({ ...t, useInMatch: v })), [patchActive]);

  const clearAll = useCallback(() => {
    // remove também o elenco da versão anterior, senão ele seria migrado de novo
    localStorage.removeItem(LEGACY_KEY);
    setState({ version: 2, teams: [], activeTeamId: null });
  }, []);

  return {
    clearAll, state, team, createTeam, updateTeam, changeModality, deleteTeam, setActive, addTeam,
    upsertAthlete, removeAthlete, setSlot, swapSlots, moveSlot, setSlotRole, applyFormation,
    saveFormation, deleteFormation, toggleBench, autoLineup, setUseInMatch,
  };
}
