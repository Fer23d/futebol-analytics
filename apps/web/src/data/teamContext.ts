import { createContext, useContext } from 'react';
import { boardToSim } from '../domain/modality';
import { effectiveHrMax, DEFAULT_HR_REST } from '../domain/profile';
import type { TeamData } from '../domain/team';
import type { SimulateOptions } from './simulator';
import type { TeamStore } from './teamStore';

export const TeamContext = createContext<TeamStore | null>(null);

export function useTeams(): TeamStore {
  const ctx = useContext(TeamContext);
  if (!ctx) throw new Error('TeamContext ausente');
  return ctx;
}

/**
 * Converte o time ativo nas opções do simulador. A partida simulada é de futebol de campo
 * (11 × 11); futsal e society ainda não geram partida.
 */
export function teamToSimOptions(t: TeamData | null): SimulateOptions {
  if (!t) return {};
  // a partida simulada é sempre da modalidade do time ativo
  if (!t.useInMatch || !t.lineup.some(Boolean)) return t.modality === 'campo' ? {} : { modality: t.modality };
  const byId = new Map(t.athletes.map((a) => [a.id, a]));
  return {
    ...(t.modality === 'campo' ? {} : { modality: t.modality }),
    home: {
      name: t.name || 'Meu Time',
      short: t.short || 'MEU',
      slots: t.formation.slots.map((sl) => ({ role: sl.role, ...boardToSim(sl) })),
      lineup: t.lineup.map((id) => {
        const a = id ? byId.get(id) : undefined;
        if (!a) return null;
        return {
          name: a.nickname?.trim() || a.name,
          number: a.number,
          hrMax: effectiveHrMax(a).value,
          hrRest: a.hrRest ?? DEFAULT_HR_REST,
        };
      }),
    },
  };
}
