import { createContext, useContext } from 'react';
import { effectiveHrMax, DEFAULT_HR_REST, type RosterData } from '../domain/profile';
import type { RosterStore } from './rosterStore';
import type { SimulateOptions } from './simulator';

export const RosterContext = createContext<RosterStore | null>(null);

export function useRoster(): RosterStore {
  const ctx = useContext(RosterContext);
  if (!ctx) throw new Error('RosterContext ausente');
  return ctx;
}

/** Converte o elenco salvo nas opções do simulador (ou nada, se desligado/vazio). */
export function rosterToSimOptions(r: RosterData): SimulateOptions {
  if (!r.useInMatch || !r.lineup.some(Boolean)) return {};
  const byId = new Map(r.athletes.map((a) => [a.id, a]));
  return {
    home: {
      name: r.team.name || 'Meu Time',
      short: r.team.short || 'MEU',
      lineup: r.lineup.map((id) => {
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
