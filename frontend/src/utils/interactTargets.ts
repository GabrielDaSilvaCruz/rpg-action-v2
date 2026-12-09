import type { MiniatureData } from '../types/vtt';

/*
 * Com o que o personagem pode interagir apertando Enter agora (estilo
 * Skyrim). Usado tanto pelo prompt na tela quanto pela tecla, para o que
 * aparece escrito ser exatamente o que o Enter faz.
 */

export type InteractTarget =
  | { kind: 'stand'; actor: MiniatureData }
  | { kind: 'bed'; actor: MiniatureData; bed: MiniatureData; slot: number; capacity: number }
  | { kind: 'npc'; actor: MiniatureData; npc: MiniatureData };

const NPC_RANGE = 4.5;

const identityOf = (mini: MiniatureData) =>
  `${mini.name || ''} ${mini.assetId || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const isBed = (mini: MiniatureData) => /(^|[^a-z])(cama|bed|leito)([^a-z]|$)/.test(identityOf(mini));

/** Nome curto para mostrar: "Elfa Negra — Spellblade..." → "Elfa Negra". */
export const shortName = (name: string | undefined) => String(name || '').split(/\s+[—–-]\s+/)[0].trim();

export function findInteractTarget(
  miniatures: Record<string, MiniatureData>,
  actor: MiniatureData,
  sceneId: string
): InteractTarget | null {
  if (actor.pose === 'lying') return { kind: 'stand', actor };
  const inScene = (mini: MiniatureData) => (mini.sceneId || 'scene-default') === sceneId;
  const all = Object.values(miniatures || {});

  let best: InteractTarget | null = null;
  let bestDist = Infinity;

  for (const bed of all) {
    if (!bed.isPropOnly || !inScene(bed) || !isBed(bed)) continue;
    const distance = Math.hypot(bed.x - actor.x, bed.z - actor.z);
    if (distance > Math.max(3, (bed.footprint || 1) / 2 + 1.5) || distance >= bestDist) continue;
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

  for (const npc of all) {
    if (npc.id === actor.id || npc.isPropOnly || !inScene(npc)) continue;
    if (!(npc.aiControlled || npc.sheet?.isMonster || npc.ownerName === '__GM__')) continue;
    const distance = Math.hypot(npc.x - actor.x, npc.z - actor.z);
    if (distance > NPC_RANGE || distance >= bestDist) continue;
    best = { kind: 'npc', actor, npc };
    bestDist = distance;
  }

  return best;
}
