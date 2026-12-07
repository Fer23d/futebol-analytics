/**
 * Simulador de partida.
 *
 * Gera uma partida fisicamente plausível (posições, velocidades, FC, eventos) de futebol de
 * campo, society ou futsal — dimensões, duração e ritmo mudam com a modalidade —
 * e, a partir dela, as leituras que cada FONTE real produziria — com seus defeitos:
 *   - Vídeo: posição precisa, mas some quando o atleta é encoberto ou sai do quadro.
 *   - Sensor: sempre presente, velocidade precisa (Doppler), posição com viés lento (~0,4 m),
 *     além de FC e aceleração, que o vídeo não mede.
 *
 * Determinístico pela `seed`: a mesma seed gera sempre a mesma partida.
 */
import { MODALITIES, PRESETS, boardToSim, type Modality } from '../domain/modality';
import type { Match, MatchEvent, Player, PlayerTrack, Role, TeamSide } from '../domain/types';

/** Dimensões do futebol de campo (padrão). Outras modalidades: `match.length`/`match.width`. */
export const PITCH_L = 105;
export const PITCH_W = 68;

/** Parâmetros que mudam com a modalidade. */
interface SimConfig {
  /** duração (s) e fim do 1º tempo */
  duration: number;
  half: number;
  /** multiplicador da frequência de corridas de alta intensidade */
  runMul: number;
  /** intervalo entre passes: mínimo + aleatório (s) */
  passMin: number;
  passSpread: number;
  /** encurta os períodos de deslocamento (quadra menor = reposicionamento mais rápido) */
  wanderPer: number;
  /** ganho de resposta ao alvo por segundo (quadra menor = reações mais rápidas) */
  response: number;
  /** amplitude mínima do deslocamento livre (fração do campo de 105 m) */
  wanderMin: number;
  /** zona de finalização: distância máx. da linha de fundo (m) e meia largura (fração) */
  shotDist: number;
  shotWidth: number;
  /** chance por segundo de finalizar quando em zona de chute */
  shotProb: number;
  /** meia largura do gol (m) */
  goalHalf: number;
}

export const SIM_CONFIG: Record<Modality, SimConfig> = {
  // 2 × 45 min
  campo: { duration: 90 * 60, half: 45 * 60, runMul: 1, wanderPer: 1, response: 0.22, wanderMin: 1, shotDist: 23, shotWidth: 20 / 68, passMin: 2, passSpread: 5, shotProb: 0.035, goalHalf: 3.66 },
  // 2 × 25 min (formato mais comum em ligas de society)
  society: { duration: 50 * 60, half: 25 * 60, runMul: 1.6, wanderPer: 0.42, response: 0.4, wanderMin: 0.7, shotDist: 15, shotWidth: 0.36, passMin: 1.6, passSpread: 3.6, shotProb: 0.07, goalHalf: 2.5 },
  // 2 × 20 min cronometrados
  futsal: { duration: 40 * 60, half: 20 * 60, runMul: 2.2, wanderPer: 0.33, response: 0.45, wanderMin: 0.75, shotDist: 12, shotWidth: 0.38, passMin: 1.2, passSpread: 2.6, shotProb: 0.1, goalHalf: 1.5 },
};

// ---------------------------------------------------------------- aleatoriedade

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;

