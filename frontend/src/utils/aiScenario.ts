import type { CharacterSheet, PropKind, TerrainKind } from '../types/vtt';

export interface AiSheetPatch {
  type?: 'character-sheet';
  targetMiniId?: string;
  targetName?: string;
  name?: string;
  hp?: number;
  maxHp?: number;
  raceOrType?: string;
  classOrRole?: string;
  levelOrCr?: string;
  ac?: number;
  speed?: string;
  initiativeBonus?: number;
  stats?: Partial<CharacterSheet['stats']>;
  attacks?: Array<{ name: string; bonus: string; damage: string }>;
  abilities?: string;
  equipment?: string;
  notes?: string;
}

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
  'snow',
  'sand',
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

function safeParseAiJson<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

/** Extrai o último bloco ```json ... ``` com formato de ficha de personagem da resposta da IA. */
export function extractSheetPlan(text: string): AiSheetPatch | null {
  const matches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const parsed = safeParseAiJson<AiSheetPatch>(matches[i][1]);
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed.type === 'character-sheet' ||
        parsed.attacks !== undefined ||
        parsed.stats !== undefined ||
        parsed.raceOrType !== undefined ||
        parsed.classOrRole !== undefined ||
        parsed.ac !== undefined ||
        parsed.abilities !== undefined ||
        parsed.equipment !== undefined)
    ) {
      return parsed;
    }
  }
  return null;
}

/** Extrai o último bloco ```json ... ``` com formato de cenário da resposta da IA. */
export function extractScenarioPlan(text: string): AiScenarioPlan | null {
  const matches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const parsed = safeParseAiJson<AiScenarioPlan>(matches[i][1]);
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed.fills ||
        parsed.props ||
        parsed.blocks ||
        parsed.unblocks ||
        parsed.portals ||
        parsed.objects ||
        parsed.removeObjects ||
        parsed.markers)
    ) {
      return parsed;
    }
  }
  return null;
}
