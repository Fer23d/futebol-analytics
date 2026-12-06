/**
 * Simulador de partida.
 *
 * Gera uma partida de 90 min fisicamente plausível (posições, velocidades, FC, eventos)
 * e, a partir dela, as leituras que cada FONTE real produziria — com seus defeitos:
 *   - Vídeo: posição precisa, mas some quando o atleta é encoberto ou sai do quadro.
 *   - Sensor: sempre presente, velocidade precisa (Doppler), posição com viés lento (~0,4 m),
 *     além de FC e aceleração, que o vídeo não mede.
 *
 * Determinístico pela `seed`: a mesma seed gera sempre a mesma partida.
 */
import type { Match, MatchEvent, Player, PlayerTrack, Role, TeamSide } from '../domain/types';

export const PITCH_L = 105;
export const PITCH_W = 68;
const DURATION = 90 * 60;
const HALF = 45 * 60;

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

/** Vagas da escalação do time da casa (4-3-3), na ordem de HOME_433. */
export const LINEUP_SLOTS: { role: Role; label: string; number: number }[] = [
  { role: 'GOL', label: 'Goleiro', number: 1 },
  { role: 'LAT', label: 'Lateral esquerdo', number: 2 },
  { role: 'ZAG', label: 'Zagueiro (esq.)', number: 3 },
  { role: 'ZAG', label: 'Zagueiro (dir.)', number: 4 },
  { role: 'LAT', label: 'Lateral direito', number: 6 },
  { role: 'VOL', label: 'Volante', number: 5 },
  { role: 'MEI', label: 'Meia (esq.)', number: 8 },
  { role: 'MEI', label: 'Meia (dir.)', number: 10 },
  { role: 'PON', label: 'Ponta esquerda', number: 7 },
  { role: 'PON', label: 'Ponta direita', number: 11 },
  { role: 'ATA', label: 'Centroavante', number: 9 },
];

/** Posição base (0..1) de cada vaga, para desenhar a escalação no campo. */
export const LINEUP_POS = HOME_433.map((s) => ({ ax: s.ax, ay: s.ay }));

/** Dados reais que substituem os simulados numa vaga da escalação. */
export interface LineupOverride {
  name: string;
  number: number;
  hrMax: number;
  hrRest: number;
}

