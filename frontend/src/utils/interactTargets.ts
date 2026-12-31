import { tileKey, type AdventureStationKind, type MiniatureData, type RoomState } from '../types/vtt';
import {
  findNearestClearPosition,
  getContinuousCollisionPenetration,
  getMiniCollisionDimensions,
} from './collision';

/*
 * Com o que o personagem pode interagir apertando Enter agora (estilo
 * Skyrim). Usado tanto pelo prompt na tela quanto pela tecla, para o que
 * aparece escrito ser exatamente o que o Enter faz.
 */

export type InteractTarget =
  | { kind: 'stand'; actor: MiniatureData }
  | { kind: 'pickup'; actor: MiniatureData; item: MiniatureData }
  | { kind: 'train'; actor: MiniatureData; dummy: MiniatureData }
  | { kind: 'chair'; actor: MiniatureData; chair: MiniatureData; slot: number; capacity: number }
  | { kind: 'bed'; actor: MiniatureData; bed: MiniatureData; slot: number; capacity: number }
  | { kind: 'drink'; actor: MiniatureData; source: MiniatureData; drinkKind: 'beer' | 'wine' }
  | { kind: 'activity'; actor: MiniatureData; station: MiniatureData; activity: AdventureStationKind }
  | { kind: 'skin'; actor: MiniatureData; creature: MiniatureData }
  | { kind: 'npc'; actor: MiniatureData; npc: MiniatureData };

// Raios curtos e precisos para evitar que NPCs ou móveis distantes interfiram nas ações próximas.
const NPC_RANGE = 1.95;
const PICKUP_RANGE = 1.65;
const DUMMY_RANGE = 1.9;
const CHAIR_RANGE = 1.55;
const BED_RANGE = 1.75;
const DRINK_RANGE = 1.65;
export const ACTIVITY_RANGE = 2.8;

