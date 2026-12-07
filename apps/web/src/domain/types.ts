import type { Modality } from './modality';
/**
 * Modelo de domínio compartilhado.
 *
 * Coordenadas: metros, origem no canto superior esquerdo do campo.
 * x ∈ [0, 105] (comprimento), y ∈ [0, 68] (largura). O time da casa ataca para a direita.
 * Séries temporais: 1 amostra por segundo (1 Hz) — o suficiente para relatórios;
 * na produção o sensor chega a 10 Hz e o vídeo a 25 fps, e são reamostrados para cá.
 */

export type TeamSide = 'home' | 'away';

/** Funções em campo. FIX/ALA/PIV são do futsal. */
export type Role = 'GOL' | 'ZAG' | 'LAT' | 'VOL' | 'MEI' | 'PON' | 'ATA' | 'FIX' | 'ALA' | 'PIV';

export const ROLE_LABEL: Record<Role, string> = {
  GOL: 'Goleiro',
  ZAG: 'Zagueiro',
  LAT: 'Lateral',
  VOL: 'Volante',
  MEI: 'Meia',
  PON: 'Ponta',
  ATA: 'Atacante',
  FIX: 'Fixo',
  ALA: 'Ala',
  PIV: 'Pivô',
};

export interface Team {
  side: TeamSide;
  name: string;
  short: string;
}

export interface Player {
  /** `${side}-${number}` — estável entre simulações, útil para manter seleção. */
  id: string;
  name: string;
  number: number;
  team: TeamSide;
  role: Role;
  /** Frequência cardíaca máxima (bpm) — vem do teste físico do atleta. */
  hrMax: number;
  hrRest: number;
}

export type EventType = 'pass' | 'shot' | 'tackle' | 'interception';

export interface MatchEvent {
  id: number;
  /** segundo do jogo */
  t: number;
  type: EventType;
  playerId: string;
  team: TeamSide;
  x: number;
  y: number;
  toX?: number;
  toY?: number;
  targetId?: string;
  success: boolean;
  /** gols esperados (apenas finalizações) */
  xg?: number;
  goal?: boolean;
}

/**
 * Dados brutos por atleta, separados por FONTE.
 * - `true*`: posição de referência (só existe porque os dados são simulados; serve para medir erro).
 * - `video*`: rastreamento por visão computacional. NaN quando o atleta está oculto/fora de quadro.
 * - `gps*`, `hr`, `accel`: colete com GPS + acelerômetro + cinta cardíaca.
 */
export interface PlayerTrack {
  trueX: Float32Array;
  trueY: Float32Array;
  trueSpeed: Float32Array;
  videoX: Float32Array;
  videoY: Float32Array;
  gpsX: Float32Array;
  gpsY: Float32Array;
  /** velocidade por efeito Doppler (m/s) — bem mais precisa que derivar da posição */
  gpsSpeed: Float32Array;
  /** aceleração longitudinal do IMU (m/s²) */
  accel: Float32Array;
  /** frequência cardíaca (bpm) */
  hr: Float32Array;
  /** carga mecânica por segundo (unidades arbitrárias, estilo "Player Load") */
  load: Float32Array;
  /** o atleta foi visto pelo vídeo / usou colete / tem FC — em partida real nem sempre */
  hasVideo: boolean;
  hasSensor: boolean;
  hasHr: boolean;
}

export interface Match {
  id: string;
  seed: number;
  /** simulada (tem a posição de referência) ou importada de vídeo/sensores reais */
  kind: 'simulated' | 'imported';
  modality: Modality;
  /** dimensões do campo/quadra (m) */
  length: number;
  width: number;
  date: string;
  venue: string;
  duration: number;
  halfTime: number;
  teams: Record<TeamSide, Team>;
  players: Player[];
  tracks: Record<string, PlayerTrack>;
  ballX: Float32Array;
  ballY: Float32Array;
  /** time com a bola a cada segundo: 0 = casa, 1 = visitante */
  possession: Uint8Array;
  /** `possession` é confiável? (em partida real só se veio no arquivo ou pela bola) */
  possessionKnown: boolean;
  /** fontes presentes na partida */
  sources: { video: boolean; sensor: boolean };
  events: MatchEvent[];
}

export type DataSource = 'video' | 'sensor' | 'fusion';

export const SOURCE_LABEL: Record<DataSource, string> = {
  video: 'Vídeo',
  sensor: 'Sensor',
  fusion: 'Fusão',
};

/** Intervalo em segundos, [from, to). */
export interface TimeRange {
  from: number;
  to: number;
}
