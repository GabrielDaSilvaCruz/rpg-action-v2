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
  isLeaderMini,
  NpcAiController,
  NpcAiSpeech,
  SquadOrderKind,
  squadCandidates,
} from './npc-ai/npc-ai.controller';
import { NpcActionIntent, NpcDialogueService, ThinkOption } from './npc-ai/npc-dialogue.service';
import { profileOf, socialProfileOf, SpeechSituation, voiceFor } from './npc-ai/npc-personality';
import { canMiniOccupy } from './npc-ai/collision';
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
/** Intervalo minimo entre falas de papo geradas por mesa (economiza a chave do jogador). */
const LLM_AMBIENT_GAP_MS = 8000;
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
  private saveTimers = new Map<string, NodeJS.Timeout>();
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
      // Sem IA do provedor na mesa, os NPCs não andam à toa: só observam.
      controller.setThinking(Boolean(this.pickSponsor(roomId)));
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

      for (const atk of controller.drainAttacks()) {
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

      if (moves.length === 0) continue;

      for (const mv of moves) {
        const mini = miniatures[mv.id];
        if (!mini) continue;
        mini.x = mv.x;
        mini.z = mv.z;
        mini.rotationY = mv.rotationY;
        mini.sceneId = mv.sceneId;
        if (mv.pose) {
          mini.pose = mv.pose;
          mini.restingOnId = mv.restingOnId ?? null;
          mini.restingSlot = mv.restingSlot ?? null;
        }
        this.broadcast(roomId, {
          type: 'mini:moved',
          payload: { id: mv.id, x: mv.x, z: mv.z, rotationY: mv.rotationY, sceneId: mv.sceneId },
        });
        if (mv.pose) {
          this.broadcast(roomId, {
            type: 'mini:updated',
            payload: { id: mv.id, mini },
          });
        }
      }
      // Nao reinicia um salvamento ja agendado: com a IA andando sem parar, o
      // debounce normal nunca chegaria a gravar.
      if (!this.saveTimers.has(roomId)) this.schedulePersistToPostgres(roomId);
    }
  }

  private schedulePersistToPostgres(roomId: string) {
    const existing = this.saveTimers.get(roomId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(async () => {
      this.saveTimers.delete(roomId);
      const room = this.liveRooms.get(roomId);
      if (room) {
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
        }
      }
    }, 500);

    this.saveTimers.set(roomId, timer);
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
      } else {
        const defaultSceneId = 'scene-default';
        room = {
          id: 'room-' + id,
          roomId: id,
          title: `Mesa ${id}`,
          presetName: 'dungeon-gate',
          cols: 20,
          rows: 20,
          tiles: {},
          miniatures: {},
          annotations: {},
          scenes: {
            [defaultSceneId]: {
              id: defaultSceneId,
              name: 'Portão da Masmorra',
              presetName: 'dungeon-gate',
              cols: 20,
              rows: 20,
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
      const sceneName =
        room.presetName === 'tavern'
          ? 'Taverna'
          : room.presetName === 'crypt'
          ? 'Cripta Nórdica'
          : room.presetName === 'arena'
          ? 'Pico dos Dragões'
          : 'Mapa Principal';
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
            this.broadcast(room.roomId, {
              type: 'mini:moved',
              payload: { id, x, z, rotationY: room.miniatures[id].rotationY, sceneId: room.miniatures[id].sceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'mini:update': {
          const { id, patch } = msg.payload || {};
          if (id && room.miniatures[id]) {
            room.miniatures[id] = { ...room.miniatures[id], ...patch };
            this.broadcast(room.roomId, {
              type: 'mini:updated',
              payload: { id, patch, mini: room.miniatures[id] },
            });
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

        case 'mini:sheet': {
          const { id, sheet, name, hp, maxHp, ownerName } = msg.payload || {};
          if (id && room.miniatures[id]) {
            if (sheet) room.miniatures[id].sheet = sheet;
            if (name !== undefined) room.miniatures[id].name = name;
            if (hp !== undefined) room.miniatures[id].hp = hp;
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
          const sceneExisting =
            annId && room.scenes?.[targetSceneId]?.annotations?.[annId];
          const existing =
            sceneExisting || (annId && room.annotations[annId]) || msg.payload?.annotation;
          if (existing && annId) {
            const updated = {
              ...existing,
              ...(msg.payload.patch || msg.payload.annotation || {}),
              id: annId,
            };
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]) {
              if (!room.scenes[targetSceneId].annotations) room.scenes[targetSceneId].annotations = {};
              room.scenes[targetSceneId].annotations[annId] = updated;
            }
            if (!msg.payload.sceneId || targetSceneId === room.activeSceneId) {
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
            const targetSceneId = msg.payload.sceneId || session.user.currentSceneId || room.activeSceneId || 'scene-default';
            if (room.scenes && targetSceneId && room.scenes[targetSceneId]?.annotations) {
              delete room.scenes[targetSceneId].annotations[msg.payload.id];
            }
            delete room.annotations[msg.payload.id];
            this.broadcast(room.roomId, {
              type: 'annotation:deleted',
              payload: { id: msg.payload.id, sceneId: targetSceneId },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'map:preset':
        case 'map:restore':
        case 'room:preset': {
          if (msg.payload) {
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
            }
            if (msg.payload.tiles && (!msg.payload.sceneId || msg.payload.sceneId === room.activeSceneId)) room.tiles = msg.payload.tiles;
            if (msg.payload.miniatures) room.miniatures = msg.payload.miniatures;
            if (msg.payload.annotations && (!msg.payload.sceneId || msg.payload.sceneId === room.activeSceneId)) room.annotations = msg.payload.annotations;
            if (msg.payload.cols) {
              room.cols = Math.max(4, Math.min(32, Math.round(Number(msg.payload.cols) || 20)));
            }
            if (msg.payload.rows) {
              room.rows = Math.max(4, Math.min(32, Math.round(Number(msg.payload.rows) || 20)));
            }

            this.broadcast(room.roomId, {
              type: 'map:restored',
              payload: {
                presetName: room.presetName,
                sceneId: targetSceneId,
                scenes: room.scenes,
                tiles: room.tiles,
                miniatures: room.miniatures,
                annotations: room.annotations,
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

        case 'attack:trigger': {
          if (msg.payload?.effect) {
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

        case 'combat:start': {
          const entries: any[] = [];
          for (const mini of Object.values(room.miniatures || {})) {
            if (mini && mini.id && !mini.isPropOnly) {
              const sheet = (mini as any).sheet;
              const bonus = Number.isFinite(sheet?.initiativeBonus)
                ? Number(sheet.initiativeBonus)
                : 0;
              const isMonster = Boolean(
                sheet?.isMonster ||
                  ['goblin', 'skeleton', 'orc', 'beholder', 'mimic', 'dragon', 'golem'].includes(
                    (mini as any).builtinKind
                  )
              );
              entries.push({
                id: mini.id,
                miniId: mini.id,
                name: mini.name || 'Combatente',
                isMonster,
                initiative: 0,
                bonus,
                roll: 0,
                hasRolled: false,
                color: (mini as any).color || '#f59e0b',
                hp: (mini as any).hp,
                maxHp: (mini as any).maxHp,
                ownerName: (mini as any).ownerName || '',
              });
            }
          }
          room.combat = {
            active: true,
            round: 1,
            turnIndex: 0,
            entries,
            lastUpdated: Date.now(),
          };
          this.broadcast(room.roomId, {
            type: 'combat:updated',
            payload: { combat: room.combat },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'combat:roll': {
          if (!room.combat || !room.combat.entries) break;
          const miniId = msg.payload?.miniId;
          const entry = room.combat.entries.find((e: any) => e.miniId === miniId || e.id === miniId);
          if (entry) {
            const isGm = session.user.role === 'gm';
            const mini = room.miniatures?.[entry.miniId || entry.id];
            const isOwner =
              !entry.isMonster &&
              ((entry.ownerName && entry.ownerName.toLowerCase() === session.user.name.toLowerCase()) ||
               (mini?.ownerName && mini.ownerName.toLowerCase() === session.user.name.toLowerCase()) ||
               (!mini?.ownerName && !isGm && mini?.name?.toLowerCase() === session.user.name.toLowerCase()));

            if (!isGm && !isOwner) {
              session.ws.send(JSON.stringify({
                type: 'error',
                payload: { message: 'Você só pode rolar a iniciativa do seu próprio personagem!' }
              }));
              break;
            }

            const d20 = 1 + Math.floor(Math.random() * 20);
            entry.roll = d20;
            entry.initiative = d20 + (entry.bonus || 0);
            entry.hasRolled = true;

            const roll = {
              id: Math.random().toString(36).substring(2, 9),
              userName: `Iniciativa: ${entry.name}`,
              color: entry.color || session.user.color || '#f59e0b',
              die: 20,
              result: d20,
              modifier: entry.bonus || 0,
              total: entry.initiative,
              timestamp: Date.now(),
            };
            room.recentRolls = [roll, ...(room.recentRolls || [])].slice(0, 50);
            this.broadcast(room.roomId, {
              type: 'dice:rolled',
              payload: { roll },
            });

            // Reordenar decrescente: rolados primeiro por iniciativa, não rolados depois
            room.combat.entries.sort((a: any, b: any) => {
              if (a.hasRolled && !b.hasRolled) return -1;
              if (!a.hasRolled && b.hasRolled) return 1;
              if (b.initiative !== a.initiative) return b.initiative - a.initiative;
              return (b.bonus || 0) - (a.bonus || 0);
            });

            this.broadcast(room.roomId, {
              type: 'combat:updated',
              payload: { combat: room.combat },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'combat:roll_monsters': {
          if (!room.combat || !room.combat.entries) break;
          if (session.user.role !== 'gm') break;
          for (const entry of room.combat.entries) {
            if (entry.isMonster && !entry.hasRolled) {
              const d20 = 1 + Math.floor(Math.random() * 20);
              entry.roll = d20;
              entry.initiative = d20 + (entry.bonus || 0);
              entry.hasRolled = true;
            }
          }
          room.combat.entries.sort((a: any, b: any) => {
            if (a.hasRolled && !b.hasRolled) return -1;
            if (!a.hasRolled && b.hasRolled) return 1;
            if (b.initiative !== a.initiative) return b.initiative - a.initiative;
            return (b.bonus || 0) - (a.bonus || 0);
          });
          this.broadcast(room.roomId, {
            type: 'combat:updated',
            payload: { combat: room.combat },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'combat:roll_all': {
          if (!room.combat || !room.combat.entries) break;
          for (const entry of room.combat.entries) {
            const d20 = 1 + Math.floor(Math.random() * 20);
            entry.roll = d20;
            entry.initiative = d20 + (entry.bonus || 0);
            entry.hasRolled = true;
          }
          // Reordenar decrescente por iniciativa
          room.combat.entries.sort((a: any, b: any) => {
            if (b.initiative !== a.initiative) return b.initiative - a.initiative;
            return (b.bonus || 0) - (a.bonus || 0);
          });
          room.combat.turnIndex = 0;

          const roll = {
            id: Math.random().toString(36).substring(2, 9),
            userName: `${session.user.name} rolou Iniciativa Geral`,
            color: session.user.color || '#f59e0b',
            die: 20,
            result: room.combat.entries[0]?.roll || 10,
            modifier: room.combat.entries[0]?.bonus || 0,
            total: room.combat.entries[0]?.initiative || 10,
            timestamp: Date.now(),
          };
          room.recentRolls = [roll, ...(room.recentRolls || [])].slice(0, 50);
          this.broadcast(room.roomId, {
            type: 'dice:rolled',
            payload: { roll },
          });

          this.broadcast(room.roomId, {
            type: 'combat:updated',
            payload: { combat: room.combat },
          });
          this.schedulePersistToPostgres(room.roomId);
          break;
        }

        case 'combat:next_turn': {
          if (room.combat && room.combat.entries && room.combat.entries.length > 0) {
            const nextIdx = room.combat.turnIndex + 1;
            if (nextIdx >= room.combat.entries.length) {
              room.combat.turnIndex = 0;
              room.combat.round = (room.combat.round || 1) + 1;
            } else {
              room.combat.turnIndex = nextIdx;
            }
            this.broadcast(room.roomId, {
              type: 'combat:updated',
              payload: { combat: room.combat },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'combat:prev_turn': {
          if (room.combat && room.combat.entries && room.combat.entries.length > 0) {
            if (room.combat.turnIndex > 0) {
              room.combat.turnIndex -= 1;
            } else {
              room.combat.turnIndex = room.combat.entries.length - 1;
              room.combat.round = Math.max(1, (room.combat.round || 1) - 1);
            }
            this.broadcast(room.roomId, {
              type: 'combat:updated',
              payload: { combat: room.combat },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'combat:set_turn': {
          if (room.combat && typeof msg.payload?.turnIndex === 'number') {
            room.combat.turnIndex = Math.max(
              0,
              Math.min(room.combat.entries.length - 1, msg.payload.turnIndex)
            );
            this.broadcast(room.roomId, {
              type: 'combat:updated',
              payload: { combat: room.combat },
            });
            this.schedulePersistToPostgres(room.roomId);
          }
          break;
        }

        case 'combat:end': {
          room.combat = null;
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
    speech: { miniId: string; text: string; sceneId: string; shout?: boolean; voice?: string },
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
      },
    });
  }

  /**
   * Conta que paga a fala gerada: o jogador dono de quem esta na conversa,
   * senao o Mestre, senao qualquer um logado na mesa.
   */
  private pickSponsor(roomId: string, other?: MiniatureData): string | undefined {
    const sessions = [...(this.roomClients.get(roomId) || [])].filter((c) => c.aiUserId);
    if (sessions.length === 0) return undefined;
    const ownerName = String(other?.ownerName || '').toLowerCase();
    const owner = ownerName ? sessions.find((c) => c.user.name.toLowerCase() === ownerName) : undefined;
    const gm = sessions.find((c) => c.user.role === 'gm');
    return (owner || gm || sessions[0]).aiUserId;
  }

  private isPlayerMini(mini?: MiniatureData) {
    return Boolean(mini && !mini.isPropOnly && !mini.aiControlled && !mini.sheet?.isMonster && mini.ownerName !== '__GM__');
  }

  /** Uma decisão por vez: o próximo NPC da fila pensa no que fazer. */
  private pumpThinking(roomId: string, room: RoomEntity, controller: NpcAiController) {
    if (this.thinkBusy.has(roomId) || Date.now() < (this.thinkNextAt.get(roomId) || 0)) return;
    const queue = this.thinkQueue.get(roomId);
    if (!queue?.length) return;
    const npcId = queue.shift()!;
    const npc = room.miniatures?.[npcId] as MiniatureData | undefined;
    const sponsor = this.pickSponsor(roomId);
    if (!npc || !npc.aiControlled || !sponsor) {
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
      .filter((m) => !m.isPropOnly && Number(m.hp ?? 1) > 0)
      .slice(0, 8)
      .map((m, i) => {
        const kind = this.isPlayerMini(m) ? 'aventureiro' : m.sheet?.isMonster ? 'monstro' : 'morador';
        const role = String((m.sheet as Record<string, unknown> | undefined)?.classOrRole || '').slice(0, 30);
        return {
          code: `P${i + 1}`,
          id: m.id,
          label: `${m.name} (${kind}${role ? `, ${role}` : ''}, ${distLabel(m)}) — ${controller.activityOf(m.id, minis)}`,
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
      .map((m, i) => ({ code: `O${i + 1}`, id: m.id, label: `${m.name} (${distLabel(m)})` }));
    const hasBed = near.some((m) => m.isPropOnly && /(^|[^a-z])(cama|bed|leito)([^a-z]|$)/i.test(`${m.name} ${m.assetId || ''}`));
    const annotations = (sceneInfo.scene?.annotations || room.annotations || {}) as Record<string, { kind?: string }>;
    const canLeave = Boolean(npc.aiUsePortals) && Object.values(annotations).some((a) => a?.kind === 'portal');
    const battles = this.recentBattles(roomId, sceneInfo.id, npc.id, '').map(
      (event) => `${event.attackerName} atacou ${event.targetName}.`
    );

    this.npcDialogue
      .think({
        roomId,
        userId: sponsor,
        speaker: npc,
        scene: sceneInfo.scene,
        people,
        objects,
        canLeave,
        hasBed,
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
        if (result.say) {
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
        timeoutMs: 9000,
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
      /\b(durma|vai dormir|va dormir|pode dormir|deite[- ]?se|se deite|va se deitar|vai se deitar|descanse|va descansar|vai descansar|pode descansar|precisa descansar|deveria descansar|tire um cochilo|va para a cama|use a cama|parece cansad[ao])\b/.test(
        normalized
      )
    ) {
      return 'rest';
    }
    // Entende o sentido mesmo sem uma frase pronta: pedido/sugestão + ideia
    // de descanso ou de afastamento. Perguntas neutras como "onde fica a cama?"
    // não acionam nada.
    const directedAtNpc = /\b(voce|vc|tu|te|seu|sua|acho que|quero que)\b/.test(normalized);
    const suggestion = /\b(acho que|quero que|seria bom|seria melhor|melhor|deveria|precisa|pode|esta na hora|hora de|que tal|por favor)\b/.test(
      normalized
    );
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
    // Sem frase pronta: só fala o que a IA do provedor escrever.
    if (!speaker || !sponsor) return;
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
    this.npcDialogue
      .generate({
        roomId,
        userId: sponsor!,
        speaker: speaker!,
        other,
        otherIsPlayer: this.isPlayerMini(other),
        scene: sceneInfo.scene,
        situation: line.situation,
        mapKnowledge: this.mapKnowledge(room, speaker!, sceneInfo.id),
        battleHistory: ambientBattles.map(
          (event) => `${event.attackerName} atacou ${event.targetName} recentemente.`
        ),
        fearContext:
          other && this.isPlayerMini(other)
            ? this.fearAssessment(room, speaker!, other, sceneInfo.id, ambientBattles).text
            : undefined,
        // Briga pede resposta rapida; papo pode esperar um pouco mais.
        timeoutMs: line.shout ? 5000 : 9000,
      })
      .then((text) => {
        if (!text) return; // IA não respondeu: fica calado.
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
    if (!npc || !player || npc.id === player.id || npc.isPropOnly) return;
    const npcScene = this.sceneOfMini(room, npc);
    const playerScene = this.sceneOfMini(room, player);
    if (npcScene.id !== playerScene.id || Math.hypot(npc.x - player.x, npc.z - player.z) > 5) return;

    // So fala pelo proprio personagem (o Mestre fala por qualquer um).
    const isGm = session.user.role === 'gm';
    const ownerName = String(player.ownerName || '').toLowerCase();
    if (!isGm && ownerName && ownerName !== session.user.name.toLowerCase()) return;

    const now = Date.now();
    if (session.npcTalkBusy || now < (session.npcTalkNextAt || 0)) return;
    session.npcTalkBusy = true;
    session.npcTalkNextAt = now + 1500;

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
      const nearbyBed = Object.values(room.miniatures || {})
        .map((mini) => mini as MiniatureData)
        .some(
          (mini) =>
            Boolean(mini.isPropOnly) &&
            this.sceneOfMini(room, mini).id === npcScene.id &&
            Math.hypot(mini.x - npc.x, mini.z - npc.z) <= 12 &&
            /(^|[^a-z])(cama|bed|leito|colchao)([^a-z]|$)/i.test(`${mini.name || ''} ${mini.assetName || ''} ${mini.assetId || ''}`)
        );
      const battleEvents = this.recentBattles(room.roomId, npcScene.id, npc.id, player.id);
      const fear = this.fearAssessment(room, npc, player, npcScene.id, battleEvents);
      const battleHistory = battleEvents.map((event) => {
        const seconds = Math.max(1, Math.round((Date.now() - event.at) / 1000));
        const sceneName = String(this.getEffectiveScenes(room)[event.sceneId]?.name || event.sceneId);
        return `Há ${seconds < 60 ? `${seconds} segundos` : `${Math.round(seconds / 60)} minutos`}, ${event.attackerName} atacou ${event.targetName} em ${sceneName}.`;
      });
      const availableActions = [
        '“me siga” ou “venha comigo”: começar a seguir o aventureiro.',
        '“fique aqui” ou “pare de me seguir”: parar de seguir.',
        '“quero te recrutar” ou “junte-se ao meu grupo”: entrar no grupo e acompanhar continuamente.',
        '“saia do meu grupo”: deixar o grupo e parar no local.',
        'Entender que o aventureiro quer que você vá embora: tentar fugir; funciona com medo, vida baixa ou ameaça.',
        ...(nearbyBed ? ['Entender que o aventureiro quer que você durma ou descanse: procurar uma vaga na cama próxima.'] : []),
        ...(isLeaderMini(npc)
          ? ['Você é líder: se suspeitar de ladrão, intruso ou inimigo, seus subordinados revistam cada canto do lugar e voltam para relatar.']
          : []),
      ];

      if (npc.aiControlled && (!movementCommand || movementCommand === 'rest')) {
        controller.holdForConversation(npc.id, player.id, NPC_TALK_HOLD_MS);
      }
      if (text) {
        this.broadcastSpeech(room.roomId, { miniId: player.id, text, sceneId: playerScene.id }, false);
        this.rememberSpeech(room.roomId, room, player, npc, text);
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
      let delayedRest: { controller: NpcAiController; npcId: string } | undefined;
      if (fear.afraid && text && !movementCommand) {
        commandFallback = 'Não quero outra batalha. Mantenha distância e diga logo o que deseja.';
      }
      if (movementCommand) {
        const belongsToOther = Boolean(
          npc.recruitedByUserId && npc.recruitedByUserId !== session.user.id && !isGm
        );
        let applied = false;
        if (movementCommand === 'expel') {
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
            commandFallback = 'Eu entendi, mas não consigo procurar uma cama agora.';
          } else if (!nearbyBed) {
            worldAction = 'O pedido de descanso foi entendido, mas não há uma cama livre ou próxima neste cenário.';
            commandFallback = 'Até descansaria, mas não vejo uma cama próxima.';
          } else {
            applied = true;
            delayedRest = { controller, npcId: npc.id };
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

        if (movementCommand === 'expel' || movementCommand === 'talk-to' || movementCommand.startsWith('order-')) {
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
      const userId = session.aiUserId;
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
          timeoutMs: 15000,
        });
      }
      // Só fala o que a IA do provedor escreveu; sem resposta, fica calado
      // (a ação pedida acontece do mesmo jeito).
      line = line ? limitNpcSpeech(line) : null;

      const current = room.miniatures?.[npc.id] as MiniatureData | undefined;
      if (!current) return;
      if (line) {
        this.broadcastSpeech(room.roomId, {
          miniId: npc.id,
          text: line,
          sceneId: this.sceneOfMini(room, current).id,
          voice: voiceFor(current, isMonster ? 'growl' : 'greet'),
        });
        this.rememberSpeech(room.roomId, room, current, player, line);
      } else {
        console.warn(`[IA NPC] ${npc.name} ficou calado: a IA do provedor não respondeu a tempo.`);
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
        const speechDurationMs = Math.min(6500, 2400 + Array.from(line || '').length * 55);
        const { controller, npcId } = delayedRest;
        setTimeout(() => {
          if (room.miniatures?.[npcId]) controller.restByOrder(npcId);
        }, speechDurationMs);
      }
      if (current.aiControlled && (!movementCommand || movementCommand === 'rest')) {
        controller.holdForConversation(current.id, player.id, NPC_TALK_HOLD_MS);
      }
    } finally {
      session.npcTalkBusy = false;
    }
  }

  private send(client: WebSocket, message: any) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(message));
    }
  }

  private broadcast(roomId: string, message: any) {
    const clients = this.roomClients.get(roomId);
    if (clients) {
      const payload = JSON.stringify(message);
      for (const session of clients) {
        if (session.ws.readyState === WebSocket.OPEN) {
          session.ws.send(payload);
        }
      }
    }
  }
}
