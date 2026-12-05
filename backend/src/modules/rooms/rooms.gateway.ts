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
import { NpcAiController, NpcAiSpeech } from './npc-ai/npc-ai.controller';
import { NpcDialogueService } from './npc-ai/npc-dialogue.service';
import { pickLine, SpeechSituation, voiceFor } from './npc-ai/npc-personality';
import { canMiniOccupy } from './npc-ai/collision';
import type { MiniatureData, RoomScene, RoomState } from './npc-ai/npc-ai.types';
import { limitNpcSpeech } from './npc-ai/npc-speech-policy';

const NPC_AI_TICK_MS = 150;
/** Falas da IA (sem jogador falando) que podem virar fala gerada pela IA generativa. */
const LLM_AMBIENT_SITUATIONS = new Set<SpeechSituation>([
  'greet', 'growl', 'chatter', 'attacked', 'spotted', 'giveUp', 'flee', 'callHelp', 'trip',
]);
/** Intervalo minimo entre falas geradas "sozinhas" por mesa (economiza a chave do jogador). */
const LLM_AMBIENT_GAP_MS = 8000;
/** Quanto tempo o NPC fica parado conversando depois que o jogador fala com ele. */
const NPC_TALK_HOLD_MS = 25000;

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
  private ambientLlmBusy = new Set<string>();
  private ambientLlmNextAt = new Map<string, number>();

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
      let moves: ReturnType<NpcAiController['tick']>;
      try {
        moves = controller.tick(state, scenes, canMiniOccupy);
      } catch (err) {
        console.error(`IA dos NPCs falhou na mesa '${roomId}':`, err);
        continue;
      }

      // Ataques da IA (so em grupo): mesmo efeito visual do ataque de jogador.
      for (const atk of controller.drainAttacks()) {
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
        this.broadcast(roomId, {
          type: 'mini:moved',
          payload: { id: mv.id, x: mv.x, z: mv.z, rotationY: mv.rotationY, sceneId: mv.sceneId },
        });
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

  private npcMovementCommand(
    text: string
  ): 'follow' | 'stop-follow' | 'recruit' | 'dismiss' | undefined {
    const normalized = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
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

  /**
   * Fala da IA dos NPCs. Algumas situacoes viram fala gerada pela IA do
   * jogador (com limite por mesa); o resto, e qualquer falha, usa a fala pronta.
   */
  private deliverAmbientSpeech(roomId: string, room: RoomEntity, line: NpcAiSpeech) {
    const speaker = room.miniatures?.[line.miniId] as MiniatureData | undefined;
    const other = line.otherId ? (room.miniatures?.[line.otherId] as MiniatureData | undefined) : undefined;
    const now = Date.now();
    const sponsor = speaker ? this.pickSponsor(roomId, other) : undefined;
    const canUpgrade =
      speaker &&
      sponsor &&
      LLM_AMBIENT_SITUATIONS.has(line.situation) &&
      !this.ambientLlmBusy.has(roomId) &&
      now >= (this.ambientLlmNextAt.get(roomId) || 0);

    if (!canUpgrade) {
      const finalText = limitNpcSpeech(line.text);
      this.broadcastSpeech(roomId, { ...line, text: finalText });
      if (speaker) this.npcDialogue.remember(roomId, speaker, other, speaker.name, finalText);
      return;
    }

    this.ambientLlmBusy.add(roomId);
    this.ambientLlmNextAt.set(roomId, now + LLM_AMBIENT_GAP_MS);
    const { scene } = this.sceneOfMini(room, speaker!);
    this.npcDialogue
      .generate({
        roomId,
        userId: sponsor!,
        speaker: speaker!,
        other,
        otherIsPlayer: this.isPlayerMini(other),
        scene,
        situation: line.situation,
        // Briga pede resposta rapida; papo pode esperar um pouco mais.
        timeoutMs: line.shout ? 5000 : 9000,
      })
      .then((text) => {
        const finalText = limitNpcSpeech(text || line.text);
        // O personagem pode ter trocado de mapa enquanto a IA pensava.
        const current = room.miniatures?.[line.miniId] as MiniatureData | undefined;
        if (!current) return;
        this.broadcastSpeech(roomId, { ...line, text: finalText, sceneId: this.sceneOfMini(room, current).id });
        this.npcDialogue.remember(roomId, current, other, current.name, finalText);
      })
      .finally(() => this.ambientLlmBusy.delete(roomId));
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
      const movementCommand = text ? this.npcMovementCommand(text) : undefined;

      if (npc.aiControlled && !movementCommand) {
        this.getNpcAi(room.roomId).holdForConversation(npc.id, player.id, NPC_TALK_HOLD_MS);
      }
      if (text) {
        this.broadcastSpeech(room.roomId, { miniId: player.id, text, sceneId: playerScene.id }, false);
        this.npcDialogue.remember(room.roomId, npc, player, player.name, text);
      }

      let worldAction: string | undefined;
      let commandFallback: string | undefined;
      if (movementCommand) {
        const controller = this.getNpcAi(room.roomId);
        const belongsToOther = Boolean(
          npc.recruitedByUserId && npc.recruitedByUserId !== session.user.id && !isGm
        );
        let applied = false;
        if (!belongsToOther && movementCommand === 'recruit') {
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

        if (belongsToOther) {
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
      const fallbackSituation: SpeechSituation = isMonster ? 'growl' : text ? 'chatter' : 'greet';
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
          timeoutMs: 15000,
        });
      }
      line = limitNpcSpeech(line || commandFallback || pickLine(npc, fallbackSituation) || '...');

      const current = room.miniatures?.[npc.id] as MiniatureData | undefined;
      if (!current) return;
      this.broadcastSpeech(room.roomId, {
        miniId: npc.id,
        text: line,
        sceneId: this.sceneOfMini(room, current).id,
        voice: voiceFor(current, isMonster ? 'growl' : 'greet'),
      });
      this.npcDialogue.remember(room.roomId, current, player, current.name, line);
      if (current.aiControlled && !movementCommand) {
        this.getNpcAi(room.roomId).holdForConversation(current.id, player.id, NPC_TALK_HOLD_MS);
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
