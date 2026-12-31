import type { MiniatureData, Roast } from '../types/vtt';
import { fish } from '../engine/wildlifeModels';
import { addInventoryItem, countItem, takeItems } from './inventory';

export const ROAST_MS = 6000;

export function recipeFor(ingredient: string) {
  if (ingredient === 'Carne Crua') return { name: 'Carne Assada', foodValue: 45, waterValue: 0 };
  if (ingredient === 'Carne de Ave') return { name: 'Ave Assada', foodValue: 48, waterValue: 0 };
  if (fish.some(([name]) => name === ingredient)) {
    return { name: 'Peixe Assado', foodValue: 40, waterValue: 4 };
  }
}

export function roastProgress(roast: Roast, now: number) {
  return Math.min(1, Math.max(0, (now - roast.startedAt) / ROAST_MS));
}

// A porção e o inventário mudam juntos, mesmo se o jogador sair da fogueira.
export function startRoast(actor: MiniatureData, stationId: string, ingredient: string, now: number): Partial<MiniatureData> | undefined {
  const items = actor.inventory ?? [];
  if (actor.roast || !recipeFor(ingredient) || countItem(items, ingredient) < 1) return;
  const stats = actor.survival ?? { hunger: 100, energy: 100, hydration: 100 };
  return {
    inventory: takeItems(items, [{ name: ingredient, quantity: 1 }]),
    roast: { stationId, ingredient, startedAt: now },
    survival: { ...stats, hunger: Math.max(0, stats.hunger - 1), energy: Math.max(0, stats.energy - 2), lastUpdated: now },
    actionAnim: { kind: 'craft', seq: now },
  };
}

export function finishRoast(actor: MiniatureData, eat: boolean, now: number): Partial<MiniatureData> | undefined {
  const roast = actor.roast;
  if (!roast || roastProgress(roast, now) !== 1) return;
  const meal = recipeFor(roast.ingredient);
  if (!meal) return;
  const stats = actor.survival ?? { hunger: 100, energy: 100, hydration: 100 };
  const progress = actor.adventureProgress;
  return {
    roast: null,
    adventureProgress: { ...progress, craftingXp: (progress?.craftingXp ?? 0) + 15 },
    actionAnim: { kind: eat ? 'consume' : 'pickup', seq: now },
    ...(eat ? {
      survival: {
        ...stats, hunger: Math.min(100, stats.hunger + meal.foodValue),
        hydration: Math.min(100, (stats.hydration ?? 100) + meal.waterValue), lastUpdated: now,
      },
    } : {
      inventory: addInventoryItem(actor.inventory ?? [], {
        ...meal, kind: 'misc', description: 'Assado lentamente sobre as brasas da fogueira.',
      }),
    }),
  };
}
