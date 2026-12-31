import {
  WebSocketGateway,
  WebSocketServer as WsServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { WebSocket, WebSocketServer } from 'ws';
import { IncomingMessage } from 'http';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { IRoomRepository, ROOM_REPOSITORY_TOKEN, RoomEntity } from '../../core/contracts/room.repository.interface';
import { JwtService } from '@nestjs/jwt';
import {
  isHumanPlayerMini,
  isLeaderMini,
  NpcAiController,
  NpcAiSpeech,
  NpcCombatInfo,
  SquadOrderKind,
  squadCandidates,
} from './npc-ai/npc-ai.controller';
import {
  attackNeedsHit,
  attackRangeCells,
  combatSpeedCells,
  gridSteps,
  parseBonus,
  parseDice,
  rollD20,
  rollDie,
  SheetAttackLike,
} from './combat-rules';
import { NpcActionIntent, NpcDialogueService, ThinkOption } from './npc-ai/npc-dialogue.service';
import {
  attitudeFromTrust,
  clampNum,
  clanOf,
  clanRelation,
  decideNpcCombatJoin,
  evaluateConversationSentiment,
  getNpcRelationship,
  isShopVendorMini,
  profileOf,
  socialProfileOf,
  SpeechSituation,
  temperamentOf,
  voiceFor,
} from './npc-ai/npc-personality';
import { canMiniOccupy } from './npc-ai/collision';
import { BowShot, canShoot, spellDamage, spendArrow, surprisedBy, traceArrow } from './archery';
import { resolveBirdFallLanding, resolveFishDropLanding } from './wildlife';
import type { MiniatureData, RoomScene, RoomState } from './npc-ai/npc-ai.types';
import { limitNpcSpeech } from './npc-ai/npc-speech-policy';

const NPC_AI_TICK_MS = 150;
/**
 * Falas importantes (ordens, prisão, briga, reencontro): não esperam o
 * intervalo do papo. As demais (papo, cumprimento...) respeitam o intervalo.
 * Todas as falas dos NPCs vêm da IA do provedor; sem resposta, o NPC fica calado.
 */
const LLM_PRIORITY_SITUATIONS = new Set<SpeechSituation>([
  'attacked', 'spotted', 'flee', 'callHelp', 'missing', 'reunion', 'command', 'report',
  'obey', 'arrest', 'arrested', 'halt', 'jailed', 'inspect', 'cleared',
]);
/** Intervalo minimo entre falas de papo geradas por mesa (economiza IA/GPU local). */
const LLM_AMBIENT_GAP_MS = 14000;
/** Raio máximo (casas) em volta do jogador para NPCs falarem autonomamente (evita falar longe). */
const AMBIENT_PLAYER_HEAR_RADIUS = 7.5;
const AMBIENT_SHOUT_PLAYER_RADIUS = 12;
/** Falas sendo geradas ao mesmo tempo por mesa: papo / com as importantes. */
const LLM_AMBIENT_MAX_CHAT = 1;
const LLM_AMBIENT_MAX_TOTAL = 3;
/** Pensar antes de agir: uma decisão por vez por mesa, com este intervalo entre elas. */
const THINK_GAP_MS = 2500;
/** Até onde o NPC "vê" pessoas e objetos ao decidir. */
const THINK_SIGHT = 10;
/** Quanto tempo o NPC fica parado conversando depois que o jogador fala com ele. */
const NPC_TALK_HOLD_MS = 25000;
/** Distancia (casas) em que NPCs escutam uma conversa normal / um grito. */
const SPEECH_HEAR_RADIUS = 6;
const SPEECH_SHOUT_RADIUS = 14;
/** Bem perto (casas): quem está aqui ouve a fala e pode reagir em voz alta. */
const SPEECH_REACT_RADIUS = 3;
/** Cada NPC reage a falas alheias no máximo a cada X ms. */
const OVERHEAR_COOLDOWN_MS = 15000;

interface RoomUser {
  id: string;
  name: string;
  role: 'gm' | 'player';
  color: string;
  characterId?: string;
  currentSceneId?: string;
  micMuted?: boolean;
  videoOff?: boolean;
  speaking?: boolean;
}

interface ClientSession {
  ws: WebSocket;
  roomId: string;
  user: RoomUser;
  /** Conta logada no assistente de IA (nunca vai para user:list). */
  aiUserId?: string;
  /** Conversa com NPC em andamento (uma por vez) e quando pode falar de novo. */
  npcTalkBusy?: boolean;
  npcTalkNextAt?: number;
  /** Cancela a resposta anterior (ex.: saudação de abertura) quando o jogador envia nova fala. */
  npcTalkAbort?: AbortController;
  /** Fala enviada enquanto o NPC ainda respondia: respondida logo depois. */
  npcTalkPending?: { kind: 'npc:interact' | 'npc:talk'; payload: { npcId?: string; playerMiniId?: string; text?: string } };
}

interface BattleMemoryEvent {
  at: number;
  sceneId: string;
  attackerId?: string;
  attackerName: string;
  targetId?: string;
  targetName: string;
}

@Injectable()
@WebSocketGateway({ path: '/ws' })
export class RoomsGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  @WsServer()
  server: WebSocketServer;

  private liveRooms = new Map<string, RoomEntity & { users: RoomUser[] }>();
  private roomClients = new Map<string, Set<ClientSession>>();
  private saveTimers = new Map<string, { timer: NodeJS.Timeout; dueAt: number }>();
  private persistInFlight = new Set<string>();
  private persistDirty = new Set<string>();
  /** IA dos personagens com "IA ativa", uma por mesa com gente conectada. */
  private npcAi = new Map<string, NpcAiController>();
  private npcAiInterval: NodeJS.Timeout | null = null;
  /** Fala gerada "sozinha" em andamento / proxima liberada, por mesa. */
  /** Mesa -> falas espontâneas sendo geradas agora. */
  private ambientLlmInFlight = new Map<string, number>();
  /** Mesa -> NPCs esperando a IA decidir o que fazer (pensar antes de agir). */
  private thinkQueue = new Map<string, string[]>();
  /** Reação a fala ouvida de perto: uma por vez por mesa e pausa por NPC. */
  private overhearBusy = new Set<string>();
  private overhearNextAt = new Map<string, number>();
  private thinkBusy = new Set<string>();
  private thinkNextAt = new Map<string, number>();
  private ambientLlmNextAt = new Map<string, number>();
  /** Memória curta compartilhada do que aconteceu em combate na mesa. */
  private battleMemory = new Map<string, BattleMemoryEvent[]>();
  /** Quando o último combate terminou (NPC não puxa briga logo em seguida). */
  private combatEndedAt = new Map<string, number>();
  private bowTimers = new WeakMap<RoomEntity, Map<string, { nextShot?: number; alertUntil?: number }>>();
  /** Cooldown de respawn para pássaros e peixes abatidos com arco ou magia (roomId:sceneId:id -> timestamp). */
  private wildlifeRespawns = new Map<string, number>();

  constructor(
    @Inject(ROOM_REPOSITORY_TOKEN)
    private readonly roomRepository: IRoomRepository,
    private readonly jwtService: JwtService,
    private readonly npcDialogue: NpcDialogueService,
  ) {}

  onModuleInit() {
    this.npcAiInterval = setInterval(() => this.tickNpcAi(), NPC_AI_TICK_MS);
  }

  onModuleDestroy() {
    if (this.npcAiInterval) clearInterval(this.npcAiInterval);
    this.npcAiInterval = null;
    for (const pending of this.saveTimers.values()) {
      clearTimeout(pending.timer);
    }
    this.saveTimers.clear();
  }

  private getNpcAi(roomId: string): NpcAiController {
    let controller = this.npcAi.get(roomId);
    if (!controller) {
      controller = new NpcAiController();
      this.npcAi.set(roomId, controller);
    }
    return controller;
  }

  /** Mesmos mapas que o frontend usa (effectiveScenes em App.tsx). */
  private getEffectiveScenes(room: RoomEntity): Record<string, RoomScene> {
    if (room.scenes && Object.keys(room.scenes).length > 0) {
      return room.scenes as Record<string, RoomScene>;
    }
    const id = room.activeSceneId || 'scene-default';
    return {
      [id]: {
        id,
        cols: room.cols,
        rows: room.rows,
        tiles: room.tiles || {},
        annotations: room.annotations || {},
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Combate por turnos
  // ---------------------------------------------------------------------------

  /** Mapa de um mini, igual ao que a IA usa (sem sceneId = primeiro mapa). */
  private combatSceneOf(room: RoomEntity, mini: any): string {
    return (
      mini?.sceneId ||
      Object.keys(this.getEffectiveScenes(room))[0] ||
      room.activeSceneId ||
      'scene-default'
    );
  }

  /** O personagem é desta pessoa (dono pelo nome, ou nome igual ao dela)? */
  private ownsCombatant(session: ClientSession, mini: any, entry?: any): boolean {
    if (!mini || mini.isPropOnly || mini.sheet?.isMonster || mini.ownerName === '__GM__') return false;
    const me = (session.user.name || '').toLowerCase();
    const owner = String(mini.ownerName || entry?.ownerName || '').toLowerCase();
    if (owner) return owner === me;
    return String(mini.name || '').toLowerCase() === me;
  }

  private sendError(session: ClientSession, message: string) {
    if (session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(JSON.stringify({ type: 'error', payload: { message } }));
    }
  }

  private npcCombatInfo(room: RoomEntity): NpcCombatInfo | null {
    const c = room.combat;
    if (!c?.active || !c.sceneId) return null;
    return {
      sceneId: c.sceneId,
      activeId: c.phase === 'turns' ? c.turn?.miniId ?? null : null,
      turnKey: c.turnKey || 'initiative',
      participantIds: (c.entries || []).map((e: any) => e.miniId || e.id),
      enemiesOf: c.enemiesOf || {},
    };
  }

  /** Guarda quem atacou quem: a IA escolhe o alvo do NPC por isso. */
  private noteCombatEnemy(room: RoomEntity, attackerId?: string, targetId?: string) {
    const c = room.combat;
    if (!c?.active || !attackerId || !targetId || attackerId === targetId) return;
    c.enemiesOf = c.enemiesOf || {};
    const list: string[] = c.enemiesOf[targetId] || [];
    if (!list.includes(attackerId)) list.push(attackerId);
    c.enemiesOf[targetId] = list;
  }

  private broadcastCombat(room: RoomEntity) {
    const c = room.combat;
    if (c?.entries) {
      // PV atualizados na barra de iniciativa.
      for (const entry of c.entries) {
        const mini = room.miniatures?.[entry.miniId || entry.id];
        if (mini) {
          entry.hp = mini.hp;
          entry.maxHp = mini.maxHp;
          entry.name = mini.name || entry.name;
        }
      }
      c.lastUpdated = Date.now();
    }
    this.broadcast(room.roomId, { type: 'combat:updated', payload: { combat: c || null } });
    this.schedulePersistToPostgres(room.roomId);
  }

  private sortInitiative(room: RoomEntity) {
    const c = room.combat;
    if (!c?.entries) return;
    const activeId = c.phase === 'turns' ? c.turn?.miniId : undefined;
    c.entries.sort((a: any, b: any) => {
      if (a.hasRolled && !b.hasRolled) return -1;
      if (!a.hasRolled && b.hasRolled) return 1;
      if (b.initiative !== a.initiative) return b.initiative - a.initiative;
      return (b.bonus || 0) - (a.bonus || 0);
    });
    // Reordenar não pode trocar de quem é a vez.
    if (activeId) {
      const idx = c.entries.findIndex((e: any) => (e.miniId || e.id) === activeId);
      if (idx >= 0) c.turnIndex = idx;
    }
  }

  /** Rola d20 + bônus de iniciativa e mostra no histórico de dados. */
  private rollCombatInitiative(room: RoomEntity, entry: any, color?: string) {
    const d20 = rollD20();
    entry.roll = d20;
    entry.initiative = d20 + (entry.bonus || 0);
    entry.hasRolled = true;
    const roll = {
      id: Math.random().toString(36).substring(2, 9),
      userName: `Iniciativa: ${entry.name}`,
      color: entry.color || color || '#f59e0b',
      die: 20,
      result: d20,
      modifier: entry.bonus || 0,
      total: entry.initiative,
      timestamp: Date.now(),
    };
    room.recentRolls = [roll, ...(room.recentRolls || [])].slice(0, 50);
    this.broadcast(room.roomId, { type: 'dice:rolled', payload: { roll } });
  }

  /** Depois de cada rolagem: quando todos rolaram, começa a 1ª rodada. */
  private afterInitiativeRoll(room: RoomEntity) {
    const c = room.combat;
    if (!c?.entries) return;
    this.sortInitiative(room);
    if (c.phase !== 'turns' && c.entries.length > 0 && c.entries.every((e: any) => e.hasRolled)) {
      c.phase = 'turns';
      c.round = 1;
      c.turnIndex = 0;
      this.beginCombatTurn(room, 1);
      console.log(
        `[Combate] ordem: ${c.entries.map((e: any) => `${e.name} (${e.initiative})`).join(', ')}`
      );
    }
    this.broadcastCombat(room);
  }

  /**
   * Prepara a vez de quem está em turnIndex. Pula quem morreu, saiu do mapa
   * ou foi apagado (andando na direção `dir`).
   */
  private beginCombatTurn(room: RoomEntity, dir: 1 | -1) {
    const c = room.combat;
    if (!c?.entries?.length) return;
    const total = c.entries.length;
    // Ação do turno anterior não passa para o próximo.
    c.action = null;
    for (let tries = 0; tries < total; tries += 1) {
      const entry = c.entries[c.turnIndex];
      const mini = room.miniatures?.[entry?.miniId || entry?.id];
      const canAct = this.canTakeCombatTurn(room, mini);
      if (canAct) {
        c.turn = {
          miniId: mini.id,
          x: mini.x,
          z: mini.z,
          moveMax: combatSpeedCells(mini),
          attacks: 0,
          startedAt: Date.now(),
        };
        c.turnKey = `${c.round}:${c.turnIndex}:${mini.id}`;
        console.log(`[Combate] rodada ${c.round}: vez de ${mini.name}`);
        // Boneco de treino: balança com o golpe e passa a vez automaticamente após 1.2s
        const isTrainingDummy =
          mini.assetId === 'q-home-dummy' ||
          String(mini.remoteUrl || '').includes('training_dummy');
        if (isTrainingDummy) {
          const expectedKey = c.turnKey;
          setTimeout(() => {
            if (
              room.combat?.active &&
              room.combat.phase === 'turns' &&
              room.combat.turnKey === expectedKey
            ) {
              if (typeof mini.hp === 'number' && mini.hp < 100) {
                mini.hp = mini.maxHp || 500;
              }
              this.advanceCombatTurn(room, 1);
            }
          }, 1200);
        }
        return;
      }
      this.stepTurnIndex(c, dir);
    }
    // Ninguém consegue agir.
    c.turn = null;
    c.turnKey = `${c.round}:none`;
  }

  private stepTurnIndex(c: any, dir: 1 | -1) {
    if (dir > 0) {
      c.turnIndex += 1;
      if (c.turnIndex >= c.entries.length) {
        c.turnIndex = 0;
        c.round = (c.round || 1) + 1;
      }
    } else if (c.turnIndex > 0) {
      c.turnIndex -= 1;
    } else {
      c.turnIndex = c.entries.length - 1;
      c.round = Math.max(1, (c.round || 1) - 1);
    }
  }

  private advanceCombatTurn(room: RoomEntity, dir: 1 | -1) {
    const c = room.combat;
    if (!c?.active || !c.entries?.length) return;
    if (c.phase !== 'turns') return;
    this.stepTurnIndex(c, dir);
    this.beginCombatTurn(room, dir);
    this.broadcastCombat(room);
  }

  /** Há pelo menos um Mestre (role === 'gm') conectado nesta mesa agora? */
  private hasOnlineGm(roomId: string): boolean {
    const clients = this.roomClients.get(roomId);
    if (!clients) return false;
    for (const c of clients) {
      if (c.user.role === 'gm' && c.ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  private isTrainingDummyMini(mini: any): boolean {
    if (!mini) return false;
    const sig = `${mini.name || ''} ${mini.assetId || ''} ${mini.remoteUrl || ''}`.toLowerCase();
    return (
      mini.assetId === 'q-home-dummy' ||
      mini.assetId === 'cat:q-home-dummy' ||
      sig.includes('training_dummy') ||
      sig.includes('boneco de treino')
    );
  }

  /**
   * Atualiza o status de relação (confiança, respeito, medo) de um NPC com um
   * personagem a partir do que viu ou conversou, sincronizando com todos.
   */
  private adjustRelationship(
    room: RoomEntity,
    npc: any,
    target: any,
    delta: { dTrust?: number; dRespect?: number; dFear?: number; reason?: string },
    opts: { minGapMs?: number } = {}
  ) {
    if (!npc || !target || npc.id === target.id || npc.isPropOnly || target.isPropOnly) return;
    if (this.isTrainingDummyMini(npc) || this.isTrainingDummyMini(target)) return;
    if (isHumanPlayerMini(npc)) return;
    const current = getNpcRelationship(npc, target);
    const now = Date.now();
    if (opts.minGapMs && current.updatedAt && now - current.updatedAt < opts.minGapMs) return;

    const nextTrust = clampNum(current.trust + (delta.dTrust || 0), -100, 100);
    const nextRespect = clampNum(current.respect + (delta.dRespect || 0), -50, 100);
    const nextFear = clampNum(current.fear + (delta.dFear || 0), 0, 100);
    const nextRel = {
      trust: nextTrust,
      respect: nextRespect,
      fear: nextFear,
      attitude: attitudeFromTrust(nextTrust),
      lastReason: delta.reason || current.lastReason,
      updatedAt: now,
    };
    npc.relationships = { ...(npc.relationships || {}), [target.id]: nextRel };
    this.broadcast(room.roomId, {
      type: 'mini:updated',
      payload: { id: npc.id, patch: { relationships: npc.relationships }, mini: npc },
    });
    this.schedulePersistToPostgres(room.roomId, 3000);
  }

  /**
   * Todo NPC que presenciar uma agressão no mesmo cenário ajusta seu status
   * sobre quem atacou (piora se atacou um aliado/clã/inocente; melhora se
   * enfrentou um monstro ou rival).
   */
  private recordWitnessedAttack(room: RoomEntity, sceneId: string, attacker: any, target: any) {
    if (!attacker || !target || attacker.id === target.id) return;
    if (this.isTrainingDummyMini(target)) return;
    // A própria vítima perde confiança imediatamente no agressor.
    this.adjustRelationship(room, target, attacker, {
      dTrust: -65,
      dRespect: -10,
      dFear: 15,
      reason: `Atacou ${target.name} diretamente`,
    });

    for (const witness of Object.values(room.miniatures || {}) as any[]) {
      if (!witness?.id || witness.isPropOnly || witness.id === attacker.id || witness.id === target.id) continue;
      if (isHumanPlayerMini(witness) || this.isTrainingDummyMini(witness)) continue;
      if (typeof witness.hp === 'number' && witness.hp <= 0) continue;
      if (this.combatSceneOf(room, witness) !== sceneId) continue;
      const distToFight = Math.min(
        Math.hypot(witness.x - attacker.x, witness.z - attacker.z),
        Math.hypot(witness.x - target.x, witness.z - target.z)
      );
      if (distToFight > 11) continue;

      const relToVictim = getNpcRelationship(witness, target);
      const clanVictim = clanRelation(witness, target);
      const witnessClan = clanOf(witness);
      const isGuard = witnessClan.id === 'clan:crown' || temperamentOf(witness) === 'stoic';

      if (clanVictim === 'same' || relToVictim.trust >= 25 || (isGuard && !target.sheet?.isMonster)) {
        this.adjustRelationship(room, witness, attacker, {
          dTrust: -28,
          dRespect: -10,
          dFear: 8,
          reason: `Viu atacar ${target.name}`,
        });
      } else if (target.sheet?.isMonster || clanVictim === 'rival' || relToVictim.trust <= -35) {
        this.adjustRelationship(room, witness, attacker, {
          dTrust: 14,
          dRespect: 10,
          dFear: -4,
          reason: `Viu enfrentar ${target.name}`,
        });
      } else {
        this.adjustRelationship(room, witness, attacker, {
          dTrust: -6,
          dRespect: 0,
          dFear: 5,
          reason: 'Viu arrumar briga no local',
        });
      }
    }
  }

  private buildCombatEntry(room: RoomEntity, mini: any) {
    const sheet = mini.sheet;
    const bonus = Number.isFinite(Number(sheet?.initiativeBonus)) ? Number(sheet.initiativeBonus) : 0;
    const isMonster = Boolean(
      sheet?.isMonster ||
        ['goblin', 'skeleton', 'orc', 'beholder', 'mimic', 'dragon', 'golem'].includes(mini.builtinKind)
    );
    return {
      id: mini.id,
      miniId: mini.id,
      name: mini.name || 'Combatente',
      isMonster,
      initiative: 0,
      bonus,
      roll: 0,
      hasRolled: false,
      color: mini.color || '#f59e0b',
      hp: mini.hp,
      maxHp: mini.maxHp,
      ownerName: mini.ownerName || '',
      side: this.combatSide(mini, { isMonster }),
    };
  }

  /** Adiciona um personagem vivo ao combate em andamento (Mestre ou ataque direto). */
  private addCombatParticipant(room: RoomEntity, miniId: string, enemyOfId?: string): boolean {
    const c = room.combat;
    if (!c?.active || !miniId) return false;
    if (c.entries?.some((e: any) => (e.miniId || e.id) === miniId)) return false;
    const mini = room.miniatures?.[miniId];
    if (!mini || mini.isPropOnly || (typeof mini.hp === 'number' && mini.hp <= 0)) return false;
    if (this.combatSceneOf(room, mini) !== c.sceneId) return false;

    const entry = this.buildCombatEntry(room, mini);
    c.entries.push(entry);
    if (enemyOfId && enemyOfId !== miniId) {
      this.noteCombatEnemy(room, enemyOfId, miniId);
      this.noteCombatEnemy(room, miniId, enemyOfId);
    }
    if (!isHumanPlayerMini(mini) || c.phase === 'turns') {
      this.rollCombatInitiative(room, entry);
    }
    this.afterInitiativeRoll(room);
    console.log(`[Combate] ${mini.name} entrou na batalha em ${c.sceneId}`);
    return true;
  }

  /** Remove um participante do combate em andamento (Mestre). */
  private removeCombatParticipant(room: RoomEntity, miniId: string): boolean {
    const c = room.combat;
    if (!c?.active || !miniId || !Array.isArray(c.entries)) return false;
    const idx = c.entries.findIndex((e: any) => (e.miniId || e.id) === miniId);
    if (idx < 0) return false;
    const wasActive = c.phase === 'turns' && c.turn?.miniId === miniId;
    c.entries.splice(idx, 1);
    if (c.entries.length === 0) {
      this.finishCombat(room, 'Combate encerrado (sem participantes).');
      return true;
    }
    if (c.phase === 'turns') {
      if (idx < c.turnIndex) c.turnIndex = Math.max(0, c.turnIndex - 1);
      if (c.turnIndex >= c.entries.length) c.turnIndex = 0;
      if (wasActive) {
        this.beginCombatTurn(room, 1);
      }
    }
    this.broadcastCombat(room);
    return true;
  }

  /** Começa o combate apenas com os participantes escolhidos (nunca arrastando curiosos à toa). */
  private startCombat(
    room: RoomEntity,
    sceneId: string,
    session: ClientSession | null,
    opts: {
      reason?: string;
      attackerId?: string;
      targetId?: string;
      participantIds?: string[];
      extraEnemyPairs?: Array<[string, string]>;
    } = {}
  ): boolean {
    const sceneMinis = (Object.values(room.miniatures || {}) as any[]).filter(
      (mini) =>
        mini?.id &&
        !mini.isPropOnly &&
        this.combatSceneOf(room, mini) === sceneId &&
        !(typeof mini.hp === 'number' && mini.hp <= 0)
    );

    let selectedIds: Set<string>;
    if (opts.participantIds && opts.participantIds.length > 0) {
      selectedIds = new Set(opts.participantIds);
    } else {
      // Início manual sem lista explícita: inclui jogadores + monstros (nunca
      // bonecos de treino nem moradores pacíficos aleatórios). Se não houver
      // monstros, inclui jogadores + até 2 NPCs mais próximos para o Mestre ajustar.
      const nonDummies = sceneMinis.filter((m) => !this.isTrainingDummyMini(m));
      const players = nonDummies.filter((m) => isHumanPlayerMini(m));
      const monsters = nonDummies.filter((m) => Boolean(m.sheet?.isMonster));
      if (players.length > 0 && monsters.length > 0) {
        selectedIds = new Set([...players, ...monsters].map((m) => m.id));
      } else if (players.length > 0) {
        const anchor = players[0];
        const nearestNpcs = nonDummies
          .filter((m) => !isHumanPlayerMini(m))
          .sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z))
          .slice(0, 2);
        selectedIds = new Set([...players, ...nearestNpcs].map((m) => m.id));
      } else {
        selectedIds = new Set(nonDummies.slice(0, 4).map((m) => m.id));
      }
    }

    const entries: any[] = [];
    for (const mini of sceneMinis) {
      if (!selectedIds.has(mini.id)) continue;
      entries.push(this.buildCombatEntry(room, mini));
    }
    if (entries.length < 2) {
      if (session) this.sendError(session, 'Precisa de pelo menos dois personagens neste cenário para um combate.');
      return false;
    }
    room.combat = {
      active: true,
      sceneId,
      phase: 'initiative',
      round: 1,
      turnIndex: 0,
      entries,
      enemiesOf: {},
      turn: null,
      turnKey: 'initiative',
      reason: opts.reason || '',
      lastUpdated: Date.now(),
    };
    if (opts.attackerId && opts.targetId) {
      this.noteCombatEnemy(room, opts.attackerId, opts.targetId);
      this.noteCombatEnemy(room, opts.targetId, opts.attackerId);
    }
    for (const [a, b] of opts.extraEnemyPairs || []) {
      this.noteCombatEnemy(room, a, b);
      this.noteCombatEnemy(room, b, a);
    }

    // NPCs e monstros rolam na hora. Personagem de jogador SEMPRE espera o
    // próprio jogador rolar (o mestre pode rolar por ele em "Rolar o que falta").
    for (const entry of entries) {
      const mini = room.miniatures?.[entry.miniId];
      if (!mini || !isHumanPlayerMini(mini)) this.rollCombatInitiative(room, entry);
    }
    console.log(
      `[Combate] começou em ${sceneId} com ${entries.length} participante(s): ${entries.map((e) => e.name).join(', ')}${opts.reason ? ` (${opts.reason})` : ''}`
    );
    this.afterInitiativeRoll(room);
    return true;
  }

  /**
   * Briga fora do combate (NPC com raiva, ataque de jogador ou de NPC):
   * - Atualiza a confiança/status de quem presenciou a agressão;
   * - Se houver Mestre online: inicia apenas entre os envolvidos diretos (o Mestre decide quem mais entra);
   * - Sem Mestre online: cada NPC próximo decide sozinho pelo status de confiança/clã/medo se entra ou ignora.
   */
  private startCombatFromFight(
    room: RoomEntity,
    attackerId: string | undefined,
    targetId: string | undefined,
    byAi: boolean
  ): boolean {
    if (!attackerId || !targetId || attackerId === targetId) return false;
    const attacker = room.miniatures?.[attackerId];
    const target = room.miniatures?.[targetId];
    if (!attacker || !target || attacker.isPropOnly || target.isPropOnly) return false;
    const sceneId = this.combatSceneOf(room, attacker);
    if (this.combatSceneOf(room, target) !== sceneId) return false;

    this.recordWitnessedAttack(room, sceneId, attacker, target);

    if (room.combat?.active) {
      // Já tem combate neste mapa: registra inimizade e adiciona alvo direto se estava de fora.
      if (room.combat.sceneId === sceneId) {
        this.noteCombatEnemy(room, attackerId, targetId);
        this.noteCombatEnemy(room, targetId, attackerId);
        this.addCombatParticipant(room, attackerId, targetId);
        this.addCombatParticipant(room, targetId, attackerId);
      }
      return false;
    }
    if (byAi && Date.now() - (this.combatEndedAt.get(room.roomId) || 0) < 90000) return false;

    const participantIds = [attacker.id, target.id];
    const extraEnemyPairs: Array<[string, string]> = [];
    const gmOnline = this.hasOnlineGm(room.roomId);

    if (!gmOnline) {
      // Sem Mestre online: cada NPC avalia seu status/confiança/clã para decidir se participa ou ignora.
      let joinLines = 0;
      let ignoreLines = 0;
      const bystanders = (Object.values(room.miniatures || {}) as any[])
        .filter(
          (m) =>
            m?.id &&
            m.id !== attacker.id &&
            m.id !== target.id &&
            !m.isPropOnly &&
            !isHumanPlayerMini(m) &&
            !this.isTrainingDummyMini(m) &&
            !(typeof m.hp === 'number' && m.hp <= 0) &&
            this.combatSceneOf(room, m) === sceneId
        )
        .sort(
          (a, b) =>
            Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z)
        );

      for (const npc of bystanders) {
        const d = Math.min(
          Math.hypot(npc.x - attacker.x, npc.z - attacker.z),
          Math.hypot(npc.x - target.x, npc.z - target.z)
        );
        const decision = decideNpcCombatJoin(npc, attacker, target, d);
        if (decision.join && decision.allyOf) {
          participantIds.push(npc.id);
          const enemy = decision.allyOf === 'attacker' ? target : attacker;
          extraEnemyPairs.push([npc.id, enemy.id]);
          console.log(`[Combate] ${npc.name} decidiu entrar (${decision.reason})`);
          if (joinLines < 2) {
            joinLines += 1;
            this.deliverAmbientSpeech(room.roomId, room, {
              miniId: npc.id,
              text: '',
              sceneId,
              shout: true,
              voice: voiceFor(npc, 'joinFight'),
              situation: 'joinFight',
              otherId: enemy.id,
            });
          }
        } else if (d <= 9 && ignoreLines < 2 && !npc.sheet?.isMonster) {
          ignoreLines += 1;
          this.deliverAmbientSpeech(room.roomId, room, {
            miniId: npc.id,
            text: '',
            sceneId,
            shout: false,
            voice: voiceFor(npc, 'bystanderIgnore'),
            situation: 'bystanderIgnore',
            otherId: attacker.id,
          });
        }
      }
    } else {
      console.log(
        `[Combate] 1v1 iniciado (${attacker.name} x ${target.name}) — Mestre online decide se mais alguém entra.`
      );
    }

    return this.startCombat(room, sceneId, null, {
      reason: `${attacker.name} partiu para cima de ${target.name}!`,
      attackerId,
      targetId,
      participantIds,
      extraEnemyPairs,
    });
  }

  /** Motivo para recusar o movimento por causa do turno (ou null se pode). */
  private combatMoveBlock(room: RoomEntity, mini: any, x: number, z: number): string | null {
    const c = room.combat;
    if (!c?.active || !c.sceneId || !mini) return null;
    if (this.combatSceneOf(room, mini) !== c.sceneId) return null;
    if (!c.entries?.some((e: any) => (e.miniId || e.id) === mini.id)) return null;
    if (c.phase !== 'turns') return 'Em combate: espere todos rolarem a iniciativa.';
    if (c.turn?.miniId !== mini.id) {
      const active = c.turn ? room.miniatures?.[c.turn.miniId] : null;
      return `Em combate: não é a sua vez${active ? ` (agora é a vez de ${active.name})` : ''}.`;
    }
    if (c.action && c.action.stage !== 'done') {
      return 'Em combate: aguarde a ação atual terminar.';
    }
    if (typeof mini.hp === 'number' && mini.hp <= 0) {
      return 'Caído com 0 PV: role a salvaguarda contra a morte.';
    }
    if (gridSteps(c.turn, { x, z }) > c.turn.moveMax) {
      return `Deslocamento máximo neste turno: ${c.turn.moveMax} casas.`;
    }
    return null;
  }

  /** Motivo para recusar o ataque por causa do turno (ou null se pode). */
  private combatAttackBlock(room: RoomEntity, attackerId?: string): string | null {
    const c = room.combat;
    if (!c?.active || !c.sceneId || !attackerId) return null;
    if (!c.entries?.some((e: any) => (e.miniId || e.id) === attackerId)) return null;
    if (c.phase !== 'turns') return 'Em combate: espere todos rolarem a iniciativa.';
    if (c.turn?.miniId !== attackerId) return 'Em combate: só dá para atacar na sua vez.';
    if ((c.turn.attacks || 0) >= 1) return 'Você já atacou neste turno. Passe a vez.';
    return null;
  }

  /** Disparo manual no modo Game. O dano só entra quando a flecha chega ao alvo. */
  private shootBow(room: RoomEntity, session: ClientSession, shot: BowShot) {
    const actor = room.miniatures?.[shot?.attackerId];
    const spell = shot?.spell;
    if (!canShoot(actor, spell) || (session.user.role !== 'gm' &&
        !this.ownsCombatant(session, actor) && (actor.ownerName || actor.sheet?.isMonster))) {
      return this.sendError(session, spell !== undefined
        ? 'Equipe um cajado ou manto mágico e fique em pé ou agachado para conjurar.'
        : 'Equipe um arco e fique em pé ou agachado para atirar.');
    }
    const sceneId = this.combatSceneOf(room, actor);
    if (shot.sceneId !== sceneId) return;
    const combat = room.combat?.active && room.combat.sceneId === sceneId ? room.combat : null;
    if (combat) {
      const blocked = this.combatAttackBlock(room, actor.id);
      if (blocked || combat.turn?.miniId !== actor.id || (combat.action && combat.action.stage !== 'done')) {
        return this.sendError(session, blocked || 'Aguarde a sua ação de ataque.');
      }
    }
    const now = Date.now();
    const timers = this.bowTimers.get(room) ?? new Map();
    this.bowTimers.set(room, timers);
    if ((timers.get(actor.id)?.nextShot ?? 0) > now) return;
    const inventory = spell ? null : spendArrow(actor.inventory);
    if (!spell && !inventory) return this.sendError(session, 'Sem flechas. Fabrique mais no inventário.');
    const path = traceArrow(this.combatBoardOf(room, sceneId), actor, shot);
    if (!path) return this.sendError(session, 'Mira inválida. Aproxime a câmera do personagem.');
    timers.set(actor.id, { nextShot: now + 650, alertUntil: now + 12000 });
    if (inventory) this.broadcastMiniPatch(room, actor, { inventory });
    if (combat) {
      combat.turn.attacks = (combat.turn.attacks || 0) + 1;
      this.broadcastCombat(room);
    }
    const target = path.targetId && room.miniatures[path.targetId];
    let wildlifeHit = path.wildlifeHit;
    if (wildlifeHit) {
      const wKey = `${room.roomId}:${sceneId}:${wildlifeHit.id}`;
      const respawnUntil = this.wildlifeRespawns.get(wKey) || 0;
      if (respawnUntil > now) {
        wildlifeHit = undefined;
      } else {
        this.wildlifeRespawns.set(
          wKey,
          now + path.arrow.flightMs + (wildlifeHit.kind === 'bird' ? 28000 : 22000)
        );
      }
    }
    const surprise = Boolean(!spell && target && !combat && !(timers.get(target.id)?.alertUntil > now) &&
      surprisedBy(actor, target));
    const effect = {
      ...path,
      wildlifeHit,
      spell, id: `${spell || 'arrow'}-${actor.id}-${now}`, sceneId, timestamp: now,
      attackerId: actor.id, attackerName: actor.name, targetName: target?.name || wildlifeHit?.name,
    };
    this.broadcast(room.roomId, { type: 'attack:triggered', payload: { sceneId, effect } });

    // A ponta fica na coordenada validada pelo servidor, com a inclinação
    // da tangente no fim do arco. Só flechas que fizeram contato deixam item.
    const ornate = [actor.modularEquipment?.leftHandWeapon,actor.modularEquipment?.rightHandWeapon].includes('bow_skull');
    if (!spell && !wildlifeHit && path.arrow.contact) {
      const dx = path.toX - path.fromX, dz = path.toZ - path.fromZ;
      const { fromY, toY, arc, flightMs } = path.arrow;
      setTimeout(() => {
        const board = this.combatBoardOf(room,sceneId);
        const x = path.toX, z = path.toZ;
        if (x < -.5 || z < -.5 || x >= board.cols-.5 || z >= board.rows-.5) return;
        const cell = board.tiles[`${Math.round(x)},${Math.round(z)}`];
        if (cell?.terrain === 'void') return;
        const ground = cell ? (Number(cell.elevation)||0)*.45 +
          (cell.prop==='bridge' ? .28 : cell.terrain==='water' ? .06 : .14) : 0;
        const id = 'embedded-' + effect.id;
        const pitch = target ? .85 : Math.atan2(fromY+arc-toY,Math.hypot(dx,dz));
        const mini = {
          id, sceneId, x, z, rotationY: Math.atan2(dx,dz),
          name:'Flecha de Caça', format:'builtin', remoteUrl:'embedded-arrow',
          color:'#ffc454', footprint:.25, scaleMultiplier:1, isPropOnly:true,
          ownerName:'__GM__', collision:false, showBase:false,
          embeddedArrow:{ y:target ? ground : toY, pitch, ornate },
          pickupItem:{ kind:'misc', description:'Flecha recuperada para usar no arco.' },
        };
        room.miniatures[id] = mini;
        this.broadcast(room.roomId,{ type:'mini:added',payload:{mini} });
        this.schedulePersistToPostgres(room.roomId);
      },flightMs);
    }

    // Ao acertar uma ave ou peixe: a ave cai do céu até o chão e o peixe sobe para boiar na água,
    // esperando o jogador ir até lá para recolher/capturar como na realidade.
    if (wildlifeHit) {
      const hitMeta = wildlifeHit;
      const slot = Math.max(0, Number(hitMeta.id.split(':')[1]) || 0);
      setTimeout(() => {
        const source = room.miniatures?.[actor.id];
        if (!source || source.dead || source.hp <= 0 || this.combatSceneOf(room, source) !== sceneId) return;
        const board = this.combatBoardOf(room, sceneId);

        let landX = path.toX;
        let landZ = path.toZ;
        let fallMs = 420;

        if (hitMeta.kind === 'bird') {
          const landing = resolveBirdFallLanding(
            board,
            path.toX,
            path.arrow.toY,
            path.toZ,
            path.fromX,
            path.fromZ
          );
          landX = landing.landX;
          landZ = landing.landZ;
          fallMs = landing.fallMs;
        } else {
          const landing = resolveFishDropLanding(board, path.toX, path.toZ);
          landX = landing.landX;
          landZ = landing.landZ;
        }

        const safeTargetName = hitMeta.name;
        const dropId = `wildlife-drop-${hitMeta.kind}-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const wildlifeLoot =
          hitMeta.kind === 'bird'
            ? {
                kind: 'bird' as const,
                name: safeTargetName,
                huntingXp: 20,
                lootSummary: '+1 Carne de Ave, +2 Penas de Ave · +20 XP Caça',
                items: [
                  {
                    name: 'Carne de Ave',
                    kind: 'misc',
                    quantity: 1,
                    foodValue: 18,
                    description: 'Carne fresca de ave. Asse na fogueira ou venda no mercado.',
                  },
                  {
                    name: 'Pena de Ave',
                    kind: 'misc',
                    quantity: 2,
                    description: 'Pluma leve de ave silvestre. Serve para fabricar flechas ou vender no mercado.',
                  },
                ],
              }
            : {
                kind: 'fish' as const,
                name: safeTargetName,
                huntingXp: 15,
                fishingXp: 15,
                lootSummary: `+1 ${safeTargetName} · +15 XP Caça / +15 XP Pesca`,
                items: [
                  {
                    name: safeTargetName,
                    kind: 'misc',
                    quantity: 1,
                    foodValue: 25,
                    waterValue: 4,
                    description: 'Peixe fresco capturado na água. Pode ser assado na fogueira ou vendido.',
                  },
                ],
              };

        if (!spell) {
          wildlifeLoot.items.push({name:'Flecha de Caça',kind:'misc',quantity:1,
            description:'Flecha recuperada para usar no arco.'} as any);
          wildlifeLoot.lootSummary += ' · +1 Flecha de Caça';
        }
        const dx = path.toX-path.fromX, dz = path.toZ-path.fromZ;
        const yaw = Math.atan2(dx,dz);
        const heading = hitMeta.heading ?? (spell ? yaw : yaw + 1.1);
        const dropMini: any = {
          id: dropId,
          name: safeTargetName,
          format: 'builtin',
          remoteUrl: `wildlife:${hitMeta.kind}:${slot}`,
          assetName: safeTargetName,
          color: hitMeta.kind === 'bird' ? '#f59e0b' : '#38bdf8',
          footprint: 0.5,
          scaleMultiplier: hitMeta.kind === 'fish' ? 1.15 : 1,
          x: Number(landX.toFixed(3)),
          z: Number(landZ.toFixed(3)),
          rotationY: heading,
          sceneId,
          isPropOnly: true,
          collision: true,
          collisionWidth: 0.42,
          collisionDepth: 0.42,
          showBase: false,
          ownerName: '__GM__',
          wildlifeDrop: {
            arrow: spell ? undefined : {
              ornate, yaw: yaw-heading,
              pitch: Math.atan2(path.arrow.fromY+path.arrow.arc-path.arrow.toY,Math.hypot(dx,dz)),
            },
            kind: hitMeta.kind,
            slot,
            startX: Number(path.toX.toFixed(3)),
            startY: Number(path.arrow.toY.toFixed(3)),
            startZ: Number(path.toZ.toFixed(3)),
            droppedAt: Date.now(),
            fallMs,
          },
          pickupItem: {
            kind: 'misc',
            foodValue: hitMeta.kind === 'bird' ? 18 : 25,
            waterValue: hitMeta.kind === 'fish' ? 4 : undefined,
            description:
              hitMeta.kind === 'bird'
                ? 'Ave abatida no chão. Chegue perto para recolher carne e penas.'
                : 'Peixe boiando na superfície da água. Chegue perto para capturar.',
            wildlifeLoot,
          },
        };

        room.miniatures[dropId] = dropMini;
        this.broadcast(room.roomId, {
          type: 'mini:added',
          payload: { mini: dropMini },
        });
        this.schedulePersistToPostgres(room.roomId);

        // Limpa automaticamente do mundo após 2 minutos se ninguém recolher.
        setTimeout(() => {
          if (room.miniatures?.[dropId]) {
            delete room.miniatures[dropId];
            this.broadcast(room.roomId, {
              type: 'mini:deleted',
              payload: { id: dropId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
        }, 120000);

        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.send(
            JSON.stringify({
              type: 'bow:impact',
              payload: {
                sceneId,
                targetName: safeTargetName,
                damage: 0,
                surprise: false,
                wildlifeKind: hitMeta.kind,
                notice:
                  hitMeta.kind === 'bird'
                    ? `${safeTargetName} caiu! Vá até onde ela pousou para recolher.`
                    : `${safeTargetName} atingido e boiando na água! Chegue perto para capturar.`,
              },
            })
          );
        }
      }, path.arrow.flightMs);
      return;
    }

    if (!target) return;
    timers.set(target.id, { ...timers.get(target.id), alertUntil: now + 12000 });
    const damage = spell ? spellDamage(spell, path.arrow.charge)
      : Math.round(4 + 10 * path.arrow.charge) * (surprise ? 2 : 1);
    const applyHit = (amount: number, pulse = 0) => {
      const initial = pulse === 0;
      const victim = room.miniatures?.[target.id];
      if (!victim || victim.dead || victim.hp <= 0 || this.combatSceneOf(room, victim) !== sceneId) return;
      if (initial && Math.hypot(victim.x - path.toX, victim.z - path.toZ) >
          0.4 * (victim.footprint || 1) * (victim.scaleMultiplier || 1)) return;
      const remaining = victim.hp - amount;
      this.broadcastMiniPatch(room, victim, { hp: Math.max(0, remaining) });
      if (remaining <= 0) this.dropToZero(room, victim, -remaining);
      const source = room.miniatures?.[actor.id];
      const sameScene = source && this.combatSceneOf(room, source) === sceneId;
      let healed = 0;
      if (spell === 'water' && sameScene && !source.dead && source.hp > 0 && source.maxHp > source.hp) {
        healed = Math.min(source.maxHp - source.hp, 1 + Math.round(3 * path.arrow.charge));
        this.broadcastMiniPatch(room, source, { hp: source.hp + healed });
      }
      if (room.combat?.active && room.combat.sceneId === sceneId) this.broadcastCombat(room);
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.send(JSON.stringify({ type: 'bow:impact', payload: {
          sceneId, targetName: victim.name, damage: amount, surprise, spell, healed,
        } }));
      }
      if (spell === 'poison' && pulse < 3 && remaining > 0) {
        const tick = 1 + Math.round(2 * path.arrow.charge);
        setTimeout(() => applyHit(tick, pulse + 1), 1000);
      }
      if (!sameScene || !initial) return;
      this.rememberBattle(room.roomId, { ...effect, targetId: victim.id, targetName: victim.name });
      if (remaining > 0) {
        this.noteCombatEnemy(room, actor.id, victim.id);
        if (!victim.sheet?.isMonster) this.startCombatFromFight(room, actor.id, victim.id, false);
        this.getNpcAi(room.roomId).notifyAttack(effect);
      }
    };
    setTimeout(() => applyHit(damage), path.arrow.flightMs);
  }

  private pickupItem(room: RoomEntity, session: ClientSession, itemMiniId?: string, actorMiniId?: string) {
    const itemMini = itemMiniId ? room.miniatures[itemMiniId] : null;
    if (!itemMini || !itemMini.isPropOnly || !itemMini.pickupItem) return;
    if (itemMini.embeddedArrow) {
      const collector = actorMiniId && room.miniatures[actorMiniId];
      if (!collector || collector.isPropOnly || collector.dead || collector.hp <= 0 ||
          (session.user.role !== 'gm' && !this.ownsCombatant(session,collector)) ||
          this.combatSceneOf(room,collector) !== this.combatSceneOf(room,itemMini) ||
          Math.hypot(collector.x-itemMini.x,collector.z-itemMini.z)>1.8) return;
      const inventory = [...(collector.inventory || [])];
      const index = inventory.findIndex(it=>it.kind==='misc' && it.name==='Flecha de Caça');
      if (index >= 0) inventory[index] = {...inventory[index],quantity:inventory[index].quantity+1};
      else inventory.push({id:itemMini.id, name:'Flecha de Caça',kind:'misc',quantity:1});
      delete room.miniatures[itemMini.id];
      this.broadcast(room.roomId,{type:'mini:deleted',payload:{id:itemMini.id}});
      this.broadcastMiniPatch(room,collector,{inventory,actionAnim:{kind:'pickup',seq:Date.now()}});
      if (session.ws.readyState === WebSocket.OPEN) session.ws.send(JSON.stringify({
        type:'bow:impact',payload:{sceneId:this.combatSceneOf(room,collector),targetName:itemMini.name,
          damage:0,surprise:false,notice:'+1 Flecha de Caça recuperada'},
      }));
      return;
    }
    const wildlifeLoot = itemMini.pickupItem.wildlifeLoot;
    if (wildlifeLoot) {
      const collector = actorMiniId ? room.miniatures[actorMiniId] : null;
      if (
        !collector ||
        collector.isPropOnly ||
        collector.dead ||
        (typeof collector.hp === 'number' && collector.hp <= 0) ||
        (session.user.role !== 'gm' && !this.ownsCombatant(session, collector))
      ) {
        return;
      }
      const itemScene = this.combatSceneOf(room, itemMini);
      if (this.combatSceneOf(room, collector) !== itemScene) return;
      const maxDist = wildlifeLoot.kind === 'fish' ? 3.5 : 2.8;
      if (Math.hypot(collector.x - itemMini.x, collector.z - itemMini.z) > maxDist) {
        this.sendError(
          session,
          wildlifeLoot.kind === 'fish'
            ? 'Aproxime-se da água onde o peixe está boiando para capturá-lo.'
            : 'Aproxime-se de onde a ave caiu para recolhê-la.'
        );
        return;
      }
      delete room.miniatures[itemMiniId];
      this.broadcast(room.roomId, {
        type: 'mini:deleted',
        payload: { id: itemMiniId },
      });
      const nextInventory = Array.isArray(collector.inventory)
        ? collector.inventory.map((it: any) => ({ ...it }))
        : [];
      for (const reward of wildlifeLoot.items || []) {
        const qty = Math.max(1, Number(reward.quantity) || 1);
        const idx = nextInventory.findIndex(
          (it: any) => it && it.kind === reward.kind && it.name === reward.name
        );
        if (idx >= 0) {
          nextInventory[idx].quantity = (Number(nextInventory[idx].quantity) || 1) + qty;
        } else {
          nextInventory.push({
            id: `hunt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: reward.name,
            kind: reward.kind || 'misc',
            quantity: qty,
            foodValue: reward.foodValue,
            waterValue: reward.waterValue,
            description: reward.description,
          });
        }
      }
      const prevProgress = (collector.adventureProgress || {}) as Record<string, any>;
      const nextProgress: Record<string, any> = {
        ...prevProgress,
        huntingXp: (Number(prevProgress.huntingXp) || 0) + (Number(wildlifeLoot.huntingXp) || 0),
        ...(wildlifeLoot.fishingXp
          ? { fishingXp: (Number(prevProgress.fishingXp) || 0) + Number(wildlifeLoot.fishingXp) }
          : {}),
      };
      this.broadcastMiniPatch(room, collector, {
        inventory: nextInventory,
        adventureProgress: nextProgress,
        actionAnim: { kind: 'pickup', seq: Date.now() },
      });
      this.schedulePersistToPostgres(room.roomId);
      if (session.ws.readyState === WebSocket.OPEN) {
        session.ws.send(
          JSON.stringify({
            type: 'bow:impact',
            payload: {
              sceneId: itemScene,
              targetName: wildlifeLoot.name || itemMini.name,
              damage: 0,
              surprise: false,
              wildlifeKind: wildlifeLoot.kind,
              lootSummary: wildlifeLoot.lootSummary,
            },
          })
        );
      }
      return;
    }
    delete room.miniatures[itemMiniId];
    this.broadcast(room.roomId, {
      type: 'mini:deleted',
      payload: { id: itemMiniId },
    });
    this.schedulePersistToPostgres(room.roomId);
  }

  // ---- Ataque no combate: declara (arma + alvo) -> rola acerto -> rola dano ----

  private sheetAttacksOf(mini: any): SheetAttackLike[] {
    const list: SheetAttackLike[] = Array.isArray(mini?.sheet?.attacks)
      ? mini.sheet.attacks.filter((a: any) => a && (a.name || a.damage))
      : [];
    return list.length ? list : [{ name: 'Ataque desarmado', bonus: '+2', damage: '1d4+1', range: 1 }];
  }

  /** Pessoa pode agir pelo personagem da vez (dono ou mestre)? */
  private canControlCombatTurn(session: ClientSession, room: RoomEntity): boolean {
    const c = room.combat;
    if (!c?.active || !c.turn) return false;
    if (session.user.role === 'gm') return true;
    return this.ownsCombatant(session, room.miniatures?.[c.turn.miniId]);
  }

  private logCombatRoll(
    room: RoomEntity,
    label: string,
    color: string,
    die: number,
    result: number,
    modifier: number,
    total: number
  ) {
    const roll = {
      id: Math.random().toString(36).substring(2, 9),
      userName: label,
      color,
      die,
      result,
      modifier,
      total,
      timestamp: Date.now(),
    };
    room.recentRolls = [roll, ...(room.recentRolls || [])].slice(0, 50);
    this.broadcast(room.roomId, { type: 'dice:rolled', payload: { roll } });
  }

  private broadcastAttackVisual(room: RoomEntity, attacker: any, target: any) {
    const sceneId = this.combatSceneOf(room, attacker);
    this.broadcast(room.roomId, {
      type: 'attack:triggered',
      payload: {
        sceneId,
        effect: {
          attackName: room.combat?.action?.attackName,
          hit: room.combat?.action?.hit,
          id: `atk-cb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fromX: attacker.x,
          fromZ: attacker.z,
          toX: target.x,
          toZ: target.z,
          color: attacker.color || '#f97316',
          attackerName: attacker.name,
          attackerId: attacker.id,
          targetName: target.name,
          targetId: target.id,
          sceneId,
          timestamp: Date.now(),
        },
      },
    });
  }

  /** Escolhe arma e alvo. Devolve o motivo se não puder. */
  private declareCombatAttack(
    room: RoomEntity,
    attackerId: string,
    targetId: string,
    attackIndex?: number,
    attackName?: string
  ): string | null {
    const c = room.combat;
    if (!c?.active || c.phase !== 'turns' || !c.turn) return 'O combate ainda não começou.';
    if (c.turn.miniId !== attackerId) return 'Só dá para atacar na sua vez.';
    if ((c.turn.attacks || 0) >= 1) return 'Você já atacou neste turno. Passe a vez.';
    if (c.action && c.action.stage !== 'done') return 'Termine o ataque em andamento primeiro.';
    const attacker = room.miniatures?.[attackerId];
    const target = room.miniatures?.[targetId];
    if (!attacker) return 'Personagem não encontrado.';
    if (typeof attacker.hp === 'number' && attacker.hp <= 0) {
      return 'Você está caído: role a salvaguarda contra a morte.';
    }
    if (!target || target.isPropOnly || target.id === attacker.id) return 'Escolha um alvo válido.';
    if (this.combatSceneOf(room, target) !== c.sceneId) return 'O alvo não está neste combate.';
    // Caído (rolando salvaguarda ou estabilizado) ainda pode apanhar: cada
    // golpe tira uma salvaguarda. Só quem não tem salvaguarda (morto) não.
    if (typeof target.hp === 'number' && target.hp <= 0 && (!target.deathSaves || target.deathSaves.dead)) {
      return `${target.name} já está fora de combate.`;
    }

    const attacks = this.sheetAttacksOf(attacker);
    let idx = typeof attackIndex === 'number' && attacks[attackIndex] ? attackIndex : -1;
    if (idx < 0 && attackName) idx = attacks.findIndex((a) => a.name === attackName);
    if (idx < 0) idx = 0;
    const atk = attacks[idx];
    const range = attackRangeCells(atk);
    // Criaturas grandes ocupam mais casas: desconta o "raio" delas.
    const sizeSlack = Math.floor(((Number(target.footprint) || 1) + (Number(attacker.footprint) || 1) - 2) / 2);
    const distance = Math.max(0, gridSteps(attacker, target) - sizeSlack);
    if (distance > range) {
      return `Fora de alcance: ${atk.name || 'o ataque'} alcança ${range} casa${range > 1 ? 's' : ''} e ${target.name} está a ${distance}.`;
    }
    const needsHit = attackNeedsHit(atk);
    const ac = Number(target.sheet?.ac);
    c.action = {
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      attackerId,
      attackerName: attacker.name,
      targetId,
      targetName: target.name,
      attackIndex: idx,
      attackName: atk.name || 'Ataque',
      bonus: parseBonus(atk.bonus),
      damage: String(atk.damage || '1d4'),
      needsHit,
      targetAc: Number.isFinite(ac) && ac > 0 ? ac : 10,
      stage: needsHit ? 'hit' : 'damage',
      at: Date.now(),
    };
    this.noteCombatEnemy(room, attackerId, targetId);
    console.log(`[Combate] ${attacker.name} vai usar ${c.action.attackName} em ${target.name}`);
    this.broadcastCombat(room);
    return null;
  }

  /** Tabuleiro de um mapa (para achar caminho), igual ao que a IA usa. */
  private combatBoardOf(room: RoomEntity, sceneId: string): RoomState {
    const scenes = this.getEffectiveScenes(room);
    const scene: any = scenes[sceneId];
    const miniatures: Record<string, MiniatureData> = {};
    for (const m of Object.values(room.miniatures || {}) as any[]) {
      if (m?.id && this.combatSceneOf(room, m) === sceneId) miniatures[m.id] = m;
    }
    return {
      cols: Math.max(4, Math.min(32, scene?.cols || room.cols || 20)),
      rows: Math.max(4, Math.min(32, scene?.rows || room.rows || 20)),
      tiles: scene?.tiles || room.tiles || {},
      environment: scene?.environment || (room as RoomEntity & { environment?: string }).environment,
      annotations: scene?.annotations || room.annotations || {},
      miniatures,
      scenes,
    };
  }

  private attackDistance(attacker: any, at: { x: number; z: number }, target: any): number {
    const sizeSlack = Math.floor(((Number(target.footprint) || 1) + (Number(attacker.footprint) || 1) - 2) / 2);
    return Math.max(0, gridSteps(at, target) - sizeSlack);
  }

  /**
   * Ataque escolhido: se o alvo está longe, o personagem corre até ele
   * (dentro do deslocamento que sobra no turno) e só então ataca.
   */
  private approachAndDeclare(
    room: RoomEntity,
    session: ClientSession,
    attackerId: string,
    targetId: string,
    attackIndex?: number,
    attackName?: string
  ) {
    const c = room.combat;
    const attacker = room.miniatures?.[attackerId];
    const target = room.miniatures?.[targetId];
    const fail = (message: string) => {
      console.log(`[Combate] ataque recusado (${attacker?.name || attackerId} -> ${target?.name || targetId}): ${message}`);
      this.sendError(session, message);
    };
    if (c?.turn?.approaching) return fail('Espere o personagem chegar no alvo.');
    if (!c?.active || c.phase !== 'turns' || !c.turn || !attacker || !target || target.isPropOnly) {
      const error = this.declareCombatAttack(room, attackerId, targetId, attackIndex, attackName);
      if (error) fail(error);
      return;
    }
    const attacks = this.sheetAttacksOf(attacker);
    let idx = typeof attackIndex === 'number' && attacks[attackIndex] ? attackIndex : -1;
    if (idx < 0 && attackName) idx = attacks.findIndex((a) => a.name === attackName);
    if (idx < 0) idx = 0;
    const range = attackRangeCells(attacks[idx]);
    if (
      this.attackDistance(attacker, attacker, target) <= range ||
      c.turn.miniId !== attackerId ||
      (c.turn.attacks || 0) >= 1 ||
      (c.action && c.action.stage !== 'done')
    ) {
      const error = this.declareCombatAttack(room, attackerId, targetId, idx);
      if (error) fail(error);
      return;
    }

    // Longe: procura o caminho mais curto até ficar no alcance.
    const turn = c.turn;
    const used = gridSteps(turn, attacker);
    const left = Math.max(0, turn.moveMax - used);
    const board = this.combatBoardOf(room, c.sceneId);
    const start = { x: Math.round(attacker.x), z: Math.round(attacker.z) };
    const key = (p: { x: number; z: number }) => `${p.x},${p.z}`;
    const parents = new Map<string, { x: number; z: number } | null>([[key(start), null]]);
    let frontier = [start];
    let goal: { x: number; z: number } | null = null;
    for (let depth = 0; depth < left && !goal; depth += 1) {
      const next: { x: number; z: number }[] = [];
      for (const cell of frontier) {
        for (let dx = -1; dx <= 1 && !goal; dx += 1) {
          for (let dz = -1; dz <= 1 && !goal; dz += 1) {
            if (!dx && !dz) continue;
            const n = { x: cell.x + dx, z: cell.z + dz };
            if (parents.has(key(n))) continue;
            if (gridSteps(turn, n) > turn.moveMax) continue;
            if (!canMiniOccupy(board, attacker, n.x, n.z)) continue;
            parents.set(key(n), cell);
            if (this.attackDistance(attacker, n, target) <= range) goal = n;
            else next.push(n);
          }
        }
        if (goal) break;
      }
      frontier = next;
      if (!frontier.length) break;
    }
    if (!goal) {
      return fail(
        `${target.name} está longe demais: ${attacks[idx].name || 'o ataque'} alcança ${range} casa${range > 1 ? 's' : ''} e você só pode andar mais ${left} neste turno.`
      );
    }
    const path: { x: number; z: number }[] = [];
    for (let p: { x: number; z: number } | null = goal; p && key(p) !== key(start); p = parents.get(key(p)) || null) {
      path.unshift(p);
    }

    console.log(`[Combate] ${attacker.name} corre ${path.length} casa(s) até ${target.name} para atacar`);
    turn.approaching = true;
    const turnKey = c.turnKey;
    const STEP_MS = 230;
    path.forEach((cell, i) => {
      setTimeout(() => {
        const mini = room.miniatures?.[attackerId];
        if (!mini || room.combat?.turnKey !== turnKey) return;
        const rotationY = Math.atan2(cell.x - mini.x, cell.z - mini.z);
        mini.x = cell.x;
        mini.z = cell.z;
        mini.rotationY = rotationY;
        this.broadcast(room.roomId, {
          type: 'mini:moved',
          payload: { id: mini.id, x: cell.x, z: cell.z, rotationY, sceneId: mini.sceneId },
        });
      }, i * STEP_MS);
    });
    setTimeout(() => {
      const cur = room.combat;
      if (cur?.turn && cur.turnKey === turnKey) cur.turn.approaching = false;
      if (!cur || cur.turnKey !== turnKey) return;
      const mini = room.miniatures?.[attackerId];
      const tgt = room.miniatures?.[targetId];
      if (mini && tgt) {
        mini.rotationY = Math.atan2(tgt.x - mini.x, tgt.z - mini.z);
        this.broadcast(room.roomId, {
          type: 'mini:moved',
          payload: { id: mini.id, x: mini.x, z: mini.z, rotationY: mini.rotationY, sceneId: mini.sceneId },
        });
      }
      this.schedulePersistToPostgres(room.roomId);
      const error = this.declareCombatAttack(room, attackerId, targetId, idx);
      if (error) fail(error);
    }, path.length * STEP_MS + 150);
  }

  // ---- 0 PV: salvaguarda contra a morte (D&D 5e) ----

  /** Jogador com 0 PV, ainda rolando salvaguardas (não estabilizado). */
  private isDying(mini: any): boolean {
    return Boolean(
      mini && typeof mini.hp === 'number' && mini.hp <= 0 && mini.deathSaves && !mini.deathSaves.stable
    );
  }

  /** Pode ter a vez: vivo no mapa do combate, ou caído rolando salvaguarda. */
  private canTakeCombatTurn(room: RoomEntity, mini: any): boolean {
    const c = room.combat;
    if (!mini || !c || this.combatSceneOf(room, mini) !== c.sceneId) return false;
    if (typeof mini.hp !== 'number' || mini.hp > 0) return true;
    return this.isDying(mini);
  }

  private broadcastMiniPatch(room: RoomEntity, mini: any, patch: Record<string, unknown>) {
    Object.assign(mini, patch);
    this.broadcast(room.roomId, { type: 'mini:updated', payload: { id: mini.id, patch, mini } });
    this.schedulePersistToPostgres(room.roomId);
  }

  /**
   * Chegou a 0 PV. Jogador cai e passa a rolar salvaguardas (a não ser que o
   * dano que sobrou seja >= PV máximo: morte na hora). NPC e monstro morrem.
   */
  private dropToZero(room: RoomEntity, target: any, overflow: number): 'dying' | 'dead' {
    const maxHp = Number(target.maxHp) || 0;
    if (isHumanPlayerMini(target) && !(maxHp > 0 && overflow >= maxHp)) {
      this.broadcastMiniPatch(room, target, {
        deathSaves: { successes: 0, failures: 0, stable: false },
        pose: 'lying',
        restingOnId: null,
        restingSlot: null,
      });
      console.log(`[Combate] ${target.name} caiu com 0 PV: vai rolar salvaguarda contra a morte`);
      return 'dying';
    }
    this.killCombatant(room, target, isHumanPlayerMini(target) ? 'dano massivo' : '0 PV');
    return 'dead';
  }

  /** Apanhou caído: 1 falha (2 se crítico). */
  private hitWhileDying(room: RoomEntity, target: any, crit: boolean): 'dying' | 'dead' {
    if (!isHumanPlayerMini(target)) {
      this.killCombatant(room, target, '0 PV');
      return 'dead';
    }
    const ds = { successes: 0, failures: 0, stable: false, ...(target.deathSaves || {}) };
    // Estabilizado que apanha volta a rolar salvaguardas.
    ds.stable = false;
    ds.failures = Math.min(3, ds.failures + (crit ? 2 : 1));
    this.broadcastMiniPatch(room, target, { deathSaves: ds });
    if (ds.failures >= 3) {
      this.killCombatant(room, target, '3 falhas');
      return 'dead';
    }
    return 'dying';
  }

  /** Morreu: some do tabuleiro (depois de um instante, para ver o golpe). */
  private killCombatant(room: RoomEntity, mini: any, reason: string, delayMs = 3400) {
    const id = mini.id;
    const name = mini.name;
    const isMonster = Boolean(
      mini.sheet?.isMonster ||
      room.combat?.entries?.some((entry: any) => (entry.miniId || entry.id) === id && entry.isMonster)
    );
    const remainsForMs = isMonster ? Math.max(delayMs, 45000) : delayMs;
    console.log(`[Combate] ${name} morreu (${reason})`);
    // `dead` faz a miniatura ir apagando na tela até sumir.
    this.broadcastMiniPatch(room, mini, {
      dead: true,
      ...(mini.deathSaves ? { deathSaves: { ...mini.deathSaves, dead: true } } : {}),
    });
    const c = room.combat;
    if (c?.active) {
      c.deathEvent = { id: `death-${Date.now()}`, miniId: id, name, kind: 'dead', at: Date.now() };
      this.broadcastCombat(room);
    }
    setTimeout(() => {
      const current = room.miniatures?.[id];
      if (!current || (typeof current.hp === 'number' && current.hp > 0)) return; // foi curado a tempo
      delete room.miniatures[id];
      this.broadcast(room.roomId, { type: 'mini:deleted', payload: { id } });
      this.removeCombatEntry(room, id);
      this.schedulePersistToPostgres(room.roomId);
    }, remainsForMs);
  }

  private removeCombatEntry(room: RoomEntity, miniId: string) {
    const c = room.combat;
    if (!c?.entries) return;
    const idx = c.entries.findIndex((e: any) => (e.miniId || e.id) === miniId);
    if (idx < 0) return;
    const wasTurn = c.phase === 'turns' && c.turn?.miniId === miniId;
    c.fallenSides = c.fallenSides || {};
    c.fallenSides[miniId] = c.entries[idx].isMonster ? 'monster' : c.entries[idx].side || 'npc';
    c.entries.splice(idx, 1);
    if (!c.entries.length) {
      room.combat = null;
      this.combatEndedAt.set(room.roomId, Date.now());
      this.getNpcAi(room.roomId).setCombat(null);
      this.broadcast(room.roomId, { type: 'combat:updated', payload: { combat: null } });
      return;
    }
    if (idx < c.turnIndex) c.turnIndex -= 1;
    // Sobrou só um lado: o combate acaba (um instante depois, para dar tempo
    // de ver o último golpe e a morte).
    const summary = this.combatOverSummary(room);
    if (summary) {
      const combatRef = c;
      setTimeout(() => {
        if (room.combat !== combatRef) return;
        this.finishCombat(room, summary);
      }, 2500);
    }
    if (wasTurn) {
      // A lista andou: turnIndex já aponta para o próximo.
      if (c.turnIndex >= c.entries.length) {
        c.turnIndex = 0;
        c.round = (c.round || 1) + 1;
      }
      this.beginCombatTurn(room, 1);
    } else if (c.turnIndex >= c.entries.length) {
      c.turnIndex = 0;
    }
    this.broadcastCombat(room);
  }

  /** Lado de quem está no combate: monstros, jogadores ou NPCs. */
  private combatSide(mini: any, entry?: any): 'monster' | 'player' | 'npc' {
    if (mini?.sheet?.isMonster || entry?.isMonster) return 'monster';
    return mini && isHumanPlayerMini(mini) ? 'player' : 'npc';
  }

  /**
   * O combate acabou? Continua se ainda há, de pé, gente de lados que estão
   * brigando (monstro contra não-monstro, ou lados que já se atacaram).
   * Devolve o texto do fim, ou null se a luta continua.
   */
  private combatOverSummary(room: RoomEntity): string | null {
    const c = room.combat;
    if (!c?.active || !c.entries?.length) return null;
    const standing = c.entries
      .map((e: any) => ({ e, m: room.miniatures?.[e.miniId || e.id] }))
      .filter(
        ({ m }: any) => m && !m.dead && (typeof m.hp !== 'number' || m.hp > 0 || this.isDying(m))
      );
    // Continua se houver monstros e não-monstros de pé, OU se dois combatentes
    // que ainda estão de pé forem inimigos diretos um do outro.
    const standingIds = new Set(standing.map(({ m }: any) => m.id));
    const hasStandingMonster = standing.some(({ m, e }: any) => this.combatSide(m, e) === 'monster');
    const hasStandingNonMonster = standing.some(({ m, e }: any) => this.combatSide(m, e) !== 'monster');
    if (hasStandingMonster && hasStandingNonMonster) return null;

    for (const [victimId, attackers] of Object.entries(c.enemiesOf || {}) as [string, string[]][]) {
      if (standingIds.has(victimId) && attackers.some((a) => a !== victimId && standingIds.has(a))) {
        if (standing.length > 1) return null;
      }
    }
    const names = standing.map(({ m }: any) => m.name);
    return names.length
      ? `Fim do combate! De pé: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`
      : 'Fim do combate! Ninguém ficou de pé.';
  }

  private finishCombat(room: RoomEntity, summary: string) {
    if (!room.combat) return;
    console.log(`[Combate] terminou: ${summary}`);
    room.combat = null;
    this.combatEndedAt.set(room.roomId, Date.now());
    this.getNpcAi(room.roomId).setCombat(null);
    this.broadcast(room.roomId, { type: 'combat:updated', payload: { combat: null } });
    this.broadcast(room.roomId, { type: 'combat:finished', payload: { text: summary } });
    this.schedulePersistToPostgres(room.roomId);
  }

  /** Salvaguarda contra a morte: d20, 10+ sucesso; 1 = 2 falhas; 20 = volta com 1 PV. */
  private rollDeathSave(room: RoomEntity): string | null {
    const c = room.combat;
    if (!c?.active || c.phase !== 'turns' || !c.turn) return 'O combate não está nos turnos.';
    const mini = room.miniatures?.[c.turn.miniId];
    if (!this.isDying(mini)) return 'Quem está na vez não precisa rolar salvaguarda.';
    if (c.turn.deathSaveRolled) return 'A salvaguarda deste turno já foi rolada.';
    const d20 = rollD20();
    const ds = { successes: 0, failures: 0, stable: false, ...(mini.deathSaves || {}) };
    let outcome: 'success' | 'failure' | 'stable' | 'dead' | 'revived';
    if (d20 === 20) {
      outcome = 'revived';
    } else if (d20 === 1) {
      ds.failures = Math.min(3, ds.failures + 2);
      outcome = ds.failures >= 3 ? 'dead' : 'failure';
    } else if (d20 >= 10) {
      ds.successes = Math.min(3, ds.successes + 1);
      outcome = ds.successes >= 3 ? 'stable' : 'success';
    } else {
      ds.failures = Math.min(3, ds.failures + 1);
      outcome = ds.failures >= 3 ? 'dead' : 'failure';
    }
    c.turn.deathSaveRolled = true;
    this.logCombatRoll(room, `${mini.name} · Salvaguarda contra a Morte`, mini.color || '#a78bfa', 20, d20, 0, d20);
    c.deathEvent = {
      id: `ds-${Date.now()}`,
      miniId: mini.id,
      name: mini.name,
      kind: outcome,
      roll: d20,
      successes: ds.successes,
      failures: ds.failures,
      at: Date.now(),
    };
    console.log(`[Combate] ${mini.name} salvaguarda contra a morte: ${d20} -> ${outcome} (${ds.successes}✓ ${ds.failures}✗)`);

    if (outcome === 'revived') {
      // 20 natural: recupera 1 PV, levanta e pode agir neste turno.
      this.broadcastMiniPatch(room, mini, { hp: 1, deathSaves: null, pose: 'standing' });
      this.broadcastCombat(room);
      return null;
    }
    if (outcome === 'stable') ds.stable = true;
    this.broadcastMiniPatch(room, mini, { deathSaves: ds });
    if (outcome === 'dead') {
      this.killCombatant(room, mini, '3 falhas');
      this.broadcastCombat(room);
      return null;
    }
    this.broadcastCombat(room);
    // Caído não faz mais nada: passa a vez sozinho depois de mostrar o dado.
    const turnKey = c.turnKey;
    setTimeout(() => {
      if (room.combat?.active && room.combat.turnKey === turnKey) this.advanceCombatTurn(room, 1);
    }, 2200);
    return null;
  }

  /** Rola d20 + bônus contra a CA do alvo. */
  private rollCombatHit(room: RoomEntity, showVisual = true): string | null {
    const c = room.combat;
    const a = c?.action;
    if (!a || a.stage !== 'hit') return 'Nenhum ataque esperando a rolagem de acerto.';
    const attacker = room.miniatures?.[a.attackerId];
    const target = room.miniatures?.[a.targetId];
    if (!attacker || !target) {
      c.action = null;
      this.broadcastCombat(room);
      return 'O alvo não está mais aqui.';
    }
    const d20 = rollD20();
    const total = d20 + (a.bonus || 0);
    const crit = d20 === 20;
    const fumble = d20 === 1;
    const hit = crit || (!fumble && total >= a.targetAc);
    a.hitRoll = d20;
    a.hitTotal = total;
    a.crit = crit;
    a.fumble = fumble;
    a.hit = hit;
    a.stage = hit ? 'damage' : 'done';
    a.at = Date.now();
    this.logCombatRoll(
      room,
      `${attacker.name} · ${a.attackName} · Acerto (CA ${a.targetAc})`,
      attacker.color || '#f59e0b',
      20,
      d20,
      a.bonus || 0,
      total
    );
    if (showVisual) this.broadcastAttackVisual(room, attacker, target);
    console.log(
      `[Combate] ${attacker.name} rolou ${d20}+${a.bonus} = ${total} vs CA ${a.targetAc}: ${hit ? (crit ? 'CRÍTICO' : 'acertou') : 'errou'}`
    );
    if (!hit && c.turn) c.turn.attacks = (c.turn.attacks || 0) + 1;
    this.broadcastCombat(room);
    return null;
  }

  /** Rola o dano (crítico dobra os dados) e tira dos PV do alvo. */
  private rollCombatDamage(room: RoomEntity, showVisual = true): string | null {
    const c = room.combat;
    const a = c?.action;
    if (!a || a.stage !== 'damage') return 'Nenhum ataque esperando a rolagem de dano.';
    const attacker = room.miniatures?.[a.attackerId];
    const target = room.miniatures?.[a.targetId];
    if (!attacker || !target) {
      c.action = null;
      this.broadcastCombat(room);
      return 'O alvo não está mais aqui.';
    }
    const dice = parseDice(a.damage) || { count: 1, die: 4, modifier: 0, notation: '1d4' };
    const count = a.crit ? dice.count * 2 : dice.count;
    const rolls: number[] = [];
    for (let i = 0; i < count; i += 1) rolls.push(rollDie(dice.die));
    const sum = rolls.reduce((acc, v) => acc + v, 0);
    const total = Math.max(1, sum + dice.modifier);
    a.damageRolls = rolls;
    a.damageTotal = total;
    a.stage = 'done';
    a.at = Date.now();

    if (typeof target.hp === 'number' || typeof target.maxHp === 'number') {
      const before = typeof target.hp === 'number' ? target.hp : Number(target.maxHp) || 0;
      const hp = Math.max(0, before - total);
      target.hp = hp;
      this.broadcast(room.roomId, {
        type: 'mini:updated',
        payload: { id: target.id, patch: { hp }, mini: target },
      });
      a.targetHp = hp;
      a.targetMaxHp = target.maxHp;
      a.downed = hp <= 0;
      if (before <= 0) {
        // Já estava caído: cada golpe é uma falha na salvaguarda (crítico = 2).
        a.hitWhileDown = true;
        a.deathFailsAdded = a.crit ? 2 : 1;
        a.deathOutcome = this.hitWhileDying(room, target, Boolean(a.crit));
        a.deathFailures = Number(target.deathSaves?.failures) || 3;
      } else if (hp <= 0) {
        a.deathOutcome = this.dropToZero(room, target, total - before);
      }
    }
    this.logCombatRoll(
      room,
      `${attacker.name} · ${a.attackName} · Dano${a.crit ? ' CRÍTICO' : ''}`,
      attacker.color || '#f97316',
      dice.die,
      sum,
      dice.modifier,
      total
    );
    if (showVisual && !a.needsHit) this.broadcastAttackVisual(room, attacker, target);
    console.log(
      `[Combate] ${attacker.name} causou ${total} de dano em ${target.name}${a.downed ? ' (caiu!)' : ''}`
    );
    if (c.turn) c.turn.attacks = (c.turn.attacks || 0) + 1;
    this.broadcastCombat(room);
    return null;
  }

  /** NPC da IA atacou na vez dele: resolve sozinho com a melhor arma que alcança. */
  private autoCombatAttack(room: RoomEntity, attackerId: string, targetId?: string) {
    const c = room.combat;
    if (!c?.active || c.phase !== 'turns' || c.turn?.miniId !== attackerId || !targetId) return;
    const attacker = room.miniatures?.[attackerId];
    const target = room.miniatures?.[targetId];
    if (!attacker || !target) return;
    const attacks = this.sheetAttacksOf(attacker);
    const distance = gridSteps(attacker, target);
    let idx = attacks.findIndex((a) => attackRangeCells(a) >= distance);
    if (idx < 0) idx = 0;
    const error = this.declareCombatAttack(room, attackerId, targetId, idx);
    if (error) {
      console.log(`[Combate] ${attacker.name} não conseguiu atacar: ${error}`);
      return;
    }
    if (c.action?.stage === 'hit') this.rollCombatHit(room, false);
    if (c.action?.stage === 'damage') this.rollCombatDamage(room, false);
    return c.action;
  }

  private rememberBattle(roomId: string, event: Omit<BattleMemoryEvent, 'at'>) {
    const now = Date.now();
    const recent = (this.battleMemory.get(roomId) || []).filter((item) => now - item.at < 30 * 60 * 1000);
    recent.push({ ...event, at: now });
    this.battleMemory.set(roomId, recent.slice(-40));
  }

  private recentBattles(roomId: string, sceneId: string, npcId: string, playerId: string) {
    const now = Date.now();
    return (this.battleMemory.get(roomId) || [])
      .filter(
        (event) =>
          now - event.at < 30 * 60 * 1000 &&
          (event.sceneId === sceneId ||
            event.attackerId === npcId ||
            event.targetId === npcId ||
            event.attackerId === playerId ||
            event.targetId === playerId)
      )
      .slice(-8);
  }

  private mapKnowledge(room: RoomEntity, mini: MiniatureData, currentSceneId: string): string {
    const scenes = this.getEffectiveScenes(room);
    const sceneDescriptions = Object.entries(scenes).map(([id, scene]) => {
      const name = String(scene.name || id);
      const cols = Math.max(1, Number(scene.cols ?? room.cols) || 1);
      const rows = Math.max(1, Number(scene.rows ?? room.rows) || 1);
      const portals = Object.values(scene.annotations || {}).filter((annotation) => annotation.kind === 'portal');
      const destinations = portals
        .map((portal) =>
          portal.targetMap === '__RETURN__'
            ? 'caminho de volta'
            : String(scenes[String(portal.targetMap)]?.name || portal.targetMap || 'destino desconhecido')
        )
        .filter(Boolean);
      return `${id === currentSceneId ? 'ATUAL: ' : ''}${name}: ${cols}×${rows} casas${destinations.length ? `; saídas para ${destinations.join(', ')}` : '; sem saída conhecida'}`;
    });
    const current = scenes[currentSceneId];
    const cols = Math.max(1, Number(current?.cols ?? room.cols) || 1);
    const rows = Math.max(1, Number(current?.rows ?? room.rows) || 1);
    const edgeDistance = Math.max(0, Math.min(mini.x, mini.z, cols - mini.x, rows - mini.z));
    return `${sceneDescriptions.join('\n')}\nPosição atual: (${mini.x.toFixed(1)}, ${mini.z.toFixed(1)}), a cerca de ${edgeDistance.toFixed(1)} casas da borda mais próxima. Distâncias são medidas em casas do tabuleiro.`;
  }

  private fearAssessment(
    room: RoomEntity,
    npc: MiniatureData,
    player: MiniatureData,
    sceneId: string,
    battles: BattleMemoryEvent[]
  ): { afraid: boolean; text: string } {
    const description = `${npc.name || ''} ${npc.aiDescription || ''}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const reasons: string[] = [];
    let danger = 0;
    const npcHp = Number(npc.hp ?? npc.maxHp ?? 0);
    const npcMaxHp = Number(npc.maxHp) || 0;
    const playerMaxHp = Number(player.maxHp) || 0;
    const npcScale = Number(npc.scaleMultiplier || 1) * Math.max(1, Number(npc.footprint) || 1);
    const playerScale = Number(player.scaleMultiplier || 1) * Math.max(1, Number(player.footprint) || 1);
    const attackedByPlayer = battles.some(
      (event) => event.attackerId === player.id && event.targetId === npc.id
    );
    if (profileOf(npc).cowardly || /\b(covard|medros|assustadic|cautelos)\b/.test(description)) {
      danger += 2;
      reasons.push('sua personalidade é medrosa ou cautelosa');
    }
    if (/\b(corajos|destemid|valent|sem medo|brav[ao])\b/.test(description)) danger -= 2;
    if (npcMaxHp > 0 && npcHp / npcMaxHp <= 0.5) {
      danger += 2;
      reasons.push('está ferido');
    }
    if (playerScale >= npcScale * 1.4) {
      danger += 2;
      reasons.push('o aventureiro é fisicamente muito maior');
    }
    if (npcMaxHp > 0 && playerMaxHp >= npcMaxHp * 1.5) {
      danger += 1;
      reasons.push('o aventureiro parece mais resistente');
    }
    if (this.isThreateningMini(player, npc)) {
      danger += 2;
      reasons.push('armas, armadura ou aparência são ameaçadoras');
    }
    if (attackedByPlayer) {
      danger += 3;
      reasons.push('lembra que este aventureiro já o atacou');
    }
    const nearbyAllies = Object.values(room.miniatures || {}).filter((other: any) =>
      other.id !== npc.id &&
      other.aiControlled &&
      !other.isPropOnly &&
      this.sceneOfMini(room, other as MiniatureData).id === sceneId &&
      Math.hypot(Number(other.x) - npc.x, Number(other.z) - npc.z) <= 6
    ).length;
    if (nearbyAllies === 0) {
      danger += 1;
      reasons.push('está sem aliados próximos');
    } else {
      danger -= Math.min(2, nearbyAllies);
    }
    const afraid = danger >= 3;
    return {
      afraid,
      text: afraid
        ? `Sente perigo real (${reasons.join('; ')}). Pode hesitar, recuar verbalmente ou tentar evitar luta, sem inventar fuga que não ocorreu.`
        : `Avalia o risco, mas mantém o controle. ${nearbyAllies > 0 ? `Tem ${nearbyAllies} aliado(s) por perto.` : 'Está sozinho.'}`,
    };
  }

  /**
   * Move os personagens com IA ativa. Roda no servidor, entao funciona com
   * qualquer pessoa conectada (Mestre ou so jogadores).
   */
  private tickNpcAi() {
    for (const [roomId, clients] of this.roomClients.entries()) {
      if (!clients || clients.size === 0) {
        this.npcAi.delete(roomId);
        continue;
      }
      const room = this.liveRooms.get(roomId);
      if (!room) continue;
      const miniatures = room.miniatures || {};
      if (!Object.values(miniatures).some((m: any) => m?.aiControlled)) continue;

      const scenes = this.getEffectiveScenes(room);
      const state: RoomState = {
        cols: room.cols,
        rows: room.rows,
        tiles: room.tiles || {},
        annotations: room.annotations || {},
        miniatures,
        scenes,
      };

      const controller = this.getNpcAi(roomId);
      // No modo hybrid/nlp os NPCs já têm vida social autônoma localmente (0ms),
      // mesmo quando o Mestre cria a mesa do zero sem chave de LLM configurada.
      controller.setThinking(Boolean(this.pickSponsor(roomId)) || this.npcDialogue.canThinkLocally());
      // Combate por turnos: a IA só age na vez dela.
      controller.setCombat(this.npcCombatInfo(room));
      let moves: ReturnType<NpcAiController['tick']>;
      try {
        moves = controller.tick(state, scenes, canMiniOccupy);
      } catch (err) {
        console.error(`IA dos NPCs falhou na mesa '${roomId}':`, err);
        continue;
      }

      // Ataques da IA (so em grupo): mesmo efeito visual do ataque de jogador.
      const thinkers = controller.drainThinkRequests();
      if (thinkers.length) {
        const queue = this.thinkQueue.get(roomId) || [];
        for (const npcId of thinkers) if (!queue.includes(npcId)) queue.push(npcId);
        this.thinkQueue.set(roomId, queue);
      }
      this.pumpThinking(roomId, room, controller);

      // NPC terminou a vez dele: passa para o próximo da iniciativa.
      for (const turnKey of controller.drainFinishedTurns()) {
        if (room.combat?.active && room.combat.turnKey === turnKey) {
          this.advanceCombatTurn(room, 1);
        }
      }
      // Quem estava na vez morreu ou sumiu do mapa: pula.
      const turnNow = room.combat?.active && room.combat.phase === 'turns' ? room.combat.turn : null;
      if (turnNow) {
        const activeMini = room.miniatures?.[turnNow.miniId];
        if (!this.canTakeCombatTurn(room, activeMini) && !turnNow.approaching) {
          this.advanceCombatTurn(room, 1);
        }
      }

      // NPC com raiva decidiu brigar: começa o combate por turnos.
      for (const req of controller.drainCombatRequests()) {
        const npc = room.miniatures?.[req.npcId];
        if (this.startCombatFromFight(room, req.npcId, req.targetId, true)) {
          console.log(`[Combate] ${npc?.name || req.npcId} ficou com raiva e começou um combate`);
        }
      }

      for (const atk of controller.drainAttacks()) {
        // NPC atacou fora do combate (perseguição): vira combate por turnos.
        if (!room.combat?.active) this.startCombatFromFight(room, atk.attackerId, atk.targetId, true);
        this.noteCombatEnemy(room, atk.attackerId, atk.targetId);
        // Na vez dele no combate: rola acerto e dano de verdade.
        const resolvedAttack = this.autoCombatAttack(room, atk.attackerId, atk.targetId);
        this.rememberBattle(roomId, {
          sceneId: atk.sceneId,
          attackerId: atk.attackerId,
          attackerName: atk.attackerName,
          targetId: atk.targetId,
          targetName: atk.targetName,
        });
        this.broadcast(roomId, {
          type: 'attack:triggered',
          payload: {
            sceneId: atk.sceneId,
            effect: {
              attackName: resolvedAttack?.attackName,
              hit: resolvedAttack?.hit,
              id: `atk-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              fromX: atk.fromX,
              fromZ: atk.fromZ,
              toX: atk.toX,
              toZ: atk.toZ,
              color: atk.color || '#dc2626',
              attackerName: atk.attackerName,
              attackerId: atk.attackerId,
              targetName: atk.targetName,
              targetId: atk.targetId,
              sceneId: atk.sceneId,
              timestamp: Date.now(),
            },
          },
        });
      }

      // Falas da IA: balao em cima do personagem para quem estiver no mapa.
      for (const line of controller.drainSpeech()) {
        this.deliverAmbientSpeech(roomId, room, line);
      }

      // Laços de confiança gerados ao pescar, minerar ou descansar juntos.
      for (const bond of controller.drainCoopBonds()) {
        const actorMini = miniatures[bond.npcId];
        const partnerMini = miniatures[bond.partnerId];
        if (!actorMini || !partnerMini) continue;
        const reason =
          bond.activity === 'fish'
            ? 'Pescou junto na margem'
            : bond.activity === 'mine'
              ? 'Minerou junto na pedreira'
              : 'Descansou junto em segurança';
        this.adjustRelationship(
          room,
          actorMini,
          partnerMini,
          { dTrust: 5, dRespect: 2, dFear: -3, reason },
          { minGapMs: 45000 }
        );
        if (!isHumanPlayerMini(partnerMini)) {
          this.adjustRelationship(
            room,
            partnerMini,
            actorMini,
            { dTrust: 5, dRespect: 2, dFear: -3, reason },
            { minGapMs: 45000 }
          );
        }
      }

      if (moves.length === 0) continue;

      for (const mv of moves) {
        const mini = miniatures[mv.id];
        if (!mini) continue;
        const movedOrTurned =
          mini.x !== mv.x ||
          mini.z !== mv.z ||
          mini.rotationY !== mv.rotationY ||
          mini.sceneId !== mv.sceneId;
        mini.x = mv.x;
        mini.z = mv.z;
        mini.rotationY = mv.rotationY;
        mini.sceneId = mv.sceneId;
        if (mv.pose) {
          mini.pose = mv.pose;
          mini.restingOnId = mv.restingOnId ?? null;
          mini.restingSlot = mv.restingSlot ?? null;
        }
        if (mv.heldDrink !== undefined) {
          mini.heldDrink = mv.heldDrink;
        }
        if (mv.actionAnim !== undefined) {
          mini.actionAnim = mv.actionAnim;
        }
        if (mv.activityPose !== undefined) {
          mini.activityPose = mv.activityPose;
        }
        if (mv.activityTarget !== undefined) {
          mini.activityTarget = mv.activityTarget;
        }
        if (mv.activityPhase !== undefined) {
          mini.activityPhase = mv.activityPhase;
        }
        if (mv.activityPhaseStartedAt !== undefined) {
          mini.activityPhaseStartedAt = mv.activityPhaseStartedAt;
        }
        if (movedOrTurned) {
          this.broadcast(roomId, {
            type: 'mini:moved',
            payload: { id: mv.id, x: mv.x, z: mv.z, rotationY: mv.rotationY, sceneId: mv.sceneId },
          });
        }
        if (
          mv.pose ||
          mv.heldDrink !== undefined ||
          mv.actionAnim !== undefined ||
          mv.activityPose !== undefined ||
          mv.activityPhase !== undefined
        ) {
          this.broadcast(roomId, {
            type: 'mini:updated',
            payload: { id: mv.id, mini },
          });
        }
      }
      // Coalesce movimentos autônomos de IA para gravar no máximo a cada 5s,
      // sem travar o pool de conexões nem empilhar locks no PostgreSQL.
      this.schedulePersistToPostgres(roomId, 5000);
    }
  }

  private schedulePersistToPostgres(roomId: string, delayMs = 800) {
    if (this.persistInFlight.has(roomId)) {
      this.persistDirty.add(roomId);
      return;
    }

    const now = Date.now();
    const desiredDueAt = now + delayMs;
    const existing = this.saveTimers.get(roomId);
    // Se já existe um salvamento agendado para antes ou no mesmo prazo, mantém.
    if (existing && existing.dueAt <= desiredDueAt) {
      return;
    }
    if (existing) clearTimeout(existing.timer);

    const timer = setTimeout(() => {
      this.saveTimers.delete(roomId);
      void this.flushRoomPersistence(roomId);
    }, delayMs);

    this.saveTimers.set(roomId, { timer, dueAt: desiredDueAt });
  }

  private async flushRoomPersistence(roomId: string) {
    if (this.persistInFlight.has(roomId)) {
      this.persistDirty.add(roomId);
      return;
    }
    const room = this.liveRooms.get(roomId);
    if (!room) return;

    this.persistInFlight.add(roomId);
    try {
      await this.roomRepository.createOrUpdate({
        roomId: room.roomId,
        title: room.title,
        presetName: room.presetName,
        cols: room.cols,
        rows: room.rows,
        tiles: room.tiles,
        miniatures: room.miniatures,
        annotations: room.annotations,
        scenes: room.scenes,
        activeSceneId: room.activeSceneId,
        rulers: room.rulers,
        music: room.music,
        recentRolls: room.recentRolls,
        combat: room.combat,
      });
    } catch (err) {
      console.error(`Falha ao salvar mesa '${roomId}' no PostgreSQL:`, err);
    } finally {
      this.persistInFlight.delete(roomId);
      if (this.persistDirty.delete(roomId)) {
        this.schedulePersistToPostgres(roomId, 1200);
      }
    }
  }

  private normalizeAnnotationsMap(raw: Record<string, any> | undefined): Record<string, any> {
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, any> = {};
    for (const [key, ann] of Object.entries(raw)) {
      if (!ann || typeof ann !== 'object') continue;
      const id = typeof ann.id === 'string' && ann.id ? ann.id : key;
      out[id] = { ...ann, id };
    }
    return out;
  }

  private normalizeRoomAnnotations(room: RoomEntity) {
    room.annotations = this.normalizeAnnotationsMap(room.annotations);
    if (room.scenes && typeof room.scenes === 'object') {
      for (const scene of Object.values(room.scenes) as any[]) {
        if (scene && typeof scene === 'object') {
          scene.annotations = this.normalizeAnnotationsMap(scene.annotations);
        }
      }
    }
  }

  private async getOrCreateLiveRoom(roomId: string): Promise<RoomEntity & { users: RoomUser[] }> {
    const id = (roomId || 'MESA-01').trim().toUpperCase() || 'MESA-01';
    let room = this.liveRooms.get(id);

    if (!room) {
      // Tentar carregar do banco de dados PostgreSQL
      const persisted = await this.roomRepository.findByRoomId(id);
      if (persisted) {
        room = {
          ...persisted,
          scenes: persisted.scenes || {},
          activeSceneId: persisted.activeSceneId || 'scene-default',
          combat: persisted.combat || null,
          users: [],
        };
        this.normalizeRoomAnnotations(room);
      } else {
        const defaultSceneId = 'scene-default';
        room = {
          id: 'room-' + id,
          roomId: id,
          title: `Mesa ${id}`,
          presetName: 'blank',
          cols: 16,
          rows: 16,
          tiles: {},
          miniatures: {},
          annotations: {},
          scenes: {
            [defaultSceneId]: {
              id: defaultSceneId,
              name: 'Mapa Vazio',
              presetName: 'blank',
              cols: 16,
              rows: 16,
              tiles: {},
              annotations: {},
            },
          },
          activeSceneId: defaultSceneId,
          rulers: {},
          music: null,
          recentRolls: [],
          combat: null,
          users: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        // Salvar imediatamente no PostgreSQL
        this.schedulePersistToPostgres(id);
      }
      this.liveRooms.set(id, room);
    }

    // Garante que haja ao menos 1 cena padrão se room.scenes for vazio
    if (!room.scenes || Object.keys(room.scenes).length === 0) {
      const defaultSceneId = room.activeSceneId || 'scene-default';
      const sceneName = 'Mapa Vazio';
      room.scenes = {
        [defaultSceneId]: {
          id: defaultSceneId,
          name: sceneName,
          presetName: room.presetName,
          cols: room.cols || 20,
          rows: room.rows || 20,
          tiles: room.tiles || {},
          annotations: room.annotations || {},
        },
      };
      room.activeSceneId = defaultSceneId;
    }

    return room;
  }

  async handleConnection(client: WebSocket, req: IncomingMessage) {
    const url = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const roomId = (url.searchParams.get('room') || 'MESA-01').trim().toUpperCase() || 'MESA-01';
    // O navegador manda user:join assim que conecta; enquanto a sala carrega
    // do banco (lento após reiniciar) essas mensagens se perdiam e a sessão
    // ficava como "Aventureiro"/jogador. Guarda e reprocessa depois.
    const earlyMessages: any[] = [];
    const queueEarly = (raw: any) => earlyMessages.push(raw);
    client.on('message', queueEarly);
    const currentRoom = await this.getOrCreateLiveRoom(roomId);

    const session: ClientSession = {
      ws: client,
      roomId: currentRoom.roomId,
      user: {
        id: Math.random().toString(36).substring(2, 9),
        name: 'Aventureiro',
        role: 'player',
        color: '#d97706',
      },
    };

    if (!this.roomClients.has(currentRoom.roomId)) {
      this.roomClients.set(currentRoom.roomId, new Set());
    }
    this.roomClients.get(currentRoom.roomId)!.add(session);

    client.off('message', queueEarly);
    // Microtarefa: roda logo após registrar o handler abaixo, antes de
    // qualquer mensagem nova, mantendo a ordem.
    queueMicrotask(() => {
      for (const raw of earlyMessages) client.emit('message', raw);
    });

    client.on('message', (raw: any) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const room = this.liveRooms.get(session.roomId);
      if (!room) return;

      switch (msg.type) {
        case 'user:join': {
          session.user = {
            id: msg.payload?.id || session.user.id,
            name: (msg.payload?.name || 'Aventureiro').slice(0, 28),
            role: msg.payload?.role === 'gm' ? 'gm' : 'player',
            color: msg.payload?.color || '#d97706',
            characterId: msg.payload?.characterId,
            currentSceneId: msg.payload?.currentSceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default',
            micMuted: msg.payload?.micMuted ?? true,
            videoOff: msg.payload?.videoOff ?? true,
            speaking: false,
          };
          room.users = this.getRoomUsers(room.roomId);
          this.send(client, { type: 'user:self', payload: { user: session.user } });
          this.send(client, { type: 'room:state', payload: room });
          this.broadcast(room.roomId, {
            type: 'user:list',
            payload: { users: room.users },
          });
          break;
        }

        case 'webrtc:signal': {
          const { targetUserId, signal } = msg.payload || {};
          if (targetUserId && signal) {
            const clients = this.roomClients.get(room.roomId);
            if (clients) {
              const payload = JSON.stringify({
                type: 'webrtc:signal',
                payload: {
                  senderUserId: session.user.id,
                  senderName: session.user.name,
                  signal,
                },
              });
              for (const targetSession of clients) {
                if (targetSession.user.id === targetUserId && targetSession.ws.readyState === WebSocket.OPEN) {
                  targetSession.ws.send(payload);
                  break;
                }
              }
            }
          }
          break;
        }

        case 'webrtc:state': {
          if (msg.payload) {
            if (msg.payload.micMuted !== undefined) session.user.micMuted = !!msg.payload.micMuted;
            if (msg.payload.videoOff !== undefined) session.user.videoOff = !!msg.payload.videoOff;
            if (msg.payload.speaking !== undefined) session.user.speaking = !!msg.payload.speaking;
            if (msg.payload.characterId !== undefined) session.user.characterId = msg.payload.characterId;
            room.users = this.getRoomUsers(room.roomId);
            this.broadcast(room.roomId, {
              type: 'webrtc:state_updated',
              payload: {
                userId: session.user.id,
                micMuted: session.user.micMuted,
                videoOff: session.user.videoOff,
                speaking: session.user.speaking,
                characterId: session.user.characterId,
              },
            });
          }
          break;
        }

        case 'tile:set': {
          if (msg.payload?.cell) {
            const key = `${msg.payload.cell.x},${msg.payload.cell.z}`;
            const targetSceneId = msg.payload.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (!room.scenes[targetSceneId].tiles) room.scenes[targetSceneId].tiles = {};
              room.scenes[targetSceneId].tiles[key] = msg.payload.cell;
            }
            if (!msg.payload.sceneId || targetSceneId === room.activeSceneId) {
              room.tiles[key] = msg.payload.cell;
            }
            this.broadcast(room.roomId, {
              type: 'tile:updated',
              payload: { cell: msg.payload.cell, cells: [msg.payload.cell], sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'tile:batch':
        case 'tile:batch_set': {
          if (Array.isArray(msg.payload?.cells)) {
            const targetSceneId = msg.payload.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (!room.scenes[targetSceneId].tiles) room.scenes[targetSceneId].tiles = {};
              for (const cell of msg.payload.cells) {
                const key = `${cell.x},${cell.z}`;
                room.scenes[targetSceneId].tiles[key] = cell;
              }
            }
            if (!msg.payload.sceneId || targetSceneId === room.activeSceneId) {
              for (const cell of msg.payload.cells) {
                const key = `${cell.x},${cell.z}`;
                room.tiles[key] = cell;
              }
            }
            this.broadcast(room.roomId, {
              type: 'tile:batch_updated',
              payload: { cells: msg.payload.cells, sceneId: targetSceneId },
            });
            this.broadcast(room.roomId, {
              type: 'tile:updated',
              payload: { cells: msg.payload.cells, sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'tile:clear_all': {
          const targetSceneId = msg.payload?.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
          if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
            room.scenes[targetSceneId].tiles = {};
          }
          if (!msg.payload?.sceneId || targetSceneId === room.activeSceneId) {
            room.tiles = {};
          }
          this.broadcast(room.roomId, { type: 'tile:cleared_all', payload: { sceneId: targetSceneId } });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'mini:create':
        case 'mini:add': {
          const mini = msg.payload?.mini || msg.payload?.miniature;
          if (mini && mini.id) {
            if (!mini.sceneId) {
              mini.sceneId = msg.payload?.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            }
            room.miniatures[mini.id] = mini;
            this.broadcast(room.roomId, {
              type: 'mini:created',
              payload: { mini, miniature: mini, sceneId: mini.sceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'mini:move': {
          const { id, x, z, rotationY, sceneId } = msg.payload || {};
          if (id) {
            const isGm = session.user.role === 'gm';
            const existing = room.miniatures[id];
            if (existing && !isGm) {
              const isOwner =
                !existing.isPropOnly &&
                !existing.sheet?.isMonster &&
                existing.ownerName !== '__GM__' &&
                ((existing.ownerName && existing.ownerName.toLowerCase() === session.user.name.toLowerCase()) ||
                 (!existing.ownerName && existing.name.toLowerCase() === session.user.name.toLowerCase()) ||
                 !existing.ownerName);
              if (!isOwner) {
                break;
              }
            }
            // Combate por turnos: ninguém move um combatente fora da vez nem acima do deslocamento.
            if (existing && !existing.isPropOnly && typeof x === 'number' && typeof z === 'number') {
              const blocked = this.combatMoveBlock(room, existing, x, z);
              if (blocked) {
                this.sendError(session, blocked);
                // Devolve a miniatura para onde estava na tela de quem tentou.
                session.ws.send(
                  JSON.stringify({
                    type: 'mini:moved',
                    payload: {
                      id,
                      x: existing.x,
                      z: existing.z,
                      rotationY: existing.rotationY,
                      sceneId: existing.sceneId,
                    },
                  })
                );
                break;
              }
            }
            if (!room.miniatures[id]) {
              room.miniatures[id] = {
                id,
                x,
                z,
                rotationY: rotationY || 0,
                name: 'Miniatura',
                format: 'procedural',
                assetId: 'cat:guard',
                assetName: 'Guarda',
                remoteUrl: '',
                footprint: 1,
                scaleMultiplier: 1,
                fixZUp: false,
                showBase: true,
                baseStyle: 'stone',
                color: '#f59e0b',
                finish: 'stone',
                hp: 35,
                maxHp: 35,
                isPropOnly: false,
                ownerName: '',
                sceneId: sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default',
              };
            } else {
              room.miniatures[id].x = x;
              room.miniatures[id].z = z;
              if (rotationY !== undefined) {
                room.miniatures[id].rotationY = rotationY;
              }
              if (sceneId) {
                room.miniatures[id].sceneId = sceneId;
              }
            }
            // Quem enviou já se moveu localmente: o eco chegava atrasado e
            // puxava o personagem para trás (trancos ao andar no modo Game).
            this.broadcast(
              room.roomId,
              {
                type: 'mini:moved',
                payload: { id, x, z, rotationY: room.miniatures[id].rotationY, sceneId: room.miniatures[id].sceneId },
              },
              session
            );
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'mini:update': {
          const { id, patch } = msg.payload || {};
          if (id && room.miniatures[id]) {
            const prevHp = Number(room.miniatures[id].hp ?? 0);
            const healed = { ...(patch || {}) };
            // Curado acima de 0 PV: zera as salvaguardas e levanta.
            if (typeof healed.hp === 'number' && healed.hp > 0 && room.miniatures[id].deathSaves) {
              healed.deathSaves = null;
              if (!room.miniatures[id].restingOnId) healed.pose = 'standing';
            }
            if (typeof healed.hp === 'number' && healed.hp > 0 && room.miniatures[id].dead) healed.dead = false;
            room.miniatures[id] = { ...room.miniatures[id], ...healed };
            this.broadcast(room.roomId, {
              type: 'mini:updated',
              payload: { id, patch: healed, mini: room.miniatures[id] },
            });
            // Curar um NPC melhora a confiança dele no personagem do jogador próximo.
            if (typeof healed.hp === 'number' && healed.hp > prevHp && !isHumanPlayerMini(room.miniatures[id])) {
              const targetNpc = room.miniatures[id];
              const npcScene = this.combatSceneOf(room, targetNpc);
              const helper = (Object.values(room.miniatures || {}) as any[])
                .filter(
                  (m) =>
                    m?.id !== id &&
                    isHumanPlayerMini(m) &&
                    this.combatSceneOf(room, m) === npcScene &&
                    Math.hypot(m.x - targetNpc.x, m.z - targetNpc.z) <= 5
                )
                .sort((a, b) => Math.hypot(a.x - targetNpc.x, a.z - targetNpc.z) - Math.hypot(b.x - targetNpc.x, b.z - targetNpc.z))[0];
              if (helper) {
                this.adjustRelationship(room, targetNpc, helper, {
                  dTrust: 14,
                  dRespect: 6,
                  dFear: -8,
                  reason: 'Ajudou a curar ferimentos',
                });
              }
            }
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'mini:delete': {
          const { id } = msg.payload || {};
          // Só o mestre remove miniaturas; jogador não apaga nem o próprio personagem.
          if (session.user.role !== 'gm') break;
          if (id && room.miniatures[id]) {
            delete room.miniatures[id];
            this.broadcast(room.roomId, {
              type: 'mini:deleted',
              payload: { id },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'item:pickup': {
          const { itemMiniId, actorMiniId } = msg.payload || {};
          this.pickupItem(room, session, itemMiniId, actorMiniId);
          break;
        }

        case 'item:drop': {
          const { mini } = msg.payload || {};
          if (mini && mini.id && mini.isPropOnly && mini.pickupItem) {
            room.miniatures[mini.id] = mini;
            this.broadcast(room.roomId, {
              type: 'mini:created',
              payload: { mini },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'mini:sheet': {
          const { id, sheet, name, hp, maxHp, ownerName } = msg.payload || {};
          if (id && room.miniatures[id]) {
            if (sheet) room.miniatures[id].sheet = sheet;
            if (name !== undefined) room.miniatures[id].name = name;
            if (hp !== undefined) {
              room.miniatures[id].hp = hp;
              if (typeof hp === 'number' && hp > 0 && room.miniatures[id].deathSaves) {
                room.miniatures[id].deathSaves = null;
                if (!room.miniatures[id].restingOnId) room.miniatures[id].pose = 'standing';
              }
            }
            if (maxHp !== undefined) room.miniatures[id].maxHp = maxHp;
            if (ownerName !== undefined) room.miniatures[id].ownerName = ownerName;
            this.broadcast(room.roomId, {
              type: 'mini:updated',
              payload: {
                id,
                patch: { sheet, name, hp, maxHp, ownerName },
                mini: room.miniatures[id],
              },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'annotation:create': {
          if (msg.payload?.annotation) {
            const ann = msg.payload.annotation;
            const targetSceneId = msg.payload.sceneId || ann.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (!room.scenes[targetSceneId].annotations) room.scenes[targetSceneId].annotations = {};
              room.scenes[targetSceneId].annotations[ann.id] = ann;
            }
            if (!msg.payload.sceneId || targetSceneId === room.activeSceneId) {
              room.annotations[ann.id] = ann;
            }
            this.broadcast(room.roomId, {
              type: 'annotation:created',
              payload: { annotation: ann, sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'annotation:update': {
          const targetSceneId =
            msg.payload?.sceneId ||
            msg.payload?.annotation?.sceneId ||
            session.user.currentSceneId ||
            room.activeSceneId ||
            'scene-default';
          const annId = msg.payload?.id || msg.payload?.annotation?.id;
          const sceneAnns = room.scenes?.[targetSceneId]?.annotations;
          let sceneMatchKey: string | undefined = annId && sceneAnns?.[annId] ? annId : undefined;
          if (!sceneMatchKey && annId && sceneAnns) {
            sceneMatchKey = Object.keys(sceneAnns).find((k) => sceneAnns[k]?.id === annId);
          }
          const sceneExisting = sceneMatchKey && sceneAnns ? sceneAnns[sceneMatchKey] : undefined;
          let rootMatchKey: string | undefined = annId && room.annotations[annId] ? annId : undefined;
          if (!rootMatchKey && annId) {
            rootMatchKey = Object.keys(room.annotations).find((k) => room.annotations[k]?.id === annId);
          }
          const existing =
            sceneExisting || (rootMatchKey && room.annotations[rootMatchKey]) || msg.payload?.annotation;
          if (existing && annId) {
            const updated = {
              ...existing,
              ...(msg.payload.patch || msg.payload.annotation || {}),
              id: annId,
            };
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (!room.scenes[targetSceneId].annotations) room.scenes[targetSceneId].annotations = {};
              if (sceneMatchKey && sceneMatchKey !== annId) {
                delete room.scenes[targetSceneId].annotations[sceneMatchKey];
              }
              room.scenes[targetSceneId].annotations[annId] = updated;
            }
            if (!msg.payload.sceneId || targetSceneId === room.activeSceneId) {
              if (rootMatchKey && rootMatchKey !== annId) {
                delete room.annotations[rootMatchKey];
              }
              room.annotations[annId] = updated;
            }
            this.broadcast(room.roomId, {
              type: 'annotation:updated',
              payload: { id: annId, patch: msg.payload.patch, annotation: updated, sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'annotation:delete': {
          if (msg.payload?.id) {
            const delId = msg.payload.id;
            const targetSceneId = msg.payload.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]?.annotations) {
              const sceneAnns = room.scenes[targetSceneId].annotations;
              delete sceneAnns[delId];
              for (const k of Object.keys(sceneAnns)) {
                if (sceneAnns[k]?.id === delId) delete sceneAnns[k];
              }
            }
            delete room.annotations[delId];
            for (const k of Object.keys(room.annotations)) {
              if (room.annotations[k]?.id === delId) delete room.annotations[k];
            }
            this.broadcast(room.roomId, {
              type: 'annotation:deleted',
              payload: { id: delId, sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'map:preset':
        case 'map:restore':
        case 'room:preset': {
          if (msg.payload) {
            if (msg.payload.scenes && typeof msg.payload.scenes === 'object') {
              room.scenes = msg.payload.scenes;
            }
            if (msg.payload.activeSceneId) {
              room.activeSceneId = msg.payload.activeSceneId;
            }
            const targetSceneId = msg.payload.sceneId || room.activeSceneId || 'scene-default';
            if (msg.payload.preset || msg.payload.presetName) {
              room.presetName = msg.payload.preset || msg.payload.presetName;
            }
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (msg.payload.preset || msg.payload.presetName) {
                room.scenes[targetSceneId].presetName = msg.payload.preset || msg.payload.presetName;
              }
              if (msg.payload.tiles) room.scenes[targetSceneId].tiles = msg.payload.tiles;
              if (msg.payload.annotations) room.scenes[targetSceneId].annotations = msg.payload.annotations;
              if (msg.payload.cols) {
                room.scenes[targetSceneId].cols = Math.max(4, Math.min(32, Math.round(Number(msg.payload.cols) || 20)));
              }
              if (msg.payload.rows) {
                room.scenes[targetSceneId].rows = Math.max(4, Math.min(32, Math.round(Number(msg.payload.rows) || 20)));
              }
              if (msg.payload.environment) {
                room.scenes[targetSceneId].environment = msg.payload.environment;
              }
            }
            if (msg.payload.tiles && (!msg.payload.sceneId || msg.payload.sceneId === room.activeSceneId)) room.tiles = msg.payload.tiles;
            if (msg.payload.miniatures) room.miniatures = msg.payload.miniatures;
            if (msg.payload.annotations && (!msg.payload.sceneId || msg.payload.sceneId === room.activeSceneId)) room.annotations = msg.payload.annotations;
            if (msg.payload.environment && (!msg.payload.sceneId || msg.payload.sceneId === room.activeSceneId)) {
              (room as any).environment = msg.payload.environment;
            }
            if (msg.payload.cols) {
              room.cols = Math.max(4, Math.min(32, Math.round(Number(msg.payload.cols) || 20)));
            }
            if (msg.payload.rows) {
              room.rows = Math.max(4, Math.min(32, Math.round(Number(msg.payload.rows) || 20)));
            }
            this.normalizeRoomAnnotations(room);

            this.broadcast(room.roomId, {
              type: 'map:restored',
              payload: {
                presetName: room.presetName,
                sceneId: targetSceneId,
                activeSceneId: room.activeSceneId,
                scenes: room.scenes,
                tiles: room.tiles,
                miniatures: room.miniatures,
                annotations: room.annotations,
                environment: (room as any).environment,
                cols: room.cols,
                rows: room.rows,
              },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'scene:create':
        case 'scene:add': {
          const scene = msg.payload?.scene;
          if (scene && scene.id) {
            if (!room.scenes) room.scenes = {};
            room.scenes[scene.id] = scene;
            this.broadcast(room.roomId, {
              type: 'scene:created',
              payload: { scene, scenes: room.scenes },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'scene:update': {
          const { sceneId, patch } = msg.payload || {};
          if (sceneId && room.scenes && room.scenes[sceneId]) {
            room.scenes[sceneId] = { ...room.scenes[sceneId], ...patch };
            if (sceneId === room.activeSceneId) {
              if (patch.tiles) room.tiles = patch.tiles;
              if (patch.annotations) room.annotations = patch.annotations;
              if (patch.presetName) room.presetName = patch.presetName;
            }
            this.broadcast(room.roomId, {
              type: 'scene:updated',
              payload: { sceneId, patch, scene: room.scenes[sceneId], scenes: room.scenes },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'scene:delete': {
          const { sceneId } = msg.payload || {};
          if (sceneId && room.scenes && room.scenes[sceneId]) {
            const firstSceneId = Object.keys(room.scenes)[0];
            delete room.scenes[sceneId];
            if (room.activeSceneId === sceneId) {
              room.activeSceneId = Object.keys(room.scenes)[0] || 'scene-default';
            }
            // Remove scenery objects and monsters of the deleted scene; keep only player heroes
            for (const [miniId, m] of Object.entries(room.miniatures || {})) {
              const belongsToDeleted = m.sceneId === sceneId || (!m.sceneId && sceneId === firstSceneId);
              if (!belongsToDeleted) continue;
              if (m.isPropOnly || m.sheet?.isMonster) {
                delete room.miniatures[miniId];
              } else {
                m.sceneId = room.activeSceneId;
              }
            }
            // Move any users from deleted scene
            for (const clientSession of (this.roomClients.get(room.roomId) || [])) {
              if (clientSession.user.currentSceneId === sceneId) {
                clientSession.user.currentSceneId = room.activeSceneId;
              }
            }
            room.users = this.getRoomUsers(room.roomId);
            this.broadcast(room.roomId, {
              type: 'scene:deleted',
              payload: { sceneId, scenes: room.scenes, miniatures: room.miniatures, users: room.users },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'scene:switch': {
          const { sceneId, userId } = msg.payload || {};
          if (sceneId) {
            if (userId) {
              const clients = this.roomClients.get(room.roomId);
              if (clients) {
                for (const c of clients) {
                  if (c.user.id === userId) {
                    c.user.currentSceneId = sceneId;
                  }
                }
              }
            } else {
              session.user.currentSceneId = sceneId;
              if (session.user.role === 'gm') {
                room.activeSceneId = sceneId;
              }
            }
            room.users = this.getRoomUsers(room.roomId);
            this.broadcast(room.roomId, {
              type: 'user:list',
              payload: { users: room.users },
            });
          }
          break;
        }

        case 'ai:auth': {
          const token = typeof msg.payload?.token === 'string' ? msg.payload.token : '';
          if (!token) {
            session.aiUserId = undefined;
            break;
          }
          this.jwtService
            .verifyAsync<{ sub?: string }>(token)
            .then((payload) => {
              session.aiUserId = payload?.sub || undefined;
            })
            .catch(() => {
              session.aiUserId = undefined;
            });
          break;
        }

        case 'npc:interact':
        case 'npc:talk': {
          void this.handleNpcConversation(session, room, msg.type, msg.payload || {});
          break;
        }

        case 'bow:shoot':
          this.shootBow(room, session, msg.payload);
          break;

        case 'attack:trigger': {
          if (msg.payload?.effect) {
            // Combate por turnos: um ataque por turno, só na própria vez.
            const atkId = msg.payload.effect.attackerId;
            if (session.user.role !== 'gm') {
              const blocked = this.combatAttackBlock(room, atkId);
              if (blocked) {
                this.sendError(session, blocked);
                break;
              }
            }
            if (room.combat?.active && room.combat.turn && room.combat.turn.miniId === atkId) {
              room.combat.turn.attacks = (room.combat.turn.attacks || 0) + 1;
              this.broadcastCombat(room);
            }
            this.noteCombatEnemy(room, atkId, msg.payload.effect.targetId);
            // Ataque fora do combate inicia selective combat; em combate, inclui alvo direto.
            if (!room.combat?.active) {
              this.startCombatFromFight(room, atkId, msg.payload.effect.targetId, false);
            } else if (msg.payload.effect.targetId) {
              const atkMini = room.miniatures?.[atkId];
              const tgtMini = room.miniatures?.[msg.payload.effect.targetId];
              if (atkMini && tgtMini) {
                this.recordWitnessedAttack(room, room.combat.sceneId, atkMini, tgtMini);
                this.addCombatParticipant(room, tgtMini.id, atkMini.id);
              }
            }
            const targetSceneId =
              msg.payload.sceneId ||
              msg.payload.effect.sceneId ||
              session.user.currentSceneId ||
              room.activeSceneId ||
              'scene-default';
            this.broadcast(room.roomId, {
              type: 'attack:triggered',
              payload: { effect: msg.payload.effect, sceneId: targetSceneId },
            });
            // IA: quem perceber o ataque de um jogador corre atras dele.
            const fx = msg.payload.effect;
            this.rememberBattle(room.roomId, {
              sceneId: targetSceneId,
              attackerId: fx.attackerId,
              attackerName: String(fx.attackerName || 'alguém'),
              targetId: fx.targetId,
              targetName: String(fx.targetName || 'alguém'),
            });
            this.getNpcAi(room.roomId).notifyAttack({
              attackerId: fx.attackerId,
              attackerName: fx.attackerName,
              targetId: fx.targetId,
              fromX: fx.fromX,
              fromZ: fx.fromZ,
              toX: fx.toX,
              toZ: fx.toZ,
              sceneId: targetSceneId,
            });
          }
          break;
        }

        case 'dice:roll': {
          const die = Math.max(2, Math.min(100, Math.round(msg.payload?.die || 20)));
          const count = Math.max(1, Math.min(20, Math.round(msg.payload?.count || 1)));
          const modifier = Math.round(msg.payload?.modifier || 0);
          const rolls: number[] = [];
          for (let i = 0; i < count; i += 1) {
            rolls.push(1 + Math.floor(Math.random() * die));
          }
          const result = rolls.reduce((acc, v) => acc + v, 0);
          const label =
            typeof msg.payload?.label === 'string' && msg.payload.label.trim()
              ? msg.payload.label.trim().slice(0, 60)
              : undefined;
          const roll = {
            id: Math.random().toString(36).substring(2, 9),
            userName: session.user.name || 'Aventureiro',
            color: session.user.color || '#f59e0b',
            count,
            die,
            rolls,
            result,
            modifier,
            total: result + modifier,
            ...(label ? { label } : {}),
            timestamp: Date.now(),
          };
          room.recentRolls = [roll, ...(room.recentRolls || [])].slice(0, 50);
          this.broadcast(room.roomId, {
            type: 'dice:rolled',
            payload: { roll },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'ruler:update': {
          const rulerData = {
            userId: session.user.id,
            userName: session.user.name,
            color: session.user.color,
            startX: msg.payload?.startX ?? msg.payload?.coords?.startX ?? 0,
            startZ: msg.payload?.startZ ?? msg.payload?.coords?.startZ ?? 0,
            endX: msg.payload?.endX ?? msg.payload?.coords?.endX ?? 0,
            endZ: msg.payload?.endZ ?? msg.payload?.coords?.endZ ?? 0,
            rule: msg.payload?.rule || 'dnd5e',
            active: Boolean(msg.payload?.active),
          };
          this.broadcast(room.roomId, {
            type: 'ruler:updated',
            payload: { ruler: rulerData },
          });
          break;
        }

        case 'music:control': {
          const payload = msg.payload || {};
          const action = payload.action;
          const now = Date.now();
          const current = room.music as any;

          // Calcula posição atual se já estava tocando
          let currentPosition = 0;
          if (current && typeof current.positionSec === 'number') {
            currentPosition = current.positionSec;
            if (current.isPlaying && current.updatedAt) {
              currentPosition += Math.max(0, (now - current.updatedAt) / 1000);
            }
          }

          if (action === 'set_and_play') {
            if (payload.videoId) {
              room.music = {
                videoId: payload.videoId,
                title: payload.title || 'Música da Mesa',
                isPlaying: true,
                loop: true,
                positionSec: payload.positionSec || 0,
                updatedAt: now,
                updatedBy: session.user.name,
              };
            }
          } else if (action === 'play') {
            if (current && current.videoId) {
              room.music = {
                ...current,
                isPlaying: true,
                positionSec: currentPosition,
                updatedAt: now,
                updatedBy: session.user.name,
              };
            }
          } else if (action === 'pause') {
            if (current && current.videoId) {
              room.music = {
                ...current,
                isPlaying: false,
                positionSec: currentPosition,
                updatedAt: now,
                updatedBy: session.user.name,
              };
            }
          } else if (action === 'seek') {
            if (current && current.videoId) {
              room.music = {
                ...current,
                positionSec: Math.max(0, payload.positionSec || 0),
                updatedAt: now,
                updatedBy: session.user.name,
              };
            }
          } else if (action === 'toggle_loop') {
            if (current) {
              room.music = {
                ...current,
                loop: !current.loop,
                positionSec: currentPosition,
                updatedAt: now,
                updatedBy: session.user.name,
              };
            }
          } else if (action === 'stop') {
            room.music = null;
          }

          this.broadcast(room.roomId, {
            type: 'music:updated',
            payload: { music: room.music },
          });
          this.broadcast(room.roomId, {
            type: 'music:state',
            payload: { music: room.music },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'combat:start_training': {
          if (room.combat?.active) break;
          const sceneId =
            msg.payload?.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
          const allMinis = Object.values(room.miniatures || {}) as any[];
          const inScene = allMinis.filter((m) => m?.id && this.combatSceneOf(room, m) === sceneId);
          // Escolhe o herói do usuário (ou primeiro herói da cena)
          const hero =
            inScene.find((m) => !m.isPropOnly && this.ownsCombatant(session, m)) ||
            inScene.find((m) => !m.isPropOnly && !m.sheet?.isMonster);
          if (!hero) {
            this.sendError(session, 'Coloque um personagem no cenário antes de treinar no boneco.');
            break;
          }

          // Treinamento exclusivo em um Boneco de Treino existente na cena!
          const requestedDummyId = msg.payload?.dummyId ? String(msg.payload.dummyId) : '';
          const dummy =
            (requestedDummyId && inScene.find((m) => m.id === requestedDummyId)) ||
            inScene.find(
              (m) =>
                m.assetId === 'q-home-dummy' ||
                m.assetId === 'cat:q-home-dummy' ||
                String(m.remoteUrl || '').includes('training_dummy') ||
                String(m.name || '').toLowerCase().includes('boneco de treino')
            );

          if (!dummy) {
            this.sendError(session, 'Aproxime-se do Boneco de Treino para treinar combate.');
            break;
          }

          const dummySheet = {
            raceOrType: 'Boneco de Treino',
            classOrRole: 'Alvo de Prática',
            levelOrCr: 'ND 0',
            ac: 10,
            speed: '0 ft',
            initiativeBonus: -5,
            stats: { str: 10, dex: 6, con: 20, int: 1, wis: 1, cha: 1 },
            attacks: [
              {
                name: 'Contra-Golpe de Madeira',
                bonus: '+0',
                damage: '1d2',
                range: 1,
                needsHit: true,
              },
            ],
            abilities: 'Boneco de treino resistente para praticar ataques, habilidades e postura.',
            equipment: '',
            notes: 'Alvo de treino em combate.',
            isMonster: true,
            hiddenFromPlayers: false,
          };

          dummy.isPropOnly = false;
          dummy.hp = 500;
          dummy.maxHp = 500;
          dummy.sheet = dummySheet;
          dummy.ownerName = '__GM__';
          dummy.aiControlled = false;

          // Reúne os heróis aliados da cena + o Boneco de Treino e entra direto nos turnos!
          const partyMinis = inScene.filter(
            (m) =>
              !m.isPropOnly &&
              !m.sheet?.isMonster &&
              m.id !== dummy.id &&
              (typeof m.hp !== 'number' || m.hp > 0)
          );
          const heroes = partyMinis.length > 0 ? partyMinis : [hero];
          const entries: any[] = heroes.map((h: any, idx: number) => ({
            id: h.id,
            miniId: h.id,
            name: h.name || 'Herói',
            isMonster: false,
            initiative: 20 - idx,
            bonus: Number(h.sheet?.initiativeBonus || 0),
            roll: 20 - idx,
            hasRolled: true,
            color: h.color || '#f59e0b',
            hp: h.hp,
            maxHp: h.maxHp,
            ownerName: h.ownerName || '',
            side: 'heroes',
          }));
          entries.push({
            id: dummy.id,
            miniId: dummy.id,
            name: dummy.name || 'Boneco de Treino',
            isMonster: true,
            initiative: 1,
            bonus: -5,
            roll: 1,
            hasRolled: true,
            color: '#d97706',
            hp: dummy.hp,
            maxHp: dummy.maxHp,
            ownerName: '__GM__',
            side: 'monsters',
          });

          room.combat = {
            active: true,
            sceneId,
            phase: 'turns',
            round: 1,
            turnIndex: 0,
            entries,
            enemiesOf: { [hero.id]: [dummy.id] },
            turn: null,
            turnKey: 'training',
            reason: 'Treino no Boneco',
            lastUpdated: Date.now(),
          };
          this.beginCombatTurn(room, 1);
          this.broadcast(room.roomId, { type: 'room:state', payload: room });
          this.broadcastCombat(room);
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'combat:start': {
          if (room.combat?.active) break;
          let combatScene =
            msg.payload?.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
          let reason = 'O mestre iniciou o combate';
          let participantIds: string[] | undefined = Array.isArray(msg.payload?.participantIds)
            ? msg.payload.participantIds.map(String)
            : undefined;
          if (session.user.role !== 'gm') {
            // Jogador puxa o combate no mapa onde está o personagem dele.
            const mine = (Object.values(room.miniatures || {}) as any[]).find((m) => this.ownsCombatant(session, m));
            if (!mine) {
              this.sendError(session, 'Você precisa de um personagem no tabuleiro para iniciar um combate.');
              break;
            }
            combatScene = this.combatSceneOf(room, mine);
            reason = `${mine.name} iniciou o combate`;
            if (!participantIds) {
              const opponent = (Object.values(room.miniatures || {}) as any[])
                .filter(
                  (m) =>
                    m?.id &&
                    m.id !== mine.id &&
                    !m.isPropOnly &&
                    !this.isTrainingDummyMini(m) &&
                    this.combatSceneOf(room, m) === combatScene &&
                    !(typeof m.hp === 'number' && m.hp <= 0)
                )
                .sort((a, b) => {
                  const hostA = getNpcRelationship(a, mine).trust < -15 || a.sheet?.isMonster ? -20 : 0;
                  const hostB = getNpcRelationship(b, mine).trust < -15 || b.sheet?.isMonster ? -20 : 0;
                  return (
                    hostA + Math.hypot(a.x - mine.x, a.z - mine.z) -
                    (hostB + Math.hypot(b.x - mine.x, b.z - mine.z))
                  );
                })[0];
              if (opponent) {
                this.startCombatFromFight(room, mine.id, opponent.id, false);
                break;
              }
            }
          }
          this.startCombat(room, combatScene, session, { reason, participantIds });
          break;
        }

        case 'combat:add_participant': {
          if (session.user.role !== 'gm') {
            this.sendError(session, 'Apenas o Mestre pode adicionar participantes no combate.');
            break;
          }
          const miniId = String(msg.payload?.miniId || '');
          const enemyOfId = msg.payload?.enemyOfId ? String(msg.payload.enemyOfId) : undefined;
          if (miniId) this.addCombatParticipant(room, miniId, enemyOfId);
          break;
        }

        case 'combat:remove_participant': {
          if (session.user.role !== 'gm') {
            this.sendError(session, 'Apenas o Mestre pode remover participantes do combate.');
            break;
          }
          const miniId = String(msg.payload?.miniId || '');
          if (miniId) this.removeCombatParticipant(room, miniId);
          break;
        }

        case 'combat:roll': {
          if (!room.combat || !room.combat.entries) break;
          const miniId = msg.payload?.miniId;
          const entry = room.combat.entries.find((e: any) => e.miniId === miniId || e.id === miniId);
          if (!entry) break;
          if (entry.hasRolled) break;
          const isGm = session.user.role === 'gm';
          const mini = room.miniatures?.[entry.miniId || entry.id];
          if (!isGm && !this.ownsCombatant(session, mini, entry)) {
            this.sendError(session, 'Você só pode rolar a iniciativa do seu próprio personagem!');
            break;
          }
          this.rollCombatInitiative(room, entry, session.user.color);
          this.afterInitiativeRoll(room);
          break;
        }

        case 'combat:roll_monsters': {
          if (!room.combat || !room.combat.entries) break;
          if (session.user.role !== 'gm') break;
          for (const entry of room.combat.entries) {
            const mini = room.miniatures?.[entry.miniId || entry.id];
            if (!entry.hasRolled && (entry.isMonster || !mini || !isHumanPlayerMini(mini))) {
              this.rollCombatInitiative(room, entry);
            }
          }
          this.afterInitiativeRoll(room);
          break;
        }

        case 'combat:roll_all': {
          if (!room.combat || !room.combat.entries) break;
          if (session.user.role !== 'gm') break;
          // Quem já rolou mantém o resultado; o mestre rola o que falta.
          for (const entry of room.combat.entries) {
            if (!entry.hasRolled) this.rollCombatInitiative(room, entry);
          }
          this.afterInitiativeRoll(room);
          break;
        }

        case 'combat:next_turn': {
          const c = room.combat;
          if (!c?.active || !c.entries?.length || c.phase !== 'turns') break;
          const isGm = session.user.role === 'gm';
          const activeMini = c.turn ? room.miniatures?.[c.turn.miniId] : null;
          const activeEntry = c.entries[c.turnIndex];
          if (!isGm && !this.ownsCombatant(session, activeMini, activeEntry)) {
            this.sendError(session, 'Só quem está na vez (ou o mestre) pode passar o turno.');
            break;
          }
          this.advanceCombatTurn(room, 1);
          break;
        }

        case 'combat:prev_turn': {
          if (session.user.role !== 'gm') break;
          this.advanceCombatTurn(room, -1);
          break;
        }

        case 'combat:set_turn': {
          const c = room.combat;
          if (session.user.role !== 'gm') break;
          if (!c?.active || c.phase !== 'turns' || typeof msg.payload?.turnIndex !== 'number') break;
          c.turnIndex = Math.max(0, Math.min(c.entries.length - 1, Math.round(msg.payload.turnIndex)));
          this.beginCombatTurn(room, 1);
          this.broadcastCombat(room);
          break;
        }

        case 'combat:declare_attack': {
          if (!this.canControlCombatTurn(session, room)) {
            this.sendError(session, 'Não é a sua vez.');
            break;
          }
          const p = msg.payload || {};
          this.approachAndDeclare(
            room,
            session,
            String(p.attackerId || room.combat?.turn?.miniId || ''),
            String(p.targetId || ''),
            typeof p.attackIndex === 'number' ? p.attackIndex : undefined,
            typeof p.attackName === 'string' ? p.attackName : undefined
          );
          break;
        }

        case 'combat:roll_hit': {
          if (!this.canControlCombatTurn(session, room)) break;
          const error = this.rollCombatHit(room);
          if (error) this.sendError(session, error);
          break;
        }

        case 'combat:roll_damage': {
          if (!this.canControlCombatTurn(session, room)) break;
          const error = this.rollCombatDamage(room);
          if (error) this.sendError(session, error);
          break;
        }

        case 'combat:death_save': {
          if (!this.canControlCombatTurn(session, room)) {
            this.sendError(session, 'Não é a sua vez.');
            break;
          }
          const error = this.rollDeathSave(room);
          if (error) this.sendError(session, error);
          break;
        }

        case 'combat:cancel_attack': {
          if (!this.canControlCombatTurn(session, room)) break;
          const c = room.combat;
          // Só antes de rolar: depois do dado rolado não tem volta.
          if (c?.action && c.action.stage === 'hit') {
            c.action = null;
            this.broadcastCombat(room);
          }
          break;
        }

        case 'combat:end': {
          const combatNow = room.combat;
          if (!combatNow?.active) break;
          const isFlee = Boolean(msg.payload?.flee);
          const monstersInCombat = (combatNow.entries || []).filter((e: any) => e.isMonster);
          const onlyTrainingDummies =
            combatNow.reason === 'Treino no Boneco' ||
            (monstersInCombat.length > 0 &&
              monstersInCombat.every((e: any) => {
                const m = room.miniatures?.[e.miniId || e.id];
                return (
                  m?.assetId === 'q-home-dummy' ||
                  m?.assetId === 'cat:q-home-dummy' ||
                  String(m?.remoteUrl || '').includes('training_dummy') ||
                  String(m?.name || e.name || '').toLowerCase().includes('boneco de treino')
                );
              }));

          // Mestre, batalha de treino no boneco, ou jogador fugindo da batalha:
          if (session.user.role !== 'gm' && !onlyTrainingDummies && !isFlee) break;

          // Se for um jogador fugindo de uma batalha real com outros jogadores ainda lutando,
          // remove só o personagem dele; se era o único herói (ou treino / Mestre), encerra o combate.
          if (session.user.role !== 'gm' && !onlyTrainingDummies && isFlee) {
            const remainingHeroes = (combatNow.entries || []).filter((e: any) => {
              if (e.isMonster) return false;
              const m = room.miniatures?.[e.miniId || e.id];
              return !this.ownsCombatant(session, m, e);
            });
            if (remainingHeroes.length > 0) {
              combatNow.entries = (combatNow.entries || []).filter((e: any) => {
                const m = room.miniatures?.[e.miniId || e.id];
                return !this.ownsCombatant(session, m, e);
              });
              if (combatNow.turnIndex >= combatNow.entries.length) {
                combatNow.turnIndex = 0;
              }
              this.beginCombatTurn(room, 1);
              this.broadcastCombat(room);
              this.schedulePersistToPostgres(room.roomId);
              break;
            }
          }

          room.combat = null;
          this.combatEndedAt.set(room.roomId, Date.now());
          this.getNpcAi(room.roomId).setCombat(null);
          this.broadcast(room.roomId, {
            type: 'combat:updated',
            payload: { combat: null },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }
      }
    });
  }

  handleDisconnect(client: WebSocket) {
    for (const [roomId, clients] of this.roomClients.entries()) {
      for (const session of clients) {
        if (session.ws === client) {
          clients.delete(session);
          const room = this.liveRooms.get(roomId);
          if (room) {
            room.users = this.getRoomUsers(roomId);
            this.broadcast(roomId, {
              type: 'user:list',
              payload: { users: room.users },
            });
          }
          break;
        }
      }
    }
  }

  private getRoomUsers(roomId: string): RoomUser[] {
    const clients = this.roomClients.get(roomId);
    if (!clients) return [];
    const set = new Map<string, RoomUser>();
    for (const s of clients) {
      set.set(s.user.id, s.user);
    }
    return Array.from(set.values());
  }

  private sceneOfMini(room: RoomEntity, mini: MiniatureData): { id: string; scene?: RoomScene } {
    const scenes = this.getEffectiveScenes(room);
    const id = mini.sceneId || Object.keys(scenes)[0] || 'scene-default';
    return { id, scene: scenes[id] };
  }

  private broadcastSpeech(
    roomId: string,
    speech: { miniId: string; text: string; sceneId: string; shout?: boolean; voice?: string; talk?: boolean },
    enforceNpcLimit = true,
  ) {
    this.broadcast(roomId, {
      type: 'npc:say',
      payload: {
        id: `say-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        miniId: speech.miniId,
        text: enforceNpcLimit ? limitNpcSpeech(speech.text) : speech.text,
        sceneId: speech.sceneId,
        shout: Boolean(speech.shout),
        voice: speech.voice,
        // Resposta direta ao jogador: única fala que gasta cota do Gemini TTS.
        talk: Boolean(speech.talk),
      },
    });
  }

  /**
   * Conta que paga a fala gerada: o jogador dono de quem esta na conversa,
   * senao o Mestre, senao qualquer um logado na mesa.
   */
  private hasServerFallbackAi(): boolean {
    return (
      process.env.OLLAMA_ENABLED !== 'false' ||
      Boolean((process.env.DEFAULT_GROQ_API_KEY || '').trim())
    );
  }

  private pickSponsor(roomId: string, other?: MiniatureData): string | undefined {
    const sessions = [...(this.roomClients.get(roomId) || [])].filter((c) => c.aiUserId);
    if (sessions.length === 0) {
      return this.hasServerFallbackAi() ? '__server_default__' : undefined;
    }
    const ownerName = String(other?.ownerName || '').toLowerCase();
    const owner = ownerName ? sessions.find((c) => c.user.name.toLowerCase() === ownerName) : undefined;
    const gm = sessions.find((c) => c.user.role === 'gm');
    return (owner || gm || sessions[0]).aiUserId;
  }

  private isPlayerMini(mini?: MiniatureData) {
    return Boolean(mini && !mini.isPropOnly && !mini.aiControlled && !mini.sheet?.isMonster && mini.ownerName !== '__GM__');
  }

  /**
   * Verifica se existe pelo menos um personagem de jogador na MESMA cena e perto
   * o bastante deste NPC — NPCs distantes ou em outra cena não geram falas ambiente.
   */
  private hasHumanPlayerNear(
    roomId: string,
    room: RoomEntity,
    npc: MiniatureData,
    maxRadius: number
  ): boolean {
    const npcSceneId = this.sceneOfMini(room, npc).id;
    const clients = [...(this.roomClients.get(roomId) || [])];
    const allMinis = Object.values(room.miniatures || {}) as MiniatureData[];

    // Personagens ligados a clientes conectados na mesma cena (ou qualquer jogador vivo na cena).
    const connectedIds = new Set(
      clients.map((c) => c.user.characterId).filter((v): v is string => Boolean(v))
    );
    const connectedNames = new Set(
      clients.map((c) => String(c.user.name || '').toLowerCase()).filter(Boolean)
    );
    const activeSceneIds = new Set(
      clients.map((c) => c.user.currentSceneId).filter((v): v is string => Boolean(v))
    );
    if (clients.length > 0 && activeSceneIds.size > 0 && !activeSceneIds.has(npcSceneId)) {
      return false;
    }

    let playerMinis = allMinis.filter((m) => {
      if (m.id === npc.id || m.isPropOnly || m.dead) return false;
      if (this.sceneOfMini(room, m).id !== npcSceneId) return false;
      if (connectedIds.has(m.id)) return true;
      if (this.isPlayerMini(m)) {
        if (connectedNames.size === 0) return true;
        const owner = String(m.ownerName || '').toLowerCase();
        return !owner || connectedNames.has(owner);
      }
      return false;
    });
    if (playerMinis.length === 0 && clients.some((c) => c.user.role === 'gm')) {
      playerMinis = allMinis.filter(
        (m) =>
          m.id !== npc.id &&
          !m.isPropOnly &&
          !m.dead &&
          !m.aiControlled &&
          !m.sheet?.isMonster &&
          this.sceneOfMini(room, m).id === npcSceneId
      );
    }

    return playerMinis.some((p) => Math.hypot(p.x - npc.x, p.z - npc.z) <= maxRadius);
  }

  /** Uma decisão por vez: o próximo NPC da fila pensa no que fazer. */
  private pumpThinking(roomId: string, room: RoomEntity, controller: NpcAiController) {
    if (this.thinkBusy.has(roomId) || Date.now() < (this.thinkNextAt.get(roomId) || 0)) return;
    const queue = this.thinkQueue.get(roomId);
    if (!queue?.length) return;
    const npcId = queue.shift()!;
    const npc = room.miniatures?.[npcId] as MiniatureData | undefined;
    const sponsor = this.pickSponsor(roomId);
    const localThink = this.npcDialogue.canThinkLocally();
    if (!npc || !npc.aiControlled || (!sponsor && !localThink)) {
      if (npc) controller.applyDecision(npcId, { action: 'stay', seconds: 20 });
      return;
    }
    this.thinkBusy.add(roomId);
    this.thinkNextAt.set(roomId, Date.now() + THINK_GAP_MS);

    const minis = (room.miniatures || {}) as Record<string, MiniatureData>;
    const sceneInfo = this.sceneOfMini(room, npc);
    const near = Object.values(minis)
      .filter(
        (m) =>
          m.id !== npc.id &&
          this.sceneOfMini(room, m).id === sceneInfo.id &&
          Math.hypot(m.x - npc.x, m.z - npc.z) <= THINK_SIGHT
      )
      .sort((a, b) => Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z));
    const distLabel = (m: MiniatureData) => `${Math.hypot(m.x - npc.x, m.z - npc.z).toFixed(0)} casas`;
    const people: ThinkOption[] = near
      .filter((m) => {
        if (m.isPropOnly || Number(m.hp ?? 1) <= 0) return false;
        const dummySig = `${m.name || ''} ${m.assetId || ''} ${m.remoteUrl || ''}`.toLowerCase();
        if (dummySig.includes('training_dummy') || dummySig.includes('q-home-dummy') || dummySig.includes('boneco de treino')) {
          return false;
        }
        return true;
      })
      .slice(0, 8)
      .map((m, i) => {
        const kind = this.isPlayerMini(m) ? 'aventureiro' : m.sheet?.isMonster ? 'monstro' : 'morador';
        const role = String((m.sheet as Record<string, unknown> | undefined)?.classOrRole || '').slice(0, 30);
        const clanLabel = !m.sheet?.isMonster ? clanOf(m).label : '';
        return {
          code: `P${i + 1}`,
          id: m.id,
          label: `${m.name} (${[kind, role, clanLabel, distLabel(m)].filter(Boolean).join(', ')}) — ${controller.activityOf(m.id, minis)}`,
        };
      });
    const seenNames = new Set<string>();
    const objects: ThinkOption[] = near
      .filter((m) => {
        if (!m.isPropOnly) return false;
        const key = String(m.name || '').toLowerCase();
        if (!key || seenNames.has(key)) return false;
        seenNames.add(key);
        return true;
      })
      .slice(0, 10)
      .map((m, i) => {
        const description = String(m.aiDescription || '').replace(/\s+/g, ' ').trim().slice(0, 100);
        return {
          code: `O${i + 1}`,
          id: m.id,
          label: `${m.name} (${distLabel(m)})${description ? ` — ${description}` : ''}`,
        };
      });
    // Usa todos os personagens/objetos e tiles da mesma cena para detectar camas,
    // água de pesca, veios de minério e aliados confiáveis fazendo atividades.
    const sceneMinis = Object.values(minis).filter(
      (m) => m.id !== npc.id && this.sceneOfMini(room, m).id === sceneInfo.id
    );
    const sceneTiles = (sceneInfo.scene?.tiles || room.tiles || {}) as RoomState['tiles'];
    const hasBed = controller.canOfferRest(npc.id, sceneMinis, npc);
    const socialCtx = controller.socialContextFor(npc, sceneInfo.id, sceneMinis, minis, sceneTiles);
    const annotations = (sceneInfo.scene?.annotations || room.annotations || {}) as Record<string, { kind?: string }>;
    const canLeave = Boolean(npc.aiUsePortals) && Object.values(annotations).some((a) => a?.kind === 'portal');
    const battles = this.recentBattles(roomId, sceneInfo.id, npc.id, '').map(
      (event) => `${event.attackerName} atacou ${event.targetName}.`
    );

    this.npcDialogue
      .think({
        roomId,
        userId: sponsor || '',
        speaker: npc,
        scene: sceneInfo.scene,
        people,
        objects,
        canLeave,
        hasBed,
        ...socialCtx,
        lastAction: controller.activityOf(npc.id, minis),
        battleHistory: battles,
      })
      .then((result) => {
        const current = room.miniatures?.[npcId] as MiniatureData | undefined;
        if (!current) return;
        if (!result) {
          controller.applyDecision(npcId, { action: 'stay', seconds: 20 });
          return;
        }
        const targetName = result.targetId ? (room.miniatures?.[result.targetId] as MiniatureData | undefined)?.name : '';
        console.log(
          `[IA] ${current.name} pensou: "${result.thought || '...'}" → ${result.action}${targetName ? ` (${targetName})` : ''}`
        );
        controller.applyDecision(npcId, {
          action: result.action,
          targetId: result.targetId,
          seconds: result.seconds,
        });
        if (result.say && this.hasHumanPlayerNear(roomId, room, current, AMBIENT_PLAYER_HEAR_RADIUS)) {
          const target = result.targetId ? (room.miniatures?.[result.targetId] as MiniatureData | undefined) : undefined;
          const line = limitNpcSpeech(result.say);
          this.broadcastSpeech(roomId, { miniId: npcId, text: line, sceneId: this.sceneOfMini(room, current).id });
          this.rememberSpeech(roomId, room, current, target && !target.isPropOnly ? target : undefined, line);
        }
      })
      .finally(() => this.thinkBusy.delete(roomId));
  }

  /**
   * Guarda a fala na memoria de quem falou, de quem recebeu e dos NPCs no
   * mesmo mapa perto o bastante para ouvir (grito chega mais longe).
   */
  private rememberSpeech(
    roomId: string,
    room: RoomEntity,
    speaker: MiniatureData,
    target: MiniatureData | undefined,
    text: string,
    shout = false,
    /** Fala que já é uma reação a outra: não gera nova reação (evita corrente). */
    isReaction = false
  ) {
    const radius = shout ? SPEECH_SHOUT_RADIUS : SPEECH_HEAR_RADIUS;
    const sceneId = this.sceneOfMini(room, speaker).id;
    const hearers = Object.values(room.miniatures || {})
      .map((mini) => mini as MiniatureData)
      .filter(
        (mini) =>
          mini.id !== speaker.id &&
          mini.id !== target?.id &&
          !mini.isPropOnly &&
          !this.isPlayerMini(mini) &&
          Number(mini.hp ?? 1) > 0 &&
          Math.hypot(mini.x - speaker.x, mini.z - speaker.z) <= radius &&
          this.sceneOfMini(room, mini).id === sceneId
      );
    this.npcDialogue.remember(roomId, speaker, target, text, hearers);
    this.noteSpeechBonds(roomId, room, speaker, target, text);
    this.maybeOrderSweep(roomId, room, speaker, target, text, hearers);
    if (!isReaction) this.maybeReactToOverheard(roomId, room, speaker, target, text, hearers);
  }

  /**
   * Quem está bem perto ouve tudo, como gente: o NPC mais próximo (que não era
   * o destinatário) pode comentar ou entrar na conversa. A IA decide se ele
   * tem algo a dizer; se não, fica calado.
   */
  private maybeReactToOverheard(
    roomId: string,
    room: RoomEntity,
    speaker: MiniatureData,
    target: MiniatureData | undefined,
    text: string,
    hearers: MiniatureData[]
  ) {
    if (this.overhearBusy.has(roomId)) return;
    const sponsor = this.pickSponsor(roomId, speaker);
    if (!sponsor) return;
    const now = Date.now();
    const controller = this.getNpcAi(roomId);
    const listener = hearers
      .filter(
        (m) =>
          m.aiControlled &&
          Math.hypot(m.x - speaker.x, m.z - speaker.z) <= SPEECH_REACT_RADIUS &&
          now >= (this.overhearNextAt.get(`${roomId}:${m.id}`) || 0)
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - speaker.x, a.z - speaker.z) - Math.hypot(b.x - speaker.x, b.z - speaker.z)
      )[0];
    if (!listener) return;
    // Só reage em voz alta se houver um jogador por perto na mesma cena.
    if (!this.hasHumanPlayerNear(roomId, room, listener, AMBIENT_PLAYER_HEAR_RADIUS)) return;
    // Papo entre NPCs puxa menos gente que um aventureiro falando.
    if (!this.isPlayerMini(speaker) && Math.random() > 0.4) return;
    if (!controller.glanceAt(listener.id, speaker.id, 8000)) return;

    this.overhearBusy.add(roomId);
    this.overhearNextAt.set(`${roomId}:${listener.id}`, now + OVERHEAR_COOLDOWN_MS);
    const sceneInfo = this.sceneOfMini(room, listener);
    const heard = `${speaker.name}${target ? ` para ${target.name}` : ''}: «${text}»`;
    this.npcDialogue
      .generate({
        roomId,
        userId: sponsor,
        speaker: listener,
        other: speaker,
        otherIsPlayer: this.isPlayerMini(speaker),
        scene: sceneInfo.scene,
        situation: 'overheard',
        overheard: heard,
        mapKnowledge: this.mapKnowledge(room, listener, sceneInfo.id),
        timeoutMs: 28000,
      })
      .then((reply) => {
        const clean = String(reply || '').trim();
        if (!clean || /sil[eê]ncio|^\.+$|^…$/i.test(clean)) return;
        const current = room.miniatures?.[listener.id] as MiniatureData | undefined;
        const currentSpeaker = room.miniatures?.[speaker.id] as MiniatureData | undefined;
        if (!current) return;
        const line = limitNpcSpeech(clean);
        this.broadcastSpeech(roomId, { miniId: current.id, text: line, sceneId: this.sceneOfMini(room, current).id });
        this.rememberSpeech(roomId, room, current, currentSpeaker, line, false, true);
      })
      .finally(() => this.overhearBusy.delete(roomId));
  }

  /**
   * Suspeita de ladrão/intruso chegou a um líder (contaram para ele, ele
   * mesmo falou, ou um jogador comentou perto): ele manda os subordinados
   * revistarem o mapa. Papo entre subordinados não dispara nada.
   */
  private maybeOrderSweep(
    roomId: string,
    room: RoomEntity,
    speaker: MiniatureData,
    target: MiniatureData | undefined,
    text: string,
    hearers: MiniatureData[]
  ) {
    const spoken = String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (!/(ladr|roub|furt|inimig|intrus|invasor|espia|espiao|assassin|bandid|suspeit|criminos|fugitiv)/.test(spoken)) return;
    const fromPlayer = this.isPlayerMini(speaker);
    const leaders = [speaker, target, ...(fromPlayer ? hearers : [])].filter(
      (mini): mini is MiniatureData =>
        Boolean(mini && mini.aiControlled && !this.isPlayerMini(mini) && isLeaderMini(mini))
    );
    if (leaders.length === 0) return;
    const controller = this.getNpcAi(roomId);
    for (const leader of leaders) {
      const squad = this.activateSquad(room, leader);
      if (squad.length === 0) continue;
      // O suspeito nunca é o próprio chefe nem um dos guardas dele
      // ("guardas, há um ladrão!" não acusa o "Guarda Real").
      const suspect = this.namedMini(room, text, [
        leader.id,
        ...squad.map((g) => g.id),
        ...(fromPlayer ? [speaker.id] : []),
      ]);
      controller.orderSweep(leader.id, suspect?.id);
    }
  }

  /**
   * Subordinados do líder no mapa dele. Quem está com a IA desligada é ligado
   * agora: sem isso os guardas não se mexem e a ordem se perde.
   */
  private activateSquad(room: RoomEntity, leader: MiniatureData): MiniatureData[] {
    const sceneOf = (m: MiniatureData) => this.sceneOfMini(room, m).id;
    const all = Object.values(room.miniatures || {}).map((m) => m as MiniatureData);
    const squad = squadCandidates(leader, all, sceneOf, true);
    let changed = false;
    for (const mini of squad) {
      if (mini.aiControlled) continue;
      mini.aiControlled = true;
      changed = true;
      this.broadcast(room.roomId, { type: 'mini:updated', payload: { id: mini.id, mini } });
    }
    if (changed) this.schedulePersistToPostgres(room.roomId);
    return squad;
  }

  /** Objeto do cenário citado pelo nome (porta, portão, baú...). */
  private namedProp(room: RoomEntity, text: string, sceneId: string): MiniatureData | undefined {
    const plain = (value: string) =>
      value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const spoken = plain(text);
    for (const raw of Object.values(room.miniatures || {})) {
      const mini = raw as MiniatureData;
      if (!mini.isPropOnly || this.sceneOfMini(room, mini).id !== sceneId) continue;
      const first = plain(String(mini.name || '')).split(/[^a-z0-9]+/).find((w) => w.length >= 3);
      if (first && new RegExp(`(^|[^a-z0-9])${first}([^a-z0-9]|$)`).test(spoken)) return mini;
    }
    return undefined;
  }

  /** Jogador pediu a um líder que dê uma ordem aos subordinados. */
  private handleSquadOrder(
    room: RoomEntity,
    npc: MiniatureData,
    player: MiniatureData,
    text: string,
    command: NpcActionIntent
  ): { applied: boolean; worldAction: string; fallback: string } {
    const kinds: Record<string, SquadOrderKind> = {
      'order-search': 'sweep',
      'order-arrest': 'arrest',
      'order-attack': 'attack',
      'order-escort': 'escort',
      'order-guard': 'guard',
      'order-release': 'release',
      'order-return': 'return',
    };
    const kind = kinds[command];
    if (!kind || !isLeaderMini(npc)) {
      return {
        applied: false,
        worldAction: 'A ordem não foi dada: você não comanda ninguém.',
        fallback: 'Eu? Não dou ordens a ninguém por aqui.',
      };
    }
    if (!npc.aiControlled) {
      npc.aiControlled = true;
      this.broadcast(room.roomId, { type: 'mini:updated', payload: { id: npc.id, mini: npc } });
      this.schedulePersistToPostgres(room.roomId);
    }
    const squad = this.activateSquad(room, npc);
    if (squad.length === 0) {
      return {
        applied: false,
        worldAction: 'A ordem não foi dada: não há guardas ou subordinados seus neste mapa.',
        fallback: 'Não tenho nenhum homem aqui para mandar.',
      };
    }
    const controller = this.getNpcAi(room.roomId);
    const sceneId = this.sceneOfMini(room, npc).id;
    const named = this.namedMini(room, text, [npc.id, ...squad.map((g) => g.id)]);
    const normalized = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const aboutMe = /(\bme\b|-me\b|\bmim\b|\beu\b)/.test(normalized);
    let target: MiniatureData | undefined;
    let spot: { x: number; z: number } | undefined;
    let where = '';

    if (kind === 'arrest' || kind === 'attack') {
      target = named;
      if (!target) {
        const last = controller.lastSuspectOf(npc.id);
        target = last ? (room.miniatures?.[last] as MiniatureData | undefined) : undefined;
      }
      if (!target) {
        return {
          applied: false,
          worldAction: 'A ordem não foi dada: você não sabe quem deve ser preso ou atacado.',
          fallback: kind === 'arrest' ? 'Prender quem? Diga o nome.' : 'Atacar quem? Diga o nome.',
        };
      }
    } else if (kind === 'escort') {
      target = named || (aboutMe ? player : npc);
    } else if (kind === 'guard') {
      const prop = this.namedProp(room, text, sceneId);
      const place = prop || named || (/\baqui\b/.test(normalized) ? player : npc);
      spot = { x: place.x, z: place.z };
      where = prop ? ` ${prop.name}` : named ? ` ${named.name}` : place === player ? ' este lugar' : ' você';
    } else if (kind === 'sweep') {
      target = named;
    }

    controller.orderSquad(npc.id, kind, target?.id, { spot });
    const who = target?.name || '';
    const n = squad.length;
    const texts: Record<SquadOrderKind, [string, string]> = {
      sweep: [
        who
          ? `Você ordenou aos seus ${n} subordinados que revistem cada canto atrás de ${who}.`
          : `Você ordenou aos seus ${n} subordinados que revistem cada canto do lugar.`,
        'Guardas! Revistem cada canto!',
      ],
      arrest: [
        `Você ordenou aos seus ${n} subordinados que prendam ${who}: se for NPC, dois guardas o levam à cadeia, um de cada lado.`,
        `Guardas! Prendam ${who}!`,
      ],
      attack: [`Você ordenou aos seus ${n} subordinados que ataquem ${who}.`, `Guardas! Acabem com ${who}!`],
      escort: [
        target?.id === npc.id
          ? `Você ordenou aos seus ${n} subordinados que escoltem você.`
          : `Você ordenou aos seus ${n} subordinados que escoltem ${who}.`,
        'Guardas, formem a escolta!',
      ],
      guard: [`Você ordenou aos seus ${n} subordinados que vigiem${where}.`, 'Guardas! Em posição de vigia!'],
      release: ['Você ordenou que soltem os presos.', 'Soltem o preso.'],
      return: [`Você dispensou seus ${n} subordinados de volta aos postos.`, 'Voltem aos seus postos!'],
    };
    return { applied: true, worldAction: texts[kind][0], fallback: texts[kind][1] };
  }

  /** Personagem citado pelo primeiro nome no texto (ignora os ids dados). */
  private namedMini(room: RoomEntity, text: string, excludeIds: string[]): MiniatureData | undefined {
    const plain = (value: string) =>
      value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const spoken = plain(text);
    for (const raw of Object.values(room.miniatures || {})) {
      const mini = raw as MiniatureData;
      if (mini.isPropOnly || excludeIds.includes(mini.id)) continue;
      const first = plain(String(mini.name || '')).split(/[^a-z0-9]+/).find((w) => w.length >= 3);
      if (first && new RegExp(`(^|[^a-z0-9])${first}([^a-z0-9]|$)`).test(spoken)) return mini;
    }
    return undefined;
  }

  /**
   * Laços para a "saudade": conversar direto aproxima os dois; um NPC citar
   * alguém pelo nome também (quem eles tanto falam).
   */
  private noteSpeechBonds(
    roomId: string,
    room: RoomEntity,
    speaker: MiniatureData,
    target: MiniatureData | undefined,
    text: string
  ) {
    const controller = this.getNpcAi(roomId);
    const isNpc = (mini?: MiniatureData) => Boolean(mini && !mini.isPropOnly && !this.isPlayerMini(mini));
    if (target && !target.isPropOnly) {
      if (isNpc(speaker)) controller.noteBond(speaker.id, target.id, 1);
      if (isNpc(target)) controller.noteBond(target.id, speaker.id, 1);
    }
    if (!isNpc(speaker)) return;
    const plain = (value: string) =>
      value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const spoken = plain(text);
    for (const raw of Object.values(room.miniatures || {})) {
      const mini = raw as MiniatureData;
      if (mini.id === speaker.id || mini.isPropOnly) continue;
      // Primeiro nome ("Aurencast (Paladino)" -> "aurencast"), com 3+ letras.
      const first = plain(String(mini.name || '')).split(/[^a-z0-9]+/).find((w) => w.length >= 3);
      if (!first) continue;
      if (new RegExp(`(^|[^a-z0-9])${first}([^a-z0-9]|$)`).test(spoken)) {
        controller.noteBond(speaker.id, mini.id, 0.5);
      }
    }
  }

  private npcMovementCommand(
    text: string
  ): NpcActionIntent | undefined {
    const normalized = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (
      /\b(va embora|vai embora|saia daqui|sai daqui|fuja|foge|suma daqui|desapareca daqui|deixe este lugar|vou acabar com voce|eu vou te matar|voce vai morrer|me deixe em paz|afaste[- ]?se de mim|pode se retirar|procure outro lugar|nao quero voce aqui|nao fique aqui|melhor voce ir|quero que voce va|sua presenca nao e bem[- ]?vinda)\b/.test(
        normalized
      )
    ) {
      return 'expel';
    }
    // Ordens para um líder repassar aos subordinados (a mais específica primeiro).
    if (/\b(solt(e|em|ar|arem|a)|libert(e|em|ar|arem|a)|liber(e|em))\b/.test(normalized)) return 'order-release';
    if (
      /\b(voltem (aos|para os|pros?) postos?|voltem ao posto|dispense (os|seus|teus) (guardas|homens|soldados)|recolham (os|seus) (guardas|homens)|voltem ao trabalho|retornem aos postos)\b/.test(
        normalized
      )
    ) {
      return 'order-return';
    }
    if (/\b(prend\w*|captur\w*|detenh\w*|detenham|algem\w*|aprision\w*|arreste\w*|levem .*(cela|cadeia|prisao|masmorra))/.test(normalized)) {
      return 'order-arrest';
    }
    if (/\b(ataquem|atacarem|matem|matarem|eliminem|acabem com|derrubem|ataquem[- ]n[oa]s?|mate[- ]?(o|a)|ataque (ele|ela))\b/.test(normalized)) {
      return 'order-attack';
    }
    if (
      /\b(vigiem|vigiar|vigie|guardem|montem guarda|fiquem de guarda|fiquem de vigia|protejam (a|o) (porta|portao|entrada|bau|sala|ponte|portal|cofre))\b/.test(
        normalized
      )
    ) {
      return 'order-guard';
    }
    if (/\b(escolt\w*|me protejam|protejam[- ]me|me acompanhem|acompanhem[- ]me|sigam[- ]me|me sigam)\b/.test(normalized)) {
      return 'order-escort';
    }
    if (
      /\b(mande|manda|ordene|ordena|chame|chama|reuna|convoque)\b.*\b(guardas|homens|soldados|tropas|capangas|subordinados|patrulha)\b/.test(
        normalized
      ) ||
      /\b(revistem|vasculhem|procurem em|facam uma busca|deem uma busca)\b/.test(normalized)
    ) {
      return 'order-search';
    }
    if (
      /\b(vamos pescar|bora pescar|va pescar|vai pescar|pesque|pesca comigo|pescar comigo|pescar juntos?|quer pescar|pode pescar|jogue a linha|joga a linha|vamos a pesca|pescaria juntos?)\b/.test(
        normalized
      )
    ) {
      return 'fish';
    }
    if (
      /\b(vamos minerar|bora minerar|va minerar|vai minerar|minere|minera comigo|minerar comigo|minerar juntos?|quer minerar|pode minerar|quebrar pedra|extrair minerio|bater na pedra|pegar minerio)\b/.test(
        normalized
      )
    ) {
      return 'mine';
    }
    if (
      /\b(durma|vai dormir|va dormir|pode dormir|deite[- ]?se|se deite|va se deitar|vai se deitar|descanse|va descansar|vai descansar|vamos descansar|bora descansar|descansar comigo|descansa comigo|pode descansar|precisa descansar|deveria descansar|tire um cochilo|va para a cama|use a cama|parece cansad[ao])\b/.test(
        normalized
      )
    ) {
      return 'rest';
    }
    // Entende o sentido mesmo sem uma frase pronta: pedido/sugestão + ideia
    // de pesca, mineração, descanso ou afastamento.
    const directedAtNpc = /\b(voce|vc|tu|te|seu|sua|acho que|quero que|vamos|bora)\b/.test(normalized);
    const suggestion = /\b(acho que|quero que|seria bom|seria melhor|melhor|deveria|precisa|pode|esta na hora|hora de|que tal|por favor|vamos|bora|quer)\b/.test(
      normalized
    );
    if (suggestion && /\b(pesc|pescari)\w*/.test(normalized)) return 'fish';
    if (suggestion && /\b(miner|mineri|picaret)\w*/.test(normalized)) return 'mine';
    const restIdea = /\b(dorm|sono|sonolent|cansad|descans|repous|cama|deit|cochil|relax)\w*/.test(normalized);
    if (suggestion && restIdea) return 'rest';
    const leaveIdea = /\b(ir|sair|partir|sumir|retirar|afastar|longe|fora|outro lugar)\b/.test(normalized);
    const rejection = /\b(nao quero|nao gosto|nao e bem[- ]?vind|me incomoda|me deixe|longe de mim|fora daqui)\b/.test(
      normalized
    );
    if ((directedAtNpc || suggestion) && ((suggestion && leaveIdea) || rejection)) return 'expel';
    if (
      /\b(saia do meu grupo|deixe meu grupo|abandone meu grupo|voce esta dispensado|esta dispensado|dispenso voce)\b/.test(
        normalized
      )
    ) {
      return 'dismiss';
    }
    if (
      /\b(quero te recrutar|quero recrutar voce|junte[- ]?se ao meu grupo|entre para o meu grupo|entre para meu grupo|venha para o meu grupo|venha para meu grupo|seja meu companheiro|seja minha companheira|junte[- ]?se a mim)\b/.test(
        normalized
      )
    ) {
      return 'recruit';
    }
    if (
      /\b(nao me siga|pare de me seguir|pare de seguir|deixe de me seguir|fique aqui|fica aqui|espere aqui|espera aqui)\b/.test(
        normalized
      )
    ) {
      return 'stop-follow';
    }
    if (
      /\b(me siga|me segue|siga[- ]?me|venha comigo|vem comigo|me acompanhe|acompanhe[- ]?me|ande comigo|anda comigo|va atras de mim|fique comigo|fica comigo)\b/.test(
        normalized
      )
    ) {
      return 'follow';
    }
    return undefined;
  }

  private isRomanticSpeech(text: string): boolean {
    const normalized = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return /\b(te amo|amo voce|gosto de voce|voce e lind[ao]|lind[ao]|meu amor|minha querida|meu querido|quero te beijar|beija[- ]?me|beijo|casar comigo|quer namorar|estou apaixonad[ao]|sou apaixonad[ao] por voce)\b/.test(
      normalized
    );
  }

  private isThreateningSpeech(text: string): boolean {
    const normalized = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    return /\b(vou te matar|vou matar voce|te mato|vou te atacar|vou atacar voce|vou acabar com voce|quebrar seus ossos|cortar sua cabeca|arrancar sua cabeca|morra|prepare-se para morrer|voce vai morrer|ameaca|isso e uma ameaca)\b/.test(
      normalized
    );
  }

  private isThreateningMini(mini: MiniatureData, enemy: MiniatureData): boolean {
    const sheet = (mini.sheet || {}) as Record<string, unknown>;
    const description = [
      mini.name,
      mini.aiDescription,
      sheet.raceOrType,
      sheet.classOrRole,
      sheet.equipment,
    ]
      .map((value) => String(value || ''))
      .join(' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const intimidatingWords = [
      'ameacador', 'intimidador', 'aterrorizante', 'monstruoso', 'barbaro', 'guerreiro',
      'cavaleiro', 'paladino', 'orc', 'ogro', 'demonio', 'machado', 'espadao', 'armadura pesada',
    ];
    const looksThreatening = intimidatingWords.some((word) => description.includes(word));
    const isLarge = Number(mini.scaleMultiplier || 1) >= 1.35;
    const playerPower = Number(mini.maxHp) || 0;
    const enemyPower = Number(enemy.maxHp) || 0;
    return looksThreatening || isLarge || (enemyPower > 0 && playerPower >= enemyPower * 1.5);
  }

  /**
   * Fala da IA dos NPCs. Algumas situacoes viram fala gerada pela IA do
   * jogador (com limite por mesa); o resto, e qualquer falha, usa a fala pronta.
   */
  private deliverAmbientSpeech(roomId: string, room: RoomEntity, line: NpcAiSpeech) {
    const speaker = room.miniatures?.[line.miniId] as MiniatureData | undefined;
    const other = line.otherId ? (room.miniatures?.[line.otherId] as MiniatureData | undefined) : undefined;
    const now = Date.now();
    const sponsor = speaker ? this.pickSponsor(roomId, other) : undefined;
    // Sem diálogos prontos/padrão: só fala o que a IA do provedor escrever.
    if (!speaker || !sponsor) return;
    // NPCs só geram falas ambiente quando estão perto do jogador na mesma cena.
    const maxHearRadius = line.shout ? AMBIENT_SHOUT_PLAYER_RADIUS : AMBIENT_PLAYER_HEAR_RADIUS;
    if (!this.hasHumanPlayerNear(roomId, room, speaker, maxHearRadius)) return;
    // Conversa de verdade (papo com alguém) também não pode ser cortada no meio.
    const priority = LLM_PRIORITY_SITUATIONS.has(line.situation) || (line.situation === 'chatter' && Boolean(other));
    const inFlight = this.ambientLlmInFlight.get(roomId) || 0;
    if (priority) {
      if (inFlight >= LLM_AMBIENT_MAX_TOTAL) return;
    } else {
      if (inFlight >= LLM_AMBIENT_MAX_CHAT || now < (this.ambientLlmNextAt.get(roomId) || 0)) return;
      this.ambientLlmNextAt.set(roomId, now + LLM_AMBIENT_GAP_MS);
    }
    this.ambientLlmInFlight.set(roomId, inFlight + 1);
    const sceneInfo = this.sceneOfMini(room, speaker!);
    const ambientBattles = this.recentBattles(roomId, sceneInfo.id, speaker!.id, other?.id || '');
    const nearby = Object.values(room.miniatures || {})
      .map((mini) => mini as MiniatureData)
      .filter(
        (mini) =>
          mini.id !== speaker!.id &&
          this.sceneOfMini(room, mini).id === sceneInfo.id &&
          Math.hypot(mini.x - speaker!.x, mini.z - speaker!.z) <= 8
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - speaker!.x, a.z - speaker!.z) -
          Math.hypot(b.x - speaker!.x, b.z - speaker!.z)
      )
      .slice(0, 12);
    this.npcDialogue
      .generate({
        roomId,
        userId: sponsor!,
        speaker: speaker!,
        other,
        otherIsPlayer: this.isPlayerMini(other),
        scene: sceneInfo.scene,
        situation: line.situation,
        nearby,
        mapKnowledge: this.mapKnowledge(room, speaker!, sceneInfo.id),
        battleHistory: ambientBattles.map(
          (event) => `${event.attackerName} atacou ${event.targetName} recentemente.`
        ),
        fearContext:
          other && this.isPlayerMini(other)
            ? this.fearAssessment(room, speaker!, other, sceneInfo.id, ambientBattles).text
            : undefined,
        // Briga pede resposta rapida; papo pode esperar um pouco mais (inclui Ollama local com 3D aberto).
        timeoutMs: line.shout ? 22000 : 32000,
      })
      .then((text) => {
        if (!text) return; // Sem resposta da IA: fica calado (nunca usa fala pronta).
        const finalText = limitNpcSpeech(text);
        // O personagem pode ter trocado de mapa enquanto a IA pensava.
        const current = room.miniatures?.[line.miniId] as MiniatureData | undefined;
        if (!current) return;
        this.broadcastSpeech(roomId, { ...line, text: finalText, sceneId: this.sceneOfMini(room, current).id });
        this.rememberSpeech(roomId, room, current, other, finalText, line.shout);
      })
      .finally(() => {
        const left = (this.ambientLlmInFlight.get(roomId) || 1) - 1;
        if (left > 0) this.ambientLlmInFlight.set(roomId, left);
        else this.ambientLlmInFlight.delete(roomId);
      });
  }

  /** Jogador clicou num NPC (npc:interact) ou falou com ele (npc:talk). */
  private async handleNpcConversation(
    session: ClientSession,
    room: RoomEntity,
    kind: 'npc:interact' | 'npc:talk',
    payload: { npcId?: string; playerMiniId?: string; text?: string }
  ) {
    const npc = payload.npcId ? (room.miniatures?.[payload.npcId] as MiniatureData | undefined) : undefined;
    const player = payload.playerMiniId
      ? (room.miniatures?.[payload.playerMiniId] as MiniatureData | undefined)
      : undefined;
    const skip = (reason: string) =>
      console.warn(`[IA NPC] ${kind} ignorado (${npc?.name || payload.npcId || '?'}): ${reason}`);
    if (!npc || !player || npc.id === player.id || npc.isPropOnly) {
      skip(!npc ? 'NPC não encontrado' : !player ? 'personagem do jogador não encontrado' : 'alvo inválido');
      return;
    }
    const npcScene = this.sceneOfMini(room, npc);
    const playerScene = this.sceneOfMini(room, player);
    if (npcScene.id !== playerScene.id) {
      skip(`cenas diferentes (${npcScene.id} x ${playerScene.id})`);
      return;
    }
    const talkDist = Math.hypot(npc.x - player.x, npc.z - player.z);
    if (talkDist > 5) {
      skip(`longe demais (${talkDist.toFixed(1)} casas, máx. 5)`);
      return;
    }

    // So fala pelo proprio personagem (o Mestre fala por qualquer um).
    const isGm = session.user.role === 'gm';
    const ownerName = String(player.ownerName || '').toLowerCase();
    if (!isGm && ownerName && ownerName !== session.user.name.toLowerCase()) {
      skip(`personagem pertence a ${player.ownerName}`);
      return;
    }

    const now = Date.now();
    if (session.npcTalkBusy) {
      // Se o jogador já digitou uma fala real (npc:talk), cancela na hora a saudação
      // ou resposta anterior presa no Ollama para responder à nova mensagem sem fila!
      if (kind === 'npc:talk') {
        session.npcTalkPending = { kind, payload };
        session.npcTalkAbort?.abort();
        console.log(`[IA NPC] nova fala para ${npc.name}: cancelando anterior para responder já`);
      } else if (!session.npcTalkPending) {
        session.npcTalkPending = { kind, payload };
      }
      return;
    }
    const talkAbort = new AbortController();
    session.npcTalkBusy = true;
    session.npcTalkAbort = talkAbort;
    session.npcTalkNextAt = now;

    try {
      const text = kind === 'npc:talk' ? String(payload.text || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (kind === 'npc:talk' && !text) return;
      let movementCommand = text ? this.npcMovementCommand(text) : undefined;
      if (!movementCommand && text && session.aiUserId) {
        movementCommand = await this.npcDialogue.detectActionIntent(session.aiUserId, text);
      }
      const romanticSpeech = Boolean(text && this.isRomanticSpeech(text));
      const controller = this.getNpcAi(room.roomId);
      const nearby = Object.values(room.miniatures || {})
        .filter((mini) => {
          const candidate = mini as MiniatureData;
          return (
            candidate.id !== npc.id &&
            this.sceneOfMini(room, candidate).id === npcScene.id &&
            Math.hypot(candidate.x - npc.x, candidate.z - npc.z) <= 8
          );
        })
        .map((mini) => mini as MiniatureData)
        .sort(
          (a, b) =>
            Math.hypot(a.x - npc.x, a.z - npc.z) - Math.hypot(b.x - npc.x, b.z - npc.z)
        )
        .slice(0, 12);
      const sceneMinis = Object.values(room.miniatures || {})
        .map((mini) => mini as MiniatureData)
        .filter((mini) => mini.id !== npc.id && this.sceneOfMini(room, mini).id === npcScene.id);
      const sceneTiles = (npcScene.scene?.tiles || room.tiles || {}) as RoomState['tiles'];
      const nearbyBed = sceneMinis.some(
        (mini) =>
          Boolean(mini.isPropOnly) &&
          Math.hypot(mini.x - npc.x, mini.z - npc.z) <= 24 &&
          /(^|[^a-z])(cama|bed|leito|colchao)([^a-z]|$)/i.test(`${mini.name || ''} ${mini.assetName || ''} ${mini.assetId || ''}`)
      );
      const hasFallbackRestSpot =
        nearbyBed ||
        sceneMinis.some(
          (mini) =>
            Boolean(mini.isPropOnly) &&
            /(cadeira|banco|banqueta|chair|bench|stool|fogueira|lareira|braseiro|campfire|brazier)/i.test(
              `${mini.name || ''} ${mini.assetName || ''} ${mini.assetId || ''}`
            )
        );
      const canFishInScene = controller.canOfferFish(npc, sceneMinis, sceneTiles, true);
      const canMineInScene = controller.canOfferMine(npc, sceneMinis, true);
      const battleEvents = this.recentBattles(room.roomId, npcScene.id, npc.id, player.id);
      const fear = this.fearAssessment(room, npc, player, npcScene.id, battleEvents);
      const battleHistory = battleEvents.map((event) => {
        const seconds = Math.max(1, Math.round((Date.now() - event.at) / 1000));
        const sceneName = String(this.getEffectiveScenes(room)[event.sceneId]?.name || event.sceneId);
        return `Há ${seconds < 60 ? `${seconds} segundos` : `${Math.round(seconds / 60)} minutos`}, ${event.attackerName} atacou ${event.targetName} em ${sceneName}.`;
      });
      const vendorLocked = isShopVendorMini(npc);
      const availableActions = vendorLocked
        ? [
            'Você é comerciante/ferreiro e NUNCA abandona sua loja ou forja. Você atende clientes, negocia preços, compra e vende itens sempre no seu posto.',
          ]
        : [
            '“me siga” ou “venha comigo”: começar a seguir o aventureiro.',
            '“fique aqui” ou “pare de me seguir”: parar de seguir.',
            '“quero te recrutar” ou “junte-se ao meu grupo”: entrar no grupo e acompanhar continuamente.',
            '“saia do meu grupo”: deixar o grupo e parar no local.',
            'Entender que o aventureiro quer que você vá embora: tentar fugir; funciona com medo, vida baixa ou ameaça.',
            ...(hasFallbackRestSpot
              ? ['Entender que o aventureiro quer que você durma ou descanse: ir descansar (se confiar nele).']
              : []),
            ...(canFishInScene
              ? ['“vamos pescar” ou “vai pescar”: ir pescar na margem ou no píer (se confiar no aventureiro).']
              : []),
            ...(canMineInScene
              ? ['“vamos minerar” ou “vai minerar”: ir minerar os veios de rocha próximos (se confiar no aventureiro).']
              : []),
            ...(isLeaderMini(npc)
              ? ['Você é líder: se suspeitar de ladrão, intruso ou inimigo, seus subordinados revistam cada canto do lugar e voltam para relatar.']
              : []),
          ];

      if (
        npc.aiControlled &&
        (!movementCommand ||
          movementCommand === 'rest' ||
          movementCommand === 'fish' ||
          movementCommand === 'mine')
      ) {
        controller.holdForConversation(npc.id, player.id, NPC_TALK_HOLD_MS);
      }
      if (text) {
        this.broadcastSpeech(room.roomId, { miniId: player.id, text, sceneId: playerScene.id }, false);
        this.rememberSpeech(room.roomId, room, player, npc, text);
        // Tudo que o jogador fala melhora ou piora a confiança/status deste NPC
        // e de quem ouve por perto!
        const impact = evaluateConversationSentiment(text, movementCommand);
        const isNeutralSmallTalk = Math.abs(impact.dTrust) <= 2 && impact.dFear <= 0;
        this.adjustRelationship(room, npc, player, impact, {
          minGapMs: isNeutralSmallTalk ? 8000 : 0,
        });
        if (Math.abs(impact.dTrust) >= 10) {
          for (const listener of nearby) {
            if (listener.isPropOnly || isHumanPlayerMini(listener) || listener.id === npc.id) continue;
            if (Math.hypot(listener.x - npc.x, listener.z - npc.z) > 6) continue;
            const relListenerNpc = clanRelation(listener, npc);
            const trustListenerNpc = getNpcRelationship(listener, npc).trust;
            if (relListenerNpc === 'same' || trustListenerNpc >= 25) {
              if (impact.dTrust < 0) {
                this.adjustRelationship(room, listener, player, {
                  dTrust: -8,
                  dRespect: -4,
                  reason: `Ouviu maltratar ${npc.name}`,
                });
              } else if (impact.dTrust > 0) {
                this.adjustRelationship(room, listener, player, {
                  dTrust: 4,
                  dRespect: 2,
                  reason: `Ouviu tratar bem ${npc.name}`,
                });
              }
            }
          }
        }
      }

      if (romanticSpeech) {
        const jealousCharacters = Object.values(room.miniatures || {})
          .map((mini) => mini as MiniatureData)
          .filter(
            (other) =>
              other.id !== npc.id &&
              other.id !== player.id &&
              other.aiControlled &&
              !other.isPropOnly &&
              !isShopVendorMini(other) &&
              Number(other.hp ?? 1) > 0 &&
              this.sceneOfMini(room, other).id === playerScene.id &&
              Math.hypot(other.x - player.x, other.z - player.z) <= 8 &&
              socialProfileOf(other).jealous
          )
          .sort(
            (a, b) =>
              Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z)
          )
          .slice(0, 2);
        const jealousUserId = session.aiUserId;
        jealousCharacters.forEach((other) => {
          if (!controller.seekAttention(other, player.id, playerScene.id)) return;
          if (!jealousUserId) return;
          // Ciúme também é fala da IA (sem frase pronta).
          void this.npcDialogue
            .generate({
              roomId: room.roomId,
              userId: jealousUserId,
              speaker: other,
              other: player,
              otherIsPlayer: true,
              scene: playerScene.scene,
              situation: 'chatter',
              socialContext: `Você sente ciúme: o aventureiro está dando atenção romântica a ${npc.name} bem na sua frente. Chame a atenção dele.`,
              timeoutMs: 9000,
            })
            .then((jealous) => {
              if (!jealous || !room.miniatures?.[other.id]) return;
              const jealousLine = limitNpcSpeech(jealous);
              this.broadcastSpeech(room.roomId, { miniId: other.id, text: jealousLine, sceneId: playerScene.id });
              this.rememberSpeech(room.roomId, room, other, player, jealousLine);
            });
        });
      }

      let worldAction: string | undefined;
      let commandFallback: string | undefined;
      let delayedExpulsion:
        | { controller: NpcAiController; npcId: string; playerId: string }
        | undefined;
      let delayedRest: { controller: NpcAiController; npcId: string; partnerId?: string } | undefined;
      let delayedFish: { controller: NpcAiController; npcId: string; partnerId?: string } | undefined;
      let delayedMine: { controller: NpcAiController; npcId: string; partnerId?: string } | undefined;
      if (fear.afraid && text && !movementCommand && this.isThreateningSpeech(text)) {
        commandFallback = 'Não quero outra batalha. Mantenha distância e diga logo o que deseja.';
      }
      if (movementCommand) {
        const belongsToOther = Boolean(
          npc.recruitedByUserId && npc.recruitedByUserId !== session.user.id && !isGm
        );
        const relToPlayer = getNpcRelationship(npc, player);
        const recruitedByPlayer = npc.recruitedPlayerMiniId === player.id;
        let applied = false;
        if (
          vendorLocked &&
          (movementCommand === 'follow' ||
            movementCommand === 'recruit' ||
            movementCommand === 'expel' ||
            movementCommand === 'rest' ||
            movementCommand === 'fish' ||
            movementCommand === 'mine' ||
            movementCommand === 'talk-to')
        ) {
          worldAction =
            'Você é comerciante/ferreiro e nunca abandona sua loja ou forja. Recuse sair do posto e continue atendendo clientes aqui.';
          commandFallback = 'Não posso abandonar a minha loja! Os negócios não param, estranho.';
        } else if (movementCommand === 'expel') {
          const maxHp = Number(npc.maxHp) || 0;
          const hp = Number(npc.hp ?? maxHp);
          const lowLife = maxHp > 0 && hp / maxHp <= 0.35;
          const threatening = this.isThreateningMini(player, npc);
          const rememberedAttack = battleEvents.some(
            (event) => event.attackerId === player.id && event.targetId === npc.id
          );
          const canExpel = !npc.recruitedByUserId && (lowLife || threatening || rememberedAttack);
          if (canExpel) {
            npc.aiControlled = true;
            applied = true;
            controller.holdBeforeExpulsion(npc.id, player.id, 25000);
            delayedExpulsion = { controller, npcId: npc.id, playerId: player.id };
            this.broadcast(room.roomId, {
              type: 'mini:updated',
              payload: { id: npc.id, mini: npc },
            });
            this.schedulePersistToPostgres(room.roomId);
            const reason = lowLife
              ? 'vida baixa'
              : rememberedAttack
                ? 'lembrança de ter sido atacado por este aventureiro'
                : 'aparência ameaçadora';
            worldAction = `A intimidação funcionou (${reason}). Termine esta fala parado e depois fuja pelo portal mais próximo para outro cenário, afastando-se de ${player.name}.`;
            commandFallback = 'Está bem! Não precisa me matar! Estou indo embora!';
          } else {
            worldAction = npc.recruitedByUserId
              ? 'A intimidação não foi aplicada porque você faz parte de um grupo.'
              : 'A intimidação falhou: sua vida não está baixa e o aventureiro não parece ameaçador para você.';
            commandFallback = npc.recruitedByUserId
              ? 'Não sou seu inimigo; já faço parte de um grupo.'
              : 'Não tenho medo de você. Não vou sair daqui.';
          }
        } else if (!belongsToOther && movementCommand === 'rest') {
          if (!npc.aiControlled) {
            worldAction = 'O pedido de descanso foi entendido, mas o controle de IA deste personagem está desligado.';
            commandFallback = 'Eu entendi, mas não consigo procurar um lugar para descansar agora.';
          } else if (!recruitedByPlayer && relToPlayer.trust < -10) {
            worldAction = `Você não confia em ${player.name} (${relToPlayer.attitude}, confiança ${relToPlayer.trust}) o suficiente para baixar a guarda e dormir perto dele. Recuse de forma firme.`;
            commandFallback = 'Não vou baixar a guarda e dormir perto de quem eu não confio.';
          } else if (!hasFallbackRestSpot) {
            worldAction = 'O pedido de descanso foi entendido, mas não há cama, banco ou fogueira disponível neste cenário.';
            commandFallback = 'Até descansaria, mas não vejo nenhum lugar para descansar por aqui.';
          } else {
            applied = true;
            delayedRest = { controller, npcId: npc.id, partnerId: player.id };
          }
        } else if (!belongsToOther && movementCommand === 'fish') {
          if (!npc.aiControlled) {
            worldAction = 'O convite para pescar foi entendido, mas o controle de IA deste personagem está desligado.';
            commandFallback = 'Até iria pescar, mas estou preso no lugar agora.';
          } else if (!recruitedByPlayer && relToPlayer.trust < 0) {
            worldAction = `Você não confia em ${player.name} (${relToPlayer.attitude}, confiança ${relToPlayer.trust}) para ir pescar junto. Recuse o convite e diga que ele precisa conquistar sua confiança primeiro.`;
            commandFallback = 'Não vou pescar com você ainda — mal te conheço e não confio em você.';
          } else if (!canFishInScene) {
            worldAction = 'Você aceitaria pescar, mas não há água nem ponto de pesca acessível neste cenário.';
            commandFallback = 'Boa ideia, mas não vejo água nem píer de pesca por aqui.';
          } else {
            applied = true;
            delayedFish = { controller, npcId: npc.id, partnerId: player.id };
            this.adjustRelationship(room, npc, player, {
              dTrust: 4,
              dRespect: 1,
              dFear: -2,
              reason: 'Convidou para pescar juntos',
            });
            worldAction = `Você confia em ${player.name} e aceitou ir pescar na margem/píer agora! Responda de forma animada e natural.`;
            commandFallback = `Combinado, ${player.name}! Vou pegar a vara e lançar a linha na água.`;
          }
        } else if (!belongsToOther && movementCommand === 'mine') {
          if (!npc.aiControlled) {
            worldAction = 'O convite para minerar foi entendido, mas o controle de IA deste personagem está desligado.';
            commandFallback = 'Até ajudaria a minerar, mas estou sem me mover agora.';
          } else if (!recruitedByPlayer && relToPlayer.trust < 0) {
            worldAction = `Você não confia em ${player.name} (${relToPlayer.attitude}, confiança ${relToPlayer.trust}) para minerar lado a lado. Recuse o convite até ganhar confiança.`;
            commandFallback = 'Não vou minerar ao seu lado sem confiar em você primeiro.';
          } else if (!canMineInScene) {
            worldAction = 'Você aceitaria minerar, mas não há veios de minério disponíveis neste cenário.';
            commandFallback = 'Eu toparia, mas não vejo nenhum veio de minério por aqui.';
          } else {
            applied = true;
            delayedMine = { controller, npcId: npc.id, partnerId: player.id };
            this.adjustRelationship(room, npc, player, {
              dTrust: 4,
              dRespect: 1,
              dFear: -2,
              reason: 'Convidou para minerar juntos',
            });
            worldAction = `Você confia em ${player.name} e aceitou ir minerar os veios de rocha agora! Responda de forma natural.`;
            commandFallback = `Fechado, ${player.name}! Vou pegar a picareta e quebrar esses veios.`;
          }
        } else if (!belongsToOther && movementCommand.startsWith('order-')) {
          const result = this.handleSquadOrder(room, npc, player, text, movementCommand);
          applied = result.applied;
          worldAction = result.worldAction;
          commandFallback = result.fallback;
        } else if (!belongsToOther && movementCommand === 'talk-to') {
          const partner = this.namedMini(room, text, [npc.id, player.id]);
          if (!npc.aiControlled) {
            worldAction = 'O pedido foi entendido, mas o controle de IA deste personagem está desligado.';
            commandFallback = 'Entendi, mas não posso sair daqui agora.';
          } else if (partner && controller.talkToByOrder(npc.id, partner.id)) {
            applied = true;
            worldAction = `Você vai procurar ${partner.name} para conversar, como o aventureiro pediu.`;
            commandFallback = `Certo, vou falar com ${partner.name}.`;
          } else {
            worldAction = 'Você não entendeu com quem deveria ir falar.';
            commandFallback = 'Falar com quem? Diga o nome.';
          }
        } else if (!belongsToOther && movementCommand === 'recruit') {
          npc.aiControlled = true;
          npc.recruitedByUserId = session.user.id;
          npc.recruitedByName = session.user.name;
          npc.recruitedPlayerMiniId = player.id;
          applied = controller.followByOrder(npc, player.id, npcScene.id);
          this.broadcast(room.roomId, {
            type: 'mini:updated',
            payload: { id: npc.id, mini: npc },
          });
          this.schedulePersistToPostgres(room.roomId);
        } else if (!belongsToOther && movementCommand === 'dismiss') {
          applied = controller.stopFollowingByOrder(npc.id, player.id);
          if (applied) {
            delete npc.recruitedByUserId;
            delete npc.recruitedByName;
            delete npc.recruitedPlayerMiniId;
            this.broadcast(room.roomId, {
              type: 'mini:updated',
              payload: { id: npc.id, mini: npc },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
        } else if (!belongsToOther && npc.aiControlled) {
          applied =
            movementCommand === 'follow'
              ? controller.followByOrder(npc, player.id, npcScene.id)
              : controller.stopFollowingByOrder(npc.id, player.id);
        }

        if (
          (vendorLocked &&
            (movementCommand === 'follow' ||
              movementCommand === 'recruit' ||
              movementCommand === 'expel' ||
              movementCommand === 'rest' ||
              movementCommand === 'fish' ||
              movementCommand === 'mine' ||
              movementCommand === 'talk-to')) ||
          movementCommand === 'expel' ||
          movementCommand === 'fish' ||
          movementCommand === 'mine' ||
          movementCommand === 'talk-to' ||
          movementCommand.startsWith('order-') ||
          (movementCommand === 'rest' && !applied && Boolean(worldAction))
        ) {
          // A resposta e o resultado já foram definidos acima.
        } else if (belongsToOther) {
          worldAction = `A ordem não foi executada: você já pertence ao grupo de ${npc.recruitedByName || 'outro jogador'}.`;
          commandFallback = `Já faço parte do grupo de ${npc.recruitedByName || 'outro aventureiro'}.`;
        } else if (applied && movementCommand === 'recruit') {
          worldAction = `Você entrou no grupo de ${player.name} e passou a segui-lo continuamente.`;
          commandFallback = `Aceito. Agora faço parte do seu grupo, ${player.name}.`;
        } else if (applied && movementCommand === 'dismiss') {
          worldAction = `Você saiu do grupo de ${player.name}, parou de segui-lo e ficou no local atual.`;
          commandFallback = 'Entendido. Deixarei o grupo e ficarei aqui.';
        } else if (applied && movementCommand === 'follow') {
          worldAction = `Você começou a seguir ${player.name} e continuará seguindo até ele mandar parar.`;
          commandFallback = `Certo, ${player.name}. Vou seguir você.`;
        } else if (applied && movementCommand === 'rest') {
          worldAction = 'Você entendeu a intenção de descansar. Após terminar de falar, procurará uma cama próxima e se deitará.';
          commandFallback = 'Boa ideia. Vou procurar uma cama e descansar um pouco.';
        } else if (applied) {
          worldAction = `Você parou de seguir ${player.name} e ficou no local atual.`;
          commandFallback = 'Certo. Vou esperar aqui.';
        } else {
          worldAction = npc.aiControlled
            ? 'A ordem não foi executada porque você está ocupado em combate.'
            : 'A ordem não foi executada. Para seguir sem recrutamento, o controle de IA precisa estar ligado.';
          commandFallback = npc.aiControlled
            ? 'Agora não posso; estou em combate.'
            : 'Ative meu controle de IA para eu seguir você.';
        }
      }

      const isMonster = Boolean(npc.sheet?.isMonster);
      const userId =
        session.aiUserId ||
        (this.hasServerFallbackAi() ? '__server_default__' : undefined);
      const useLlm = Boolean(userId && (await this.npcDialogue.canGenerate(userId)));

      let line: string | null = null;
      if (useLlm) {
        // "..." enquanto a IA pensa; a resposta substitui o balao.
        this.broadcastSpeech(room.roomId, { miniId: npc.id, text: '…', sceneId: npcScene.id });
        line = await this.npcDialogue.generate({
          roomId: room.roomId,
          userId: userId!,
          speaker: npc,
          other: player,
          otherIsPlayer: true,
          scene: npcScene.scene,
          situation: text ? 'playerTalk' : 'playerGreet',
          playerText: text || undefined,
          worldAction,
          nearby,
          availableActions,
          mapKnowledge: this.mapKnowledge(room, npc, npcScene.id),
          battleHistory,
          fearContext: fear.text,
          socialContext: romanticSpeech
            ? 'O aventureiro está falando romanticamente com você. Reaja de acordo com sua personalidade.'
            : undefined,
          replyHint: commandFallback,
          // IA local (com o 3D aberto na iGPU): folga para nunca cancelar uma fala no meio.
          timeoutMs: 35000,
          signal: talkAbort.signal,
        });
      }
      if (talkAbort.signal.aborted) return;
      // Só fala o que a IA do provedor escreveu; sem resposta, fica calado
      // (a ação pedida acontece do mesmo jeito).
      line = line ? limitNpcSpeech(line) : null;

      const current = room.miniatures?.[npc.id] as MiniatureData | undefined;
      if (!current) return;
      if (!line) {
        console.warn(`[IA NPC] ${npc.name} ficou em silêncio (provedor de IA indisponível ou sem chave).`);
      }

      if (line) {
        console.log(`[IA NPC] ${current.name} respondeu: "${line}"`);
        this.broadcastSpeech(room.roomId, {
          miniId: npc.id,
          text: line,
          sceneId: this.sceneOfMini(room, current).id,
          voice: voiceFor(current, isMonster ? 'growl' : 'greet'),
          talk: true,
        });
        this.rememberSpeech(room.roomId, room, current, player, line);
      }
      if (delayedExpulsion) {
        // Mesma duração usada pelo balão no frontend. A fuga só começa
        // quando a última palavra já saiu da tela.
        const speechDurationMs = Math.min(6500, 2400 + Array.from(line || '').length * 55);
        const { controller, npcId, playerId } = delayedExpulsion;
        setTimeout(() => {
          if (room.miniatures?.[npcId]) controller.expelByThreat(npcId, playerId);
        }, speechDurationMs);
      }
      if (delayedRest) {
        const speechDurationMs = Math.min(4500, 1800 + Array.from(line || '').length * 45);
        const { controller, npcId, partnerId } = delayedRest;
        setTimeout(() => {
          if (room.miniatures?.[npcId]) controller.restByOrder(npcId, partnerId);
        }, speechDurationMs);
      }
      if (delayedFish) {
        const speechDurationMs = Math.min(4500, 1800 + Array.from(line || '').length * 45);
        const { controller, npcId, partnerId } = delayedFish;
        setTimeout(() => {
          if (room.miniatures?.[npcId]) controller.fishByOrder(npcId, partnerId);
        }, speechDurationMs);
      }
      if (delayedMine) {
        const speechDurationMs = Math.min(4500, 1800 + Array.from(line || '').length * 45);
        const { controller, npcId, partnerId } = delayedMine;
        setTimeout(() => {
          if (room.miniatures?.[npcId]) controller.mineByOrder(npcId, partnerId);
        }, speechDurationMs);
      }
      if (
        current.aiControlled &&
        (!movementCommand ||
          movementCommand === 'rest' ||
          movementCommand === 'fish' ||
          movementCommand === 'mine')
      ) {
        controller.holdForConversation(current.id, player.id, NPC_TALK_HOLD_MS);
      }
    } finally {
      if (session.npcTalkAbort === talkAbort) {
        session.npcTalkAbort = undefined;
      }
      session.npcTalkBusy = false;
      const pending = session.npcTalkPending;
      session.npcTalkPending = undefined;
      if (pending) void this.handleNpcConversation(session, room, pending.kind, pending.payload);
    }
  }

  private send(client: WebSocket, message: any) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(message));
    }
  }

  private broadcast(roomId: string, message: any, except?: unknown) {
    const clients = this.roomClients.get(roomId);
    if (clients) {
      const payload = JSON.stringify(message);
      for (const session of clients) {
        if (session === except) continue;
        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.send(payload);
        }
      }
    }
  }
}
