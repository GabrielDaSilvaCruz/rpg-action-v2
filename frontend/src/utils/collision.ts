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

/**
 * Calcula a profundidade máxima de penetração (0 = posição livre) de um personagem/miniatura
 * em (x, z) contra tiles bloqueados, props de tile (lareiras, braseiros), pilares de arcos/portas,
 * paredes finas, casas, móveis e outros personagens.
 *
 * Usa raio fixo independente de rotação para o ator em movimento — girar 360° encostado
 * numa parede NUNCA aumenta a hitbox nem dispara bypass de colisão.
 */
export function getContinuousCollisionPenetration(
  state: Pick<RoomState, 'cols' | 'rows' | 'tiles' | 'miniatures'>,
  mini: MiniatureData,
  x: number,
  z: number
): number {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const playerRadius = Math.max(0.26, Math.min(width, depth) * 0.28);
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
  const minCellX = Math.floor(x - 0.5 - playerRadius);
  const maxCellX = Math.ceil(x + 0.5 + playerRadius);
  const minCellZ = Math.floor(z - 0.5 - playerRadius);
  const maxCellZ = Math.ceil(z + 0.5 + playerRadius);
  for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
    for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
      if (cellX < 0 || cellZ < 0 || cellX >= cols || cellZ >= rows) continue;
      const tile = state.tiles?.[tileKey(cellX, cellZ)];
      if (!tile) continue;
      if (tile.collision === true && tile.terrain !== 'water') {
        const penX = 0.5 + playerRadius - Math.abs(x - cellX);
        const penZ = 0.5 + playerRadius - Math.abs(z - cellZ);
        if (penX > 0 && penZ > 0) {
          maxPen = Math.max(maxPen, Math.min(penX, penZ));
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
            maxPen = Math.max(maxPen, Math.min(penX, penZ));
          }
        }
      }
    }
  }

  // 2) Colisão contínua AABB exata contra paredes, casas, móveis, pilares de arcos/portas e NPCs
  const minis = state.miniatures;
  if (minis) {
    for (const obsKey in minis) {
      const obstacle = minis[obsKey];
      if (!obstacle || obstacle.id === mini.id) continue;
      // Rejeição rápida por distância (evita trig/regex em objetos distantes a 120 FPS)
      if (Math.abs(x - obstacle.x) > 5.5 || Math.abs(z - obstacle.z) > 5.5) continue;
      // Se o jogador está atualmente sentado/deitado exatamente neste móvel, libera apenas este
      if (mini.restingOnId && mini.restingOnId === obstacle.id) continue;

      // Arcos e paredes com porta têm passagem livre no meio, mas os dois pilares laterais são sólidos!
      if (isArchOrDoorwayObstacle(obstacle)) {
        const rot = Number.isFinite(obstacle.rotationY) ? obstacle.rotationY : 0;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const pillarRot = getRotatedCollisionDimensions(0.38, 0.48, rot);
        const pHalfW = pillarRot.width / 2;
        const pHalfD = pillarRot.depth / 2;
        for (const side of [-0.82, 0.82]) {
          const px = obstacle.x + side * cosR;
          const pz = obstacle.z - side * sinR;
          const penX = pHalfW + playerRadius - Math.abs(x - px);
          const penZ = pHalfD + playerRadius - Math.abs(z - pz);
          if (penX > 0 && penZ > 0) {
            maxPen = Math.max(maxPen, Math.min(penX, penZ));
          }
        }
        continue;
      }

      if (!hasMiniCollision(obstacle) && (obstacle.isPropOnly || !hasMiniCollision(mini))) {
        continue;
      }
      const obsDim = getMiniCollisionDimensions(obstacle);
      const obsRot = obstacle.isPropOnly
        ? getRotatedCollisionDimensions(obsDim.width, obsDim.depth, obstacle.rotationY)
        : {
            width: Math.min(obsDim.width, obsDim.depth) * 0.62,
            depth: Math.min(obsDim.width, obsDim.depth) * 0.62,
          };
      const halfW = obsRot.width / 2;
      const halfD = obsRot.depth / 2;
      const penX = halfW + playerRadius - Math.abs(x - obstacle.x);
      const penZ = halfD + playerRadius - Math.abs(z - obstacle.z);
      if (penX > 0 && penZ > 0) {
        maxPen = Math.max(maxPen, Math.min(penX, penZ));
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
  maxStep = 0.22
): { x: number; z: number } | null {
  const curPen = getContinuousCollisionPenetration(state, mini, x, z);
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
    const pen = getContinuousCollisionPenetration(state, mini, cx, cz);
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
