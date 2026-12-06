import { createContext, useContext } from 'react';
import type { DataSource, Match, Player, TimeRange } from './domain/types';

export type PeriodKey = 'all' | 'h1' | 'h2' | 'last15';

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  all: 'Jogo todo',
  h1: '1º tempo',
  h2: '2º tempo',
  last15: "Últimos 15'",
};

export function periodRange(match: Match, p: PeriodKey): TimeRange {
  switch (p) {
    case 'h1':
      return { from: 0, to: match.halfTime };
    case 'h2':
      return { from: match.halfTime, to: match.duration };
    case 'last15':
      return { from: match.duration - 15 * 60, to: match.duration };
    default:
      return { from: 0, to: match.duration };
  }
}

export interface AppState {
  match: Match;
  player: Player;
  setPlayerId: (id: string) => void;
  source: DataSource;
  setSource: (s: DataSource) => void;
  period: PeriodKey;
  setPeriod: (p: PeriodKey) => void;
  range: TimeRange;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('AppContext ausente');
  return ctx;
}
