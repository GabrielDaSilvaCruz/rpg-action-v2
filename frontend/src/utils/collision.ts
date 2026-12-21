import type { MiniatureData } from '../types/vtt';

const MIN_COLLISION_DIMENSION = 0.5;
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

// Todos os personagens, monstros e objetos possuem colisão por padrão,
// exceto passagens/armadilhas, cadeiras/bancos (para sentar/levantar sem travar) ou collision === false.
export function hasMiniCollision(mini: MiniatureData): boolean {
  if (mini.collision === false) return false;
  if (mini.isPropOnly) {
    const id = `${mini.assetId || ''} ${mini.remoteUrl || ''} ${mini.name || ''}`.toLowerCase();
    if (/(chair|bench|stool|cadeira|banco|banqueta)/.test(id)) return false;
  }
  return true;
}
