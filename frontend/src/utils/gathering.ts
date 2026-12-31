import { tileKey, type AdventureStationData, type GatheringTarget, type MiniatureData, type RoomState } from '../types/vtt';
import { getContinuousCollisionPenetration } from './collision';

// A animação e os eventos do inventário compartilham a mesma linha do tempo, em ms.
export const GATHER = {
  bait: 950, cast: 1080, reel: 1650,
  strike: 1120, impact: 620, hits: 5,
} as const;

export function miningAngle(target: GatheringTarget) {
  return Math.atan2(target.originX - target.x, target.originZ - target.z);
}

// Old saves have the damage counter only. Fill missing directions using the
// same default as the renderer and drop the previous cycle at respawn.
export function recordMiningHit(station: AdventureStationData | undefined, stage: number, target: GatheringTarget) {
  const angles = Array.from({ length: stage }, (_, i) => station?.miningAngles?.[i] ?? 0);
  angles.push(miningAngle(target));
  return angles;
}

export function rockStage(station: AdventureStationData | undefined, now: number) {
  if (station?.respawnsAt) return station.respawnsAt > now ? GATHER.hits : 0;
  // Veios de salas antigas podiam ficar quebrados, com minério e sem data de retorno.
  const stage = station?.damageStage ?? 0;
  return Number.isInteger(stage) && stage > 0 && stage < GATHER.hits ? stage : 0;
}

export function findFishingSpot(scene: RoomState, actor: MiniatureData) {
  const fx = Math.sin(actor.rotationY);
  const fz = Math.cos(actor.rotationY);
  const openWater = (x: number, z: number) => {
    const cell = scene.tiles[tileKey(x, z)];
    return cell?.terrain === 'water' && (!cell.prop || cell.prop === 'none');
  };
  let spot: { x: number; z: number } | undefined;
  let score = Infinity;
  for (let x = Math.ceil(actor.x - 5); x <= actor.x + 5; x++) {
    for (let z = Math.ceil(actor.z - 5); z <= actor.z + 5; z++) {
      if (!openWater(x, z)) continue;
      const dx = x - actor.x;
      const dz = z - actor.z;
      const distance = Math.hypot(dx, dz);
      if (distance < 0.75 || distance > 5) continue;
      const ahead = (fx * dx + fz * dz) / distance;
      const banks = [openWater(x - 1, z), openWater(x + 1, z), openWater(x, z - 1), openWater(x, z + 1)];
      const cost = Math.abs(distance - 3.5) + (1 - ahead) * 3 + banks.filter(b => !b).length * 0.35;
      if (cost >= score) continue;
      score = cost;
      spot = { x, z };
    }
  }
  return spot;
}

// Aproxima pelo chão livre, sem atravessar obstáculos para alcançar o veio.
export function miningApproach(scene: RoomState, actor: MiniatureData, rock: MiniatureData) {
  const dx = rock.x - actor.x;
  const dz = rock.z - actor.z;
  const distance = Math.hypot(dx, dz);
  const reach = rock.footprint * 0.5 + 0.56;
  let x = actor.x;
  let z = actor.z;
  const steps = Math.ceil((distance - reach) / 0.08);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps * (1 - reach / distance);
    const nx = actor.x + dx * t;
    const nz = actor.z + dz * t;
    const tile = scene.tiles[tileKey(Math.round(nx), Math.round(nz))];
    if (tile?.terrain === 'void' || tile?.terrain === 'lava' || tile?.terrain === 'water' && tile.prop !== 'bridge') break;
    if (getContinuousCollisionPenetration(scene, actor, nx, nz) > 0.0001) break;
    x = nx;
    z = nz;
  }
  if (Math.hypot(rock.x - x, rock.z - z) > reach + 0.48) return;
  return { x, z, travel: Math.hypot(x - actor.x, z - actor.z) };
}
