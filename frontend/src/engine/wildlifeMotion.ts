import type { wildlifeModels } from './wildlifeModels';

type Fish = ReturnType<ReturnType<typeof wildlifeModels>['fish']>;

export interface WildlifeThreat {
  x: number;
  y: number;
  z: number;
  speed: number;
  running: boolean;
  radius: number;
}

export interface WildlifeWaterQuery {
  isWater: (gx: number, gz: number) => boolean;
  isBlocked?: (x: number, z: number, radius: number) => boolean;
}

export interface FishPhysicsState {
  initialized: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  panic: number;
  swimPhase: number;
  liftPhase: number;
  cornered: boolean;
  radius: number;
}

export const FISH_BODY_RADIUS = 0.26;
const FISH_MARGIN_RADIUS = 0.23;

// Find an uninterrupted strip of water along the shore. Widen it only where
// every cell is wet: the entire turning ellipse stays off land and bridges.
export function swimRoute(x: number, z: number, slot: number, water: (x: number, z: number) => boolean) {
  function extent(dx: number, dz: number) {
    let n = 0;
    while (n < 2 && water(x + dx * (n + 1), z + dz * (n + 1))) n++;
    return n;
  }
  const left = extent(-1, 0),
    right = extent(1, 0),
    back = extent(0, -1),
    front = extent(0, 1);
  const horizontal = left + right === back + front ? slot % 2 === 0 : left + right > back + front;
  const low = horizontal ? -left : -back,
    high = horizontal ? right : front;
  function wide(side: number) {
    for (let i = low; i <= high; i++) {
      if (!water(x + (horizontal ? i : side), z + (horizontal ? side : i))) return 0;
    }
    return 1;
  }
  const a = wide(-1),
    b = wide(1);
  const long = (high - low) * 0.5 + 0.26,
    short = (a + b) * 0.5 + 0.19;
  const center = (high + low) * 0.5,
    shift = (b - a) * 0.5;
  return {
    cx: x + (horizontal ? center : shift),
    cz: z + (horizontal ? shift : center),
    rx: horizontal ? long : short,
    rz: horizontal ? short : long,
    speed: (0.68 + (slot % 4) * 0.105) / Math.max(0.45, long),
    phase: slot * 2.13,
    depth: 0.16 + (slot % 3) * 0.023,
  };
}

export type Swimmer = Fish & {
  route: ReturnType<typeof swimRoute>;
  phys?: FishPhysicsState;
  retryAt?: number;
};

function isSwimmablePoint(x: number, z: number, query: WildlifeWaterQuery, margin = FISH_MARGIN_RADIUS): boolean {
  const gx = Math.round(x);
  const gz = Math.round(z);
  if (!query.isWater(gx, gz)) return false;
  if (
    !query.isWater(Math.round(x + margin), gz) ||
    !query.isWater(Math.round(x - margin), gz) ||
    !query.isWater(gx, Math.round(z + margin)) ||
    !query.isWater(gx, Math.round(z - margin))
  ) {
    return false;
  }
  if (query.isBlocked && query.isBlocked(x, z, FISH_BODY_RADIUS)) return false;
  return true;
}

function createInitialFishState(route: Swimmer['route'], time: number): FishPhysicsState {
  const t = time * route.speed + route.phase;
  const angle = t + 0.16 * Math.sin(2 * t);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const vx = -route.rx * s * route.speed;
  const vz = route.rz * c * route.speed;
  return {
    initialized: true,
    x: route.cx + c * route.rx,
    z: route.cz + s * route.rz,
    vx,
    vz,
    yaw: Math.atan2(vx, vz),
    panic: 0,
    swimPhase: route.phase,
    liftPhase: route.phase,
    cornered: false,
    radius: FISH_BODY_RADIUS,
  };
}

// Direções de busca (radianos) para desviar suavemente de margens, rochas e muros
const STEER_OFFSETS = [0, 0.45, -0.45, 0.9, -0.9, 1.35, -1.35, 1.85, -1.85, Math.PI];

function shortestAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Atualiza a natação física de um peixe:
 * - Quando tranquilo, acompanha suavemente a rota na água.
 * - Quando um personagem anda ou corre por perto, acelera e foge na direção oposta,
 *   desviando de margens, pontes, pedras e muros sem sair da água.
 * - Mantém separação física contra outros peixes e contra personagens (evita atravessar).
 */
