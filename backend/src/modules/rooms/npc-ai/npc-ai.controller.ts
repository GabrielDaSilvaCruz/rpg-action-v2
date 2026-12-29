import type { MiniatureData, RoomState } from './npc-ai.types';
import { cellsToMiniArea } from './collision';
import {
  clanOf,
  clanRelation,
  getNpcRelationship,
  isEligibleSinger,
  isHurt,
  isShopVendorMini,
  NpcVoice,
  profileOf,
  SpeechSituation,
  temperamentOf,
  trustsForCoop,
  voiceFor,
} from './npc-personality';
import { combatSpeedCells } from '../combat-rules';

/** Combate por turnos visto pela IA. */
export interface NpcCombatInfo {
  sceneId: string;
  /** Mini da vez (null enquanto rolam a iniciativa). */
  activeId: string | null;
  /** Identifica o turno (rodada + posição + mini); muda a cada turno. */
  turnKey: string;
  participantIds: string[];
  /** Quem atacou quem neste combate (atacado -> atacantes). */
  enemiesOf: Record<string, string[]>;
}

/** Intervalo minimo entre duas falas do mesmo personagem. */
const MIN_SPEECH_GAP_MS = 2500;

/**
 * IA de movimentacao de personagens marcados com `aiControlled`.
 *
 * Roda no servidor (RoomsGateway), entao funciona com qualquer pessoa
 * conectada na mesa, Mestre ou so jogadores. Gera passos de uma casa por vez,
 * exatamente como um jogador apertando WASD: todos recebem os mesmos
 * `mini:moved` e veem a mesma animacao de caminhada.
 *
 * Comportamentos:
 *  - passear/explorar: anda ate um ponto alcancavel, para, olha em volta;
 *  - encontrar e conversar: vai ate outro NPC/monstro e fica parado ao lado
 *    (a animacao de conversa do viewport cuida do resto);
 *  - reagir a jogadores: NPC para e olha para o jogador; monstro se aproxima
 *    ate ficar ao lado dele;
 *  - viajar por portais (opcional, `aiUsePortals`): entra num portal, passa um
 *    tempo no outro mapa, volta por um portal de retorno e caminha ate o
 *    lugar onde estava antes de sair;
 *  - seguir um jogador de vez em quando, inclusive atravessando portais atras
 *    dele;
 *  - so o personagem ATACADO persegue o jogador que atacou, e NUNCA ataca
 *    sozinho: sozinho, vai chamar um amigo igual a ele (mesmo modelo ou mesmo
 *    nome, ex. "Goblin ..."), procurando pelo mapa e ate em outro mapa
 *    (atravessa portais); sem amigo nenhum, desiste. Em grupo, corre atras do
 *    atacante e ataca quando o alcanca; fora de vista, fica procurando onde o
 *    viu por ultimo. Depois, volta para onde estava.
 */

/** Fala de um personagem da IA (balao em cima dele, por alguns segundos). */
export interface NpcAiSpeech {
  miniId: string;
  text: string;
  sceneId: string;
  /** Grito (ataque, socorro...) aparece com destaque. */
  shout: boolean;
  /** Som de voz que acompanha a fala (pasta em /sfx/voices). */
  voice?: NpcVoice;
  /** Situacao que gerou a fala (o servidor pode trocar o texto por uma fala da IA generativa). */
  situation: SpeechSituation;
  /** Com quem ele fala ou contra quem (parceiro de conversa, atacante, alvo). */
  otherId?: string;
}

const SHOUT_SITUATIONS = new Set<SpeechSituation>(['attacked', 'callHelp', 'spotted', 'attack', 'flee', 'growl', 'command', 'arrest', 'halt']);

/** Ataque feito por um personagem da IA (o servidor transmite como attack:triggered). */
export interface NpcAiAttackOut {
  attackerId: string;
  attackerName: string;
  color?: string;
  targetId: string;
  targetName: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  sceneId: string;
}

/** Ataque visto pela IA (vem do evento attack:triggered). */
export interface NpcAiAttackNotice {
  attackerId?: string;
  attackerName?: string;
  targetId?: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  sceneId?: string;
}

export interface NpcAiMove {
  id: string;
  x: number;
  z: number;
  rotationY: number;
  sceneId: string;
  pose?: 'standing' | 'sitting' | 'lying';
  restingOnId?: string | null;
  restingSlot?: number | null;
  heldDrink?: MiniatureData['heldDrink'];
  actionAnim?: MiniatureData['actionAnim'];
  activityPose?: MiniatureData['activityPose'];
  activityTarget?: MiniatureData['activityTarget'];
  activityPhase?: MiniatureData['activityPhase'];
  activityPhaseStartedAt?: number | null;
}

/** Vínculo criado ao compartilhar pescaria, mineração ou descanso com quem confia. */
export interface NpcCoopBondEvent {
  npcId: string;
  partnerId: string;
  activity: 'fish' | 'mine' | 'rest';
}

export type CanOccupyFn = (
  state: RoomState,
  mini: MiniatureData,
  x: number,
  z: number
) => boolean;

type Mode =
  | 'idle'
  | 'wander'
  | 'seek'
  | 'talk'
  | 'watch'
  | 'chase'
  | 'portal'
  | 'follow'
  | 'banished'
  | 'seek-rest'
  | 'rest'
  | 'seek-fish'
  | 'fish'
  | 'seek-mine'
  | 'mine'
  | 'seek-sit'
  | 'sit'
  | 'seek-drink'
  | 'seek-gather'
  | 'gather'
  | 'seek-dance'
  | 'dance'
  | 'seek-sing'
  | 'sing'
  | 'seek-corner'
  | 'solitude'
  | 'sweep'
  | 'arrest'
  | 'prisoner'
  | 'post';

interface PortalInfo {
  x: number;
  z: number;
  radius?: number;
  targetMap?: string;
  targetX?: number;
  targetZ?: number;
}

/** Viagem por portal: ida, estadia no outro mapa, volta e retorno ao ponto. */
interface Trip {
  phase: 'going' | 'away' | 'returning' | 'goingHome';
  homeSceneId: string;
  homeX: number;
  homeZ: number;
  /** Portal usado na ida (no mapa de origem): ponto de chegada na volta. */
  outPortal: Cell;
  portal?: PortalInfo;
  returnAt: number;
  giveUpAt: number;
}

interface Cell {
  x: number;
  z: number;
}

interface Brain {
  mode: Mode;
  until: number;
  nextStepAt: number;
  path: Cell[];
  partnerId?: string;
  targetId?: string;
  talkCooldownUntil: number;
  portalCooldownUntil: number;
  lookAroundAt: number;
  lastX: number;
  lastZ: number;
  lastSceneId: string;
  /** Posto fixo de NPC de loja/ferraria (atualizado quando o Mestre reposiciona). */
  vendorPost?: { sceneId: string; x: number; z: number; rotationY: number };
  trip?: Trip;
  /** Quando comecou a reagir ao jogador atual e por quanto tempo aguenta. */
  engagedSince: number;
  engageLimit: number;
  /** Jogadores que ele "cansou" de olhar/perseguir, ate quando. */
  ignoredUntil: Record<string, number>;
  /** Seguindo ('casual') ou perseguindo apos ataque ('pursue') um jogador. */
  followId?: string;
  followKind?: 'casual' | 'pursue';
  followUntil: number;
  followCooldownUntil: number;
  followHome?: { sceneId: string; x: number; z: number };
  followLastSeen?: Cell;
  followLastSeenScene?: string;
  followLastSeenAt: number;
  followPortal?: PortalInfo;
  followPortalScene?: string;
  /** Mapa onde o portal escolhido leva (proximo passo da rota). */
  followPortalHop?: string;
  /** Ordem direta de jogador: continuar seguindo ate receber ordem para parar. */
  orderedFollowId?: string;
  /** Fugindo de uma intimidação feita por um personagem. */
  banishedById?: string;
  banishedUntil?: number;
  banishedTargetScene?: string;
  /** Cama escolhida para o descanso autônomo. */
  restBedId?: string;
  restSlot?: number;
  /** Quanto tempo fica deitado quando chegar na cama. */
  restMs?: number;
  /** Acabou de descansar: não volta para a cama antes disso. */
  restCooldownUntil?: number;
  /** Amigos que nao deu para alcancar nesta perseguicao. */
  rallyBlocked?: Set<string>;
  lastSpokeAt: number;
  /** Conversando com um jogador que clicou nele: fica parado olhando para ele. */
  heldById?: string;
  heldUntil?: number;
  /** Estava procurando o atacante (para gritar "achei!" quando reencontrar). */
  wasSearching: boolean;
  /** Fugindo com pouca vida. */
  fleeing: boolean;
  attackReadyAt: number;
  /** Perseguicao: 'rally' = indo buscar aliados iguais a ele antes. */
  pursuePhase?: 'rally' | 'chase' | 'alone';
  rallyAllyId?: string;
  rallyUntil: number;
  /** Procurando o atacante fora de vista, ao redor de onde o viu por ultimo. */
  searchArrived: boolean;
  searchNextAt: number;
  /** Procurando alguém de quem sente falta (ou indo reencontrá-lo). */
  missingId?: string;
  missCheckAt?: number;
  /** Varredura ordenada por um líder: pontos a revistar e quem procurar. */
  sweepPoints?: Cell[];
  sweepSuspectId?: string;
  sweepLeaderId?: string;
  sweepPhase?: 'search' | 'report';
  sweepLookUntil?: number;
  /** Líder: quando pode dar outra ordem de varredura. */
  sweepOrderAt?: number;
  /** Subordinado: quem o comanda agora e para onde volta ao terminar. */
  squadLeaderId?: string;
  squadHome?: { sceneId: string; x: number; z: number };
  /** Guarda prendendo alguém. */
  arrestTargetId?: string;
  arrestPhase?: 'approach' | 'hold' | 'escort';
  prisonSpot?: Cell;
  /** Seguindo por portal alguém que deve prender ao alcançar. */
  pendingArrestId?: string;
  /** Preso: guarda que o leva, líder que mandou prender e até quando. */
  arrestedBy?: string;
  arrestLeaderId?: string;
  prisonerUntil?: number;
  /** Guarda de vigia num ponto. */
  postSpot?: Cell;
  /** Escolta: lado do preso em que o guarda anda (1 = direita, -1 = esquerda). */
  escortSide?: number;
  /** Preso: os dois guardas da escolta, a cela e desde quando espera por eles. */
  prisonEscorts?: string[];
  prisonJailId?: string;
  prisonWaitAt?: number;
  /** A cela bloqueia a passagem: basta ficar encostado nela. */
  prisonBesideOnly?: boolean;
  /** Pensar antes de agir: aguardando a IA, quando pensa de novo, ação atual. */
  thinkPending?: boolean;
  thinkAskedAt?: number;
  nextThinkAt?: number;
  /** Depois de chegar perto do lugar/objeto escolhido, fica ali este tempo. */
  visitTargetId?: string;
  visitLingerMs?: number;
  lastDecision?: string;
  /** Revista: quem está abordando, desde quando e até quando insiste. */
  inspectId?: string;
  inspectAt?: number;
  inspectGiveUpAt?: number;
  /** Vida social / taverna: sentar, beber, reunir, dançar, cantar, isolar-se. */
  seatId?: string;
  seatSlot?: number;
  nextSipAt?: number;
  drinkTargetId?: string;
  drinkCooldownUntil?: number;
  gatherAnchor?: Cell;
  gatherTargetId?: string;
  nextSocialAt?: number;
  danceSpot?: Cell;
  nextDanceAt?: number;
  danceCooldownUntil?: number;
  singSpot?: Cell;
  songIndex?: number;
  songVerse?: number;
  nextVerseAt?: number;
  singCooldownUntil?: number;
  cornerSpot?: Cell;
  /** Atividades interativas (pesca, mineração) e parceria por confiança. */
  fishStandSpot?: Cell;
  fishWaterSpot?: Cell;
  fishStationId?: string;
  fishCooldownUntil?: number;
  mineRockId?: string;
  mineCooldownUntil?: number;
  activityPhase?: 'bait' | 'cast' | 'waiting' | 'bite' | 'reel' | 'ready' | 'swing';
  nextPhaseAt?: number;
  coopPartnerId?: string;
  coopTrustAwarded?: boolean;
  restPartnerId?: string;
}

const STEP_INTERVAL_MS = 430;
const NPC_WATCH_RADIUS = 4.5;
const NPC_WATCH_RELEASE = 6.5;
const MONSTER_CHASE_RADIUS = 5;
const MONSTER_CHASE_RELEASE = 8.5;
const TALK_SEARCH_RADIUS = 10;
const ADJACENT = 1.5;
const MAX_BFS_NODES = 2500;
// Reagir a um jogador parado por perto nao pode travar a IA para sempre.
const ENGAGE_MIN_MS = 12000;
const ENGAGE_MAX_MS = 20000;
const IGNORE_MIN_MS = 45000;
const IGNORE_MAX_MS = 75000;
const FOLLOW_START_RADIUS = 8;
const FOLLOW_KEEP_DISTANCE = 2.3;
/** Ate onde o perseguidor enxerga o atacante; mais longe, ele procura. */
const PURSUE_SIGHT = 9;
/** Aliado a esta distancia = nao esta sozinho (aliado entra junto na hora). */
const ALLY_NEAR = 4;
/** Atacante sumiu para outro mapa ha pouco: segue pelo portal. */
const SAW_LEAVE_MS = 4000;
/** Companheiro de perseguicao a esta distancia = nao esta sozinho. */
const BUDDY_RADIUS = 8;
const RUN_SPEED_FACTOR = 0.55;
const RETURN_PORTAL = '__RETURN__';
/** Saudade: laço mínimo, tempo sumido e alcance de visão para procurar/reencontrar. */
const MISS_MIN_SCORE = 4;
const MISS_AFTER_MS = 60000;
const MISS_SIGHT = 9;
/** O laço cai pela metade a cada meia hora sem conversa (vai esquecendo). */
const BOND_HALF_LIFE_MS = 30 * 60 * 1000;
const BOND_MAX = 20;
/** Varredura mandada por um líder: duração, pausa entre ordens e visão. */
const SWEEP_MS = 90000;
const SWEEP_ORDER_COOLDOWN_MS = 60000;
const SWEEP_SIGHT = 7;
/** Prisão e demais ordens: duração do cerco, da detenção, da guarda e da escolta. */
const ARREST_MS = 90000;
const PRISON_MS = 5 * 60 * 1000;
const POST_MS = 5 * 60 * 1000;
const ESCORT_MS = 5 * 60 * 1000;
/** Aparência/função de quem levanta suspeita numa revista. */
const SUSPECT_RE = /(^|[^a-z])(ladr\w*|ladin\w*|thief|rogue|bandid\w*|gatun\w*|larapi\w*|assassin\w*|batedor\w*|espia\w*|espiao|criminos\w*|fugitiv\w*|pirata\w*|saqueador\w*)/;
const JAIL_RE = /(^|[^a-z])(cela|celas|prisao|cadeia|jaula|masmorra|calabouco|jail|cell|prison|cage)([^a-z]|$)/;

/** Decisão que a IA do provedor tomou para um NPC livre ("pensar antes de agir"). */
export type NpcDecisionAction =
  | 'stay'
  | 'talk'
  | 'visit'
  | 'rest'
  | 'fish'
  | 'mine'
  | 'sit'
  | 'drink'
  | 'gather'
  | 'dance'
  | 'sing'
  | 'solitude'
  | 'follow'
  | 'leave'
  | 'attack';

/** NPC com raiva quer briga: o servidor começa o combate por turnos. */
export interface NpcCombatRequest {
  npcId: string;
  targetId: string;
  sceneId: string;
}
export interface NpcDecision {
  action: NpcDecisionAction;
  targetId?: string;
  /** Quanto tempo fica nisso (ficar parado / perto do lugar). */
  seconds?: number;
}

/** O que um personagem está fazendo agora (para os outros "verem"). */
export type NpcActivity = string;

/** Ordens que um líder dá aos subordinados. */
export type SquadOrderKind = 'sweep' | 'arrest' | 'attack' | 'escort' | 'guard' | 'release' | 'return';
interface SquadOrder {
  kind: SquadOrderKind;
  targetId?: string;
  spot?: Cell;
  announce: boolean;
}

const plainText = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const identityOf = (mini: MiniatureData) => {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  return plainText(`${mini.name || ''} ${sheet.classOrRole || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`);
};

/** NPC que comanda outros (chefe da guarda, capitão, líder do bando...). */
export const isLeaderMini = (mini: MiniatureData) =>
  !mini.isPropOnly &&
  /(^|[^a-z])(chefe|capitao|capita|comandante|lider|sargento|general|lorde|xerife|tenente|chief|captain|boss|commander|leader)([^a-z]|$)/.test(
    identityOf(mini)
  );

const GUARD_RE = /(^|[^a-z])(guardas?|soldad[oa]s?|sentinelas?|vigias?|patrulh\w*|cavaleir[oa]s?|milician[oa]s?|guards?|soldiers?|knights?)([^a-z]|$)/;

/**
 * Quem obedece a um líder no mesmo mapa: guardas do chefe da guarda; senão,
 * os "iguais" a ele (mesmo modelo ou mesma primeira palavra do nome).
 * includeInactive inclui quem está com a IA desligada (o servidor liga ao dar a ordem).
 */
export function squadCandidates(
  leader: MiniatureData,
  all: MiniatureData[],
  sceneOf: (m: MiniatureData) => string,
  includeInactive: boolean
): MiniatureData[] {
  const scene = sceneOf(leader);
  const firstWord = (m: MiniatureData) => plainText(m.name).trim().split(/[^a-z0-9]+/)[0] || '';
  const base = all.filter(
    (m) =>
      m.id !== leader.id &&
      !m.isPropOnly &&
      !isHumanPlayerMini(m) &&
      (includeInactive || m.aiControlled) &&
      Number(m.hp ?? 1) > 0 &&
      sceneOf(m) === scene &&
      !isLeaderMini(m) &&
      !isShopVendorMini(m) &&
      Boolean(m.sheet?.isMonster) === Boolean(leader.sheet?.isMonster)
  );
  if (GUARD_RE.test(identityOf(leader))) {
    const guards = base.filter((m) => GUARD_RE.test(identityOf(m)));
    if (guards.length > 0) return guards;
  }
  const word = firstWord(leader);
  return base.filter(
    (m) => (leader.assetId && m.assetId === leader.assetId) || (word.length >= 3 && firstWord(m) === word)
  );
}

/** Laço de um NPC com alguém: cresce com conversas e menções, decai com o tempo. */
interface Bond {
  score: number;
  at: number;
  lastSeenAt: number;
}

const portalTriggerRadius = (p: PortalInfo) => Math.max(0.65, (p.radius || 1) * 0.95);

const NEIGHBORS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const dist = (a: Cell, b: Cell) => Math.hypot(a.x - b.x, a.z - b.z);
const cellKey = (c: Cell) => `${c.x},${c.z}`;
const facing = (from: Cell, to: Cell) => Math.atan2(to.x - from.x, to.z - from.z);
const angleDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
};

const normalized = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isBedMini = (mini: MiniatureData) => {
  if (!mini.isPropOnly) return false;
  const identity = normalized(
    `${mini.name || ''} ${mini.assetId || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`
  );
  return /(^|[^a-z])(cama|bed|leito)([^a-z]|$)/.test(identity);
};

const bedCapacity = (bed: MiniatureData) => {
  const identity = normalized(`${bed.name || ''} ${bed.assetId || ''} ${bed.assetName || ''}`);
  return /(casal|double|queen|king)/.test(identity) ? 2 : 1;
};

const freeBedSlot = (
  bed: MiniatureData,
  minis: Record<string, MiniatureData>,
  exceptId: string,
  actor?: MiniatureData
): number | undefined => {
  const sleepers = Object.values(minis).filter(
    (other) =>
      other.id !== exceptId &&
      other.pose === 'lying' &&
      other.restingOnId === bed.id
  );
  // Cama de casal: só divide a mesma cama com alguém em quem confia!
  if (actor && sleepers.length > 0 && sleepers.some((s) => !trustsForCoop(actor, s))) {
    return undefined;
  }
  const occupied = new Set(sleepers.map((other) => Number(other.restingSlot) || 0));
  return Array.from({ length: bedCapacity(bed) }, (_, index) => index).find(
    (index) => !occupied.has(index)
  );
};

const tileAt = (
  tiles: RoomState['tiles'] | undefined,
  x: number,
  z: number
): { terrain?: string; prop?: string; collision?: boolean } | undefined => {
  if (!tiles) return undefined;
  return tiles[`${Math.round(x)},${Math.round(z)}`];
};

const isOpenWaterTile = (
  tiles: RoomState['tiles'] | undefined,
  x: number,
  z: number
): boolean => {
  const cell = tileAt(tiles, x, z);
  return cell?.terrain === 'water' && (!cell.prop || cell.prop === 'none');
};

const findBestWaterTargetFrom = (
  tiles: RoomState['tiles'] | undefined,
  stand: Cell
): Cell | undefined => {
  if (!tiles) return undefined;
  let best: Cell | undefined;
  let bestCost = Number.POSITIVE_INFINITY;
  const cx = Math.round(stand.x);
  const cz = Math.round(stand.z);
  for (let wx = cx - 4; wx <= cx + 4; wx += 1) {
    for (let wz = cz - 4; wz <= cz + 4; wz += 1) {
      if (!isOpenWaterTile(tiles, wx, wz)) continue;
      const d = Math.hypot(wx - stand.x, wz - stand.z);
      if (d < 0.95 || d > 4.4) continue;
      const banks = [
        isOpenWaterTile(tiles, wx - 1, wz),
        isOpenWaterTile(tiles, wx + 1, wz),
        isOpenWaterTile(tiles, wx, wz - 1),
        isOpenWaterTile(tiles, wx, wz + 1),
      ].filter((open) => !open).length;
      const cost = Math.abs(d - 2.8) + banks * 0.3;
      if (cost < bestCost) {
        bestCost = cost;
        best = { x: wx, z: wz };
      }
    }
  }
  return best;
};

const sceneHasWaterNear = (
  tiles: RoomState['tiles'] | undefined,
  origin: Cell,
  maxRadius = 18
): boolean => {
  if (!tiles) return false;
  for (const [key, tile] of Object.entries(tiles)) {
    if (tile?.terrain !== 'water' || (tile.prop && tile.prop !== 'none')) continue;
    const [xs, zs] = key.split(',');
    const x = Number(xs);
    const z = Number(zs);
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    if (Math.hypot(x - origin.x, z - origin.z) <= maxRadius) return true;
  }
  return false;
};

const isFishingPropMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) &&
  !mini.pickupItem &&
  (!mini.adventureStation?.kind || mini.adventureStation.kind === 'fishing') &&
  !isHearthMini(mini) &&
  (mini.adventureStation?.kind === 'fishing' ||
    /(vara.*pesca|pesca|pier|cesto de peixe|rede de pesca|fishing)/.test(propIdentity(mini)));

export const isMiningRockMini = (mini: MiniatureData, nowMs = Date.now()) => {
  if (!mini.isPropOnly || mini.pickupItem) return false;
  if (mini.adventureStation?.kind && mini.adventureStation.kind !== 'mining') return false;
  if (isHearthMini(mini)) return false;
  const idStr = propIdentity(mini);
  const isOre =
    mini.adventureStation?.kind === 'mining' ||
    /(^|[^a-z])(veio|minerio|mineracao|mining|pedra de miner|ore|vein)([^a-z]|$)/.test(idStr) ||
    /(q-nature-rock(?:-[12])?(?:\s|$)|rocha grande)/.test(idStr);
  if (!isOre) return false;
  const respawnsAt = Number(mini.adventureStation?.respawnsAt || 0);
  if (respawnsAt > nowMs) return false;
  return true;
};

const propIdentity = (mini: MiniatureData) =>
  normalized(
    `${mini.name || ''} ${mini.assetId || ''} ${mini.assetName || ''} ${mini.aiDescription || ''}`
  );

const isStoolMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) && /(^|[^a-z])(banqueta|stool)([^a-z]|$)/.test(propIdentity(mini));

const isBenchMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) &&
  /(^|[^a-z])(banco|bench)([^a-z]|$)/.test(propIdentity(mini)) &&
  !isStoolMini(mini);

const isChairMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) &&
  /(^|[^a-z])(cadeira|banco|banqueta|trono|chair|bench|stool|throne)([^a-z]|$)/.test(propIdentity(mini));

const isTableMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) &&
  /(^|[^a-z])(mesa|table|balcao|counter|bancada|escrivaninha|desk)([^a-z]|$)/.test(propIdentity(mini));

const isTrainingDummyMini = (mini: MiniatureData) =>
  mini.assetId === 'q-home-dummy' ||
  mini.assetId === 'cat:q-home-dummy' ||
  String(mini.remoteUrl || '').includes('training_dummy') ||
  /boneco de treino|training.?dummy|alvo de pratica/.test(propIdentity(mini));

const isDrinkSourceMini = (mini: MiniatureData) => {
  const idStr = propIdentity(mini);
  if (mini.isPropOnly) {
    if (/(barril|barrel)/.test(idStr) && !/maca|apple/.test(idStr)) return true;
    if (/(prateleira de bebidas|shelf_bottles|bebida|vinho|cerveja|hidromel|caneca|mug|calice|chalice|balcao|bar|taverna)/.test(idStr)) {
      return true;
    }
    return false;
  }
  return /\b(?:taverneir\w*|estalajadeir\w*|innkeeper|garcom|barman)\b/.test(idStr);
};

const isHearthMini = (mini: MiniatureData) =>
  Boolean(mini.isPropOnly) &&
  /(fogueira|lareira|braseiro|campfire|fireplace|brazier)/.test(propIdentity(mini));

const chairCapacity = (chair: MiniatureData) => (isBenchMini(chair) ? 2 : 1);

const seatAnchor = (chair: MiniatureData, slot = 0): Cell => {
  const rot = Number.isFinite(chair.rotationY) ? chair.rotationY : 0;
  const capacity = chairCapacity(chair);
  const lateral = capacity >= 2 ? (slot === 0 ? -0.34 : 0.34) : 0;
  return {
    x: chair.x + Math.cos(rot) * lateral,
    z: chair.z - Math.sin(rot) * lateral,
  };
};

const freeChairSlot = (
  chair: MiniatureData,
  minis: Record<string, MiniatureData>,
  exceptId: string
): number | undefined => {
  const occupied = new Set(
    Object.values(minis)
      .filter(
        (other) =>
          other.id !== exceptId &&
          other.pose === 'sitting' &&
          other.restingOnId === chair.id
      )
      .map((other) => Number(other.restingSlot) || 0)
  );
  return Array.from({ length: chairCapacity(chair) }, (_, index) => index).find(
    (index) => !occupied.has(index)
  );
};

const seatFacing = (
  chair: MiniatureData,
  sameScene: MiniatureData[]
): number => {
  const chairRot = Number.isFinite(chair.rotationY) ? chair.rotationY : 0;
  if (!isBenchMini(chair) && !isStoolMini(chair)) return chairRot;
  const nearestTable = sameScene
    .filter((m) => m.id !== chair.id && isTableMini(m) && dist(m, chair) <= 2.6)
    .sort((a, b) => dist(a, chair) - dist(b, chair))[0];
  if (nearestTable) return facing(chair, nearestTable);
  return chairRot;
};

