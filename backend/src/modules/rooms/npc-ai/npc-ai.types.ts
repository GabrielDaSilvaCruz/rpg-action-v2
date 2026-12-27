/**
 * Tipos minimos usados pela IA dos NPCs no servidor. Espelham os campos de
 * MiniatureData / RoomState do frontend (frontend/src/types/vtt.ts) que a IA
 * realmente le; o estado da sala no backend e JSON livre.
 */
export type NpcAttitude =
  | 'hostil'
  | 'desconfiado'
  | 'indiferente'
  | 'amigavel'
  | 'aliado'
  | 'devoto';

export interface NpcRelationship {
  /** Confiança/afinidade com o personagem alvo (-100..+100). */
  trust: number;
  /** Respeito/admiração (-50..+100). */
  respect: number;
  /** Medo/intimidação (0..100). */
  fear: number;
  attitude: NpcAttitude;
  lastReason?: string;
  updatedAt: number;
}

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
  heldDrink?: {
    kind: 'beer' | 'wine' | 'potion';
    name: string;
    modelUrl: string;
    healHp?: number;
    sipsLeft?: number;
  } | null;
  actionAnim?: {
    kind:
      | 'pickup'
      | 'consume'
      | 'interact'
      | 'roll'
      | 'dance'
      | 'sheath'
      | 'jump'
      | 'fishCast'
      | 'fishReel'
      | 'hunt'
      | 'skin'
      | 'mine'
      | 'forage'
      | 'craft'
      | 'persuade';
    seq: number;
    drinkUrl?: string;
  } | null;
  adventureStation?: { kind?: string; remaining?: number; respawnsAt?: number; [key: string]: unknown };
  /** Ação contínua visível no mundo 3D enquanto pesca ou minera. */
  activityPose?: 'fishing' | 'mining' | null;
  activityTarget?: {
    stationId: string;
    x: number;
    z: number;
    originX: number;
    originZ: number;
  } | null;
  activityPhase?: 'bait' | 'cast' | 'waiting' | 'bite' | 'reel' | 'ready' | 'swing' | null;
  activityPhaseStartedAt?: number | null;
  /** Status de confiança/relação deste NPC com cada personagem (miniId -> status). */
  relationships?: Record<string, NpcRelationship>;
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
  tiles?: Record<string, { terrain?: string; prop?: string; collision?: boolean; [key: string]: unknown }>;
  annotations?: Record<string, MapAnnotation>;
  [key: string]: unknown;
}

export interface RoomState {
  cols: number;
  rows: number;
  tiles: Record<string, { terrain?: string; prop?: string; collision?: boolean; [key: string]: unknown }>;
  annotations: Record<string, MapAnnotation>;
  miniatures: Record<string, MiniatureData>;
  scenes?: Record<string, RoomScene>;
  [key: string]: unknown;
}