function gauss(rng: Rng) {
  const u = Math.max(rng(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- elenco

interface Slot {
  role: Role;
  number: number;
  /** posição base em coordenadas "de ataque" (0..1, ataca para a direita) */
  ax: number;
  ay: number;
}

const HOME_433: Slot[] = [
  { role: 'GOL', number: 1, ax: 0.05, ay: 0.5 },
  { role: 'LAT', number: 2, ax: 0.3, ay: 0.12 },
  { role: 'ZAG', number: 3, ax: 0.22, ay: 0.38 },
  { role: 'ZAG', number: 4, ax: 0.22, ay: 0.62 },
  { role: 'LAT', number: 6, ax: 0.3, ay: 0.88 },
  { role: 'VOL', number: 5, ax: 0.36, ay: 0.5 },
  { role: 'MEI', number: 8, ax: 0.47, ay: 0.32 },
  { role: 'MEI', number: 10, ax: 0.5, ay: 0.68 },
  { role: 'PON', number: 7, ax: 0.62, ay: 0.14 },
  { role: 'PON', number: 11, ax: 0.62, ay: 0.86 },
  { role: 'ATA', number: 9, ax: 0.68, ay: 0.5 },
];

const AWAY_442: Slot[] = [
  { role: 'GOL', number: 1, ax: 0.05, ay: 0.5 },
  { role: 'LAT', number: 2, ax: 0.28, ay: 0.12 },
  { role: 'ZAG', number: 3, ax: 0.21, ay: 0.38 },
  { role: 'ZAG', number: 4, ax: 0.21, ay: 0.62 },
  { role: 'LAT', number: 6, ax: 0.28, ay: 0.88 },
  { role: 'VOL', number: 5, ax: 0.38, ay: 0.38 },
  { role: 'VOL', number: 8, ax: 0.38, ay: 0.62 },
  { role: 'MEI', number: 7, ax: 0.47, ay: 0.12 },
  { role: 'MEI', number: 10, ax: 0.47, ay: 0.88 },
  { role: 'ATA', number: 9, ax: 0.63, ay: 0.4 },
  { role: 'ATA', number: 11, ax: 0.63, ay: 0.6 },
];

/** Dados reais que substituem os simulados numa vaga da escalação. */
export interface LineupOverride {
  name: string;
  number: number;
  hrMax: number;
  hrRest: number;
}

export interface SimulateOptions {
  /** modalidade da partida (padrão: campo) */
  modality?: Modality;
  home?: {
    name: string;
    short: string;
    /** esquema do time (11 vagas, goleiro primeiro); vazio = 4-3-3 padrão */
    slots?: { role: Role; ax: number; ay: number }[];
    lineup: (LineupOverride | null)[];
  };
}

const DEFAULT_NUMBERS: Record<Modality, number[]> = {
  campo: [1, 2, 3, 4, 6, 5, 8, 10, 7, 11, 9],
  society: [1, 2, 3, 6, 5, 8, 9],
  futsal: [1, 4, 7, 8, 9],
};

/** Esquemas padrão dos dois times em cada modalidade (casa, visitante). */
function defaultSlots(m: Modality, side: TeamSide): Slot[] {
  if (m === 'campo') return side === 'home' ? HOME_433 : AWAY_442;
  const name = m === 'society' ? (side === 'home' ? '2-3-1' : '3-2-1') : side === 'home' ? '1-2-1 (losango)' : '2-2 (quadrado)';
  const f = PRESETS[m].find((x) => x.name === name)!;
  return f.slots.map((sl, i) => ({ role: sl.role, number: DEFAULT_NUMBERS[m][i], ...boardToSim(sl) }));
}

const FIRST = [
  'Lucas', 'Gabriel', 'Rafael', 'Mateus', 'Pedro', 'Thiago', 'Bruno', 'Felipe', 'Gustavo', 'Vitor',
  'Caio', 'João', 'Diego', 'Henrique', 'Renan', 'Davi', 'Igor', 'André', 'Marcos', 'Leandro',
  'Wesley', 'Danilo', 'Arthur', 'Enzo', 'Samuel', 'Otávio', 'Murilo', 'Nicolas',
];
const LAST = [
  'Silva', 'Souza', 'Oliveira', 'Santos', 'Pereira', 'Costa', 'Almeida', 'Ferreira', 'Rodrigues',
  'Lima', 'Gomes', 'Ribeiro', 'Carvalho', 'Martins', 'Rocha', 'Barbosa', 'Moreira', 'Teixeira',
  'Mendes', 'Freitas', 'Cardoso', 'Nunes', 'Batista', 'Pinto',
];

/** chance por segundo de iniciar uma corrida de alta intensidade */
const RUN_RATE: Record<Role, number> = {
  GOL: 0,
  FIX: 1 / 220,
  ALA: 1 / 120,
  PIV: 1 / 110,
  ZAG: 1 / 260,
  VOL: 1 / 200,
  LAT: 1 / 120,
  MEI: 1 / 150,
  PON: 1 / 105,
  ATA: 1 / 110,
};

// ---------------------------------------------------------------- simulação

interface Sim {
  p: Player;
  slot: Slot;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  runOffX: number;
  runOffY: number;
  runLeft: number;
  runV: number;
  /** componentes de "deriva" individual (soma de senoides) */
  wander: { amp: number; per: number; phX: number; phY: number }[];
  hr: number;
}

export function simulateMatch(seed: number, opts: SimulateOptions = {}): Match {
  const modality: Modality = opts.modality ?? 'campo';
  const spec = MODALITIES[modality];
  const cfg = SIM_CONFIG[modality];
  const L = spec.length;
  const W = spec.width;
  /** escala espacial em relação ao campo de 105 m (deslocamentos, offsets) */
  const k = L / PITCH_L;
  const kWander = Math.max(k, cfg.wanderMin);
  const nPlayers = spec.players;

  /** coordenada de ataque (time sempre atacando para a direita) ⇄ coordenada real */
  const fromAtt = (side: TeamSide, x: number, y: number): [number, number] => (side === 'home' ? [x, y] : [L - x, W - y]);
  const toAtt = fromAtt; // a transformação é a própria inversa

  const xgModel = (xAtt: number, yAtt: number) => {
    const dx = L - xAtt;
    const dy = yAtt - W / 2;
    const d = Math.hypot(dx, dy);
    const half = cfg.goalHalf;
    const angle = Math.atan2(2 * half * dx, dx * dx + dy * dy - half * half);
    // distância relativa ao tamanho do campo: um chute de 10 m no futsal equivale a ~25 m no campo
    const z = -1.9 + 1.5 * Math.max(angle, 0) * Math.sqrt(3.66 / half) - 0.1 * (d / Math.max(k, 0.55));
    return 1 / (1 + Math.exp(-z));
  };

  const rng = mulberry32(seed);
  const usedNames = new Set<string>();
  const makeName = () => {
    for (;;) {
      const n = `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
  };

  const realNumbers = new Set((opts.home?.lineup ?? []).filter((x): x is LineupOverride => !!x).map((x) => x.number));
  const takenHome = new Set<number>();
  const sims: Sim[] = [];
  for (const [side, slots] of [
    [
      'home',
      opts.home?.slots?.length === nPlayers
        ? opts.home.slots.map((sl, i) => ({ ...sl, number: DEFAULT_NUMBERS[modality][i] }))
        : defaultSlots(modality, 'home'),
    ],
    ['away', defaultSlots(modality, 'away')],
  ] as const) {
    for (const [slotIdx, slot] of slots.entries()) {
      const age = 19 + Math.floor(rng() * 14);
      const p: Player = {
        id: `${side}-${slot.number}`,
        name: makeName(),
        number: slot.number,
        team: side,
        role: slot.role,
        hrMax: Math.round(208 - 0.7 * age + gauss(rng) * 4),
        hrRest: Math.round(52 + rng() * 10),
      };
      // atleta cadastrado nesta vaga: usa os dados dele (o rng é consumido igual, para a
      // partida continuar a mesma com ou sem elenco)
      const real = side === 'home' ? opts.home?.lineup[slotIdx] : null;
      if (real) {
        p.id = `${side}-${real.number}`;
        p.name = real.name;
        p.number = real.number;
        p.hrMax = real.hrMax;
        p.hrRest = real.hrRest;
      } else if (side === 'home' && realNumbers.has(slot.number)) {
        // número já usado por um atleta cadastrado: o simulado ganha outro
        let n = 12;
        while (realNumbers.has(n) || takenHome.has(n)) n++;
        p.id = `${side}-${n}`;
        p.number = n;
      }
      if (side === 'home') takenHome.add(p.number);
      const [x, y] = fromAtt(side, slot.ax * L, slot.ay * W);
      sims.push({
        p,
        slot,
        x,
        y,
        vx: 0,
        vy: 0,
        speed: 0,
        runOffX: 0,
        runOffY: 0,
        runLeft: 0,
        runV: 0,
        wander: [
          { amp: (3 + rng() * 2) * kWander, per: (90 + rng() * 90) * cfg.wanderPer },
          { amp: (1.8 + rng() * 1.2) * kWander, per: (30 + rng() * 30) * cfg.wanderPer },
          { amp: (0.8 + rng() * 0.8) * Math.max(kWander, 0.7), per: (9 + rng() * 9) * Math.max(cfg.wanderPer, 0.6) },
        ].map((w) => ({ ...w, phX: rng() * 6.28, phY: rng() * 6.28 })),
        hr: p.hrRest + 30,
      });
    }
  }
  const bySide = (side: TeamSide) => sims.filter((s) => s.p.team === side);
  const homeSims = bySide('home');
  const awaySims = bySide('away');
  const teamOf = (side: TeamSide) => (side === 'home' ? homeSims : awaySims);
  const other = (side: TeamSide): TeamSide => (side === 'home' ? 'away' : 'home');

  const N = cfg.duration;
  const raw = new Map<string, { x: Float32Array; y: Float32Array; s: Float32Array; a: Float32Array; hr: Float32Array }>();
  for (const s of sims) {
    raw.set(s.p.id, {
      x: new Float32Array(N),
      y: new Float32Array(N),
      s: new Float32Array(N),
      a: new Float32Array(N),
      hr: new Float32Array(N),
    });
  }
  const ballX = new Float32Array(N);
  const ballY = new Float32Array(N);
  /** time com a bola a cada segundo: 0 = casa, 1 = visitante */
  const possessionArr = new Uint8Array(N);
  const events: MatchEvent[] = [];
  let evId = 0;

  /**
   * Atleta da função pedida; se o esquema não tiver essa função (ex.: time sem centroavante),
   * usa o jogador de linha mais adiantado.
   */
  const findRole = (side: TeamSide, role: Role): Sim => {
    const team = teamOf(side);
    const exact = team.find((s) => s.p.role === role);
    if (exact) return exact;
    const outfield = team.filter((s) => s.p.role !== 'GOL');
    return outfield.reduce((best, s) => (s.slot.ax > best.slot.ax ? s : best), outfield[0] ?? team[0]);
  };
  let holder: Sim = findRole('home', 'ATA');
  let passTimer = 2;

  const resetKickoff = (side: TeamSide) => {
    holder = findRole(side, 'ATA');
    holder.x = L / 2;
    holder.y = W / 2;
    passTimer = 1.5;
  };

  for (let t = 0; t < N; t++) {
    if (t === cfg.half) resetKickoff('away');
    const fatigue = 1 - 0.09 * (t / N);
    const possession = holder.p.team;
    const bx = holder.x;
    const by = holder.y;
    ballX[t] = bx;
    ballY[t] = by;
    possessionArr[t] = possession === 'home' ? 0 : 1;

    // quem pressiona: os 2 defensores mais próximos da bola
    const defending = teamOf(other(possession))
      .filter((s) => s.p.role !== 'GOL')
      .map((s) => ({ s, d: Math.hypot(s.x - bx, s.y - by) }))
      .sort((a, b) => a.d - b.d);
    const pressers = new Set([defending[0]?.s, defending[1]?.s]);

    for (const s of sims) {
      const side = s.p.team;
      const inPoss = side === possession;
      const [bAx, bAy] = toAtt(side, bx, by);
      let X: number;
      let Y: number;
      if (s.p.role === 'GOL') {
        X = clamp(s.slot.ax * L + (bAx - L / 2) * 0.12, 1.5 * k, 18 * k);
        Y = W / 2 + (bAy - W / 2) * 0.22;
      } else if (pressers.has(s)) {
        X = bAx - 1.5;
        Y = bAy;
      } else {
        const shiftX = (bAx - L / 2) * 0.4 + (inPoss ? 8 : -5) * k;
        X = s.slot.ax * L + shiftX;
        Y = s.slot.ay * W;
        Y += (bAy - Y) * 0.2;
        Y = W / 2 + (Y - W / 2) * (inPoss ? 1.08 : 0.84);
        for (const w of s.wander) {
          X += w.amp * fatigue * Math.sin((2 * Math.PI * t) / w.per + w.phX);
          Y += w.amp * fatigue * Math.sin((2 * Math.PI * t) / (w.per * 1.13) + w.phY);
        }
        if (s === holder) X += 5 * k; // conduz para frente
      }

      // corridas de alta intensidade (desmarques, recomposição)
      if (s.runLeft <= 0 && s !== holder && rng() < RUN_RATE[s.p.role] * cfg.runMul * fatigue) {
        s.runLeft = 3 + Math.floor(rng() * 3);
        s.runV = (7.3 + rng() * 2) * fatigue;
        const kRun = Math.max(k, 0.5);
        const dx = (inPoss ? 15 + rng() * 15 : -(10 + rng() * 15)) * kRun;
        const dy = inPoss ? gauss(rng) * 9 * kRun : (bAy - Y) * 0.5;
        const [ox, oy] = side === 'home' ? [dx, dy] : [-dx, -dy];
        s.runOffX = ox;
        s.runOffY = oy;
      }
      let [tx, ty] = fromAtt(side, X, Y);
      tx += s.runOffX;
      ty += s.runOffY;
      tx = clamp(tx, 0.5, L - 0.5);
      ty = clamp(ty, 0.5, W - 0.5);

      const running = s.runLeft > 0;
      const vmax = running ? s.runV : (pressers.has(s) ? 5.5 : 4.6) * fatigue;
      let dvx = (tx - s.x) * cfg.response;
      let dvy = (ty - s.y) * cfg.response;
      const dm = Math.hypot(dvx, dvy);
      if (running && dm > 0.5) {
        dvx = (dvx / dm) * vmax;
        dvy = (dvy / dm) * vmax;
      } else if (dm > vmax) {
        dvx = (dvx / dm) * vmax;
        dvy = (dvy / dm) * vmax;
      }
      // limite de aceleração (~4 m/s²)
      let ax = dvx - s.vx;
      let ay = dvy - s.vy;
      const am = Math.hypot(ax, ay);
      const amax = running ? 4.2 : 2.2;
      if (am > amax) {
        ax = (ax / am) * amax;
        ay = (ay / am) * amax;
      }
      s.vx += ax;
      s.vy += ay;
      const prevSpeed = s.speed;
      s.speed = Math.hypot(s.vx, s.vy);
      s.x = clamp(s.x + s.vx, 0, L);
      s.y = clamp(s.y + s.vy, 0, W);

      if (s.runLeft > 0) {
        s.runLeft--;
      } else {
        s.runOffX *= 0.85;
        s.runOffY *= 0.85;
      }

      // frequência cardíaca: segue a intensidade com inércia de ~20 s
      const intensity = Math.min(1, s.speed / 7 + Math.abs(s.speed - prevSpeed) / 6);
      const base = s.p.role === 'GOL' ? 0.22 : 0.36;
      const target = s.p.hrRest + (s.p.hrMax - s.p.hrRest) * (base + (0.98 - base) * Math.pow(intensity, 0.5));
      s.hr += (target - s.hr) * (1 - Math.exp(-1 / 12)) + gauss(rng) * 0.8;

      const r = raw.get(s.p.id)!;
      r.x[t] = s.x;
      r.y[t] = s.y;
      r.s[t] = s.speed;
      r.a[t] = s.speed - prevSpeed;
      r.hr[t] = s.hr;
    }

    // ---------------------------------------------------- eventos com bola
    const side = holder.p.team;
    const opp = other(side);
    const [hAx, hAy] = toAtt(side, holder.x, holder.y);
    const nearestOpp = teamOf(opp)
      .map((s) => ({ s, d: Math.hypot(s.x - holder.x, s.y - holder.y) }))
      .sort((a, b) => a.d - b.d)[0];

    // finalização
    const canShoot = holder.p.role !== 'GOL' && holder.p.role !== 'ZAG';
    if (canShoot && hAx > L - cfg.shotDist && Math.abs(hAy - W / 2) < W * cfg.shotWidth && rng() < cfg.shotProb) {
      const xg = xgModel(hAx, hAy);
      const goal = rng() < xg;
      const [gx, gy] = fromAtt(side, L, W / 2 + gauss(rng) * 2.5 * (cfg.goalHalf / 3.66));
      events.push({
        id: evId++, t, type: 'shot', playerId: holder.p.id, team: side,
        x: holder.x, y: holder.y, toX: gx, toY: gy, success: goal, xg, goal,
      });
      if (goal) resetKickoff(opp);
      else {
        holder = findRole(opp, 'GOL');
        passTimer = 3 + rng() * 3;
      }
      continue;
    }

    // desarme
    if (nearestOpp && nearestOpp.d < 2.5 && rng() < 0.16) {
      const won = rng() < 0.62;
      events.push({
        id: evId++, t, type: 'tackle', playerId: nearestOpp.s.p.id, team: opp,
        x: nearestOpp.s.x, y: nearestOpp.s.y, success: won,
      });
      if (won) {
        holder = nearestOpp.s;
        passTimer = 1 + rng() * 2;
        continue;
      }
    }

    // passe
    passTimer -= 1;
    if (passTimer <= 0) {
      const mates = teamOf(side).filter((s) => s !== holder);
      const weights = mates.map((m) => {
        const [mAx] = toAtt(side, m.x, m.y);
        const d = Math.hypot(m.x - holder.x, m.y - holder.y);
        const fwd = clamp((mAx - hAx) / (30 * k), -0.6, 1);
        return Math.exp(-d / (22 * Math.max(k, 0.4))) * (1 + fwd) * (m.p.role === 'GOL' ? 0.25 : 1);
      });
      const total = weights.reduce((a, b) => a + b, 0);
      let pick = rng() * total;
      let target = mates[0];
      for (let i = 0; i < mates.length; i++) {
        pick -= weights[i];
        if (pick <= 0) {
          target = mates[i];
          break;
        }
      }
      const dist = Math.hypot(target.x - holder.x, target.y - holder.y);
      const [tAx] = toAtt(side, target.x, target.y);
      const fwd = clamp((tAx - hAx) / (30 * k), 0, 1);
      const pressure = nearestOpp && nearestOpp.d < 3 ? 0.08 : 0;
      const pOk = clamp(0.95 - (0.0055 / Math.max(k, 0.4)) * dist - 0.07 * fwd - pressure, 0.4, 0.97);
      const ok = rng() < pOk;
      events.push({
        id: evId++, t, type: 'pass', playerId: holder.p.id, team: side,
        x: holder.x, y: holder.y, toX: target.x, toY: target.y, targetId: target.p.id, success: ok,
      });
      if (ok) {
        holder = target;
      } else {
        const interceptor = teamOf(opp)
          .map((s) => ({ s, d: Math.hypot(s.x - target.x, s.y - target.y) + Math.hypot(s.x - holder.x, s.y - holder.y) * 0.3 }))
          .sort((a, b) => a.d - b.d)[0].s;
        events.push({
          id: evId++, t, type: 'interception', playerId: interceptor.p.id, team: opp,
          x: interceptor.x, y: interceptor.y, success: true,
        });
        holder = interceptor;
      }
      passTimer = cfg.passMin + rng() * cfg.passSpread;
    }
  }

  // ---------------------------------------------------------- leituras por fonte
  const tracks: Record<string, PlayerTrack> = {};
  for (const s of sims) {
    const r = raw.get(s.p.id)!;
    const videoX = new Float32Array(N);
    const videoY = new Float32Array(N);
    const gpsX = new Float32Array(N);
    const gpsY = new Float32Array(N);
    const gpsSpeed = new Float32Array(N);
    const accel = new Float32Array(N);
    const load = new Float32Array(N);
    let occluded = 0;
    let biasX = 0;
    let biasY = 0;
    // cada colete tem um pequeno erro de calibração (±3%) — nenhuma fonte é perfeita
    const gain = 1 + (rng() - 0.5) * 0.06;
    for (let t = 0; t < N; t++) {
      // vídeo: oclusões de 2–14 s (aglomeração na área, câmera, saída de quadro)
      if (occluded > 0) occluded--;
      else if (rng() < 0.0045) occluded = 2 + Math.floor(rng() * 12);
      if (occluded > 0) {
        videoX[t] = NaN;
        videoY[t] = NaN;
      } else {
        videoX[t] = r.x[t] + gauss(rng) * 0.15;
        videoY[t] = r.y[t] + gauss(rng) * 0.15;
      }
      // GPS: viés que deriva devagar (AR(1)) — erro absoluto ~0,4 m, erro relativo pequeno
      biasX = 0.95 * biasX + gauss(rng) * 0.12;
      biasY = 0.95 * biasY + gauss(rng) * 0.12;
      gpsX[t] = r.x[t] + biasX;
      gpsY[t] = r.y[t] + biasY;
      gpsSpeed[t] = Math.max(0, r.s[t] * gain + gauss(rng) * 0.08);
      accel[t] = r.a[t] + gauss(rng) * 0.15;
      load[t] = Math.hypot(accel[t], r.s[t] * 0.35) * 0.2;
    }
    tracks[s.p.id] = {
      trueX: r.x,
      trueY: r.y,
      trueSpeed: r.s,
      videoX,
      videoY,
      gpsX,
      gpsY,
      gpsSpeed,
      accel,
      hr: r.hr,
      load,
      hasVideo: true,
      hasSensor: true,
      hasHr: true,
    };
  }

  const date = new Date(Date.UTC(2026, 10, 1 + (seed % 28), 19));
  return {
    id: `sim-${seed}`,
    seed,
    date: date.toISOString(),
    venue: 'Estádio Municipal (simulado)',
    kind: 'simulated',
    modality,
    length: L,
    width: W,
    duration: N,
    halfTime: cfg.half,
    teams: {
      home: { side: 'home', name: opts.home?.name ?? 'Atlético Serrano', short: opts.home?.short ?? 'ATS' },
      away: { side: 'away', name: 'União Litoral', short: 'UNL' },
    },
    players: sims.map((s) => s.p),
    tracks,
    ballX,
    ballY,
    possession: possessionArr,
    possessionKnown: true,
    sources: { video: true, sensor: true },
    events,
  };
}