const drinkForNpc = (
  mini: MiniatureData
): NonNullable<MiniatureData['heldDrink']> => {
  const temp = temperamentOf(mini);
  const clan = clanOf(mini);
  const wantsWine =
    temp === 'noble' ||
    clan.id === 'clan:elves' ||
    clan.id === 'clan:drow' ||
    clan.id === 'clan:arcane';
  return wantsWine
    ? {
        kind: 'wine',
        name: 'Cálice de Vinho',
        modelUrl: '/models/quaternius/props/chalice.glb',
        sipsLeft: 5,
      }
    : {
        kind: 'beer',
        name: 'Caneca de Hidromel',
        modelUrl: '/models/quaternius/props/mug.glb',
        sipsLeft: 5,
      };
};

export const isCharacterMini = (mini: MiniatureData) => !mini.isPropOnly;

export const isMonsterMini = (mini: MiniatureData) => Boolean(mini.sheet?.isMonster);

/** Personagem controlado por uma pessoa (nao e NPC, monstro nem IA). */
export const isHumanPlayerMini = (mini: MiniatureData) =>
  !mini.isPropOnly &&
  !mini.aiControlled &&
  !mini.sheet?.isMonster &&
  mini.ownerName !== '__GM__';

/** Quem pode ser parceiro de conversa de uma IA. */
const isTalkPartnerCandidate = (mini: MiniatureData) =>
  Boolean(mini.aiControlled) && !mini.isPropOnly && !isTrainingDummyMini(mini) && (mini.hp ?? 1) > 0;

interface TalkExchange {
  lastSpeakerId?: string;
  nextAt: number;
}

export class NpcAiController {
  private brains = new Map<string, Brain>();
  private pendingAttacks: NpcAiAttackNotice[] = [];
  private outAttacks: NpcAiAttackOut[] = [];
  private outSpeech: NpcAiSpeech[] = [];
  /** Turno compartilhado de cada par, para uma IA responder depois da outra. */
  private talkExchanges = new Map<string, TalkExchange>();
  /** Ordens recebidas antes do primeiro tick criar o cérebro do personagem. */
  private pendingFollowOrders = new Map<string, string>();
  private pendingRestOrders = new Map<string, string | undefined>();
  private pendingFishOrders = new Map<string, string | undefined>();
  private pendingMineOrders = new Map<string, string | undefined>();
  private pendingTalkOrders = new Map<string, string>();
  private outCoopBonds: NpcCoopBondEvent[] = [];
  private actionSeq = Math.floor(Date.now() % 100000);
  private pendingExpulsions = new Map<string, string>();
  private pendingExpulsionSpeech = new Map<string, { playerId: string; until: number }>();
  /** npcId -> (outroId -> laço). */
  private bonds = new Map<string, Map<string, Bond>>();
  /** Líder -> ordem a executar no próximo passo dele. */
  private pendingSquadOrders = new Map<string, SquadOrder>();
  /** Líder -> último suspeito que mandou procurar ou prender. */
  private lastSuspect = new Map<string, string>();
  /** Alvo -> quando um guarda deu voz de prisão (evita todos gritarem juntos). */
  private arrestCalls = new Map<string, number>();
  /** Líder -> quem já foi revistado nesta busca. */
  private sweepInspected = new Map<string, Set<string>>();
  /** Alvo -> guarda que está abordando (um guarda por pessoa). */
  private inspectClaims = new Map<string, { guardId: string; until: number }>();
  /** NPCs livres esperando a IA decidir o que fazer. */
  private thinkRequests: string[] = [];
  private pendingDecisions = new Map<string, NpcDecision>();
  /** Há IA do provedor disponível nesta mesa? Sem ela, o NPC só observa (não anda à toa). */
  private thinkingEnabled = false;
  /** Combate por turnos em andamento (um mapa por mesa). */
  private combat: NpcCombatInfo | null = null;
  private combatTurn: {
    key: string;
    budget: number;
    attacked: boolean;
    targetId?: string;
    startedAt: number;
    done: boolean;
  } | null = null;
  private finishedTurns: string[] = [];
  private combatRequests: NpcCombatRequest[] = [];

  reset() {
    this.brains.clear();
    this.pendingAttacks = [];
    this.outAttacks = [];
    this.outSpeech = [];
    this.talkExchanges.clear();
    this.pendingFollowOrders.clear();
    this.pendingRestOrders.clear();
    this.pendingFishOrders.clear();
    this.pendingMineOrders.clear();
    this.pendingTalkOrders.clear();
    this.outCoopBonds = [];
    this.pendingExpulsions.clear();
    this.pendingExpulsionSpeech.clear();
    this.bonds.clear();
    this.pendingSquadOrders.clear();
    this.lastSuspect.clear();
    this.arrestCalls.clear();
    this.sweepInspected.clear();
    this.inspectClaims.clear();
    this.thinkRequests = [];
    this.pendingDecisions.clear();
  }

  /** Dá para oferecer "descansar" a este NPC? (cama livre e sem ter acabado de descansar) */
  canOfferRest(
    npcId: string,
    sceneMinis: MiniatureData[],
    actor?: MiniatureData,
    ignoreCooldown = false
  ): boolean {
    const brain = this.brains.get(npcId);
    if (!ignoreCooldown && brain && performance.now() < (brain.restCooldownUntil ?? 0)) return false;
    const minis: Record<string, MiniatureData> = {};
    for (const m of sceneMinis) minis[m.id] = m;
    if (actor) minis[actor.id] = actor;
    return sceneMinis.some((m) => isBedMini(m) && freeBedSlot(m, minis, npcId, actor) !== undefined);
  }

  /** Há local de pesca acessível (água ou estação de pesca) nesta cena? */
  canOfferFish(
    npc: MiniatureData,
    sceneMinis: MiniatureData[],
    tiles?: RoomState['tiles'],
    ignoreCooldown = false
  ): boolean {
    if (isShopVendorMini(npc) || npc.sheet?.isMonster) return false;
    const brain = this.brains.get(npc.id);
    if (!ignoreCooldown && brain && performance.now() < (brain.fishCooldownUntil ?? 0)) return false;
    const hasStation = sceneMinis.some((m) => isFishingPropMini(m) && dist(npc, m) <= 22);
    return (hasStation && sceneHasWaterNear(tiles, npc, 26)) || sceneHasWaterNear(tiles, npc, 18);
  }

  /** Há veio de minério disponível nesta cena? */
  canOfferMine(
    npc: MiniatureData,
    sceneMinis: MiniatureData[],
    ignoreCooldown = false
  ): boolean {
    if (isShopVendorMini(npc) || npc.sheet?.isMonster) return false;
    const brain = this.brains.get(npc.id);
    if (!ignoreCooldown && brain && performance.now() < (brain.mineCooldownUntil ?? 0)) return false;
    const nowMs = Date.now();
    return sceneMinis.some((m) => isMiningRockMini(m, nowMs) && dist(npc, m) <= 22);
  }

  /** Contexto social instantâneo do salão/cena para o cérebro autônomo. */
  socialContextFor(
    npc: MiniatureData,
    sceneId: string,
    sceneMinis: MiniatureData[],
    allMinis: Record<string, MiniatureData>,
    tiles?: RoomState['tiles']
  ) {
    const now = performance.now();
    const brain = this.brains.get(npc.id);
    const livingNpcs = sceneMinis.filter(
      (m) => !m.isPropOnly && !isTrainingDummyMini(m) && Number(m.hp ?? 1) > 0 && !m.sheet?.isMonster
    );
    const hasSeat = sceneMinis.some(
      (m) => isChairMini(m) && freeChairSlot(m, allMinis, npc.id) !== undefined
    );
    const hasDrink =
      (!brain || now >= (brain.drinkCooldownUntil ?? 0)) &&
      sceneMinis.some((m) => isDrinkSourceMini(m));
    const hasFishing = this.canOfferFish(npc, sceneMinis, tiles);
    const hasMining = this.canOfferMine(npc, sceneMinis);
    const hasBed = this.canOfferRest(npc.id, sceneMinis, npc);
    const activeSingerId = this.activeSingerInScene(sceneId, allMinis, npc.id);
    const activeDancerId = this.activeDancerInScene(sceneId, allMinis, npc.id);
    const canSing =
      !activeSingerId &&
      (!brain || now >= (brain.singCooldownUntil ?? 0)) &&
      livingNpcs.length >= 2 &&
      isEligibleSinger(npc, [npc, ...livingNpcs]);
    const gatheringTargetId = this.activeGatherTargetInScene(npc, sceneMinis);
    const sameClanNearbyIds: string[] = [];
    const rivalClanNearbyIds: string[] = [];
    const trustedNearbyIds: string[] = [];
    let trustedCoopActivity:
      | { kind: 'fish' | 'mine' | 'rest'; partnerId: string; partnerName: string }
      | undefined;
    let bestCoopScore = Number.NEGATIVE_INFINITY;

    for (const other of livingNpcs) {
      if (other.id === npc.id) continue;
      const rel = clanRelation(npc, other);
      if (rel === 'same') sameClanNearbyIds.push(other.id);
      else if (rel === 'rival') rivalClanNearbyIds.push(other.id);
      const trusted = trustsForCoop(npc, other);
      if (trusted) {
        trustedNearbyIds.push(other.id);
        const ob = this.brains.get(other.id);
        const d = dist(npc, other);
        if (d <= 20) {
          const trustVal = getNpcRelationship(npc, other).trust + (npc.recruitedPlayerMiniId === other.id ? 40 : 0);
          const isFishingNow =
            other.activityPose === 'fishing' || ob?.mode === 'fish' || ob?.mode === 'seek-fish';
          const isMiningNow =
            other.activityPose === 'mining' || ob?.mode === 'mine' || ob?.mode === 'seek-mine';
          const isRestingNow =
            other.pose === 'lying' || ob?.mode === 'rest' || ob?.mode === 'seek-rest';
          const score = trustVal - d * 2 + (isHumanPlayerMini(other) ? 18 : 0);
          if (isFishingNow && hasFishing && score > bestCoopScore) {
            bestCoopScore = score;
            trustedCoopActivity = { kind: 'fish', partnerId: other.id, partnerName: other.name };
          } else if (isMiningNow && hasMining && score > bestCoopScore) {
            bestCoopScore = score;
            trustedCoopActivity = { kind: 'mine', partnerId: other.id, partnerName: other.name };
          } else if (isRestingNow && hasBed && score > bestCoopScore) {
            bestCoopScore = score;
            trustedCoopActivity = { kind: 'rest', partnerId: other.id, partnerName: other.name };
          }
        }
      }
    }
    return {
      hasSeat,
      hasDrink,
      hasFishing,
      hasMining,
      hasActiveSinger: Boolean(activeSingerId),
      activeSingerId,
      hasActiveDancer: Boolean(activeDancerId),
      activeDancerId,
      canSing,
      hasGathering: Boolean(gatheringTargetId),
      gatheringTargetId,
      sameClanNearbyIds,
      rivalClanNearbyIds,
      trustedNearbyIds,
      trustedCoopActivity,
      sceneNpcCount: livingNpcs.length + 1,
    };
  }

  private activeSingerInScene(
    sceneId: string,
    minis: Record<string, MiniatureData>,
    exceptId?: string
  ): string | undefined {
    for (const [otherId, otherBrain] of this.brains.entries()) {
      if (otherId === exceptId) continue;
      if (otherBrain.mode !== 'sing' && otherBrain.mode !== 'seek-sing') continue;
      const other = minis[otherId];
      if (!other || (other.sceneId || otherBrain.lastSceneId) !== sceneId) continue;
      if (Number(other.hp ?? 1) <= 0) continue;
      return otherId;
    }
    return undefined;
  }

  private activeDancerInScene(
    sceneId: string,
    minis: Record<string, MiniatureData>,
    exceptId?: string
  ): string | undefined {
    for (const [otherId, otherBrain] of this.brains.entries()) {
      if (otherId === exceptId) continue;
      if (otherBrain.mode !== 'dance' && otherBrain.mode !== 'seek-dance') continue;
      const other = minis[otherId];
      if (!other || (other.sceneId || otherBrain.lastSceneId) !== sceneId) continue;
      if (Number(other.hp ?? 1) <= 0) continue;
      return otherId;
    }
    return undefined;
  }

  private activeGatherTargetInScene(
    npc: MiniatureData,
    sceneMinis: MiniatureData[]
  ): string | undefined {
    const candidates = sceneMinis.filter((other) => {
      if (other.isPropOnly || other.id === npc.id || Number(other.hp ?? 1) <= 0) return false;
      if (other.sheet?.isMonster) return false;
      if (clanRelation(npc, other) === 'rival') return false;
      const ob = this.brains.get(other.id);
      return Boolean(
        ob &&
          (ob.mode === 'gather' ||
            ob.mode === 'talk' ||
            ob.mode === 'sit' ||
            ob.mode === 'sing')
      );
    });
    if (candidates.length === 0) return undefined;
    candidates.sort((a, b) => {
      const sameA = clanRelation(npc, a) === 'same' ? -100 : 0;
      const sameB = clanRelation(npc, b) === 'same' ? -100 : 0;
      return sameA + dist(npc, a) - (sameB + dist(npc, b));
    });
    return candidates[0].id;
  }

  /** O servidor avisa se há IA do provedor para os NPCs pensarem. */
  setThinking(enabled: boolean) {
    this.thinkingEnabled = enabled;
  }

  /**
   * Combate por turnos: no mapa do combate ninguém da IA se mexe fora da
   * própria vez. Quem está na vez anda até o deslocamento, ataca uma vez e
   * avisa que terminou (drainFinishedTurns).
   */
  setCombat(info: NpcCombatInfo | null) {
    this.combat = info;
    if (!info) this.combatTurn = null;
  }

  /** Turnos (turnKey) que a IA já terminou e o servidor deve passar. */
  drainFinishedTurns(): string[] {
    const out = this.finishedTurns;
    this.finishedTurns = [];
    return out;
  }

  /** NPCs que precisam decidir o que fazer agora. */
  /** NPCs que decidiram partir para a briga (o servidor inicia o combate). */
  drainCombatRequests(): NpcCombatRequest[] {
    const out = this.combatRequests;
    this.combatRequests = [];
    return out;
  }

  drainThinkRequests(): string[] {
    const out = this.thinkRequests;
    this.thinkRequests = [];
    return out;
  }

  /** Resposta da IA: executa no próximo passo do NPC. */
  applyDecision(npcId: string, decision: NpcDecision) {
    this.pendingDecisions.set(npcId, decision);
    const brain = this.brains.get(npcId);
    if (brain) brain.nextStepAt = Math.min(brain.nextStepAt, performance.now());
  }

  /**
   * Ouviu alguém falando bem perto: se estiver livre, para e olha para quem
   * falou. Devolve false se está ocupado (ordem, briga, preso, conversa).
   */
  glanceAt(npcId: string, speakerId: string, ms: number): boolean {
    const brain = this.brains.get(npcId);
    if (!brain) return true;
    if (brain.mode !== 'idle' && brain.mode !== 'wander') return false;
    if (brain.squadLeaderId || brain.fleeing) return false;
    const now = performance.now();
    brain.heldById = speakerId;
    brain.heldUntil = now + ms;
    brain.path = [];
    brain.nextStepAt = Math.min(brain.nextStepAt, now);
    return true;
  }

  /** Descrição curta do que o personagem está fazendo (vai no contexto da IA). */
  activityOf(miniId: string, minis: Record<string, MiniatureData>): NpcActivity {
    const brain = this.brains.get(miniId);
    const mini = minis[miniId];
    const name = (id?: string) => (id && minis[id]?.name) || 'alguém';
    if (!brain) {
      if (mini?.activityPose === 'fishing') return 'pescando na beira da água';
      if (mini?.activityPose === 'mining') return 'minerando rocha';
      if (mini?.pose === 'lying') return 'deitado descansando';
      if (mini?.pose === 'sitting') return 'sentado';
      return 'parado';
    }
    switch (brain.mode) {
      case 'talk':
        return `conversando com ${name(brain.partnerId)}`;
      case 'seek':
        return `indo falar com ${name(brain.partnerId)}`;
      case 'rest':
        return 'deitado descansando';
      case 'seek-rest':
        return 'indo descansar';
      case 'fish':
        return brain.coopPartnerId
          ? `pescando junto com ${name(brain.coopPartnerId)}`
          : 'pescando na beira da água';
      case 'seek-fish':
        return 'indo pescar';
      case 'mine':
        return brain.coopPartnerId
          ? `minerando junto com ${name(brain.coopPartnerId)}`
          : 'minerando minério';
      case 'seek-mine':
        return 'indo minerar';
      case 'sit':
        return minis[miniId]?.heldDrink ? 'sentado bebendo' : 'sentado relaxando';
      case 'seek-sit':
        return 'indo sentar';
      case 'seek-drink':
        return 'indo pegar uma bebida';
      case 'gather':
        return `reunido com o pessoal (${clanOf(minis[miniId]).label})`;
      case 'seek-gather':
        return 'indo se reunir com o grupo';
      case 'dance':
        return 'dançando animado no salão';
      case 'seek-dance':
        return 'indo dançar';
      case 'sing':
        return 'cantando para o salão';
      case 'seek-sing':
        return 'indo cantar para o pessoal';
      case 'solitude':
        return 'isolado no canto observando';
      case 'seek-corner':
        return 'procurando um canto sossegado';
      case 'follow':
        return brain.followKind === 'pursue' ? `perseguindo ${name(brain.followId)}` : `acompanhando ${name(brain.followId)}`;
      case 'sweep':
        return 'revistando o lugar por ordem do chefe';
      case 'arrest':
        return `prendendo ${name(brain.arrestTargetId)}`;
      case 'prisoner':
        return 'preso pelos guardas';
      case 'post':
        return 'de vigia';
      case 'wander':
        return brain.visitTargetId ? `indo até ${name(brain.visitTargetId)}` : 'andando';
      case 'portal':
        return 'saindo por um portal';
      case 'watch':
      case 'chase':
        return `de olho em ${name(brain.targetId)}`;
      default:
        return brain.thinkPending ? 'pensando no que fazer' : 'parado observando';
    }
  }

  /**
   * Ordem de um líder aos subordinados (vasculhar, prender, atacar, escoltar,
   * vigiar, soltar, voltar aos postos). Executa no próximo passo do líder.
   * `auto` = suspeita espontânea: respeita uma pausa entre ordens.
   */
  orderSquad(
    leaderId: string,
    kind: SquadOrderKind,
    targetId?: string,
    opts: { spot?: Cell; announce?: boolean; auto?: boolean } = {}
  ): boolean {
    const now = performance.now();
    const brain = this.brains.get(leaderId);
    if (opts.auto && brain?.sweepOrderAt && now < brain.sweepOrderAt) return false;
    if (brain) {
      // Para de só olhar para quem conversa com ele: vai dar a ordem.
      brain.heldById = undefined;
      brain.heldUntil = undefined;
      brain.nextStepAt = Math.min(brain.nextStepAt, now);
      if (opts.auto) brain.sweepOrderAt = now + SWEEP_ORDER_COOLDOWN_MS;
    }
    if (targetId && (kind === 'sweep' || kind === 'arrest' || kind === 'attack')) {
      this.lastSuspect.set(leaderId, targetId);
    }
    this.pendingSquadOrders.set(leaderId, { kind, targetId, spot: opts.spot, announce: Boolean(opts.announce) });
    return true;
  }

  /** Suspeita espontânea (ouviu falar de ladrão/intruso): manda vasculhar. */
  orderSweep(leaderId: string, suspectId?: string): boolean {
    return this.orderSquad(leaderId, 'sweep', suspectId, { auto: true, announce: true });
  }

  /** Último suspeito que este líder mandou procurar/prender. */
  lastSuspectOf(leaderId: string): string | undefined {
    return this.lastSuspect.get(leaderId);
  }

  /** Subordinados que podem cumprir a ordem agora (cria o cérebro de quem acabou de ganhar IA). */
  private subordinatesOf(
    leader: MiniatureData,
    minis: Record<string, MiniatureData>,
    sceneOf: (m: MiniatureData) => string,
    now: number
  ): MiniatureData[] {
    return squadCandidates(leader, Object.values(minis), sceneOf, false).filter((m) =>
      this.isFreeForOrders(this.ensureBrain(m, sceneOf(m), now), leader.id)
    );
  }

  /** Pode obedecer a este líder agora? (não foge, não está preso nem servindo a um jogador) */
  private isFreeForOrders(brain: Brain, leaderId: string): boolean {
    if (brain.fleeing || brain.orderedFollowId) return false;
    if (brain.mode === 'banished' || brain.mode === 'prisoner') return false;
    if (brain.mode === 'follow' && brain.followKind === 'pursue') return brain.squadLeaderId === leaderId;
    return true;
  }

  /** Cérebro do personagem (criado na hora se ainda não existe). */
  private ensureBrain(mini: MiniatureData, sceneId: string, now: number): Brain {
    let brain = this.brains.get(mini.id);
    if (!brain) {
      brain = {
        mode: 'idle',
        until: now + rand(500, 2500),
        nextStepAt: now,
        path: [],
        talkCooldownUntil: now + rand(2000, 8000),
        portalCooldownUntil: now + rand(15000, 30000),
        lookAroundAt: now + rand(1500, 4000),
        lastX: mini.x,
        lastZ: mini.z,
        lastSceneId: sceneId,
        ...(isShopVendorMini(mini)
          ? {
              vendorPost: {
                sceneId,
                x: mini.x,
                z: mini.z,
                rotationY: Number.isFinite(mini.rotationY) ? mini.rotationY : 0,
              },
            }
          : {}),
        engagedSince: 0,
        engageLimit: 0,
        ignoredUntil: {},
        followUntil: 0,
        followCooldownUntil: now + rand(20000, 40000),
        followLastSeenAt: 0,
        attackReadyAt: 0,
        lastSpokeAt: 0,
        wasSearching: false,
        fleeing: false,
        rallyUntil: 0,
        searchArrived: false,
        searchNextAt: 0,
      };
      this.brains.set(mini.id, brain);
    }
    return brain;
  }

  /** Larga qualquer tarefa em andamento (sem voltar para casa). */
  private clearTask(brain: Brain) {
    brain.sweepPoints = undefined;
    brain.sweepSuspectId = undefined;
    brain.sweepLeaderId = undefined;
    brain.sweepPhase = undefined;
    brain.sweepLookUntil = undefined;
    brain.arrestTargetId = undefined;
    brain.arrestPhase = undefined;
    brain.prisonSpot = undefined;
    brain.pendingArrestId = undefined;
    brain.postSpot = undefined;
    brain.escortSide = undefined;
    if (brain.inspectId) this.inspectClaims.delete(brain.inspectId);
    brain.inspectId = undefined;
    brain.inspectAt = undefined;
    brain.followId = undefined;
    brain.followKind = undefined;
    brain.followPortal = undefined;
    brain.followHome = undefined;
    brain.missingId = undefined;
    brain.trip = undefined;
    brain.partnerId = undefined;
    brain.targetId = undefined;
    brain.restBedId = undefined;
    brain.restSlot = undefined;
    brain.restPartnerId = undefined;
    brain.fishStandSpot = undefined;
    brain.fishWaterSpot = undefined;
    brain.fishStationId = undefined;
    brain.mineRockId = undefined;
    brain.activityPhase = undefined;
    brain.nextPhaseAt = undefined;
    brain.coopPartnerId = undefined;
    brain.coopTrustAwarded = undefined;
    brain.seatId = undefined;
    brain.seatSlot = undefined;
    brain.nextSipAt = undefined;
    brain.drinkTargetId = undefined;
    brain.gatherAnchor = undefined;
    brain.gatherTargetId = undefined;
    brain.nextSocialAt = undefined;
    brain.danceSpot = undefined;
    brain.nextDanceAt = undefined;
    brain.singSpot = undefined;
    brain.songIndex = undefined;
    brain.songVerse = undefined;
    brain.nextVerseAt = undefined;
    brain.cornerSpot = undefined;
    brain.heldById = undefined;
    brain.heldUntil = undefined;
    brain.path = [];
  }

  /** Terminou a ordem: volta caminhando para o posto de onde saiu. */
  private finishSquadTask(brain: Brain, now: number) {
    const home = brain.squadHome;
    this.clearTask(brain);
    brain.squadLeaderId = undefined;
    brain.squadHome = undefined;
    if (
      home &&
      home.sceneId === brain.lastSceneId &&
      Math.hypot(home.x - brain.lastX, home.z - brain.lastZ) > 0.5
    ) {
      brain.trip = {
        phase: 'goingHome',
        homeSceneId: home.sceneId,
        homeX: home.x,
        homeZ: home.z,
        outPortal: { x: home.x, z: home.z },
        returnAt: 0,
        giveUpAt: 0,
      };
    }
    this.setIdle(brain, now, 1500, 3000);
  }

  /** Solta quem este líder mandou prender. */
  private releasePrisoners(leaderId: string, now: number) {
    for (const brain of this.brains.values()) {
      if (brain.mode === 'prisoner' && brain.arrestLeaderId === leaderId) {
        brain.arrestedBy = undefined;
        brain.arrestLeaderId = undefined;
        brain.prisonerUntil = undefined;
        brain.prisonSpot = undefined;
        brain.prisonEscorts = undefined;
        brain.prisonJailId = undefined;
        this.setIdle(brain, now, 2000, 4000);
      }
    }
  }

  /** Para onde levar o preso: cela/prisão do mapa; senão, até o líder. */
  private prisonSpotFor(
    sameScene: MiniatureData[],
    leader: MiniatureData | undefined,
    sceneId: string,
    sceneOf: (m: MiniatureData) => string,
    here: Cell
  ): { spot: Cell; jailId?: string } | undefined {
    const jail = sameScene
      .filter((m) => m.isPropOnly && JAIL_RE.test(identityOf(m)))
      .sort((a, b) => dist(here, a) - dist(here, b))[0];
    if (jail) return { spot: { x: jail.x, z: jail.z }, jailId: jail.id };
    if (leader && sceneOf(leader) === sceneId) return { spot: { x: leader.x, z: leader.z } };
    return undefined;
  }

  /** Na revista: parece ladrão/intruso? (monstro, goblin, "ladino", acusado...) */
  private looksSuspicious(mini: MiniatureData, leaderId: string | undefined): boolean {
    // Colegas de farda e chefes não são suspeitos.
    if (isLeaderMini(mini) || GUARD_RE.test(identityOf(mini))) return false;
    if (leaderId && this.lastSuspect.get(leaderId) === mini.id) return true;
    if (isMonsterMini(mini) || profileOf(mini).cowardly) return true;
    return SUSPECT_RE.test(identityOf(mini));
  }

  /** Só um guarda dá a voz de prisão a cada 20s. */
  private claimArrestCall(targetId: string, now: number): boolean {
    const at = this.arrestCalls.get(targetId);
    if (at && now - at < 20000) return false;
    this.arrestCalls.set(targetId, now);
    return true;
  }

