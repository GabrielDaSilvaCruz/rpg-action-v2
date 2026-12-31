import { resolveWildlife } from './wildlife';
import type { MiniatureData, RoomState } from './npc-ai/npc-ai.types';

export interface WildlifeTarget {
  id: string;
  kind: 'bird' | 'fish';
  name: string;
  x: number;
  y: number;
  z: number;
}

const spells = {
  fire:   { base: 6, power: 10, range: 19, speed: 25 },
  water:  { base: 4, power: 6, range: 19, speed: 24 },
  wind:   { base: 5, power: 7, range: 27, speed: 40 },
  poison: { base: 3, power: 4, range: 17, speed: 21 },
};
export type Spell = keyof typeof spells;

export function isSpell(value: unknown): value is Spell {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(spells, value);
}

export function spellDamage(spell: Spell, charge: number) {
  const { base, power } = spells[spell];
  return Math.round(base + power * charge);
}

export interface BowShot {
  spell?: Spell;
  attackerId: string;
  sceneId: string;
  camera: number[];
  direction: number[];
  charge: number;
  wildlifeTarget?: WildlifeTarget;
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

export function canShoot(mini: MiniatureData, spell?: Spell) {
  const eq = mini?.modularEquipment as { leftHandWeapon?: string; rightHandWeapon?: string; regalia?: string };
  const hands = [eq?.leftHandWeapon, eq?.rightHandWeapon];
  const bow = hands.some(id => /^bow_(wooden|recurve|golden|dark|skull)$/.test(id || ''));
  const magic = hands.some(id => id === 'staff_astral' || id === 'staff_ruby') ||
    ['astral', 'crimson', 'bone'].includes(eq?.regalia || '') ||
    /^(mag[oa]|brux[oa]|feiticeir[oa]|necromante|conjurador[a]?|wizard|mage)\b/i.test(String(mini?.sheet?.classOrRole || '').trim());
  return mini && !mini.isPropOnly && !mini.dead && mini.hp > 0 && !mini.activityPose && !mini.activityTarget &&
    (!mini.pose || mini.pose === 'standing' || mini.pose === 'crouching') &&
    (spell === undefined ? bow : isSpell(spell) && magic && !bow);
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

interface ArrowObstacle {
  m: MiniatureData;
  bottom: number;
  top: number;
  shape: 'cylinder' | 'box';
  radius: number;
  cos: number;
  sin: number;
  halfW: number;
  halfD: number;
}

const propSig = (m: MiniatureData) =>
  `${m.assetId || ''} ${m.assetName || ''} ${m.name || ''} ${m.remoteUrl || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Classifica o volume real de um prop de cenário para colisão de flechas:
 * - Folhagens, flores, arbustos, velas, canecas, tapetes, redes/varas e itens minúsculos
 *   não bloqueiam flechas (retornam null).
 * - Móveis baixos (bancos, cadeiras, banquetas, camas, fogueiras, baús, troncos, bigornas)
 *   têm altura realista (~0.45-0.60m), permitindo atirar por cima deles.
 * - Mesas, barris, caixotes, cercas e carroças têm altura de cintura (~0.75-0.92m).
 * - Árvores bloqueiam apenas no tronco fino (cilindro), não na caixa quadrada da copa.
 * - Casas, paredes, torres, colunas, rochas grandes e estátuas bloqueiam com altura real.
 */
function buildPropArrowObstacle(m: MiniatureData, bottom: number): ArrowObstacle | null {
  if (m.collision === false) return null;
  const station = (m as unknown as { adventureStation?: { kind?: string; respawnsAt?: number } }).adventureStation;
  if (station?.kind === 'mining' && (station.respawnsAt ?? 0) > Date.now()) return null;

  const sig = propSig(m);
  const scale = Number(m.scaleMultiplier) > 0 ? Number(m.scaleMultiplier) : 1;
  const rawW = Number(m.collisionWidth) > 0 ? Number(m.collisionWidth) : (m.footprint || 1) * Math.min(1.2, scale);
  const rawD = Number(m.collisionDepth) > 0 ? Number(m.collisionDepth) : (m.footprint || 1) * Math.min(1.2, scale);

  const hasToken = (re: RegExp) => re.test(sig);

  // 1) Objetos sem corpo sólido para flechas (folhagem, flores, arbustos, clutter, velas, pesca, tapetes)
  if (
    hasToken(/(?:^|[^a-z])(bush|arbusto|arbustos|flower|flowers|flor|flores|fern|samambaia|mushroom|cogumelo|cogumelos|reeds|reed|junco|juncos|grass|grama|herb|erva|cobweb|teia|rug|carpet|tapete|candlestick|candelabro|candle|vela|torch|tocha|lantern|lanterna|mug|caneca|chalice|calice|cup|bowl|plate|prato|bottle|garrafa|potion|pocao|coin|coins|moeda|moedas|skull|cranio|fishing_rod|fish_basket|fishing_net|vara|varas|cesto|rede|butterflies|borboletas|birds|passaros|sign|placa|banner|estandarte|rock_path|caminho|trap|armadilha|spikes|trapdoor|alcapao|stairs|escada|bridge|ponte)(?:$|[^a-z])/)
  ) {
    return null;
  }
  // Props muito pequenos sem altura real
  if (Math.max(rawW, rawD) <= 0.55 && scale <= 0.65) {
    return null;
  }

  const cos = Math.cos(m.rotationY || 0);
  const sin = Math.sin(m.rotationY || 0);

  // 2) Árvores: apenas o tronco fino bloqueia flechas (não o ar ao redor da copa!)
  if (
    hasToken(/(?:^|[^a-z])(tree|arvore|pine|pinheiro|oak|birch|palm|dead_tree|twisted_tree)(?:$|[^a-z])/) &&
    !hasToken(/(?:^|[^a-z])(stump|toco|log|lenha)(?:$|[^a-z])/)
  ) {
    const trunkRadius = Math.max(0.18, Math.min(0.36, Math.min(rawW, rawD) * 0.28 * Math.min(1.3, scale)));
    const treeHeight = Math.max(2.2, 2.8 * scale);
    return { m, bottom, top: bottom + treeHeight, shape: 'cylinder', radius: trunkRadius, cos, sin, halfW: trunkRadius, halfD: trunkRadius };
  }

  // 3) Móveis e objetos baixos (~0.42–0.58m): flecha em pé (1.16m) e agachado (0.81m) passam por cima
  if (
    hasToken(/(?:^|[^a-z])(bench|banco|chair|cadeira|stool|banqueta|bed|cama|chest|bau|campfire|bonfire|fogueira|stump|toco|log|lenha|sack|saco|bag|mochila|anvil|bigorna|grave|tumba|brazier|braseiro|ore|minerio|veio|herb_patch|crate_small)(?:$|[^a-z])/)
  ) {
    const height = Math.min(0.62, Math.max(0.38, 0.5 * scale));
    return { m, bottom, top: bottom + height, shape: 'box', radius: 0, cos, sin, halfW: rawW * 0.42, halfD: rawD * 0.42 };
  }

  // 4) Cobertura na altura da cintura (~0.74–0.92m): flecha em pé (1.16m) passa limpa por cima!
  if (
    hasToken(/(?:^|[^a-z])(table|mesa|barrel|barril|crate|caixote|workbench|bancada|counter|balcao|fence|cerca|railing|cart|carroca|well|poco|trough|pedestal|altar|cage|gaiola)(?:$|[^a-z])/)
  ) {
    const height = Math.min(0.92, Math.max(0.68, 0.82 * scale));
    return { m, bottom, top: bottom + height, shape: 'box', radius: 0, cos, sin, halfW: rawW * 0.44, halfD: rawD * 0.44 };
  }

  // 5) Barraca de mercado: balcão baixo (flecha passa pela abertura superior da barraca)
  if (hasToken(/(?:^|[^a-z])(market_stall|barraca|stall)(?:$|[^a-z])/)) {
    const height = Math.min(0.95, 0.88 * scale);
    return { m, bottom, top: bottom + height, shape: 'box', radius: 0, cos, sin, halfW: rawW * 0.45, halfD: rawD * 0.45 };
  }

  // 6) Estruturas grandes e altas (casas, paredes, torres, colunas, estátuas, rochas grandes, prateleiras)
  if (
    hasToken(/(?:^|[^a-z])(house|casa|cottage|chale|tavern|taverna|blacksmith|forja|cabin|cabana|castle|castelo|tower|torre|wall|parede|muro|gate|portao|column|coluna|pillar|pilar|bookshelf|estante|shelf|prateleira|wardrobe|armario|statue|estatua|cliff|penhasco|boulder|rocha|rock)(?:$|[^a-z])/)
  ) {
    const baseH = hasToken(/(?:^|[^a-z])(house|casa|cottage|tavern|blacksmith|castle|tower|cliff)(?:$|[^a-z])/)
      ? Math.max(2.6, 1.2 * Math.max(rawW, rawD) * scale)
      : hasToken(/(?:^|[^a-z])(rock|rocha|boulder)(?:$|[^a-z])/)
        ? Math.min(1.6, Math.max(0.75, 0.85 * Math.min(rawW, rawD) * scale))
        : Math.max(1.75, 1.5 * scale);
    return { m, bottom, top: bottom + baseH, shape: 'box', radius: 0, cos, sin, halfW: rawW * 0.46, halfD: rawD * 0.46 };
  }

  // 7) Fallback proporcional ao tamanho real (nunca cria paredão invisível de 1.6m em prop pequeno!)
  const minDim = Math.min(rawW, rawD);
  const estHeight = Math.min(1.85, Math.max(0.5, minDim * 0.85 * Math.min(1.3, scale)));
  return { m, bottom, top: bottom + estHeight, shape: 'box', radius: 0, cos, sin, halfW: rawW * 0.44, halfD: rawD * 0.44 };
}

const TILE_PROP_HEIGHT: Record<string, number> = {
  bush: 0,
  torch: 0,
  bench: 0.5,
  chair: 0.52,
  stump: 0.45,
  campfire: 0.45,
  grave: 0.55,
  bed: 0.55,
  chest: 0.55,
  anvil: 0.62,
  brazier: 0.72,
  barrel: 0.82,
  crate: 0.82,
  table: 0.84,
  well: 0.9,
  altar: 0.9,
  rock: 1.0,
  fountain: 1.2,
  fireplace: 1.8,
  bookshelf: 1.9,
  statue: 1.9,
  pillar: 2.4,
  wall: 2.5,
  tree: 2.5,
};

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
  if (shot.spell !== undefined && !isSpell(shot.spell)) return null;
  const spell = shot.spell && spells[shot.spell];
  const range = spell ? 9 + (spell.range - 9) * charge : 5 + 13 * charge;
  const wildlifeMaxRange = spell ? range : 7 + 18 * charge;

  // Valida alvo de fauna (pássaro no céu ou peixe na água) enviado pela mira 3D.
  const speed = spell ? spell.speed : 10 + charge * 13;
  let validWildlife: ReturnType<typeof resolveWildlife>;
  const wt = shot.wildlifeTarget;
  if (
    wt &&
    (wt.kind === 'bird' || wt.kind === 'fish') &&
    typeof wt.id === 'string' &&
    wt.id.length > 0 &&
    wt.id.length <= 48 &&
    Number.isFinite(wt.x) &&
    Number.isFinite(wt.y) &&
    Number.isFinite(wt.z)
  ) {
    const wDist = Math.hypot(wt.x - actor.x, wt.y - fromY, wt.z - actor.z);
    const wTile = tileAt(wt.x, wt.z);
    const wFloor = ground(wTile);
    const rx = wt.x - cx, ry = wt.y - cy, rz = wt.z - cz;
    const proj = rx * dx + ry * dy + rz * dz;
    const perpSq = rx * rx + ry * ry + rz * rz - proj * proj;
    const perp = Math.sqrt(Math.max(0, perpSq));
    const maxPerp = wt.kind === 'bird' ? .95 : .7;
    const envOk =
      wt.kind === 'fish'
        ? wTile?.terrain === 'water' && wTile.prop !== 'bridge'
        : wt.y >= wFloor + 0.4 && wt.y <= wFloor + 20;
    if (wDist >= 0.8 && wDist <= wildlifeMaxRange && proj > 0 && perp <= maxPerp && envOk) {
      validWildlife = resolveWildlife(board,wt,!!spell,{x:actor.x,y:fromY,z:actor.z,speed});
    }
  }

  const obstacles: ArrowObstacle[] = [];
  for (const m of Object.values(board.miniatures)) {
    if (m.id === actor.id || m.dead || m.pickupItem) continue;
    if (Math.hypot(m.x - actor.x, m.z - actor.z) >= Math.max(range, wildlifeMaxRange) + 6) continue;
    const bottom = ground(tileAt(m.x, m.z));
    if (m.isPropOnly) {
      const obs = buildPropArrowObstacle(m, bottom);
      if (obs) obstacles.push(obs);
    } else if (m.hp > 0) {
      const size = sizeOf(m);
      const height = size * (m.pose === 'lying' ? 0.4 : m.pose === 'crouching' || m.pose === 'sitting' ? 1.06 : 1.42);
      obstacles.push({
        m,
        bottom,
        top: bottom + height,
        shape: 'cylinder',
        radius: size * 0.34,
        cos: 1,
        sin: 0,
        halfW: 0,
        halfD: 0,
      });
    }
  }

  function contact(x: number, y: number, z: number): MiniatureData | 'wall' | null {
    const tile = tileAt(x, z);
    const floor = ground(tile);
    const floorLimit =
      validWildlife?.kind === 'fish' && tile?.terrain === 'water' && tile.prop !== 'bridge'
        ? validWildlife.y - .14 : floor;
    if (y <= floorLimit) return 'wall';
    if (tile?.collision && tile.terrain !== 'water') {
      const propName = typeof tile.prop === 'string' && tile.prop !== 'none' ? tile.prop : '';
      const wallH = propName && propName in TILE_PROP_HEIGHT ? TILE_PROP_HEIGHT[propName] : 2.5;
      if (wallH > 0 && y <= floor + wallH) return 'wall';
    }
    for (const o of obstacles) {
      if (y < o.bottom || y > o.top) continue;
      const u = x - o.m.x, v = z - o.m.z;
      if (o.shape === 'box') {
        if (Math.abs(u * o.cos - v * o.sin) <= o.halfW && Math.abs(u * o.sin + v * o.cos) <= o.halfD) return 'wall';
      } else if (u * u + v * v <= o.radius * o.radius) {
        return o.m.isPropOnly ? 'wall' : o.m;
      }
    }
    return null;
  }

  // Convergência da câmera sobre o ombro e da flecha. Ignora o espaço atrás do arqueiro.
  const offset = (actor.x - cx) * dx + (fromY - cy) * dy + (actor.z - cz) * dz;
  let vx = 0, vy = 0, vz = 0;
  if (validWildlife) {
    // Aponta a flecha diretamente para o pássaro/peixe validado; o arco real ainda verifica
    // se algum muro, árvore ou personagem bloqueia a trajetória no caminho.
    vx = validWildlife.x - actor.x;
    vy = validWildlife.y - fromY;
    vz = validWildlife.z - actor.z;
  } else {
    for (let d = Math.max(0, offset) + 0.1; d <= range + 5; d += 0.05) {
      vx = cx + dx * d - actor.x;
      vy = cy + dy * d - fromY;
      vz = cz + dz * d - actor.z;
      if (Math.hypot(vx, vy, vz) >= range || contact(actor.x + vx, fromY + vy, actor.z + vz)) break;
    }
  }
  const distance = Math.hypot(vx, vy, vz);
  if (distance < 0.05) return null;
  const flight = distance / speed;
  const arc = spell ? 0 : 4.9 * flight * flight;
  const steps = Math.ceil(distance / 0.04);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = actor.x + vx * t, y = fromY + vy * t + arc * t * (1 - t), z = actor.z + vz * t;
    const hit = contact(x, y, z);
    if (hit) {
      // A volta é visual. A colisão continua sendo a primeira validada pela sala.
      const orbit = hit !== 'wall' && (shot.spell === 'water' || shot.spell === 'fire')
        ? { x: hit.x, z: hit.z, size: sizeOf(hit) } : undefined;
      const travelMs = Math.max(80, Math.round(1000 * flight * t));
      return {
        fromX: actor.x, fromZ: actor.z, toX: x, toZ: z,
        arrow: {
          fromY, toY: y, arc: arc * t * t, charge, contact: true,
          // Aproximação, flanco (550 ms), subida (500), pausa (300) e bote (700).
          flightMs: orbit ? Math.max(450, travelMs) + 2050 : travelMs,
          ...(orbit && { orbit }),
        },
        targetId: hit !== 'wall' ? hit.id : undefined,
      };
    }
    if (validWildlife) {
      // Check the full trajectory, including cover right in front of the animal.
      if (i === steps) {
        return {
          fromX: actor.x, fromZ: actor.z, toX: validWildlife.x, toZ: validWildlife.z,
          arrow: {
            fromY, toY: validWildlife.y, arc: arc * t * t, charge, contact: true,
            flightMs: Math.max(80, Math.round(1000 * flight * t)),
          },
          targetId: undefined,
          wildlifeHit: {
            id: validWildlife.id,
            kind: validWildlife.kind,
            name: validWildlife.name,
            heading: validWildlife.heading,
          },
        };
      }
    } else if (i === steps) {
      return {
        fromX: actor.x, fromZ: actor.z, toX: x, toZ: z,
        arrow: {
          fromY, toY: y, arc: arc * t * t, charge, contact: false,
          flightMs: Math.max(80, Math.round(1000 * flight * t)),
        },
        targetId: undefined,
      };
    }
  }
}
