import type { MiniatureData } from '../types/vtt';

/*
 * Com o que o personagem pode interagir apertando Enter agora (estilo
 * Skyrim). Usado tanto pelo prompt na tela quanto pela tecla, para o que
 * aparece escrito ser exatamente o que o Enter faz.
 */

export type InteractTarget =
  | { kind: 'stand'; actor: MiniatureData }
  | { kind: 'pickup'; actor: MiniatureData; item: MiniatureData }
  | { kind: 'train'; actor: MiniatureData; dummy: MiniatureData }
  | { kind: 'chair'; actor: MiniatureData; chair: MiniatureData }
  | { kind: 'bed'; actor: MiniatureData; bed: MiniatureData; slot: number; capacity: number }
  | { kind: 'drink'; actor: MiniatureData; source: MiniatureData; drinkKind: 'beer' | 'wine' }
  | { kind: 'npc'; actor: MiniatureData; npc: MiniatureData };

// Raios curtos e precisos para evitar que NPCs ou móveis distantes interfiram nas ações próximas.
const NPC_RANGE = 1.95;
const PICKUP_RANGE = 1.65;
const DUMMY_RANGE = 1.9;
const CHAIR_RANGE = 1.55;
const BED_RANGE = 1.75;
const DRINK_RANGE = 1.65;

const identityOf = (mini: MiniatureData) =>
  `${mini.name || ''} ${mini.assetId || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const isBed = (mini: MiniatureData) => /(^|[^a-z])(cama|bed|leito)([^a-z]|$)/.test(identityOf(mini));
const isChair = (mini: MiniatureData) =>
  /(^|[^a-z])(cadeira|banco|banqueta|trono|chair|bench|stool|throne)([^a-z]|$)/.test(identityOf(mini));
const isDrinkBarrel = (mini: MiniatureData) =>
  /(barril|barrel)/.test(identityOf(mini)) && !/maca|apple/.test(identityOf(mini));
const isDrinkShelf = (mini: MiniatureData) =>
  /(prateleira de bebidas|shelf_bottles|bebida|vinho|cerveja)/.test(identityOf(mini));
export const isTrainingDummy = (mini: MiniatureData) =>
  mini.assetId === 'q-home-dummy' ||
  mini.assetId === 'cat:q-home-dummy' ||
  String(mini.remoteUrl || '').includes('training_dummy') ||
  /boneco de treino|training.?dummy/.test(identityOf(mini));

/** Nome curto para mostrar: "Elfa Negra — Spellblade..." → "Elfa Negra". */
export const shortName = (name: string | undefined) => String(name || '').split(/\s+[—–-]\s+/)[0].trim();

export function findInteractTarget(
  miniatures: Record<string, MiniatureData>,
  actor: MiniatureData,
  sceneId: string
): InteractTarget | null {
  if (actor.pose === 'lying' || actor.pose === 'sitting') return { kind: 'stand', actor };
  const inScene = (mini: MiniatureData) => (mini.sceneId || 'scene-default') === sceneId;
  const all = Object.values(miniatures || {});

  let best: InteractTarget | null = null;
  let bestDist = Infinity;

  // Escolhe sempre o alvo MAIS PRÓXIMO dentro dos raios curtos (sem interferência de longe!)
  for (const item of all) {
    if (!item.isPropOnly || !item.pickupItem || !inScene(item)) continue;
    const distance = Math.hypot(item.x - actor.x, item.z - actor.z);
    if (distance > PICKUP_RANGE || distance >= bestDist) continue;
    best = { kind: 'pickup', actor, item };
    bestDist = distance;
  }

  for (const dummy of all) {
    if (dummy.id === actor.id || !inScene(dummy) || !isTrainingDummy(dummy)) continue;
    const distance = Math.hypot(dummy.x - actor.x, dummy.z - actor.z);
    if (distance > DUMMY_RANGE || distance >= bestDist) continue;
    best = { kind: 'train', actor, dummy };
    bestDist = distance;
  }

  for (const bed of all) {
    if (!bed.isPropOnly || !inScene(bed) || !isBed(bed)) continue;
    const distance = Math.hypot(bed.x - actor.x, bed.z - actor.z);
    if (distance > BED_RANGE || distance >= bestDist) continue;
    const capacity = /(casal|double|queen|king)/.test(identityOf(bed)) ? 2 : 1;
    const occupied = new Set(
      all
        .filter((m) => m.id !== actor.id && m.pose === 'lying' && m.restingOnId === bed.id)
        .map((m) => Number(m.restingSlot) || 0)
    );
    const slot = Array.from({ length: capacity }, (_, i) => i).find((i) => !occupied.has(i));
    if (slot === undefined) continue; // cama cheia
    best = { kind: 'bed', actor, bed, slot, capacity };
    bestDist = distance;
  }

  for (const chair of all) {
    if (!chair.isPropOnly || !inScene(chair) || !isChair(chair)) continue;
    const distance = Math.hypot(chair.x - actor.x, chair.z - actor.z);
    if (distance > CHAIR_RANGE || distance >= bestDist) continue;
    best = { kind: 'chair', actor, chair };
    bestDist = distance;
  }

  for (const src of all) {
    if (!src.isPropOnly || !inScene(src)) continue;
    const shelf = isDrinkShelf(src);
    const barrel = !shelf && isDrinkBarrel(src);
    if (!shelf && !barrel) continue;
    const distance = Math.hypot(src.x - actor.x, src.z - actor.z);
    if (distance > DRINK_RANGE || distance >= bestDist) continue;
    best = { kind: 'drink', actor, source: src, drinkKind: shelf ? 'wine' : 'beer' };
    bestDist = distance;
  }

  for (const npc of all) {
    if (npc.id === actor.id || npc.isPropOnly || !inScene(npc) || isTrainingDummy(npc)) continue;
    if (!(npc.aiControlled || npc.sheet?.isMonster || npc.ownerName === '__GM__')) continue;
    const distance = Math.hypot(npc.x - actor.x, npc.z - actor.z);
    if (distance > NPC_RANGE || distance >= bestDist) continue;
    best = { kind: 'npc', actor, npc };
    bestDist = distance;
  }

  return best;
}
