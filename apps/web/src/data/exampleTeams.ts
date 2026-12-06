import { MODALITIES, type Modality } from '../domain/modality';
import type { AthleteProfile, Foot } from '../domain/profile';
import type { TeamData } from '../domain/team';
import type { Role } from '../domain/types';
import { newId, newTeam, normalizeTeam } from './teamStore';

type Row = [string, number, Role, string, number, number, Foot];

/** Elencos fictícios, um por modalidade, para testar sem digitar tudo. */
const SAMPLES: Record<Modality, { name: string; short: string; rows: Row[] }> = {
  campo: {
    name: 'Esporte Clube Exemplo',
    short: 'ECE',
    rows: [
      ['Rafael Moreira', 1, 'GOL', '1998-03-12', 188, 84, 'D'],
      ['Caio Nunes', 2, 'LAT', '2001-07-03', 176, 70, 'E'],
      ['Diego Batista', 3, 'ZAG', '1997-11-21', 186, 81, 'E'],
      ['Henrique Lopes', 4, 'ZAG', '1999-01-30', 184, 79, 'D'],
      ['Igor Mendes', 6, 'LAT', '2002-05-17', 174, 68, 'D'],
      ['Bruno Teixeira', 5, 'VOL', '1996-09-08', 180, 76, 'D'],
      ['Thiago Ramos', 8, 'MEI', '2000-02-14', 175, 71, 'E'],
      ['Lucas Prado', 10, 'MEI', '1999-12-02', 172, 68, 'D'],
      ['Vitor Sales', 7, 'PON', '2003-04-25', 170, 65, 'E'],
      ['Mateus Araújo', 11, 'PON', '2001-08-19', 173, 67, 'D'],
      ['Gabriel Duarte', 9, 'ATA', '1998-06-06', 183, 80, 'D'],
      ['Pedro Lima', 12, 'GOL', '2004-10-10', 190, 85, 'D'],
      ['André Castro', 13, 'ZAG', '2003-03-03', 187, 82, 'D'],
      ['Felipe Rocha', 15, 'VOL', '2002-01-11', 178, 73, 'A'],
      ['Davi Correia', 17, 'PON', '2005-09-29', 169, 63, 'D'],
      ['Renan Alves', 19, 'ATA', '2004-12-15', 181, 77, 'E'],
    ],
  },
  society: {
    name: 'Society Amigos FC',
    short: 'SAF',
    rows: [
      ['Marcelo Dias', 1, 'GOL', '1990-04-02', 182, 88, 'D'],
      ['Júlio Ramos', 2, 'ZAG', '1988-09-14', 180, 85, 'D'],
      ['Paulo Viana', 3, 'ZAG', '1992-01-20', 178, 80, 'E'],
      ['Sérgio Lima', 4, 'LAT', '1995-06-11', 172, 72, 'E'],
      ['Rodrigo Melo', 5, 'MEI', '1993-03-30', 175, 76, 'D'],
      ['Fábio Souza', 6, 'LAT', '1991-12-05', 174, 74, 'D'],
      ['Eduardo Reis', 9, 'ATA', '1994-08-08', 179, 78, 'D'],
      ['Leonardo Faria', 10, 'MEI', '1996-02-17', 171, 70, 'A'],
      ['Tiago Brito', 11, 'ATA', '1997-07-23', 176, 75, 'E'],
    ],
  },
  futsal: {
    name: 'Futsal Base Sub-17',
    short: 'FB17',
    rows: [
      ['Kauã Moreira', 1, 'GOL', '2010-02-10', 178, 70, 'D'],
      ['Enzo Batista', 4, 'FIX', '2009-11-03', 175, 66, 'D'],
      ['Miguel Rocha', 7, 'ALA', '2010-05-21', 168, 58, 'E'],
      ['Arthur Lima', 8, 'ALA', '2009-08-14', 170, 60, 'D'],
      ['Bernardo Alves', 9, 'PIV', '2009-04-02', 176, 68, 'D'],
      ['Heitor Nunes', 12, 'GOL', '2010-09-09', 180, 72, 'D'],
      ['Davi Costa', 5, 'FIX', '2010-01-27', 172, 63, 'E'],
      ['Lorenzo Prado', 10, 'ALA', '2010-06-30', 166, 55, 'A'],
      ['Theo Martins', 11, 'PIV', '2009-12-12', 174, 65, 'D'],
    ],
  },
};

export function exampleTeam(modality: Modality): TeamData {
  const sample = SAMPLES[modality];
  const now = new Date().toISOString();
  const athletes: AthleteProfile[] = sample.rows.map(([name, number, role, birthDate, heightCm, weightKg, foot]) => ({
    id: newId(),
    name,
    number,
    role,
    birthDate,
    heightCm,
    weightKg,
    foot,
    hrRest: 52 + (number % 9),
    sensorId: `GPS-${String(100 + number)}`,
    consent: true,
    // menores de idade (futsal sub-17): consentimento dado pelo responsável
    guardianName: modality === 'futsal' ? 'Responsável (exemplo)' : undefined,
    createdAt: now,
    updatedAt: now,
  }));
  const base = newTeam(sample.name, sample.short, modality);
  // titulares: primeiros atletas de cada função do esquema padrão
  const used = new Set<string>();
  const lineup = base.formation.slots.map((slot) => {
    const a = athletes.find((x) => x.role === slot.role && !used.has(x.id));
    if (a) used.add(a.id);
    return a?.id ?? null;
  });
  const bench = athletes.filter((a) => !used.has(a.id)).slice(0, MODALITIES[modality].benchMax).map((a) => a.id);
  return normalizeTeam({ ...base, athletes, lineup, bench, useInMatch: modality === 'campo' });
}