export function swim(
  fish: Swimmer,
  time: number,
  waterY: number,
  dt = 0,
  threats?: readonly WildlifeThreat[],
  waterQuery?: WildlifeWaterQuery,
  peers?: readonly Swimmer[]
) {
  const { group, route, tailPivot, finL, finR, bodyMesh } = fish;
  const { cx, cz, rx, rz, speed, phase, depth } = route;

  // Fallback puramente paramétrico (caso chamado sem waterQuery)
  if (!waterQuery) {
    const t = time * speed + phase;
    const angle = t + 0.16 * Math.sin(2 * t);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const vx = -rx * s;
    const vz = rz * c;
    const stride = Math.hypot(vx, vz) * speed;
    const wave = time * (7.2 + speed) + phase + 0.62 * Math.sin(2 * t);
    const lift = time * 1.76 + phase;
    group.position.set(cx + c * rx, waterY - depth + 0.031 * Math.sin(lift), cz + s * rz);
    group.rotation.set(
      -0.095 * Math.cos(lift),
      Math.atan2(vx, vz) + 0.053 * Math.sin(wave),
      -0.16 / (0.55 + stride) + 0.04 * Math.sin(wave),
      'YXZ'
    );
    const amplitude = 0.63 + 0.34 * stride;
    const weights = bodyMesh.morphTargetInfluences!;
    weights[0] = Math.sin(wave) * amplitude;
    weights[1] = Math.cos(wave) * amplitude;
    tailPivot.position.x = 0.061 * weights[0];
    tailPivot.rotation.y = -amplitude * 0.63 * Math.sin(wave - 0.78);
    finL.rotation.x = 0.18 + 0.31 * Math.sin(wave * 0.68);
    finR.rotation.x = -finL.rotation.x;
    return;
  }

  const safeDt = Math.max(0, Math.min(dt, 0.05));
  if (fish.retryAt !== undefined && time < fish.retryAt) return;
  let st = fish.phys;
  if (!st || !st.initialized || !isSwimmablePoint(st.x, st.z, waterQuery)) {
    st = createInitialFishState(route, time);
    if (!isSwimmablePoint(st.x, st.z, waterQuery)) {
      // Start on a free stretch of the route rather than steering into the obstruction.
      for (let k = 1; k <= 16; k++) {
        const candidate = createInitialFishState(route,time+k*Math.PI/(8*speed));
        if (isSwimmablePoint(candidate.x,candidate.z,waterQuery)) {
          st = candidate;
          break;
        }
      }
      if (!isSwimmablePoint(st.x,st.z,waterQuery)) {
        // A rampa pode cobrir até o centro de um canal estreito.
        st.x = cx;
        st.z = cz;
        if (!isSwimmablePoint(cx,cz,waterQuery)) {
          group.visible = false;
          fish.phys = undefined;
          fish.retryAt = time + .5;
          return;
        }
      }
    }
    if (fish.retryAt !== undefined) {
      group.visible = true;
      fish.retryAt = undefined;
    }
    fish.phys = st;
  }

  // 1) Detecta personagens próximos (andando, correndo ou dentro da água)
  let fleeX = 0;
  let fleeZ = 0;
  let maxThreatPanic = 0;
  let strongestRun = false;

  if (threats && threats.length > 0) {
    for (let i = 0; i < threats.length; i += 1) {
      const th = threats[i];
      // Ignora ameaças muito acima da água (ex.: ponte muito alta ou penhasco distante)
      if (Math.abs(th.y - waterY) > 2.4) continue;
      const dx = st.x - th.x;
      const dz = st.z - th.z;
      const dist = Math.hypot(dx, dz);
      const isRunning = th.running || th.speed > 2.85;
      const isWalking = !isRunning && th.speed > 0.25;
      const alertRange = isRunning ? 5.6 : isWalking ? 3.8 : 1.55;
      if (dist >= alertRange) continue;

      const closeness = 1 - dist / alertRange;
      const intensity = isRunning
        ? Math.min(1, 0.55 + closeness * 0.85)
        : isWalking
          ? Math.min(0.92, 0.35 + closeness * 0.75)
          : Math.min(0.65, closeness * 0.85);
      if (intensity > maxThreatPanic) {
        maxThreatPanic = intensity;
        strongestRun = isRunning;
      }

      const invDist = dist > 0.001 ? 1 / dist : 1;
      const weight = (0.4 + closeness * 1.6) * (isRunning ? 1.5 : 1);
      fleeX += (dist > 0.001 ? dx * invDist : Math.sin(st.yaw)) * weight;
      fleeZ += (dist > 0.001 ? dz * invDist : Math.cos(st.yaw)) * weight;
    }
  }

  // Sobe o pânico instantaneamente ao se assustar e acalma suavemente depois que o perigo passa
  if (maxThreatPanic > st.panic) {
    st.panic += (maxThreatPanic - st.panic) * (1 - Math.exp(-7 * safeDt));
  } else {
    st.panic = Math.max(0, st.panic - safeDt * 0.42);
  }

  // 2) Calcula direção e velocidade desejada (fuga acelerada vs patrulha tranquila)
  const baseCruiseSpeed = Math.max(0.55, Math.min(1.05, Math.max(rx, rz) * speed * 1.05));
  let desiredDirX: number;
  let desiredDirZ: number;
  let desiredSpeed: number;

  const fleeLen = Math.hypot(fleeX, fleeZ);
  if (fleeLen > 0.01 && st.panic > 0.08) {
    const rawAngle = Math.atan2(fleeX, fleeZ);
    const probeDist = Math.min(1.35, 0.55 + st.panic * 0.75);
    let chosenAngle = rawAngle;
    let foundClear = false;
    for (let i = 0; i < STEER_OFFSETS.length; i += 1) {
      const cand = rawAngle + STEER_OFFSETS[i];
      const px = st.x + Math.sin(cand) * probeDist;
      const pz = st.z + Math.cos(cand) * probeDist;
      const midX = st.x + Math.sin(cand) * (probeDist * 0.5);
      const midZ = st.z + Math.cos(cand) * (probeDist * 0.5);
      if (isSwimmablePoint(midX, midZ, waterQuery) && isSwimmablePoint(px, pz, waterQuery)) {
        chosenAngle = cand;
        foundClear = true;
        break;
      }
    }
    if (!foundClear) {
      // Espaço apertado: busca um passo curto em qualquer direção livre
      for (let i = 0; i < STEER_OFFSETS.length; i += 1) {
        const cand = rawAngle + STEER_OFFSETS[i];
        if (isSwimmablePoint(st.x + Math.sin(cand) * 0.35, st.z + Math.cos(cand) * 0.35, waterQuery)) {
          chosenAngle = cand;
          break;
        }
      }
    }
    desiredDirX = Math.sin(chosenAngle);
    desiredDirZ = Math.cos(chosenAngle);
    // Fuga curta com aceleração progressiva.
    const maxFleeSpeed = strongestRun ? 3.45 : 2.55;
    desiredSpeed = baseCruiseSpeed + (maxFleeSpeed - baseCruiseSpeed) * Math.min(1, st.panic * 1.15);
  } else {
    // Volta suavemente à rota natural de nado na água
    const t = time * speed + phase;
    const angle = t + 0.16 * Math.sin(2 * t);
    const targetX = cx + Math.cos(angle) * rx;
    const targetZ = cz + Math.sin(angle) * rz;
    const toX = targetX - st.x;
    const toZ = targetZ - st.z;
    const toDist = Math.hypot(toX, toZ);
    if (toDist > 0.08) {
      desiredDirX = toX / toDist;
      desiredDirZ = toZ / toDist;
      const catchUpBoost = Math.min(1.85, 1 + Math.max(0, toDist - 0.6) * 0.45);
      desiredSpeed = baseCruiseSpeed * catchUpBoost * (1 + st.panic * 1.4);
    } else {
      desiredDirX = Math.sin(st.yaw);
      desiredDirZ = Math.cos(st.yaw);
      desiredSpeed = baseCruiseSpeed;
    }
  }

  // Separação física suave entre peixes para não se atravessarem
  if (peers && peers.length > 1) {
    let sepX = 0;
    let sepZ = 0;
    const minPeerDist = FISH_BODY_RADIUS * 2.15;
    for (let i = 0; i < peers.length; i += 1) {
      const other = peers[i];
      if (other === fish || !other.phys || !other.group.visible) continue;
      const dx = st.x - other.phys.x;
      const dz = st.z - other.phys.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minPeerDist) {
        const push = (minPeerDist - d) / minPeerDist;
        sepX += (dx / d) * push * 1.4;
        sepZ += (dz / d) * push * 1.4;
      }
    }
    if (sepX !== 0 || sepZ !== 0) {
      desiredDirX += sepX;
      desiredDirZ += sepZ;
      const len = Math.hypot(desiredDirX, desiredDirZ) || 1;
      desiredDirX /= len;
      desiredDirZ /= len;
    }
  }

  // Turn before accelerating: the fish cannot slide sideways through a U-turn.
  const turn = shortestAngleDiff(Math.atan2(desiredDirX, desiredDirZ), st.yaw);
  const maxTurn = (4.5 + 3.4 * st.panic) * safeDt;
  const steering = Math.max(-maxTurn, Math.min(maxTurn, turn));
  st.yaw += steering;
  const cruise = desiredSpeed * (0.17 + 0.83 * Math.max(0, Math.cos(turn)));
  const previous = Math.hypot(st.vx, st.vz);
  const velocity = previous + Math.max(-11 * safeDt, Math.min(7 * safeDt, cruise - previous));
  st.vx = Math.sin(st.yaw) * velocity;
  st.vz = Math.cos(st.yaw) * velocity;

  // 4) Movimento com colisão física contra margens, pontes, pedras e muros (wall-slide)
  const nextX = st.x + st.vx * safeDt;
  const nextZ = st.z + st.vz * safeDt;
  if (isSwimmablePoint(nextX, nextZ, waterQuery)) {
    st.x = nextX;
    st.z = nextZ;
  } else if (isSwimmablePoint(nextX, st.z, waterQuery)) {
    st.x = nextX;
    st.vz = 0;
  } else if (isSwimmablePoint(st.x, nextZ, waterQuery)) {
    st.z = nextZ;
    st.vx = 0;
  } else {
    st.vx = st.vz = 0;
  }

  // 5) Separação física rígida contra personagens na água (impede atravessar o peixe!)
  st.cornered = false;
  if (threats && threats.length > 0) {
    for (let i = 0; i < threats.length; i += 1) {
      const th = threats[i];
      if (Math.abs(th.y - waterY) > 0.85) continue;
      const dx = st.x - th.x;
      const dz = st.z - th.z;
      const dist = Math.hypot(dx, dz);
      const minSep = th.radius + st.radius + 0.04;
      if (dist >= minSep) continue;

      st.panic = 1;
      const pushDist = Math.min(minSep - dist + 0.01, safeDt * 3.4);
      const baseAng = dist > 0.001 ? Math.atan2(dx, dz) : st.yaw;
      let escaped = false;
      for (let k = 0; k < STEER_OFFSETS.length; k += 1) {
        const ang = baseAng + STEER_OFFSETS[k];
        const candX = st.x + Math.sin(ang) * pushDist;
        const candZ = st.z + Math.cos(ang) * pushDist;
        if (isSwimmablePoint(candX, candZ, waterQuery)) {
          st.x = candX;
          st.z = candZ;

          escaped = true;
          break;
        }
      }
      if (!escaped) {
        st.cornered = true;
      }
    }
  }

  // 6) Orientação e animação orgânica da cauda/corpo (batida acelerada durante a fuga!)
  const curSpeed = Math.hypot(st.vx, st.vz);
  st.swimPhase += safeDt * (6.4 + curSpeed * 2.6 + st.panic * 1.5);
  st.liftPhase += safeDt * (1.76 + st.panic * .5);
  const wave = st.swimPhase;
  const lift = st.liftPhase;
  const fleeDive = st.panic * 0.045;
  const bob = (0.031 - st.panic * 0.012) * Math.sin(lift);

  group.position.set(st.x, waterY - depth - fleeDive + bob, st.z);
  group.rotation.set(
    -0.095 * Math.cos(lift) + st.panic * 0.06,
    st.yaw + (0.035 + st.panic * 0.009) * Math.sin(wave),
    -.13 * Math.sin(turn) + .028 * Math.sin(wave),
    'YXZ'
  );

  const amplitude = Math.min(1.08, 0.56 + 0.145 * curSpeed + st.panic * 0.06);
  const weights = bodyMesh.morphTargetInfluences!;
  weights[0] = Math.sin(wave) * amplitude;
  weights[1] = Math.cos(wave) * amplitude;
  tailPivot.position.x = 0.061 * weights[0];
  tailPivot.rotation.y = -amplitude * 0.63 * Math.sin(wave - 0.78);
  finL.rotation.x = 0.18 + (0.31 + st.panic * 0.22) * Math.sin(wave * 0.68);
  finR.rotation.x = -finL.rotation.x;
}