  /** Coloca um guarda indo prender alguém. */
  private startArrest(brain: Brain, targetId: string, until: number) {
    const leaderId = brain.squadLeaderId;
    const home = brain.squadHome;
    this.clearTask(brain);
    brain.squadLeaderId = leaderId;
    brain.squadHome = home;
    brain.mode = 'arrest';
    brain.arrestTargetId = targetId;
    brain.arrestPhase = 'approach';
    brain.until = until;
  }

  /** Cantos, bordas e centro do mapa: os lugares que os guardas revistam. */
  private sweepSpots(state: RoomState): Cell[] {
    const cols = state.cols || 20;
    const rows = state.rows || 20;
    const xs = [1, Math.floor(cols / 2), cols - 2];
    const zs = [1, Math.floor(rows / 2), rows - 2];
    const spots: Cell[] = [];
    for (const x of xs) for (const z of zs) spots.push({ x, z });
    // Pontos intermediários para mapas grandes.
    if (cols >= 14 || rows >= 14) {
      spots.push(
        { x: Math.floor(cols / 4), z: Math.floor(rows / 4) },
        { x: Math.floor((cols * 3) / 4), z: Math.floor(rows / 4) },
        { x: Math.floor(cols / 4), z: Math.floor((rows * 3) / 4) },
        { x: Math.floor((cols * 3) / 4), z: Math.floor((rows * 3) / 4) }
      );
    }
    return spots;
  }

  /** Distribui a ordem entre os subordinados. */
  private assignSquad(
    leader: MiniatureData,
    guards: MiniatureData[],
    order: SquadOrder,
    state: RoomState,
    sceneOf: (m: MiniatureData) => string,
    now: number
  ) {
    // Ninguém prende/ataca a si mesmo: o alvo sai da lista de quem cumpre a ordem.
    if (order.targetId && (order.kind === 'arrest' || order.kind === 'attack' || order.kind === 'sweep')) {
      guards = guards.filter((g) => g.id !== order.targetId);
      if (guards.length === 0) return;
    }
    const brains = guards.map((g) => this.brains.get(g.id)!);
    if (order.kind === 'release') {
      this.releasePrisoners(leader.id, now);
      brains.forEach((b) => {
        if (b.mode === 'arrest' || b.pendingArrestId) this.finishSquadTask(b, now);
      });
      return;
    }
    if (order.kind === 'return') {
      brains.forEach((b) => this.finishSquadTask(b, now));
      return;
    }
    guards.forEach((guard, index) => {
      const b = brains[index];
      const home = b.squadHome || { sceneId: sceneOf(guard), x: guard.x, z: guard.z };
      this.clearTask(b);
      b.squadLeaderId = leader.id;
      b.squadHome = home;
      // Saem um de cada vez, como quem recebe a ordem.
      b.nextStepAt = now + 500 + index * 300;
    });
    // Um deles responde ao chefe.
    if (brains[0]) {
      brains[0].lastSpokeAt = Number.NEGATIVE_INFINITY;
      this.say(brains[0], guards[0], sceneOf(guards[0]), 'obey', now, 1, 0, leader.id);
    }

    console.log(
      `[IA] ${leader.name}: ordem '${order.kind}'${order.targetId ? ` (alvo ${order.targetId})` : ''} para ${guards.length} subordinado(s)`
    );
    if (order.kind === 'sweep') {
      this.sweepInspected.set(leader.id, new Set());
      const center = { x: leader.x, z: leader.z };
      const ordered = [...this.sweepSpots(state)].sort(
        (a, b) => Math.atan2(a.z - center.z, a.x - center.x) - Math.atan2(b.z - center.z, b.x - center.x)
      );
      guards.forEach((guard, index) => {
        const b = brains[index];
        const left = ordered.filter((_, i) => i % guards.length === index);
        const route: Cell[] = [];
        let from: Cell = { x: guard.x, z: guard.z };
        while (left.length > 0) {
          left.sort((a, c) => dist(from, a) - dist(from, c));
          const next = left.shift()!;
          route.push(next);
          from = next;
        }
        b.mode = 'sweep';
        b.sweepPoints = route;
        b.sweepSuspectId = order.targetId;
        b.sweepLeaderId = leader.id;
        b.sweepPhase = 'search';
        b.until = now + SWEEP_MS;
      });
      return;
    }
    if (order.kind === 'arrest' && order.targetId) {
      brains.forEach((b) => this.startArrest(b, order.targetId!, now + ARREST_MS));
      return;
    }
    if (order.kind === 'attack' && order.targetId) {
      guards.forEach((guard, index) => {
        const b = brains[index];
        this.startFollow(b, guard, sceneOf(guard), order.targetId!, 'pursue', now);
        b.followUntil = now + 60000;
        b.pursuePhase = 'chase';
        b.squadLeaderId = leader.id;
      });
      return;
    }
    if (order.kind === 'escort') {
      const targetId = order.targetId || leader.id;
      guards.forEach((guard, index) => {
        const b = brains[index];
        this.startFollow(b, guard, sceneOf(guard), targetId, 'casual', now);
        b.followUntil = now + ESCORT_MS;
        b.squadLeaderId = leader.id;
      });
      return;
    }
    if (order.kind === 'guard') {
      const spot = order.spot || { x: leader.x, z: leader.z };
      const ring = [
        { x: 0, z: -2 }, { x: 2, z: 0 }, { x: 0, z: 2 }, { x: -2, z: 0 },
        { x: 2, z: -2 }, { x: 2, z: 2 }, { x: -2, z: 2 }, { x: -2, z: -2 },
      ];
      brains.forEach((b, index) => {
        const off = ring[index % ring.length];
        b.mode = 'post';
        b.postSpot = { x: Math.round(spot.x + off.x), z: Math.round(spot.z + off.z) };
        b.until = now + POST_MS;
      });
    }
  }

  /**
   * Fortalece o laço do NPC com alguém (conversou, foi chamado pelo nome...).
   * Quem tem laço forte faz falta quando some: o NPC vai procurá-lo.
   */
  noteBond(npcId: string, otherId: string, weight = 1) {
    if (!npcId || !otherId || npcId === otherId) return;
    let mine = this.bonds.get(npcId);
    if (!mine) {
      mine = new Map();
      this.bonds.set(npcId, mine);
    }
    const now = performance.now();
    const bond = mine.get(otherId);
    if (bond) {
      bond.score = Math.min(BOND_MAX, this.bondScore(bond, now) + weight);
      bond.at = now;
      bond.lastSeenAt = Math.max(bond.lastSeenAt, now);
    } else {
      mine.set(otherId, { score: weight, at: now, lastSeenAt: now });
    }
  }

  private bondScore(bond: Bond, now: number): number {
    return bond.score * Math.pow(0.5, Math.max(0, now - bond.at) / BOND_HALF_LIFE_MS);
  }

  /** Livre para largar o que faz e ir atrás de alguém? */
  private canGoMeet(brain: Brain, now: number): boolean {
    if (brain.fleeing || brain.orderedFollowId) return false;
    if (brain.heldUntil && now < brain.heldUntil) return false;
    if (brain.trip && (brain.trip.phase === 'going' || brain.trip.phase === 'returning')) return false;
    return brain.mode === 'idle' || brain.mode === 'wander' || brain.mode === 'seek';
  }

  /**
   * Um jogador puxou conversa com o personagem: ele para e fica olhando para o
   * jogador por `ms`. Devolve false se o personagem esta ocupado brigando.
   */
  holdForConversation(npcId: string, playerId: string, ms: number): boolean {
    const brain = this.brains.get(npcId);
    if (!brain) return true;
    if (brain.mode === 'follow' && brain.followKind === 'pursue') return false;
    const now = performance.now();
    brain.heldById = playerId;
    brain.heldUntil = now + ms;
    brain.lastSpokeAt = now;
    brain.nextStepAt = Math.min(brain.nextStepAt, now);
    return true;
  }

  /** Ciúme/interesse: aproxima-se do jogador por alguns segundos para chamar atenção. */
  seekAttention(npc: MiniatureData, playerId: string, sceneId: string, ms = 15000): boolean {
    if (isShopVendorMini(npc)) return false;
    const brain = this.brains.get(npc.id);
    if (!brain) return false;
    if (brain.mode === 'banished' || (brain.mode === 'follow' && brain.followKind === 'pursue')) return false;
    // Não desfaz uma ordem permanente. Se já segue este jogador, apenas reage;
    // se pertence/segue outra pessoa, respeita esse vínculo.
    if (brain.orderedFollowId) {
      return brain.orderedFollowId === playerId;
    }
    const now = performance.now();
    brain.heldById = undefined;
    brain.heldUntil = undefined;
    this.startFollow(brain, npc, sceneId, playerId, 'casual', now);
    brain.followUntil = now + ms;
    return true;
  }

  /** Ordem falada "me siga": segue continuamente, inclusive por portais. */
  followByOrder(npc: MiniatureData, playerId: string, sceneId: string): boolean {
    if (isShopVendorMini(npc)) return false;
    const brain = this.brains.get(npc.id);
    if (!brain) {
      this.pendingFollowOrders.set(npc.id, playerId);
      return true;
    }
    brain.orderedFollowId = playerId;
    // Se estiver lutando, guarda a ordem e começa a acompanhar assim que o
    // combate terminar.
    if (brain.mode === 'follow' && brain.followKind === 'pursue') return true;
    const now = performance.now();
    brain.heldById = undefined;
    brain.heldUntil = undefined;
    this.startFollow(brain, npc, sceneId, playerId, 'casual', now);
    brain.followUntil = Number.POSITIVE_INFINITY;
    return true;
  }

  /** Ordem falada para parar: fica no ponto atual e cancela o acompanhamento. */
  stopFollowingByOrder(npcId: string, playerId: string): boolean {
    this.pendingFollowOrders.delete(npcId);
    const brain = this.brains.get(npcId);
    if (!brain) return true;
    if (brain.orderedFollowId && brain.orderedFollowId !== playerId) return false;
    brain.orderedFollowId = undefined;
    // Dispensar cancela o acompanhamento futuro, mas não interrompe uma
    // luta que já está em andamento.
    if (brain.mode === 'follow' && brain.followKind === 'pursue') return true;
    brain.followId = undefined;
    brain.followKind = undefined;
    brain.followPortal = undefined;
    brain.followHome = undefined;
    brain.trip = undefined;
    brain.heldById = undefined;
    brain.heldUntil = undefined;
    this.setIdle(brain, performance.now(), 1000, 2000);
    return true;
  }

  /** Pedido falado para procurar uma cama livre (ou assento/fogueira) e descansar. */
  restByOrder(npcId: string, partnerId?: string): boolean {
    const brain = this.brains.get(npcId);
    if (brain?.mode === 'banished' || (brain?.mode === 'follow' && brain.followKind === 'pursue')) return false;
    this.pendingRestOrders.set(npcId, partnerId);
    if (brain) brain.nextStepAt = Math.min(brain.nextStepAt, performance.now());
    return true;
  }

  /** Pedido falado para ir pescar (sozinho ou acompanhando quem chamou). */
  fishByOrder(npcId: string, partnerId?: string): boolean {
    const brain = this.brains.get(npcId);
    if (brain?.mode === 'banished' || (brain?.mode === 'follow' && brain.followKind === 'pursue')) return false;
    this.pendingFishOrders.set(npcId, partnerId);
    if (brain) brain.nextStepAt = Math.min(brain.nextStepAt, performance.now());
    return true;
  }

  /** Pedido falado para ir minerar (sozinho ou acompanhando quem chamou). */
  mineByOrder(npcId: string, partnerId?: string): boolean {
    const brain = this.brains.get(npcId);
    if (brain?.mode === 'banished' || (brain?.mode === 'follow' && brain.followKind === 'pursue')) return false;
    this.pendingMineOrders.set(npcId, partnerId);
    if (brain) brain.nextStepAt = Math.min(brain.nextStepAt, performance.now());
    return true;
  }

  /** Vínculos de confiança gerados quando NPCs compartilham pesca, mineração ou descanso. */
  drainCoopBonds(): NpcCoopBondEvent[] {
    const out = this.outCoopBonds;
    this.outCoopBonds = [];
    return out;
  }

  /** Pedido para procurar outro NPC no cenário e iniciar uma conversa. */
  talkToByOrder(npcId: string, targetId: string): boolean {
    const brain = this.brains.get(npcId);
    if (brain?.mode === 'banished' || (brain?.mode === 'follow' && brain.followKind === 'pursue')) return false;
    this.pendingTalkOrders.set(npcId, targetId);
    return true;
  }

  /** Intimidação bem-sucedida: corre para longe e evita o personagem. */
  holdBeforeExpulsion(npcId: string, playerId: string, ms: number) {
    const now = performance.now();
    const brain = this.brains.get(npcId);
    if (!brain) {
      this.pendingExpulsionSpeech.set(npcId, { playerId, until: now + ms });
      return;
    }
    brain.mode = 'idle';
    brain.heldById = playerId;
    brain.heldUntil = now + ms;
    brain.followId = undefined;
    brain.followKind = undefined;
    brain.partnerId = undefined;
    brain.path = [];
    brain.nextStepAt = now;
  }

  /** Intimidação bem-sucedida: corre para longe e evita o personagem. */
  expelByThreat(npcId: string, playerId: string): boolean {
    this.pendingFollowOrders.delete(npcId);
    this.pendingExpulsionSpeech.delete(npcId);
    const brain = this.brains.get(npcId);
    if (!brain) {
      this.pendingExpulsions.set(npcId, playerId);
      return true;
    }
    brain.mode = 'banished';
    brain.banishedById = playerId;
    brain.banishedUntil = performance.now() + 60000;
    brain.banishedTargetScene = undefined;
    brain.heldById = undefined;
    brain.heldUntil = undefined;
    brain.orderedFollowId = undefined;
    brain.followId = undefined;
    brain.followKind = undefined;
    brain.followLastSeen = undefined;
    brain.followLastSeenScene = undefined;
    brain.partnerId = undefined;
    brain.path = [];
    brain.nextStepAt = performance.now();
    return true;
  }

  /** Falas que a IA disse desde a ultima chamada. */
  drainSpeech(): NpcAiSpeech[] {
    const out = this.outSpeech;
    this.outSpeech = [];
    return out;
  }

  /** Dispara uma intenção de fala para o gateway gerar via IA (sem frases prontas). */
  private say(
    brain: Brain,
    mini: MiniatureData,
    sceneId: string,
    situation: SpeechSituation,
    now: number,
    chance = 1,
    cooldownMs = 6000,
    otherId?: string
  ): boolean {
    if (now - brain.lastSpokeAt < Math.max(cooldownMs, MIN_SPEECH_GAP_MS)) return false;
    if (Math.random() > chance) return false;
    brain.lastSpokeAt = now;
    this.outSpeech.push({
      miniId: mini.id,
      text: '',
      sceneId,
      shout: SHOUT_SITUATIONS.has(situation),
      voice: voiceFor(mini, situation),
      situation,
      otherId,
    });
    return true;
  }

  /** Ataques que a IA fez desde a ultima chamada. */
  drainAttacks(): NpcAiAttackOut[] {
    const out = this.outAttacks;
    this.outAttacks = [];
    return out;
  }

  /** Avisa a IA de um ataque; e processado no proximo tick. */
  notifyAttack(notice: NpcAiAttackNotice) {
    this.pendingAttacks.push(notice);
    if (this.pendingAttacks.length > 20) this.pendingAttacks.shift();
  }

