import type { MiniatureData, RoomState } from '../types/vtt';
import { getContinuousCollisionPenetration } from './collision';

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
  | { kind: 'npc'; actor: MiniatureData; npc: MiniatureData };

// Raios curtos e precisos para evitar que NPCs ou móveis distantes interfiram nas ações próximas.
const NPC_RANGE = 1.95;
const PICKUP_RANGE = 1.65;
const DUMMY_RANGE = 1.9;
const CHAIR_RANGE = 1.55;
const BED_RANGE = 1.75;
const DRINK_RANGE = 1.65;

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

/** Nome curto para mostrar: "Elfa Negra — Spellblade..." → "Elfa Negra". */
export const shortName = (name: string | undefined) => String(name || '').split(/\s+[—–-]\s+/)[0].trim();

export function getSeatCapacity(chair: MiniatureData): number {
  return isBenchProp(chair) ? 2 : 1;
}

export function getBedCapacity(bed: MiniatureData): number {
  return /(casal|double|queen|king)/.test(identityOf(bed)) ? 2 : 1;
}

export function getSeatAnchor(
  chair: MiniatureData,
  slot = 0,
  capacity = 1
): { seatX: number; seatZ: number } {
  const chairRotY = Number.isFinite(chair.rotationY) ? chair.rotationY : 0;
  const lateralOffset = capacity >= 2 ? (slot === 0 ? -0.34 : 0.34) : 0;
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
 * Calcula posição e orientação exatas para o personagem sentar no móvel.
 * Como o clipe Sitting_Idle_Loop recua a pelve em ~0,25u no eixo -Z local,
 * o root lógico é posicionado um pouco à frente do centro do assento (+Z da orientação)
 * para o personagem ficar de frente na direção certa com o quadril sobre o assento.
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
  // Deslocamento frontal compensa exatamente o recuo da pelve (-0.256u) em Sitting_Enter/Sitting_Idle
  // (+0.045u extras em cadeiras com encosto para as costas apoiarem no encosto sem atravessar).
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

/**
 * Gera o trajeto natural antes de deitar na cama:
 * o personagem caminha até a lateral livre da cama, vira-se para ela e só depois
 * guarda as armas e se deita (sem teleporte).
 */
export function computeBedApproachPlan(
  state: RoomState,
  actor: MiniatureData,
  bed: MiniatureData,
  slot = 0,
  capacity = 1
): { waypoints: SeatApproachWaypoint[]; placement: Partial<MiniatureData> } {
  const placement = computeBedPlacement(bed, slot, capacity);
  const bedRot = Number.isFinite(bed.rotationY) ? bed.rotationY : 0;
  const fwdX = Math.sin(bedRot);
  const fwdZ = Math.cos(bedRot);
  const rightX = Math.cos(bedRot);
  const rightZ = -Math.sin(bedRot);

  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const clampSpot = (x: number, z: number) => ({
    x: Number(Math.max(0.35, Math.min(cols - 0.85, x)).toFixed(3)),
    z: Number(Math.max(0.35, Math.min(rows - 0.85, z)).toFixed(3)),
  });

  const standingProbe: MiniatureData = {
    ...actor,
    pose: 'standing',
    restingOnId: null,
    restingSlot: null,
  };
  const primarySide = slot === 1 ? 1 : -1;
  const candidates = [
    clampSpot(bed.x + rightX * 1.02 * primarySide, bed.z + rightZ * 1.02 * primarySide),
    clampSpot(bed.x - rightX * 1.02 * primarySide, bed.z - rightZ * 1.02 * primarySide),
    clampSpot(bed.x + fwdX * 1.25, bed.z + fwdZ * 1.25),
    clampSpot(bed.x - fwdX * 1.25, bed.z - fwdZ * 1.25),
  ];

  // Escolhe a lateral livre mais próxima do personagem (sem atravessar paredes)
  let bedside = candidates[0];
  let bestScore = Infinity;
  for (const spot of candidates) {
    const pen = getContinuousCollisionPenetration(state, standingProbe, spot.x, spot.z);
    const dist = Math.hypot(spot.x - actor.x, spot.z - actor.z);
    const score = (pen > 1e-4 ? 100 + pen * 50 : 0) + dist;
    if (score < bestScore) {
      bestScore = score;
      bedside = spot;
    }
  }

  const waypoints: SeatApproachWaypoint[] = [];
  const distToBedside = Math.hypot(bedside.x - actor.x, bedside.z - actor.z);
  const faceBedYaw = Math.atan2(bed.x - bedside.x, bed.z - bedside.z);
  if (distToBedside > 0.22) {
    const walkYaw = Math.atan2(bedside.x - actor.x, bedside.z - actor.z);
    waypoints.push({
      x: bedside.x,
      z: bedside.z,
      rotationY: walkYaw,
      durationMs: Math.round(Math.max(240, Math.min(720, (distToBedside / 2.15) * 1000 + 80))),
    });
    waypoints.push({
      x: bedside.x,
      z: bedside.z,
      rotationY: faceBedYaw,
      durationMs: 180,
    });
  } else {
    let rotDiff = faceBedYaw - (actor.rotationY || 0);
    while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
    while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
    if (Math.abs(rotDiff) > 0.35) {
      waypoints.push({
        x: bedside.x,
        z: bedside.z,
        rotationY: faceBedYaw,
        durationMs: 200,
      });
    }
  }

  return { waypoints, placement };
}

export interface StandUpPlan {
  /** Primeiro levanta no próprio lugar para tocar Sit_Exit / LayToIdle inteiro sem teleporte. */
  standInPlacePatch: Partial<MiniatureData>;
  /** Tempo da animação de levantar antes de dar o passo para o chão livre. */
  waitMs: number;
  /** Destino livre para onde o personagem caminha após terminar de levantar. */
  walkOutTarget: { x: number; z: number; rotationY: number } | null;
}

/**
 * Planeja o levantar animado: primeiro toca Sit_Exit ou LayToIdle no lugar,
 * e depois caminha suavemente para o espaço livre ao lado da cama ou cadeira.
 */
export function computeStandUpPlan(state: RoomState, actor: MiniatureData): StandUpPlan {
  const standInPlacePatch: Partial<MiniatureData> = {
    pose: 'standing',
    restingOnId: null,
    restingSlot: null,
  };
  const exitPatch = computeStandUpPlacement(state, actor);
  const waitMs = actor.pose === 'lying' ? 1380 : 820;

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
  const sideOffset = capacity >= 2 ? (slot === 0 ? -0.3 : 0.3) : 0;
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
  actor: MiniatureData
): Partial<MiniatureData> {
  const patch: Partial<MiniatureData> = {
    pose: 'standing',
    restingOnId: null,
    restingSlot: null,
  };
  const support = actor.restingOnId ? state.miniatures?.[actor.restingOnId] : undefined;
  if (!support) return patch;

  const cols = state.cols || 20;
  const rows = state.rows || 20;
  const clampCoord = (x: number, z: number) => ({
    x: Math.max(0.35, Math.min(cols - 0.85, x)),
    z: Math.max(0.35, Math.min(rows - 0.85, z)),
  });

  const standingProbe: MiniatureData = { ...actor, pose: 'standing', restingOnId: null, restingSlot: null };
  const rot = Number.isFinite(support.rotationY) ? support.rotationY : actor.rotationY || 0;
  const fwdX = Math.sin(rot);
  const fwdZ = Math.cos(rot);
  const rightX = Math.cos(rot);
  const rightZ = -Math.sin(rot);

  const candidates: Array<{ x: number; z: number }> = [];
  if (actor.pose === 'lying') {
    const primarySide = actor.restingSlot === 1 ? 1 : -1;
    candidates.push(
      clampCoord(support.x + rightX * 1.15 * primarySide, support.z + rightZ * 1.15 * primarySide),
      clampCoord(support.x - rightX * 1.15 * primarySide, support.z - rightZ * 1.15 * primarySide),
      clampCoord(support.x + fwdX * 1.35, support.z + fwdZ * 1.35),
      clampCoord(support.x - fwdX * 1.35, support.z - fwdZ * 1.35)
    );
  } else if (actor.pose === 'sitting') {
    const actorRot = Number.isFinite(actor.rotationY) ? actor.rotationY : rot;
    const aFwdX = Math.sin(actorRot);
    const aFwdZ = Math.cos(actorRot);
    const aRightX = Math.cos(actorRot);
    const aRightZ = -Math.sin(actorRot);
    // Tenta levantar pela frente/lados da cadeira antes de recuar por trás do encosto
    candidates.push(
      clampCoord(support.x + aFwdX * 0.72, support.z + aFwdZ * 0.72),
      clampCoord(support.x + aRightX * 0.75, support.z + aRightZ * 0.75),
      clampCoord(support.x - aRightX * 0.75, support.z - aRightZ * 0.75),
      clampCoord(support.x - aFwdX * 0.75, support.z - aFwdZ * 0.75)
    );
  }

  let bestSpot: { x: number; z: number } | null = null;
  let bestPen = Infinity;
  for (const spot of candidates) {
    const pen = getContinuousCollisionPenetration(state, standingProbe, spot.x, spot.z);
    if (pen <= 1e-4) {
      bestSpot = spot;
      break;
    }
    if (pen < bestPen) {
      bestPen = pen;
      bestSpot = spot;
    }
  }
  if (bestSpot) {
    patch.x = Number(bestSpot.x.toFixed(3));
    patch.z = Number(bestSpot.z.toFixed(3));
  }
  return patch;
}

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

  const nearBed = findNearestBed(miniatures, actor, sceneId, BED_RANGE);
  if (nearBed && nearBed.distance < bestDist) {
    best = { kind: 'bed', actor, bed: nearBed.bed, slot: nearBed.slot, capacity: nearBed.capacity };
    bestDist = nearBed.distance;
  }

  const nearSeat = findNearestSeat(miniatures, actor, sceneId, CHAIR_RANGE);
  if (nearSeat && nearSeat.distance < bestDist) {
    best = {
      kind: 'chair',
      actor,
      chair: nearSeat.chair,
      slot: nearSeat.slot,
      capacity: nearSeat.capacity,
    };
    bestDist = nearSeat.distance;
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
