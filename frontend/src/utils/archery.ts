import type { BowShot, InventoryItem, MiniatureData, ModularEquipmentConfig, RoomState, Spell } from '../types/vtt';
import { addInventoryItem, countItem, takeItems } from './inventory';

export const ARROW = {
  name: 'Flecha de Caça', kind: 'misc',
  description: 'Munição para arcos. Agache-se e acerte por trás antes que o alvo perceba para causar dano dobrado.',
} as const;
export const ARROW_BATCH = 12;
export const ARROW_RECIPE = [{ name: 'Tábua de Madeira', quantity: 1 }, { name: 'Minério de Ferro', quantity: 1 }];

export function arrowCount(items: InventoryItem[] = []) {
  return items.reduce((n, item) => item.kind === ARROW.kind && item.name === ARROW.name && item.quantity > 0
    ? n + item.quantity : n, 0);
}

export function craftArrows(items: InventoryItem[]) {
  if (ARROW_RECIPE.some(part => countItem(items, part.name) < part.quantity)) return null;
  return addInventoryItem(takeItems(items, ARROW_RECIPE), ARROW, ARROW_BATCH);
}

export function equippedBow(mini?: MiniatureData) {
  const eq = mini?.modularEquipment;
  return [eq?.leftHandWeapon, eq?.rightHandWeapon].find(id => id?.startsWith('bow_'));
}

export const ELEMENTS: Spell[] = ['fire', 'water', 'wind', 'poison'];
export const SPELLS = {
  fire: { name: 'Fogo', hint: 'Dano intenso', color: '#ff9350', core: '#fff4a4', icon: 'M12 2C14 9 5 8 6 15Q6 21 12 22Q20 21 19 13L16 8L15 13Q16 6 12 2Z' },
  water: { name: 'Água', hint: 'Cura ao acertar', color: '#5ad8ff', core: '#d9ffff', icon: 'M12 2Q5 11 5 15A7 7 0 0 0 19 15Q19 11 12 2ZM9 15Q9 18 12 18' },
  wind: { name: 'Vento', hint: 'Maior alcance', color: '#cbbcff', core: '#ffffff', icon: 'M2 8H12A3 3 0 1 0 9 5M4 12H19A2 2 0 1 0 17 10M2 16H14A3 3 0 1 1 11 19' },
  poison: { name: 'Veneno', hint: 'Dano por 3 s', color: '#99f354', core: '#f6ffb3', icon: 'M9 3H15M10 3V9L4 18Q3 21 6 21H18Q21 21 20 18L14 9V3M7 14Q10 12 12 14T17 14' },
} satisfies Record<Spell, { name: string; hint: string; color: string; core: string; icon: string }>;

/** Valores reais de dano/alcance espelhando o servidor (backend/archery.ts) em carga total. */
export const SPELL_STATS: Record<
  Spell,
  { minDamage: number; maxDamage: number; range: number; detail: string }
> = {
  fire: { minDamage: 6, maxDamage: 16, range: 19, detail: '16 dano · 19c' },
  water: { minDamage: 4, maxDamage: 10, range: 19, detail: '10 dano · +4 PV · 19c' },
  wind: { minDamage: 5, maxDamage: 12, range: 27, detail: '12 dano · 27c' },
  poison: { minDamage: 3, maxDamage: 16, range: 17, detail: '7 + 9 veneno · 17c' },
};

function spellGroundHeight(tile?: RoomState['tiles'][string]): number {
  if (!tile || tile.terrain === 'void') return 0;
  return (
    (Number(tile.elevation) || 0) * 0.45 +
    (tile.prop === 'bridge'
      ? 0.28
      : tile.terrain === 'water' || tile.terrain === 'lava'
        ? 0.06
        : 0.14)
  );
}

/**
 * Monta um disparo de magia válido para `bow:shoot` (tanto mirando em um alvo no combate
 * quanto conjurando à frente fora do combate).
 */
