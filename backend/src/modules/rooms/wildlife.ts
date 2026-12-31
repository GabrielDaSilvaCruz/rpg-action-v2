import type { RoomState } from './npc-ai/npc-ai.types';
import type { WildlifeTarget } from './archery';

// Stable slots shared by everyone in a scene. Never take an item name or a
// respawn key directly from the client.
export const wildlifeNames = {
  bird: ['Arara Rubra', 'Falcão do Vale', 'Gaivota da Baía', 'Tucano Solar',
    'Faisão Dourado', 'Azulão Celeste', 'Beija-flor de Jade', 'Fênix do Poente'],
  fish: ['Peixe da Baía', 'Truta Dourada', 'Salmão Ancestral', 'Carpa Koi',
    'Peixe-Lua', 'Peixe-Mandarim', 'Peixe-Leão', 'Betta Celeste'],
};

const SOLID_TILE_PROPS_LARGE = new Set([
  'fireplace', 'fountain', 'tree', 'rock', 'table', 'wall',
  'bookshelf', 'bed', 'statue', 'altar', 'well', 'campfire', 'crate',
]);
const SOLID_TILE_PROPS_SMALL = new Set([
  'brazier', 'pillar', 'chest', 'barrel', 'anvil', 'bench',
  'chair', 'torch', 'grave', 'stump', 'bush',
]);