const _identityCache = new WeakMap<MiniatureData, string>();
const identityOf = (mini: MiniatureData) => {
  const cached = _identityCache.get(mini);
  if (cached !== undefined) return cached;
  const val = `${mini.name || ''} ${mini.assetId || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  _identityCache.set(mini, val);
  return val;
};

export const isBedProp = (mini: MiniatureData) =>
  /(^|[^a-z])(cama|bed|leito)([^a-z]|$)/.test(identityOf(mini));
export const isStoolProp = (mini: MiniatureData) =>
  /(^|[^a-z])(banqueta|stool)([^a-z]|$)/.test(identityOf(mini));
export const isBenchProp = (mini: MiniatureData) =>
  /(^|[^a-z])(banco|bench)([^a-z]|$)/.test(identityOf(mini)) && !isStoolProp(mini);
export const isChairProp = (mini: MiniatureData) =>
  /(^|[^a-z])(cadeira|banco|banqueta|trono|chair|bench|stool|throne)([^a-z]|$)/.test(identityOf(mini));
export const isTableProp = (mini: MiniatureData) =>
  /(^|[^a-z])(mesa|table|balcao|counter|bancada|workbench|escrivaninha|desk)([^a-z]|$)/.test(
    identityOf(mini)
  );

const isDrinkBarrel = (mini: MiniatureData) =>
  /(barril|barrel)/.test(identityOf(mini)) && !/maca|apple/.test(identityOf(mini));
const isDrinkShelf = (mini: MiniatureData) =>
  /(prateleira de bebidas|shelf_bottles|bebida|vinho|cerveja)/.test(identityOf(mini));
export const isTrainingDummy = (mini: MiniatureData) =>
  mini.assetId === 'q-home-dummy' ||
  mini.assetId === 'cat:q-home-dummy' ||
  String(mini.remoteUrl || '').includes('training_dummy') ||
  /boneco de treino|training.?dummy/.test(identityOf(mini));

export function inferAdventureStationKind(mini: MiniatureData): AdventureStationKind | undefined {
  if (mini.adventureStation?.kind) return mini.adventureStation.kind;
  const identity = identityOf(mini);
  if (/mercador|mercadora|comerciante|vendedora|vendedor|merchant|q-tavern-stall|barraca de mercado|market_stall/.test(identity)) return 'merchant';
  if (/ferreiro|forja|blacksmith|q-home-anvil|bigorna|anvil/.test(identity)) return 'blacksmith';
  if (/pescador|pescaria|pesca|fisher|fishing/.test(identity)) return 'fishing';
  if (/lareira|braseiro|fogueira|campfire|brazier|fireplace/.test(identity)) return 'campfire';
  if (/veio de ferro|minera[cç][aã]o|mining|q-nature-rock(?:-[12])?(?:\s|$)|rocha grande/.test(identity)) return 'mining';
  if (/pomar|amora silvestre|fruta|fruit|q-nature-bush(?!-flowers)/.test(identity)) return 'fruit';
  return undefined;
}

const isLivingNpc = (mini: MiniatureData) =>
  !mini.isPropOnly && !mini.dead && (typeof mini.hp !== 'number' || mini.hp > 0);

/**
 * Resolve o personagem (NPC vivo) responsável por atender uma loja ou forja.
 * Toda negociação de compra, venda e forja passa por um personagem real no mapa.
 */
export function findStationVendor(
  miniatures: Record<string, MiniatureData>,
  station: MiniatureData,
  kind: 'merchant' | 'blacksmith',
  sceneId: string
): { vendor: MiniatureData | null; hasDeadVendor: boolean } {
  if (!station.isPropOnly) {
    if (isLivingNpc(station)) return { vendor: station, hasDeadVendor: false };
    return { vendor: null, hasDeadVendor: true };
  }
  const inScene = (m: MiniatureData) => (m.sceneId || 'scene-default') === sceneId;
  const all = Object.values(miniatures || {}).filter((m) => !m.isPropOnly && inScene(m));

  let bestMatching: MiniatureData | null = null;
  let bestMatchingDist = Infinity;
  let hasDeadVendor = false;

  for (const m of all) {
    if (m.sheet?.isMonster) continue;
    const inferred = inferAdventureStationKind(m);
    if (inferred !== kind) continue;
    const d = Math.hypot(m.x - station.x, m.z - station.z);
    if (d > 9) continue;
    if (!isLivingNpc(m)) {
      if (d <= 8) hasDeadVendor = true;
      continue;
    }
    if (d < bestMatchingDist) {
      bestMatchingDist = d;
      bestMatching = m;
    }
  }
  if (bestMatching) return { vendor: bestMatching, hasDeadVendor };

  // Se o Mestre colocou qualquer NPC vivo logo atrás/ao lado do balcão/bigorna, ele atende!
  let bestNearbyNpc: MiniatureData | null = null;
  let bestNearbyDist = Infinity;
  for (const m of all) {
    if (!isLivingNpc(m) || m.sheet?.isMonster) continue;
    if (!(m.aiControlled || m.ownerName === '__GM__')) continue;
    const d = Math.hypot(m.x - station.x, m.z - station.z);
    if (d <= 2.6 && d < bestNearbyDist) {
      bestNearbyDist = d;
      bestNearbyNpc = m;
    }
  }
  return { vendor: bestNearbyNpc, hasDeadVendor };
}

/** Encontra uma casa livre ao lado da barraca/bigorna para posicionar o NPC atendente. */
export function findFreeVendorSpotNearProp(
  state: RoomState,
  prop: MiniatureData
): { x: number; z: number; rotationY: number } {
  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const rot = Number.isFinite(prop.rotationY) ? prop.rotationY : 0;
  const fwdX = Math.sin(rot);
  const fwdZ = Math.cos(rot);
  const rightX = Math.cos(rot);
  const rightZ = -Math.sin(rot);
  const offset = Math.max(1.15, ((prop.collisionDepth || prop.footprint || 1) * 0.5) + 0.65);

  const candidates: Array<{ x: number; z: number; rotationY: number }> = [
    { x: prop.x - fwdX * offset, z: prop.z - fwdZ * offset, rotationY: rot },
    { x: prop.x + rightX * offset, z: prop.z + rightZ * offset, rotationY: rot },
    { x: prop.x - rightX * offset, z: prop.z - rightZ * offset, rotationY: rot },
    { x: prop.x + fwdX * offset, z: prop.z + fwdZ * offset, rotationY: rot },
  ];

  const probe: MiniatureData = {
    ...prop,
    id: '__vendor-probe__',
    isPropOnly: false,
    footprint: 1,
    collision: true,
    collisionWidth: 1,
    collisionDepth: 1,
    pose: 'standing',
  };

  for (const c of candidates) {
    const cx = Math.max(0.5, Math.min(cols - 1.5, Math.round(c.x * 2) / 2));
    const cz = Math.max(0.5, Math.min(rows - 1.5, Math.round(c.z * 2) / 2));
    const terrain = state.tiles?.[tileKey(Math.round(cx), Math.round(cz))]?.terrain;
    if (terrain === 'void' || terrain === 'lava' || terrain === 'water') continue;
    if (getContinuousCollisionPenetration(state, probe, cx, cz) <= 1e-4) {
      return { x: cx, z: cz, rotationY: c.rotationY };
    }
  }

  return {
    x: Math.max(0.5, Math.min(cols - 1.5, Math.round(prop.x) + 1)),
    z: Math.max(0.5, Math.min(rows - 1.5, Math.round(prop.z))),
    rotationY: rot,
  };
}

/** Nome curto para mostrar: "Elfa Negra — Spellblade..." → "Elfa Negra". */
export const shortName = (name: string | undefined) => String(name || '').split(/\s+[—–-]\s+/)[0].trim();

export function getSeatCapacity(chair: MiniatureData): number {
  return isBenchProp(chair) ? 2 : 1;
}

export function getBedCapacity(bed: MiniatureData): number {
  return /(casal|double|queen|king)/.test(identityOf(bed)) ? 2 : 1;
}

export function getBedOffset(slot: number, capacity: number) {
  return capacity >= 2 ? (slot === 0 ? -0.3 : 0.3) : 0;
}

export function getSeatOffset(slot: number, capacity: number) {
  return capacity >= 2 ? (slot === 0 ? -0.34 : 0.34) : 0;
}

export function getSeatAnchor(
  chair: MiniatureData,
  slot = 0,
  capacity = 1
): { seatX: number; seatZ: number } {
  const chairRotY = Number.isFinite(chair.rotationY) ? chair.rotationY : 0;
  const lateralOffset = getSeatOffset(slot, capacity);
  return {
    seatX: chair.x + Math.cos(chairRotY) * lateralOffset,
    seatZ: chair.z - Math.sin(chairRotY) * lateralOffset,
  };
}

export function findNearestSeat(
  miniatures: Record<string, MiniatureData>,
  actor: MiniatureData,
  sceneId: string,
  maxRange = CHAIR_RANGE
): { chair: MiniatureData; slot: number; capacity: number; distance: number } | null {
  const inScene = (mini: MiniatureData) => (mini.sceneId || 'scene-default') === sceneId;
  const all = Object.values(miniatures || {});
  let best: { chair: MiniatureData; slot: number; capacity: number; distance: number } | null = null;

  for (const chair of all) {
    if (!chair.isPropOnly || !inScene(chair) || !isChairProp(chair)) continue;
    const distance = Math.hypot(chair.x - actor.x, chair.z - actor.z);
    if (distance > maxRange || (best && distance >= best.distance)) continue;
    const capacity = getSeatCapacity(chair);
    const occupied = new Set(
      all
        .filter((m) => m.id !== actor.id && m.pose === 'sitting' && m.restingOnId === chair.id)
        .map((m) => Number(m.restingSlot) || 0)
    );
    const freeSlots = Array.from({ length: capacity }, (_, i) => i).filter((i) => !occupied.has(i));
    if (freeSlots.length === 0) continue;
    // Em bancos com 2 vagas, escolhe automaticamente o lado livre mais próximo do jogador
    let chosenSlot = freeSlots[0];
    if (freeSlots.length > 1) {
      let bestSlotDist = Infinity;
      for (const s of freeSlots) {
        const anchor = getSeatAnchor(chair, s, capacity);
        const d = Math.hypot(anchor.seatX - actor.x, anchor.seatZ - actor.z);
        if (d < bestSlotDist) {
          bestSlotDist = d;
          chosenSlot = s;
        }
      }
    }
    best = { chair, slot: chosenSlot, capacity, distance };
  }
  return best;
}

export function findNearestBed(
  miniatures: Record<string, MiniatureData>,
  actor: MiniatureData,
  sceneId: string,
  maxRange = BED_RANGE
): { bed: MiniatureData; slot: number; capacity: number; distance: number } | null {
  const inScene = (mini: MiniatureData) => (mini.sceneId || 'scene-default') === sceneId;
  const all = Object.values(miniatures || {});
  let best: { bed: MiniatureData; slot: number; capacity: number; distance: number } | null = null;

  for (const bed of all) {
    if (!bed.isPropOnly || !inScene(bed) || !isBedProp(bed)) continue;
    const distance = Math.hypot(bed.x - actor.x, bed.z - actor.z);
    if (distance > maxRange || (best && distance >= best.distance)) continue;
    const capacity = getBedCapacity(bed);
    const occupied = new Set(
      all
        .filter((m) => m.id !== actor.id && m.pose === 'lying' && m.restingOnId === bed.id)
        .map((m) => Number(m.restingSlot) || 0)
    );
    const slot = Array.from({ length: capacity }, (_, i) => i).find((i) => !occupied.has(i));
    if (slot === undefined) continue;
    best = { bed, slot, capacity, distance };
  }
  return best;
}

/**
 * Determina a direção correta para o personagem olhar ao sentar:
 * - Cadeira/trono (com encosto em -Z): sempre olha para frente da cadeira (+Z).
 * - Banco (sem encosto): se houver mesa/balcão próximo, vira automaticamente de frente para a mesa.
 * - Banqueta (sem encosto): se houver mesa/balcão próximo, olha perpendicular para a borda mais próxima da mesa.
 */
export function resolveSeatFacing(
  actor: MiniatureData,
  chair: MiniatureData,
  miniatures?: Record<string, MiniatureData>
): number {
  const chairRotY = Number.isFinite(chair.rotationY) ? chair.rotationY : actor.rotationY || 0;
  const isBench = isBenchProp(chair);
  const isStool = isStoolProp(chair);
  if (!isBench && !isStool) {
    return chairRotY;
  }

  const sceneId = chair.sceneId || actor.sceneId || 'scene-default';
  const all = Object.values(miniatures || {});
  const maxTableDist = isBench ? 2.6 : 2.4;
  let nearestTable: MiniatureData | null = null;
  let nearestTableDist = Infinity;
  for (const m of all) {
    if (!m.isPropOnly || m.id === chair.id) continue;
    if ((m.sceneId || 'scene-default') !== sceneId) continue;
    if (!isTableProp(m)) continue;
    const d = Math.hypot(m.x - chair.x, m.z - chair.z);
    if (d <= maxTableDist && d < nearestTableDist) {
      nearestTableDist = d;
      nearestTable = m;
    }
  }

  if (isBench) {
    const fwdX = Math.sin(chairRotY);
    const fwdZ = Math.cos(chairRotY);
    if (nearestTable) {
      const toTableX = nearestTable.x - chair.x;
      const toTableZ = nearestTable.z - chair.z;
      const dot = toTableX * fwdX + toTableZ * fwdZ;
      return dot >= 0 ? chairRotY : chairRotY + Math.PI;
    }
    const actorFwdX = Math.sin(actor.rotationY || 0);
    const actorFwdZ = Math.cos(actor.rotationY || 0);
    return actorFwdX * fwdX + actorFwdZ * fwdZ >= 0 ? chairRotY : chairRotY + Math.PI;
  }

  // Banqueta: olha direto para o ponto mais próximo da mesa/balcão
  if (nearestTable) {
    const tRot = Number.isFinite(nearestTable.rotationY) ? nearestTable.rotationY : 0;
    const halfW = ((nearestTable.collisionWidth || nearestTable.footprint || 1.4) * 0.5) * 0.88;
    const halfD = ((nearestTable.collisionDepth || nearestTable.footprint || 1.0) * 0.5) * 0.88;
    const relX = chair.x - nearestTable.x;
    const relZ = chair.z - nearestTable.z;
    const cosT = Math.cos(tRot);
    const sinT = Math.sin(tRot);
    const localX = relX * cosT - relZ * sinT;
    const localZ = relX * sinT + relZ * cosT;
    const clampedX = Math.max(-halfW, Math.min(halfW, localX));
    const clampedZ = Math.max(-halfD, Math.min(halfD, localZ));
    const aimWorldX = nearestTable.x + clampedX * cosT + clampedZ * sinT;
    const aimWorldZ = nearestTable.z - clampedX * sinT + clampedZ * cosT;
    const dx = aimWorldX - chair.x;
    const dz = aimWorldZ - chair.z;
    if (Math.hypot(dx, dz) > 0.08) {
      return Math.atan2(dx, dz);
    }
  }

  const dx = chair.x - actor.x;
  const dz = chair.z - actor.z;
  if (Math.hypot(dx, dz) > 0.08) {
    return Math.atan2(dx, dz);
  }
  return actor.rotationY || 0;
}

/**
 * Posiciona os pés à frente do assento. O ajuste da pelve é feito no
 * modelo animado, pois o recuo do quadril varia com o porte do personagem.
 */
export function computeSeatPlacement(
  actor: MiniatureData,
  chair: MiniatureData,
  slot = 0,
  capacity = 1,
  miniatures?: Record<string, MiniatureData>
): Partial<MiniatureData> {
  const seatRotY = resolveSeatFacing(actor, chair, miniatures);
  const { seatX, seatZ } = getSeatAnchor(chair, slot, capacity);
  const forwardOffset = isStoolProp(chair) || isBenchProp(chair) ? 0.256 : 0.301;
  return {
    x: Number((seatX + Math.sin(seatRotY) * forwardOffset).toFixed(3)),
    z: Number((seatZ + Math.cos(seatRotY) * forwardOffset).toFixed(3)),
    rotationY: seatRotY,
    pose: 'sitting',
    restingOnId: chair.id,
    restingSlot: slot,
  };
}

export interface SeatApproachWaypoint {
  x: number;
  z: number;
  rotationY: number;
  durationMs: number;
}

/**
 * Gera o trajeto natural antes de sentar:
 * - Se o personagem estiver atrás do encosto de uma cadeira, contorna pelo lado livre
 *   até ficar à frente do assento (nunca atravessando o encosto).
 * - Posiciona o personagem à frente do assento já virado na direção correta (ex.: de frente para a mesa).
 */
export function computeSeatApproachPlan(
  state: RoomState,
  actor: MiniatureData,
  chair: MiniatureData,
  slot = 0,
  capacity = 1
): { waypoints: SeatApproachWaypoint[]; placement: Partial<MiniatureData> } {
  const placement = computeSeatPlacement(actor, chair, slot, capacity, state.miniatures);
  const seatRotY = Number(placement.rotationY ?? chair.rotationY ?? 0);
  const { seatX, seatZ } = getSeatAnchor(chair, slot, capacity);
  const fwdX = Math.sin(seatRotY);
  const fwdZ = Math.cos(seatRotY);
  const rightX = Math.cos(seatRotY);
  const rightZ = -Math.sin(seatRotY);

  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const clampSpot = (x: number, z: number) => ({
    x: Number(Math.max(0.35, Math.min(cols - 0.85, x)).toFixed(3)),
    z: Number(Math.max(0.35, Math.min(rows - 0.85, z)).toFixed(3)),
  });

  const hasBackrest = !isBenchProp(chair) && !isStoolProp(chair);
  const frontDot = (actor.x - seatX) * fwdX + (actor.z - seatZ) * fwdZ;
  const entryRaw = clampSpot(
    Number(placement.x ?? seatX + fwdX * 0.28),
    Number(placement.z ?? seatZ + fwdZ * 0.28)
  );
  const waypoints: SeatApproachWaypoint[] = [];

  if (hasBackrest && frontDot < 0.08) {
    // Personagem está atrás ou na lateral traseira do encosto: contorna pelo lado livre da cadeira
    const standingProbe: MiniatureData = {
      ...actor,
      pose: 'standing',
      restingOnId: chair.id,
      restingSlot: null,
    };
    const sideDot = (actor.x - seatX) * rightX + (actor.z - seatZ) * rightZ;
    const primarySide = sideDot >= 0 ? 1 : -1;
    const sideA = clampSpot(
      seatX + rightX * 0.64 * primarySide + fwdX * 0.16,
      seatZ + rightZ * 0.64 * primarySide + fwdZ * 0.16
    );
    const sideB = clampSpot(
      seatX - rightX * 0.64 * primarySide + fwdX * 0.16,
      seatZ - rightZ * 0.64 * primarySide + fwdZ * 0.16
    );
    const penA = getContinuousCollisionPenetration(state, standingProbe, sideA.x, sideA.z);
    const penB = getContinuousCollisionPenetration(state, standingProbe, sideB.x, sideB.z);
    const chosenSide = penA <= penB + 0.02 ? sideA : sideB;

    const distToSide = Math.hypot(chosenSide.x - actor.x, chosenSide.z - actor.z);
    if (distToSide > 0.14) {
      const sideYaw = Math.atan2(chosenSide.x - actor.x, chosenSide.z - actor.z);
      waypoints.push({
        x: chosenSide.x,
        z: chosenSide.z,
        rotationY: sideYaw,
        durationMs: Math.round(Math.max(280, Math.min(720, (distToSide / 2.05) * 1000 + 110))),
      });
    }
    const distSideToFront = Math.hypot(entryRaw.x - chosenSide.x, entryRaw.z - chosenSide.z);
    waypoints.push({
      x: entryRaw.x,
      z: entryRaw.z,
      rotationY: seatRotY,
      durationMs: Math.round(Math.max(300, Math.min(620, (distSideToFront / 2.0) * 1000 + 160))),
    });
  } else {
    const distToEntry = Math.hypot(entryRaw.x - actor.x, entryRaw.z - actor.z);
    let rotDiff = seatRotY - (actor.rotationY || 0);
    while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
    while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
    if (distToEntry > 0.05 || Math.abs(rotDiff) > 0.15) {
      waypoints.push({
        x: entryRaw.x,
        z: entryRaw.z,
        rotationY: seatRotY,
        durationMs: Math.round(Math.max(240, Math.min(620, (Math.max(distToEntry, 0.2) / 2.05) * 1000 + 150))),
      });
    }
  }

  return { waypoints, placement };
}

/** A entrada e a saída usam o mesmo lado livre, em coordenadas locais da cama. */
function bedsideSpot(state: RoomState, actor: MiniatureData, bed: MiniatureData, slot: number) {
  const yaw = bed.rotationY || 0;
  const probe = { ...actor, pose: 'standing' as const, restingOnId: null };
  const side = Math.cos(yaw) * (actor.x - bed.x) - Math.sin(yaw) * (actor.z - bed.z);
  const preferred = actor.pose === 'lying' ? actor.restingSide ?? (slot ? 1 : -1)
    : getBedCapacity(bed) > 1 ? (slot ? 1 : -1) : side > 0 ? 1 : -1;
  const radius = Math.max(0.8, (bed.collisionWidth ?? bed.footprint * 0.5) / 2 + actor.footprint * 0.28 + 0.06);
  for (const sign of [preferred, -preferred]) {
    for (const offset of [0, 0.2, 0.45, 0.72]) {
      for (const along of [0, 0.25, -0.25]) {
        const x = bed.x + Math.cos(yaw) * sign * (radius + offset) + Math.sin(yaw) * along;
        const z = bed.z - Math.sin(yaw) * sign * (radius + offset) + Math.cos(yaw) * along;
        const terrain = state.tiles?.[tileKey(Math.round(x), Math.round(z))]?.terrain;
        if (terrain === 'void' || terrain === 'lava' || terrain === 'water') continue;
        if (getContinuousCollisionPenetration(state, probe, x, z) > 0.0001) continue;
        return { x, z, rotationY: yaw + sign * Math.PI / 2, side: sign };
      }
    }
  }
  return null;
}

export function computeBedApproachPlan(
  state: RoomState, actor: MiniatureData, bed: MiniatureData, slot = 0, capacity = 1
) {
  const spot = bedsideSpot(state, actor, bed, slot);
  if (!spot) return null;
  const { x, z, rotationY, side } = spot;
  const distance = Math.hypot(x - actor.x, z - actor.z);
  const waypoints: SeatApproachWaypoint[] = [];
  if (distance > 0.08) {
    waypoints.push({
      x, z, rotationY: Math.atan2(x - actor.x, z - actor.z),
      durationMs: Math.ceil(1000 * distance / 2.15) + 120,
    });
  }
  waypoints.push({ x, z, rotationY, durationMs: 320 });
  return { waypoints, placement: { ...computeBedPlacement(bed, slot, capacity), restingSide: side } };
}

export interface StandUpPlan {
  /** Estado de saída. Na cama já inclui a posição final dos pés. */
  standInPlacePatch: Partial<MiniatureData>;
  /** Tempo da animação de levantar antes de dar o passo para o chão livre. */
  waitMs: number;
  /** Destino livre para onde o personagem caminha após terminar de levantar. */
  walkOutTarget: { x: number; z: number; rotationY: number } | null;
}

/** A cadeira tem uma etapa de caminhada após a animação de levantar. */
export function computeStandUpPlan(state: RoomState, actor: MiniatureData): StandUpPlan {
  const standInPlacePatch: Partial<MiniatureData> = {
    pose: 'standing',
    restingOnId: null,
    restingSlot: null,
  };
  const exitPatch = computeStandUpPlacement(state, actor);
  if (actor.pose === 'lying') {
    // A saída do colchão já faz parte da animação, sem um segundo passo temporizado.
    return { standInPlacePatch: exitPatch, waitMs: 0, walkOutTarget: null };
  }
  const waitMs = 880;

  if (typeof exitPatch.x === 'number' && typeof exitPatch.z === 'number') {
    const dx = exitPatch.x - actor.x;
    const dz = exitPatch.z - actor.z;
    if (Math.hypot(dx, dz) > 0.16) {
      return {
        standInPlacePatch,
        waitMs,
        walkOutTarget: {
          x: exitPatch.x,
          z: exitPatch.z,
          rotationY: Math.atan2(dx, dz),
        },
      };
    }
  }
  return { standInPlacePatch, waitMs, walkOutTarget: null };
}

/**
 * Calcula posição e orientação exatas para o personagem deitar na cama
 * com a cabeça apoiada no travesseiro (-Z local da bed.glb) e os pés para +Z.
 */
export function computeBedPlacement(
  bed: MiniatureData,
  slot = 0,
  capacity = 1
): Partial<MiniatureData> {
  const bedRotation = Number.isFinite(bed.rotationY) ? bed.rotationY : 0;
  const sideOffset = getBedOffset(slot, capacity);
  return {
    x: Number((bed.x + Math.cos(bedRotation) * sideOffset).toFixed(3)),
    z: Number((bed.z - Math.sin(bedRotation) * sideOffset).toFixed(3)),
    rotationY: bedRotation,
    pose: 'lying',
    restingOnId: bed.id,
    restingSlot: slot,
  };
}

/**
 * Escolhe um ponto livre (sem atravessar mesas ou paredes) ao levantar da cama ou cadeira.
 */
export function computeStandUpPlacement(
  state: RoomState,
  actor: MiniatureData,
  preferDirX = 0,
  preferDirZ = 0
): Partial<MiniatureData> {
  const patch: Partial<MiniatureData> = {
    pose: 'standing',
    restingOnId: null,
    restingSlot: null,
  };
  const support = actor.restingOnId ? state.miniatures?.[actor.restingOnId] : undefined;
  const standingProbe: MiniatureData = { ...actor, pose: 'standing', restingOnId: null, restingSlot: null };
  if (!support) {
    if (getContinuousCollisionPenetration(state, standingProbe, actor.x, actor.z) > 1e-4) {
      const clear = findNearestClearPosition(state, actor, actor.x, actor.z, preferDirX, preferDirZ, 2.4);
      if (clear) {
        patch.x = clear.x;
        patch.z = clear.z;
      }
    }
    return patch;
  }

  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const clampCoord = (x: number, z: number) => ({
    x: Math.max(0.35, Math.min(cols - 0.85, x)),
    z: Math.max(0.35, Math.min(rows - 0.85, z)),
  });
  const isWalkable = (x: number, z: number) => {
    const terrain = state.tiles?.[tileKey(Math.round(x), Math.round(z))]?.terrain;
    return terrain !== 'void' && terrain !== 'lava' && terrain !== 'water';
  };

  const rot = Number.isFinite(support.rotationY) ? support.rotationY : actor.rotationY || 0;

  if (actor.pose === 'lying') {
    const spot = bedsideSpot(state, actor, support, actor.restingSlot ?? 0);
    if (!spot) return { pose: 'lying' };
    return { ...patch, x: spot.x, z: spot.z, rotationY: spot.rotationY, restingSide: null };
  }

  const candidates: Array<{ x: number; z: number; priority: number }> = [];
  if (actor.pose === 'sitting') {
    const actorDim = getMiniCollisionDimensions(actor);
    const playerRadius = Math.max(0.26, Math.min(actorDim.width, actorDim.depth) * 0.28);
    const supportDim = getMiniCollisionDimensions(support);
    const clearDepth = Math.max(0.74, supportDim.depth / 2 + playerRadius + 0.16);
    const clearWidth = Math.max(0.84, supportDim.width / 2 + playerRadius + 0.18);

    const actorRot = Number.isFinite(actor.rotationY) ? actor.rotationY : rot;
    const aFwdX = Math.sin(actorRot);
    const aFwdZ = Math.cos(actorRot);
    const sFwdX = Math.sin(rot);
    const sFwdZ = Math.cos(rot);
    const sRightX = Math.cos(rot);
    const sRightZ = -Math.sin(rot);

    // Ancora real do assento (para bancos de 2 lugares o jogador não fica no centro do banco)
    const capacity = getSeatCapacity(support);
    const { seatX, seatZ } = getSeatAnchor(support, actor.restingSlot ?? 0, capacity);

    const pushCandidate = (x: number, z: number, priority: number) => {
      const c = clampCoord(x, z);
      if (isWalkable(c.x, c.z)) {
        candidates.push({ x: c.x, z: c.z, priority });
      }
    };

    // 1) Frente e trás do assento real (respeitando profundidade real do banco/cadeira + raio do jogador)
    for (const extra of [0, 0.28, 0.6]) {
      const d = clearDepth + extra;
      const w = clearWidth + extra;
      pushCandidate(seatX + aFwdX * d, seatZ + aFwdZ * d, 0 + extra);
      pushCandidate(seatX - aFwdX * d, seatZ - aFwdZ * d, 0.15 + extra);
      // Pontas laterais do banco (sempre além da metade da largura + raio do jogador!)
      pushCandidate(support.x + sRightX * w, support.z + sRightZ * w, 0.12 + extra);
      pushCandidate(support.x - sRightX * w, support.z - sRightZ * w, 0.12 + extra);
      // Diagonais nas pontas (excelente quando há mesa logo na frente do banco)
      pushCandidate(support.x + sRightX * w + sFwdX * 0.32, support.z + sRightZ * w + sFwdZ * 0.32, 0.2 + extra);
      pushCandidate(support.x - sRightX * w + sFwdX * 0.32, support.z - sRightZ * w + sFwdZ * 0.32, 0.2 + extra);
      pushCandidate(support.x + sRightX * w - sFwdX * 0.32, support.z + sRightZ * w - sFwdZ * 0.32, 0.24 + extra);
      pushCandidate(support.x - sRightX * w - sFwdX * 0.32, support.z - sRightZ * w - sFwdZ * 0.32, 0.24 + extra);
    }
  }

  const hasPref = Math.hypot(preferDirX, preferDirZ) > 1e-3;
  const prefNormX = hasPref ? preferDirX / Math.hypot(preferDirX, preferDirZ) : 0;
  const prefNormZ = hasPref ? preferDirZ / Math.hypot(preferDirX, preferDirZ) : 0;

  const clearCandidates: Array<{ x: number; z: number; score: number }> = [];
  for (const spot of candidates) {
    const pen = getContinuousCollisionPenetration(state, standingProbe, spot.x, spot.z);
    if (pen <= 1e-4) {
      const dx = spot.x - actor.x;
      const dz = spot.z - actor.z;
      const dist = Math.hypot(dx, dz) || 1;
      const align = hasPref ? (dx * prefNormX + dz * prefNormZ) / dist : 0;
      // Menor score = melhor: prioriza direção pedida pelo jogador, depois distância curta e prioridade natural
      const score = spot.priority + dist * 0.35 - align * 0.9;
      clearCandidates.push({ x: spot.x, z: spot.z, score });
    }
  }

  if (clearCandidates.length > 0) {
    clearCandidates.sort((a, b) => a.score - b.score);
    patch.x = Number(clearCandidates[0].x.toFixed(3));
    patch.z = Number(clearCandidates[0].z.toFixed(3));
    return patch;
  }

  // Fallback garantido: busca em anéis ao redor até achar um ponto 100% livre
  const fallbackClear = findNearestClearPosition(state, actor, actor.x, actor.z, preferDirX, preferDirZ, 2.8);
  if (fallbackClear) {
    patch.x = fallbackClear.x;
    patch.z = fallbackClear.z;
  }
  return patch;
}

export function findInteractTarget(
  miniatures: Record<string, MiniatureData>,
  actor: MiniatureData,
  sceneId: string
): InteractTarget | null {
  if (actor.pose === 'lying' || actor.pose === 'sitting') return { kind: 'stand', actor };
  if (!miniatures) return null;

  const ax = actor.x;
  const az = actor.z;
  const actorId = actor.id;
  // Raio máximo entre todas as interações (pesca/estação = 2.8)
  const MAX_INTERACT_RANGE = 2.85;

  let best: InteractTarget | null = null;
  let bestDist = Infinity;
  let bestPrio = 99;
  let nowMs = 0;

  const isBetter = (dist: number, prio: number) =>
    dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && prio < bestPrio);

  // Coleta apenas objetos próximos e atores sentados/deitados numa única varredura O(N)
  // em vez de 8 varreduras completas + múltiplos .filter() sobre todo o cenário.
  let occupiedChairs: Map<string, Set<number>> | null = null;
  let occupiedBeds: Map<string, Set<number>> | null = null;
  const nearbyChairs: Array<{ chair: MiniatureData; dist: number }> = [];
  const nearbyBeds: Array<{ bed: MiniatureData; dist: number }> = [];

  for (const key in miniatures) {
    const m = miniatures[key];
    if (!m || m.id === actorId) continue;

    // Registra vagas ocupadas em cadeiras/camas (mesmo se o ocupante estiver no limite do raio)
    if (!m.isPropOnly && m.restingOnId) {
      if (m.pose === 'sitting') {
        if (!occupiedChairs) occupiedChairs = new Map();
        let set = occupiedChairs.get(m.restingOnId);
        if (!set) {
          set = new Set();
          occupiedChairs.set(m.restingOnId, set);
        }
        set.add(Number(m.restingSlot) || 0);
      } else if (m.pose === 'lying') {
        if (!occupiedBeds) occupiedBeds = new Map();
        let set = occupiedBeds.get(m.restingOnId);
        if (!set) {
          set = new Set();
          occupiedBeds.set(m.restingOnId, set);
        }
        set.add(Number(m.restingSlot) || 0);
      }
    }

    if ((m.sceneId || 'scene-default') !== sceneId) continue;

    // Rejeição rápida por caixa AABB antes de chamar Math.hypot ou regex
    const dx = m.x - ax;
    const dz = m.z - az;
    if (dx > MAX_INTERACT_RANGE || dx < -MAX_INTERACT_RANGE || dz > MAX_INTERACT_RANGE || dz < -MAX_INTERACT_RANGE) {
      continue;
    }

    const distance = Math.hypot(dx, dz);
    if (distance > MAX_INTERACT_RANGE) continue;

    // 1) Item pegável / caça abatida no chão
    if (m.isPropOnly && m.pickupItem) {
      const wildlifeKind = m.pickupItem.wildlifeLoot?.kind || m.wildlifeDrop?.kind;
      const range = wildlifeKind === 'fish' ? 2.8 : wildlifeKind === 'bird' ? 2.15 : PICKUP_RANGE;
      if (distance <= range && isBetter(distance, 0)) {
        best = { kind: 'pickup', actor, item: m };
        bestDist = distance;
        bestPrio = 0;
      }
    }

    // 2) Boneco de treino
    if (distance <= DUMMY_RANGE && isBetter(distance, 1) && isTrainingDummy(m)) {
      best = { kind: 'train', actor, dummy: m };
      bestDist = distance;
      bestPrio = 1;
    }

    // 3) Estação de aventura (loja, forja, pesca, mineração, pomar, fogueira)
    if (distance <= ACTIVITY_RANGE) {
      const activity = inferAdventureStationKind(m);
      if (activity) {
        let stationValid = true;
        if (activity === 'mining') {
          const respawnsAt = m.adventureStation?.respawnsAt ?? 0;
          if (respawnsAt > 0) {
            if (nowMs === 0) nowMs = Date.now();
            if (respawnsAt > nowMs) stationValid = false;
          }
        } else if ((activity === 'merchant' || activity === 'blacksmith') && !m.isPropOnly && !isLivingNpc(m)) {
          stationValid = false;
        }
        if (stationValid) {
          const effDist =
            (activity === 'merchant' || activity === 'blacksmith') && !m.isPropOnly
              ? Math.max(0, distance - 0.55)
              : distance;
          if (isBetter(effDist, 2)) {
            best = { kind: 'activity', actor, station: m, activity };
            bestDist = effDist;
            bestPrio = 2;
          }
        }
      }
    }

    // 4) Carcaça de monstro abatido (retirar couro e carne)
    if (
      !m.isPropOnly &&
      !m.carcassHarvested &&
      distance <= PICKUP_RANGE &&
      isBetter(distance, 3) &&
      (m.dead || (typeof m.hp === 'number' && m.hp <= 0)) &&
      (m.sheet?.isMonster || /monster|slime|puglin|imp|dragon/i.test(`${m.assetId || ''} ${m.assetName || ''}`))
    ) {
      best = { kind: 'skin', actor, creature: m };
      bestDist = distance;
      bestPrio = 3;
    }

    // 5) Camas e cadeiras/bancos próximos (vagas conferidas após coletar todos os ocupantes)
    if (m.isPropOnly) {
      if (distance <= BED_RANGE && isBedProp(m)) {
        nearbyBeds.push({ bed: m, dist: distance });
      }
      if (distance <= CHAIR_RANGE && isChairProp(m)) {
        nearbyChairs.push({ chair: m, dist: distance });
      }
      // 6) Barril de cerveja / prateleira de vinhos
      if (distance <= DRINK_RANGE && isBetter(distance, 6)) {
        const shelf = isDrinkShelf(m);
        const barrel = !shelf && isDrinkBarrel(m);
        if (shelf || barrel) {
          best = { kind: 'drink', actor, source: m, drinkKind: shelf ? 'wine' : 'beer' };
          bestDist = distance;
          bestPrio = 6;
        }
      }
    } else if (
      distance <= NPC_RANGE &&
      isBetter(distance, 7) &&
      !isTrainingDummy(m) &&
      (m.aiControlled || m.sheet?.isMonster || m.ownerName === '__GM__')
    ) {
      // 7) NPC para conversar
      best = { kind: 'npc', actor, npc: m };
      bestDist = distance;
      bestPrio = 7;
    }
  }

  for (let i = 0; i < nearbyBeds.length; i += 1) {
    const { bed, dist } = nearbyBeds[i];
    if (!isBetter(dist, 4)) continue;
    const capacity = getBedCapacity(bed);
    const occ = occupiedBeds?.get(bed.id);
    let slot = -1;
    for (let s = 0; s < capacity; s += 1) {
      if (!occ || !occ.has(s)) {
        slot = s;
        break;
      }
    }
    if (slot >= 0) {
      best = { kind: 'bed', actor, bed, slot, capacity };
      bestDist = dist;
      bestPrio = 4;
    }
  }

  for (let i = 0; i < nearbyChairs.length; i += 1) {
    const { chair, dist } = nearbyChairs[i];
    if (!isBetter(dist, 5)) continue;
    const capacity = getSeatCapacity(chair);
    const occ = occupiedChairs?.get(chair.id);
    let chosenSlot = -1;
    let bestSlotDist = Infinity;
    for (let s = 0; s < capacity; s += 1) {
      if (occ && occ.has(s)) continue;
      if (capacity === 1) {
        chosenSlot = s;
        break;
      }
      const anchor = getSeatAnchor(chair, s, capacity);
      const sd = Math.hypot(anchor.seatX - ax, anchor.seatZ - az);
      if (sd < bestSlotDist) {
        bestSlotDist = sd;
        chosenSlot = s;
      }
    }
    if (chosenSlot >= 0) {
      best = { kind: 'chair', actor, chair, slot: chosenSlot, capacity };
      bestDist = dist;
      bestPrio = 5;
    }
  }

  return best;
}