export interface SimulateOptions {
  home?: { name: string; short: string; lineup: (LineupOverride | null)[] };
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

/** converte coordenada de ataque (time sempre atacando para a direita) para coordenada real */
function fromAtt(side: TeamSide, x: number, y: number): [number, number] {
  return side === 'home' ? [x, y] : [PITCH_L - x, PITCH_W - y];
}
const toAtt = fromAtt; // a transformação é a própria inversa

function xgModel(xAtt: number, yAtt: number) {
  const dx = PITCH_L - xAtt;
  const dy = yAtt - PITCH_W / 2;
  const d = Math.hypot(dx, dy);
  const half = 3.66;
  const angle = Math.atan2(2 * half * dx, dx * dx + dy * dy - half * half);
  const z = -1.9 + 1.5 * Math.max(angle, 0) - 0.1 * d;
  return 1 / (1 + Math.exp(-z));
}

export function simulateMatch(seed: number, opts: SimulateOptions = {}): Match {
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
    ['home', HOME_433],
    ['away', AWAY_442],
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
      const [x, y] = fromAtt(side, slot.ax * PITCH_L, slot.ay * PITCH_W);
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
          { amp: 3 + rng() * 2, per: 90 + rng() * 90 },
          { amp: 1.8 + rng() * 1.2, per: 30 + rng() * 30 },
          { amp: 0.8 + rng() * 0.8, per: 9 + rng() * 9 },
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

  const N = DURATION;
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
  const events: MatchEvent[] = [];
  let evId = 0;

  const findRole = (side: TeamSide, role: Role) => teamOf(side).find((s) => s.p.role === role)!;
  let holder: Sim = findRole('home', 'ATA');
  let passTimer = 2;

  const resetKickoff = (side: TeamSide) => {
    holder = findRole(side, 'ATA');
    holder.x = PITCH_L / 2;
    holder.y = PITCH_W / 2;
    passTimer = 1.5;
  };

  for (let t = 0; t < N; t++) {
    if (t === HALF) resetKickoff('away');
    const fatigue = 1 - 0.09 * (t / N);
    const possession = holder.p.team;
    const bx = holder.x;
    const by = holder.y;
    ballX[t] = bx;
    ballY[t] = by;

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
        X = clamp(s.slot.ax * PITCH_L + (bAx - PITCH_L / 2) * 0.12, 1.5, 18);
        Y = PITCH_W / 2 + (bAy - PITCH_W / 2) * 0.22;
      } else if (pressers.has(s)) {
        X = bAx - 1.5;
        Y = bAy;
      } else {
        const shiftX = (bAx - PITCH_L / 2) * 0.4 + (inPoss ? 8 : -5);
        X = s.slot.ax * PITCH_L + shiftX;
        Y = s.slot.ay * PITCH_W;
        Y += (bAy - Y) * 0.2;
        Y = PITCH_W / 2 + (Y - PITCH_W / 2) * (inPoss ? 1.08 : 0.84);
        for (const w of s.wander) {
          X += w.amp * fatigue * Math.sin((2 * Math.PI * t) / w.per + w.phX);
          Y += w.amp * fatigue * Math.sin((2 * Math.PI * t) / (w.per * 1.13) + w.phY);
        }
        if (s === holder) X += 5; // conduz para frente
      }

      // corridas de alta intensidade (desmarques, recomposição)
      if (s.runLeft <= 0 && s !== holder && rng() < RUN_RATE[s.p.role] * fatigue) {
        s.runLeft = 3 + Math.floor(rng() * 3);
        s.runV = (7.3 + rng() * 2) * fatigue;
        const dx = inPoss ? 15 + rng() * 15 : -(10 + rng() * 15);
        const dy = inPoss ? gauss(rng) * 9 : (bAy - Y) * 0.5;
        const [ox, oy] = side === 'home' ? [dx, dy] : [-dx, -dy];
        s.runOffX = ox;
        s.runOffY = oy;
      }
      let [tx, ty] = fromAtt(side, X, Y);
      tx += s.runOffX;
      ty += s.runOffY;
      tx = clamp(tx, 0.5, PITCH_L - 0.5);
      ty = clamp(ty, 0.5, PITCH_W - 0.5);

      const running = s.runLeft > 0;
      const vmax = running ? s.runV : (pressers.has(s) ? 5.5 : 4.6) * fatigue;
      let dvx = (tx - s.x) * 0.22;
      let dvy = (ty - s.y) * 0.22;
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
      s.x = clamp(s.x + s.vx, 0, PITCH_L);
      s.y = clamp(s.y + s.vy, 0, PITCH_W);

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
    if (canShoot && hAx > 82 && Math.abs(hAy - PITCH_W / 2) < 20 && rng() < 0.035) {
      const xg = xgModel(hAx, hAy);
      const goal = rng() < xg;
      const [gx, gy] = fromAtt(side, PITCH_L, PITCH_W / 2 + gauss(rng) * 2.5);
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
        const fwd = clamp((mAx - hAx) / 30, -0.6, 1);
        return Math.exp(-d / 22) * (1 + fwd) * (m.p.role === 'GOL' ? 0.25 : 1);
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
      const fwd = clamp((tAx - hAx) / 30, 0, 1);
      const pressure = nearestOpp && nearestOpp.d < 3 ? 0.08 : 0;
      const pOk = clamp(0.95 - 0.0055 * dist - 0.07 * fwd - pressure, 0.4, 0.97);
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
      passTimer = 2 + rng() * 5;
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
    };
  }

  const date = new Date(Date.UTC(2026, 10, 1 + (seed % 28), 19));
  return {
    id: `sim-${seed}`,
    seed,
    date: date.toISOString(),
    venue: 'Estádio Municipal (simulado)',
    duration: N,
    halfTime: HALF,
    teams: {
      home: { side: 'home', name: opts.home?.name ?? 'Atlético Serrano', short: opts.home?.short ?? 'ATS' },
      away: { side: 'away', name: 'União Litoral', short: 'UNL' },
    },
    players: sims.map((s) => s.p),
    tracks,
    ballX,
    ballY,
    events,
  };
}