  tick(
    room: RoomState,
    scenes: NonNullable<RoomState['scenes']>,
    canOccupy: CanOccupyFn,
    now = performance.now()
  ): NpcAiMove[] {
    const sceneIds = Object.keys(scenes);
    const firstSceneId = sceneIds[0] || 'scene-default';
    const sceneOf = (mini: MiniatureData) => mini.sceneId || firstSceneId;

    // Posicoes locais: passos decididos neste tick ja ocupam a casa, para duas
    // IAs nao entrarem no mesmo lugar ao mesmo tempo.
    const minis: Record<string, MiniatureData> = { ...room.miniatures };
    const moves: NpcAiMove[] = [];
    const aiIds = Object.values(minis)
      .filter((m) => m.aiControlled && !m.isPropOnly && (m.hp ?? 1) > 0)
      .map((m) => m.id);

    for (const id of this.brains.keys()) {
      if (!aiIds.includes(id)) this.brains.delete(id);
    }
    for (const [key, exchange] of this.talkExchanges) {
      if (now - exchange.nextAt > 60000) this.talkExchanges.delete(key);
    }

    // Ataque de jogador: so o personagem atacado reage. Aliados iguais a ele
    // por perto entram junto; se estiver sozinho, vai buscar algum antes.
    const attacks = this.pendingAttacks;
    this.pendingAttacks = [];
    for (const atk of attacks) {
      const attacker =
        (atk.attackerId && minis[atk.attackerId]) ||
        Object.values(minis).find(
          (m) =>
            m.name === atk.attackerName &&
            Math.hypot(m.x - atk.fromX, m.z - atk.fromZ) < 0.75
        );
      if (!attacker || !isHumanPlayerMini(attacker)) {
        console.log(`[IA] ataque ignorado: atacante ${attacker ? attacker.name + ' nao e jogador' : 'nao encontrado'}`);
        continue;
      }
      const victim =
        (atk.targetId && minis[atk.targetId]) ||
        Object.values(minis).find(
          (m) => m.aiControlled && Math.hypot(m.x - atk.toX, m.z - atk.toZ) < 0.75
        );
      if (!victim || !aiIds.includes(victim.id)) {
        console.log(`[IA] ataque de ${attacker.name} ignorado: alvo ${victim ? victim.name + ' sem IA ativa' : 'nao e personagem'}`);
        continue;
      }
      const brain = this.brains.get(victim.id);
      if (!brain) continue;
      console.log(`[IA] ${victim.name} foi atacado por ${attacker.name}: vai perseguir`);
      const wasPursuing =
        brain.mode === 'follow' && brain.followKind === 'pursue' && brain.followId === attacker.id;
      const victimScene = sceneOf(victim);
      if (!wasPursuing) this.say(brain, victim, victimScene, 'attacked', now, 1, 0, attacker.id);
      const seenFrom: Cell = { x: atk.fromX, z: atk.fromZ };

      this.recruit(victim, attacker.id, seenFrom, victimScene, now, sceneOf);
      // Amigos iguais a ele ali do lado entram na hora; se estiver sozinho, o
      // proprio tick manda ele chamar alguem antes de ir atras.
      for (const ally of this.findAllies(victim, Object.values(minis), sceneOf, false)) {
        if (dist(victim, ally) <= ALLY_NEAR) {
          this.recruit(ally, attacker.id, seenFrom, victimScene, now, sceneOf);
        }
      }
    }

    const sceneStateCache = new Map<string, RoomState>();
    const sceneState = (sceneId: string): RoomState => {
      const scene = scenes[sceneId];
      const filtered: Record<string, MiniatureData> = {};
      for (const m of Object.values(minis)) {
        if (sceneOf(m) === sceneId) filtered[m.id] = m;
      }
      const state: RoomState = {
        ...room,
        cols: Math.max(4, Math.min(32, scene?.cols || room.cols || 20)),
        rows: Math.max(4, Math.min(32, scene?.rows || room.rows || 20)),
        tiles: scene?.tiles || room.tiles || {},
        annotations: scene?.annotations || room.annotations || {},
        miniatures: filtered,
      };
      sceneStateCache.set(sceneId, state);
      return state;
    };

    for (const id of aiIds) {
      const mini = minis[id];
      if (!mini) continue;
      const sceneId = sceneOf(mini);
      const here: Cell = { x: mini.x, z: mini.z };

      const isShopVendor = isShopVendorMini(mini);
      let brain = this.ensureBrain(mini, sceneId, now);
      if (isShopVendor && !brain.vendorPost) {
        brain.vendorPost = {
          sceneId,
          x: mini.x,
          z: mini.z,
          rotationY: Number.isFinite(mini.rotationY) ? mini.rotationY : 0,
        };
      }
      const pendingFollowId = this.pendingFollowOrders.get(id);
      if (pendingFollowId) {
        if (!isShopVendor) {
          brain.orderedFollowId = pendingFollowId;
          this.startFollow(brain, mini, sceneId, pendingFollowId, 'casual', now);
          brain.followUntil = Number.POSITIVE_INFINITY;
        }
        this.pendingFollowOrders.delete(id);
      }
      const pendingExpulsionId = this.pendingExpulsions.get(id);
      if (pendingExpulsionId) {
        if (!isShopVendor) {
          brain.mode = 'banished';
          brain.banishedById = pendingExpulsionId;
          brain.banishedUntil = now + 60000;
          brain.banishedTargetScene = undefined;
          brain.path = [];
          brain.nextStepAt = now;
        }
        this.pendingExpulsions.delete(id);
      }
      const pendingSpeech = this.pendingExpulsionSpeech.get(id);
      if (pendingSpeech) {
        brain.mode = 'idle';
        brain.heldById = pendingSpeech.playerId;
        brain.heldUntil = pendingSpeech.until;
        brain.path = [];
        this.pendingExpulsionSpeech.delete(id);
      }

      // Mestre moveu este personagem na mao: respeita, cancela a viagem e
      // espera um pouco (para NPC de loja, atualiza o posto fixo na nova posição).
      if (brain.lastX !== mini.x || brain.lastZ !== mini.z || brain.lastSceneId !== sceneId) {
        this.setIdle(brain, now, 4000, 7000);
        brain.trip = undefined;
        brain.lastX = mini.x;
        brain.lastZ = mini.z;
        brain.lastSceneId = sceneId;
        if (isShopVendor) {
          brain.vendorPost = {
            sceneId,
            x: mini.x,
            z: mini.z,
            rotationY: Number.isFinite(mini.rotationY) ? mini.rotationY : 0,
          };
        }
      }
      if (!mini.aiUsePortals && brain.trip && brain.trip.phase === 'going') {
        brain.trip = undefined;
        if (brain.mode === 'portal') this.setIdle(brain, now, 1000, 2000);
      }

      // Combate por turnos neste mapa: apenas quem PARTICIPA do combate fica
      // travado esperando a vez; observadores de fora continuam sua rotina.
      const combat = this.combat;
      const inCombatScene = Boolean(combat && combat.sceneId === sceneId);
      const isCombatParticipant = Boolean(
        inCombatScene && combat!.participantIds.includes(id)
      );
      if (isCombatParticipant && combat!.activeId !== id) {
        brain.path = [];
        continue;
      }

      if (now < brain.nextStepAt) continue;

      const state = sceneStateCache.get(sceneId) || sceneState(sceneId);
      const sameScene = Object.values(minis).filter(
        (m) => m.id !== id && sceneOf(m) === sceneId
      );
      const players = sameScene.filter(
        (p) => isHumanPlayerMini(p) && (brain!.ignoredUntil[p.id] ?? 0) <= now
      );
      const nearestPlayer = this.pickPreferredPlayer(mini, here, players);

      const emit = (x: number, z: number, rotationY: number, toSceneId = sceneId) => {
        const stoodUp = mini.pose === 'lying' || mini.pose === 'sitting';
        const clearedActivity = Boolean(mini.activityPose || mini.activityTarget);
        const next = {
          ...mini,
          x,
          z,
          rotationY,
          sceneId: toSceneId,
          ...(stoodUp
            ? { pose: 'standing' as const, restingOnId: null, restingSlot: null }
            : {}),
          ...(clearedActivity
            ? {
                activityPose: null,
                activityTarget: null,
                activityPhase: null,
                activityPhaseStartedAt: null,
              }
            : {}),
        };
        minis[id] = next;
        if (toSceneId === sceneId) {
          state.miniatures[id] = next;
        } else {
          sceneStateCache.delete(sceneId);
          sceneStateCache.delete(toSceneId);
        }
        brain!.lastX = x;
        brain!.lastZ = z;
        brain!.lastSceneId = toSceneId;
        moves.push({
          id,
          x,
          z,
          rotationY,
          sceneId: toSceneId,
          ...(stoodUp
            ? { pose: 'standing' as const, restingOnId: null, restingSlot: null }
            : {}),
          ...(clearedActivity
            ? {
                activityPose: null,
                activityTarget: null,
                activityPhase: null,
                activityPhaseStartedAt: null,
              }
            : {}),
        });
      };
      const emitPose = (
        pose: 'standing' | 'sitting' | 'lying',
        restingOnId: string | null,
        restingSlot: number | null,
        x: number,
        z: number,
        rotationY: number
      ) => {
        const clearedActivity = Boolean(mini.activityPose || mini.activityTarget);
        const next = {
          ...mini,
          x,
          z,
          rotationY,
          pose,
          restingOnId,
          restingSlot,
          sceneId,
          ...(clearedActivity
            ? {
                activityPose: null,
                activityTarget: null,
                activityPhase: null,
                activityPhaseStartedAt: null,
              }
            : {}),
        };
        minis[id] = next;
        state.miniatures[id] = next;
        brain!.lastX = x;
        brain!.lastZ = z;
        moves.push({
          id,
          x,
          z,
          rotationY,
          sceneId,
          pose,
          restingOnId,
          restingSlot,
          ...(clearedActivity
            ? {
                activityPose: null,
                activityTarget: null,
                activityPhase: null,
                activityPhaseStartedAt: null,
              }
            : {}),
        });
      };
      const emitActivity = (
        activityPose: MiniatureData['activityPose'],
        activityTarget: MiniatureData['activityTarget'],
        activityPhase: MiniatureData['activityPhase'],
        rotationY = mini.rotationY
      ) => {
        const startedAt = activityPose ? Date.now() : null;
        const next: MiniatureData = {
          ...mini,
          rotationY,
          activityPose,
          activityTarget,
          activityPhase,
          activityPhaseStartedAt: startedAt,
        };
        minis[id] = next;
        state.miniatures[id] = next;
        moves.push({
          id,
          x: mini.x,
          z: mini.z,
          rotationY,
          sceneId,
          activityPose,
          activityTarget,
          activityPhase,
          activityPhaseStartedAt: startedAt,
        });
      };
      const emitAction = (
        kind: 'consume' | 'dance' | 'interact' | 'persuade',
        opts: {
          drinkUrl?: string;
          heldDrink?: MiniatureData['heldDrink'];
          rotationY?: number;
        } = {}
      ) => {
        const seq = ++this.actionSeq;
        const nextRot = opts.rotationY ?? mini.rotationY;
        const actionAnim: NonNullable<MiniatureData['actionAnim']> = {
          kind,
          seq,
          ...(opts.drinkUrl ? { drinkUrl: opts.drinkUrl } : {}),
        };
        const next: MiniatureData = {
          ...mini,
          rotationY: nextRot,
          actionAnim,
          ...(opts.heldDrink !== undefined ? { heldDrink: opts.heldDrink } : {}),
        };
        minis[id] = next;
        state.miniatures[id] = next;
        moves.push({
          id,
          x: mini.x,
          z: mini.z,
          rotationY: nextRot,
          sceneId,
          actionAnim,
          ...(opts.heldDrink !== undefined ? { heldDrink: opts.heldDrink } : {}),
        });
      };
      const faceTowards = (target: Cell) => {
        const rot = facing(here, target);
        if (angleDiff(rot, mini.rotationY) > 0.35) emit(mini.x, mini.z, rot);
      };
      const stepAlongPath = (allowPortals = false, running = false): boolean => {
        const next = brain!.path[0];
        if (!next) return false;
        if (!this.isFree(state, mini, next, canOccupy, minis, allowPortals)) {
          brain!.path = [];
          return false;
        }
        brain!.path.shift();
        emit(next.x, next.z, facing(here, next));
        brain!.nextStepAt = now + this.stepDelay(mini) * (running ? RUN_SPEED_FACTOR : 1);
        return true;
      };

      // Leva o personagem a outro mapa pelo portal mais adequado. Devolve
      // false se nao ha portal/caminho; true enquanto esta indo (ja agendou).
      // Sai na porta do outro lado; `rightBehind` (viu o jogador entrar agora)
      // faz sair logo atras dele.
      const travelTo = (
        destScene: string,
        fallbackNear: Cell | undefined,
        running: boolean,
        rightBehind?: Cell
      ): boolean => {
        if (!brain!.followPortal || brain!.followPortalScene !== destScene) {
          const near =
            brain!.followLastSeen && brain!.followLastSeenScene === sceneId ? brain!.followLastSeen : here;
          // Rota por varios mapas: pega o portal para o proximo mapa do caminho.
          const hop = this.nextHop(sceneId, destScene, scenes);
          brain!.followPortal = hop ? this.findPortalTo(state, sceneId, hop, near, scenes) : undefined;
          brain!.followPortalScene = destScene;
          brain!.followPortalHop = hop;
          brain!.path = [];
          if (!brain!.followPortal || !hop) return false;
        }
        const portal = brain!.followPortal;
        const hopScene = brain!.followPortalHop || destScene;
        if (dist(here, portal) <= portalTriggerRadius(portal)) {
          const destState = sceneStateCache.get(hopScene) || sceneState(hopScene);
          const portalTarget =
            typeof portal.targetX === 'number' && typeof portal.targetZ === 'number'
              ? { x: portal.targetX, z: portal.targetZ }
              : undefined;
          const returningHome = brain!.trip && hopScene === brain!.trip.homeSceneId;
          // Portal de retorno nao tem destino fixo: sai pela porta do outro
          // mapa que leva de volta a este.
          const backDoor = (Object.values(destState.annotations || {}) as PortalInfo[])
            .filter((a) => (a as { kind?: string }).kind === 'portal' && a.targetMap === sceneId)
            .sort((a, b) => dist(a, fallbackNear || a) - dist(b, fallbackNear || b))[0];
          const arrival = this.arrivalCell(
            destState,
            mini,
            (hopScene === destScene ? rightBehind : undefined) ||
              portalTarget ||
              (returningHome ? brain!.trip!.outPortal : undefined) ||
              (backDoor ? { x: backDoor.x, z: backDoor.z } : undefined) ||
              fallbackNear || { x: 8, z: 8 },
            canOccupy,
            minis
          );
          if (!arrival) {
            brain!.nextStepAt = now + 800;
            return true;
          }
          this.ensureTrip(brain!, mini, sceneId, portal, hopScene);
          emit(arrival.x, arrival.z, mini.rotationY, hopScene);
          brain!.followPortal = undefined;
          brain!.path = [];
          brain!.nextStepAt = now + 500;
          return true;
        }
        if (brain!.path.length === 0) {
          brain!.path = this.findPath(
            state,
            mini,
            here,
            (c) => dist(c, portal) <= portalTriggerRadius(portal),
            canOccupy,
            minis,
            true
          );
          if (brain!.path.length === 0) return false;
        }
        if (!stepAlongPath(true, running)) brain!.nextStepAt = now + 500;
        return true;
      };

      // Anda (ou atravessa mapas) ate ficar a `keep` casas de alguem.
      // Devolve 'arrived', 'moving' ou 'fail'.
      const goTo = (who: MiniatureData, keep: number, running: boolean): 'arrived' | 'moving' | 'fail' => {
        const whoScene = sceneOf(who);
        if (whoScene !== sceneId) {
          return travelTo(whoScene, undefined, running) ? 'moving' : 'fail';
        }
        if (dist(here, who) <= keep) return 'arrived';
        const lastStep = brain!.path[brain!.path.length - 1];
        if (!lastStep || dist(lastStep, who) > keep) {
          brain!.path = this.findPath(state, mini, here, (c) => dist(c, who) <= keep, canOccupy, minis, true);
        }
        if (!stepAlongPath(true, running)) brain!.nextStepAt = now + 500;
        return 'moving';
      };

      // Combate por turnos: é a vez deste NPC participante. Anda até o deslocamento da
      // ficha na direção do inimigo, ataca uma vez se alcançar e passa a vez.
      if (isCombatParticipant && combat) {
        if (mini.activityPose || mini.activityTarget) {
          emitActivity(null, null, null);
        }
        const key = combat.turnKey;
        const myBrain = brain;
        const pickTarget = (): MiniatureData | undefined => {
          const alive = combat.participantIds
            .map((pid) => minis[pid])
            .filter(
              (m): m is MiniatureData =>
                !!m && m.id !== id && sceneOf(m) === sceneId && !m.isPropOnly && (m.hp ?? 1) > 0
            );
          const enemyIds = new Set(combat.enemiesOf[id] || []);
          // Quem eu mesmo ataquei (ou com quem decidi brigar) também é inimigo.
          for (const [victimId, attackers] of Object.entries(combat.enemiesOf)) {
            if (attackers.includes(id)) enemyIds.add(victimId);
          }
          if (myBrain.mode === 'follow' && myBrain.followKind === 'pursue' && myBrain.followId) {
            enemyIds.add(myBrain.followId);
          }
          let pool = alive.filter((m) => enemyIds.has(m.id));
          if (!pool.length) {
            pool = isMonsterMini(mini)
              ? alive.filter((m) => !isMonsterMini(m))
              : alive.filter((m) => isMonsterMini(m));
          }
          if (!pool.length && !isMonsterMini(mini)) {
            // Quem atacou alguém do lado dele (NPC/jogador que não é monstro).
            pool = alive.filter((m) =>
              Object.entries(combat.enemiesOf).some(
                ([victimId, attackers]) =>
                  victimId !== m.id &&
                  attackers.includes(m.id) &&
                  !!minis[victimId] &&
                  !isMonsterMini(minis[victimId])
              )
            );
          }
          return pool.sort((a, b) => dist(here, a) - dist(here, b))[0];
        };

        if (!this.combatTurn || this.combatTurn.key !== key) {
          const target = pickTarget();
          this.combatTurn = {
            key,
            budget: combatSpeedCells(mini),
            attacked: false,
            targetId: target?.id,
            startedAt: now,
            done: false,
          };
          brain.path = [];
          if (target) faceTowards(target);
          console.log(
            `[Combate] vez de ${mini.name}: ${target ? `alvo ${target.name}` : 'sem inimigo, vai passar'}`
          );
          // Um instante "pensando" antes de agir, para dar para acompanhar.
          brain.nextStepAt = now + 1100;
          continue;
        }
        const turn = this.combatTurn;
        if (turn.done) continue;
        const finish = () => {
          turn.done = true;
          myBrain.path = [];
          this.finishedTurns.push(key);
        };
        const target = turn.targetId ? minis[turn.targetId] : undefined;
        if (
          turn.attacked ||
          !target ||
          (target.hp ?? 1) <= 0 ||
          sceneOf(target) !== sceneId ||
          now - turn.startedAt > 25000
        ) {
          finish();
          continue;
        }
        const profile = profileOf(mini);
        if (dist(here, target) <= profile.attackRange) {
          brain.path = [];
          faceTowards(target);
          turn.attacked = true;
          this.say(brain, mini, sceneId, 'attack', now, 0.6, 0, target.id);
          this.outAttacks.push({
            attackerId: id,
            attackerName: mini.name,
            color: typeof mini.color === 'string' ? mini.color : undefined,
            targetId: target.id,
            targetName: target.name,
            fromX: mini.x,
            fromZ: mini.z,
            toX: target.x,
            toZ: target.z,
            sceneId,
          });
          // Espera o golpe aparecer antes de passar a vez.
          brain.nextStepAt = now + 3200;
          continue;
        }
        if (turn.budget <= 0) {
          finish();
          continue;
        }
        const keep = profile.ranged ? profile.attackRange - 0.5 : ADJACENT;
        const lastStep = brain.path[brain.path.length - 1];
        if (!lastStep || dist(lastStep, target) > keep) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, target) <= keep, canOccupy, minis);
          if (!brain.path.length) {
            // Sem caminho até encostar (cercado): chega o mais perto que der.
            const { parents, order } = this.bfs(state, mini, here, canOccupy, minis, turn.budget);
            let best: Cell | undefined;
            for (const c of order) {
              if (dist(c, target) < dist(best || here, target) - 0.01) best = c;
            }
            if (best) brain.path = this.rebuild(parents, best);
          }
        }
        if (!stepAlongPath(false, false)) {
          finish();
          continue;
        }
        turn.budget -= 1;
        continue;
      }

      if (this.pendingRestOrders.has(id)) {
        const restPartnerId = this.pendingRestOrders.get(id);
        this.pendingRestOrders.delete(id);
        const restPartner = restPartnerId ? minis[restPartnerId] : undefined;
        const anchor = restPartner && sceneOf(restPartner) === sceneId ? restPartner : here;
        const freeBed = sameScene
          .filter(
            (candidate) =>
              isBedMini(candidate) &&
              dist(here, candidate) <= 24 &&
              freeBedSlot(candidate, minis, mini.id, mini) !== undefined
          )
          .sort((a, b) => dist(anchor, a) - dist(anchor, b))[0];
        if (freeBed) {
          if (mini.activityPose) emitActivity(null, null, null);
          brain.mode = 'seek-rest';
          brain.restBedId = freeBed.id;
          brain.restSlot = freeBedSlot(freeBed, minis, mini.id, mini);
          brain.restPartnerId = restPartnerId;
          brain.restMs = rand(50000, 90000);
          brain.until = now + 32000;
          brain.heldById = undefined;
          brain.heldUntil = undefined;
          brain.path = [];
        } else {
          // Sem cama no mapa atual: descansa numa cadeira/banco ou perto da fogueira.
          if (mini.activityPose) emitActivity(null, null, null);
          brain.heldById = undefined;
          brain.heldUntil = undefined;
          if (!this.startSitPreference(brain, mini, state, sameScene, minis, here, now, canOccupy, false)) {
            const hearth = sameScene
              .filter((m) => isHearthMini(m))
              .sort((a, b) => dist(here, a) - dist(here, b))[0];
            if (hearth) {
              this.startGatherAround(brain, mini, state, sameScene, minis, here, now, canOccupy, hearth);
            }
          }
        }
      }

      if (this.pendingFishOrders.has(id)) {
        const fishPartnerId = this.pendingFishOrders.get(id);
        this.pendingFishOrders.delete(id);
        const partner = fishPartnerId && minis[fishPartnerId] && sceneOf(minis[fishPartnerId]) === sceneId
          ? minis[fishPartnerId]
          : undefined;
        brain.heldById = undefined;
        brain.heldUntil = undefined;
        brain.fishCooldownUntil = 0;
        if (mini.activityPose) emitActivity(null, null, null);
        this.startFishing(brain, mini, state, sameScene, minis, here, now, canOccupy, partner);
      }

      if (this.pendingMineOrders.has(id)) {
        const minePartnerId = this.pendingMineOrders.get(id);
        this.pendingMineOrders.delete(id);
        const partner = minePartnerId && minis[minePartnerId] && sceneOf(minis[minePartnerId]) === sceneId
          ? minis[minePartnerId]
          : undefined;
        brain.heldById = undefined;
        brain.heldUntil = undefined;
        brain.mineCooldownUntil = 0;
        if (mini.activityPose) emitActivity(null, null, null);
        this.startMining(brain, mini, state, sameScene, minis, here, now, canOccupy, partner);
      }

      const orderedTalkTargetId = this.pendingTalkOrders.get(id);
      if (orderedTalkTargetId) {
        this.pendingTalkOrders.delete(id);
        const partner = minis[orderedTalkTargetId];
        if (partner && !partner.isPropOnly && sceneOf(partner) === sceneId && (partner.hp ?? 1) > 0) {
          brain.mode = 'seek';
          brain.partnerId = partner.id;
          brain.until = now + 60000;
          brain.heldById = undefined;
          brain.heldUntil = undefined;
          brain.path = [];
        }
      }

      // Intimidado: usa o portal mais próximo para fugir a outro cenário. Sem
      // portal válido, corre para o ponto alcançável mais distante no mapa.
      if (brain.mode === 'banished') {
        const threat = brain.banishedById ? minis[brain.banishedById] : undefined;
        if (!threat || sceneOf(threat) !== sceneId || now >= (brain.banishedUntil || 0)) {
          if (brain.banishedById) brain.ignoredUntil[brain.banishedById] = now + 5 * 60 * 1000;
          brain.banishedById = undefined;
          brain.banishedUntil = undefined;
          brain.banishedTargetScene = undefined;
          this.setIdle(brain, now, 4000, 7000);
          continue;
        }
        if (!brain.banishedTargetScene) {
          const nearestExit = (Object.values(state.annotations || {}) as PortalInfo[])
            .filter((portal) => (portal as PortalInfo & { kind?: string }).kind === 'portal')
            .map((portal) => {
              // __RETURN__ volta para o cenário que possui uma porta apontando
              // para o mapa atual (ex.: quarto -> taverna).
              const destination =
                portal.targetMap === RETURN_PORTAL
                  ? Object.keys(scenes).find(
                      (candidate) =>
                        candidate !== sceneId && this.sceneLinksTo(scenes, candidate, sceneId)
                    )
                  : portal.targetMap;
              return { portal, destination };
            })
            .filter(
              (exit): exit is { portal: PortalInfo; destination: string } =>
                Boolean(exit.destination && exit.destination !== sceneId && scenes[exit.destination])
            )
            .sort((a, b) => dist(here, a.portal) - dist(here, b.portal))[0];
          brain.banishedTargetScene = nearestExit?.destination;
          if (brain.banishedTargetScene) {
            console.log(
              `[IA] ${mini.name} intimidado: fugindo de ${sceneId} para ${brain.banishedTargetScene}`
            );
          }
        }
        if (brain.banishedTargetScene) {
          if (travelTo(brain.banishedTargetScene, undefined, true)) continue;
          // Portal bloqueado ou sem caminho: ainda foge dentro deste mapa.
          brain.banishedTargetScene = undefined;
          brain.followPortal = undefined;
          brain.path = [];
        }
        const lastStep = brain.path[brain.path.length - 1];
        if (!lastStep || dist(lastStep, threat) < dist(here, threat) + 3) {
          const { parents, order } = this.bfs(state, mini, here, canOccupy, minis, 14, undefined, true);
          const escape = [...order].sort((a, b) => dist(b, threat) - dist(a, threat))[0];
          brain.path = escape ? this.rebuild(parents, escape) : [];
        }
        if (!stepAlongPath(true, true)) {
          faceTowards({ x: mini.x + (mini.x - threat.x), z: mini.z + (mini.z - threat.z) });
          brain.nextStepAt = now + 500;
        }
        continue;
      }

      // 00. Preso: anda até a cadeia entre os dois guardas da escolta; lá fica detido.
      if (brain.mode === 'prisoner') {
        if (now >= (brain.prisonerUntil || 0)) {
          brain.arrestLeaderId = undefined;
          brain.prisonSpot = undefined;
          brain.prisonEscorts = undefined;
          brain.prisonJailId = undefined;
          this.setIdle(brain, now, 3000, 6000);
          continue;
        }
        const spot = brain.prisonSpot;
        if (!spot) {
          // Já na cela (ou detido no lugar): não sai dali.
          brain.path = [];
          brain.nextStepAt = now + 700;
          continue;
        }
        const jail = brain.prisonJailId ? minis[brain.prisonJailId] : undefined;
        const atJail = (c: Cell) =>
          jail
            ? cellsToMiniArea(jail, Math.round(c.x), Math.round(c.z)) <= (brain!.prisonBesideOnly ? 1 : 0)
            : dist(c, spot) <= 1.5;
        if (atJail(here)) {
          brain.prisonSpot = undefined;
          brain.path = [];
          brain.nextStepAt = now + 700;
          continue;
        }
        // Só anda com os dois guardas colados nele (espera no máximo 4s por passo).
        const escorts = (brain.prisonEscorts || [])
          .map((eid) => minis[eid])
          .filter((e): e is MiniatureData => !!e && sceneOf(e) === sceneId);
        const escortsClose = escorts.every((e) => dist(here, e) <= 1.8);
        if (!escortsClose) {
          if (!brain.prisonWaitAt) brain.prisonWaitAt = now;
          if (now - brain.prisonWaitAt < 4000) {
            brain.nextStepAt = now + 250;
            continue;
          }
        }
        brain.prisonWaitAt = undefined;
        if (brain.path.length === 0) {
          // Prefere entrar na cela; se ela bloqueia passagem, fica encostado nela.
          brain.path = this.findPath(state, mini, here, atJail, canOccupy, minis);
          if (brain.path.length === 0 && jail && !brain.prisonBesideOnly) {
            brain.prisonBesideOnly = true;
            brain.path = this.findPath(state, mini, here, atJail, canOccupy, minis);
          }
          if (brain.path.length === 0) {
            brain.prisonSpot = undefined;
            continue;
          }
        }
        // Passo arrastado de quem vai preso.
        if (stepAlongPath()) brain.nextStepAt = now + this.stepDelay(mini) * 1.35;
        else {
          brain.path = [];
          brain.nextStepAt = now + 400;
        }
        continue;
      }

      // 0. Um jogador puxou conversa: fica parado olhando para ele (briga tem prioridade).
      if (brain.heldUntil && !(brain.mode === 'follow' && brain.followKind === 'pursue')) {
        const holder = brain.heldById ? minis[brain.heldById] : undefined;
        if (now < brain.heldUntil && holder && sceneOf(holder) === sceneId && dist(here, holder) <= 4) {
          if (mini.activityPose || mini.activityTarget) emitActivity(null, null, null);
          faceTowards(holder);
          brain.path = [];
          brain.nextStepAt = now + 400;
          continue;
        }
        brain.heldUntil = undefined;
        brain.heldById = undefined;
      }

      // 0-loja. NPCs de loja e ferraria NUNCA saem da loja/posto (exceto se forem
      // atacados em combate por turnos ativo; ao terminar, voltam para o balcão/forja).
      if (isShopVendor && !isCombatParticipant) {
        this.pendingRestOrders.delete(id);
        this.pendingFishOrders.delete(id);
        this.pendingMineOrders.delete(id);
        this.pendingTalkOrders.delete(id);
        this.pendingDecisions.delete(id);
        brain.thinkPending = false;
        brain.orderedFollowId = undefined;
        brain.trip = undefined;
        brain.banishedById = undefined;
        brain.banishedUntil = undefined;
        brain.missingId = undefined;
        if (brain.mode !== 'idle' && brain.mode !== 'watch' && brain.mode !== 'talk') {
          this.clearTask(brain);
          brain.mode = 'idle';
          brain.path = [];
        }
        const post = brain.vendorPost || {
          sceneId,
          x: mini.x,
          z: mini.z,
          rotationY: Number.isFinite(mini.rotationY) ? mini.rotationY : 0,
        };
        brain.vendorPost = post;

        // Se por qualquer motivo foi parar em outro cenário, volta imediatamente para a loja.
        if (post.sceneId !== sceneId) {
          const homeState = sceneStateCache.get(post.sceneId) || sceneState(post.sceneId);
          const spot =
            this.arrivalCell(homeState, mini, { x: post.x, z: post.z }, canOccupy, minis) ||
            { x: post.x, z: post.z };
          emit(spot.x, spot.z, post.rotationY, post.sceneId);
          brain.path = [];
          brain.nextStepAt = now + 500;
          continue;
        }

        // Se saiu do posto (ex.: após combate ou empurrão), caminha de volta ao balcão/forja.
        if (dist(here, post) > 0.65) {
          if (brain.path.length === 0 || dist(brain.path[brain.path.length - 1], post) > 0.85) {
            brain.path = this.findPath(
              state,
              mini,
              here,
              (c) => dist(c, post) <= 0.65,
              canOccupy,
              minis,
              true
            );
          }
          if (stepAlongPath(true)) {
            continue;
          }
          // Caminho bloqueado por alguém no balcão: encosta no ponto livre mais próximo do posto.
          const nearPost = this.arrivalCell(state, mini, { x: post.x, z: post.z }, canOccupy, minis);
          if (nearPost && dist(nearPost, post) < dist(here, post) - 0.25) {
            emit(nearPost.x, nearPost.z, post.rotationY);
          } else {
            emit(mini.x, mini.z, post.rotationY);
          }
          brain.path = [];
          brain.nextStepAt = now + 900;
          continue;
        }

        // No posto da loja: olha e cumprimenta clientes próximos sem sair do lugar.
        if (nearestPlayer && nearestPlayer.d <= NPC_WATCH_RADIUS) {
          const startingWatch = brain.mode !== 'watch' || brain.targetId !== nearestPlayer.p.id;
          brain.mode = 'watch';
          brain.targetId = nearestPlayer.p.id;
          if (startingWatch) {
            this.say(brain, mini, sceneId, 'greet', now, 0.7, 9000, nearestPlayer.p.id);
          }
          faceTowards(nearestPlayer.p);
          brain.path = [];
          brain.nextStepAt = now + 400;
          continue;
        }
        if (brain.mode === 'talk') {
          const partner = brain.partnerId ? minis[brain.partnerId] : undefined;
          if (!partner || sceneOf(partner) !== sceneId || dist(here, partner) > ADJACENT || now >= brain.until) {
            this.endTalk(brain, now);
          } else {
            faceTowards(partner);
            brain.nextStepAt = now + 600;
            continue;
          }
        }
        if (brain.mode === 'watch') {
          brain.mode = 'idle';
          brain.targetId = undefined;
        }
        if (now >= brain.lookAroundAt) {
          brain.lookAroundAt = now + rand(3500, 7000);
          const glance = (Math.random() < 0.5 ? -1 : 1) * rand(0.15, 0.55);
          emit(mini.x, mini.z, post.rotationY + glance);
        }
        brain.nextStepAt = now + 450;
        continue;
      }

      // 0a. Perseguindo quem atacou. Nunca ataca sozinho.
      if (brain.mode === 'follow' && brain.followKind === 'pursue') {
        const target = brain.followId ? minis[brain.followId] : undefined;
        if (!target || now >= brain.followUntil) {
          if (target) this.say(brain, mini, sceneId, 'giveUp', now, 0.8, 0, target.id);
          this.endFollow(brain, now);
          continue;
        }
        const profile = profileOf(mini);
        const targetScene = sceneOf(target);
        const visible = targetScene === sceneId && dist(here, target) <= PURSUE_SIGHT;
        if (visible) {
          brain.followLastSeen = { x: target.x, z: target.z };
          brain.followLastSeenScene = sceneId;
          brain.followLastSeenAt = now;
          brain.searchArrived = false;
          if (brain.wasSearching) {
            brain.wasSearching = false;
            this.say(brain, mini, sceneId, 'spotted', now, 1, 2000, target.id);
          }
        }

        // Pouca vida: larga a briga e foge para longe do atacante.
        const maxHp = Number(mini.maxHp) || 0;
        const hp = Number(mini.hp ?? maxHp);
        if (profile.fleeAt > 0 && maxHp > 0 && hp / maxHp <= profile.fleeAt) {
          if (!brain.fleeing) {
            brain.fleeing = true;
            brain.path = [];
            this.say(brain, mini, sceneId, 'flee', now, 1, 0, target.id);
          }
          const threatNear = targetScene === sceneId && dist(here, target) <= 12;
          if (!threatNear) {
            this.endFollow(brain, now);
            continue;
          }
          if (brain.path.length === 0) {
            const { parents, order } = this.bfs(state, mini, here, canOccupy, minis, 8, undefined, true);
            let best: Cell | undefined;
            for (const c of order) if (!best || dist(c, target) > dist(best, target)) best = c;
            if (best && dist(best, target) > dist(here, target) + 0.5) brain.path = this.rebuild(parents, best);
          }
          if (!stepAlongPath(true, true)) brain.nextStepAt = now + 400;
          continue;
        }
        brain.fleeing = false;

        const comrades = aiIds
          .filter((oid) => oid !== id && minis[oid])
          .map((oid) => minis[oid])
          .filter((o) => {
            const ob = this.brains.get(o.id);
            return (
              !isHurt(o) &&
              ob?.mode === 'follow' &&
              ob.followKind === 'pursue' &&
              ob.followId === target.id
            );
          });
        const hasBuddy = comrades.some((o) => sceneOf(o) === sceneId && dist(here, o) <= BUDDY_RADIUS);

        // Sozinho: vai chamar um amigo, mesmo em outro mapa. So ataca sozinho
        // se realmente nao existir nenhum amigo que ele consiga alcancar.
        let fightsAlone = false;
        if (!hasBuddy) {
          let ally = brain.rallyAllyId ? minis[brain.rallyAllyId] : undefined;
          if (!ally || now >= brain.rallyUntil) {
            ally = this.pickRallyAlly(
              mini,
              Object.values(minis),
              sceneOf,
              comrades.filter((c) => !brain!.rallyBlocked?.has(c.id)),
              brain.rallyBlocked
            );
            if (ally) {
              console.log(`[IA] ${mini.name} esta sozinho: vai chamar ${ally.name}`);
              this.say(brain, mini, sceneId, 'callHelp', now, 0.9, 3000);
            }
            brain.rallyAllyId = ally?.id;
            brain.rallyUntil = now + 45000;
            brain.path = [];
            brain.followPortal = undefined;
          }
          if (!ally) {
            if (brain.pursuePhase !== 'alone') {
              console.log(`[IA] ${mini.name}: nao tem nenhum amigo, vai atacar sozinho`);
            }
            fightsAlone = true;
          }
        }
        if (!hasBuddy && !fightsAlone) {
          const ally = minis[brain.rallyAllyId as string];
          brain.pursuePhase = 'rally';
          const res = goTo(ally, ALLY_NEAR / 2 + 0.3, true);
          if (res === 'fail') {
            // Nao da para chegar nesse amigo: tenta outro (ou desiste).
            if (!brain.rallyBlocked) brain.rallyBlocked = new Set();
            brain.rallyBlocked.add(ally.id);
            console.log(`[IA] ${mini.name}: nao alcanca ${ally.name}, procurando outro amigo`);
            brain.rallyAllyId = undefined;
            brain.rallyUntil = 0;
            brain.nextStepAt = now + 300;
            continue;
          }
          if (res === 'moving') continue;
          // Chegou no amigo: ele (e os iguais ao lado dele) vem junto.
          const seen = brain.followLastSeen || { x: target.x, z: target.z };
          const seenScene = brain.followLastSeenScene || targetScene;
          let gotNew = this.recruit(ally, target.id, seen, seenScene, now, sceneOf);
          for (const other of this.findAllies(mini, Object.values(minis), sceneOf, false)) {
            if (other.id !== ally.id && dist(ally, other) <= ALLY_NEAR) {
              gotNew = this.recruit(other, target.id, seen, seenScene, now, sceneOf) || gotNew;
            }
          }
          if (gotNew) this.say(brain, mini, sceneId, 'recruited', now, 1, 0);
          brain.pursuePhase = 'chase';
          brain.rallyAllyId = undefined;
          brain.path = [];
          faceTowards(ally);
          brain.nextStepAt = now + 500;
          continue;
        }
        brain.pursuePhase = fightsAlone ? 'alone' : 'chase';
        brain.rallyAllyId = undefined;

        // Em grupo (ou de fato sozinho no mundo) e com o atacante a vista:
        // corre e ataca quando alcanca.
        if (visible) {
          const d = dist(here, target);
          if (d <= profile.attackRange) {
            // Quem ataca de longe recua um passo se o jogador encostar.
            if (profile.ranged && d < 1.6 && brain.path.length === 0) {
              const { parents, order } = this.bfs(state, mini, here, canOccupy, minis, 2, undefined, true);
              let best: Cell | undefined;
              for (const c of order) {
                if (dist(c, target) <= profile.attackRange && (!best || dist(c, target) > dist(best, target))) best = c;
              }
              if (best && dist(best, target) >= 2) {
                brain.path = this.rebuild(parents, best);
                if (stepAlongPath(true, true)) continue;
              }
            }
            brain.path = [];
            faceTowards(target);
            if (now >= brain.attackReadyAt) {
              brain.attackReadyAt = now + rand(2500, 4000);
              this.say(brain, mini, sceneId, 'attack', now, 0.35, 4000);
              this.outAttacks.push({
                attackerId: id,
                attackerName: mini.name,
                color: typeof mini.color === 'string' ? mini.color : undefined,
                targetId: target.id,
                targetName: target.name,
                fromX: mini.x,
                fromZ: mini.z,
                toX: target.x,
                toZ: target.z,
                sceneId,
              });
            }
            brain.nextStepAt = now + 300;
            continue;
          }
          goTo(target, profile.ranged ? profile.attackRange - 0.5 : ADJACENT, true);
          continue;
        }

        // Viu o atacante sair pelo portal agora ha pouco: vai atras dele.
        if (
          targetScene !== sceneId &&
          brain.followLastSeenScene === sceneId &&
          now - brain.followLastSeenAt <= SAW_LEAVE_MS
        ) {
          if (!travelTo(targetScene, undefined, true, { x: target.x, z: target.z })) {
            brain.followLastSeenAt = 0;
          }
          continue;
        }

        // Nao ve: vai ate o mapa onde o viu por ultimo e procura por la.
        const spotScene = brain.followLastSeenScene || sceneId;
        if (spotScene !== sceneId) {
          if (!travelTo(spotScene, brain.followLastSeen, false)) {
            brain.followLastSeenScene = sceneId;
            brain.followLastSeen = undefined;
          }
          continue;
        }
        const spot = brain.followLastSeen;
        brain.wasSearching = true;
        this.say(brain, mini, sceneId, 'searching', now, 0.08, 7000);
        if (brain.path.length === 0) {
          if (spot && !brain.searchArrived && dist(here, spot) > 1.5) {
            brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 1.5, canOccupy, minis, true);
            if (brain.path.length === 0) brain.searchArrived = true;
          } else {
            brain.searchArrived = true;
            if (now >= brain.searchNextAt) {
              brain.searchNextAt = now + rand(2500, 4500);
              const center = spot || here;
              const { parents, order } = this.bfs(state, mini, here, canOccupy, minis, 6, undefined, true);
              const options = order.filter((c) => dist(c, center) <= 5 && dist(c, here) >= 1.5);
              if (options.length > 0) {
                brain.path = this.rebuild(parents, options[Math.floor(Math.random() * options.length)]);
              }
            }
            if (brain.path.length === 0) {
              // Parado procurando: vira para os lados.
              if (now >= brain.lookAroundAt) {
                brain.lookAroundAt = now + rand(700, 1400);
                emit(mini.x, mini.z, mini.rotationY + (Math.random() < 0.5 ? -1 : 1) * rand(0.9, 1.8));
              }
              brain.nextStepAt = now + 250;
              continue;
            }
          }
        }
        if (!stepAlongPath(true, false)) brain.nextStepAt = now + 400;
        continue;
      }

      // 0a1. Líder recebeu uma ordem (ou desconfiou de alguém): repassa aos subordinados.
      const squadOrder = this.pendingSquadOrders.get(id);
      if (squadOrder) {
        this.pendingSquadOrders.delete(id);
        const guards = this.subordinatesOf(mini, minis, sceneOf, now);
        if (squadOrder.kind === 'release') this.releasePrisoners(id, now);
        if (guards.length > 0) {
          if (squadOrder.announce) {
            brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
            this.say(brain, mini, sceneId, 'command', now, 1, 0, squadOrder.targetId);
          }
          this.assignSquad(mini, guards, squadOrder, state, sceneOf, now);
          if (squadOrder.kind !== 'escort') {
            this.setIdle(brain, now, 6000, 10000);
            const t = squadOrder.targetId ? minis[squadOrder.targetId] : undefined;
            if (t && sceneOf(t) === sceneId) faceTowards(t);
            continue;
          }
        } else {
          console.log(`[IA] ${mini.name}: ordem '${squadOrder.kind}' sem subordinados livres no mapa`);
        }
      }

      // 0a1b. Revistando o mapa por ordem do líder.
      if (brain.mode === 'sweep') {
        const suspect = brain.sweepSuspectId ? minis[brain.sweepSuspectId] : undefined;
        const leader = brain.sweepLeaderId ? minis[brain.sweepLeaderId] : undefined;
        // Achou o suspeito: avisa e todos da busca vão prendê-lo.
        if (
          suspect &&
          Number(suspect.hp ?? 1) > 0 &&
          sceneOf(suspect) === sceneId &&
          dist(here, suspect) <= SWEEP_SIGHT
        ) {
          brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
          this.say(brain, mini, sceneId, 'spotted', now, 1, 0, suspect.id);
          for (const other of [mini, ...sameScene]) {
            const ob = this.brains.get(other.id);
            if (ob?.mode === 'sweep' && ob.sweepSuspectId === suspect.id) {
              this.startArrest(ob, suspect.id, now + ARREST_MS);
            }
          }
          continue;
        }

        // Sem suspeito definido: aborda quem encontrar e prende quem parecer suspeito.
        if (!suspect && brain.sweepPhase === 'search') {
          const leaderId = brain.sweepLeaderId || '';
          const inspected = this.sweepInspected.get(leaderId) || new Set<string>();
          this.sweepInspected.set(leaderId, inspected);
          let person = brain.inspectId ? minis[brain.inspectId] : undefined;
          if (
            person &&
            (sceneOf(person) !== sceneId ||
              Number(person.hp ?? 1) <= 0 ||
              now >= (brain.inspectGiveUpAt || 0))
          ) {
            this.inspectClaims.delete(person.id);
            person = undefined;
            brain.inspectId = undefined;
            brain.inspectAt = undefined;
          }
          if (!person) {
            person = sameScene
              .filter((m) => {
                if (m.isPropOnly || Number(m.hp ?? 1) <= 0 || inspected.has(m.id)) return false;
                if (m.id === leaderId || isLeaderMini(m) || GUARD_RE.test(identityOf(m))) return false;
                if (this.brains.get(m.id)?.mode === 'prisoner') return false;
                if (dist(here, m) > SWEEP_SIGHT) return false;
                const claim = this.inspectClaims.get(m.id);
                return !claim || claim.guardId === id || now >= claim.until;
              })
              .sort((a, b) => dist(here, a) - dist(here, b))[0];
            if (person) {
              brain.inspectId = person.id;
              brain.inspectAt = undefined;
              brain.inspectGiveUpAt = now + 15000;
              brain.path = [];
              this.inspectClaims.set(person.id, { guardId: id, until: now + 15000 });
            }
          }
          if (person) {
            if (dist(here, person) <= ADJACENT) {
              faceTowards(person);
              brain.path = [];
              if (!brain.inspectAt) {
                brain.inspectAt = now;
                brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
                this.say(brain, mini, sceneId, 'inspect', now, 1, 0, person.id);
                // NPC abordado para e escuta.
                const pb = this.brains.get(person.id);
                if (pb && pb.mode !== 'follow') {
                  pb.heldById = id;
                  pb.heldUntil = now + 3500;
                  pb.path = [];
                }
              } else if (now - brain.inspectAt >= 1800) {
                inspected.add(person.id);
                this.inspectClaims.delete(person.id);
                brain.inspectId = undefined;
                brain.inspectAt = undefined;
                if (this.looksSuspicious(person, leaderId)) {
                  console.log(`[IA] ${mini.name}: revistou ${person.name} e vai prender`);
                  if (leaderId) this.lastSuspect.set(leaderId, person.id);
                  for (const other of [mini, ...sameScene]) {
                    const ob = this.brains.get(other.id);
                    if (ob?.mode === 'sweep' && ob.sweepLeaderId === leaderId) {
                      this.startArrest(ob, person.id, now + ARREST_MS);
                    }
                  }
                } else {
                  brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
                  this.say(brain, mini, sceneId, 'cleared', now, 1, 0, person.id);
                }
              }
              brain.nextStepAt = now + 300;
              continue;
            }
            const last = brain.path[brain.path.length - 1];
            if (!last || dist(last, person) > ADJACENT) {
              brain.path = this.findPath(state, mini, here, (c) => dist(c, person!) <= ADJACENT, canOccupy, minis);
              if (brain.path.length === 0) {
                // Não alcança: deixa para outro guarda.
                inspected.add(person.id);
                this.inspectClaims.delete(person.id);
                brain.inspectId = undefined;
                continue;
              }
            }
            if (!stepAlongPath(false, true)) brain.path = [];
            continue;
          }
        }

        if (brain.sweepPhase === 'search' && (now >= brain.until || !brain.sweepPoints?.length)) {
          brain.sweepPhase = 'report';
          brain.path = [];
          brain.until = now + 30000;
        }
        if (brain.sweepPhase === 'report') {
          if (!leader || sceneOf(leader) !== sceneId || now >= brain.until) {
            this.finishSquadTask(brain, now);
            continue;
          }
          if (dist(here, leader) <= FOLLOW_KEEP_DISTANCE) {
            faceTowards(leader);
            brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
            this.say(brain, mini, sceneId, 'report', now, 1, 0, leader.id);
            this.finishSquadTask(brain, now);
            continue;
          }
          const last = brain.path[brain.path.length - 1];
          if (!last || dist(last, leader) > FOLLOW_KEEP_DISTANCE) {
            brain.path = this.findPath(state, mini, here, (c) => dist(c, leader) <= FOLLOW_KEEP_DISTANCE, canOccupy, minis);
            if (brain.path.length === 0) {
              this.finishSquadTask(brain, now);
              continue;
            }
          }
          if (!stepAlongPath()) brain.nextStepAt = now + 500;
          continue;
        }
        // Parado num ponto, olhando em volta.
        if (brain.sweepLookUntil && now < brain.sweepLookUntil) {
          if (now >= brain.lookAroundAt) {
            brain.lookAroundAt = now + rand(500, 900);
            emit(mini.x, mini.z, mini.rotationY + (Math.random() < 0.5 ? -1 : 1) * rand(1.2, 2.2));
          }
          brain.nextStepAt = now + 250;
          continue;
        }
        brain.sweepLookUntil = undefined;
        const spot = brain.sweepPoints![0];
        if (dist(here, spot) <= 1.5) {
          brain.sweepPoints!.shift();
          brain.sweepLookUntil = now + rand(1500, 2800);
          brain.lookAroundAt = now;
          brain.path = [];
          this.say(brain, mini, sceneId, 'searching', now, 0.25, 9000);
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 1.5, canOccupy, minis);
          if (brain.path.length === 0) {
            // Canto inalcançável (parede, água...): passa para o próximo.
            brain.sweepPoints!.shift();
            continue;
          }
        }
        if (!stepAlongPath()) brain.path = [];
        continue;
      }

      // 0a1c. Prendendo alguém: cerca; se for NPC, dois guardas o levam à cadeia.
      if (brain.mode === 'arrest') {
        const target = brain.arrestTargetId ? minis[brain.arrestTargetId] : undefined;
        if (!target || Number(target.hp ?? 1) <= 0 || now >= brain.until) {
          this.finishSquadTask(brain, now);
          continue;
        }
        const prisoner = this.brains.get(target.id);

        // Escolta: anda colado ao lado do preso (um guarda de cada lado).
        if (brain.arrestPhase === 'escort') {
          if (!prisoner || prisoner.mode !== 'prisoner' || sceneOf(target) !== sceneId) {
            this.finishSquadTask(brain, now);
            continue;
          }
          if (!prisoner.prisonSpot) {
            // Preso entregue na cadeia: um dos guardas relata ao chefe.
            if (brain.escortSide === 1 && brain.squadLeaderId) {
              brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
              this.say(brain, mini, sceneId, 'jailed', now, 1, 0, target.id);
            }
            this.finishSquadTask(brain, now);
            continue;
          }
          const goal = prisoner.prisonSpot;
          let dx = goal.x - target.x;
          let dz = goal.z - target.z;
          const len = Math.hypot(dx, dz) || 1;
          dx /= len;
          dz /= len;
          const side = brain.escortSide || 1;
          // Perpendicular à direção da cadeia: lado direito/esquerdo do preso.
          const flank = { x: Math.round(target.x - dz * side), z: Math.round(target.z + dx * side) };
          const onMySide = (c: Cell) =>
            dist(c, target) <= ADJACENT && ((c.x - target.x) * -dz + (c.z - target.z) * dx) * side > 0.2;
          if (dist(here, flank) <= 0.75 || (onMySide(here) && dist(here, flank) <= 1.5)) {
            brain.path = [];
            faceTowards(goal);
            brain.nextStepAt = now + 200;
            continue;
          }
          const last = brain.path[brain.path.length - 1];
          if (!last || dist(last, flank) > 0.75) {
            brain.path = this.findPath(state, mini, here, (c) => dist(c, flank) <= 0.75, canOccupy, minis);
            if (brain.path.length === 0) brain.path = this.findPath(state, mini, here, onMySide, canOccupy, minis);
            if (brain.path.length === 0) {
              brain.path = this.findPath(state, mini, here, (c) => dist(c, target) <= ADJACENT, canOccupy, minis);
            }
          }
          if (!stepAlongPath()) {
            brain.path = [];
            brain.nextStepAt = now + 250;
          }
          continue;
        }

        if (sceneOf(target) !== sceneId) {
          // Fugiu para outro mapa: vai atrás pelo portal e prende lá.
          const until = brain.until;
          this.startFollow(brain, mini, sceneId, target.id, 'casual', now);
          brain.followUntil = until;
          brain.pendingArrestId = target.id;
          continue;
        }

        if (dist(here, target) <= ADJACENT) {
          faceTowards(target);
          brain.path = [];
          if (brain.arrestPhase !== 'hold') {
            brain.arrestPhase = 'hold';
            if (target.aiControlled && !isHumanPlayerMini(target)) {
              // NPC: voz de prisão, dois guardas (um de cada lado) levam à cadeia.
              const pb = this.ensureBrain(target, sceneId, now);
              if (pb.mode !== 'prisoner') {
                this.claimArrestCall(target.id, now);
                brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
                this.say(brain, mini, sceneId, 'arrest', now, 1, 0, target.id);
                const squad = [mini, ...sameScene]
                  .filter((g) => {
                    const gb = this.brains.get(g.id);
                    return gb?.mode === 'arrest' && gb.arrestTargetId === target.id;
                  })
                  .sort((a, b) => dist(a, target) - dist(b, target));
                const escorts = squad.slice(0, 2);
                escorts.forEach((g, i) => {
                  const gb = this.brains.get(g.id)!;
                  gb.arrestPhase = 'escort';
                  gb.escortSide = i === 0 ? 1 : -1;
                  gb.until = now + 120000;
                  gb.path = [];
                });
                // Quem não escolta volta ao posto.
                for (const g of squad.slice(2)) {
                  const gb = this.brains.get(g.id)!;
                  gb.until = Math.min(gb.until, now + 2000);
                }
                const leader = brain.squadLeaderId ? minis[brain.squadLeaderId] : undefined;
                const jail = this.prisonSpotFor(sameScene, leader, sceneId, sceneOf, here);
                console.log(
                  `[IA] ${mini.name}: prendeu ${target.name}; escolta de ${escorts.length} até ${jail?.jailId ? 'a cela' : jail ? 'o chefe' : 'lugar nenhum (fica detido ali)'}`
                );
                const leaderId = brain.squadLeaderId;
                this.clearTask(pb);
                pb.mode = 'prisoner';
                pb.fleeing = false;
                pb.orderedFollowId = undefined;
                pb.arrestLeaderId = leaderId;
                pb.prisonerUntil = now + PRISON_MS;
                pb.prisonSpot = jail?.spot;
                pb.prisonJailId = jail?.jailId;
                pb.prisonEscorts = escorts.map((g) => g.id);
                pb.prisonWaitAt = undefined;
                pb.prisonBesideOnly = false;
                pb.nextStepAt = now + 1500;
                pb.lastSpokeAt = Number.NEGATIVE_INFINITY;
                this.say(pb, target, sceneId, 'arrested', now, 1, 0, mini.id);
                continue;
              }
            }
            // Jogador (ou NPC sem IA): cerco e voz de prisão.
            if (this.claimArrestCall(target.id, now)) {
              brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
              this.say(brain, mini, sceneId, 'arrest', now, 1, 0, target.id);
            }
          }
          brain.nextStepAt = now + 400;
          continue;
        }
        // Alvo se afastou do cerco: manda parar e corre atrás.
        if (brain.arrestPhase === 'hold') this.say(brain, mini, sceneId, 'halt', now, 0.5, 7000, target.id);
        const last = brain.path[brain.path.length - 1];
        if (!last || dist(last, target) > ADJACENT) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, target) <= ADJACENT, canOccupy, minis);
        }
        if (!stepAlongPath(false, true)) {
          faceTowards(target);
          brain.nextStepAt = now + 400;
        }
        continue;
      }

      // 0a1d. De vigia num ponto (porta, baú, o próprio chefe...).
      if (brain.mode === 'post') {
        const spot = brain.postSpot;
        if (!spot || now >= brain.until) {
          this.finishSquadTask(brain, now);
          continue;
        }
        if (dist(here, spot) <= 0.75) {
          if (now >= brain.lookAroundAt) {
            brain.lookAroundAt = now + rand(2500, 5000);
            emit(mini.x, mini.z, mini.rotationY + (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1.4));
          }
          brain.nextStepAt = now + 500;
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 0.75, canOccupy, minis);
          if (brain.path.length === 0) {
            brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 2, canOccupy, minis);
          }
          if (brain.path.length === 0) {
            brain.postSpot = { x: mini.x, z: mini.z };
            continue;
          }
          brain.postSpot = brain.path[brain.path.length - 1];
        }
        if (!stepAlongPath()) brain.path = [];
        continue;
      }

      // 0a2. Saudade: atualiza quem ele está vendo. Se alguém querido estava
      // sumido e reaparece, larga o que faz e vai até ele.
      const myBonds = this.bonds.get(id);
      if (myBonds) {
        let reunion: MiniatureData | undefined;
        for (const [otherId, bond] of myBonds) {
          const other = minis[otherId];
          if (!other) {
            myBonds.delete(otherId);
            continue;
          }
          if (sceneOf(other) !== sceneId || dist(here, other) > MISS_SIGHT) continue;
          const awayMs = now - bond.lastSeenAt;
          bond.lastSeenAt = now;
          if (
            !reunion &&
            awayMs >= MISS_AFTER_MS &&
            this.bondScore(bond, now) >= MISS_MIN_SCORE &&
            Number(other.hp ?? 1) > 0 &&
            dist(here, other) > FOLLOW_KEEP_DISTANCE &&
            this.canGoMeet(brain, now)
          ) {
            reunion = other;
          }
        }
        if (reunion) {
          this.startFollow(brain, mini, sceneId, reunion.id, 'casual', now);
          brain.followUntil = now + 30000;
          brain.missingId = reunion.id;
          continue;
        }
      }

      // 0b. Seguindo um jogador de vez em quando (atravessa portais atras dele).
      if (brain.mode !== 'follow' && brain.orderedFollowId) {
        const orderedTarget = minis[brain.orderedFollowId];
        if (orderedTarget) {
          this.startFollow(brain, mini, sceneId, orderedTarget.id, 'casual', now);
          brain.followUntil = Number.POSITIVE_INFINITY;
          continue;
        }
      }
      if (brain.mode === 'follow') {
        const target = brain.followId ? minis[brain.followId] : undefined;
        const running = brain.followKind === 'pursue';
        if (!target || now >= brain.followUntil) {
          this.endFollow(brain, now);
          continue;
        }
        const targetScene = sceneOf(target);
        const visible =
          targetScene === sceneId && (!running || dist(here, target) <= PURSUE_SIGHT);
        if (visible) {
          brain.followLastSeen = { x: target.x, z: target.z };
          brain.followLastSeenAt = now;
          brain.searchArrived = false;
        }

        if (targetScene === sceneId) {
          brain.followPortal = undefined;
          const keep = running ? ADJACENT : FOLLOW_KEEP_DISTANCE;
          if (dist(here, target) <= keep && brain.pendingArrestId === target.id) {
            // Alcançou quem fugiu para outro mapa: volta a prender.
            const until = brain.followUntil;
            brain.followId = undefined;
            brain.followKind = undefined;
            brain.followPortal = undefined;
            this.startArrest(brain, target.id, until);
            continue;
          }
          if (dist(here, target) <= keep) {
            if (brain.missingId === target.id) {
              // Achou quem procurava: cumprimenta e fica junto um pouco.
              brain.missingId = undefined;
              brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
              this.say(brain, mini, sceneId, 'reunion', now, 1, 0, target.id);
              brain.followUntil = Math.min(brain.followUntil, now + rand(12000, 20000));
            }
            brain.path = [];
            faceTowards(target);
            brain.nextStepAt = now + 300;
            continue;
          }
          const lastStep = brain.path[brain.path.length - 1];
          if (!lastStep || dist(lastStep, target) > keep) {
            brain.path = this.findPath(
              state,
              mini,
              here,
              (c) => dist(c, target) <= Math.max(ADJACENT, keep),
              canOccupy,
              minis,
              true
            );
          }
          // Atras de alguem pode pisar na area de portal (a IA so troca de
          // mapa quando decide, nunca por pisar nele).
          if (!stepAlongPath(true, running)) {
            faceTowards(target);
            brain.nextStepAt = now + 500;
          }
          continue;
        }

        // Jogador foi para outro mapa: vai ate o portal que ele usou.
        if (!brain.followPortal) {
          brain.followPortal = this.findPortalTo(
            state,
            sceneId,
            targetScene,
            brain.followLastSeen || here,
            scenes
          );
          brain.path = [];
          if (!brain.followPortal) {
            this.endFollow(brain, now);
            continue;
          }
        }
        const portal = brain.followPortal;
        if (dist(here, portal) <= portalTriggerRadius(portal)) {
          const destState = sceneStateCache.get(targetScene) || sceneState(targetScene);
          const arrival = this.arrivalCell(destState, mini, target, canOccupy, minis);
          if (!arrival) {
            brain.nextStepAt = now + 800;
            continue;
          }
          const home = brain.followHome || { sceneId, x: mini.x, z: mini.z };
          if (!brain.trip) {
            brain.trip = {
              phase: 'away',
              homeSceneId: home.sceneId,
              homeX: home.x,
              homeZ: home.z,
              outPortal: { x: portal.x, z: portal.z },
              returnAt: Number.POSITIVE_INFINITY,
              giveUpAt: 0,
            };
          }
          brain.trip.portal = undefined;
          brain.trip.phase = targetScene === brain.trip.homeSceneId ? 'goingHome' : 'away';
          brain.trip.returnAt = Number.POSITIVE_INFINITY;
          emit(arrival.x, arrival.z, facing(arrival, target), targetScene);
          brain.followPortal = undefined;
          brain.path = [];
          brain.nextStepAt = now + 500;
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(
            state,
            mini,
            here,
            (c) => dist(c, portal) <= portalTriggerRadius(portal),
            canOccupy,
            minis,
            true
          );
          if (brain.path.length === 0) {
            this.endFollow(brain, now);
            continue;
          }
        }
        if (!stepAlongPath(true, running)) brain.nextStepAt = now + 500;
        continue;
      }

      // Comeca (ou continua) a reagir a um jogador; devolve false quando ja
      // passou tempo demais e ele deve voltar a rotina.
      const engage = (mode: 'watch' | 'chase', target: MiniatureData): boolean => {
        if (brain!.mode !== mode || brain!.targetId !== target.id) {
          brain!.engagedSince = now;
          brain!.engageLimit = rand(ENGAGE_MIN_MS, ENGAGE_MAX_MS);
        } else if (now - brain!.engagedSince > brain!.engageLimit) {
          brain!.ignoredUntil[target.id] = now + rand(IGNORE_MIN_MS, IGNORE_MAX_MS);
          this.setIdle(brain!, now, 800, 1800);
          brain!.nextStepAt = now + 300;
          return false;
        }
        brain!.mode = mode;
        brain!.targetId = target.id;
        return true;
      };

      // 1. Reacao a jogadores tem prioridade sobre passear/conversar.
      // Monstro so vai para cima do jogador se tiver um amigo do lado; sozinho
      // ele apenas observa, como um NPC.
      const allAllies = isMonsterMini(mini)
        ? this.findAllies(mini, Object.values(minis), sceneOf, true)
        : [];
      const braveMonster =
        isMonsterMini(mini) &&
        !isHurt(mini) &&
        (allAllies.length === 0 ||
          allAllies.some((a) => sceneOf(a) === sceneId && dist(a, mini) <= ALLY_NEAR));
      if (braveMonster) {
        const chasing =
          brain.mode === 'chase'
            ? players.find((p) => p.id === brain!.targetId)
            : undefined;
        const target =
          chasing && dist(here, chasing) <= MONSTER_CHASE_RELEASE
            ? chasing
            : nearestPlayer && nearestPlayer.d <= MONSTER_CHASE_RADIUS
              ? nearestPlayer.p
              : undefined;
        if (target) {
          const startingChase = brain.mode !== 'chase' || brain.targetId !== target.id;
          if (!engage('chase', target)) continue;
          if (startingChase) this.say(brain, mini, sceneId, 'growl', now, 0.8, 5000, target.id);
          if (dist(here, target) <= ADJACENT) {
            faceTowards(target);
            brain.nextStepAt = now + 400;
          } else {
            brain.path = this.findPath(
              state,
              mini,
              here,
              (c) => dist(c, target) <= ADJACENT,
              canOccupy,
              minis,
              true
            );
            if (!stepAlongPath(true)) {
              faceTowards(target);
              brain.nextStepAt = now + 700;
            }
          }
          continue;
        }
        if (brain.mode === 'chase') this.setIdle(brain, now, 1500, 3500);
      } else {
        // NPCs entretidos no salão (sentados, dançando, cantando, reunidos ou
        // pegando bebida) mantêm a cena viva mesmo quando um jogador passa perto.
        const busyInSocialLife =
          brain.mode === 'seek-rest' ||
          brain.mode === 'rest' ||
          brain.mode === 'seek-fish' ||
          brain.mode === 'fish' ||
          brain.mode === 'seek-mine' ||
          brain.mode === 'mine' ||
          brain.mode === 'sit' ||
          brain.mode === 'seek-sit' ||
          brain.mode === 'seek-drink' ||
          brain.mode === 'gather' ||
          brain.mode === 'seek-gather' ||
          brain.mode === 'dance' ||
          brain.mode === 'seek-dance' ||
          brain.mode === 'sing' ||
          brain.mode === 'seek-sing' ||
          brain.mode === 'solitude' ||
          brain.mode === 'seek-corner';
        const watched =
          brain.mode === 'watch'
            ? players.find((p) => p.id === brain!.targetId)
            : undefined;
        const target = busyInSocialLife
          ? undefined
          : watched && dist(here, watched) <= NPC_WATCH_RELEASE
            ? watched
            : nearestPlayer && nearestPlayer.d <= NPC_WATCH_RADIUS
              ? nearestPlayer.p
              : undefined;
        if (target) {
          const startingWatch = brain.mode !== 'watch' || brain.targetId !== target.id;
          if (!engage('watch', target)) continue;
          if (startingWatch) {
            this.say(brain, mini, sceneId, isMonsterMini(mini) ? 'growl' : 'greet', now, 0.7, 8000, target.id);
          }
          brain.path = [];
          faceTowards(target);
          brain.nextStepAt = now + 350;
          continue;
        }
        if (brain.mode === 'watch') this.setIdle(brain, now, 1500, 3000);
      }

      // 2. Conversa em andamento.
      if (brain.mode === 'talk') {
        const partner = brain.partnerId ? minis[brain.partnerId] : undefined;
        if (!partner || sceneOf(partner) !== sceneId || now >= brain.until) {
          this.endTalk(brain, now);
        } else {
          // Se alguém afastar um dos dois, a IA acompanha o parceiro e
          // recompõe a proximidade antes de continuar a conversa.
          if (dist(here, partner) > ADJACENT) {
            const approach = goTo(partner, ADJACENT, false);
            if (approach === 'fail') this.endTalk(brain, now);
            else brain.nextStepAt = now + 350;
            continue;
          }
          faceTowards(partner);
          // Um fala por vez. O turno compartilhado faz o parceiro responder,
          // em vez de os dois soltarem frases aleatórias ao mesmo tempo.
          const pairKey = [mini.id, partner.id].sort().join('|');
          let exchange = this.talkExchanges.get(pairKey);
          if (!exchange) {
            exchange = { nextAt: now + rand(600, 1200) };
            this.talkExchanges.set(pairKey, exchange);
          }
          if (now >= exchange.nextAt) {
            const firstSpeaker = [mini.id, partner.id].sort()[0];
            const nextSpeaker = exchange.lastSpeakerId
              ? exchange.lastSpeakerId === mini.id
                ? partner.id
                : mini.id
              : firstSpeaker;
            if (nextSpeaker === mini.id && this.say(brain, mini, sceneId, 'chatter', now, 1, 0, partner.id)) {
              exchange.lastSpeakerId = mini.id;
              // A próxima IA espera a resposta generativa terminar (timeout de
              // 9 s no gateway), preservando a ordem visual da conversa.
              exchange.nextAt = now + rand(10000, 12000);
            }
          }
          brain.nextStepAt = now + 600;
          continue;
        }
      }

      // 3. Indo ate alguem para conversar.
      if (brain.mode === 'seek') {
        const partner = brain.partnerId ? minis[brain.partnerId] : undefined;
        if (!partner || sceneOf(partner) !== sceneId || now >= brain.until) {
          this.setIdle(brain, now, 1000, 2500);
        } else if (dist(here, partner) <= ADJACENT) {
          this.startTalk(brain, partner.id, now);
          const partnerBrain = this.brains.get(partner.id);
          if (partnerBrain && partnerBrain.mode !== 'watch' && partnerBrain.mode !== 'chase') {
            partnerBrain.mode = 'talk';
            partnerBrain.partnerId = id;
            partnerBrain.until = brain.until;
            partnerBrain.path = [];
          }
          faceTowards(partner);
          brain.nextStepAt = now + 400;
          continue;
        } else {
          if (brain.path.length === 0 || dist(brain.path[brain.path.length - 1], partner) > ADJACENT) {
            brain.path = this.findPath(
              state,
              mini,
              here,
              (c) => dist(c, partner) <= ADJACENT,
              canOccupy,
              minis,
              true
            );
          }
          if (!stepAlongPath(true)) this.setIdle(brain, now, 1500, 3000);
          continue;
        }
      }

      // 3b. Descanso autônomo: aproxima-se de uma cama livre, deita e fica
      // nela por alguns segundos. A cama é ocupada por apenas uma IA por vez
      // (ou compartilhada em cama de casal com alguém em quem confia).
      if (brain.mode === 'seek-rest') {
        const bed = brain.restBedId ? minis[brain.restBedId] : undefined;
        const slot = bed ? freeBedSlot(bed, minis, mini.id, mini) : undefined;
        if (!bed || !isBedMini(bed) || sceneOf(bed) !== sceneId || slot === undefined || now >= brain.until) {
          brain.restBedId = undefined;
          brain.restSlot = undefined;
          brain.restPartnerId = undefined;
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        // "Encostado na cama": ate 1 casa da area de colisao dela (diagonal vale).
        // Medir pelo centro falhava em camas grandes (ex.: 1.5x2): nenhuma casa
        // livre ficava perto o bastante do centro e o NPC desistia calado.
        const besideBed = (cell: { x: number; z: number }) =>
          cellsToMiniArea(bed, Math.round(cell.x), Math.round(cell.z)) <= 1;
        if (besideBed(here)) {
          const capacity = bedCapacity(bed);
          const sideOffset = capacity === 2 ? (slot === 0 ? -0.3 : 0.3) : 0;
          const bedRotation = bed.rotationY || 0;
          emitPose(
            'lying',
            bed.id,
            slot,
            bed.x + Math.cos(bedRotation) * sideOffset,
            bed.z - Math.sin(bedRotation) * sideOffset,
            bedRotation
          );
          brain.mode = 'rest';
          brain.restSlot = slot;
          brain.coopTrustAwarded = false;
          brain.until = now + (brain.restMs || rand(50000, 95000));
          brain.restMs = undefined;
          brain.path = [];
          const restAlly = sameScene.find(
            (m) =>
              !m.isPropOnly &&
              m.pose === 'lying' &&
              dist(bed, m) <= 6 &&
              trustsForCoop(mini, m)
          );
          this.say(
            brain,
            mini,
            sceneId,
            restAlly || brain.restPartnerId ? 'coopActivity' : 'rest',
            now,
            0.45,
            14000,
            restAlly?.id || brain.restPartnerId
          );
          brain.nextStepAt = now + 600;
          continue;
        }
        if (brain.path.length === 0 || !besideBed(brain.path[brain.path.length - 1])) {
          brain.path = this.findPath(
            state,
            mini,
            here,
            (cell) => besideBed(cell),
            canOccupy,
            minis,
            true
          );
        }
        if (!stepAlongPath(true)) {
          brain.restBedId = undefined;
          brain.restSlot = undefined;
          brain.restPartnerId = undefined;
          this.setIdle(brain, now, 2000, 4000);
        }
        continue;
      }

      if (brain.mode === 'rest') {
        const bed = brain.restBedId ? minis[brain.restBedId] : undefined;
        if (bed && now < brain.until) {
          if (!brain.coopTrustAwarded) {
            const restingBuddy = sameScene.find(
              (m) =>
                !m.isPropOnly &&
                (m.pose === 'lying' || m.id === brain!.restPartnerId) &&
                dist(bed, m) <= 6.5 &&
                trustsForCoop(mini, m)
            );
            if (restingBuddy) {
              brain.coopTrustAwarded = true;
              this.outCoopBonds.push({ npcId: id, partnerId: restingBuddy.id, activity: 'rest' });
            }
          }
          brain.nextStepAt = now + 500;
          continue;
        }
        const arrival = bed
          ? this.arrivalCell(state, mini, bed, canOccupy, minis)
          : undefined;
        emitPose(
          'standing',
          null,
          null,
          arrival?.x ?? mini.x,
          arrival?.z ?? mini.z,
          mini.rotationY
        );
        brain.restBedId = undefined;
        brain.restSlot = undefined;
        brain.restPartnerId = undefined;
        brain.coopTrustAwarded = undefined;
        brain.restCooldownUntil = now + rand(95000, 165000);
        this.setIdle(brain, now, 2500, 5000);
        continue;
      }

      // 3b2. Pescaria 3D autônoma e cooperativa (vara, linha, boia e peixe animados).
      if (brain.mode === 'seek-fish') {
        const stand = brain.fishStandSpot;
        if (!stand || now >= brain.until) {
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        const waterHere =
          dist(here, stand) <= 0.85
            ? brain.fishWaterSpot || findBestWaterTargetFrom(state.tiles, here)
            : undefined;
        if (waterHere) {
          const rot = facing(here, waterHere);
          brain.mode = 'fish';
          brain.fishWaterSpot = waterHere;
          brain.until = now + rand(40000, 72000);
          brain.activityPhase = 'bait';
          brain.nextPhaseAt = now + 950;
          brain.coopTrustAwarded = false;
          brain.path = [];
          emitActivity(
            'fishing',
            {
              stationId: brain.fishStationId || '',
              x: waterHere.x,
              z: waterHere.z,
              originX: mini.x,
              originZ: mini.z,
            },
            'bait',
            rot
          );
          const partner = brain.coopPartnerId ? minis[brain.coopPartnerId] : undefined;
          this.say(
            brain,
            mini,
            sceneId,
            partner && sceneOf(partner) === sceneId ? 'coopActivity' : 'fish',
            now,
            partner ? 0.72 : 0.42,
            14000,
            partner?.id
          );
          brain.nextStepAt = now + 450;
          continue;
        }
        if (brain.path.length === 0 || dist(brain.path[brain.path.length - 1], stand) > 0.85) {
          brain.path = this.findPath(
            state,
            mini,
            here,
            (c) => dist(c, stand) <= 0.75,
            canOccupy,
            minis,
            true
          );
        }
        if (!stepAlongPath(true)) {
          // Mesmo se o ponto exato foi ocupado, pesca daqui se estiver em chão seco/píer com água ao alcance!
          const fallbackWater = !isOpenWaterTile(state.tiles, here.x, here.z)
            ? findBestWaterTargetFrom(state.tiles, here)
            : undefined;
          if (fallbackWater) {
            brain.fishStandSpot = { x: here.x, z: here.z };
            brain.fishWaterSpot = fallbackWater;
            brain.nextStepAt = now + 200;
          } else {
            this.setIdle(brain, now, 2000, 4000);
          }
        }
        continue;
      }

      if (brain.mode === 'fish') {
        const water = brain.fishWaterSpot;
        if (!water || now >= brain.until) {
          if (mini.activityPose) emitActivity(null, null, null);
          brain.fishCooldownUntil = now + rand(48000, 90000);
          this.setIdle(brain, now, 2500, 5000);
          continue;
        }
        if (now >= (brain.nextPhaseAt || 0)) {
          const cur = brain.activityPhase || 'bait';
          let nextPhase: 'bait' | 'cast' | 'waiting' | 'bite' | 'reel' = 'bait';
          let durationMs = 950;
          if (cur === 'bait') {
            nextPhase = 'cast';
            durationMs = 1080;
          } else if (cur === 'cast') {
            nextPhase = 'waiting';
            durationMs = rand(4600, 8200);
          } else if (cur === 'waiting') {
            nextPhase = 'bite';
            durationMs = rand(1550, 2350);
          } else if (cur === 'bite') {
            nextPhase = 'reel';
            durationMs = 1650;
            this.say(brain, mini, sceneId, 'fish', now, 0.32, 18000, brain.coopPartnerId);
          } else {
            nextPhase = 'bait';
            durationMs = 950;
            if (!brain.coopTrustAwarded) {
              const fishingBuddy = sameScene.find(
                (m) =>
                  !m.isPropOnly &&
                  (m.activityPose === 'fishing' || m.id === brain!.coopPartnerId) &&
                  dist(here, m) <= 7 &&
                  trustsForCoop(mini, m)
              );
              if (fishingBuddy) {
                brain.coopTrustAwarded = true;
                this.outCoopBonds.push({ npcId: id, partnerId: fishingBuddy.id, activity: 'fish' });
              }
            }
          }
          brain.activityPhase = nextPhase;
          brain.nextPhaseAt = now + durationMs;
          emitActivity(
            'fishing',
            {
              stationId: brain.fishStationId || '',
              x: water.x,
              z: water.z,
              originX: mini.x,
              originZ: mini.z,
            },
            nextPhase,
            facing(here, water)
          );
        }
        brain.nextStepAt = Math.min(brain.nextPhaseAt || now + 500, now + 500);
        continue;
      }

      // 3b3. Mineração 3D autônoma e cooperativa (picareta, impactos, faíscas e lascas).
      if (brain.mode === 'seek-mine') {
        const rock = brain.mineRockId ? minis[brain.mineRockId] : undefined;
        if (!rock || sceneOf(rock) !== sceneId || !isMiningRockMini(rock) || now >= brain.until) {
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        const besideRock = (cell: Cell) =>
          cellsToMiniArea(rock, Math.round(cell.x), Math.round(cell.z)) <= 1 ||
          dist(cell, rock) <= Math.max(1.5, (rock.footprint || 1) * 0.5 + 1.05);
        if (besideRock(here)) {
          const rot = facing(here, rock);
          brain.mode = 'mine';
          brain.until = now + rand(34000, 60000);
          brain.activityPhase = 'ready';
          brain.nextPhaseAt = now + 700;
          brain.coopTrustAwarded = false;
          brain.path = [];
          emitActivity(
            'mining',
            {
              stationId: rock.id,
              x: rock.x,
              z: rock.z,
              originX: mini.x,
              originZ: mini.z,
            },
            'ready',
            rot
          );
          const partner = brain.coopPartnerId ? minis[brain.coopPartnerId] : undefined;
          this.say(
            brain,
            mini,
            sceneId,
            partner && sceneOf(partner) === sceneId ? 'coopActivity' : 'mine',
            now,
            partner ? 0.72 : 0.42,
            14000,
            partner?.id
          );
          brain.nextStepAt = now + 400;
          continue;
        }
        if (brain.path.length === 0 || !besideRock(brain.path[brain.path.length - 1])) {
          brain.path = this.findPath(state, mini, here, besideRock, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          this.setIdle(brain, now, 2000, 4000);
        }
        continue;
      }

      if (brain.mode === 'mine') {
        const rock = brain.mineRockId ? minis[brain.mineRockId] : undefined;
        if (!rock || sceneOf(rock) !== sceneId || !isMiningRockMini(rock) || now >= brain.until) {
          if (mini.activityPose) emitActivity(null, null, null);
          brain.mineCooldownUntil = now + rand(48000, 90000);
          this.setIdle(brain, now, 2500, 5000);
          continue;
        }
        if (now >= (brain.nextPhaseAt || 0)) {
          const cur = brain.activityPhase || 'ready';
          const nextPhase: 'ready' | 'swing' = cur === 'swing' ? 'ready' : 'swing';
          const durationMs = nextPhase === 'swing' ? 1160 : rand(900, 1550);
          brain.activityPhase = nextPhase;
          brain.nextPhaseAt = now + durationMs;
          emitActivity(
            'mining',
            {
              stationId: rock.id,
              x: rock.x,
              z: rock.z,
              originX: mini.x,
              originZ: mini.z,
            },
            nextPhase,
            facing(here, rock)
          );
          if (nextPhase === 'ready' && !brain.coopTrustAwarded) {
            const miningBuddy = sameScene.find(
              (m) =>
                !m.isPropOnly &&
                (m.activityPose === 'mining' || m.id === brain!.coopPartnerId) &&
                dist(here, m) <= 7.5 &&
                trustsForCoop(mini, m)
            );
            if (miningBuddy) {
              brain.coopTrustAwarded = true;
              this.outCoopBonds.push({ npcId: id, partnerId: miningBuddy.id, activity: 'mine' });
            }
          }
        }
        brain.nextStepAt = Math.min(brain.nextPhaseAt || now + 450, now + 450);
        continue;
      }

      // 3c. Pegando uma bebida (barril, balcão, prateleira, taverneiro ou mesa):
      // equipa caneca/cálice 3D, dá um gole, brinda e segue para sentar/reunir.
      if (brain.mode === 'seek-drink') {
        const drinkSrc = brain.drinkTargetId ? minis[brain.drinkTargetId] : undefined;
        const validSrc = drinkSrc && sceneOf(drinkSrc) === sceneId ? drinkSrc : undefined;
        const besideDrink = (cell: Cell) =>
          !validSrc
            ? true
            : validSrc.isPropOnly
              ? cellsToMiniArea(validSrc, Math.round(cell.x), Math.round(cell.z)) <= 1
              : dist(cell, validSrc) <= 1.8;
        if (now >= brain.until) {
          brain.drinkTargetId = undefined;
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        if (besideDrink(here)) {
          const drink = drinkForNpc(mini);
          const rot = validSrc ? facing(here, validSrc) : mini.rotationY;
          emitAction('consume', { drinkUrl: drink.modelUrl, heldDrink: drink, rotationY: rot });
          const temp = temperamentOf(mini);
          this.say(
            brain,
            mini,
            sceneId,
            temp === 'loner' || temp === 'grumpy' ? 'loner' : 'toast',
            now,
            0.78,
            8000,
            validSrc && !validSrc.isPropOnly ? validSrc.id : undefined
          );
          brain.drinkTargetId = undefined;
          brain.drinkCooldownUntil = now + rand(40000, 75000);
          brain.nextSipAt = now + rand(7000, 14000);

          // Depois de pegar a bebida, age como humano: solitário vai para o canto;
          // festivo pode dançar se houver cantor; os outros procuram mesa/roda.
          const activeSinger = this.activeSingerInScene(sceneId, minis, id);
          if (temp === 'loner' || temp === 'grumpy') {
            this.startSolitudeOrSeat(brain, mini, state, sameScene, minis, here, now, canOccupy);
          } else if (activeSinger && temp === 'festive' && Math.random() < 0.45) {
            this.startDanceNear(brain, mini, state, sameScene, minis, here, minis[activeSinger], now, canOccupy);
          } else if (!this.startSitPreference(brain, mini, state, sameScene, minis, here, now, canOccupy, false)) {
            if (!this.startGatherAround(brain, mini, state, sameScene, minis, here, now, canOccupy)) {
              this.setIdle(brain, now, 4000, 8000);
            }
          }
          brain.nextStepAt = now + 1100;
          continue;
        }
        if (validSrc && (brain.path.length === 0 || !besideDrink(brain.path[brain.path.length - 1]))) {
          brain.path = this.findPath(state, mini, here, besideDrink, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          brain.drinkTargetId = undefined;
          this.setIdle(brain, now, 1500, 3000);
        }
        continue;
      }

      // 3d. Sentar em cadeira/banco/banqueta (respeitando afinidade de clã ou isolamento).
      if (brain.mode === 'seek-sit') {
        const chair = brain.seatId ? minis[brain.seatId] : undefined;
        const slot = chair ? freeChairSlot(chair, minis, mini.id) : undefined;
        if (!chair || !isChairMini(chair) || sceneOf(chair) !== sceneId || slot === undefined || now >= brain.until) {
          brain.seatId = undefined;
          brain.seatSlot = undefined;
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        const besideChair = (cell: Cell) =>
          cellsToMiniArea(chair, Math.round(cell.x), Math.round(cell.z)) <= 1;
        if (besideChair(here)) {
          const anchor = seatAnchor(chair, slot);
          const rot = seatFacing(chair, sameScene);
          emitPose('sitting', chair.id, slot, anchor.x, anchor.z, rot);
          brain.mode = 'sit';
          brain.seatSlot = slot;
          brain.until = now + rand(28000, 58000);
          brain.nextSipAt = now + rand(4500, 11000);
          brain.nextSocialAt = now + rand(3500, 9000);
          brain.path = [];
          brain.nextStepAt = now + 700;
          continue;
        }
        if (brain.path.length === 0 || !besideChair(brain.path[brain.path.length - 1])) {
          brain.path = this.findPath(state, mini, here, besideChair, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          brain.seatId = undefined;
          brain.seatSlot = undefined;
          this.setIdle(brain, now, 1500, 3000);
        }
        continue;
      }

      if (brain.mode === 'sit') {
        const chair = brain.seatId ? minis[brain.seatId] : undefined;
        const temp = temperamentOf(mini);
        const nearbyPeople = sameScene.filter(
          (m) => !m.isPropOnly && Number(m.hp ?? 1) > 0 && dist(here, m) <= 3.6
        );
        const crowdedForLoner = temp === 'loner' && nearbyPeople.filter((m) => dist(here, m) <= 2.4).length >= 2;
        if (!chair || !isChairMini(chair) || sceneOf(chair) !== sceneId || now >= brain.until || crowdedForLoner) {
          if (crowdedForLoner) {
            this.say(brain, mini, sceneId, 'loner', now, 0.85, 8000);
          }
          const arrival = chair ? this.arrivalCell(state, mini, chair, canOccupy, minis) : undefined;
          emitPose('standing', null, null, arrival?.x ?? mini.x, arrival?.z ?? mini.z, mini.rotationY);
          brain.seatId = undefined;
          brain.seatSlot = undefined;
          this.setIdle(brain, now, 2000, 4500);
          continue;
        }
        // Gole periódico na caneca/cálice enquanto sentado!
        if (mini.heldDrink && now >= (brain.nextSipAt || 0)) {
          const left = Math.max(0, (mini.heldDrink.sipsLeft ?? 4) - 1);
          const nextDrink = left > 0 ? { ...mini.heldDrink, sipsLeft: left } : null;
          emitAction('consume', { drinkUrl: mini.heldDrink.modelUrl, heldDrink: nextDrink });
          brain.nextSipAt = now + rand(9000, 16000);
          if (temp !== 'loner' && Math.random() < 0.35) {
            const buddy = nearbyPeople.find((p) => clanRelation(mini, p) !== 'rival');
            this.say(brain, mini, sceneId, 'toast', now, 0.8, 12000, buddy?.id);
          }
        }
        // Interação social na mesa (clã, rivais, aplauso ao cantor, ou resmungo solitário)
        if (now >= (brain.nextSocialAt || 0)) {
          brain.nextSocialAt = now + rand(7000, 13000);
          const singerId = this.activeSingerInScene(sceneId, minis, id);
          const rival = nearbyPeople.find((p) => !p.sheet?.isMonster && clanRelation(mini, p) === 'rival');
          const clanMate = nearbyPeople.find((p) => !p.sheet?.isMonster && clanRelation(mini, p) === 'same');
          const friendly = nearbyPeople.find((p) => !p.sheet?.isMonster && clanRelation(mini, p) !== 'rival');
          if (singerId && temp !== 'loner' && temp !== 'grumpy' && Math.random() < 0.45) {
            this.say(brain, mini, sceneId, 'cheer', now, 0.85, 11000, singerId);
          } else if (rival && Math.random() < 0.42) {
            this.say(brain, mini, sceneId, 'clanRival', now, 0.9, 13000, rival.id);
          } else if (clanMate && temp !== 'loner') {
            const pairKey = [mini.id, clanMate.id].sort().join('|');
            const ex = this.talkExchanges.get(pairKey) || { nextAt: 0 };
            if (now >= ex.nextAt) {
              const sitKind: SpeechSituation = Math.random() < 0.45 ? 'clanBond' : 'chatter';
              if (this.say(brain, mini, sceneId, sitKind, now, 0.85, 10000, clanMate.id)) {
                ex.lastSpeakerId = mini.id;
                ex.nextAt = now + rand(11000, 16000);
                this.talkExchanges.set(pairKey, ex);
              }
            }
          } else if (friendly && temp !== 'loner' && temp !== 'grumpy') {
            this.say(brain, mini, sceneId, 'chatter', now, 0.6, 12000, friendly.id);
          } else if (temp === 'loner' || temp === 'grumpy') {
            this.say(brain, mini, sceneId, 'loner', now, 0.4, 18000);
          }
        }
        brain.nextStepAt = now + 700;
        continue;
      }

      // 3e. Reunião em roda (2-4 NPCs ao redor de mesa, fogueira, balcão ou amigos do mesmo clã).
      if (brain.mode === 'seek-gather') {
        const targetObj = brain.gatherTargetId ? minis[brain.gatherTargetId] : undefined;
        const anchor = targetObj && sceneOf(targetObj) === sceneId ? { x: targetObj.x, z: targetObj.z } : brain.gatherAnchor;
        if (!anchor || now >= brain.until) {
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        const nearGather = (c: Cell) => dist(c, anchor) <= 2.4 && dist(c, anchor) >= 0.8;
        if (dist(here, anchor) <= 2.6) {
          faceTowards(anchor);
          brain.mode = 'gather';
          brain.gatherAnchor = anchor;
          brain.until = now + rand(22000, 42000);
          brain.nextSocialAt = now + rand(2000, 6000);
          brain.nextSipAt = now + rand(6000, 12000);
          brain.path = [];
          const hasMate = sameScene.some(
            (m) => !m.isPropOnly && dist(here, m) <= 3.5 && clanRelation(mini, m) === 'same'
          );
          this.say(
            brain,
            mini,
            sceneId,
            hasMate ? 'clanBond' : 'gather',
            now,
            0.55,
            10000,
            targetObj && !targetObj.isPropOnly ? targetObj.id : undefined
          );
          brain.nextStepAt = now + 600;
          continue;
        }
        if (brain.path.length === 0 || dist(brain.path[brain.path.length - 1], anchor) > 2.8) {
          brain.path = this.findPath(state, mini, here, nearGather, canOccupy, minis, true);
          if (brain.path.length === 0) {
            brain.path = this.findPath(state, mini, here, (c) => dist(c, anchor) <= 3.2, canOccupy, minis, true);
          }
        }
        if (!stepAlongPath(true)) {
          this.setIdle(brain, now, 1500, 3000);
        }
        continue;
      }

      if (brain.mode === 'gather') {
        const anchor = brain.gatherAnchor;
        if (!anchor || now >= brain.until) {
          this.setIdle(brain, now, 2000, 4500);
          continue;
        }
        const temp = temperamentOf(mini);
        const circle = sameScene.filter(
          (m) => !m.isPropOnly && Number(m.hp ?? 1) > 0 && dist(here, m) <= 3.8
        );
        const nearestBuddy = circle.find((m) => clanRelation(mini, m) !== 'rival') || circle[0];
        if (nearestBuddy) faceTowards(nearestBuddy);
        else faceTowards(anchor);

        if (mini.heldDrink && now >= (brain.nextSipAt || 0)) {
          const left = Math.max(0, (mini.heldDrink.sipsLeft ?? 4) - 1);
          emitAction('consume', {
            drinkUrl: mini.heldDrink.modelUrl,
            heldDrink: left > 0 ? { ...mini.heldDrink, sipsLeft: left } : null,
          });
          brain.nextSipAt = now + rand(9000, 16000);
        }

        if (now >= (brain.nextSocialAt || 0)) {
          brain.nextSocialAt = now + rand(6500, 12000);
          const singerId = this.activeSingerInScene(sceneId, minis, id);
          const rival = circle.find((m) => !m.sheet?.isMonster && clanRelation(mini, m) === 'rival');
          const mate = circle.find((m) => !m.sheet?.isMonster && clanRelation(mini, m) === 'same');
          if (singerId && (temp === 'festive' || temp === 'drinker') && Math.random() < 0.4) {
            if (Math.random() < 0.5 && now >= (brain.danceCooldownUntil ?? 0)) {
              this.startDanceNear(brain, mini, state, sameScene, minis, here, minis[singerId], now, canOccupy);
              continue;
            }
            this.say(brain, mini, sceneId, 'cheer', now, 0.9, 10000, singerId);
            emitAction('interact');
          } else if (rival && Math.random() < 0.45) {
            this.say(brain, mini, sceneId, 'clanRival', now, 0.9, 12000, rival.id);
          } else if (mate) {
            const kind: SpeechSituation =
              mini.heldDrink && Math.random() < 0.35
                ? 'toast'
                : Math.random() < 0.45
                  ? 'clanBond'
                  : 'chatter';
            this.say(brain, mini, sceneId, kind, now, 0.85, 10000, mate.id);
          } else if (nearestBuddy && !nearestBuddy.sheet?.isMonster) {
            this.say(brain, mini, sceneId, mini.heldDrink && Math.random() < 0.3 ? 'toast' : 'chatter', now, 0.75, 11000, nearestBuddy.id);
          }
        }
        brain.nextStepAt = now + 700;
        continue;
      }

      // 3f. Dançando no salão (perto do bardo/cantor, de outro dançarino ou no centro).
      if (brain.mode === 'seek-dance') {
        const spot = brain.danceSpot;
        if (!spot || now >= brain.until) {
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        if (dist(here, spot) <= 1.2) {
          brain.mode = 'dance';
          brain.until = now + rand(18000, 34000);
          brain.nextDanceAt = now;
          brain.path = [];
          this.say(brain, mini, sceneId, 'dance', now, 0.55, 12000);
          brain.nextStepAt = now + 300;
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 1.2, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          // Mesmo se o ponto estiver ocupado, dança no espaço livre atual!
          brain.mode = 'dance';
          brain.until = now + rand(16000, 28000);
          brain.nextDanceAt = now;
          brain.path = [];
        }
        continue;
      }

      if (brain.mode === 'dance') {
        if (now >= brain.until) {
          brain.danceCooldownUntil = now + rand(24000, 48000);
          this.setIdle(brain, now, 2000, 4500);
          continue;
        }
        if (now >= (brain.nextDanceAt || 0)) {
          const singerId = this.activeSingerInScene(sceneId, minis, id);
          const dancerId = this.activeDancerInScene(sceneId, minis, id);
          const lookTarget = (dancerId && minis[dancerId]) || (singerId && minis[singerId]);
          const nextRot = lookTarget
            ? facing(here, lookTarget) + rand(-0.45, 0.45)
            : mini.rotationY + (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1.3);
          emitAction('dance', { rotationY: nextRot });
          brain.nextDanceAt = now + rand(5000, 6200);
          if (Math.random() < 0.32) {
            this.say(brain, mini, sceneId, singerId ? 'cheer' : 'dance', now, 0.75, 14000, singerId);
          }
        }
        brain.nextStepAt = now + 700;
        continue;
      }

      // 3g. Bardo / cantor apresentando uma canção verso a verso para o salão!
      if (brain.mode === 'seek-sing') {
        if (this.activeSingerInScene(sceneId, minis, id)) {
          this.setIdle(brain, now, 2000, 4000);
          continue;
        }
        const spot = brain.singSpot;
        if (!spot || now >= brain.until) {
          this.setIdle(brain, now, 1500, 3000);
          continue;
        }
        if (dist(here, spot) <= 1.3) {
          brain.mode = 'sing';
          brain.songVerse = 0;
          brain.nextVerseAt = now + 400;
          brain.until = now + 38000;
          brain.path = [];
          // Vira para o centro da plateia
          const crowd = sameScene.filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0);
          if (crowd.length > 0) {
            const cx = crowd.reduce((acc, m) => acc + m.x, 0) / crowd.length;
            const cz = crowd.reduce((acc, m) => acc + m.z, 0) / crowd.length;
            faceTowards({ x: cx, z: cz });
          }
          brain.nextStepAt = now + 350;
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 1.3, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          brain.mode = 'sing';
          brain.songVerse = 0;
          brain.nextVerseAt = now + 400;
          brain.until = now + 34000;
          brain.path = [];
        }
        continue;
      }

      if (brain.mode === 'sing') {
        const verse = brain.songVerse ?? 0;
        if (now >= brain.until || verse >= 4) {
          brain.singCooldownUntil = now + rand(48000, 88000);
          brain.songIndex = undefined;
          brain.songVerse = undefined;
          this.setIdle(brain, now, 3000, 6000);
          continue;
        }
        if (now >= (brain.nextVerseAt || 0)) {
          const crowd = sameScene.filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0);
          const rot =
            crowd.length > 0
              ? facing(here, crowd[verse % crowd.length])
              : mini.rotationY + (verse % 2 === 0 ? 0.35 : -0.35);
          emitAction(verse % 2 === 0 ? 'persuade' : 'interact', { rotationY: rot });
          this.say(brain, mini, sceneId, 'sing', now, 1, 2600);
          brain.songVerse = verse + 1;
          brain.nextVerseAt = now + rand(6500, 8500);
        }
        brain.nextStepAt = now + 600;
        continue;
      }

      // 3h. Isolamento (personagem solitário/rabugento vai para o canto quieto observar o salão).
      if (brain.mode === 'seek-corner') {
        const spot = brain.cornerSpot;
        if (!spot || now >= brain.until) {
          this.setIdle(brain, now, 2000, 4500);
          continue;
        }
        if (dist(here, spot) <= 1.2) {
          brain.mode = 'solitude';
          brain.until = now + rand(26000, 52000);
          brain.nextSocialAt = now + rand(8000, 16000);
          brain.nextSipAt = now + rand(6000, 13000);
          brain.path = [];
          const centerX = (state.cols || 16) / 2;
          const centerZ = (state.rows || 16) / 2;
          faceTowards({ x: centerX, z: centerZ });
          brain.nextStepAt = now + 700;
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(state, mini, here, (c) => dist(c, spot) <= 1.2, canOccupy, minis, true);
        }
        if (!stepAlongPath(true)) {
          brain.mode = 'solitude';
          brain.until = now + rand(18000, 32000);
          brain.path = [];
        }
        continue;
      }

      if (brain.mode === 'solitude') {
        const crowdClose = sameScene.filter(
          (m) => !m.isPropOnly && Number(m.hp ?? 1) > 0 && dist(here, m) <= 2.3
        );
        if (now >= brain.until || crowdClose.length >= 2) {
          if (crowdClose.length >= 2) {
            this.say(brain, mini, sceneId, 'loner', now, 0.8, 10000, crowdClose[0].id);
          }
          this.setIdle(brain, now, 2500, 5500);
          continue;
        }
        if (mini.heldDrink && now >= (brain.nextSipAt || 0)) {
          const left = Math.max(0, (mini.heldDrink.sipsLeft ?? 4) - 1);
          emitAction('consume', {
            drinkUrl: mini.heldDrink.modelUrl,
            heldDrink: left > 0 ? { ...mini.heldDrink, sipsLeft: left } : null,
          });
          brain.nextSipAt = now + rand(10000, 18000);
        }
        if (now >= (brain.nextSocialAt || 0)) {
          brain.nextSocialAt = now + rand(13000, 22000);
          const rivalNear = sameScene.find(
            (m) => !m.isPropOnly && dist(here, m) <= 4.5 && clanRelation(mini, m) === 'rival'
          );
          if (rivalNear && Math.random() < 0.45) {
            this.say(brain, mini, sceneId, 'clanRival', now, 0.85, 16000, rivalNear.id);
          } else {
            this.say(brain, mini, sceneId, 'loner', now, 0.45, 20000);
          }
        }
        brain.nextStepAt = now + 800;
        continue;
      }

      // 4. Caminhando ate um portal (ida ou volta).
      if (brain.mode === 'portal' && brain.trip?.portal) {
        const trip = brain.trip;
        const portal = trip.portal!;
        if (dist(here, portal) <= portalTriggerRadius(portal)) {
          if (trip.phase === 'going') {
            const destSceneId = portal.targetMap as string;
            const arrival = this.arrivalCell(
              sceneStateCache.get(destSceneId) || sceneState(destSceneId),
              mini,
              {
                x: typeof portal.targetX === 'number' ? portal.targetX : 8,
                z: typeof portal.targetZ === 'number' ? portal.targetZ : 8,
              },
              canOccupy,
              minis
            );
            if (arrival) {
              emit(arrival.x, arrival.z, mini.rotationY, destSceneId);
              trip.phase = 'away';
              trip.portal = undefined;
              trip.returnAt = now + rand(20000, 45000);
              this.setIdle(brain, now, 1500, 3000);
            } else {
              brain.trip = undefined;
              this.setIdle(brain, now, 2000, 4000);
            }
          } else {
            this.teleportHome(brain, mini, emit, sceneState, sceneStateCache, canOccupy, minis, now);
          }
          brain.nextStepAt = now + 600;
          continue;
        }
        if (now >= trip.giveUpAt) {
          // Nao conseguiu chegar ao portal: na ida desiste; na volta, retorna direto.
          if (trip.phase === 'going') {
            brain.trip = undefined;
            this.setIdle(brain, now, 2000, 4000);
          } else {
            this.teleportHome(brain, mini, emit, sceneState, sceneStateCache, canOccupy, minis, now);
          }
          continue;
        }
        if (brain.path.length === 0) {
          brain.path = this.findPath(
            state,
            mini,
            here,
            (c) => dist(c, portal) <= portalTriggerRadius(portal),
            canOccupy,
            minis,
            true
          );
        }
        if (!stepAlongPath(true)) brain.nextStepAt = now + 800;
        continue;
      }

      // 5. Passeando.
      if (brain.mode === 'wander') {
        if (!stepAlongPath(brain.trip?.phase === 'goingHome')) {
          const visited = brain.visitTargetId ? minis[brain.visitTargetId] : undefined;
          if (visited) {
            // Chegou onde decidiu ir: fica ali um tempo, olhando para o lugar.
            faceTowards(visited);
            const linger = brain.visitLingerMs || 15000;
            this.setIdle(brain, now, linger, linger + 1000);
            brain.visitTargetId = undefined;
            brain.visitLingerMs = undefined;
          } else {
            this.setIdle(brain, now, 2000, 6000);
          }
        }
        continue;
      }

      // 6. Parado: olha em volta e decide o proximo objetivo.
      if (now < brain.until) {
        if (now >= brain.lookAroundAt) {
          brain.lookAroundAt = now + rand(1800, 4200);
          const turn = (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.6);
          emit(mini.x, mini.z, mini.rotationY + turn);
        }
        brain.nextStepAt = now + 250;
        continue;
      }

      // Viagem por portal tem prioridade quando esta em andamento.
      const trip = brain.trip;
      if (trip && (trip.phase === 'going' || trip.phase === 'returning')) {
        if (trip.portal) {
          brain.mode = 'portal';
          brain.path = [];
          continue;
        }
      }
      if (trip && trip.phase === 'goingHome') {
        const home = { x: trip.homeX, z: trip.homeZ };
        if (sceneId !== trip.homeSceneId || dist(here, home) < 0.5) {
          this.finishTrip(brain, now);
          continue;
        }
        const homePath = this.findPath(
          state,
          mini,
          here,
          (c) => dist(c, home) < 0.5,
          canOccupy,
          minis,
          true
        );
        if (homePath.length > 0) {
          brain.mode = 'wander';
          brain.path = homePath;
        } else {
          // Lugar original ocupado/inalcancavel: fica por perto mesmo.
          this.finishTrip(brain, now);
        }
        continue;
      }
      if (trip && trip.phase === 'away' && now >= trip.returnAt) {
        const back = this.findReturnPortal(state, here, trip.homeSceneId, scenes);
        if (back) {
          trip.phase = 'returning';
          trip.portal = back;
          trip.giveUpAt = now + 40000;
          brain.mode = 'portal';
          brain.path = [];
        } else {
          this.teleportHome(brain, mini, emit, sceneState, sceneStateCache, canOccupy, minis, now);
        }
        continue;
      }

      // Sente falta de alguém querido que sumiu: avisa e vai procurá-lo
      // (no mesmo mapa ou atravessando portais).
      if ((!trip || trip.phase === 'away') && now >= (brain.missCheckAt || 0)) {
        brain.missCheckAt = now + rand(15000, 30000);
        const missed = [...(myBonds?.entries() || [])]
          .map(([otherId, bond]) => ({ other: minis[otherId], bond, score: this.bondScore(bond, now) }))
          .filter(
            ({ other, bond, score }) =>
              other &&
              !other.isPropOnly &&
              Number(other.hp ?? 1) > 0 &&
              score >= MISS_MIN_SCORE &&
              now - bond.lastSeenAt >= MISS_AFTER_MS
          )
          .sort((a, b) => b.score - a.score)[0];
        if (missed && Math.random() < 0.6) {
          brain.lastSpokeAt = Number.NEGATIVE_INFINITY;
          this.say(brain, mini, sceneId, 'missing', now, 1, 0, missed.other.id);
          this.startFollow(brain, mini, sceneId, missed.other.id, 'casual', now);
          brain.followUntil = now + rand(60000, 90000);
          brain.missingId = missed.other.id;
          continue;
        }
      }

      // Pensa antes de agir: a IA do provedor decide o próximo passo, como uma
      // pessoa faria (nada de andar à toa). Sem IA, só observa ao redor.
      const decision = this.pendingDecisions.get(id);
      if (decision) {
        this.pendingDecisions.delete(id);
        brain.thinkPending = false;
        if (
          this.executeDecision(brain, mini, decision, {
            state, sameScene, minis, here, now, sceneId, scenes, canOccupy, trip,
          })
        ) {
          continue;
        }
      }
      if (brain.thinkPending) {
        if (now - (brain.thinkAskedAt || 0) < 25000) {
          this.setIdle(brain, now, 1500, 2500);
          continue;
        }
        brain.thinkPending = false; // a IA não respondeu: tenta mais tarde
        brain.nextThinkAt = now + rand(10000, 20000);
      }
      if (this.thinkingEnabled && now >= (brain.nextThinkAt || 0)) {
        brain.thinkPending = true;
        brain.thinkAskedAt = now;
        this.thinkRequests.push(id);
        this.setIdle(brain, now, 1500, 2500);
        continue;
      }
      this.setIdle(brain, now, 4000, 8000);
    }

    return moves;
  }

  /** Executa a decisão da IA com as ações reais que o jogo tem. */
  private executeDecision(
    brain: Brain,
    mini: MiniatureData,
    decision: NpcDecision,
    ctx: {
      state: RoomState;
      sameScene: MiniatureData[];
      minis: Record<string, MiniatureData>;
      here: Cell;
      now: number;
      sceneId: string;
      scenes: NonNullable<RoomState['scenes']>;
      canOccupy: CanOccupyFn;
      trip: Trip | undefined;
    }
  ): boolean {
    const { state, sameScene, minis, here, now, sceneId, scenes, canOccupy } = ctx;
    const target = decision.targetId ? minis[decision.targetId] : undefined;
    const sameSceneTarget = target && sameScene.some((m) => m.id === target.id) ? target : undefined;
    const seconds = Math.max(8, Math.min(90, Number(decision.seconds) || 25));
    brain.nextThinkAt = now + rand(20000, 35000);
    brain.lastDecision = decision.action;
    const isStationVendor = isShopVendorMini(mini);

    switch (decision.action) {
      case 'talk': {
        if (isStationVendor) break;
        if (!sameSceneTarget || sameSceneTarget.isPropOnly) break;
        brain.mode = 'seek';
        brain.partnerId = sameSceneTarget.id;
        brain.until = now + 25000;
        brain.path = [];
        return true;
      }
      case 'visit': {
        if (isStationVendor) break;
        if (!sameSceneTarget) break;
        const reach = (c: Cell) =>
          sameSceneTarget.isPropOnly
            ? cellsToMiniArea(sameSceneTarget, Math.round(c.x), Math.round(c.z)) <= 1
            : dist(c, sameSceneTarget) <= ADJACENT;
        if (reach(here)) {
          brain.visitTargetId = undefined;
          this.setIdle(brain, now, seconds * 1000, seconds * 1000 + 1000);
          return true;
        }
        const path = this.findPath(state, mini, here, reach, canOccupy, minis);
        if (path.length === 0) break;
        brain.mode = 'wander';
        brain.path = path;
        brain.visitTargetId = sameSceneTarget.id;
        brain.visitLingerMs = seconds * 1000;
        return true;
      }
      case 'rest': {
        if (isStationVendor) break;
        if (now < (brain.restCooldownUntil ?? 0)) break;
        const restAnchor =
          sameSceneTarget && !sameSceneTarget.isPropOnly ? sameSceneTarget : here;
        const bed =
          sameSceneTarget &&
          isBedMini(sameSceneTarget) &&
          freeBedSlot(sameSceneTarget, minis, mini.id, mini) !== undefined
            ? sameSceneTarget
            : sameScene
                .filter((m) => isBedMini(m) && freeBedSlot(m, minis, mini.id, mini) !== undefined)
                .sort((a, b) => dist(restAnchor, a) - dist(restAnchor, b))[0];
        if (!bed) break;
        brain.mode = 'seek-rest';
        brain.restBedId = bed.id;
        brain.restSlot = freeBedSlot(bed, minis, mini.id, mini);
        brain.restPartnerId =
          sameSceneTarget && !sameSceneTarget.isPropOnly ? sameSceneTarget.id : undefined;
        brain.until = now + 32000;
        brain.restMs = rand(50000, 95000);
        brain.path = [];
        return true;
      }
      case 'fish': {
        if (isStationVendor) break;
        if (now < (brain.fishCooldownUntil ?? 0)) break;
        if (
          this.startFishing(
            brain,
            mini,
            state,
            sameScene,
            minis,
            here,
            now,
            canOccupy,
            sameSceneTarget
          )
        ) {
          return true;
        }
        break;
      }
      case 'mine': {
        if (isStationVendor) break;
        if (now < (brain.mineCooldownUntil ?? 0)) break;
        if (
          this.startMining(
            brain,
            mini,
            state,
            sameScene,
            minis,
            here,
            now,
            canOccupy,
            sameSceneTarget
          )
        ) {
          return true;
        }
        break;
      }
      case 'sit': {
        if (isStationVendor) break;
        const preferIsolated = temperamentOf(mini) === 'loner' || temperamentOf(mini) === 'grumpy';
        if (
          this.startSitPreference(
            brain,
            mini,
            state,
            sameScene,
            minis,
            here,
            now,
            canOccupy,
            preferIsolated,
            sameSceneTarget && isChairMini(sameSceneTarget) ? sameSceneTarget : undefined
          )
        ) {
          return true;
        }
        break;
      }
      case 'drink': {
        if (isStationVendor) break;
        if (now < (brain.drinkCooldownUntil ?? 0)) break;
        const drinkTarget =
          sameSceneTarget && isDrinkSourceMini(sameSceneTarget)
            ? sameSceneTarget
            : sameScene
                .filter((m) => isDrinkSourceMini(m))
                .sort((a, b) => dist(here, a) - dist(here, b))[0];
        if (isStationVendor && drinkTarget && dist(here, drinkTarget) > 4.5) break;
        brain.mode = 'seek-drink';
        brain.drinkTargetId = drinkTarget?.id;
        brain.until = now + 26000;
        brain.path = [];
        return true;
      }
      case 'gather': {
        if (isStationVendor) break;
        if (
          this.startGatherAround(
            brain,
            mini,
            state,
            sameScene,
            minis,
            here,
            now,
            canOccupy,
            sameSceneTarget
          )
        ) {
          return true;
        }
        break;
      }
      case 'dance': {
        if (isStationVendor) break;
        if (now < (brain.danceCooldownUntil ?? 0)) break;
        const singerId = this.activeSingerInScene(sceneId, minis, mini.id);
        const dancerId = this.activeDancerInScene(sceneId, minis, mini.id);
        const focus =
          sameSceneTarget ||
          (singerId ? minis[singerId] : undefined) ||
          (dancerId ? minis[dancerId] : undefined);
        if (this.startDanceNear(brain, mini, state, sameScene, minis, here, focus, now, canOccupy)) {
          return true;
        }
        break;
      }
      case 'sing': {
        if (isStationVendor) break;
        if (now < (brain.singCooldownUntil ?? 0)) break;
        if (this.activeSingerInScene(sceneId, minis, mini.id)) break;
        if (this.startSingPerformance(brain, mini, state, sameScene, minis, here, now, canOccupy)) {
          return true;
        }
        break;
      }
      case 'solitude': {
        if (isStationVendor) break;
        if (this.startSolitudeOrSeat(brain, mini, state, sameScene, minis, here, now, canOccupy)) {
          return true;
        }
        break;
      }
      case 'follow': {
        if (isStationVendor) break;
        if (!sameSceneTarget || sameSceneTarget.isPropOnly) break;
        this.startFollow(brain, mini, sceneId, sameSceneTarget.id, 'casual', now);
        brain.followUntil = now + seconds * 1000;
        return true;
      }
      case 'attack': {
        // Partir para a briga: vira combate por turnos (o servidor rola a iniciativa).
        if (this.combat && this.combat.sceneId === sceneId) break;
        if (!sameSceneTarget || sameSceneTarget.isPropOnly || (sameSceneTarget.hp ?? 1) <= 0) break;
        this.combatRequests.push({ npcId: mini.id, targetId: sameSceneTarget.id, sceneId });
        brain.path = [];
        this.setIdle(brain, now, 3000, 4000);
        return true;
      }
      case 'leave': {
        if (isStationVendor) break;
        if (ctx.trip || !mini.aiUsePortals) break;
        const portal = this.pickOutgoingPortal(state, here, sceneId, scenes);
        if (!portal) break;
        brain.trip = {
          phase: 'going',
          homeSceneId: sceneId,
          homeX: mini.x,
          homeZ: mini.z,
          outPortal: { x: portal.x, z: portal.z },
          portal,
          returnAt: 0,
          giveUpAt: now + 40000,
        };
        brain.mode = 'portal';
        brain.path = [];
        return true;
      }
      default:
        break;
    }
    // 'stay' (ou ação impossível): fica onde está, observando.
    this.setIdle(brain, now, seconds * 1000, seconds * 1000 + 1500);
    brain.nextThinkAt = now + seconds * 1000;
    return true;
  }

  private startFollow(
    brain: Brain,
    mini: MiniatureData,
    sceneId: string,
    targetId: string,
    kind: 'casual' | 'pursue',
    now: number
  ) {
    brain.mode = 'follow';
    brain.followKind = kind;
    brain.followId = targetId;
    const pursueMs = profileOf(mini).pursueMs;
    brain.followUntil = now + (kind === 'pursue' ? rand(pursueMs[0], pursueMs[1]) : rand(30000, 60000));
    brain.followPortal = undefined;
    brain.followLastSeen = undefined;
    brain.followLastSeenAt = 0;
    brain.followLastSeenScene = undefined;
    brain.followPortalScene = undefined;
    brain.followPortalHop = undefined;
    brain.rallyBlocked = undefined;
    brain.wasSearching = false;
    brain.fleeing = false;
    brain.pursuePhase = 'chase';
    brain.rallyAllyId = undefined;
    brain.searchArrived = false;
    brain.searchNextAt = 0;
    brain.restBedId = undefined;
    brain.restSlot = undefined;
    brain.partnerId = undefined;
    brain.targetId = undefined;
    brain.path = [];
    brain.nextStepAt = now;
    // Ponto de volta: onde estava antes de comecar (se ja nao estiver em viagem).
    if (!brain.trip) brain.followHome = { sceneId, x: mini.x, z: mini.z };
  }

  /**
   * Aliados "iguais a ele" no mesmo mapa que a IA pode mover: mesmo modelo ou
   * mesma primeira palavra do nome (ex. "Goblin Guerreiro" e "Goblin Xama").
   * Sem nenhum assim, vale outro do mesmo tipo (monstro com monstro, NPC com NPC).
   */
  private findAllies(
    mini: MiniatureData,
    all: MiniatureData[],
    sceneOf: (m: MiniatureData) => string,
    anyScene: boolean
  ): MiniatureData[] {
    const firstWord = (m: MiniatureData) =>
      String(m.name || '')
        .trim()
        .split(/[\s\-\u2013\u2014(/]+/)[0]
        .toLowerCase();
    const scene = sceneOf(mini);
    const candidates = all.filter(
      (m) =>
        m.id !== mini.id &&
        m.aiControlled &&
        !m.isPropOnly &&
        (m.hp ?? 1) > 0 &&
        (anyScene || sceneOf(m) === scene) &&
        !isHurt(m) &&
        this.brains.has(m.id)
    );
    const word = firstWord(mini);
    const kin = candidates.filter(
      (m) =>
        (mini.assetId && m.assetId === mini.assetId) || (word !== '' && firstWord(m) === word)
    );
    if (kin.length > 0) return kin;
    return candidates.filter((m) => isMonsterMini(m) === isMonsterMini(mini));
  }

  /** Coloca um aliado para perseguir o mesmo atacante. */
  private recruit(
    ally: MiniatureData,
    attackerId: string,
    lastSeen: Cell,
    lastSeenScene: string,
    now: number,
    sceneOf: (m: MiniatureData) => string
  ): boolean {
    const brain = this.brains.get(ally.id);
    if (!brain) return false;
    if (brain.mode === 'follow' && brain.followKind === 'pursue' && brain.followId === attackerId) {
      brain.followUntil = Math.max(brain.followUntil, now + rand(45000, 75000));
      brain.followLastSeen = { ...lastSeen };
      brain.followLastSeenScene = lastSeenScene;
      brain.followLastSeenAt = now;
      return false;
    }
    // Ferido nao volta para a briga (exceto quem acabou de ser atacado).
    if (isHurt(ally) && brain.mode === 'follow' && brain.fleeing) return false;
    delete brain.ignoredUntil[attackerId];
    this.startFollow(brain, ally, sceneOf(ally), attackerId, 'pursue', now);
    brain.followLastSeen = { ...lastSeen };
    brain.followLastSeenScene = lastSeenScene;
    brain.followLastSeenAt = now;
    return true;
  }

  /**
   * Amigo para chamar: primeiro um companheiro que ja persegue o mesmo
   * jogador, depois um igual a ele que esteja livre. Prefere o mesmo mapa e o
   * mais perto; senao, um em outro mapa (vai buscar pelo portal).
   */
  private pickRallyAlly(
    mini: MiniatureData,
    all: MiniatureData[],
    sceneOf: (m: MiniatureData) => string,
    comrades: MiniatureData[],
    blocked?: Set<string>
  ): MiniatureData | undefined {
    const scene = sceneOf(mini);
    const rank = (list: MiniatureData[]) =>
      list.sort((a, b) => {
        const sa = sceneOf(a) === scene ? 0 : 1;
        const sb = sceneOf(b) === scene ? 0 : 1;
        return sa !== sb ? sa - sb : dist(mini, a) - dist(mini, b);
      })[0];
    if (comrades.length > 0) return rank([...comrades]);
    return rank(this.findAllies(mini, all, sceneOf, true).filter((a) => !blocked?.has(a.id)));
  }

  /** Garante a "viagem" para depois voltar ao ponto de onde saiu. */
  private ensureTrip(
    brain: Brain,
    mini: MiniatureData,
    sceneId: string,
    portal: PortalInfo,
    destScene: string
  ) {
    const home = brain.followHome || { sceneId, x: mini.x, z: mini.z };
    if (!brain.trip) {
      brain.trip = {
        phase: 'away',
        homeSceneId: home.sceneId,
        homeX: home.x,
        homeZ: home.z,
        outPortal: { x: portal.x, z: portal.z },
        returnAt: Number.POSITIVE_INFINITY,
        giveUpAt: 0,
      };
    }
    brain.trip.portal = undefined;
    brain.trip.phase = destScene === brain.trip.homeSceneId ? 'goingHome' : 'away';
    brain.trip.returnAt = Number.POSITIVE_INFINITY;
  }

  private endFollow(brain: Brain, now: number) {
    // Seguiu so dentro do mesmo mapa: volta caminhando para onde estava.
    if (!brain.trip && brain.followHome && brain.followHome.sceneId === brain.lastSceneId) {
      brain.trip = {
        phase: 'goingHome',
        homeSceneId: brain.followHome.sceneId,
        homeX: brain.followHome.x,
        homeZ: brain.followHome.z,
        outPortal: { x: brain.followHome.x, z: brain.followHome.z },
        returnAt: 0,
        giveUpAt: 0,
      };
    }
    brain.followId = undefined;
    brain.followKind = undefined;
    brain.followPortal = undefined;
    brain.followHome = undefined;
    brain.missingId = undefined;
    brain.squadLeaderId = undefined;
    brain.squadHome = undefined;
    brain.followCooldownUntil = now + rand(40000, 90000);
    if (brain.trip && brain.trip.phase === 'away') {
      brain.trip.returnAt = now + rand(8000, 15000);
    }
    this.setIdle(brain, now, 1500, 3000);
  }

  /** Portal deste mapa que leva ao mapa onde o jogador seguido esta. */
  private findPortalTo(
    state: RoomState,
    fromSceneId: string,
    targetSceneId: string,
    near: Cell,
    scenes: NonNullable<RoomState['scenes']>
  ): PortalInfo | undefined {
    if (!scenes[targetSceneId]) return undefined;
    const portals = Object.values(state.annotations || {}).filter(
      (a) => a.kind === 'portal' && (a.targetMap === targetSceneId || a.targetMap === RETURN_PORTAL)
    ) as PortalInfo[];
    const direct = portals.filter((p) => p.targetMap === targetSceneId);
    // Portal de retorno so serve se o outro mapa tem porta para este.
    const returns = this.sceneLinksTo(scenes, targetSceneId, fromSceneId) ? portals : [];
    const pool = direct.length > 0 ? direct : returns;
    return pool.sort((a, b) => dist(near, a) - dist(near, b))[0];
  }

  /** O mapa `from` tem um portal que leva ao mapa `to`? */
  private sceneLinksTo(scenes: NonNullable<RoomState['scenes']>, from: string, to: string) {
    return Object.values(scenes[from]?.annotations || {}).some(
      (a) => a.kind === 'portal' && a.targetMap === to
    );
  }

  /**
   * Proximo mapa no caminho de `from` ate `to`, andando de portal em portal
   * (portal de retorno conta como volta para quem tem porta ate ele).
   */
  private nextHop(
    from: string,
    to: string,
    scenes: NonNullable<RoomState['scenes']>
  ): string | undefined {
    if (from === to) return undefined;
    const neighbors = (sid: string): string[] => {
      const out = new Set<string>();
      for (const a of Object.values(scenes[sid]?.annotations || {})) {
        if (a.kind !== 'portal') continue;
        if (a.targetMap && a.targetMap !== RETURN_PORTAL && scenes[a.targetMap]) out.add(a.targetMap);
        if (a.targetMap === RETURN_PORTAL) {
          for (const other of Object.keys(scenes)) {
            if (other !== sid && this.sceneLinksTo(scenes, other, sid)) out.add(other);
          }
        }
      }
      return [...out];
    };
    const firstStep = new Map<string, string>();
    const queue: string[] = [];
    for (const n of neighbors(from)) {
      if (!firstStep.has(n)) {
        firstStep.set(n, n);
        queue.push(n);
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      if (cur === to) return firstStep.get(cur);
      for (const n of neighbors(cur)) {
        if (n === from || firstStep.has(n)) continue;
        firstStep.set(n, firstStep.get(cur) as string);
        queue.push(n);
      }
    }
    return undefined;
  }

  /** Portais do mapa atual que levam a outro mapa existente da mesa. */
  private pickOutgoingPortal(
    state: RoomState,
    here: Cell,
    sceneId: string,
    scenes: NonNullable<RoomState['scenes']>
  ): PortalInfo | undefined {
    const options = Object.values(state.annotations || {}).filter(
      (a) =>
        a.kind === 'portal' &&
        typeof a.targetMap === 'string' &&
        a.targetMap !== sceneId &&
        Boolean(scenes[a.targetMap]) &&
        dist(here, a) <= 20
    ) as PortalInfo[];
    if (options.length === 0) return undefined;
    return options[Math.floor(Math.random() * options.length)];
  }

  /** Portal no mapa visitado que volta para o mapa de origem. */
  private findReturnPortal(
    state: RoomState,
    here: Cell,
    homeSceneId: string,
    scenes: NonNullable<RoomState['scenes']>
  ): PortalInfo | undefined {
    const portals = Object.values(state.annotations || {}).filter(
      (a) => a.kind === 'portal' && (a.targetMap === homeSceneId || a.targetMap === RETURN_PORTAL)
    ) as PortalInfo[];
    if (!scenes[homeSceneId] || portals.length === 0) return undefined;
    return portals.sort((a, b) => dist(here, a) - dist(here, b))[0];
  }

  /** Casa livre mais proxima do ponto de chegada no mapa destino. */
  private arrivalCell(
    state: RoomState,
    mini: MiniatureData,
    target: Cell,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>
  ): Cell | undefined {
    const isEven = (mini.footprint || 1) % 2 === 0;
    const snap = (v: number) => (isEven ? Math.floor(v) + 0.5 : Math.round(v));
    const start = { x: snap(target.x), z: snap(target.z) };
    const probe = { ...mini, sceneId: undefined };
    if (this.isFree(state, probe, start, canOccupy, minis)) return start;
    const { order } = this.bfs(state, probe, start, canOccupy, minis, 6, undefined, true);
    return order.find((c) => this.isFree(state, probe, c, canOccupy, minis));
  }

  /** Volta ao mapa de origem, ao lado do portal de ida, e segue para casa. */
  private teleportHome(
    brain: Brain,
    mini: MiniatureData,
    emit: (x: number, z: number, rot: number, toSceneId?: string) => void,
    sceneState: (sceneId: string) => RoomState,
    cache: Map<string, RoomState>,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>,
    now: number
  ) {
    const trip = brain.trip;
    if (!trip) return;
    const homeState = cache.get(trip.homeSceneId) || sceneState(trip.homeSceneId);
    const arrival =
      this.arrivalCell(homeState, mini, trip.outPortal, canOccupy, minis) ||
      this.arrivalCell(homeState, mini, { x: trip.homeX, z: trip.homeZ }, canOccupy, minis);
    if (!arrival) {
      brain.nextStepAt = now + 2000;
      return;
    }
    const rot = facing(arrival, { x: trip.homeX, z: trip.homeZ });
    emit(arrival.x, arrival.z, Number.isFinite(rot) ? rot : mini.rotationY, trip.homeSceneId);
    trip.phase = 'goingHome';
    trip.portal = undefined;
    this.setIdle(brain, now, 1000, 2000);
  }

  private finishTrip(brain: Brain, now: number) {
    brain.trip = undefined;
    brain.portalCooldownUntil = now + rand(60000, 120000);
    this.setIdle(brain, now, 2000, 5000);
  }

  private stepDelay(mini: MiniatureData) {
    const size = Math.max(1, (mini.footprint || 1) * (mini.scaleMultiplier || 1));
    return STEP_INTERVAL_MS * (1 + (size - 1) * 0.15) + rand(-40, 60);
  }

  private setIdle(brain: Brain, now: number, minMs: number, maxMs: number) {
    brain.mode = 'idle';
    brain.until = now + rand(minMs, maxMs);
    brain.path = [];
    brain.partnerId = undefined;
    brain.targetId = undefined;
    brain.restBedId = undefined;
    brain.restSlot = undefined;
    brain.restPartnerId = undefined;
    brain.fishStandSpot = undefined;
    brain.fishWaterSpot = undefined;
    brain.fishStationId = undefined;
    brain.mineRockId = undefined;
    brain.activityPhase = undefined;
    brain.nextPhaseAt = undefined;
    brain.coopPartnerId = undefined;
    brain.coopTrustAwarded = undefined;
    brain.seatId = undefined;
    brain.seatSlot = undefined;
    brain.drinkTargetId = undefined;
    brain.gatherAnchor = undefined;
    brain.gatherTargetId = undefined;
    brain.danceSpot = undefined;
    brain.singSpot = undefined;
    brain.songIndex = undefined;
    brain.songVerse = undefined;
    brain.cornerSpot = undefined;
    brain.lookAroundAt = now + rand(1200, 3000);
  }

  /** Escolhe uma cadeira livre (isolada no canto para solitários, ou perto do clã/amigos). */
  private startSitPreference(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn,
    preferIsolated: boolean,
    explicitChair?: MiniatureData
  ): boolean {
    const chairs = explicitChair && freeChairSlot(explicitChair, minis, mini.id) !== undefined
      ? [explicitChair]
      : sameScene.filter((m) => isChairMini(m) && freeChairSlot(m, minis, mini.id) !== undefined);
    if (chairs.length === 0) return false;
    const livingOthers = sameScene.filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0);
    const scored = chairs
      .map((chair) => {
        const nearestOther = livingOthers.reduce((best, o) => Math.min(best, dist(chair, o)), 16);
        const sameClanNear = livingOthers.filter(
          (o) =>
            !o.sheet?.isMonster &&
            (clanRelation(mini, o) === 'same' || trustsForCoop(mini, o)) &&
            dist(chair, o) <= 3.8
        ).length;
        const rivalNear = livingOthers.filter(
          (o) => !o.sheet?.isMonster && clanRelation(mini, o) === 'rival' && dist(chair, o) <= 3.5
        ).length;
        const nearTable = sameScene.some((t) => isTableMini(t) && dist(chair, t) <= 2.6) ? 1 : 0;
        const score = preferIsolated
          ? nearestOther * 4 - rivalNear * 8 - dist(here, chair) * 0.4 + nearTable * 1.5
          : sameClanNear * 14 - rivalNear * 12 + nearTable * 4 - dist(here, chair) * 0.6;
        return { chair, score };
      })
      .sort((a, b) => b.score - a.score);
    const chosen = scored[0]?.chair;
    const slot = chosen ? freeChairSlot(chosen, minis, mini.id) : undefined;
    if (!chosen || slot === undefined) return false;
    brain.mode = 'seek-sit';
    brain.seatId = chosen.id;
    brain.seatSlot = slot;
    brain.until = now + 28000;
    brain.path = [];
    void state;
    void canOccupy;
    return true;
  }

  /** Escolhe um ponto na margem ou píer para pescar (sozinho ou ao lado de quem confia). */
  private startFishing(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn,
    preferredTarget?: MiniatureData
  ): boolean {
    const partner =
      preferredTarget && !preferredTarget.isPropOnly ? preferredTarget : undefined;
    const fishingProp =
      preferredTarget && isFishingPropMini(preferredTarget)
        ? preferredTarget
        : sameScene
            .filter((m) => isFishingPropMini(m))
            .sort((a, b) => dist(partner || here, a) - dist(partner || here, b))[0];

    const { order } = this.bfs(state, mini, here, canOccupy, minis, 22, undefined, true);
    const candidates = [here, ...order];
    let bestStand: Cell | undefined;
    let bestWater: Cell | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    const anchor = partner
      ? { x: partner.x, z: partner.z }
      : fishingProp
        ? { x: fishingProp.x, z: fishingProp.z }
        : here;

    for (const cell of candidates) {
      // Sempre pesca de pé na margem, areia ou píer — nunca dentro d'água aberta.
      if (isOpenWaterTile(state.tiles, cell.x, cell.z)) continue;
      const water = findBestWaterTargetFrom(state.tiles, cell);
      if (!water) continue;
      const crowd = sameScene.filter(
        (m) => !m.isPropOnly && dist(cell, m) < 1.35 && m.id !== mini.id
      ).length;
      if (crowd > 0) continue;
      let score = -dist(cell, anchor) * 2.2 - dist(cell, here) * 0.4;
      if (partner) {
        const dp = dist(cell, partner);
        // Lado a lado na margem ou no píer (1.5..4.5 casas)
        if (dp >= 1.3 && dp <= 4.6) score += 16 - Math.abs(dp - 2.3) * 2.5;
      } else if (fishingProp && dist(cell, fishingProp) <= 4.5) {
        score += 9;
      }
      if (score > bestScore) {
        bestScore = score;
        bestStand = cell;
        bestWater = water;
      }
    }

    if (!bestStand || !bestWater) return false;
    brain.mode = 'seek-fish';
    brain.fishStandSpot = bestStand;
    brain.fishWaterSpot = bestWater;
    brain.fishStationId = fishingProp?.id || '';
    brain.coopPartnerId = partner?.id;
    brain.until = now + 36000;
    brain.path = [];
    return true;
  }

  /** Escolhe um veio de minério ativo para minerar (sozinho ou junto de quem confia). */
  private startMining(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn,
    preferredTarget?: MiniatureData
  ): boolean {
    const nowMs = Date.now();
    const partner =
      preferredTarget && !preferredTarget.isPropOnly ? preferredTarget : undefined;
    const rocks = sameScene.filter((m) => isMiningRockMini(m, nowMs));
    if (rocks.length === 0) return false;

    const anchor = partner ? { x: partner.x, z: partner.z } : here;
    const explicitRock =
      preferredTarget && isMiningRockMini(preferredTarget, nowMs)
        ? preferredTarget
        : undefined;
    const scored = (explicitRock ? [explicitRock] : rocks)
      .map((rock) => {
        const minersNear = sameScene.filter(
          (m) => !m.isPropOnly && m.activityPose === 'mining' && dist(m, rock) <= 2.4
        ).length;
        const score = -dist(anchor, rock) * 2 - dist(here, rock) * 0.45 - minersNear * 4;
        return { rock, score };
      })
      .sort((a, b) => b.score - a.score);

    const chosen = scored[0]?.rock;
    if (!chosen) return false;
    brain.mode = 'seek-mine';
    brain.mineRockId = chosen.id;
    brain.coopPartnerId = partner?.id;
    brain.until = now + 36000;
    brain.path = [];
    void state;
    void minis;
    void canOccupy;
    return true;
  }

  /** Inicia uma reunião/rodinha ao redor de mesa, fogueira, balcão ou amigos do mesmo clã. */
  private startGatherAround(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn,
    preferredTarget?: MiniatureData
  ): boolean {
    const mate = sameScene
      .filter(
        (m) =>
          !m.isPropOnly &&
          !m.sheet?.isMonster &&
          Number(m.hp ?? 1) > 0 &&
          (clanRelation(mini, m) === 'same' || trustsForCoop(mini, m))
      )
      .sort((a, b) => dist(here, a) - dist(here, b))[0];
    const tableOrHearth = sameScene
      .filter((m) => isTableMini(m) || isHearthMini(m) || isDrinkSourceMini(m))
      .sort((a, b) => {
        const rivalA = sameScene.some(
          (o) => !o.isPropOnly && clanRelation(mini, o) === 'rival' && dist(a, o) <= 3
        )
          ? 20
          : 0;
        const rivalB = sameScene.some(
          (o) => !o.isPropOnly && clanRelation(mini, o) === 'rival' && dist(b, o) <= 3
        )
          ? 20
          : 0;
        return rivalA + dist(here, a) - (rivalB + dist(here, b));
      })[0];
    const chosen = preferredTarget || mate || tableOrHearth;
    if (!chosen) return false;
    brain.mode = 'seek-gather';
    brain.gatherTargetId = chosen.id;
    brain.gatherAnchor = { x: chosen.x, z: chosen.z };
    brain.until = now + 26000;
    brain.path = [];
    void state;
    void minis;
    void canOccupy;
    return true;
  }

  /** Escolhe espaço aberto no salão para dançar perto do cantor, de outro dançarino ou do centro. */
  private startDanceNear(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    focus: MiniatureData | undefined,
    now: number,
    canOccupy: CanOccupyFn
  ): boolean {
    const hearth = sameScene.find((m) => isHearthMini(m));
    const center: Cell = focus
      ? { x: focus.x, z: focus.z }
      : hearth
        ? { x: hearth.x, z: hearth.z }
        : { x: Math.round((state.cols || 16) / 2), z: Math.round((state.rows || 16) / 2) };
    const { order } = this.bfs(state, mini, here, canOccupy, minis, 12);
    const openSpots = order.filter((c) => {
      const dc = dist(c, center);
      if (dc < 1.1 || dc > 4.5) return false;
      return !sameScene.some((m) => !m.isPropOnly && dist(c, m) < 1.2);
    });
    const spot =
      openSpots.length > 0
        ? openSpots[Math.floor(Math.random() * Math.min(openSpots.length, 6))]
        : order.find((c) => dist(c, center) <= 4.5) || here;
    brain.mode = 'seek-dance';
    brain.danceSpot = spot;
    brain.until = now + 22000;
    brain.path = [];
    return true;
  }

  /** Escolhe um ponto visível do salão para o bardo/cantor se apresentar. */
  private startSingPerformance(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn
  ): boolean {
    const living = sameScene.filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0);
    const hearth = sameScene.find((m) => isHearthMini(m));
    const targetCenter: Cell = hearth
      ? { x: hearth.x, z: hearth.z }
      : living.length > 0
        ? {
            x: living.reduce((acc, m) => acc + m.x, 0) / living.length,
            z: living.reduce((acc, m) => acc + m.z, 0) / living.length,
          }
        : { x: Math.round((state.cols || 16) / 2), z: Math.round((state.rows || 16) / 2) };
    const { order } = this.bfs(state, mini, here, canOccupy, minis, 12);
    const spots = order
      .filter((c) => dist(c, targetCenter) >= 1.2 && dist(c, targetCenter) <= 4.2)
      .sort((a, b) => Math.abs(dist(a, targetCenter) - 2.2) - Math.abs(dist(b, targetCenter) - 2.2));
    brain.mode = 'seek-sing';
    brain.singSpot = spots[0] || here;
    brain.until = now + 20000;
    brain.path = [];
    return true;
  }

  /** Solitário/rabugento procura cadeira de canto isolada ou borda afastada da multidão. */
  private startSolitudeOrSeat(
    brain: Brain,
    mini: MiniatureData,
    state: RoomState,
    sameScene: MiniatureData[],
    minis: Record<string, MiniatureData>,
    here: Cell,
    now: number,
    canOccupy: CanOccupyFn
  ): boolean {
    if (this.startSitPreference(brain, mini, state, sameScene, minis, here, now, canOccupy, true)) {
      return true;
    }
    const livingOthers = sameScene.filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0);
    const { order } = this.bfs(state, mini, here, canOccupy, minis, 12);
    if (order.length === 0) return false;
    const cols = state.cols || 16;
    const rows = state.rows || 16;
    const scored = order
      .map((cell) => {
        const minOther = livingOthers.reduce((best, o) => Math.min(best, dist(cell, o)), 14);
        const edgeDist = Math.min(cell.x, cell.z, Math.max(0, cols - 1 - cell.x), Math.max(0, rows - 1 - cell.z));
        const cornerBonus = edgeDist <= 2 ? 3 : 0;
        return { cell, score: minOther * 2.5 + cornerBonus - dist(here, cell) * 0.2 };
      })
      .sort((a, b) => b.score - a.score);
    brain.mode = 'seek-corner';
    brain.cornerSpot = scored[0].cell;
    brain.until = now + 24000;
    brain.path = [];
    return true;
  }

  private startTalk(brain: Brain, partnerId: string, now: number) {
    brain.mode = 'talk';
    brain.partnerId = partnerId;
    brain.until = now + rand(22000, 35000);
    brain.path = [];
  }

  private endTalk(brain: Brain, now: number) {
    this.setIdle(brain, now, 1500, 3500);
    brain.talkCooldownUntil = now + rand(15000, 30000);
  }

  private pickPreferredPlayer(mini: MiniatureData, here: Cell, players: MiniatureData[]) {
    const summary = normalized(mini.aiDescription);
    return players
      .map((p) => {
        const d = dist(here, p);
        const named = normalized(p.name);
        const explicitlyNamed = named.length >= 3 && summary.includes(named);
        return { p, d, score: d - (explicitlyNamed ? 100 : 0) };
      })
      .sort((a, b) => a.score - b.score)[0];
  }

  private pickTalkPartner(mini: MiniatureData, here: Cell, sameScene: MiniatureData[]) {
    const candidates = sameScene.filter((m) => {
      if (!isTalkPartnerCandidate(m)) return false;
      const d = dist(here, m);
      if (d > TALK_SEARCH_RADIUS) return false;
      const other = this.brains.get(m.id);
      // Nao interrompe quem ja esta conversando, cantando, dancando ou isolado no canto.
      return !other || other.mode === 'idle' || other.mode === 'wander';
    });
    if (candidates.length === 0) return undefined;
    const summary = normalized(mini.aiDescription);
    const miniSheet = (mini.sheet || {}) as Record<string, unknown>;
    return candidates
      .map((candidate) => {
        const candidateSheet = (candidate.sheet || {}) as Record<string, unknown>;
        const candidateName = normalized(candidate.name);
        const explicitlyNamed = candidateName.length >= 3 && summary.includes(candidateName);
        const sameModel = Boolean(mini.assetId && mini.assetId === candidate.assetId);
        const sameType = Boolean(
          miniSheet.raceOrType &&
            normalized(miniSheet.raceOrType) === normalized(candidateSheet.raceOrType)
        );
        const rel = clanRelation(mini, candidate);
        const clanScore = rel === 'same' ? 45 : rel === 'rival' ? -55 : 0;
        const affinity = (explicitlyNamed ? 100 : 0) + (sameModel ? 20 : 0) + (sameType ? 12 : 0) + clanScore;
        return { candidate, score: dist(here, candidate) * 10 - affinity };
      })
      .sort((a, b) => a.score - b.score)[0].candidate;
  }

  private pickWanderPath(
    state: RoomState,
    mini: MiniatureData,
    start: Cell,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>
  ): Cell[] {
    const { parents, order } = this.bfs(state, mini, start, canOccupy, minis, 12);
    const options = order.filter((c) => {
      const d = dist(start, c);
      return d >= 3 && d <= 9;
    });
    const pool = options.length > 0 ? options : order.filter((c) => dist(start, c) >= 1.5);
    if (pool.length === 0) return [];
    const goal = pool[Math.floor(Math.random() * pool.length)];
    return this.rebuild(parents, goal);
  }

  private findPath(
    state: RoomState,
    mini: MiniatureData,
    start: Cell,
    isGoal: (c: Cell) => boolean,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>,
    allowPortals = false
  ): Cell[] {
    const { parents, order } = this.bfs(
      state,
      mini,
      start,
      canOccupy,
      minis,
      40,
      isGoal,
      allowPortals
    );
    const goal = order.find((c) => isGoal(c) && (c.x !== start.x || c.z !== start.z));
    return goal ? this.rebuild(parents, goal) : [];
  }

  /** Busca em largura com 8 direcoes, sem cortar quinas de paredes. */
  private bfs(
    state: RoomState,
    mini: MiniatureData,
    start: Cell,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>,
    maxDepth: number,
    stopAt?: (c: Cell) => boolean,
    allowPortals = false
  ) {
    const free = (c: Cell) => this.isFree(state, mini, c, canOccupy, minis, allowPortals);
    const parents = new Map<string, Cell | null>([[cellKey(start), null]]);
    const order: Cell[] = [];
    let frontier: Cell[] = [start];
    for (let depth = 0; depth < maxDepth && frontier.length > 0; depth += 1) {
      const next: Cell[] = [];
      for (const cell of frontier) {
        for (const [dx, dz] of NEIGHBORS) {
          const c = { x: cell.x + dx, z: cell.z + dz };
          const key = cellKey(c);
          if (parents.has(key)) continue;
          if (!free(c)) continue;
          if (
            dx !== 0 &&
            dz !== 0 &&
            (!free({ x: cell.x + dx, z: cell.z }) || !free({ x: cell.x, z: cell.z + dz }))
          ) {
            continue;
          }
          parents.set(key, cell);
          order.push(c);
          if (stopAt?.(c)) return { parents, order };
          next.push(c);
          if (parents.size > MAX_BFS_NODES) return { parents, order };
        }
      }
      frontier = next;
    }
    return { parents, order };
  }

  private rebuild(parents: Map<string, Cell | null>, goal: Cell): Cell[] {
    const path: Cell[] = [];
    let cur: Cell | null | undefined = goal;
    while (cur) {
      const parent: Cell | null | undefined = parents.get(cellKey(cur));
      if (parent === null || parent === undefined) break;
      path.unshift(cur);
      cur = parent;
    }
    return path;
  }

  /**
   * Casa livre: colisao do mapa, sem outro personagem em cima e, fora de uma
   * viagem planejada, longe de portais.
   */
  private isFree(
    state: RoomState,
    mini: MiniatureData,
    c: Cell,
    canOccupy: CanOccupyFn,
    minis: Record<string, MiniatureData>,
    allowPortals = false
  ): boolean {
    if (!canOccupy(state, mini, c.x, c.z)) return false;
    for (const other of Object.values(state.miniatures)) {
      if (other.id === mini.id || other.isPropOnly) continue;
      const pos = minis[other.id] || other;
      if (dist(c, pos) < 0.9) return false;
    }
    if (allowPortals) return true;
    for (const ann of Object.values(state.annotations || {})) {
      if (ann.kind === 'portal' && dist(c, ann) <= Math.max(0.65, (ann.radius || 1) * 0.95) + 0.5) {
        return false;
      }
    }
    return true;
  }
}