export function buildSpellShotPayload(
  roomState: Pick<RoomState, 'tiles' | 'activeSceneId' | 'scenes'>,
  actor: MiniatureData,
  spell: Spell,
  options?: {
    target?: MiniatureData | null;
    direction?: [number, number, number];
    camera?: [number, number, number];
    charge?: number;
  }
): BowShot {
  const sceneId =
    actor.sceneId ||
    roomState.activeSceneId ||
    Object.keys(roomState.scenes || {})[0] ||
    'scene-default';
  const tileAt = (x: number, z: number) => roomState.tiles?.[`${Math.round(x)},${Math.round(z)}`];
  const actorSize = (actor.footprint || 1) * (actor.scaleMultiplier || 1);
  const fromY =
    spellGroundHeight(tileAt(actor.x, actor.z)) +
    actorSize * (actor.pose === 'crouching' ? 0.81 : 1.16);
  const charge = Math.max(0, Math.min(1, options?.charge ?? 1));

  let camera: [number, number, number] = [actor.x, fromY, actor.z];
  if (
    options?.camera &&
    options.camera.length === 3 &&
    options.camera.every(Number.isFinite) &&
    Math.hypot(options.camera[0] - actor.x, options.camera[1] - fromY, options.camera[2] - actor.z) <= 4.5
  ) {
    camera = options.camera;
  }

  let dir: [number, number, number];
  const target = options?.target;
  if (target) {
    const targetSize = (target.footprint || 1) * (target.scaleMultiplier || 1);
    const targetY =
      spellGroundHeight(tileAt(target.x, target.z)) +
      targetSize *
        (target.pose === 'lying'
          ? 0.2
          : target.pose === 'crouching' || target.pose === 'sitting'
            ? 0.56
            : 0.72);
    const vx = target.x - camera[0];
    const vy = targetY - camera[1];
    const vz = target.z - camera[2];
    const len = Math.hypot(vx, vy, vz);
    if (len >= 0.05) {
      dir = [vx / len, vy / len, vz / len];
    } else {
      const rot = actor.rotationY || 0;
      dir = [Math.sin(rot), 0, Math.cos(rot)];
    }
  } else if (options?.direction && options.direction.length === 3 && options.direction.every(Number.isFinite)) {
    const len = Math.hypot(options.direction[0], options.direction[1], options.direction[2]);
    if (len >= 0.05) {
      dir = [options.direction[0] / len, options.direction[1] / len, options.direction[2] / len];
    } else {
      const rot = actor.rotationY || 0;
      dir = [Math.sin(rot), 0, Math.cos(rot)];
    }
  } else {
    const rot = actor.rotationY || 0;
    dir = [Math.sin(rot), -0.02, Math.cos(rot)];
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    dir = [dir[0] / len, dir[1] / len, dir[2] / len];
  }

  return {
    attackerId: actor.id,
    sceneId,
    spell,
    charge,
    camera,
    direction: dir,
  };
}

export function magicFocus(eq?: ModularEquipmentConfig) {
  return [eq?.leftHandWeapon, eq?.rightHandWeapon].some(id => id === 'staff_astral' || id === 'staff_ruby') ||
    ['astral', 'crimson', 'bone'].includes(eq?.regalia || '');
}

export function usesMagic(mini?: MiniatureData) {
  const mage = /^(mag[oa]|brux[oa]|feiticeir[oa]|necromante|conjurador[a]?|wizard|mage)\b/i.test(String(mini?.sheet?.classOrRole || '').trim());
  return !equippedBow(mini) && (mage || magicFocus(mini?.modularEquipment));
}

export function canAim(mini?: MiniatureData): mini is MiniatureData {
  return Boolean(mini && (equippedBow(mini) || usesMagic(mini)) && !mini.isPropOnly && !mini.dead && mini.hp > 0 &&
    !mini.activityPose && !mini.activityTarget && (!mini.pose || mini.pose === 'standing' || mini.pose === 'crouching'));
}

/** O botão de mira e o de puxar são independentes. Cancelar nunca produz disparo. */
export class BowInput {
  active: { id: string; scene: string; pad: boolean; started: number } | null = null;
  drawStart: number | null = null;
  lastShot = -10000;

  begin(id: string, scene: string, pad: boolean, now: number) {
    this.active = { id, scene, pad, started: now };
    this.drawStart = null;
  }

  cancel() {
    this.active = null;
    this.drawStart = null;
  }

  pull(now: number, ammo: number) {
    if (this.active && ammo > 0 && now - this.lastShot >= 700 && this.drawStart === null) this.drawStart = now;
  }

  charge(now: number) {
    return this.drawStart === null ? 0 : Math.max(0, Math.min(1, (now - this.drawStart) / 900));
  }

  release(now: number, ammo: number) {
    if (!this.active || this.drawStart === null) return null;
    const charge = this.charge(now);
    this.drawStart = null;
    if (!ammo) return null;
    this.lastShot = now;
    return charge;
  }
}
