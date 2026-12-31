import type { MiniatureData, RoomState } from '../types/vtt';
import { tileKey } from '../types/vtt';

const MIN_COLLISION_DIMENSION = 0.35;
const MAX_COLLISION_DIMENSION = 8;

function normalizeDimension(value: number | null | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_COLLISION_DIMENSION, Math.max(MIN_COLLISION_DIMENSION, value));
}

export function getMiniCollisionDimensions(
  mini: MiniatureData
): { width: number; depth: number } {
  return {
    width: normalizeDimension(mini.collisionWidth, mini.footprint),
    depth: normalizeDimension(mini.collisionDepth, mini.footprint),
  };
}

export function getRotatedCollisionDimensions(
  width: number,
  depth: number,
  rotationY: number
): { width: number; depth: number } {
  const rotation = Number.isFinite(rotationY) ? rotationY : 0;
  const cos = Math.abs(Math.cos(rotation));
  const sin = Math.abs(Math.sin(rotation));
  return {
    width: cos * width + sin * depth,
    depth: sin * width + cos * depth,
  };
}

export function getMiniGridBounds(
  x: number,
  z: number,
  width: number,
  depth: number,
  rotationY: number
) {
  const rotated = getRotatedCollisionDimensions(width, depth, rotationY);
  let minX = Math.ceil(x - rotated.width / 2 - 1e-6);
  let maxX = Math.floor(x + rotated.width / 2 + 1e-6);
  let minZ = Math.ceil(z - rotated.depth / 2 - 1e-6);
  let maxZ = Math.floor(z + rotated.depth / 2 + 1e-6);

  if (minX > maxX) minX = maxX = Math.round(x);
  if (minZ > maxZ) minZ = maxZ = Math.round(z);

  return { minX, maxX, minZ, maxZ };
}

