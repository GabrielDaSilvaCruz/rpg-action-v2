import type { MiniatureData, RoomState } from './npc-ai.types';
import { isHurt, NpcVoice, pickLine, profileOf, SpeechSituation, voiceFor } from './npc-personality';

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

const SHOUT_SITUATIONS = new Set<SpeechSituation>(['attacked', 'callHelp', 'spotted', 'attack', 'flee', 'growl']);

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
}

export type CanOccupyFn = (
  state: RoomState,
  mini: MiniatureData,
  x: number,
  z: number
) => boolean;

type Mode = 'idle' | 'wander' | 'seek' | 'talk' | 'watch' | 'chase' | 'portal' | 'follow';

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
  Boolean(mini.aiControlled) && !mini.isPropOnly && (mini.hp ?? 1) > 0;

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

  reset() {
    this.brains.clear();
    this.pendingAttacks = [];
    this.outAttacks = [];
    this.outSpeech = [];
    this.talkExchanges.clear();
    this.pendingFollowOrders.clear();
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

  /** Ordem falada "me siga": segue continuamente, inclusive por portais. */
  followByOrder(npc: MiniatureData, playerId: string, sceneId: string): boolean {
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

  /** Falas que a IA disse desde a ultima chamada. */
  drainSpeech(): NpcAiSpeech[] {
    const out = this.outSpeech;
    this.outSpeech = [];
    return out;
  }

  /** Fala uma linha da situacao, respeitando um intervalo entre falas. */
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
    const text = pickLine(mini, situation);
    if (!text) return false;
    brain.lastSpokeAt = now;
    this.outSpeech.push({
      miniId: mini.id,
      text,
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

      let brain = this.brains.get(id);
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
        this.brains.set(id, brain);
      }
      const pendingFollowId = this.pendingFollowOrders.get(id);
      if (pendingFollowId) {
        brain.orderedFollowId = pendingFollowId;
        this.startFollow(brain, mini, sceneId, pendingFollowId, 'casual', now);
        brain.followUntil = Number.POSITIVE_INFINITY;
        this.pendingFollowOrders.delete(id);
      }

      // Mestre moveu este personagem na mao: respeita, cancela a viagem e
      // espera um pouco.
      if (brain.lastX !== mini.x || brain.lastZ !== mini.z || brain.lastSceneId !== sceneId) {
        this.setIdle(brain, now, 4000, 7000);
        brain.trip = undefined;
        brain.lastX = mini.x;
        brain.lastZ = mini.z;
        brain.lastSceneId = sceneId;
      }
      if (!mini.aiUsePortals && brain.trip && brain.trip.phase === 'going') {
        brain.trip = undefined;
        if (brain.mode === 'portal') this.setIdle(brain, now, 1000, 2000);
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
        const next = { ...mini, x, z, rotationY, sceneId: toSceneId };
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
        moves.push({ id, x, z, rotationY, sceneId: toSceneId });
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

      // 0. Um jogador puxou conversa: fica parado olhando para ele (briga tem prioridade).
      if (brain.heldUntil && !(brain.mode === 'follow' && brain.followKind === 'pursue')) {
        const holder = brain.heldById ? minis[brain.heldById] : undefined;
        if (now < brain.heldUntil && holder && sceneOf(holder) === sceneId && dist(here, holder) <= 4) {
          faceTowards(holder);
          brain.path = [];
          brain.nextStepAt = now + 400;
          continue;
        }
        brain.heldUntil = undefined;
        brain.heldById = undefined;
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
          if (dist(here, target) <= keep) {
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
        const watched =
          brain.mode === 'watch'
            ? players.find((p) => p.id === brain!.targetId)
            : undefined;
        const target =
          watched && dist(here, watched) <= NPC_WATCH_RELEASE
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
        if (!stepAlongPath(brain.trip?.phase === 'goingHome')) this.setIdle(brain, now, 2000, 6000);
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
      if ((!trip || trip.phase === 'away') && now >= brain.followCooldownUntil && Math.random() < 0.2) {
        // O nome de alguém citado no resumo ("protege Ana", "segue Thor")
        // vence a proximidade; sem diretiva, segue o jogador mais próximo.
        const candidate = nearestPlayer?.d <= FOLLOW_START_RADIUS ? nearestPlayer : undefined;
        if (candidate) {
          this.startFollow(brain, mini, sceneId, candidate.p.id, 'casual', now);
          continue;
        }
        brain.followCooldownUntil = now + rand(8000, 15000);
      }

      if (
        !trip &&
        mini.aiUsePortals &&
        now >= brain.portalCooldownUntil &&
        Math.random() < 0.3
      ) {
        const portal = this.pickOutgoingPortal(state, here, sceneId, scenes);
        if (portal) {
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
          this.say(brain, mini, sceneId, 'trip', now, 0.5, 5000);
          continue;
        }
        brain.portalCooldownUntil = now + rand(10000, 20000);
      }

      const partner =
        (!trip || trip.phase === 'away') &&
        now >= brain.talkCooldownUntil &&
        Math.random() < 0.5
          ? this.pickTalkPartner(mini, here, sameScene)
          : undefined;
      if (partner) {
        brain.mode = 'seek';
        brain.partnerId = partner.id;
        brain.until = now + 20000;
        brain.path = [];
        continue;
      }

      const wanderPath = this.pickWanderPath(state, mini, here, canOccupy, minis);
      if (wanderPath.length > 0) {
        brain.mode = 'wander';
        brain.path = wanderPath;
      } else {
        this.setIdle(brain, now, 3000, 6000);
      }
    }

    return moves;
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
    brain.lookAroundAt = now + rand(1200, 3000);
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
      // Nao interrompe quem ja esta conversando com outro ou ocupado com jogador.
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
        const affinity = (explicitlyNamed ? 100 : 0) + (sameModel ? 20 : 0) + (sameType ? 12 : 0);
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
