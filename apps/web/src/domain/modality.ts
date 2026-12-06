/**
 * Modalidades, regras de quantidade de atletas e esquemas táticos.
 *
 * Coordenadas da prancheta: normalizadas, x ∈ [0,1] ao longo do comprimento (o time ataca
 * para a direita, goleiro perto de x=0) e y ∈ [0,1] na largura (0 = lado de cima).
 */
import type { Role } from './types';

export type Modality = 'campo' | 'society' | 'futsal';

export interface FormationSlot {
  x: number;
  y: number;
  role: Role;
}

export interface Formation {
  id: string;
  name: string;
  modality: Modality;
  /** slot 0 é sempre o goleiro */
  slots: FormationSlot[];
  preset?: boolean;
}

export interface ModalitySpec {
  id: Modality;
  label: string;
  short: string;
  /** atletas em campo, goleiro incluído */
  players: number;
  /** reservas que podem ser relacionados para o jogo */
  benchMax: number;
  /** dimensões de referência (m) para desenhar */
  length: number;
  width: number;
  roles: Role[];
  rules: string[];
}

export const MODALITIES: Record<Modality, ModalitySpec> = {
  campo: {
    id: 'campo',
    label: 'Futebol de campo',
    short: 'Campo',
    players: 11,
    benchMax: 12,
    length: 105,
    width: 68,
    roles: ['GOL', 'ZAG', 'LAT', 'VOL', 'MEI', 'PON', 'ATA'],
    rules: [
      '11 em campo (1 goleiro + 10 de linha)',
      'Até 12 reservas relacionados (padrão das competições da CBF; a IFAB permite até 15)',
      'Até 5 substituições por partida, sem volta',
      'Campo oficial: 100–110 × 64–75 m (FIFA recomenda 105 × 68 m)',
    ],
  },
  society: {
    id: 'society',
    label: 'Futebol society (Fut7)',
    short: 'Society',
    players: 7,
    benchMax: 7,
    length: 50,
    width: 30,
    roles: ['GOL', 'ZAG', 'LAT', 'MEI', 'ATA'],
    rules: [
      '7 em campo (1 goleiro + 6 de linha)',
      'Até 7 reservas (o mais comum; confira o regulamento da liga)',
      'Substituições geralmente ilimitadas, com volta',
      'Campo típico: 40–55 × 25–35 m, grama sintética',
    ],
  },
  futsal: {
    id: 'futsal',
    label: 'Futsal',
    short: 'Futsal',
    players: 5,
    benchMax: 9,
    length: 40,
    width: 20,
    roles: ['GOL', 'FIX', 'ALA', 'PIV'],
    rules: [
      '5 em quadra (1 goleiro + 4 de linha)',
      'Até 9 reservas (Regras do Futsal da FIFA)',
      'Substituições ilimitadas e volantes, na zona de substituição',
      'Quadra: 25–42 × 16–25 m (internacional 38–42 × 20–25 m)',
    ],
  },
};

const s = (x: number, y: number, role: Role): FormationSlot => ({ x, y, role });
const GK = s(0.05, 0.5, 'GOL');
const BACK4 = [s(0.3, 0.12, 'LAT'), s(0.25, 0.37, 'ZAG'), s(0.25, 0.63, 'ZAG'), s(0.3, 0.88, 'LAT')];
const BACK3 = [s(0.25, 0.25, 'ZAG'), s(0.23, 0.5, 'ZAG'), s(0.25, 0.75, 'ZAG')];

function preset(modality: Modality, name: string, slots: FormationSlot[]): Formation {
  return { id: `preset-${modality}-${name}`, name, modality, slots, preset: true };
}

