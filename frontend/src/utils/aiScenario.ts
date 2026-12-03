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

/** Aceita blocos Markdown e também JSON puro misturado com texto/raciocínio do provedor. */
function findAiJsonCandidates(text: string): string[] {
  const candidates = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(
    (match) => match[1]
  );
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (char === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        candidates.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

/** Extrai o último bloco ```json ... ``` com formato de ficha de personagem da resposta da IA. */
export function extractSheetPlan(text: string): AiSheetPatch | null {
  const candidates = findAiJsonCandidates(text);
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const parsed = safeParseAiJson<AiSheetPatch>(candidates[i]);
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
  const candidates = findAiJsonCandidates(text);
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const parsed = safeParseAiJson<AiScenarioPlan>(candidates[i]);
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