function isArchOrDoorway(mini: any): boolean {
  if (!mini?.isPropOnly || mini.collision !== false) return false;
  const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''}`.toLowerCase();
  return (
    sig.includes('wall_arch') ||
    sig.includes('wall_plaster_door') ||
    sig.includes('dungeon/arch') ||
    sig.includes('q-home-wall-arch') ||
    sig.includes('q-home-wall-door') ||
    sig.includes('q-dungeon-arch')
  );
}

function normalizeDim(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(8, Math.max(0.35, val));
}

function rotatedHalfExtents(width: number, depth: number, rotationY: number) {
  const rot = Number.isFinite(rotationY) ? rotationY : 0;
  const cos = Math.abs(Math.cos(rot));
  const sin = Math.abs(Math.sin(rot));
  return {
    halfW: (cos * width + sin * depth) * 0.5,
    halfD: (sin * width + cos * depth) * 0.5,
  };
}

/**
 * Checa colisão física real contra muros, paredes rotacionadas, casas, rochas,
 * pilares de arcos/portas, tiles bloqueados e props de tile sólidos.
 */
export function isWildlifeLandingBlocked(
  board: RoomState,
  x: number,
  z: number,
  radius = 0.42
): boolean {
  const cols = Number(board.cols) || 20;
  const rows = Number(board.rows) || 20;
  if (x < -0.32 + radius || x > cols - 0.68 - radius || z < -0.32 + radius || z > rows - 0.68 - radius) {
    return true;
  }

  const tiles = board.tiles || {};
  const minCx = Math.floor(x - 0.5 - radius);
  const maxCx = Math.ceil(x + 0.5 + radius);
  const minCz = Math.floor(z - 0.5 - radius);
  const maxCz = Math.ceil(z + 0.5 + radius);
  for (let cx = minCx; cx <= maxCx; cx += 1) {
    if (cx < 0 || cx >= cols) continue;
    for (let cz = minCz; cz <= maxCz; cz += 1) {
      if (cz < 0 || cz >= rows) continue;
      const tile = tiles[`${cx},${cz}`];
      if (!tile) continue;
      if (tile.collision === true && tile.terrain !== 'water') {
        if (Math.abs(x - cx) < 0.5 + radius && Math.abs(z - cz) < 0.5 + radius) return true;
      } else if (tile.collision !== false && tile.prop && tile.prop !== 'none') {
        const propHalf = SOLID_TILE_PROPS_LARGE.has(tile.prop)
          ? 0.44
          : SOLID_TILE_PROPS_SMALL.has(tile.prop)
            ? 0.34
            : 0;
        if (propHalf > 0 && Math.abs(x - cx) < propHalf + radius && Math.abs(z - cz) < propHalf + radius) {
          return true;
        }
      }
    }
  }

  const now = Date.now();
  for (const m of Object.values(board.miniatures || {}) as any[]) {
    if (!m || !m.isPropOnly || m.pickupItem) continue;
    if (Math.abs(x - m.x) > 5.8 || Math.abs(z - m.z) > 5.8) continue;
    if (m.adventureStation?.kind === 'mining' && (m.adventureStation.respawnsAt ?? 0) > now) continue;

    if (isArchOrDoorway(m)) {
      const rot = Number.isFinite(m.rotationY) ? m.rotationY : 0;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const pillar = rotatedHalfExtents(0.38, 0.48, rot);
      const p1x = m.x - cosR * 0.78;
      const p1z = m.z + sinR * 0.78;
      const p2x = m.x + cosR * 0.78;
      const p2z = m.z - sinR * 0.78;
      if (
        (Math.abs(x - p1x) < pillar.halfW + radius && Math.abs(z - p1z) < pillar.halfD + radius) ||
        (Math.abs(x - p2x) < pillar.halfW + radius && Math.abs(z - p2z) < pillar.halfD + radius)
      ) {
        return true;
      }
      continue;
    }

    if (m.collision === false) continue;
    const fp = Number(m.footprint) || 1;
    const sc = Number(m.scaleMultiplier) || 1;
    const baseW = normalizeDim(m.collisionWidth, fp * Math.max(1, sc));
    const baseD = normalizeDim(m.collisionDepth, fp * Math.max(1, sc));
    const { halfW, halfD } = rotatedHalfExtents(baseW, baseD, Number(m.rotationY) || 0);
    if (Math.abs(x - m.x) < halfW + radius && Math.abs(z - m.z) < halfD + radius) {
      return true;
    }
  }
  return false;
}

function groundHeightAt(board: RoomState, x: number, z: number): number {
  const tile = board.tiles?.[`${Math.round(x)},${Math.round(z)}`];
  if (!tile || tile.terrain === 'void') return 0;
  return (
    (Number(tile.elevation) || 0) * 0.45 +
    (tile.prop === 'bridge' ? 0.28 : tile.terrain === 'water' || tile.terrain === 'lava' ? 0.06 : 0.14)
  );
}

/**
 * Simula fisicamente a queda balística de uma ave abatida (gravidade + deriva + rebote
 * contra faces de muros/paredes/rochas) e garante um ponto de pouso 100% fora de muros.
 */
export function resolveBirdFallLanding(
  board: RoomState,
  startX: number,
  startY: number,
  startZ: number,
  fromX: number,
  fromZ: number
): { landX: number; landZ: number; fallMs: number } {
  const cols = Number(board.cols) || 20;
  const rows = Number(board.rows) || 20;
  const clampX = (v: number) => Math.max(0.45, Math.min(cols - 1.45, v));
  const clampZ = (v: number) => Math.max(0.45, Math.min(rows - 1.45, v));

  const hdx = startX - fromX;
  const hdz = startZ - fromZ;
  const hLen = Math.hypot(hdx, hdz) || 1;
  const dirX = hdx / hLen;
  const dirZ = hdz / hLen;

  // Simulação balística com colisão lateral contra muros/paredes
  const birdRadius = 0.42;
  const dt = 0.025;
  let x = clampX(startX);
  let y = Math.max(startY, groundHeightAt(board, x, startZ) + 0.6);
  let z = clampZ(startZ);
  let vx = dirX * 1.1;
  let vy = 0.65;
  let vz = dirZ * 1.1;
  let elapsed = 0;

  for (let step = 0; step < 96; step += 1) {
    elapsed += dt;
    vy -= 9.8 * dt;
    const drag = Math.exp(-0.75 * dt);
    vx *= drag;
    vz *= drag;

    const nx = clampX(x + vx * dt);
    const nz = clampZ(z + vz * dt);
    const groundY = groundHeightAt(board, x, z);

    // Perto da altura de muros/estruturas, testa colisão horizontal com rebote real
    if (y <= groundY + 3.6 && isWildlifeLandingBlocked(board, nx, nz, birdRadius)) {
      const canX = !isWildlifeLandingBlocked(board, nx, z, birdRadius);
      const canZ = !isWildlifeLandingBlocked(board, x, nz, birdRadius);
      if (canX) {
        x = nx;
        vz = -vz * 0.45;
      } else if (canZ) {
        z = nz;
        vx = -vx * 0.45;
      } else {
        // Rebate de volta na direção do caçador para não ficar encravada no muro
        vx = -dirX * 1.4;
        vz = -dirZ * 1.4;
      }
    } else {
      x = nx;
      z = nz;
    }

    y += vy * dt;
    const nextGroundY = groundHeightAt(board, x, z);
    if (y <= nextGroundY + 0.075) {
      y = nextGroundY + 0.075;
      break;
    }
  }

  let landX = clampX(x);
  let landZ = clampZ(z);

  // Garantia absoluta: se caiu exatamente sobre o topo de um muro/telhado, desliza para
  // o ponto livre mais próximo em espiral 360°, priorizando o lado voltado ao caçador.
  if (isWildlifeLandingBlocked(board, landX, landZ, birdRadius)) {
    const towardHunterAngle = Math.atan2(-dirX, -dirZ);
    let found = false;
    for (let ring = 1; ring <= 14 && !found; ring += 1) {
      const dist = ring * 0.45;
      const samples = 16;
      for (let i = 0; i < samples; i += 1) {
        // Explora simetricamente a partir da direção voltada ao caçador
        const side = i % 2 === 0 ? 1 : -1;
        const stepIdx = Math.ceil(i / 2);
        const angle = towardHunterAngle + side * (stepIdx * (Math.PI * 2 / samples));
        const candX = clampX(landX + Math.sin(angle) * dist);
        const candZ = clampZ(landZ + Math.cos(angle) * dist);
        if (!isWildlifeLandingBlocked(board, candX, candZ, birdRadius)) {
          landX = candX;
          landZ = candZ;
          found = true;
          break;
        }
      }
    }
  }

  const dropHeight = Math.max(0.6, startY - groundHeightAt(board, landX, landZ));
  const fallMs = Math.max(520, Math.min(1450, Math.round(Math.max(elapsed, Math.sqrt((2 * dropHeight) / 9.8)) * 1000)));
  return { landX, landZ, fallMs };
}

/**
 * Garante que um peixe abatido boie em água livre, sem encravar em pedra, pilar ou muro.
 */
export function resolveFishDropLanding(
  board: RoomState,
  startX: number,
  startZ: number
): { landX: number; landZ: number } {
  const cols = Number(board.cols) || 20;
  const rows = Number(board.rows) || 20;
  const clampX = (v: number) => Math.max(0.35, Math.min(cols - 1.35, v));
  const clampZ = (v: number) => Math.max(0.35, Math.min(rows - 1.35, v));
  const isWater = (x: number, z: number) => {
    const t = board.tiles?.[`${Math.round(x)},${Math.round(z)}`];
    return t?.terrain === 'water' && t.prop !== 'bridge';
  };
  const fx = clampX(startX);
  const fz = clampZ(startZ);
  const fishRadius = 0.3;
  if (isWater(fx, fz) && !isWildlifeLandingBlocked(board, fx, fz, fishRadius)) {
    return { landX: fx, landZ: fz };
  }
  for (let ring = 1; ring <= 8; ring += 1) {
    const dist = ring * 0.35;
    for (let i = 0; i < 16; i += 1) {
      const ang = (i * Math.PI * 2) / 16;
      const candX = clampX(fx + Math.sin(ang) * dist);
      const candZ = clampZ(fz + Math.cos(ang) * dist);
      if (isWater(candX, candZ) && !isWildlifeLandingBlocked(board, candX, candZ, fishRadius)) {
        return { landX: candX, landZ: candZ };
      }
    }
  }
  return { landX: fx, landZ: fz };
}

function isConnectedWaterCell(
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  water: (a: number, b: number) => boolean,
  maxSteps = 14
): boolean {
  if (!water(goalX, goalZ)) return false;
  if (startX === goalX && startZ === goalZ) return true;
  if (Math.abs(goalX - startX) + Math.abs(goalZ - startZ) > maxSteps) return false;

  const visited = new Set<string>([`${startX},${startZ}`]);
  const queue: Array<[number, number, number]> = [[startX, startZ, 0]];
  let head = 0;
  const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (head < queue.length) {
    const [cx, cz, dist] = queue[head++];
    if (dist >= maxSteps) continue;
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx === goalX && nz === goalZ) return true;
      const key = `${nx},${nz}`;
      if (visited.has(key) || !water(nx, nz)) continue;
      visited.add(key);
      queue.push([nx, nz, dist + 1]);
    }
  }
  return false;
}

export function resolveWildlife(board: RoomState, target: WildlifeTarget, magic: boolean,
  shot?: { x:number; y:number; z:number; speed:number }
): (WildlifeTarget & { heading?:number }) | undefined {
  const { id, kind, x, y, z } = target;
  let hitY = y;
  const slot = Number(id.split(':')[1]);
  if (!Number.isInteger(slot) || slot < 0 || id !== `${kind}:${slot}`) return;
  const { cols, rows, tiles } = board;
  if (kind === 'bird') {
    if (!['sunny', 'sunset', 'fog', 'snow'].includes(String(board.environment || 'sunny'))) return;
    const anchors = Object.values(board.miniatures).filter((m) =>
      !m.pickupItem && /pássaro|passaro|bird/i.test([m.assetId, m.remoteUrl, m.name].join(' '))
    );
    if (slot >= Math.min(10, 8 + anchors.length)) return;
    const anchor = anchors[slot - 8];
    const cx = anchor ? anchor.x : (cols - 1) * (0.28 + ((slot * 0.37) % 0.48));
    const cz = anchor ? anchor.z : (rows - 1) * (0.28 + ((slot * 0.53) % 0.48));
    const rx = anchor ? 2.5 + (slot % 3) * 0.9 : Math.min(4.5 + (slot % 4) * 2, cols * 0.26);
    const rz = anchor ? 2.2 + (slot % 2) * 0.8 : Math.min(4 + ((slot + 2) % 4) * 1.8, rows * 0.26);
    const elevation = Number(tiles[`${Math.round(cx)},${Math.round(cz)}`]?.elevation) || 0;
    const height = elevation * 0.45 + (anchor ? 9.2 + (slot % 3) * 1.1 : 8.2 + (slot % 5) * 1.15);
    const local = tiles[`${Math.round(x)},${Math.round(z)}`];
    const flightFloor = (Number(local?.elevation)||0)*.45 + 5.6;
    if (Math.abs(Math.hypot((x - cx) / rx, (z - cz) / rz) - 1) > 0.08 || Math.abs(y - Math.max(height,flightFloor)) > 1.25) return;
    if (shot) {
      // Intercept the same ellipse rendered by the client. Recompute travel
      // time as the bird moves toward or away from the shooter.
      const phase = Math.atan2((z-cz)/rz, (x-cx)/rx);
      const dir = slot%2 === 0 ? 1 : -1;
      const omega = (.18+slot%4*.044)*1.18*dir;
      let px=x, pz=z, py=y, angle=phase;
      for (let i=0;i<5;i++) {
        const travel = Math.max(.08, Math.hypot(px-shot.x,py-shot.y,pz-shot.z)/shot.speed);
        angle = phase + omega*travel;
        px = cx + rx*Math.cos(angle);
        pz = cz + rz*Math.sin(angle);
        const ground = Number(tiles[`${Math.round(px)},${Math.round(pz)}`]?.elevation)||0;
        py = Math.max(y,ground*.45+5.6);
      }
      return {id,kind,x:px,y:py,z:pz,name:wildlifeNames.bird[slot%wildlifeNames.bird.length],
        heading:Math.atan2(-Math.sin(angle)*rx*dir,Math.cos(angle)*rz*dir)};
    }
  } else {
    if (slot >= 12) return;
    const water = (a: number, b: number) =>
      tiles[`${a},${b}`]?.terrain === 'water' && tiles[`${a},${b}`].prop !== 'bridge';
    const pool: string[] = [],
      shore: string[] = [];
    // One shared water plane, even where the painted cells have different elevations.
    let waterY = Infinity;
    for (let a = 0; a < cols; a++)
      for (let b = 0; b < rows; b++) {
        const tile = tiles[`${a},${b}`];
        if (tile?.terrain !== 'water') continue;
        waterY = Math.min(waterY, (Number(tile.elevation) || 0) * 0.45 + (tile.prop === 'bridge' ? 0.28 : 0.06) + 0.032);
        if (tile.prop === 'bridge') continue;
        const cell = `${a},${b}`;
        pool.push(cell);
        if (!water(a - 1, b) || !water(a + 1, b) || !water(a, b - 1) || !water(a, b + 1)) shore.push(cell);
      }
    const count = Math.min(12, Math.ceil(pool.length / 4));
    // Permite leve mergulho dinâmico quando o peixe está fugindo em alta velocidade.
    if (slot >= count || Math.abs(y - (waterY - 0.16 - (slot % 3) * 0.023)) > 0.12) return;
    // A straight spell strikes the surface over the fish. A ballistic arrow
    // can descend through the water, so it keeps the underwater endpoint.
    if (magic) hitY = waterY;
    const cells = shore.length ? shore : pool;
    const cell = cells[Math.floor(((slot + 0.5) * cells.length) / count)];
    // Peixes podem fugir pelo rio/lago ao se assustar: valida que o alvo permanece
    // no mesmo corpo d'água navegável conectado à origem (sem atravessar terra/ponte).
    const [cx, cz] = cell.split(',').map(Number);
    const gx = Math.round(x),
      gz = Math.round(z);
    if (!isConnectedWaterCell(cx, cz, gx, gz, water, 14)) return;
  }
  return { id, kind, x, y: hitY, z, name: wildlifeNames[kind][slot % wildlifeNames[kind].length] };
}
