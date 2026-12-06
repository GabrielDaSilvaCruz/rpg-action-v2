/*
 * Regras do combate por turnos, usadas pelo gateway e pela IA dos NPCs.
 */

interface CombatMiniLike {
  sheet?: { [key: string]: unknown } | null;
}

/** Quantas casas o personagem anda num turno (vem do "Deslocamento" da ficha). */
export function combatSpeedCells(mini: CombatMiniLike | undefined): number {
  const raw = mini?.sheet?.speed;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Numero puro: acima de 12 e quase certo que esta em pes.
    return clampSpeed(raw > 12 ? raw / 5 : raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const text = raw.toLowerCase();
    const cells = text.match(/(\d+(?:[.,]\d+)?)\s*(?:casas?|quadrados?|sq)/);
    if (cells) return clampSpeed(Number(cells[1].replace(',', '.')));
    const feet = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ft|p[eé]s|feet)/);
    if (feet) return clampSpeed(Number(feet[1].replace(',', '.')) / 5);
    const meters = text.match(/(\d+(?:[.,]\d+)?)\s*m\b/);
    if (meters) return clampSpeed(Number(meters[1].replace(',', '.')) / 1.5);
    const first = text.match(/\d+(?:[.,]\d+)?/);
    if (first) {
      const n = Number(first[0].replace(',', '.'));
      return clampSpeed(n > 12 ? n / 5 : n);
    }
  }
  return 6;
}

function clampSpeed(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 6;
  return Math.max(1, Math.min(24, Math.floor(n)));
}

/** Distancia de movimento no grid (diagonal conta 1, como no D&D 5e). */
export function gridSteps(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.max(Math.abs(Math.round(a.x) - Math.round(b.x)), Math.abs(Math.round(a.z) - Math.round(b.z)));
}

export function rollD20(): number {
  return 1 + Math.floor(Math.random() * 20);
}

export function rollDie(die: number): number {
  return 1 + Math.floor(Math.random() * Math.max(2, die));
}

/** "1d8+3 Cortante" -> { count: 1, die: 8, modifier: 3 } */
export function parseDice(raw: unknown): { count: number; die: number; modifier: number; notation: string } | null {
  const match = String(raw || '').match(/(\d*)\s*[dD]\s*(\d+)(?:\s*([+-])\s*(\d+))?/);
  if (!match) {
    // Dano fixo ("5"): vira 0 dados + 5.
    const flat = String(raw || '').match(/^\s*(\d+)/);
    if (flat) return { count: 0, die: 1, modifier: Number(flat[1]), notation: flat[1] };
    return null;
  }
  const count = Math.max(1, Math.min(20, match[1] ? parseInt(match[1], 10) : 1));
  const die = Math.max(2, Math.min(100, parseInt(match[2], 10)));
  const modifier = match[4] ? (match[3] === '-' ? -1 : 1) * parseInt(match[4], 10) : 0;
  const modStr = modifier ? (modifier > 0 ? `+${modifier}` : `${modifier}`) : '';
  return { count, die, modifier, notation: `${count}d${die}${modStr}` };
}

export function parseBonus(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const m = String(raw || '').match(/[+-]?\s*\d+/);
  return m ? parseInt(m[0].replace(/\s+/g, ''), 10) : 0;
}

export interface SheetAttackLike {
  name?: string;
  bonus?: string | number;
  damage?: string;
  /** false = não rola acerto (acerta sozinho, só rola dano). Padrão: rola acerto contra a CA. */
  needsHit?: boolean;
  /** Alcance em casas. Padrão: corpo a corpo (1), ou 12 se o nome parece de distância. */
  range?: number;
}

const RANGED_NAME_RE =
  /\b(arco|besta|funda|dardo|azagaia|arremess|disparo|tiro|flecha|raio|m[ií]ssil|bola de fogo|rajada|magia|feiti[cç]o|sopro|bow|crossbow|bolt|ray|blast|spell|breath)/i;

/** Alcance do ataque em casas (diagonal conta 1). */
export function attackRangeCells(attack: SheetAttackLike | undefined): number {
  const r = Number(attack?.range);
  if (Number.isFinite(r) && r >= 1) return Math.min(60, Math.round(r));
  return RANGED_NAME_RE.test(String(attack?.name || '')) ? 12 : 1;
}

export function attackNeedsHit(attack: SheetAttackLike | undefined): boolean {
  return attack?.needsHit !== false;
}
