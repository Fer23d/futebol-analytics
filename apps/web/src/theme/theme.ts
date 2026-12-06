/**
 * Paleta de visualização (validada para daltonismo: ordem categórica fixa,
 * rampa sequencial de um só tom, variantes próprias para claro/escuro).
 * Times sempre usam slot 1 (casa) e slot 2 (visitante) — a cor segue a entidade.
 */
import { createContext, useContext } from 'react';

export type ThemeMode = 'dark' | 'light';

export interface VizTheme {
  mode: ThemeMode;
  surface: string;
  text: string;
  text2: string;
  grid: string;
  axis: string;
  series: string[];
  /** rampa sequencial (baixo → alto) para mapas de calor */
  seq: string[];
  /** rampa ordinal (baixo → alto) para zonas de FC */
  ordinal: string[];
  critical: string;
  good: string;
}

const BLUE = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];

export const THEMES: Record<ThemeMode, VizTheme> = {
  light: {
    mode: 'light',
    surface: '#ffffff',
    text: '#191919',
    text2: '#666666',
    grid: '#e7e7e7',
    axis: '#c2c2c2',
    series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    seq: BLUE,
    // passos 250 → 650
    ordinal: ['#84b9f3', '#519ced', '#257de0', '#1b64be', '#0f4a96'],
    critical: '#dc3c3d',
    good: '#006c10',
  },
  dark: {
    mode: 'dark',
    surface: '#191919',
    text: '#efefef',
    text2: '#9c9c9c',
    grid: '#303030',
    axis: '#474747',
    series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    // no escuro, "perto de zero" se aproxima da superfície (escuro)
    seq: [...BLUE].reverse(),
    // passos 600 → 250 (mais intenso = mais claro)
    ordinal: ['#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7'],
    critical: '#dc3c3d',
    good: '#53c556',
  },
};

export const ThemeContext = createContext<VizTheme>(THEMES.dark);
export const useViz = () => useContext(ThemeContext);

export const teamColor = (theme: VizTheme, side: 'home' | 'away') =>
  side === 'home' ? theme.series[0] : theme.series[1];

export function seqColor(theme: VizTheme, v: number) {
  const i = Math.min(theme.seq.length - 1, Math.max(0, Math.round(v * (theme.seq.length - 1))));
  return theme.seq[i];
}