export interface BirdDropPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotZ: number;
  bounces: number;
  landed: boolean;
  elapsed: number;
}

export function createBirdDropPhysics(
  startX: number,
  startY: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  fallMs: number
): BirdDropPhysicsState {
  const durSec = Math.max(0.45, fallMs / 1000);
  return {
    x: startX,
    y: startY,
    z: startZ,
    vx: (targetX - startX) / durSec,
    vy: 0.65,
    vz: (targetZ - startZ) / durSec,
    rotX: 0,
    rotZ: 0,
    bounces: 0,
    landed: false,
    elapsed: 0,
  };
}

/**
 * Simulação física de queda balística de ave abatida:
 * - Gravidade real (-9.8 m/s²), colisão contínua contra muros/obstáculos (rebote lateral sem atravessar),
 * - Quique amortecido ao tocar o chão e convergência suave para o ponto livre validado pelo servidor.
 */
export function stepBirdDropPhysics(
  state: BirdDropPhysicsState,
  dt: number,
  targetX: number,
  targetZ: number,
  restY: number,
  inWater: boolean,
  isBlocked: (x: number, z: number, radius: number) => boolean
): void {
  const safeDt = Math.min(dt, 0.05);
  state.elapsed += safeDt;

  if (state.landed) {
    // Acomoda suavemente na posição final exata (sem pular para dentro de obstáculos)
    const settleK = 1 - Math.exp(-8 * safeDt);
    const nx = state.x + (targetX - state.x) * settleK;
    const nz = state.z + (targetZ - state.z) * settleK;
    if (!isBlocked(nx, nz, 0.34)) {
      state.x = nx;
      state.z = nz;
    } else {
      state.x = targetX;
      state.z = targetZ;
    }
    state.y = restY;
    state.rotX += (0.22 - state.rotX) * settleK;
    state.rotZ += (1.42 - state.rotZ) * settleK;
    return;
  }

  // Gravidade real + leve atração para convergir ao ponto de pouso livre calculado pelo servidor
  state.vy -= 9.8 * safeDt;
  const pull = state.bounces > 0 ? 4.5 : 1.6;
  state.vx += (targetX - state.x) * pull * safeDt;
  state.vz += (targetZ - state.z) * pull * safeDt;
  const airDrag = Math.exp(-(state.bounces > 0 ? 3.2 : 0.75) * safeDt);
  state.vx *= airDrag;
  state.vz *= airDrag;

  // Integração horizontal com colisão física contra muros/paredes/rochas
  const nextX = state.x + state.vx * safeDt;
  const nextZ = state.z + state.vz * safeDt;
  const birdRadius = 0.36;

  // Só testa bloqueio horizontal quando a ave já desceu perto da altura de muros/estruturas
  const nearObstacles = state.y <= restY + 3.4;
  if (!nearObstacles || !isBlocked(nextX, nextZ, birdRadius)) {
    state.x = nextX;
    state.z = nextZ;
  } else {
    const canX = !isBlocked(nextX, state.z, birdRadius);
    const canZ = !isBlocked(state.x, nextZ, birdRadius);
    if (canX) {
      state.x = nextX;
      state.vz = -state.vz * 0.45;
    } else if (canZ) {
      state.z = nextZ;
      state.vx = -state.vx * 0.45;
    } else {
      // Empurra na direção do ponto livre de pouso caso já esteja encostada no muro
      const dx = targetX - state.x;
      const dz = targetZ - state.z;
      const len = Math.hypot(dx, dz) || 1;
      state.vx = (dx / len) * 2.2;
      state.vz = (dz / len) * 2.2;
      state.x += state.vx * safeDt;
      state.z += state.vz * safeDt;
    }
  }

  state.y += state.vy * safeDt;
  // Fold onto one flank without unwinding several full turns on landing.
  const tilt = 1 - Math.exp(-3.6 * safeDt);
  state.rotX += (0.22 + 0.5 * Math.exp(-state.elapsed * 2) - state.rotX) * tilt;
  state.rotZ += (1.42 - state.rotZ) * tilt;

  if (state.y <= restY) {
    state.y = restY;
    if (!inWater && state.bounces < 2 && Math.abs(state.vy) > 1.35) {
      state.bounces += 1;
      state.vy = Math.abs(state.vy) * 0.28;
      state.vx *= 0.48;
      state.vz *= 0.48;
    } else {
      state.vy = 0;
      state.vx = 0;
      state.vz = 0;
      state.landed = true;
    }
  }
}
