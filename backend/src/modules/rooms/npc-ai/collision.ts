import type { MiniatureData, RoomState } from './npc-ai.types';

/*
 * Regras de colisao do tabuleiro, iguais as do frontend
 * (frontend/src/utils/collision.ts e canMiniOccupy em App.tsx). Se mudar la,
 * mude aqui tambem para a IA andar pelas mesmas casas que um jogador.
 */

const MIN_COLLISION_DIMENSION = 0.35;
const MAX_COLLISION_DIMENSION = 8;

function normalizeDimension(value: number | null | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_COLLISION_DIMENSION, Math.max(MIN_COLLISION_DIMENSION, value));
}

function getMiniCollisionDimensions(mini: MiniatureData) {
  return {
    width: normalizeDimension(mini.collisionWidth, mini.footprint),
    depth: normalizeDimension(mini.collisionDepth, mini.footprint),
  };
}

function getMiniGridBounds(x: number, z: number, width: number, depth: number, rotationY: number) {
  const rotation = Number.isFinite(rotationY) ? rotationY : 0;
  const cos = Math.abs(Math.cos(rotation));
  const sin = Math.abs(Math.sin(rotation));
  const rw = cos * width + sin * depth;
  const rd = sin * width + cos * depth;
  let minX = Math.ceil(x - rw / 2 - 1e-6);
  let maxX = Math.floor(x + rw / 2 + 1e-6);
  let minZ = Math.ceil(z - rd / 2 - 1e-6);
  let maxZ = Math.floor(z + rd / 2 + 1e-6);
  if (minX > maxX) minX = maxX = Math.round(x);
  if (minZ > maxZ) minZ = maxZ = Math.round(z);
  return { minX, maxX, minZ, maxZ };
}

function miniCoversCell(mini: MiniatureData, x: number, z: number): boolean {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const b = getMiniGridBounds(mini.x, mini.z, width, depth, mini.rotationY);
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

/**
 * Distancia em casas (contando diagonal como 1) de uma casa ate a area que o
 * objeto ocupa. 0 = em cima dele; 1 = encostado (inclusive na quina).
 */
export function cellsToMiniArea(mini: MiniatureData, x: number, z: number): number {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const b = getMiniGridBounds(mini.x, mini.z, width, depth, mini.rotationY);
  const dx = x < b.minX ? b.minX - x : x > b.maxX ? x - b.maxX : 0;
  const dz = z < b.minZ ? b.minZ - z : z > b.maxZ ? z - b.maxZ : 0;
  return Math.max(dx, dz);
}

function hasMiniCollision(mini: MiniatureData): boolean {
  return mini.collision !== false;
}

export function canMiniOccupy(state: RoomState, mini: MiniatureData, x: number, z: number): boolean {
  const { width, depth } = getMiniCollisionDimensions(mini);
  const bounds = getMiniGridBounds(x, z, width, depth, mini.rotationY);
  const cols = state.cols || 20;
  const rows = state.rows || 20;

  for (let cellX = bounds.minX; cellX <= bounds.maxX; cellX += 1) {
    for (let cellZ = bounds.minZ; cellZ <= bounds.maxZ; cellZ += 1) {
      if (cellX < 0 || cellZ < 0 || cellX >= cols || cellZ >= rows) return false;
      const tile = state.tiles[`${cellX},${cellZ}`];
      if (tile?.collision === true && (tile as { terrain?: string }).terrain !== 'water') return false;
      for (const obstacle of Object.values(state.miniatures)) {
        if (
          obstacle.id !== mini.id &&
          (hasMiniCollision(obstacle) || (!obstacle.isPropOnly && hasMiniCollision(mini))) &&
          miniCoversCell(obstacle, cellX, cellZ)
        ) {
          return false;
        }
      }
    }
  }
  return true;
}
