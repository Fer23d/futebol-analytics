import type { AthleteProfile, Foot, RosterData } from '../domain/profile';
import type { Role } from '../domain/types';
import { newId } from './rosterStore';
import { LINEUP_SLOTS } from './simulator';

/** Elenco fictício para testar o fluxo sem digitar 16 cadastros. */
const SAMPLE: [string, number, Role, string, number, number, Foot][] = [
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
];

export function exampleRoster(): RosterData {
  const now = new Date().toISOString();
  const athletes: AthleteProfile[] = SAMPLE.map(([name, number, role, birthDate, heightCm, weightKg, foot]) => ({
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
    createdAt: now,
    updatedAt: now,
  }));
  const lineup = LINEUP_SLOTS.map((s) => athletes.find((a) => a.number === s.number)?.id ?? null);
  return { version: 1, team: { name: 'Esporte Clube Exemplo', short: 'ECE' }, athletes, lineup, useInMatch: true };
}
