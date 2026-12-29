import type { MiniatureData, RoomState } from '../types/vtt';

/*
 * Combate por turnos do lado da tela. O servidor é quem manda (ele também
 * recusa e devolve a miniatura); aqui só avisamos antes, sem "pulo".
 */

function sceneMatches(state: RoomState, mini: MiniatureData, sceneId: string): boolean {
  const miniScene =
    mini.sceneId || Object.keys(state.scenes || {})[0] || state.activeSceneId || 'scene-default';
  return miniScene === sceneId;
}

/** Motivo para não deixar andar/atacar agora, ou null se pode. */
export function combatBlockReason(
  state: RoomState,
  mini: MiniatureData,
  kind: 'move' | 'attack',
  x?: number,
  z?: number
): string | null {
  const c = state.combat;
  if (!c?.active || !c.sceneId) return null;
  if (!sceneMatches(state, mini, c.sceneId)) return null;
  if (!c.entries?.some((e) => (e.miniId || e.id) === mini.id)) return null;
  if (c.phase !== 'turns') return 'Em combate: espere todos rolarem a iniciativa.';
  const turn = c.turn;
  if (!turn || turn.miniId !== mini.id) {
    const active = turn ? state.miniatures?.[turn.miniId] : undefined;
    return kind === 'attack'
      ? 'Em combate: só dá para atacar na sua vez.'
      : `Em combate: não é a sua vez${active ? ` (agora é a vez de ${active.name})` : ''}.`;
  }
  if (c.action && c.action.stage !== 'done') {
    return 'Em combate: aguarde a ação atual terminar.';
  }
  if (typeof mini.hp === 'number' && mini.hp <= 0) {
    return 'Caído com 0 PV: role a salvaguarda contra a morte.';
  }
  if (kind === 'attack') {
    return (turn.attacks || 0) >= 1 ? 'Você já atacou neste turno. Passe a vez.' : null;
  }
  if (typeof x === 'number' && typeof z === 'number') {
    const steps = Math.max(
      Math.abs(Math.round(x) - Math.round(turn.x)),
      Math.abs(Math.round(z) - Math.round(turn.z))
    );
    if (steps > turn.moveMax) return `Deslocamento máximo neste turno: ${turn.moveMax} casas.`;
  }
  return null;
}

/** Casas que ainda dá para andar na vez atual. */
export function combatMoveLeft(state: RoomState): number | null {
  const c = state.combat;
  const turn = c?.active && c.phase === 'turns' ? c.turn : null;
  if (!turn) return null;
  const mini = state.miniatures?.[turn.miniId];
  if (!mini) return turn.moveMax;
  const used = Math.max(
    Math.abs(Math.round(mini.x) - Math.round(turn.x)),
    Math.abs(Math.round(mini.z) - Math.round(turn.z))
  );
  return Math.max(0, turn.moveMax - used);
}

export interface CombatMovementSummary {
  miniId: string;
  originX: number;
  originZ: number;
  moveMax: number;
  movesUsed: number;
  movesLeft: number;
  pct: number;
  exhausted: boolean;
}

/** Resumo completo do limite de caminhada no turno atual (HUD + anel 3D). */
export function combatMovementSummary(state: RoomState): CombatMovementSummary | null {
  const c = state.combat;
  const turn = c?.active && c.phase === 'turns' ? c.turn : null;
  if (!turn) return null;
  const moveMax = Math.max(0, Math.round(turn.moveMax || 0));
  const originX = Math.round(turn.x);
  const originZ = Math.round(turn.z);
  const mini = state.miniatures?.[turn.miniId];
  const rawUsed = mini
    ? Math.max(Math.abs(Math.round(mini.x) - originX), Math.abs(Math.round(mini.z) - originZ))
    : 0;
  const movesUsed = Math.min(moveMax, rawUsed);
  const movesLeft = Math.max(0, moveMax - movesUsed);
  const pct = moveMax > 0 ? Math.round((movesLeft / moveMax) * 100) : 0;
  return {
    miniId: turn.miniId,
    originX,
    originZ,
    moveMax,
    movesUsed,
    movesLeft,
    pct,
    exhausted: movesLeft <= 0,
  };
}

const RANGED_NAME_RE =
  /\b(arco|besta|funda|dardo|azagaia|arremess|disparo|tiro|flecha|raio|m[ií]ssil|bola de fogo|rajada|magia|feiti[cç]o|sopro|bow|crossbow|bolt|ray|blast|spell|breath)/i;

/** Alcance do ataque em casas (igual ao servidor). */
export function attackRangeCells(attack: { name?: string; range?: number } | undefined): number {
  const r = Number(attack?.range);
  if (Number.isFinite(r) && r >= 1) return Math.min(60, Math.round(r));
  return RANGED_NAME_RE.test(String(attack?.name || '')) ? 12 : 1;
}

/** A pessoa controla este personagem no combate? */
export function controlsCombatant(
  mini: MiniatureData | undefined,
  role: string,
  userName: string
): boolean {
  if (!mini) return false;
  if (role === 'gm') return true;
  if (mini.isPropOnly || mini.sheet?.isMonster || mini.ownerName === '__GM__') return false;
  const me = userName.toLowerCase();
  if (mini.ownerName) return mini.ownerName.toLowerCase() === me;
  return mini.name.toLowerCase() === me;
}
