import type { MiniatureData, RoomState } from './npc-ai/npc-ai.types';

export interface BowShot {
  attackerId: string;
  sceneId: string;
  camera: number[];
  direction: number[];
  charge: number;
}

interface Stack { name: string; kind: string; quantity: number }

export function spendArrow(inventory: Stack[]): Stack[] | null {
  if (!Array.isArray(inventory)) return null;
  const index = inventory.findIndex(item => item?.kind === 'misc' && item.name === 'Flecha de Caça' &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0);
  if (index < 0) return null;
  const next = inventory.slice();
  const arrow = next[index];
  if (arrow.quantity === 1) next.splice(index, 1);
  else next[index] = { ...arrow, quantity: arrow.quantity - 1 };
  return next;
}

export function canShoot(mini: MiniatureData) {
  const eq = mini?.modularEquipment as { leftHandWeapon?: string; rightHandWeapon?: string };
  return mini && !mini.isPropOnly && !mini.dead && mini.hp > 0 && !mini.activityPose && !mini.activityTarget &&
    (!mini.pose || mini.pose === 'standing' || mini.pose === 'crouching') &&
    [eq?.leftHandWeapon, eq?.rightHandWeapon].some(id => /^bow_(wooden|recurve|golden|dark)$/.test(id || ''));
}

export function surprisedBy(actor: MiniatureData, target: MiniatureData) {
  if (target.pose === 'lying') return true;
  const dx = actor.x - target.x, dz = actor.z - target.z;
  const facing = dx * Math.sin(target.rotationY) + dz * Math.cos(target.rotationY);
  return actor.pose === 'crouching' && facing < -0.2 * Math.hypot(dx, dz);
}

function ground(tile: RoomState['tiles'][string]) {
  if (!tile || tile.terrain === 'void') return 0;
  return (Number(tile.elevation) || 0) * 0.45 +
    (tile.prop === 'bridge' ? 0.28 : tile.terrain === 'water' || tile.terrain === 'lava' ? 0.06 : 0.14);
}

const sizeOf = (m: MiniatureData) => (m.footprint || 1) * (m.scaleMultiplier || 1);
const vector = (v: number[]) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** A mira informa só o raio da câmera. A sala encontra o primeiro obstáculo,
 * depois verifica o arco desde a mão para impedir tiros através de cobertura. */
export function traceArrow(board: RoomState, actor: MiniatureData, shot: BowShot) {
  if (!vector(shot.camera) || !vector(shot.direction) || !Number.isFinite(shot.charge)) return null;
  const tileAt = (x: number, z: number) => board.tiles[`${Math.round(x)},${Math.round(z)}`];
  const [cx, cy, cz] = shot.camera;
  const [dx, dy, dz] = shot.direction;
  const fromY = ground(tileAt(actor.x, actor.z)) + sizeOf(actor) * (actor.pose === 'crouching' ? 0.81 : 1.16);
  if (Math.abs(Math.hypot(dx, dy, dz) - 1) > 0.01 ||
      Math.hypot(cx - actor.x, cy - fromY, cz - actor.z) > 5) return null;
  const charge = Math.max(0, Math.min(1, shot.charge));
  const range = 5 + 13 * charge;
  const obstacles = Object.values(board.miniatures)
    .filter(m => m.id !== actor.id && !m.dead && !m.pickupItem && (m.isPropOnly ? m.collision !== false : m.hp > 0)
      && Math.hypot(m.x - actor.x, m.z - actor.z) < range + 6)
    .map(m => {
      const size = sizeOf(m);
      const height = m.isPropOnly ? Math.max(1.15 * size, 1.6) :
        size * (m.pose === 'lying' ? 0.4 : m.pose === 'crouching' || m.pose === 'sitting' ? 1.06 : 1.4);
      const bottom = ground(tileAt(m.x, m.z));
      return { m, bottom, top: bottom + height, radius: size * 0.34,
        cos: Math.cos(m.rotationY || 0), sin: Math.sin(m.rotationY || 0),
        halfW: (m.collisionWidth || m.footprint || 1) / 2, halfD: (m.collisionDepth || m.footprint || 1) / 2 };
    });

  function contact(x: number, y: number, z: number): MiniatureData | 'wall' | null {
    const tile = tileAt(x, z);
    const floor = ground(tile);
    if (y <= floor || (tile?.collision && tile.terrain !== 'water' && y <= floor + 2.5)) return 'wall';
    for (const o of obstacles) {
      if (y < o.bottom || y > o.top) continue;
      const u = x - o.m.x, v = z - o.m.z;
      if (o.m.isPropOnly) {
        if (Math.abs(u * o.cos - v * o.sin) <= o.halfW && Math.abs(u * o.sin + v * o.cos) <= o.halfD) return 'wall';
      } else if (u * u + v * v <= o.radius * o.radius) return o.m;
    }
    return null;
  }

  // Convergência da câmera sobre o ombro e da flecha. Ignora o espaço atrás do arqueiro.
  const offset = (actor.x - cx) * dx + (fromY - cy) * dy + (actor.z - cz) * dz;
  let vx = 0, vy = 0, vz = 0;
  for (let d = Math.max(0, offset) + 0.1; d <= range + 5; d += 0.05) {
    vx = cx + dx * d - actor.x;
    vy = cy + dy * d - fromY;
    vz = cz + dz * d - actor.z;
    if (Math.hypot(vx, vy, vz) >= range || contact(actor.x + vx, fromY + vy, actor.z + vz)) break;
  }
  const distance = Math.hypot(vx, vy, vz);
  if (distance < 0.05) return null;
  const flight = distance / (10 + charge * 13);
  const arc = 4.9 * flight * flight;
  const steps = Math.ceil(distance / 0.04);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = actor.x + vx * t, y = fromY + vy * t + arc * t * (1 - t), z = actor.z + vz * t;
    const hit = contact(x, y, z);
    if (hit || i === steps) {
      return {
        fromX: actor.x, fromZ: actor.z, toX: x, toZ: z,
        arrow: {
          fromY, toY: y, arc: arc * t * t, charge, contact: Boolean(hit),
          flightMs: Math.max(80, Math.round(1000 * flight * t)),
        },
        targetId: hit && hit !== 'wall' ? hit.id : undefined,
      };
    }
  }
}
