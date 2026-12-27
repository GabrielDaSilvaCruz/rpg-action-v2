import type { InventoryItem, MiniatureData } from '../types/vtt';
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

export function canAim(mini?: MiniatureData): mini is MiniatureData {
  return Boolean(mini && equippedBow(mini) && !mini.isPropOnly && !mini.dead && mini.hp > 0 &&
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
