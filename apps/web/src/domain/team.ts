import type { Formation, Modality } from './modality';
import type { AthleteProfile } from './profile';

/** Time cadastrado: modalidade, elenco e prancheta tática. */
export interface TeamData {
  id: string;
  name: string;
  short: string;
  modality: Modality;
  athletes: AthleteProfile[];
  /** esquema atual na prancheta (quantidade de slots = atletas em campo da modalidade) */
  formation: Formation;
  /** id do atleta em cada slot da formação; null = vaga livre */
  lineup: (string | null)[];
  /** reservas relacionados para o jogo */
  bench: string[];
  /** esquemas gravados pelo usuário */
  customFormations: Formation[];
  /** usar este time na partida simulada (só futebol de campo, por enquanto) */
  useInMatch: boolean;
  createdAt: string;
}

export interface TeamsState {
  version: 2;
  teams: TeamData[];
  activeTeamId: string | null;
}