export function miniCoversCell(mini: MiniatureData, x: number, z: number): boolean {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const bounds = getMiniGridBounds(mini.x, mini.z, width, depth, mini.rotationY);
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

// Todos os personagens, monstros e objetos de cenário possuem colisão por padrão,
// exceto itens explicitamente marcados com collision === false (portais, aberturas, loot no chão).
export function hasMiniCollision(mini: MiniatureData): boolean {
  if (mini.adventureStation?.kind === 'mining' && (mini.adventureStation.respawnsAt ?? 0) > Date.now()) return false;
  if (mini.collision === false) return false;
  return true;
}

const SOLID_TILE_PROPS_LARGE = new Set([
  'fireplace',
  'fountain',
  'tree',
  'rock',
  'table',
  'wall',
  'bookshelf',
  'bed',
  'statue',
  'altar',
  'well',
  'campfire',
  'crate',
]);

const SOLID_TILE_PROPS_SMALL = new Set([
  'brazier',
  'pillar',
  'chest',
  'barrel',
  'anvil',
  'bench',
  'chair',
  'torch',
  'grave',
  'stump',
  'bush',
]);

function isArchOrDoorwayObstacle(mini: MiniatureData): boolean {
  if (!mini.isPropOnly || mini.collision !== false) return false;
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

export interface JumpClearance {
  feet: number;
  heightOf?: (id:string) => number | undefined;
  boundsOf?: (id:string) => {maxX:number;maxZ:number} | undefined;
  support?: {height:number};
}

// Tile heights and fallback heights while a prop model is loading.
const lowProps = new Map<string,number>([
  ['bench',.42],['stool',.45],['stump',.48],['bush',.54],['chest',.55],
  ['crate',.75],['barrel',.86],['fence',.72],['rock',.68],['anvil',.58],
]);
function propTop(m:MiniatureData) {
  if (!m.isPropOnly || m.pickupItem) return Infinity;
  const id = (m.assetId || m.remoteUrl || '').toLowerCase();
  if (/wall|tower|pillar|gate|house|large|stack|tall|cliff|mountain|tree|door/.test(id)) return Infinity;
  const key = id.match(/(?:^|[^a-z])(bench|stool|stump|bush|chest|crate|barrel|fence|rock|anvil)(?:[^a-z]|$)/)?.[1];
  return key ? (lowProps.get(key) ?? Infinity)*(m.scaleMultiplier || 1)*(m.footprint || 1) : undefined;
}
function clears(top:number, feet:number, support?:{height:number}) {
  if (top > .95 || feet < top) return false;
  if (support) support.height = Math.max(support.height,top);
  return true;
}

const SPATIAL_CELL_SIZE = 4;

interface PrecomputedObstacle {
  roundTop?: boolean;
  top?: number;
  id: string;
  x: number;
  z: number;
  isPropOnly: boolean;
  isArch: boolean;
  hasBaseCollision: boolean;
  miningRespawnsAt: number;
  halfW: number;
  halfD: number;
  // Pré-calculado para pilares de arcos e portas (evita trig por frame)
  p1x: number;
  p1z: number;
  p2x: number;
  p2z: number;
  pHalfW: number;
  pHalfD: number;
  // Referência ao dado original para atores móveis (cujas coords podem mudar)
  mini: MiniatureData;
}

interface CollisionSpatialIndex {
  propBuckets: Map<number, PrecomputedObstacle[]>;
  dynamicActors: PrecomputedObstacle[];
  maxPropHalfExtent: number;
}

const spatialIndexCache = new WeakMap<Record<string, MiniatureData>, CollisionSpatialIndex>();

function spatialBucketKey(cx: number, cz: number): number {
  // Coordenadas de célula ficam em [-1000..1000]; chave inteira evita alocar strings.
  return ((cx + 4096) << 14) | (cz + 4096);
}

function buildObstacleEntry(obstacle: MiniatureData): PrecomputedObstacle {
  const isPropOnly = Boolean(obstacle.isPropOnly);
  const isArch = isArchOrDoorwayObstacle(obstacle);
  const miningRespawnsAt =
    obstacle.adventureStation?.kind === 'mining' ? obstacle.adventureStation.respawnsAt ?? 0 : 0;
  const hasBaseCollision = obstacle.collision !== false;

  if (isArch) {
    const rot = Number.isFinite(obstacle.rotationY) ? obstacle.rotationY : 0;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const pillarRot = getRotatedCollisionDimensions(0.38, 0.48, rot);
    const pHalfW = pillarRot.width / 2;
    const pHalfD = pillarRot.depth / 2;
    return {
      id: obstacle.id,
      top: Infinity,
      x: obstacle.x,
      z: obstacle.z,
      isPropOnly,
      isArch: true,
      hasBaseCollision,
      miningRespawnsAt,
      halfW: 0.82 + pHalfW,
      halfD: 0.82 + pHalfD,
      p1x: obstacle.x - 0.82 * cosR,
      p1z: obstacle.z + 0.82 * sinR,
      p2x: obstacle.x + 0.82 * cosR,
      p2z: obstacle.z - 0.82 * sinR,
      pHalfW,
      pHalfD,
      mini: obstacle,
    };
  }

  const obsDim = getMiniCollisionDimensions(obstacle);
  const obsRot = isPropOnly
    ? getRotatedCollisionDimensions(obsDim.width, obsDim.depth, obstacle.rotationY)
    : {
        width: Math.min(obsDim.width, obsDim.depth) * 0.62,
        depth: Math.min(obsDim.width, obsDim.depth) * 0.62,
      };
  return {
    id: obstacle.id,
    top: propTop(obstacle),
    roundTop: /barrel|stump|stool/.test(obstacle.assetId || obstacle.remoteUrl || ''),
    x: obstacle.x,
    z: obstacle.z,
    isPropOnly,
    isArch: false,
    hasBaseCollision,
    miningRespawnsAt,
    halfW: obsRot.width / 2,
    halfD: obsRot.depth / 2,
    p1x: 0,
    p1z: 0,
    p2x: 0,
    p2z: 0,
    pHalfW: 0,
    pHalfD: 0,
    mini: obstacle,
  };
}

function getCollisionSpatialIndex(minis: Record<string, MiniatureData>): CollisionSpatialIndex {
  const cached = spatialIndexCache.get(minis);
  if (cached) return cached;

  const propBuckets = new Map<number, PrecomputedObstacle[]>();
  const dynamicActors: PrecomputedObstacle[] = [];
  let maxPropHalfExtent = 1.5;

  for (const key in minis) {
    const obstacle = minis[key];
    if (!obstacle) continue;
    const entry = buildObstacleEntry(obstacle);
    if (!entry.isPropOnly) {
      dynamicActors.push(entry);
      continue;
    }
    // Props sem colisão que não são arco/porta nunca bloqueiam movimento.
    if (!entry.isArch && !entry.hasBaseCollision) continue;

    const extent = Math.max(entry.halfW, entry.halfD);
    if (extent > maxPropHalfExtent) maxPropHalfExtent = extent;

    const minBx = Math.floor((entry.x - entry.halfW) / SPATIAL_CELL_SIZE);
    const maxBx = Math.floor((entry.x + entry.halfW) / SPATIAL_CELL_SIZE);
    const minBz = Math.floor((entry.z - entry.halfD) / SPATIAL_CELL_SIZE);
    const maxBz = Math.floor((entry.z + entry.halfD) / SPATIAL_CELL_SIZE);
    for (let bx = minBx; bx <= maxBx; bx += 1) {
      for (let bz = minBz; bz <= maxBz; bz += 1) {
        const bk = spatialBucketKey(bx, bz);
        let list = propBuckets.get(bk);
        if (!list) {
          list = [];
          propBuckets.set(bk, list);
        }
        list.push(entry);
      }
    }
  }

  const index: CollisionSpatialIndex = { propBuckets, dynamicActors, maxPropHalfExtent };
  spatialIndexCache.set(minis, index);
  return index;
}

export type LiveActorPositions = Map<string, { x: number; z: number }>;

export interface ExtraCircleObstacle {
  x: number;
  z: number;
  radius: number;
}

/**
 * Testa em O(1) (via CollisionSpatialIndex) se um círculo (x, z, radius) colide com
 * muros, paredes, casas, rochas, pilares de arcos ou tiles/props de tile sólidos.
 * Usado pela física de peixes e pela queda balística de aves para nunca entrarem em muros.
 */
export function isPointBlockedByStaticWorld(
  state: Pick<RoomState, 'cols' | 'rows' | 'tiles' | 'miniatures'>,
  x: number,
  z: number,
  radius: number,
  ignoreMiniId?: string
): boolean {
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  if (x < -0.32 + radius || x > cols - 0.68 - radius || z < -0.32 + radius || z > rows - 0.68 - radius) {
    return true;
  }

  const tiles = state.tiles;
  if (tiles) {
    const minCellX = Math.floor(x - 0.5 - radius);
    const maxCellX = Math.ceil(x + 0.5 + radius);
    const minCellZ = Math.floor(z - 0.5 - radius);
    const maxCellZ = Math.ceil(z + 0.5 + radius);
    for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
      if (cellX < 0 || cellX >= cols) continue;
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
        if (cellZ < 0 || cellZ >= rows) continue;
        const tile = tiles[tileKey(cellX, cellZ)];
        if (!tile) continue;
        if (tile.collision === true && tile.terrain !== 'water') {
          if (Math.abs(x - cellX) < 0.5 + radius && Math.abs(z - cellZ) < 0.5 + radius) {
            return true;
          }
        } else if (tile.collision !== false && tile.prop && tile.prop !== 'none') {
          const propHalf = SOLID_TILE_PROPS_LARGE.has(tile.prop)
            ? 0.44
            : SOLID_TILE_PROPS_SMALL.has(tile.prop)
              ? 0.34
              : 0;
          if (propHalf > 0 && Math.abs(x - cellX) < propHalf + radius && Math.abs(z - cellZ) < propHalf + radius) {
            return true;
          }
        }
      }
    }
  }

  const minis = state.miniatures;
  if (minis) {
    const index = getCollisionSpatialIndex(minis);
    const minBx = Math.floor((x - radius) / SPATIAL_CELL_SIZE);
    const maxBx = Math.floor((x + radius) / SPATIAL_CELL_SIZE);
    const minBz = Math.floor((z - radius) / SPATIAL_CELL_SIZE);
    const maxBz = Math.floor((z + radius) / SPATIAL_CELL_SIZE);
    let nowMs = 0;

    for (let bx = minBx; bx <= maxBx; bx += 1) {
      for (let bz = minBz; bz <= maxBz; bz += 1) {
        const bucket = index.propBuckets.get(spatialBucketKey(bx, bz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const obs = bucket[i];
          if (ignoreMiniId && obs.id === ignoreMiniId) continue;
          if (Math.abs(x - obs.x) > 5.5 || Math.abs(z - obs.z) > 5.5) continue;

          if (obs.isArch) {
            if (
              (Math.abs(x - obs.p1x) < obs.pHalfW + radius && Math.abs(z - obs.p1z) < obs.pHalfD + radius) ||
              (Math.abs(x - obs.p2x) < obs.pHalfW + radius && Math.abs(z - obs.p2z) < obs.pHalfD + radius)
            ) {
              return true;
            }
            continue;
          }

          if (obs.miningRespawnsAt > 0) {
            if (nowMs === 0) nowMs = Date.now();
            if (obs.miningRespawnsAt > nowMs) continue;
          }
          if (!obs.hasBaseCollision) continue;

          if (Math.abs(x - obs.x) < obs.halfW + radius && Math.abs(z - obs.z) < obs.halfD + radius) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

/**
 * Calcula a profundidade máxima de penetração (0 = posição livre) de um personagem/miniatura
 * em (x, z) contra tiles bloqueados, props de tile (lareiras, braseiros), pilares de arcos/portas,
 * paredes finas, casas, móveis, outros personagens e obstáculos dinâmicos extras (ex.: peixes).
 *
 * Usa raio fixo independente de rotação para o ator em movimento — girar 360° encostado
 * numa parede NUNCA aumenta a hitbox nem dispara bypass de colisão.
 */
export function getContinuousCollisionPenetration(
  state: Pick<RoomState, 'cols' | 'rows' | 'tiles' | 'miniatures'>,
  mini: MiniatureData,
  x: number,
  z: number,
  livePositions?: LiveActorPositions,
  extraObstacles?: readonly ExtraCircleObstacle[],
  jump?: JumpClearance
): number {
  const feet = jump?.feet ?? 0;
  const miniW = normalizeDimension(mini.collisionWidth, mini.footprint);
  const miniD = normalizeDimension(mini.collisionDepth, mini.footprint);
  const playerRadius = Math.max(0.26, Math.min(miniW, miniD) * 0.28);
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  let maxPen = 0;

  // Limites externos do tabuleiro
  const minX = -0.32;
  const maxX = cols - 0.68;
  const minZ = -0.32;
  const maxZ = rows - 0.68;
  if (x < minX) maxPen = Math.max(maxPen, minX - x);
  if (x > maxX) maxPen = Math.max(maxPen, x - maxX);
  if (z < minZ) maxPen = Math.max(maxPen, minZ - z);
  if (z > maxZ) maxPen = Math.max(maxPen, z - maxZ);

  // 1) Tiles marcados com colisão e props de tile sólidos (lareira, braseiro, coluna, etc.)
  const tiles = state.tiles;
  if (tiles) {
    const minCellX = Math.floor(x - 0.5 - playerRadius);
    const maxCellX = Math.ceil(x + 0.5 + playerRadius);
    const minCellZ = Math.floor(z - 0.5 - playerRadius);
    const maxCellZ = Math.ceil(z + 0.5 + playerRadius);
    for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
      if (cellX < 0 || cellX >= cols) continue;
      for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
        if (cellZ < 0 || cellZ >= rows) continue;
        const tile = tiles[tileKey(cellX, cellZ)];
        if (!tile) continue;
        if (feet > 0 && tile.prop && tile.collision !== false &&
            Math.abs(x-cellX) < .5+playerRadius && Math.abs(z-cellZ) < .5+playerRadius &&
            clears(lowProps.get(tile.prop) ?? Infinity, feet, jump?.support)) continue;
        if (tile.collision === true && tile.terrain !== 'water') {
          const penX = 0.5 + playerRadius - Math.abs(x - cellX);
          const penZ = 0.5 + playerRadius - Math.abs(z - cellZ);
          if (penX > 0 && penZ > 0) {
            const pen = penX < penZ ? penX : penZ;
            if (pen > maxPen) maxPen = pen;
          }
        } else if (tile.collision !== false && tile.prop && tile.prop !== 'none') {
          const propHalf = SOLID_TILE_PROPS_LARGE.has(tile.prop)
            ? 0.44
            : SOLID_TILE_PROPS_SMALL.has(tile.prop)
              ? 0.34
              : 0;
          if (propHalf > 0) {
            const penX = propHalf + playerRadius - Math.abs(x - cellX);
            const penZ = propHalf + playerRadius - Math.abs(z - cellZ);
            if (penX > 0 && penZ > 0) {
              const pen = penX < penZ ? penX : penZ;
              if (pen > maxPen) maxPen = pen;
            }
          }
        }
      }
    }
  }

  // 2) Colisão contínua AABB exata contra paredes, casas, móveis, pilares de arcos/portas e NPCs
  // Usa grade espacial pré-computada (O(1) em vez de varrer centenas de props por quadro).
  const minis = state.miniatures;
  if (minis) {
    const index = getCollisionSpatialIndex(minis);
    const miniId = mini.id;
    const restingOnId = mini.restingOnId;
    const miniHasCol = hasMiniCollision(mini);
    let nowMs = 0;

    // 2a) Props estáticos apenas nas células espaciais ao redor de (x, z)
    const minBx = Math.floor((x - playerRadius) / SPATIAL_CELL_SIZE);
    const maxBx = Math.floor((x + playerRadius) / SPATIAL_CELL_SIZE);
    const minBz = Math.floor((z - playerRadius) / SPATIAL_CELL_SIZE);
    const maxBz = Math.floor((z + playerRadius) / SPATIAL_CELL_SIZE);

    for (let bx = minBx; bx <= maxBx; bx += 1) {
      for (let bz = minBz; bz <= maxBz; bz += 1) {
        const bucket = index.propBuckets.get(spatialBucketKey(bx, bz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const obs = bucket[i];
          if (obs.id === miniId) continue;
          if (restingOnId && restingOnId === obs.id) continue;
          if (Math.abs(x - obs.x) > 5.5 || Math.abs(z - obs.z) > 5.5) continue;

          if (obs.isArch) {
            const pen1X = obs.pHalfW + playerRadius - Math.abs(x - obs.p1x);
            const pen1Z = obs.pHalfD + playerRadius - Math.abs(z - obs.p1z);
            if (pen1X > 0 && pen1Z > 0) {
              const p1 = pen1X < pen1Z ? pen1X : pen1Z;
              if (p1 > maxPen) maxPen = p1;
            }
            const pen2X = obs.pHalfW + playerRadius - Math.abs(x - obs.p2x);
            const pen2Z = obs.pHalfD + playerRadius - Math.abs(z - obs.p2z);
            if (pen2X > 0 && pen2Z > 0) {
              const p2 = pen2X < pen2Z ? pen2X : pen2Z;
              if (p2 > maxPen) maxPen = p2;
            }
            continue;
          }

          if (obs.miningRespawnsAt > 0) {
            if (nowMs === 0) nowMs = Date.now();
            if (obs.miningRespawnsAt > nowMs) continue;
          }
          if (!obs.hasBaseCollision) continue;

          const penX = obs.halfW + playerRadius - Math.abs(x - obs.x);
          const penZ = obs.halfD + playerRadius - Math.abs(z - obs.z);
          if (penX > 0 && penZ > 0) {
            if (feet > 0 && obs.top !== Infinity) {
              const top = jump?.heightOf?.(obs.id) ?? obs.top ?? Infinity;
              if (top > 0 && clears(top,feet)) {
                // A shoulder grazing a prop does not support the feet. Use the
                // visible lid in local coordinates, including rotated crates.
                const support = jump?.support;
                if (support && top > support.height) {
                  const bounds = jump.boundsOf?.(obs.id);
                  const angle = obs.mini.rotationY || 0;
                  const c = Math.cos(angle), s = Math.sin(angle);
                  const dx = x-obs.x, dz = z-obs.z;
                  const width = bounds?.maxX ?? getMiniCollisionDimensions(obs.mini).width/2;
                  const depth = bounds?.maxZ ?? getMiniCollisionDimensions(obs.mini).depth/2;
                  const u = (dx*c-dz*s)/width, v = (dx*s+dz*c)/depth;
                  if (obs.roundTop ? u*u+v*v <= .90 : Math.max(Math.abs(u),Math.abs(v)) <= 1) {
                    support.height = top;
                  }
                }
                continue;
              }
            }
            const pen = penX < penZ ? penX : penZ;
            if (pen > maxPen) maxPen = pen;
          }
        }
      }
    }

    // 2b) Atores vivos (personagens/NPCs/monstros — lista pequena, com suporte a posição ao vivo)
    const actors = index.dynamicActors;
    for (let i = 0; i < actors.length; i += 1) {
      const obs = actors[i];
      if (obs.id === miniId) continue;
      if (restingOnId && restingOnId === obs.id) continue;
      if (!obs.hasBaseCollision && !miniHasCol) continue;
      const live = livePositions?.get(obs.id);
      const ox = live ? live.x : obs.mini.x;
      const oz = live ? live.z : obs.mini.z;
      if (Math.abs(x - ox) > 5.5 || Math.abs(z - oz) > 5.5) continue;

      const penX = obs.halfW + playerRadius - Math.abs(x - ox);
      const penZ = obs.halfD + playerRadius - Math.abs(z - oz);
      if (penX > 0 && penZ > 0) {
        const pen = penX < penZ ? penX : penZ;
        if (pen > maxPen) maxPen = pen;
      }
    }
  }

  // 3) Obstáculos circulares extras (ex.: peixes vivos na água na mesma faixa vertical)
  if (extraObstacles && extraObstacles.length > 0) {
    for (let i = 0; i < extraObstacles.length; i += 1) {
      const ex = extraObstacles[i];
      const minDist = playerRadius + ex.radius;
      const dx = x - ex.x;
      const dz = z - ex.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist) {
        const pen = minDist - Math.sqrt(dSq);
        if (pen > maxPen) maxPen = pen;
      }
    }
  }

  return maxPen;
}

/**
 * Quando o personagem acaba sobreposto a um móvel/banco (curPen > 0), calcula um pequeno
 * vetor de fuga livre para deslizar suavemente para fora em vez de travar no lugar.
 */
export function computeDepenetrationStep(
  state: Pick<RoomState, 'cols' | 'rows' | 'tiles' | 'miniatures'>,
  mini: MiniatureData,
  x: number,
  z: number,
  maxStep = 0.22,
  livePositions?: LiveActorPositions,
  extraObstacles?: readonly ExtraCircleObstacle[]
): { x: number; z: number } | null {
  const curPen = getContinuousCollisionPenetration(state, mini, x, z, livePositions, extraObstacles);
  if (curPen <= 1e-4) return null;
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const minX = -0.32;
  const maxX = cols - 0.68;
  const minZ = -0.32;
  const maxZ = rows - 0.68;

  let bestX = x;
  let bestZ = z;
  let bestPen = curPen;
  const step = Math.min(maxStep, Math.max(0.06, curPen + 0.04));

  for (let i = 0; i < 16; i += 1) {
    const angle = (i * Math.PI * 2) / 16;
    const cx = Math.max(minX, Math.min(maxX, x + Math.sin(angle) * step));
    const cz = Math.max(minZ, Math.min(maxZ, z + Math.cos(angle) * step));
    const pen = getContinuousCollisionPenetration(state, mini, cx, cz, livePositions, extraObstacles);
    if (pen < bestPen - 1e-4) {
      bestPen = pen;
      bestX = cx;
      bestZ = cz;
    }
  }
  if (bestPen < curPen - 1e-4) {
    return { x: bestX, z: bestZ };
  }
  return null;
}

/**
 * Encontra o ponto livre mais próximo (sem penetrar bancos, mesas, paredes ou água/lava),
 * priorizando uma direção desejada quando informada.
 */
export function findNearestClearPosition(
  state: Pick<RoomState, 'cols' | 'rows' | 'tiles' | 'miniatures'>,
  mini: MiniatureData,
  originX: number,
  originZ: number,
  preferDirX = 0,
  preferDirZ = 0,
  maxRadius = 2.8
): { x: number; z: number } | null {
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const minX = 0.25;
  const maxX = cols - 0.75;
  const minZ = 0.25;
  const maxZ = rows - 0.75;
  const probe: MiniatureData = { ...mini, pose: 'standing', restingOnId: null, restingSlot: null };
  const hasPref = Math.hypot(preferDirX, preferDirZ) > 1e-3;
  const prefNormX = hasPref ? preferDirX / Math.hypot(preferDirX, preferDirZ) : 0;
  const prefNormZ = hasPref ? preferDirZ / Math.hypot(preferDirX, preferDirZ) : 0;

  const isWalkableTerrain = (cx: number, cz: number) => {
    const terrain = state.tiles?.[tileKey(Math.round(cx), Math.round(cz))]?.terrain;
    return terrain !== 'void' && terrain !== 'lava' && terrain !== 'water';
  };

  if (
    isWalkableTerrain(originX, originZ) &&
    getContinuousCollisionPenetration(state, probe, originX, originZ) <= 1e-4
  ) {
    return { x: Number(originX.toFixed(3)), z: Number(originZ.toFixed(3)) };
  }

  const radii = [0.35, 0.55, 0.75, 0.95, 1.2, 1.5, 1.85, 2.25, maxRadius];
  let bestFallback: { x: number; z: number; pen: number } | null = null;

  for (const r of radii) {
    const ringHits: Array<{ x: number; z: number; score: number }> = [];
    for (let i = 0; i < 16; i += 1) {
      const angle = (i * Math.PI * 2) / 16;
      const dx = Math.sin(angle);
      const dz = Math.cos(angle);
      const cx = Math.max(minX, Math.min(maxX, originX + dx * r));
      const cz = Math.max(minZ, Math.min(maxZ, originZ + dz * r));
      if (!isWalkableTerrain(cx, cz)) continue;
      const pen = getContinuousCollisionPenetration(state, probe, cx, cz);
      if (pen <= 1e-4) {
        const align = hasPref ? dx * prefNormX + dz * prefNormZ : 0;
        ringHits.push({ x: cx, z: cz, score: align });
      } else if (!bestFallback || pen < bestFallback.pen) {
        bestFallback = { x: cx, z: cz, pen };
      }
    }
    if (ringHits.length > 0) {
      ringHits.sort((a, b) => b.score - a.score);
      return {
        x: Number(ringHits[0].x.toFixed(3)),
        z: Number(ringHits[0].z.toFixed(3)),
      };
    }
  }
  if (bestFallback) {
    return {
      x: Number(bestFallback.x.toFixed(3)),
      z: Number(bestFallback.z.toFixed(3)),
    };
  }
  return null;
}
