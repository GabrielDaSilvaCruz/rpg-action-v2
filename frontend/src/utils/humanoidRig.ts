import type { MiniatureData } from '../types/vtt';

const NON_HUMANOID_CATALOG_MODELS = [
  '/characters/dragon/',
  '/characters/monsters/elemental_spider.glb',
  '/characters/monsters/gorethrax_cerberus.glb',
  '/characters/monsters/mimic_chest_monster.glb',
  '/characters/monsters/scourger_beast.glb',
  '/characters/monsters/werewolf_awil.glb',
  'cat:dragon01',
  'cat:skeleton-dragon',
  'cat:elemental-spider',
  'cat:gorethrax-cerberus',
  'cat:mimic-chest-monster',
  'cat:scourger-beast',
  'cat:werewolf-awil',
];

const HUMANOID_DESCRIPTION_RE =
  /humano|human|humanoid|an[aã]o|dwarf|elf|goblin|hobgoblin|orc|troll|ogr[oa]|gnoll|esqueleto|skeleton|vampir|lich|brux[oa]|witch|mag[oa]|mage|feiticeir[oa]|sorcerer|druid[ae]|cl[eé]rig[oa]|cleric|bard[oa]|monj[ea]|monk|guerreir[oa]|warrior|cavaleiro|knight|assassin|ladin[oa]|rogue|patrulheir[oa]|ranger|arqueir[oa]|archer|b[aá]rbar[oa]|barbarian|berserker|minotaur|lobisomem|werewolf|cultist|priest|paladin[oa]?|guarda|guard|warlock/i;

export function isNonHumanoidModelSource(assetId?: string, remoteUrl?: string): boolean {
  const source = `${assetId || ''} ${remoteUrl || ''}`.toLowerCase();
  return NON_HUMANOID_CATALOG_MODELS.some((path) => source.includes(path));
}

/**
 * Reconhece os modelos bípedes do catálogo que podem usar o rig humanoide.
 * A lista negativa evita deformar criaturas com anatomia não humanoide.
 */
export function isHumanoidModelSource(assetId?: string, remoteUrl?: string): boolean {
  const source = `${assetId || ''} ${remoteUrl || ''}`.toLowerCase();
  if (!source.includes('/characters/')) return false;
  return !isNonHumanoidModelSource(assetId, remoteUrl);
}

/**
 * `autoRig: false` é respeitado como desativação manual. Quando o campo ainda
 * não existe (salas antigas), modelos humanoides conhecidos recebem o novo padrão.
 */
export function shouldUseHumanoidRig(mini: MiniatureData): boolean {
  if (mini.isPropOnly || mini.format === 'image') return false;
  if (mini.rigConfig?.enabled) return true;
  if (typeof mini.autoRig === 'boolean') return mini.autoRig;
  if (isNonHumanoidModelSource(mini.assetId, mini.remoteUrl)) return false;
  if (mini.format === 'builtin') return true;
  if (isHumanoidModelSource(mini.assetId, mini.remoteUrl)) return true;

  const description = [
    mini.name,
    mini.aiDescription,
    mini.sheet?.raceOrType,
    mini.sheet?.classOrRole,
  ]
    .filter(Boolean)
    .join(' ');
  return HUMANOID_DESCRIPTION_RE.test(description);
}
