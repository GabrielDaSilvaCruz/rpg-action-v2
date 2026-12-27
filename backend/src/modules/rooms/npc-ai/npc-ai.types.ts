/**
 * Tipos minimos usados pela IA dos NPCs no servidor. Espelham os campos de
 * MiniatureData / RoomState do frontend (frontend/src/types/vtt.ts) que a IA
 * realmente le; o estado da sala no backend e JSON livre.
 */
export interface MiniatureData {
  id: string;
  name: string;
  x: number;
  z: number;
  rotationY: number;
  footprint: number;
  scaleMultiplier: number;
  hp?: number;
  maxHp?: number;
  ownerName: string;
  isPropOnly?: boolean;
  collision?: boolean | null;
  collisionWidth?: number | null;
  collisionDepth?: number | null;
  sheet?: { isMonster?: boolean; [key: string]: unknown };
  sceneId?: string;
  aiControlled?: boolean;
  aiUsePortals?: boolean;
  recruitedByUserId?: string;
  recruitedByName?: string;
  recruitedPlayerMiniId?: string;
  pose?: 'standing' | 'lying' | 'crouching' | 'sitting';
  restingOnId?: string | null;
  restingSlot?: number | null;
  adventureStation?: { kind?: string; [key: string]: unknown };
  [key: string]: unknown;
}

export interface MapAnnotation {
  id?: string;
  kind: string;
  x: number;
  z: number;
  radius?: number;
  targetMap?: string;
  targetX?: number;
  targetZ?: number;
  [key: string]: unknown;
}

export interface RoomScene {
  id: string;
  cols?: number;
  rows?: number;
  tiles?: Record<string, { collision?: boolean; [key: string]: unknown }>;
  annotations?: Record<string, MapAnnotation>;
  [key: string]: unknown;
}

export interface RoomState {
  cols: number;
  rows: number;
  tiles: Record<string, { collision?: boolean; [key: string]: unknown }>;
  annotations: Record<string, MapAnnotation>;
  miniatures: Record<string, MiniatureData>;
  scenes?: Record<string, RoomScene>;
  [key: string]: unknown;
}
