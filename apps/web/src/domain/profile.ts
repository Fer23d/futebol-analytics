/**
 * Perfil (cadastro) do atleta.
 *
 * Mínimo necessário para análise: nome, número, posição. O resto melhora as métricas:
 * nascimento/FC máx. → zonas de FC corretas; peso → cargas; id do sensor → vínculo com o colete.
 * Sem foto e sem biometria facial (LGPD — ver docs/ARQUITETURA.md).
 */
import type { Role } from './types';

export type Foot = 'D' | 'E' | 'A';

export const FOOT_LABEL: Record<Foot, string> = { D: 'Direito', E: 'Esquerdo', A: 'Ambidestro' };

export interface AthleteProfile {
  id: string;
  name: string;
  nickname?: string;
  number: number;
  role: Role;
  /** YYYY-MM-DD */
  birthDate?: string;
  heightCm?: number;
  weightKg?: number;
  foot?: Foot;
  /** bpm — se vazio, estimado pela idade */
  hrMax?: number;
  hrRest?: number;
  /** identificador do colete/cinta, para vincular os dados do sensor */
  sensorId?: string;
  notes?: string;
  /** consentimento LGPD registrado (atleta ou responsável) */
  consent: boolean;
  /** atleta menor de idade: consentimento é do responsável */
  guardianName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamProfile {
  name: string;
  short: string;
}

export interface RosterData {
  version: 1;
  team: TeamProfile;
  athletes: AthleteProfile[];
  /** id do atleta em cada posição da escalação (mesma ordem de LINEUP_SLOTS); null = vaga livre */
  lineup: (string | null)[];
  /** usar este elenco na partida em vez dos nomes simulados */
  useInMatch: boolean;
}

export const DEFAULT_HR_MAX = 190;
export const DEFAULT_HR_REST = 60;

export function ageFrom(birthDate: string | undefined, today = new Date()): number | null {
  if (!birthDate) return null;
  const d = new Date(`${birthDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  let age = today.getFullYear() - d.getFullYear();
  const m = today.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < d.getDate())) age--;
  return age;
}

/** FC máxima estimada (Tanaka: 208 − 0,7 × idade). */
export function estimateHrMax(birthDate?: string): number | null {
  const age = ageFrom(birthDate);
  return age === null ? null : Math.round(208 - 0.7 * age);
}

export function effectiveHrMax(p: Pick<AthleteProfile, 'hrMax' | 'birthDate'>): { value: number; source: 'informada' | 'estimada pela idade' | 'padrão' } {
  if (p.hrMax) return { value: p.hrMax, source: 'informada' };
  const est = estimateHrMax(p.birthDate);
  if (est) return { value: est, source: 'estimada pela idade' };
  return { value: DEFAULT_HR_MAX, source: 'padrão' };
}

export function bmi(p: Pick<AthleteProfile, 'heightCm' | 'weightKg'>): number | null {
  if (!p.heightCm || !p.weightKg) return null;
  const m = p.heightCm / 100;
  return p.weightKg / (m * m);
}

export type ProfileErrors = Partial<Record<keyof AthleteProfile, string>>;

/** Validação do formulário. `others` = demais atletas do elenco (para checar número repetido). */
export function validateProfile(p: Partial<AthleteProfile>, others: AthleteProfile[]): ProfileErrors {
  const e: ProfileErrors = {};
  if (!p.name || p.name.trim().length < 3) e.name = 'Informe o nome (mín. 3 letras)';
  if (p.number === undefined || !Number.isInteger(p.number) || p.number < 1 || p.number > 99) {
    e.number = 'Número de 1 a 99';
  } else if (others.some((o) => o.number === p.number && o.id !== p.id)) {
    e.number = `O número ${p.number} já é de outro atleta`;
  }
  if (!p.role) e.role = 'Escolha a posição';
  if (p.birthDate) {
    const age = ageFrom(p.birthDate);
    if (age === null || age < 6 || age > 60) e.birthDate = 'Data inválida (idade entre 6 e 60)';
  }
  if (p.heightCm !== undefined && (p.heightCm < 100 || p.heightCm > 230)) e.heightCm = 'Altura entre 100 e 230 cm';
  if (p.weightKg !== undefined && (p.weightKg < 20 || p.weightKg > 150)) e.weightKg = 'Peso entre 20 e 150 kg';
  if (p.hrMax !== undefined && (p.hrMax < 140 || p.hrMax > 230)) e.hrMax = 'FC máx. entre 140 e 230 bpm';
  if (p.hrRest !== undefined && (p.hrRest < 30 || p.hrRest > 100)) e.hrRest = 'FC repouso entre 30 e 100 bpm';
  if (p.hrMax !== undefined && p.hrRest !== undefined && p.hrRest >= p.hrMax) e.hrRest = 'Deve ser menor que a FC máx.';
  const age = ageFrom(p.birthDate);
  if (age !== null && age < 18 && !p.guardianName?.trim()) e.guardianName = 'Menor de idade: informe o responsável';
  if (!p.consent) e.consent = 'É preciso registrar o consentimento para coletar os dados';
  return e;
}
