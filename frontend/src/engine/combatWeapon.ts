import type { AttackEffectEvent, MiniatureData } from '../types/vtt';

export function isAxeAttack(name?: string) {
  return /\b(machado|machadinha|greataxe|axe)\b/i.test(name || '');
}

export function hasSheetAxe(mini: MiniatureData) {
  return Boolean(mini.sheet?.attacks?.some(a => isAxeAttack(a?.name)));
}

export function isBowAttack(name?: string) {
  return /\b(arco|flecha|bow|longbow|shortbow)\b/i.test(name || '');
}

// A rolagem do servidor já resolveu o ataque. Esta flecha é apenas visual.
export function combatArrow(effect: AttackEffectEvent, fromY: number, toY: number) {
  const dx = effect.toX - effect.fromX, dz = effect.toZ - effect.fromZ;
  const distance = Math.hypot(dx, dz);
  const miss = effect.hit === false ? .8 / Math.max(distance, .01) : 0;
  return {
    ...effect, toX: effect.toX + dz * miss, toZ: effect.toZ - dx * miss,
    arrow: { fromY, toY, charge: 1, contact: effect.hit !== false,
      arc: distance * .065, flightMs: Math.max(100, distance * 55) },
  };
}