export const PRESETS: Record<Modality, Formation[]> = {
  campo: [
    // a ordem dos slots do 4-3-3 é a mesma da escalação antiga (migração do elenco v1)
    preset('campo', '4-3-3', [GK, ...BACK4, s(0.5, 0.5, 'VOL'), s(0.54, 0.28, 'MEI'), s(0.54, 0.72, 'MEI'), s(0.79, 0.14, 'PON'), s(0.79, 0.86, 'PON'), s(0.83, 0.5, 'ATA')]),
    preset('campo', '4-4-2', [GK, ...BACK4, s(0.55, 0.12, 'PON'), s(0.5, 0.38, 'VOL'), s(0.5, 0.62, 'VOL'), s(0.55, 0.88, 'PON'), s(0.82, 0.38, 'ATA'), s(0.82, 0.62, 'ATA')]),
    preset('campo', '4-2-3-1', [GK, ...BACK4, s(0.45, 0.38, 'VOL'), s(0.45, 0.62, 'VOL'), s(0.68, 0.14, 'PON'), s(0.68, 0.5, 'MEI'), s(0.68, 0.86, 'PON'), s(0.86, 0.5, 'ATA')]),
    preset('campo', '4-1-4-1', [GK, ...BACK4, s(0.42, 0.5, 'VOL'), s(0.62, 0.12, 'PON'), s(0.62, 0.38, 'MEI'), s(0.62, 0.62, 'MEI'), s(0.62, 0.88, 'PON'), s(0.86, 0.5, 'ATA')]),
    preset('campo', '3-5-2', [GK, ...BACK3, s(0.55, 0.08, 'LAT'), s(0.5, 0.5, 'VOL'), s(0.58, 0.32, 'MEI'), s(0.58, 0.68, 'MEI'), s(0.55, 0.92, 'LAT'), s(0.84, 0.38, 'ATA'), s(0.84, 0.62, 'ATA')]),
    preset('campo', '3-4-3', [GK, ...BACK3, s(0.52, 0.1, 'LAT'), s(0.5, 0.38, 'VOL'), s(0.5, 0.62, 'VOL'), s(0.52, 0.9, 'LAT'), s(0.8, 0.15, 'PON'), s(0.86, 0.5, 'ATA'), s(0.8, 0.85, 'PON')]),
    preset('campo', '5-3-2', [GK, s(0.3, 0.08, 'LAT'), s(0.25, 0.3, 'ZAG'), s(0.23, 0.5, 'ZAG'), s(0.25, 0.7, 'ZAG'), s(0.3, 0.92, 'LAT'), s(0.55, 0.28, 'MEI'), s(0.5, 0.5, 'VOL'), s(0.55, 0.72, 'MEI'), s(0.82, 0.4, 'ATA'), s(0.82, 0.6, 'ATA')]),
  ],
  society: [
    preset('society', '2-3-1', [GK, s(0.27, 0.3, 'ZAG'), s(0.27, 0.7, 'ZAG'), s(0.52, 0.12, 'LAT'), s(0.5, 0.5, 'MEI'), s(0.52, 0.88, 'LAT'), s(0.82, 0.5, 'ATA')]),
    preset('society', '3-2-1', [GK, s(0.3, 0.15, 'LAT'), s(0.25, 0.5, 'ZAG'), s(0.3, 0.85, 'LAT'), s(0.55, 0.32, 'MEI'), s(0.55, 0.68, 'MEI'), s(0.82, 0.5, 'ATA')]),
    preset('society', '2-2-2', [GK, s(0.27, 0.3, 'ZAG'), s(0.27, 0.7, 'ZAG'), s(0.5, 0.3, 'MEI'), s(0.5, 0.7, 'MEI'), s(0.8, 0.32, 'ATA'), s(0.8, 0.68, 'ATA')]),
    preset('society', '3-1-2', [GK, s(0.3, 0.15, 'LAT'), s(0.25, 0.5, 'ZAG'), s(0.3, 0.85, 'LAT'), s(0.52, 0.5, 'MEI'), s(0.8, 0.32, 'ATA'), s(0.8, 0.68, 'ATA')]),
  ],
  futsal: [
    preset('futsal', '1-2-1 (losango)', [GK, s(0.3, 0.5, 'FIX'), s(0.52, 0.15, 'ALA'), s(0.52, 0.85, 'ALA'), s(0.8, 0.5, 'PIV')]),
    preset('futsal', '2-2 (quadrado)', [GK, s(0.32, 0.28, 'FIX'), s(0.32, 0.72, 'FIX'), s(0.7, 0.28, 'ALA'), s(0.7, 0.72, 'PIV')]),
    preset('futsal', '3-1', [GK, s(0.35, 0.15, 'ALA'), s(0.3, 0.5, 'FIX'), s(0.35, 0.85, 'ALA'), s(0.78, 0.5, 'PIV')]),
    preset('futsal', '4-0 (rotação)', [GK, s(0.45, 0.12, 'ALA'), s(0.42, 0.38, 'FIX'), s(0.42, 0.62, 'FIX'), s(0.45, 0.88, 'ALA')]),
  ],
};

export function defaultFormation(m: Modality): Formation {
  return PRESETS[m][0];
}

/** Função mais provável para uma posição na prancheta (usada ao arrastar). */
export function inferRole(m: Modality, x: number, y: number, isGoalkeeperSlot: boolean): Role {
  if (isGoalkeeperSlot) return 'GOL';
  const wide = Math.abs(y - 0.5) > 0.3;
  if (m === 'futsal') {
    if (x < 0.38) return wide ? 'ALA' : 'FIX';
    if (x < 0.66) return 'ALA';
    return 'PIV';
  }
  if (m === 'society') {
    if (x < 0.38) return wide ? 'LAT' : 'ZAG';
    if (x < 0.66) return wide ? 'LAT' : 'MEI';
    return 'ATA';
  }
  if (x < 0.33) return wide ? 'LAT' : 'ZAG';
  if (x < 0.47) return wide ? 'LAT' : 'VOL';
  if (x < 0.7) return wide ? 'PON' : 'MEI';
  return wide ? 'PON' : 'ATA';
}

/**
 * Desenho tático lido das posições (ex.: "4-2-3-1"): agrupa os jogadores de linha em
 * faixas ao longo do campo, separando onde há um vão maior que `gap`.
 */
export function detectShape(slots: FormationSlot[], gap = 0.07): string {
  const xs = slots.slice(1).map((sl) => sl.x).sort((a, b) => a - b);
  if (!xs.length) return '';
  const lines: number[] = [1];
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] - xs[i - 1] > gap) lines.push(1);
    else lines[lines.length - 1]++;
  }
  return lines.join('-');
}

/** Converte a prancheta para a posição-base usada pelo simulador (time "em bloco"). */
export function boardToSim(slot: FormationSlot) {
  return { ax: 0.03 + slot.x * 0.75, ay: slot.y };
}

export function cloneFormation(f: Formation, patch: Partial<Formation> = {}): Formation {
  return { ...f, slots: f.slots.map((sl) => ({ ...sl })), ...patch };
}
