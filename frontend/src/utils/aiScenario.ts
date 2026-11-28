import type { PropKind, TerrainKind } from '../types/vtt';

export interface AiScenarioPlan {
  name?: string;
  clear?: boolean;
  cols?: number;
  rows?: number;
  fills?: Array<{
    terrain: string;
    x1: number;
    z1: number;
    x2: number;
    z2: number;
    elevation?: number;
  }>;
  props?: Array<{ prop: string; x: number; z: number; rotation?: number; elevation?: number }>;
  blocks?: Array<{ x1: number; z1: number; x2?: number; z2?: number; elevation?: number }>;
  unblocks?: Array<{ x1: number; z1: number; x2?: number; z2?: number }>;
  portals?: Array<{
    x: number;
    z: number;
    radius?: number;
    label?: string;
    targetMapName?: string;
    targetX?: number;
    targetZ?: number;
  }>;
  /** Objetos 3D, NPCs e monstros do catálogo do jogo (ids em objectCatalog). */
  objects?: Array<{
    asset: string;
    x: number;
    z: number;
    rotation?: number;
    scale?: number;
    name?: string;
  }>;
  /** Remove objetos 3D de cenário dentro destas áreas. */
  removeObjects?: Array<{ x1: number; z1: number; x2: number; z2: number }>;
  markers?: Array<{ x: number; z: number; label?: string; radius?: number; gmOnly?: boolean }>;
}

export const VALID_TERRAINS: TerrainKind[] = [
  'void',
  'stone',
  'grass',
  'wood',
  'cobble',
  'water',
  'lava',
];
export const VALID_PROPS: PropKind[] = [
  'none',
  'wall',
  'wall_torch',
  'pillar',
  'brazier',
  'chest',
  'tree',
  'stairs',
  'arch',
  'table',
  'bookshelf',
  'barrel',
  'altar',
  'throne',
  'bed',
  'fireplace',
  'crystal',
  'grave',
  'bridge',
  'fountain',
];

/** Extrai o último bloco ```json ... ``` com formato de cenário da resposta da IA. */
export function extractScenarioPlan(text: string): AiScenarioPlan | null {
  const matches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    try {
      const parsed = JSON.parse(matches[i][1]) as AiScenarioPlan;
      if (parsed && typeof parsed === 'object' && (parsed.fills || parsed.props || parsed.blocks || parsed.unblocks || parsed.portals || parsed.objects || parsed.removeObjects || parsed.markers)) {
        return parsed;
      }
    } catch {
      /* tenta o bloco anterior */
    }
  }
  return null;
}
