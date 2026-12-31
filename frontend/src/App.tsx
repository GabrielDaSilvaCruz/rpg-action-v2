import { useCallback, useEffect, useMemo, useRef, useState, type FC, type ReactNode } from 'react';
import type { GameHudMode } from './utils/gameHud';
import { ROLL_SECONDS } from './utils/rollMotion';
import { buildSpellShotPayload, canAim, SPELLS, usesMagic } from './utils/archery';
import {
  ACTIVITY_RANGE,
  computeBedApproachPlan,
  computeSeatApproachPlan,
  computeStandUpPlacement,
  computeStandUpPlan,
  findFreeVendorSpotNearProp,
  findInteractTarget,
  findStationVendor,
  inferAdventureStationKind,
  isTrainingDummy,
  shortName,
  type InteractTarget,
  type SeatApproachWaypoint,
} from './utils/interactTargets';
import { buildVendorNpcTemplate } from './utils/vendorDialogues';
import {
  getGamepadLabels,
  readGamepadSnapshot,
  useGamepadStatus,
} from './utils/gamepad';
import {
  activateGamepadFocus,
  clearGamepadFocus,
  hasBlockingGamepadUi,
  moveGamepadFocus,
  stepGamepadFocus,
} from './utils/gamepadUiNav';
import { InteractPrompt } from './components/InteractPrompt';
import { SkyrimCompass, type CompassTelemetry } from './components/SkyrimCompass';
import { DragonwildsHotbar, type HotbarSlot } from './components/DragonwildsHotbar';
import { LevelUpBanner, SkillsModal } from './components/SkillsModal';
import { GameEscMenuModal } from './components/GameEscMenuModal';
import {
  detectSkillLevelUps,
  getTotalSkillLevel,
  type SkillLevelUpEvent,
} from './utils/skills';
import { EQUIPMENT_MS, SIP_MS } from './utils/characterTiming';
import { findFishingSpot, miningApproach, rockStage, GATHER } from './utils/gathering';
import { DiceRollToast } from './components/DiceRollToast';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, testConnection } from './firebase';
import {
  clearMyLegacyFirestoreRooms,
  listMyFirestoreRooms,
  loadRoomFromFirestore,
  saveRoomToFirestore,
  signOutGoogleAccount,
} from './services/firestoreSync';

import {
  type AdventureStationKind,
  AttackEffectEvent,
  NpcSpeechEvent,
  BlockedMovementLogEntry,
  CharacterSheet,
  ClientMessage,
  DiceRollEvent,
  InventoryItem,
  MapAnnotation,
  MapPresetId,
  MeasureRule,
  MiniatureData,
  Role,
  RoomState,
  ServerMessage,
  TerrainKind,
  TileCell,
  tileKey,
  SavedScenario,
  SavedActorTemplate,
  RoomScene,
  SceneEnvironment,
  Spell,
} from './types/vtt';
import {
  getDefaultModularConfig,
  hasEquippedModularGear,
  inferRaceFromUrl,
  isQuaterniusModularUrl,
} from './engine/modularCharacter';
import { canWearOutfit } from './engine/outfits';
import { equipOutfit } from './engine/capeCatalog';
import {
  getSavedScenarios,
  saveScenario,
  deleteScenario,
  exportScenarioAsJson,
  importScenarioFromJson,
} from './utils/scenarioStorage';
import {
  getSavedActors,
  saveActorFromMini,
  deleteSavedActor,
  exportActorAsJson,
  importActorFromJson,
} from './utils/actorStorage';
import { getEffectiveCatalog, getEffectiveCatalogItem } from './utils/assetCatalog';
import {
  AiScenarioPlan,
  AiSheetPatch,
  LEGACY_PROP_TO_CATALOG_ID,
  normalizeAiTerrain,
  VALID_ENVIRONMENTS,
} from './utils/aiScenario';
import { canUserEditSheet, parseDiceFormula, resolveMiniSheet } from './utils/sheetTemplates';
import { BOARD_COLS, BOARD_ROWS, buildConnectedDemoWorld, buildMapPreset } from './utils/mapPresets';
import {
  type JumpClearance,
  findNearestClearPosition,
  getContinuousCollisionPenetration,
  getMiniCollisionDimensions,
  getMiniGridBounds,
  hasMiniCollision,
  miniCoversCell,
} from './utils/collision';
import { snapPropToNearestWall } from './utils/wallSnap';
import { getStackableItemTier } from './utils/surfaceStacking';
import { combatBlockReason, controlsCombatant } from './utils/combatTurns';
import CombatOverlay from './components/CombatOverlay';
import { InventoryModal } from './components/InventoryModal';
import { AdventureActivityHUD } from './components/AdventureActivitiesModal';
import { npcTts } from './utils/npcTts';
import {
  AnnotationBrush,
  CameraPreset,
  FollowCameraMode,
  RulerLineCoords,
  SculptBrush,
  TabletopViewport,
  ViewportContextMenuTarget,
} from './components/TabletopViewport';
import { EntryLobby } from './components/EntryLobby';
import { TabletopHUD } from './components/TabletopHUD';
import { BoardContextMenu, ClipboardBoardItem } from './components/BoardContextMenu';
import { CharacterSheetModal } from './components/CharacterSheetModal';
import { VoiceVideoDock } from './components/VoiceVideoDock';
import { DoorTransitionOverlay, DoorTransitionState } from './components/DoorTransitionOverlay';
import { NpcTalkBox } from './components/NpcTalkBox';
import {
  clearUnusedModelCache,
  loadAndParseAsset,
  prewarmAssetBytes,
  resolveModelLodSource,
} from './engine/modelNormalizer';
import { webrtc } from './engine/webrtcManager';
import { audioSynth } from './engine/audioSynth';
import {
  MAX_MAP_HISTORY,
  MapHistoryEntry,
  MapSnapshot,
  pushHistoryEntry,
} from './utils/mapHistory';
import { wsUrl } from './utils/backendUrl';
import { getSavedPlayerProfile, savePlayerProfile } from './utils/cookieStorage';

const CLOUD_CONTENT_RESET_KEY = 'rpg_v2_cloud_content_cleared_2026_12';

function cloneSnapshot(
  presetName: MapPresetId,
  tiles: Record<string, TileCell>,
  miniatures: Record<string, MiniatureData>,
  annotations: Record<string, MapAnnotation>
): MapSnapshot {
  return {
    presetName,
    tiles: structuredClone(tiles),
    miniatures: structuredClone(miniatures),
    annotations: structuredClone(annotations || {}),
  };
}

export const AUTO_BLOCKING_PROPS = new Set<TileCell['prop']>([
  'wall',
  'wall_torch',
  'pillar',
  'brazier',
  'chest',
  'tree',
  'table',
  'bookshelf',
  'barrel',
  'altar',
  'throne',
  'bed',
  'fireplace',
  'crystal',
  'grave',
  'fountain',
]);

function canMiniOccupy(
  state: RoomState,
  mini: MiniatureData,
  x: number,
  z: number
): boolean {
  return getContinuousCollisionPenetration(state, mini, x, z) <= 1e-4;
}

function normalizeAnnotationsMap(
  raw: Record<string, MapAnnotation> | undefined
): Record<string, MapAnnotation> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, MapAnnotation> = {};
  for (const [key, ann] of Object.entries(raw)) {
    if (!ann || typeof ann !== 'object') continue;
    const id = typeof ann.id === 'string' && ann.id ? ann.id : key;
    out[id] = { ...ann, id };
  }
  return out;
}

function normalizeRoomAnnotations(room: RoomState): RoomState {
  const nextAnns = normalizeAnnotationsMap(room.annotations);
  let nextScenes = room.scenes;
  if (room.scenes && typeof room.scenes === 'object') {
    nextScenes = {};
    for (const [sid, sc] of Object.entries(room.scenes)) {
      nextScenes[sid] = sc
        ? { ...sc, annotations: normalizeAnnotationsMap(sc.annotations) }
        : sc;
    }
  }
  return {
    ...room,
    annotations: nextAnns,
    ...(nextScenes ? { scenes: nextScenes } : {}),
  };
}

function stripLeadingEmojiLabel(text: string): string {
  return text
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s↩️📍🗺️🚪]+/u, '')
    .replace(/\s*\(mesmo mapa\)\s*$/i, '')
    .trim();
}

function findAnnotationKey(
  annotations: Record<string, MapAnnotation> | undefined,
  id: string
): string | null {
  if (!annotations) return null;
  if (annotations[id]) return id;
  for (const [k, ann] of Object.entries(annotations)) {
    if (ann?.id === id) return k;
  }
  return null;
}

/**
 * Procura a posição livre mais próxima de (x, z) na cena de destino, dando
 * preferência para a frente do personagem. Evita que ele chegue em cima da
 * porta/parede (com colisão) e fique travado sem conseguir andar.
 */
function findFreeArrivalSpot(
  state: RoomState,
  sceneId: string,
  mini: MiniatureData,
  x: number,
  z: number,
  rotationY: number,
  sceneOverride?: RoomScene
): { x: number; z: number } {
  const scene = sceneOverride || state.scenes?.[sceneId];
  // Cena recém-criada ainda não está no estado: mantém o destino escolhido.
  if (!scene) return { x, z };
  const firstSceneId = Object.keys(state.scenes || {})[0];
  const sceneMinis: Record<string, MiniatureData> = {};
  for (const [id, m] of Object.entries(state.miniatures || {})) {
    if (id === mini.id) continue;
    const mScene = m.sceneId || firstSceneId;
    if (mScene === sceneId) sceneMinis[id] = m;
  }
  const sceneState: RoomState = {
    ...state,
    cols: scene.cols || state.cols,
    rows: scene.rows || state.rows,
    tiles: scene.tiles || {},
    miniatures: sceneMinis,
  };
  const probe: MiniatureData = { ...mini, rotationY };
  if (canMiniOccupy(sceneState, probe, x, z)) return { x, z };

  const fwdX = Math.sin(rotationY);
  const fwdZ = Math.cos(rotationY);
  let best: { x: number; z: number } | null = null;
  let bestScore = Infinity;
  for (let r = 1; r <= 5 && !best; r += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const cx = x + dx;
        const cz = z + dz;
        if (!canMiniOccupy(sceneState, probe, cx, cz)) continue;
        const dist = Math.hypot(dx, dz);
        const score = dist - ((dx * fwdX + dz * fwdZ) / dist) * 0.75;
        if (score < bestScore) {
          bestScore = score;
          best = { x: cx, z: cz };
        }
      }
    }
  }
  return best || { x, z };
}

const PLAYER_CAMERA_COOKIE = 'rpg_vtt_player_camera';

function readSavedPlayerCamera(): FollowCameraMode {
  if (typeof document === 'undefined') return 'shoulder';
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${PLAYER_CAMERA_COOKIE}=`));
  const raw = match ? decodeURIComponent(match.split('=')[1] || '') : '';
  if (raw === 'shoulder' || raw === 'first-person' || raw === 'none') {
    return raw;
  }
  return 'shoulder';
}

function savePlayerCameraCookie(mode: FollowCameraMode) {
  if (typeof document === 'undefined') return;
  document.cookie = `${PLAYER_CAMERA_COOKIE}=${encodeURIComponent(mode)}; path=/; max-age=31536000; SameSite=Lax`;
}

/** Token da conta do assistente de IA (mesma chave do AIAssistantDialog). */
const AI_SESSION_TOKEN_KEY = 'rpg-ai-session-token';
const AI_AUTH_CHANGED_EVENT = 'rpg-ai-auth-changed';
function readAiSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.localStorage.getItem(AI_SESSION_TOKEN_KEY) ||
    window.sessionStorage.getItem(AI_SESSION_TOKEN_KEY) ||
    null
  );
}

function getInitialRoomFromUrl(): string {
  if (typeof window === 'undefined') return 'MESA-01';
  const params = new URLSearchParams(window.location.search);
  return (params.get('room') || 'MESA-01').trim().toUpperCase() || 'MESA-01';
}

function createFallbackRoomState(roomId: string): RoomState {
  const initial = buildMapPreset('blank');
  return {
    roomId,
    presetName: 'blank',
    cols: BOARD_COLS,
    rows: BOARD_ROWS,
    tiles: initial.tiles,
    miniatures: initial.miniatures,
    annotations: initial.annotations,
    users: [],
    recentRolls: [],
  };
}

export default function App() {
  const [savedProfile] = useState(() =>
    typeof window !== 'undefined' ? getSavedPlayerProfile() : null
  );
  const [inLobby, setInLobby] = useState(true);
  const [roomId, setRoomId] = useState<string>(
    () => getInitialRoomFromUrl() || savedProfile?.roomId || 'MESA-01'
  );
  const [userName, setUserName] = useState(() => savedProfile?.name || 'Mestre Eldrin');
  const [role, setRole] = useState<Role>(() => savedProfile?.role || 'gm');
  const [userColor, setUserColor] = useState(() => savedProfile?.color || '#d97706');
  const [myUserId, setMyUserId] = useState<string>(() => 'u-' + Math.random().toString(36).substring(2, 9));
  const [gmLayer, setGmLayer] = useState<'all' | 'characters' | 'props'>('all');
  const [showCollisionAreas, setShowCollisionAreas] = useState(false);

  const [roomState, setRoomState] = useState<RoomState>(() =>
    createFallbackRoomState(getInitialRoomFromUrl())
  );
  const [connected, setConnected] = useState(false);

  const [gameHudMode, setGameHudMode] = useState<GameHudMode>('ready');
  const gameHudModeRef = useRef<GameHudMode>(gameHudMode);
  gameHudModeRef.current = gameHudMode;
  const [selectedSpell, setSelectedSpell] = useState<Spell>('fire');
  const compassTelemetryRef = useRef<CompassTelemetry>({ x: 0, z: 0, lookYaw: Math.PI });
  const [showSkillsModal, setShowSkillsModal] = useState(false);
  const [showGameMenu, setShowGameMenu] = useState(false);
  const [openHelpRequest, setOpenHelpRequest] = useState(0);
  const [levelUpBanner, setLevelUpBanner] = useState<SkillLevelUpEvent | null>(null);
  const [openBagRequest, setOpenBagRequest] = useState<{ seq: number; miniId: string } | null>(null);
  const [hudDockOpen, setHudDockOpen] = useState(false);
  const prevSkillProgressRef = useRef<{ miniId: string; progress: MiniatureData['adventureProgress'] } | null>(null);
  const levelUpTimerRef = useRef<number | null>(null);
  const [toolMode, setToolMode] = useState<'interact' | 'select' | 'sculpt' | 'annotate' | 'measure' | 'attack' | 'game'>('interact');
  const toolModeRef = useRef(toolMode);
  /** Quando cada miniatura foi movida por este cliente (para não voltar com dado velho do servidor). */
  const localMoveAtRef = useRef<Record<string, number>>({});
  toolModeRef.current = toolMode;
  const [selectedMiniIds, setSelectedMiniIds] = useState<string[]>([]);
  const selectedMiniIdsRef = useRef<string[]>([]);
  selectedMiniIdsRef.current = selectedMiniIds;
  const [copiedGroup, setCopiedGroup] = useState<{
    centerX: number;
    centerZ: number;
    items: MiniatureData[];
  } | null>(null);
  const copiedGroupRef = useRef(copiedGroup);
  copiedGroupRef.current = copiedGroup;
  const [attackEffect, setAttackEffect] = useState<AttackEffectEvent | null>(null);
  // Falas recentes dos NPCs com IA (baloes no viewport).
  const [npcSpeeches, setNpcSpeeches] = useState<NpcSpeechEvent[]>([]);
  /** Faixa "Fim do combate!" quando sobra só um lado. */
  const [combatFinishedText, setCombatFinishedText] = useState<string | null>(null);
  /** Mostrar balões de fala em cima dos personagens (opção salva no navegador). */
  const [showBalloons, setShowBalloons] = useState(() => {
    try {
      return typeof localStorage === 'undefined' || localStorage.getItem('npc-balloons') !== '0';
    } catch {
      return true;
    }
  });
  const showBalloonsRef = useRef(showBalloons);
  showBalloonsRef.current = showBalloons;
  /** NPC com quem o jogador esta conversando (clicou no modo interagir). */
  const [npcTalk, setNpcTalk] = useState<{ npcId: string; playerMiniId: string } | null>(null);
  const [npcLastReplyByMini, setNpcLastReplyByMini] = useState<Record<string, string>>({});
  const [adventureActivity, setAdventureActivity] = useState<{
    stationId: string;
    vendorId?: string;
    actorId: string;
    kind: AdventureStationKind;
    target?: MiniatureData['activityTarget'];
    approachMs?: number;
  } | null>(null);
  const [hasAiAccount, setHasAiAccount] = useState(() => Boolean(readAiSessionToken()));
  const [npcVoiceOn, setNpcVoiceOn] = useState(() => npcTts.isEnabled);
  // Fala dos NPCs com volume pela distância: diz ao TTS onde cada NPC está.
  useEffect(() => {
    npcTts.setPositionResolver((miniId) => {
      const mini = roomStateRef.current.miniatures?.[miniId];
      if (!mini) return null;
      // Em outra cena: longe demais para ouvir.
      if (mini.sceneId && mini.sceneId !== viewSceneIdRef.current) return { x: 1e6, z: 1e6 };
      return { x: mini.x, z: mini.z };
    });
    return () => npcTts.setPositionResolver(null);
  }, []);
  const [pendingAttack, setPendingAttack] = useState<{
    attackerId: string;
    name: string;
    bonus: number;
    damage: string;
    attackIndex?: number;
  } | null>(null);
  const [sculptBrush, setSculptBrush] = useState<SculptBrush>({
    terrain: 'stone',
    elevation: 0,
    prop: 'none',
    propRotation: 0,
    collisionMode: 'auto',
    collisionOnly: false,
    erase: false,
  });
  const [annotationBrush, setAnnotationBrush] = useState<AnnotationBrush>({
    kind: 'marker',
    radius: 1.5,
    rotationY: 0,
    color: '#f59e0b',
    label: 'Tesouro Oculto',
    gmOnly: true,
  });
  const [measureRule, setMeasureRule] = useState<MeasureRule>('dnd5e');
  const [measureSnap, setMeasureSnap] = useState(true);
  const [measureShare, setMeasureShare] = useState(true);
  const [localRuler, setLocalRuler] = useState<RulerLineCoords | null>(null);
  const [blockedMovementLog, setBlockedMovementLog] = useState<BlockedMovementLogEntry[]>([]);
  const [selectedMiniId, setSelectedMiniId] = useState<string | null>(null);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    z: number;
    distanceCells: number | null;
  } | null>(null);
  const [cameraCommand, setCameraCommand] = useState<{
    preset: CameraPreset;
    seq: number;
  } | null>(null);
  const [followCameraMode, setFollowCameraMode] = useState<FollowCameraMode>('none');
  const [playerPhotoMode, setPlayerPhotoMode] = useState(false);
  const [photoCommand, setPhotoCommand] = useState<{ seq: number } | null>(null);
  const [muted, setMuted] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<MapHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<MapHistoryEntry[]>([]);
  const [clipboardItem, setClipboardItem] = useState<ClipboardBoardItem | null>(null);
  const [contextMenu, setContextMenu] = useState<ViewportContextMenuTarget | null>(null);
  const [sheetMiniId, setSheetMiniId] = useState<string | null>(null);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSavedAt, setCloudSavedAt] = useState<number | null>(null);
  const [savedRooms, setSavedRooms] = useState<
    { roomId: string; presetName: string; gmName: string }[]
  >([]);
  const [savedScenariosList, setSavedScenariosList] = useState<SavedScenario[]>(() =>
    typeof window !== 'undefined' ? getSavedScenarios() : []
  );
  const [savedActorsList, setSavedActorsList] = useState<SavedActorTemplate[]>(() =>
    typeof window !== 'undefined' ? getSavedActors() : []
  );
  const [activePortalPrompt, setActivePortalPrompt] = useState<{
    portal: MapAnnotation;
    miniId: string;
    miniName: string;
  } | null>(null);
  const [portalPickState, setPortalPickState] = useState<{
    sourceSceneId: string;
    annotationId: string | null;
    targetSceneId: string;
    portalLabel: string;
  } | null>(null);
  const [doorTransition, setDoorTransition] = useState<DoorTransitionState | null>(null);
  const doorTimersRef = useRef<number[]>([]);
  // Enquanto a porta anima/carrega, ignora passos (evita andar na cena velha
  // e disparar o portal de novo no meio da troca).
  const doorActiveRef = useRef(false);
  doorActiveRef.current = Boolean(doorTransition);
  // Portal em que cada personagem está "dentro" agora: o prompt só abre ao
  // ENTRAR no raio, não a cada passo, e quem chega em cima de um portal
  // precisa sair dele antes de poder usá-lo de novo (sem ida-e-volta).
  const portalInsideRef = useRef<Record<string, string>>({});
  const portalCooldownRef = useRef<Record<string, number>>({});
  const portalEntryPositionsRef = useRef<
    Record<string, { sceneId: string; x: number; z: number; rotationY: number }>
  >({});
  const portalReturnStackRef = useRef<
    Record<
      string,
      Array<{ sceneId: string; x: number; z: number; sceneName: string; entryRotY: number }>
    >
  >({});
  const localTeleportRef = useRef<
    Record<string, { sceneId: string; x: number; z: number; rotationY: number; at: number }>
  >({});
  const pendingRestTimerRef = useRef<number | null>(null);
  const cancelPendingRest = useCallback(() => {
    if (pendingRestTimerRef.current !== null) {
      window.clearTimeout(pendingRestTimerRef.current);
      pendingRestTimerRef.current = null;
    }
  }, []);
  useEffect(() => cancelPendingRest, [cancelPendingRest]);

  const [viewSceneId, setViewSceneId] = useState<string>('scene-default');
  const [cinematicCombatCamera, setCinematicCombatCamera] = useState<boolean>(true);
  const [combatFocusTargetId, setCombatFocusTargetId] = useState<string | null>(null);
  const [combatBagMiniId, setCombatBagMiniId] = useState<string | null>(null);

  const effectiveScenes = useMemo<Record<string, RoomScene>>(() => {
    if (roomState.scenes && Object.keys(roomState.scenes).length > 0) {
      return roomState.scenes;
    }
    const fallbackSceneId = roomState.activeSceneId || 'scene-default';
    const defaultSceneName = 'Mapa Vazio';

    return {
      [fallbackSceneId]: {
        id: fallbackSceneId,
        name: defaultSceneName,
        presetName: roomState.presetName || 'blank',
        cols: roomState.cols || BOARD_COLS,
        rows: roomState.rows || BOARD_ROWS,
        tiles: roomState.tiles || {},
        annotations: roomState.annotations || {},
        music: roomState.music,
        environment: roomState.environment || 'starry',
      },
    };
  }, [
    roomState.scenes,
    roomState.activeSceneId,
    roomState.presetName,
    roomState.cols,
    roomState.rows,
    roomState.tiles,
    roomState.annotations,
    roomState.music,
    roomState.environment,
  ]);

  // Sincronização automática de cena para jogadores conforme a posição de seu personagem
  useEffect(() => {
    if (role === 'player') {
      const myMini = Object.values(roomState.miniatures || {}).find(
        (m) =>
          !m.isPropOnly &&
          m.ownerName &&
          m.ownerName.toLowerCase() === userName.toLowerCase()
      );
      if (myMini?.sceneId && effectiveScenes[myMini.sceneId] && myMini.sceneId !== viewSceneId) {
        setViewSceneId(myMini.sceneId);
      }
    }
  }, [role, userName, roomState.miniatures, effectiveScenes, viewSceneId]);

  // Garante que viewSceneId seja válido se a cena atual foi excluída
  useEffect(() => {
    if (effectiveScenes && !effectiveScenes[viewSceneId]) {
      const firstId = Object.keys(effectiveScenes)[0];
      if (firstId) {
        setViewSceneId(firstId);
      }
    }
  }, [effectiveScenes, viewSceneId]);

  const activeScene = effectiveScenes[viewSceneId] || Object.values(effectiveScenes)[0];

  const sceneFilteredRoomState = useMemo<RoomState>(() => {
    if (!activeScene) return roomState;

    const firstSceneId = Object.keys(effectiveScenes)[0] || 'scene-default';
    const filteredMiniatures: Record<string, MiniatureData> = {};

    for (const [id, mini] of Object.entries(roomState.miniatures || {})) {
      const miniScene = mini.sceneId || firstSceneId;
      if (miniScene === activeScene.id) {
        filteredMiniatures[id] = mini;
      }
    }

    return {
      ...roomState,
      cols: Math.max(4, Math.min(32, activeScene.cols || roomState.cols || 20)),
      rows: Math.max(4, Math.min(32, activeScene.rows || roomState.rows || 20)),
      tiles: activeScene.tiles || {},
      annotations: activeScene.annotations || {},
      miniatures: filteredMiniatures,
      presetName: activeScene.presetName || roomState.presetName,
      environment: activeScene.environment || roomState.environment || 'starry',
      activeSceneId: activeScene.id,
      scenes: effectiveScenes,
    };
  }, [roomState, effectiveScenes, activeScene]);

  const viewSceneIdRef = useRef<string>(viewSceneId);
  viewSceneIdRef.current = viewSceneId;

  const wsRef = useRef<WebSocket | null>(null);
  const sendWs = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const lastRulerBroadcastRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);
  const pendingCloudHydrateRef = useRef<boolean>(false);
  const cloudInitializedRef = useRef<boolean>(false);
  const roomStateRef = useRef<RoomState>(roomState);
  roomStateRef.current = roomState;
  const localRollRef = useRef<{ id: string; seq: number } | null>(null);
  const viewportMoveRef = useRef<
    ((id: string, x: number, z: number, rotationY: number, drivenSpeed?: number) => void) | null
  >(null);
  const magicControlRef = useRef<{
    startAim: () => void;
    castForward: (spell?: Spell) => void;
  } | null>(null);
  const pendingMiniMovesRef = useRef<
    Record<string, { x: number; z: number; rotationY: number; sceneId?: string }>
  >({});
  const flushMiniMovesTimerRef = useRef<number | null>(null);
  type PendingWsMiniMove = {
    id: string;
    x: number;
    z: number;
    rotationY: number;
    sceneId?: string;
  };
  const pendingWsMovesRef = useRef<Record<string, PendingWsMiniMove>>({});
  const wsMoveTimersRef = useRef<Record<string, number>>({});
  const lastWsMoveSentAtRef = useRef<Record<string, number>>({});
  const lastWsMoveSentPayloadRef = useRef<Record<string, PendingWsMiniMove>>({});

  const cancelPendingWsMove = useCallback((miniId: string) => {
    delete pendingWsMovesRef.current[miniId];
    const tid = wsMoveTimersRef.current[miniId];
    if (tid !== undefined) {
      window.clearTimeout(tid);
      delete wsMoveTimersRef.current[miniId];
    }
  }, []);

  const dispatchWsMiniMove = useCallback(
    (move: PendingWsMiniMove) => {
      const prev = lastWsMoveSentPayloadRef.current[move.id];
      if (
        prev &&
        prev.x === move.x &&
        prev.z === move.z &&
        prev.rotationY === move.rotationY &&
        prev.sceneId === move.sceneId
      ) {
        return;
      }
      lastWsMoveSentAtRef.current[move.id] = Date.now();
      lastWsMoveSentPayloadRef.current[move.id] = move;
      sendWs({
        type: 'mini:move',
        payload: {
          id: move.id,
          x: move.x,
          z: move.z,
          rotationY: move.rotationY,
          sceneId: move.sceneId,
        },
      });
    },
    [sendWs]
  );

  const flushPendingWsMoves = useCallback(
    (targetId?: string) => {
      const ids = targetId ? [targetId] : Object.keys(pendingWsMovesRef.current);
      for (const mid of ids) {
        const tid = wsMoveTimersRef.current[mid];
        if (tid !== undefined) {
          window.clearTimeout(tid);
          delete wsMoveTimersRef.current[mid];
        }
        const move = pendingWsMovesRef.current[mid];
        if (move) {
          delete pendingWsMovesRef.current[mid];
          dispatchWsMiniMove(move);
        }
      }
    },
    [dispatchWsMiniMove]
  );

  const flushPendingReactMiniMoves = useCallback(() => {
    if (flushMiniMovesTimerRef.current !== null) {
      window.clearTimeout(flushMiniMovesTimerRef.current);
      flushMiniMovesTimerRef.current = null;
    }
    const batch = pendingMiniMovesRef.current;
    const keys = Object.keys(batch);
    if (keys.length === 0) return;
    pendingMiniMovesRef.current = {};
    setRoomState((prev) => {
      let changed = false;
      let nextMinis = prev.miniatures;
      for (const mid of keys) {
        const move = batch[mid];
        const cur = prev.miniatures[mid];
        if (!cur) continue;
        const nextScene = move.sceneId || cur.sceneId;
        if (
          cur.x === move.x &&
          cur.z === move.z &&
          cur.rotationY === move.rotationY &&
          cur.sceneId === nextScene
        ) {
          continue;
        }
        if (!changed) {
          nextMinis = { ...prev.miniatures };
          changed = true;
        }
        nextMinis[mid] = {
          ...cur,
          x: move.x,
          z: move.z,
          rotationY: move.rotationY,
          sceneId: nextScene,
        };
      }
      return changed ? { ...prev, miniatures: nextMinis } : prev;
    });
  }, []);

  const flushPendingMiniMoves = useCallback(() => {
    flushPendingWsMoves();
    flushPendingReactMiniMoves();
  }, [flushPendingWsMoves, flushPendingReactMiniMoves]);

  const schedulePendingMiniMovesFlush = useCallback(
    (delayMs: number) => {
      // Enquanto o jogador corre/anda continuamente no Modo Game fora de combate,
      // não dispara re-render do App/HUD a cada 400–550ms: a cena 3D e o WebSocket
      // já avançam de forma independente e o React sincroniza assim que ele para.
      if (
        toolModeRef.current === 'game' &&
        gameHudModeRef.current === 'moving' &&
        !roomStateRef.current.combat?.active
      ) {
        return;
      }
      if (flushMiniMovesTimerRef.current !== null) return;
      flushMiniMovesTimerRef.current = window.setTimeout(() => {
        flushMiniMovesTimerRef.current = null;
        if (
          toolModeRef.current === 'game' &&
          gameHudModeRef.current === 'moving' &&
          !roomStateRef.current.combat?.active
        ) {
          return;
        }
        flushPendingReactMiniMoves();
      }, delayMs);
    },
    [flushPendingReactMiniMoves]
  );

  // Ao parar de andar/correr (ou sair do modo Game), sincroniza imediatamente a posição final no React
  useEffect(() => {
    if (gameHudMode !== 'moving' || toolMode !== 'game') {
      flushPendingReactMiniMoves();
    }
  }, [gameHudMode, toolMode, flushPendingReactMiniMoves]);
  useEffect(() => {
    return () => {
      if (flushMiniMovesTimerRef.current !== null) {
        window.clearTimeout(flushMiniMovesTimerRef.current);
        flushMiniMovesTimerRef.current = null;
      }
      for (const tid of Object.values(wsMoveTimersRef.current)) {
        window.clearTimeout(tid);
      }
      wsMoveTimersRef.current = {};
      pendingWsMovesRef.current = {};
    };
  }, []);
  const undoStackRef = useRef<MapHistoryEntry[]>(undoStack);
  undoStackRef.current = undoStack;
  const redoStackRef = useRef<MapHistoryEntry[]>(redoStack);
  redoStackRef.current = redoStack;
  const clipboardRef = useRef<ClipboardBoardItem | null>(clipboardItem);
  clipboardRef.current = clipboardItem;
  const selectedMiniIdRef = useRef<string | null>(selectedMiniId);
  selectedMiniIdRef.current = selectedMiniId;
  const selectedAnnotationIdRef = useRef<string | null>(selectedAnnotationId);
  selectedAnnotationIdRef.current = selectedAnnotationId;
  const hoverInfoRef = useRef(hoverInfo);
  hoverInfoRef.current = hoverInfo;
  const activeStrokeRef = useRef<{
    before: Map<string, TileCell>;
    after: Map<string, TileCell>;
  } | null>(null);
  const userSessionRef = useRef({ name: userName, role, color: userColor, roomId });
  userSessionRef.current = { name: userName, role, color: userColor, roomId };

  const recordHistory = useCallback((entry: MapHistoryEntry) => {
    setUndoStack((prev) => pushHistoryEntry(prev, entry));
    setRedoStack([]);
  }, []);

  const showError = useCallback((msg: string) => {
    setErrorToast(msg);
    window.setTimeout(() => {
      setErrorToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Conta do assistente de IA: o servidor usa o provedor dela para as falas
  // dos NPCs. Reenvia quando a pessoa entra ou sai da conta.
  useEffect(() => {
    const sync = () => {
      const token = readAiSessionToken();
      setHasAiAccount(Boolean(token));
      sendWs({ type: 'ai:auth', payload: { token } });
    };
    window.addEventListener(AI_AUTH_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(AI_AUTH_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [sendWs]);

  useEffect(() => {
    webrtc.setSendWs(sendWs);
  }, [sendWs]);

  const refreshSavedRooms = useCallback(async () => {
    try {
      const list = await listMyFirestoreRooms();
      setSavedRooms(list);
    } catch {
      // ignore list errors before user creates rooms
    }
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user && user.emailVerified) {
        if (window.localStorage.getItem(CLOUD_CONTENT_RESET_KEY) !== '1') {
          try {
            await clearMyLegacyFirestoreRooms();
            window.localStorage.setItem(CLOUD_CONTENT_RESET_KEY, '1');
          } catch (err) {
            console.warn('Não foi possível limpar as salas antigas do Firestore:', err);
          }
        }
        refreshSavedRooms();
      } else {
        setSavedRooms([]);
      }
    });
    return () => unsub();
  }, [refreshSavedRooms]);

  const handleGoogleSignOut = useCallback(async () => {
    try {
      await signOutGoogleAccount();
      setFirebaseUser(null);
      setSavedRooms([]);
      setCloudSavedAt(null);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Falha ao desconectar conta.');
    }
  }, [showError]);

  const handleSaveCloud = useCallback(
    async (silent = false) => {
      const user = auth.currentUser;
      if (!user || !user.emailVerified) {
        if (!silent) showError('Conecte uma conta Google para salvar a mesa na nuvem.');
        return;
      }
      setCloudSyncing(true);
      try {
        const res = await saveRoomToFirestore(
          roomStateRef.current,
          userSessionRef.current.role,
          userSessionRef.current.name
        );
        setCloudSavedAt(res.savedAt);
        if (userSessionRef.current.role === 'gm') {
          refreshSavedRooms();
        }
      } catch (err) {
        if (!silent) {
          showError(err instanceof Error ? err.message : 'Erro ao salvar no banco Firestore.');
        }
      } finally {
        setCloudSyncing(false);
      }
    },
    [refreshSavedRooms, showError]
  );

  const handleLoadCloud = useCallback(
    async (silentIfMissing = false) => {
      const user = auth.currentUser;
      if (!user || !user.emailVerified) {
        if (!silentIfMissing) showError('Conecte uma conta Google para carregar da nuvem.');
        return;
      }
      setCloudSyncing(true);
      try {
        const loaded = await loadRoomFromFirestore(userSessionRef.current.roomId);
        if (!loaded) {
          if (!silentIfMissing) {
            showError('Nenhuma campanha salva na nuvem para esta sala ainda.');
          }
          return;
        }
        setRoomState((prev) => ({
          ...prev,
          presetName: loaded.presetName,
          tiles: loaded.tiles,
          miniatures: loaded.miniatures,
          annotations: loaded.annotations,
          music: loaded.music ?? prev.music,
        }));
        sendWs({
          type: 'map:restore',
          payload: {
            presetName: loaded.presetName,
            tiles: loaded.tiles,
            miniatures: loaded.miniatures,
            annotations: loaded.annotations,
          },
        });
        if (loaded.music && loaded.music.videoId && userSessionRef.current.role === 'gm') {
          sendWs({
            type: 'music:control',
            payload: {
              action: 'set_and_play',
              videoId: loaded.music.videoId,
              title: loaded.music.title,
              positionSec: loaded.music.positionSec || 0,
            },
          });
        }
        setCloudSavedAt(Date.now());
      } catch (err) {
        if (!silentIfMissing) {
          showError(err instanceof Error ? err.message : 'Erro ao carregar mesa da nuvem.');
        }
      } finally {
        setCloudSyncing(false);
      }
    },
    [sendWs, showError]
  );

  const applyHistoryEntry = useCallback(
    (entry: MapHistoryEntry, direction: 'undo' | 'redo') => {
      const isUndo = direction === 'undo';

      switch (entry.kind) {
        case 'tiles': {
          const cells = isUndo ? entry.before : entry.after;
          if (cells.length === 0) return;
          const sceneId = viewSceneIdRef.current;
          setRoomState((prev) => {
            const nextTiles = { ...prev.tiles };
            const scenes = { ...(prev.scenes || effectiveScenes) };
            const sceneTiles = { ...(scenes[sceneId]?.tiles || {}) };
            for (const c of cells) {
              nextTiles[tileKey(c.x, c.z)] = c;
              sceneTiles[tileKey(c.x, c.z)] = c;
            }
            if (scenes[sceneId]) {
              scenes[sceneId] = { ...scenes[sceneId], tiles: sceneTiles };
            }
            return {
              ...prev,
              ...(!prev.scenes || sceneId === prev.activeSceneId ? { tiles: nextTiles } : {}),
              scenes,
            };
          });
          sendWs({ type: 'tile:batch', payload: { cells, sceneId } });
          break;
        }

        case 'mini-create': {
          if (isUndo) {
            setRoomState((prev) => {
              const nextMinis = { ...prev.miniatures };
              delete nextMinis[entry.mini.id];
              return { ...prev, miniatures: nextMinis };
            });
            setSelectedMiniId((curr) => (curr === entry.mini.id ? null : curr));
            sendWs({ type: 'mini:delete', payload: { id: entry.mini.id } });
          } else {
            setRoomState((prev) => ({
              ...prev,
              miniatures: { ...prev.miniatures, [entry.mini.id]: entry.mini },
            }));
            sendWs({ type: 'mini:create', payload: { mini: entry.mini } });
          }
          break;
        }

        case 'mini-delete': {
          if (isUndo) {
            setRoomState((prev) => ({
              ...prev,
              miniatures: { ...prev.miniatures, [entry.mini.id]: entry.mini },
            }));
            sendWs({ type: 'mini:create', payload: { mini: entry.mini } });
          } else {
            setRoomState((prev) => {
              const nextMinis = { ...prev.miniatures };
              delete nextMinis[entry.mini.id];
              return { ...prev, miniatures: nextMinis };
            });
            setSelectedMiniId((curr) => (curr === entry.mini.id ? null : curr));
            sendWs({ type: 'mini:delete', payload: { id: entry.mini.id } });
          }
          break;
        }

        case 'mini-update': {
          const target = isUndo ? entry.before : entry.after;
          setRoomState((prev) => ({
            ...prev,
            miniatures: { ...prev.miniatures, [entry.id]: target },
          }));
          sendWs({ type: 'mini:update', payload: { id: entry.id, patch: target } });
          break;
        }

        case 'annotation-create': {
          const currSceneId = viewSceneIdRef.current;
          if (isUndo) {
            setRoomState((prev) => {
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[currSceneId]?.annotations) {
                const nextSceneAnns = { ...nextScenes[currSceneId].annotations };
                delete nextSceneAnns[entry.annotation.id];
                nextScenes[currSceneId] = { ...nextScenes[currSceneId], annotations: nextSceneAnns };
              }
              const nextAnn = { ...(prev.annotations || {}) };
              delete nextAnn[entry.annotation.id];
              return { ...prev, annotations: nextAnn, ...(nextScenes ? { scenes: nextScenes } : {}) };
            });
            setSelectedAnnotationId((curr) => (curr === entry.annotation.id ? null : curr));
            sendWs({ type: 'annotation:delete', payload: { id: entry.annotation.id, sceneId: currSceneId } });
          } else {
            setRoomState((prev) => {
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[currSceneId]) {
                nextScenes[currSceneId] = {
                  ...nextScenes[currSceneId],
                  annotations: {
                    ...(nextScenes[currSceneId].annotations || {}),
                    [entry.annotation.id]: entry.annotation,
                  },
                };
              }
              const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
              const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
              return {
                ...prev,
                ...(isRootScene
                  ? {
                      annotations: {
                        ...(prev.annotations || {}),
                        [entry.annotation.id]: entry.annotation,
                      },
                    }
                  : {}),
                ...(nextScenes ? { scenes: nextScenes } : {}),
              };
            });
            sendWs({ type: 'annotation:create', payload: { annotation: entry.annotation, sceneId: currSceneId } });
          }
          break;
        }

        case 'annotation-delete': {
          const currSceneId = viewSceneIdRef.current;
          if (isUndo) {
            setRoomState((prev) => {
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[currSceneId]) {
                nextScenes[currSceneId] = {
                  ...nextScenes[currSceneId],
                  annotations: {
                    ...(nextScenes[currSceneId].annotations || {}),
                    [entry.annotation.id]: entry.annotation,
                  },
                };
              }
              const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
              const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
              return {
                ...prev,
                ...(isRootScene
                  ? {
                      annotations: {
                        ...(prev.annotations || {}),
                        [entry.annotation.id]: entry.annotation,
                      },
                    }
                  : {}),
                ...(nextScenes ? { scenes: nextScenes } : {}),
              };
            });
            sendWs({ type: 'annotation:create', payload: { annotation: entry.annotation, sceneId: currSceneId } });
          } else {
            setRoomState((prev) => {
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[currSceneId]?.annotations) {
                const nextSceneAnns = { ...nextScenes[currSceneId].annotations };
                delete nextSceneAnns[entry.annotation.id];
                nextScenes[currSceneId] = { ...nextScenes[currSceneId], annotations: nextSceneAnns };
              }
              const nextAnn = { ...(prev.annotations || {}) };
              delete nextAnn[entry.annotation.id];
              return { ...prev, annotations: nextAnn, ...(nextScenes ? { scenes: nextScenes } : {}) };
            });
            setSelectedAnnotationId((curr) => (curr === entry.annotation.id ? null : curr));
            sendWs({ type: 'annotation:delete', payload: { id: entry.annotation.id, sceneId: currSceneId } });
          }
          break;
        }

        case 'annotation-update': {
          const currSceneId = viewSceneIdRef.current;
          const target = isUndo ? entry.before : entry.after;
          setRoomState((prev) => {
            const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
            if (nextScenes && nextScenes[currSceneId]) {
              nextScenes[currSceneId] = {
                ...nextScenes[currSceneId],
                annotations: {
                  ...(nextScenes[currSceneId].annotations || {}),
                  [entry.id]: target,
                },
              };
            }
            const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
            const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
            return {
              ...prev,
              ...(isRootScene
                ? { annotations: { ...(prev.annotations || {}), [entry.id]: target } }
                : {}),
              ...(nextScenes ? { scenes: nextScenes } : {}),
            };
          });
          sendWs({ type: 'annotation:update', payload: { id: entry.id, patch: target, sceneId: currSceneId } });
          break;
        }

        case 'preset': {
          const snap = isUndo ? entry.before : entry.after;
          const cloned = cloneSnapshot(
            snap.presetName,
            snap.tiles,
            snap.miniatures,
            snap.annotations
          );
          setRoomState((prev) => ({
            ...prev,
            presetName: cloned.presetName,
            tiles: cloned.tiles,
            miniatures: cloned.miniatures,
            annotations: cloned.annotations,
          }));
          setSelectedMiniId(null);
          setSelectedAnnotationId(null);
          sendWs({ type: 'map:restore', payload: cloned });
          break;
        }
      }
    },
    [effectiveScenes, sendWs]
  );

  const handleUndo = useCallback(() => {
    if (userSessionRef.current.role !== 'gm') return;
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    setUndoStack(stack.slice(0, -1));
    setRedoStack((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_MAP_HISTORY ? next.slice(next.length - MAX_MAP_HISTORY) : next;
    });
    applyHistoryEntry(entry, 'undo');
    audioSynth.playTilePlace();
  }, [applyHistoryEntry]);

  const handleRedo = useCallback(() => {
    if (userSessionRef.current.role !== 'gm') return;
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const entry = stack[stack.length - 1];
    setRedoStack(stack.slice(0, -1));
    setUndoStack((prev) => {
      const next = [...prev, entry];
      return next.length > MAX_MAP_HISTORY ? next.slice(next.length - MAX_MAP_HISTORY) : next;
    });
    applyHistoryEntry(entry, 'redo');
    audioSynth.playTilePlace();
  }, [applyHistoryEntry]);

  const handleCopyMini = useCallback((mini: MiniatureData) => {
    setClipboardItem({ kind: 'mini', data: structuredClone(mini) });
    audioSynth.playMiniPickup();
  }, []);

  const handleCopyAnnotation = useCallback((annotation: MapAnnotation) => {
    setClipboardItem({ kind: 'annotation', data: structuredClone(annotation) });
    audioSynth.playMiniPickup();
  }, []);

  const handlePasteAt = useCallback(
    (gridX: number, gridZ: number) => {
      if (userSessionRef.current.role !== 'gm') return;
      const item = clipboardRef.current;
      if (!item) return;

      const currSceneId = viewSceneIdRef.current;
      const currScene = roomStateRef.current.scenes?.[currSceneId];
      const cols = Math.max(4, Math.min(32, currScene?.cols || roomStateRef.current.cols || 20));
      const rows = Math.max(4, Math.min(32, currScene?.rows || roomStateRef.current.rows || 20));
      const gx = Math.max(0, Math.min(cols - 1, Math.round(gridX)));
      const gz = Math.max(0, Math.min(rows - 1, Math.round(gridZ)));

      if (item.kind === 'mini') {
        const offset = item.data.footprint % 2 === 0 ? 0.5 : 0;
        const pasted: MiniatureData = {
          ...structuredClone(item.data),
          id: `mini-${crypto.randomUUID().slice(0, 8)}`,
          sceneId: currSceneId,
          x: Math.max(-0.5, Math.min(cols - 0.5, gx + offset)),
          z: Math.max(-0.5, Math.min(rows - 0.5, gz + offset)),
        };
        recordHistory({
          kind: 'mini-create',
          label: `Colar ${pasted.name}`,
          mini: { ...pasted },
        });
        setRoomState((prev) => ({
          ...prev,
          miniatures: { ...prev.miniatures, [pasted.id]: pasted },
        }));
        setSelectedMiniId(pasted.id);
        setSelectedAnnotationId(null);
        sendWs({ type: 'mini:create', payload: { mini: pasted } });
        audioSynth.playMiniDrop();
      } else {
        const pastedAnn: MapAnnotation = {
          ...structuredClone(item.data),
          id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          x: gx,
          z: gz,
        };
        recordHistory({
          kind: 'annotation-create',
          label: `Colar ${pastedAnn.label || (pastedAnn.kind === 'portal' ? 'portal' : 'marcador')}`,
          annotation: { ...pastedAnn },
        });
        setRoomState((prev) => {
          const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
          if (nextScenes && nextScenes[currSceneId]) {
            nextScenes[currSceneId] = {
              ...nextScenes[currSceneId],
              annotations: {
                ...(nextScenes[currSceneId].annotations || {}),
                [pastedAnn.id]: pastedAnn,
              },
            };
          }
          const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
          const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
          return {
            ...prev,
            ...(isRootScene
              ? { annotations: { ...(prev.annotations || {}), [pastedAnn.id]: pastedAnn } }
              : {}),
            ...(nextScenes ? { scenes: nextScenes } : {}),
          };
        });
        setSelectedAnnotationId(pastedAnn.id);
        setSelectedMiniId(null);
        sendWs({ type: 'annotation:create', payload: { annotation: pastedAnn, sceneId: currSceneId } });
        audioSynth.playTilePlace();
      }
    },
    [recordHistory, sendWs]
  );

  const handleDuplicateAnnotation = useCallback(
    (annotation: MapAnnotation) => {
      if (userSessionRef.current.role !== 'gm') return;
      const currSceneId = viewSceneIdRef.current;
      const currScene = roomStateRef.current.scenes?.[currSceneId];
      const cols = Math.max(4, Math.min(32, currScene?.cols || roomStateRef.current.cols || 20));
      const rows = Math.max(4, Math.min(32, currScene?.rows || roomStateRef.current.rows || 20));
      const nx = Math.min(cols - 1, Math.round(annotation.x) + 1);
      const nz = Math.min(rows - 1, Math.round(annotation.z));
      const dup: MapAnnotation = {
        ...structuredClone(annotation),
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: nx,
        z: nz,
      };
      recordHistory({
        kind: 'annotation-create',
        label: `Duplicar ${dup.label || (dup.kind === 'portal' ? 'portal' : 'marcador')}`,
        annotation: { ...dup },
      });
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        if (nextScenes && nextScenes[currSceneId]) {
          nextScenes[currSceneId] = {
            ...nextScenes[currSceneId],
            annotations: {
              ...(nextScenes[currSceneId].annotations || {}),
              [dup.id]: dup,
            },
          };
        }
        const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
        const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
        return {
          ...prev,
          ...(isRootScene
            ? { annotations: { ...(prev.annotations || {}), [dup.id]: dup } }
            : {}),
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });
      setSelectedAnnotationId(dup.id);
      setSelectedMiniId(null);
      sendWs({ type: 'annotation:create', payload: { annotation: dup, sceneId: currSceneId } });
      audioSynth.playTilePlace();
    },
    [recordHistory, sendWs]
  );

  const handleCopySelectedGroup = useCallback(() => {
    const ids = selectedMiniIdsRef.current;
    if (ids.length === 0) return;
    const items = ids
      .map((id) => roomStateRef.current.miniatures?.[id])
      .filter((m): m is MiniatureData => Boolean(m))
      .map((m) => structuredClone(m));
    if (items.length === 0) return;
    const minX = Math.min(...items.map((m) => m.x));
    const maxX = Math.max(...items.map((m) => m.x));
    const minZ = Math.min(...items.map((m) => m.z));
    const maxZ = Math.max(...items.map((m) => m.z));
    setCopiedGroup({
      centerX: (minX + maxX) / 2,
      centerZ: (minZ + maxZ) / 2,
      items,
    });
    setClipboardItem(null);
    audioSynth.playMiniPickup();
  }, []);

  const handlePasteGroup = useCallback(
    (targetX?: number, targetZ?: number) => {
      const group = copiedGroupRef.current;
      if (!group || group.items.length === 0) return;
      const currScene = roomStateRef.current.scenes?.[viewSceneIdRef.current];
      const cols = currScene?.cols || roomStateRef.current.cols || BOARD_COLS;
      const rows = currScene?.rows || roomStateRef.current.rows || BOARD_ROWS;
      const destCenterX = targetX !== undefined ? targetX : group.centerX + 1;
      const destCenterZ = targetZ !== undefined ? targetZ : group.centerZ + 1;
      const shiftX = Math.round(destCenterX - group.centerX);
      const shiftZ = Math.round(destCenterZ - group.centerZ);
      const createdIds: string[] = [];

      const createdMinis: MiniatureData[] = group.items.map((orig, idx) => {
        const isEven = (orig.footprint || 1) % 2 === 0;
        const minC = isEven ? 0.5 : 0;
        const maxX = Math.max(minC, isEven ? cols - 0.5 : cols - 1);
        const maxZ = Math.max(minC, isEven ? rows - 0.5 : rows - 1);
        const nx = Math.max(minC, Math.min(maxX, orig.x + shiftX));
        const nz = Math.max(minC, Math.min(maxZ, orig.z + shiftZ));
        const id = `mini-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        createdIds.push(id);
        return {
          ...structuredClone(orig),
          id,
          x: nx,
          z: nz,
          sceneId: viewSceneIdRef.current,
        };
      });

      setRoomState((prev) => {
        const nextMinis = { ...prev.miniatures };
        for (const m of createdMinis) nextMinis[m.id] = m;
        return { ...prev, miniatures: nextMinis };
      });
      for (const m of createdMinis) {
        recordHistory({
          kind: 'mini-create',
          label: `Colar ${m.name}`,
          mini: { ...m },
        });
        sendWs({ type: 'mini:create', payload: { mini: m } });
      }
      setSelectedMiniIds(createdIds);
      setSelectedMiniId(createdIds[0] || null);
      setSelectedAnnotationId(null);
      audioSynth.playMiniDrop();
    },
    [recordHistory, sendWs]
  );

  useEffect(() => {
    if (inLobby || role !== 'gm') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement ||
        (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      } else if (key === 'c') {
        if (selectedMiniIdsRef.current.length > 1) {
          e.preventDefault();
          handleCopySelectedGroup();
          return;
        }
        const selMini = selectedMiniIdRef.current
          ? roomStateRef.current.miniatures[selectedMiniIdRef.current]
          : null;
        if (selMini) {
          e.preventDefault();
          setCopiedGroup(null);
          handleCopyMini(selMini);
          return;
        }
        const activeSceneAnns =
          roomStateRef.current.scenes?.[viewSceneIdRef.current]?.annotations ||
          roomStateRef.current.annotations ||
          {};
        const selAnn = selectedAnnotationIdRef.current
          ? activeSceneAnns[selectedAnnotationIdRef.current] || null
          : null;
        if (selAnn) {
          e.preventDefault();
          setCopiedGroup(null);
          handleCopyAnnotation(selAnn);
        }
      } else if (key === 'v') {
        if (copiedGroupRef.current && copiedGroupRef.current.items.length > 0) {
          e.preventDefault();
          const hover = hoverInfoRef.current;
          handlePasteGroup(hover?.x, hover?.z);
          return;
        }
        const clip = clipboardRef.current;
        if (!clip) return;
        e.preventDefault();
        const hover = hoverInfoRef.current;
        const activeCols = Math.max(
          4,
          Math.min(
            32,
            roomStateRef.current.scenes?.[viewSceneIdRef.current]?.cols ||
              roomStateRef.current.cols ||
              20
          )
        );
        const targetX = hover ? hover.x : Math.min(activeCols - 1, Math.round(clip.data.x) + 1);
        const targetZ = hover ? hover.z : Math.round(clip.data.z);
        handlePasteAt(targetX, targetZ);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inLobby, role, handleUndo, handleRedo, handleCopyMini, handleCopyAnnotation, handlePasteAt]);

  // Atalho F: abrir / fechar a ficha do personagem do jogador (ou selecionado)
  useEffect(() => {
    if (inLobby) return;
    const onSheetShortcut = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement ||
        (document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'f' && e.key !== 'F') return;
      e.preventDefault();

      setSheetMiniId((currentOpenId) => {
        if (currentOpenId) return null;

        const rs = roomStateRef.current;
        const activeSceneId = rs.activeSceneId || 'default';
        const myNameLower = (userSessionRef.current.name || '').trim().toLowerCase();
        const isControllable = (m: MiniatureData) =>
          !m.isPropOnly &&
          (role === 'gm' ||
            (m.ownerName !== '__GM__' &&
              (!m.ownerName || m.ownerName.toLowerCase() === myNameLower)));

        const selId = selectedMiniIdRef.current;
        const selMini = selId ? rs.miniatures[selId] : undefined;
        if (selMini && isControllable(selMini)) {
          return selMini.id;
        }

        const allChars = Object.values(rs.miniatures || {}).filter((m) => !m.isPropOnly);
        const sceneChars = allChars.filter((m) => (m.sceneId || 'default') === activeSceneId);

        const pickFrom = (list: MiniatureData[]) => {
          const ownHero = list.find(
            (m) =>
              !m.sheet?.isMonster &&
              Boolean(m.ownerName) &&
              m.ownerName!.toLowerCase() === myNameLower
          );
          if (ownHero) return ownHero;
          if (role === 'player') {
            return list.find((m) => isControllable(m));
          }
          return list.find((m) => !m.sheet?.isMonster) || list[0];
        };

        const target = pickFrom(sceneChars) || pickFrom(allChars);
        if (target) {
          setSelectedMiniId(target.id);
          return target.id;
        }
        return null;
      });
    };

    window.addEventListener('keydown', onSheetShortcut);
    return () => window.removeEventListener('keydown', onSheetShortcut);
  }, [inLobby, role]);

  useEffect(() => {
    let closedByCleanup = false;

    const connect = () => {
      const url = wsUrl(`/ws?room=${encodeURIComponent(userSessionRef.current.roomId)}`);
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        webrtc.setMyUserId(myUserId);
        ws.send(
          JSON.stringify({
            type: 'user:join',
            payload: {
              id: myUserId,
              name: userSessionRef.current.name,
              role: userSessionRef.current.role,
              color: userSessionRef.current.color,
            },
          } satisfies ClientMessage)
        );
        ws.send(
          JSON.stringify({
            type: 'ai:auth',
            payload: { token: readAiSessionToken() },
          } satisfies ClientMessage)
        );
      };

      ws.onmessage = (evt) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(evt.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'user:self':
            if (msg.payload?.user?.id) {
              setMyUserId(msg.payload.user.id);
              webrtc.setMyUserId(msg.payload.user.id);
            }
            break;

          case 'webrtc:signal':
            void webrtc.handleSignal(msg.payload.senderUserId, msg.payload.signal);
            break;

          case 'webrtc:state_updated':
            webrtc.updateRemoteUserState(msg.payload.userId, msg.payload);
            setRoomState((prev) => ({
              ...prev,
              users: prev.users.map((u) =>
                u.id === msg.payload.userId ? { ...u, ...msg.payload } : u
              ),
            }));
            break;

          case 'room:state': {
            const hasServerData =
              msg.payload &&
              (Object.keys(msg.payload.tiles || {}).length > 0 ||
                Object.keys(msg.payload.miniatures || {}).length > 0);

            if (hasServerData) {
              setRoomState(normalizeRoomAnnotations(msg.payload));
            } else if (userSessionRef.current.role === 'gm') {
              const defaultPreset = buildMapPreset('blank');
              const initialSnap = {
                presetName: 'blank' as MapPresetId,
                cols: BOARD_COLS,
                rows: BOARD_ROWS,
                tiles: defaultPreset.tiles,
                miniatures: defaultPreset.miniatures,
                annotations: defaultPreset.annotations,
              };
              setRoomState((prev) => ({
                ...prev,
                ...initialSnap,
                users: msg.payload?.users || prev.users,
              }));
              sendWs({
                type: 'map:restore',
                payload: initialSnap,
              });
            } else {
              setRoomState(normalizeRoomAnnotations(msg.payload));
            }
            cloudInitializedRef.current = true;
            break;
          }

          case 'map:restored':
          case 'room:preset_applied':
            setRoomState((prev) =>
              normalizeRoomAnnotations({
                ...prev,
                presetName: msg.payload.presetName || prev.presetName,
                tiles: msg.payload.tiles || prev.tiles,
                miniatures: msg.payload.miniatures || prev.miniatures,
                annotations: msg.payload.annotations || prev.annotations,
                environment: msg.payload.environment || prev.environment,
                cols: msg.payload.cols || prev.cols,
                rows: msg.payload.rows || prev.rows,
                activeSceneId: msg.payload.activeSceneId || prev.activeSceneId,
                scenes: msg.payload.scenes || prev.scenes,
              })
            );
            if (msg.payload.activeSceneId && msg.payload.scenes?.[msg.payload.activeSceneId]) {
              setViewSceneId(msg.payload.activeSceneId);
            }
            break;

          case 'user:list':
            setRoomState((prev) => ({ ...prev, users: msg.payload.users }));
            webrtc.syncRoomUsers(msg.payload.users);
            break;

          case 'tile:updated':
          case 'tile:batch_updated': {
            setRoomState((prev) => {
              const nextTiles = { ...prev.tiles };
              const cells =
                msg.payload.cells ||
                ('cell' in msg.payload && msg.payload.cell ? [msg.payload.cell] : []);
              const sceneId = msg.payload.sceneId || prev.activeSceneId || 'scene-default';
              const nextSceneTiles = prev.scenes?.[sceneId]
                ? { ...prev.scenes[sceneId].tiles }
                : null;

              for (const cell of cells) {
                if (!msg.payload.sceneId || sceneId === prev.activeSceneId || !prev.scenes) {
                  nextTiles[tileKey(cell.x, cell.z)] = cell;
                }
                if (nextSceneTiles) {
                  nextSceneTiles[tileKey(cell.x, cell.z)] = cell;
                }
              }

              return {
                ...prev,
                tiles: nextTiles,
                ...(nextSceneTiles
                  ? {
                      scenes: {
                        ...prev.scenes,
                        [sceneId]: { ...prev.scenes[sceneId], tiles: nextSceneTiles },
                      },
                    }
                  : {}),
              };
            });
            break;
          }

          case 'mini:created':
          case 'mini:added': {
            const m = msg.payload.mini || (msg.payload as any).miniature;
            if (!m) break;
            setRoomState((prev) => {
              if (prev.miniatures[m.id]) return prev;
              return {
                ...prev,
                miniatures: {
                  ...prev.miniatures,
                  [m.id]: m,
                },
              };
            });
            break;
          }

          case 'mini:updated': {
            const incoming = msg.payload.mini;
            const resting = incoming.pose === 'sitting' || incoming.pose === 'lying';
            // A posição do móvel substitui o último passo de aproximação, inclusive para espectadores.
            if (resting) {
              delete pendingMiniMovesRef.current[incoming.id];
              cancelPendingWsMove(incoming.id);
              delete lastWsMoveSentPayloadRef.current[incoming.id];
            }
            setRoomState((prev) => {
              const local = prev.miniatures[incoming.id];
              // Eco atrasado logo após um teleporte de portal: não puxa de volta
              // para a cena/posição antiga enquanto o servidor processa o mini:move.
              const recentTp = localTeleportRef.current[incoming.id];
              const staleTeleportEcho =
                Boolean(recentTp) &&
                Date.now() - recentTp.at < 1800 &&
                ((incoming.sceneId && incoming.sceneId !== recentTp.sceneId) ||
                  Math.hypot((incoming.x ?? 0) - recentTp.x, (incoming.z ?? 0) - recentTp.z) > 1.5);
              if (staleTeleportEcho && recentTp) {
                return {
                  ...prev,
                  miniatures: {
                    ...prev.miniatures,
                    [incoming.id]: {
                      ...incoming,
                      sceneId: recentTp.sceneId,
                      x: recentTp.x,
                      z: recentTp.z,
                      rotationY: recentTp.rotationY,
                    },
                  },
                };
              }
              // Andando/correndo aqui agora: a posição do servidor pode estar 1+ pacote atrás
              // (até ~4-5 casas correndo a 4.6 casas/s com throttle de 900ms) e puxava o
              // personagem de volta dando piscada/teleporte. Mantém a posição local.
              const pendingLocal = pendingMiniMovesRef.current[incoming.id];
              const localX = pendingLocal ? pendingLocal.x : local?.x ?? 0;
              const localZ = pendingLocal ? pendingLocal.z : local?.z ?? 0;
              const localRot = pendingLocal ? pendingLocal.rotationY : local?.rotationY ?? 0;
              const drivingHere =
                !resting &&
                local &&
                Date.now() - (localMoveAtRef.current[incoming.id] ?? 0) < 1400 &&
                Math.hypot((incoming.x ?? 0) - localX, (incoming.z ?? 0) - localZ) < 8.5 &&
                (incoming.sceneId || local.sceneId) === local.sceneId;
              return {
                ...prev,
                miniatures: {
                  ...prev.miniatures,
                  [incoming.id]: drivingHere
                    ? { ...incoming, x: localX, z: localZ, rotationY: localRot }
                    : incoming,
                },
              };
            });
            break;
          }

          case 'mini:moved': {
            const moveId = msg.payload.id;
            const moveX = msg.payload.x;
            const moveZ = msg.payload.z;
            const moveRot = msg.payload.rotationY;
            const moveSceneId = (msg.payload as any).sceneId as string | undefined;
            const recentTp = localTeleportRef.current[moveId];
            if (
              recentTp &&
              Date.now() - recentTp.at < 1800 &&
              ((moveSceneId && moveSceneId !== recentTp.sceneId) ||
                Math.hypot(moveX - recentTp.x, moveZ - recentTp.z) > 1.5)
            ) {
              break;
            }
            const curMini = roomStateRef.current.miniatures[moveId];
            // Se este cliente está pilotando o personagem agora, ignora eco atrasado do servidor
            // (o pacote antigo puxava o personagem para trás e causava tremor ao correr!)
            const pendingMove = pendingMiniMovesRef.current[moveId];
            const refX = pendingMove ? pendingMove.x : curMini?.x ?? moveX;
            const refZ = pendingMove ? pendingMove.z : curMini?.z ?? moveZ;
            const drivingHereNow =
              curMini &&
              Date.now() - (localMoveAtRef.current[moveId] ?? 0) < 1400 &&
              Math.hypot(moveX - refX, moveZ - refZ) < 8.5 &&
              (!moveSceneId || !curMini.sceneId || curMini.sceneId === moveSceneId);
            if (drivingHereNow) {
              break;
            }
            cancelPendingWsMove(moveId);
            delete lastWsMoveSentPayloadRef.current[moveId];
            const sameScene = !moveSceneId || !curMini?.sceneId || curMini.sceneId === moveSceneId;
            if (curMini && sameScene && viewportMoveRef.current) {
              viewportMoveRef.current(moveId, moveX, moveZ, moveRot);
              pendingMiniMovesRef.current[moveId] = {
                x: moveX,
                z: moveZ,
                rotationY: moveRot,
                sceneId: moveSceneId || curMini.sceneId,
              };
              const npcFlushDelay =
                toolModeRef.current === 'game' && !roomStateRef.current.combat?.active
                  ? 1200
                  : 400;
              schedulePendingMiniMovesFlush(npcFlushDelay);
            } else {
              setRoomState((prev) => {
                const existing = prev.miniatures[moveId];
                if (!existing) return prev;
                return {
                  ...prev,
                  miniatures: {
                    ...prev.miniatures,
                    [moveId]: {
                      ...existing,
                      x: moveX,
                      z: moveZ,
                      rotationY: moveRot,
                      sceneId: moveSceneId || existing.sceneId,
                    },
                  },
                };
              });
            }
            break;
          }

          case 'scene:created':
          case 'scene:updated': {
            const sc = (msg.payload as any).scene;
            const scs = (msg.payload as any).scenes;
            setRoomState((prev) => ({
              ...prev,
              scenes: scs || {
                ...(prev.scenes || {}),
                ...(sc ? { [sc.id]: sc } : {}),
              },
            }));
            break;
          }

          case 'scene:deleted':
            setRoomState((prev) => ({
              ...prev,
              scenes: (msg.payload as any).scenes || {},
              miniatures: (msg.payload as any).miniatures || prev.miniatures,
              users: (msg.payload as any).users || prev.users,
            }));
            break;

          case 'mini:deleted':
            setRoomState((prev) => {
              if (!prev.miniatures[msg.payload.id]) return prev;
              const nextMinis = { ...prev.miniatures };
              delete nextMinis[msg.payload.id];
              return { ...prev, miniatures: nextMinis };
            });
            setSelectedMiniId((curr) => (curr === msg.payload.id ? null : curr));
            setSheetMiniId((curr) => (curr === msg.payload.id ? null : curr));
            break;

          case 'annotation:created':
            setRoomState((prev) => {
              const targetSceneId = msg.payload.sceneId || viewSceneIdRef.current;
              const ann = msg.payload.annotation;
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[targetSceneId]) {
                const nextSceneAnns = { ...(nextScenes[targetSceneId].annotations || {}) };
                const legacyKey = findAnnotationKey(nextSceneAnns, ann.id);
                if (legacyKey && legacyKey !== ann.id) delete nextSceneAnns[legacyKey];
                nextSceneAnns[ann.id] = ann;
                nextScenes[targetSceneId] = {
                  ...nextScenes[targetSceneId],
                  annotations: nextSceneAnns,
                };
              }
              const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
              const isRootScene = !nextScenes || targetSceneId === (prev.activeSceneId || firstSceneKey);
              return {
                ...prev,
                ...(isRootScene
                  ? {
                      annotations: {
                        ...(prev.annotations || {}),
                        [ann.id]: ann,
                      },
                    }
                  : {}),
                ...(nextScenes ? { scenes: nextScenes } : {}),
              };
            });
            break;

          case 'annotation:updated':
            setRoomState((prev) => {
              const targetSceneId = msg.payload.sceneId || viewSceneIdRef.current;
              const ann = msg.payload.annotation;
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[targetSceneId]) {
                const nextSceneAnns = { ...(nextScenes[targetSceneId].annotations || {}) };
                const legacyKey = findAnnotationKey(nextSceneAnns, ann.id);
                if (legacyKey && legacyKey !== ann.id) delete nextSceneAnns[legacyKey];
                nextSceneAnns[ann.id] = ann;
                nextScenes[targetSceneId] = {
                  ...nextScenes[targetSceneId],
                  annotations: nextSceneAnns,
                };
              }
              const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
              const isRootScene = !nextScenes || targetSceneId === (prev.activeSceneId || firstSceneKey);
              const nextRootAnns = isRootScene ? { ...(prev.annotations || {}) } : undefined;
              if (nextRootAnns) {
                const rootLegacy = findAnnotationKey(nextRootAnns, ann.id);
                if (rootLegacy && rootLegacy !== ann.id) delete nextRootAnns[rootLegacy];
                nextRootAnns[ann.id] = ann;
              }
              return {
                ...prev,
                ...(nextRootAnns ? { annotations: nextRootAnns } : {}),
                ...(nextScenes ? { scenes: nextScenes } : {}),
              };
            });
            break;

          case 'annotation:deleted':
            setRoomState((prev) => {
              const targetSceneId = msg.payload.sceneId || viewSceneIdRef.current;
              const delId = msg.payload.id;
              const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
              if (nextScenes && nextScenes[targetSceneId]?.annotations) {
                const nextSceneAnns = { ...nextScenes[targetSceneId].annotations };
                delete nextSceneAnns[delId];
                const legacyKey = findAnnotationKey(nextSceneAnns, delId);
                if (legacyKey) delete nextSceneAnns[legacyKey];
                nextScenes[targetSceneId] = {
                  ...nextScenes[targetSceneId],
                  annotations: nextSceneAnns,
                };
              }
              const nextAnnotations = { ...(prev.annotations || {}) };
              delete nextAnnotations[delId];
              const rootLegacy = findAnnotationKey(nextAnnotations, delId);
              if (rootLegacy) delete nextAnnotations[rootLegacy];
              return {
                ...prev,
                annotations: nextAnnotations,
                ...(nextScenes ? { scenes: nextScenes } : {}),
              };
            });
            setSelectedAnnotationId((curr) => (curr === msg.payload.id ? null : curr));
            break;

          case 'npc:say': {
            if (msg.payload.sceneId === viewSceneIdRef.current) {
              const speech = msg.payload;
              setNpcLastReplyByMini((prev) => ({ ...prev, [speech.miniId]: speech.text }));
              // Balões de fala podem ser desligados (aí fica só a voz).
              if (showBalloonsRef.current) setNpcSpeeches((prev) => [...prev.slice(-11), speech]);
              const speaker = roomStateRef.current.miniatures?.[speech.miniId];
              // Personagem de jogador (fala digitada/falada pela pessoa) não é narrado.
              const isPlayerCharacter = Boolean(
                speaker &&
                  !speaker.aiControlled &&
                  !speaker.sheet?.isMonster &&
                  speaker.ownerName &&
                  speaker.ownerName !== '__GM__'
              );
              if (isPlayerCharacter) {
                // nada: quem falou foi a pessoa
              } else if (npcTts.isEnabled) {
                // Voz falada (texto do balão lido em voz alta, voz própria de cada NPC).
                npcTts.speak({
                  miniId: speech.miniId,
                  name: speaker?.name,
                  raceOrType: speaker?.sheet?.raceOrType,
                  classOrRole: speaker?.sheet?.classOrRole,
                  assetId: speaker?.assetId,
                  assetName: speaker?.assetName,
                  description: speaker?.aiDescription,
                  hint: [speaker?.name, speaker?.sheet?.raceOrType, speaker?.sheet?.classOrRole]
                    .filter(Boolean)
                    .join(' '),
                  text: speech.text,
                  kind: speech.voice,
                  shout: speech.shout,
                  talk: speech.talk,
                });
              } else if (speech.voice) {
                // Vem de onde o NPC está: perto alto, longe baixinho; de outra
                // cena, não se ouve.
                if (!speaker || (speaker.sceneId || viewSceneIdRef.current) === viewSceneIdRef.current) {
                  audioSynth.playNpcVoice(
                    speech.voice,
                    speaker ? { x: speaker.x, z: speaker.z } : undefined
                  );
                }
              }
            }
            break;
          }

          case 'bow:impact': {
            const { sceneId, targetName, damage, surprise, spell, healed, notice } = msg.payload;
            if (viewSceneIdRef.current === sceneId) {
              if (notice) {
                showPickupBanner(notice);
                break;
              }
              if (msg.payload.wildlifeKind && msg.payload.lootSummary) {
                showPickupBanner(msg.payload.wildlifeKind === 'bird'
                  ? targetName + ' · ' + msg.payload.lootSummary : msg.payload.lootSummary);
                break;
              }
              const prefix = spell ? SPELLS[spell].name + ' · ' : surprise ? 'Surpresa! ' : '';
              showPickupBanner(`${prefix}${targetName} · −${damage} PV${healed ? ' · Cura +' + healed + ' PV' : ''}`);
            }
            break;
          }
          case 'attack:triggered': {
            const targetSceneId = msg.payload.sceneId || msg.payload.effect?.sceneId;
            if (!targetSceneId || targetSceneId === viewSceneIdRef.current) {
              setAttackEffect(msg.payload.effect);
            }
            break;
          }

          case 'ruler:updated':
            setRoomState((prev) => {
              const nextRulers = { ...(prev.rulers || {}) };
              const r = msg.payload.ruler;
              if (r.active) {
                nextRulers[r.userId] = r;
              } else {
                delete nextRulers[r.userId];
              }
              return { ...prev, rulers: nextRulers };
            });
            break;

          case 'music:updated':
          case 'music:state': {
            const nextMusic =
              msg.payload && typeof msg.payload === 'object' && 'music' in msg.payload
                ? (msg.payload as any).music
                : msg.payload;
            setRoomState((prev) => ({
              ...prev,
              music: nextMusic,
            }));
            break;
          }

          case 'dice:rolled':
            audioSynth.playDiceRoll();
            setRoomState((prev) => ({
              ...prev,
              recentRolls: [msg.payload.roll, ...(prev.recentRolls || [])].slice(0, 50),
            }));
            break;

          case 'combat:finished':
            setCombatFinishedText(msg.payload.text);
            window.setTimeout(() => setCombatFinishedText(null), 6000);
            break;

          case 'combat:updated':
            setRoomState((prev) => ({
              ...prev,
              combat: msg.payload.combat,
            }));
            break;

          case 'error':
            showError(msg.payload.message);
            break;
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!closedByCleanup) {
          reconnectTimerRef.current = window.setTimeout(connect, 1800);
        }
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
      webrtc.destroy();
    };
  }, [inLobby, roomId, showError]);

  // Debounced auto-save to Firestore whenever room state mutates (when signed in)
  useEffect(() => {
    if (inLobby || !cloudInitializedRef.current) return;
    if (!firebaseUser || !firebaseUser.emailVerified) return;

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void handleSaveCloud(true);
    }, 2400);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    inLobby,
    firebaseUser,
    roomState.presetName,
    roomState.tiles,
    roomState.miniatures,
    roomState.annotations,
    roomState.music,
    handleSaveCloud,
  ]);

  const handleEnterRoom = (config: {
    name: string;
    roomId: string;
    role: Role;
    color: string;
    loadFromCloud?: boolean;
  }) => {
    savePlayerProfile({
      name: config.name,
      role: config.role,
      color: config.color,
      roomId: config.roomId,
    });
    setUserName(config.name);
    setRoomId(config.roomId);
    setRole(config.role);
    setUserColor(config.color);
    setToolMode('interact');
    setFollowCameraMode('none');
    setUndoStack([]);
    setRedoStack([]);
    setClipboardItem(null);
    setContextMenu(null);
    setSheetMiniId(null);
    activeStrokeRef.current = null;
    cloudInitializedRef.current = false;
    pendingCloudHydrateRef.current = Boolean(config.loadFromCloud);
    const url = new URL(window.location.href);
    url.searchParams.set('room', config.roomId);
    window.history.replaceState({}, '', url.toString());
    setInLobby(false);
  };

  const handleSwitchRole = (nextRole: Role) => {
    setRole(nextRole);
    setPlayerPhotoMode(false);
    setFollowCameraMode('none');
    if (nextRole === 'player') {
      setGmLayer('all');
      setShowCollisionAreas(false);
      setContextMenu(null);
      if (
        toolMode === 'sculpt' ||
        toolMode === 'annotate' ||
        toolMode === 'select' ||
        toolMode === 'game'
      ) {
        setToolMode('interact');
        setSelectedAnnotationId(null);
      }
      const myMini =
        findPlayerControlledMini(sceneFilteredRoomState.miniatures) ||
        findPlayerControlledMini(roomState.miniatures);
      if (myMini) {
        setSelectedMiniId(myMini.id);
        setSelectedMiniIds([myMini.id]);
      } else {
        setSelectedMiniId(null);
        setSelectedMiniIds([]);
      }
    }
    sendWs({
      type: 'user:join',
      payload: { name: userName, role: nextRole, color: userColor },
    });
  };

  const handleSculptStrokeStart = useCallback(() => {
    if (userSessionRef.current.role !== 'gm') return;
    activeStrokeRef.current = { before: new Map(), after: new Map() };
  }, []);

  const handleSculptStrokeEnd = useCallback(() => {
    const stroke = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!stroke || stroke.after.size === 0) return;
    const count = stroke.after.size;
    recordHistory({
      kind: 'tiles',
      label: `Esculpir mapa (${count} ${count === 1 ? 'bloco' : 'blocos'})`,
      before: Array.from(stroke.before.values()),
      after: Array.from(stroke.after.values()),
    });
  }, [recordHistory]);

  const handlePaintTile = useCallback(
    (cell: TileCell) => {
      if (userSessionRef.current.role !== 'gm') return;
      const key = tileKey(cell.x, cell.z);
      const prevCell: TileCell = roomStateRef.current.tiles[key] || {
        x: cell.x,
        z: cell.z,
        terrain: 'void',
        elevation: 0,
        prop: 'none',
        propRotation: 0,
      };

      if (
        prevCell.terrain === cell.terrain &&
        prevCell.elevation === cell.elevation &&
        prevCell.prop === cell.prop &&
        prevCell.propRotation === cell.propRotation &&
        prevCell.collision === cell.collision
      ) {
        return;
      }

      const stroke = activeStrokeRef.current;
      if (stroke) {
        if (!stroke.before.has(key)) {
          stroke.before.set(key, { ...prevCell });
        }
        stroke.after.set(key, { ...cell });
      } else {
        recordHistory({
          kind: 'tiles',
          label: cell.terrain === 'void' ? 'Apagar bloco' : 'Pintar bloco',
          before: [{ ...prevCell }],
          after: [{ ...cell }],
        });
      }

      setRoomState((prev) => {
        const currSceneId = viewSceneIdRef.current;
        const nextScenes = { ...(prev.scenes || effectiveScenes) };
        if (nextScenes[currSceneId]) {
          nextScenes[currSceneId] = {
            ...nextScenes[currSceneId],
            tiles: {
              ...(nextScenes[currSceneId].tiles || {}),
              [key]: cell,
            },
          };
        }
        return {
          ...prev,
          tiles: { ...prev.tiles, [key]: cell },
          scenes: nextScenes,
        };
      });
      sendWs({ type: 'tile:set', payload: { cell, sceneId: viewSceneIdRef.current } });
    },
    [effectiveScenes, recordHistory, sendWs]
  );

  const handleFillBoard = useCallback(
    (terrain: TerrainKind) => {
      if (role !== 'gm') return;

      const current = sceneFilteredRoomState;
      const cells: TileCell[] = [];
      const before: TileCell[] = [];
      for (let x = 0; x < current.cols; x++) {
        for (let z = 0; z < current.rows; z++) {
          const previous = current.tiles[tileKey(x, z)] || {
            x,
            z,
            terrain: 'void' as const,
            elevation: 0,
            prop: 'none' as const,
            propRotation: 0,
          };
          if (previous.terrain === terrain) continue;
          before.push({ ...previous });
          cells.push({ ...previous, terrain });
        }
      }

      if (cells.length === 0) return;

      const terrainLabels: Record<TerrainKind, string> = {
        void: 'vazio',
        stone: 'pedra',
        grass: 'grama',
        wood: 'madeira',
        cobble: 'paralelepípedo',
        water: 'água',
        lava: 'lava',
        snow: 'neve',
        sand: 'areia / terra',
      };
      if (
        !window.confirm(
          `Preencher todas as ${current.cols * current.rows} casas com ${terrainLabels[terrain]}? Elevações e objetos serão mantidos.`
        )
      ) {
        return;
      }

      const sceneId = viewSceneIdRef.current;
      const filledTiles = { ...current.tiles };
      cells.forEach((cell) => {
        filledTiles[tileKey(cell.x, cell.z)] = cell;
      });
      recordHistory({
        kind: 'tiles',
        label: `Preencher tabuleiro com ${terrainLabels[terrain]}`,
        before,
        after: cells,
      });
      setRoomState((prev) => {
        const scenes = { ...(prev.scenes || effectiveScenes) };
        if (scenes[sceneId]) {
          scenes[sceneId] = { ...scenes[sceneId], tiles: filledTiles };
        }
        const updateRootTiles = !prev.scenes || sceneId === prev.activeSceneId;
        return {
          ...prev,
          ...(updateRootTiles ? { tiles: { ...prev.tiles, ...filledTiles } } : {}),
          scenes,
        };
      });
      sendWs({ type: 'tile:batch', payload: { cells, sceneId } });
    },
    [role, sceneFilteredRoomState, effectiveScenes, recordHistory, sendWs]
  );

  const handleMoveMini = useCallback(
    (id: string, x: number, z: number, rotationY?: number, immediate = false, jump?: JumpClearance) => {
      const baseExisting = roomStateRef.current.miniatures[id];
      if (!baseExisting) return;
      const pendingPos = pendingMiniMovesRef.current[id];
      const existing = pendingPos
        ? {
            ...baseExisting,
            x: pendingPos.x,
            z: pendingPos.z,
            rotationY: pendingPos.rotationY,
            sceneId: pendingPos.sceneId || baseExisting.sceneId,
          }
        : baseExisting;
      if (doorActiveRef.current) return;
      if (role === 'player') {
        if (playerPhotoMode) return;
        if (existing.isPropOnly || existing.ownerName === '__GM__') return;
        if (
          existing.ownerName &&
          existing.ownerName.toLowerCase() !== userName.toLowerCase()
        ) {
          return;
        }
      }

      // Combate por turnos: o servidor também confere; vale para Mestre e Jogador.
      if (!existing.isPropOnly && (existing.x !== x || existing.z !== z)) {
        const blocked = combatBlockReason(roomStateRef.current, existing, 'move', x, z);
        if (blocked) {
          showError(blocked);
          return;
        }
      }

      if (
        (role !== 'gm' || toolModeRef.current === 'game') &&
        !existing.isPropOnly &&
        (existing.x !== x || existing.z !== z)
      ) {
        const pendingCur = pendingMiniMovesRef.current[id];
        const refCurX = pendingCur ? pendingCur.x : existing.x;
        const refCurZ = pendingCur ? pendingCur.z : existing.z;
        const curPen = getContinuousCollisionPenetration(
          sceneFilteredRoomState,
          existing,
          refCurX,
          refCurZ, undefined, undefined, jump
        );
        const nextPen = getContinuousCollisionPenetration(
          sceneFilteredRoomState,
          existing,
          x,
          z, undefined, undefined, jump
        );
        const moveAllowed = curPen <= 1e-4 ? nextPen <= 1e-4 : nextPen < curPen - 1e-4;
        if (!moveAllowed) {
        const now = Date.now();
        const entry: BlockedMovementLogEntry = {
          id: crypto.randomUUID(),
          timestamp: now,
          characterName: existing.name,
          targetX: x,
          targetZ: z,
        };
        setBlockedMovementLog((previous) => {
          const latest = previous[0];
          if (
            latest &&
            latest.characterName === entry.characterName &&
            latest.targetX === entry.targetX &&
            latest.targetZ === entry.targetZ &&
            now - latest.timestamp < 1500
          ) {
            return previous;
          }
          return [entry, ...previous].slice(0, 50);
        });
        return;
        }
      }

      const miniSceneId = existing.sceneId || viewSceneIdRef.current;
      const boardColsLim = sceneFilteredRoomState.cols || BOARD_COLS;
      const boardRowsLim = sceneFilteredRoomState.rows || BOARD_ROWS;
      const clampedX =
        !existing.isPropOnly && (role !== 'gm' || toolModeRef.current === 'game')
          ? Math.max(-0.32, Math.min(boardColsLim - 0.68, x))
          : x;
      const clampedZ =
        !existing.isPropOnly && (role !== 'gm' || toolModeRef.current === 'game')
          ? Math.max(-0.32, Math.min(boardRowsLim - 0.68, z))
          : z;
      const gmTouchedProp =
        existing.isPropOnly &&
        role === 'gm' &&
        toolModeRef.current !== 'game' &&
        (existing.x !== clampedX ||
          existing.z !== clampedZ ||
          (typeof rotationY === 'number' && existing.rotationY !== rotationY));
      const onlyRotatedProp =
        gmTouchedProp && existing.x === clampedX && existing.z === clampedZ;
      const wallSnap = gmTouchedProp
        ? snapPropToNearestWall(
            sceneFilteredRoomState,
            existing,
            clampedX,
            clampedZ,
            typeof rotationY === 'number' ? rotationY : existing.rotationY,
            {
              prevX: existing.x,
              prevZ: existing.z,
              onlyRotated: onlyRotatedProp,
            }
          )
        : null;
      const finalPlaceX = wallSnap?.snapped ? wallSnap.x : clampedX;
      const finalPlaceZ = wallSnap?.snapped ? wallSnap.z : clampedZ;
      const finalPlaceRot = wallSnap?.snapped
        ? wallSnap.rotationY
        : typeof rotationY === 'number'
          ? rotationY
          : existing.rotationY;

      const movedPosition = Math.hypot(finalPlaceX - existing.x, finalPlaceZ - existing.z) > 0.08;
      const shouldStandFromMove =
        movedPosition &&
        (existing.pose === 'lying' || existing.pose === 'sitting' || Boolean(existing.restingOnId));
      let resolvedStandX = finalPlaceX;
      let resolvedStandZ = finalPlaceZ;
      if (shouldStandFromMove) {
        cancelPendingRest();
        const standingProbe: MiniatureData = {
          ...existing,
          pose: 'standing',
          restingOnId: null,
          restingSlot: null,
        };
        const penAtTarget = getContinuousCollisionPenetration(
          sceneFilteredRoomState,
          standingProbe,
          finalPlaceX,
          finalPlaceZ
        );
        if (penAtTarget > 1e-4) {
          const exitPatch = computeStandUpPlacement(
            sceneFilteredRoomState,
            existing,
            finalPlaceX - existing.x,
            finalPlaceZ - existing.z
          );
          if (typeof exitPatch.x === 'number' && typeof exitPatch.z === 'number') {
            resolvedStandX = exitPatch.x;
            resolvedStandZ = exitPatch.z;
          } else {
            const clear = findNearestClearPosition(
              sceneFilteredRoomState,
              existing,
              finalPlaceX,
              finalPlaceZ,
              finalPlaceX - existing.x,
              finalPlaceZ - existing.z
            );
            if (clear) {
              resolvedStandX = clear.x;
              resolvedStandZ = clear.z;
            }
          }
        }
      }
      const nextMini: MiniatureData = {
        ...existing,
        x: resolvedStandX,
        z: resolvedStandZ,
        rotationY: finalPlaceRot,
        sceneId: miniSceneId,
        ...(shouldStandFromMove
          ? { pose: 'standing' as const, restingOnId: null, restingSlot: null }
          : {}),
      };
      if (shouldStandFromMove) {
        viewportMoveRef.current?.(id, nextMini.x, nextMini.z, nextMini.rotationY, 2.35);
      }

      if (
        role === 'gm' &&
        toolModeRef.current !== 'game' &&
        (existing.x !== nextMini.x ||
          existing.z !== nextMini.z ||
          existing.rotationY !== nextMini.rotationY)
      ) {
        recordHistory({
          kind: 'mini-update',
          label: `Mover ${existing.name}`,
          id,
          before: { ...existing },
          after: nextMini,
          timestamp: Date.now(),
        });
      }

      // No modo Game, evita re-renderizar o App/HUD inteiro enquanto corre:
      // a posição 3D já foi aplicada imperativamente e o WS sai pelo throttle próprio;
      // o React sincroniza ao parar (ou em intervalos curtos durante combate por turnos).
      if (toolModeRef.current === 'game' && !shouldStandFromMove) {
        viewportMoveRef.current?.(id, nextMini.x, nextMini.z, nextMini.rotationY);
        pendingMiniMovesRef.current[id] = {
          x: nextMini.x,
          z: nextMini.z,
          rotationY: nextMini.rotationY,
          sceneId: miniSceneId,
        };
        if (immediate) {
          flushPendingReactMiniMoves();
        } else {
          schedulePendingMiniMovesFlush(roomStateRef.current.combat?.active ? 280 : 900);
        }
      } else {
        delete pendingMiniMovesRef.current[id];
        setRoomState((prev) => {
          if (!prev.miniatures[id]) return prev;
          return {
            ...prev,
            miniatures: {
              ...prev.miniatures,
              [id]: nextMini,
            },
          };
        });
      }
      localMoveAtRef.current[id] = Date.now();
      const wsPayload: PendingWsMiniMove = {
        id,
        x: nextMini.x,
        z: nextMini.z,
        rotationY: nextMini.rotationY,
        sceneId: miniSceneId,
      };
      if (toolModeRef.current === 'game' && !shouldStandFromMove && !immediate) {
        const activeUsers = roomStateRef.current.users?.length || 1;
        const minIntervalMs = activeUsers <= 1 ? 900 : 160;
        const nowMs = Date.now();
        const elapsedMs = nowMs - (lastWsMoveSentAtRef.current[id] || 0);
        if (elapsedMs >= minIntervalMs) {
          cancelPendingWsMove(id);
          dispatchWsMiniMove(wsPayload);
        } else {
          pendingWsMovesRef.current[id] = wsPayload;
          if (wsMoveTimersRef.current[id] === undefined) {
            wsMoveTimersRef.current[id] = window.setTimeout(() => {
              delete wsMoveTimersRef.current[id];
              const queued = pendingWsMovesRef.current[id];
              if (queued) {
                delete pendingWsMovesRef.current[id];
                dispatchWsMiniMove(queued);
              }
            }, minIntervalMs - elapsedMs);
          }
        }
      } else {
        cancelPendingWsMove(id);
        dispatchWsMiniMove(wsPayload);
      }
      if (shouldStandFromMove) {
        sendWs({
          type: 'mini:update',
          payload: { id, patch: { pose: 'standing', restingOnId: null, restingSlot: null } },
        });
      }

      // Verificação de Portal / Área de Transferência ao pisar dentro do raio do portal
      const targetSceneAnns = roomStateRef.current.scenes?.[miniSceneId]
        ? roomStateRef.current.scenes[miniSceneId].annotations || {}
        : roomStateRef.current.annotations || {};
      let portal: MapAnnotation | undefined;
      let bestPortalDist = Infinity;
      for (const a of Object.values(targetSceneAnns)) {
        if (a.kind !== 'portal' || !a.targetMap) continue;
        const d = Math.hypot(finalPlaceX - a.x, finalPlaceZ - a.z);
        if (d <= Math.max(0.65, (a.radius || 1) * 0.95) && d < bestPortalDist) {
          bestPortalDist = d;
          portal = a;
        }
      }
      if (portal && portal.targetMap) {
        // Só abre o prompt ao entrar no raio (não a cada passo do modo Game,
        // que re-renderizava a mesa inteira ~14x/s) e nunca logo após chegar
        // por uma porta.
        const wasInside = portalInsideRef.current[id] === portal.id;
        portalInsideRef.current[id] = portal.id;
        if (!wasInside && Date.now() >= (portalCooldownRef.current[id] || 0)) {
          flushPendingMiniMoves();
          portalEntryPositionsRef.current[id] = {
            sceneId: miniSceneId,
            x: finalPlaceX,
            z: finalPlaceZ,
            rotationY: finalPlaceRot,
          };
          handleTriggerPortal(portal, id);
        }
      } else {
        delete portalInsideRef.current[id];
        setActivePortalPrompt((curr) => (curr && curr.miniId === id ? null : curr));
      }
    },
    [
      role,
      userName,
      recordHistory,
      sendWs,
      sceneFilteredRoomState,
      showError,
      schedulePendingMiniMovesFlush,
      flushPendingMiniMoves,
      flushPendingReactMiniMoves,
      cancelPendingWsMove,
      dispatchWsMiniMove,
    ]
  );

  const handleCreateMini = useCallback(
    (mini: MiniatureData) => {
      const targetSceneId = mini.sceneId || viewSceneIdRef.current;
      const scene = roomStateRef.current.scenes?.[targetSceneId];
      const cols = scene?.cols || roomStateRef.current.cols || BOARD_COLS;
      const rows = scene?.rows || roomStateRef.current.rows || BOARD_ROWS;
      const tiles = scene?.tiles || roomStateRef.current.tiles || {};
      const isEven = (mini.footprint || 1) % 2 === 0;
      const minC = isEven ? 0.5 : 0;
      const maxX = Math.max(minC, isEven ? cols - 0.5 : cols - 1);
      const maxZ = Math.max(minC, isEven ? rows - 0.5 : rows - 1);
      const isStackableProp = getStackableItemTier(mini) !== null;
      const clampCoord = (val: number, max: number) => {
        const snapped = isStackableProp
          ? Math.round(val * 2) / 2
          : isEven
            ? Math.floor(val) + 0.5
            : Math.round(val);
        return Math.max(minC, Math.min(max, Number.isFinite(snapped) ? snapped : minC));
      };

      let safeX = clampCoord(mini.x, maxX);
      let safeZ = clampCoord(mini.z, maxZ);

      if (!mini.isPropOnly) {
        const occupied = new Set<string>();
        for (const m of Object.values(roomStateRef.current.miniatures || {})) {
          if (m.id === mini.id || m.isPropOnly) continue;
          if (m.sceneId && m.sceneId !== targetSceneId) continue;
          occupied.add(tileKey(Math.round(m.x), Math.round(m.z)));
        }
        const isCellValid = (cx: number, cz: number, reqFloor: boolean, reqFree: boolean) => {
          const cellX = Math.floor(cx);
          const cellZ = Math.floor(cz);
          if (cellX < 0 || cellZ < 0 || cellX >= cols || cellZ >= rows) return false;
          const tile = tiles[tileKey(cellX, cellZ)];
          if (tile?.collision === true) return false;
          if (reqFloor && (!tile || tile.terrain === 'void')) return false;
          if (reqFree && occupied.has(tileKey(Math.round(cx), Math.round(cz)))) return false;
          return true;
        };
        const inRawBounds = mini.x >= 0 && mini.z >= 0 && mini.x < cols && mini.z < rows;
        if (!(inRawBounds && isCellValid(safeX, safeZ, true, true))) {
          const centerX = clampCoord(Math.floor(cols / 2), maxX);
          const centerZ = clampCoord(Math.floor(rows / 2), maxZ);
          const originX = inRawBounds ? safeX : centerX;
          const originZ = inRawBounds ? safeZ : centerZ;
          const passes: Array<[boolean, boolean]> = [
            [true, true],
            [false, true],
            [true, false],
            [false, false],
          ];
          for (const [reqFloor, reqFree] of passes) {
            let best: { x: number; z: number; dist: number } | null = null;
            for (let x = minC; x <= maxX + 1e-6; x += 1) {
              for (let z = minC; z <= maxZ + 1e-6; z += 1) {
                if (!isCellValid(x, z, reqFloor, reqFree)) continue;
                const dist = Math.hypot(x - originX, z - originZ);
                if (!best || dist < best.dist) best = { x, z, dist };
              }
            }
            if (best) {
              safeX = best.x;
              safeZ = best.z;
              break;
            }
          }
        }
      }

      const baseEnriched: MiniatureData = {
        ...(!mini.ownerUid && mini.ownerName !== '__GM__' && firebaseUser?.uid
          ? { ...mini, ownerUid: firebaseUser.uid }
          : mini),
        x: safeX,
        z: safeZ,
        sceneId: targetSceneId,
      };
      const wallSnapNew = baseEnriched.isPropOnly
        ? snapPropToNearestWall(
            sceneFilteredRoomState,
            baseEnriched,
            baseEnriched.x,
            baseEnriched.z,
            baseEnriched.rotationY
          )
        : null;
      const enrichedMini: MiniatureData = wallSnapNew?.snapped
        ? {
            ...baseEnriched,
            x: wallSnapNew.x,
            z: wallSnapNew.z,
            rotationY: wallSnapNew.rotationY,
          }
        : baseEnriched;
      if (role === 'gm') {
        recordHistory({
          kind: 'mini-create',
          label: `Adicionar ${enrichedMini.name}`,
          mini: { ...enrichedMini },
        });
      }
      setRoomState((prev) => ({
        ...prev,
        miniatures: { ...prev.miniatures, [enrichedMini.id]: enrichedMini },
      }));
      sendWs({ type: 'mini:create', payload: { mini: enrichedMini } });
    },
    [role, firebaseUser?.uid, recordHistory, sendWs]
  );

  const handleUpdateMini = useCallback(
    (id: string, patch: Partial<MiniatureData>) => {
      const existing = roomStateRef.current.miniatures[id];
      if (!existing) return;
      if (patch.pose === 'sitting' || patch.pose === 'lying') {
        delete pendingMiniMovesRef.current[id];
        cancelPendingWsMove(id);
        delete lastWsMoveSentPayloadRef.current[id];
      }
      if (patch.actionAnim?.kind === 'roll' && toolModeRef.current === 'game') {
        localRollRef.current = { id, seq: patch.actionAnim.seq };
      }
      const nextMini: MiniatureData = { ...existing, ...patch };
      if (role === 'gm') {
        recordHistory({
          kind: 'mini-update',
          label: `Editar ${existing.name}`,
          id,
          before: { ...existing },
          after: nextMini,
          timestamp: Date.now(),
        });
      }
      setRoomState((prev) => {
        if (!prev.miniatures[id]) return prev;
        return {
          ...prev,
          miniatures: { ...prev.miniatures, [id]: nextMini },
        };
      });
      sendWs({ type: 'mini:update', payload: { id, patch } });
    },
    [role, recordHistory, sendWs, cancelPendingWsMove]
  );

  // Necessidades avançam enquanto o personagem está no modo de jogo. O limite
  // reduz o impacto de uma sessão fechada por muito tempo.
  useEffect(() => {
    if (inLobby || toolMode !== 'game' || !selectedMiniId) return;
    const timer = window.setInterval(() => {
      const actor = roomStateRef.current.miniatures[selectedMiniId];
      if (!actor || actor.isPropOnly || actor.dead) return;
      const now = Date.now();
      if (!actor.survival) {
        handleUpdateMini(actor.id, { survival: { hunger: 100, energy: 100, hydration: 100, lastUpdated: now } });
        return;
      }
      const current = actor.survival;
      const elapsed = Math.min(10 * 60 * 1000, Math.max(0, now - (current.lastUpdated || now)));
      const hungerLoss = Math.floor(elapsed / (2 * 60 * 1000));
      const energyLoss = Math.floor(elapsed / (4 * 60 * 1000));
      const hydrationLoss = Math.floor(elapsed / (3 * 60 * 1000));
      if (hungerLoss <= 0 && energyLoss <= 0 && hydrationLoss <= 0) return;
      handleUpdateMini(actor.id, {
        survival: {
          hunger: Math.max(0, current.hunger - hungerLoss),
          energy: Math.max(0, current.energy - energyLoss),
          hydration: Math.max(0, (current.hydration ?? 100) - hydrationLoss),
          lastUpdated: now,
        },
      });
    }, 30000);
    return () => window.clearInterval(timer);
  }, [handleUpdateMini, inLobby, selectedMiniId, toolMode]);

  const handleDeleteMini = useCallback(
    (id: string) => {
      // Só o mestre remove miniaturas; jogador não apaga nem o próprio personagem.
      if (role !== 'gm') return;
      const existing = roomStateRef.current.miniatures[id];
      if (role === 'gm' && existing) {
        recordHistory({
          kind: 'mini-delete',
          label: `Remover ${existing.name}`,
          mini: { ...existing },
        });
      }
      setRoomState((prev) => {
        const next = { ...prev.miniatures };
        delete next[id];
        return { ...prev, miniatures: next };
      });
      setSelectedMiniId((curr) => (curr === id ? null : curr));
      setSheetMiniId((curr) => (curr === id ? null : curr));
      delete pendingMiniMovesRef.current[id];
      cancelPendingWsMove(id);
      delete lastWsMoveSentPayloadRef.current[id];
      sendWs({ type: 'mini:delete', payload: { id } });
    },
    [role, recordHistory, sendWs, cancelPendingWsMove]
  );

  const findPlayerControlledMini = useCallback(
    (minisMap: Record<string, MiniatureData>): MiniatureData | undefined => {
      const minis = Object.values(minisMap || {});
      const normalizedUser = userName.trim().toLowerCase();
      // 1. Miniatura cujo ownerName é este jogador
      const owned = minis.find(
        (m) =>
          !m.isPropOnly &&
          !m.sheet?.isMonster &&
          m.ownerName &&
          m.ownerName.trim().toLowerCase() === normalizedUser
      );
      if (owned) return owned;
      // 2. Miniatura com o mesmo nome do jogador (sem dono __GM__)
      const byName = minis.find(
        (m) =>
          !m.isPropOnly &&
          !m.sheet?.isMonster &&
          m.ownerName !== '__GM__' &&
          m.name.trim().toLowerCase() === normalizedUser
      );
      if (byName) return byName;
      // 3. Primeiro herói desocupado
      return minis.find(
        (m) =>
          !m.isPropOnly &&
          !m.sheet?.isMonster &&
          m.ownerName !== '__GM__' &&
          (!m.ownerName || m.ownerName.trim() === '')
      );
    },
    [userName]
  );

  const handleSetGmLayer = useCallback(
    (next: 'all' | 'characters' | 'props') => {
      if (role !== 'gm') return;
      setGmLayer(next);
    },
    [role]
  );

  const handleSetShowCollisionAreas = useCallback(
    (show: boolean) => {
      if (role !== 'gm') return;
      setShowCollisionAreas(show);
    },
    [role]
  );

  const handleSetToolMode = useCallback(
    (nextMode: 'interact' | 'select' | 'sculpt' | 'annotate' | 'measure' | 'attack' | 'game') => {
      const wasGame = toolMode === 'game';
      // Se estiver em Modo Game durante a batalha, mantém fixo em Modo Game até o fim do combate!
      if (wasGame && nextMode !== 'game' && roomStateRef.current.combat?.active) {
        return;
      }
      setToolMode(nextMode);

      if (nextMode === 'game') {
        setPlayerPhotoMode(false);
        // No Modo Jogar todas as camadas ficam ativas por padrão; somente o Mestre pode alterá-las.
        setGmLayer('all');
        const minis = sceneFilteredRoomState.miniatures || {};
        const current = selectedMiniIdRef.current
          ? minis[selectedMiniIdRef.current]
          : undefined;
        const actor =
          current && !current.isPropOnly
            ? current
            : role === 'player'
              ? findPlayerControlledMini(minis) || findPlayerControlledMini(roomStateRef.current.miniatures)
              : Object.values(minis).find((mini) => !mini.isPropOnly);
        if (actor) {
          setSelectedMiniId(actor.id);
          setSelectedMiniIds([actor.id]);
        }
        const savedCamera = readSavedPlayerCamera();
        setFollowCameraMode(savedCamera === 'first-person' ? 'first-person' : 'shoulder');
      } else if (wasGame) {
        gameOrderRef.current = null;
        setFollowCameraMode('none');
      }
    },
    [toolMode, role, sceneFilteredRoomState.miniatures, findPlayerControlledMini]
  );

  // A mesa abre em modo Tabuleiro. A câmera imersiva é ativada pelo modo Game.
  const appliedInitialPlayerCamRef = useRef(false);
  useEffect(() => {
    if (inLobby) {
      appliedInitialPlayerCamRef.current = false;
      return;
    }
    if (role === 'player' && !appliedInitialPlayerCamRef.current) {
      appliedInitialPlayerCamRef.current = true;
      setFollowCameraMode('none');
    }
  }, [inLobby, role]);

  // Mantém o personagem do jogador sempre selecionado por padrão quando estiver no modo Jogador
  const autoClaimedMiniIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (inLobby || role !== 'player' || playerPhotoMode) return;
    const normalizedUser = userName.trim().toLowerCase();
    const sceneMinis = sceneFilteredRoomState.miniatures || {};
    const currentSel = selectedMiniId ? sceneMinis[selectedMiniId] : undefined;
    const isCurrentValidPlayerChar =
      Boolean(currentSel) &&
      !currentSel!.isPropOnly &&
      !currentSel!.sheet?.isMonster &&
      currentSel!.ownerName !== '__GM__' &&
      (!currentSel!.ownerName ||
        currentSel!.ownerName.trim().toLowerCase() === normalizedUser);

    if (isCurrentValidPlayerChar) return;

    const myMini =
      findPlayerControlledMini(sceneMinis) ||
      findPlayerControlledMini(roomState.miniatures || {});

    if (myMini) {
      if (
        (!myMini.ownerName || myMini.ownerName.trim() === '') &&
        !autoClaimedMiniIdsRef.current.has(myMini.id)
      ) {
        autoClaimedMiniIdsRef.current.add(myMini.id);
        handleUpdateMini(myMini.id, { ownerName: userName });
      }
      setSelectedMiniId(myMini.id);
      setSelectedMiniIds([myMini.id]);
    }
  }, [
    inLobby,
    role,
    userName,
    selectedMiniId,
    sceneFilteredRoomState.miniatures,
    roomState.miniatures,
    findPlayerControlledMini,
    handleUpdateMini,
    playerPhotoMode,
  ]);

  const handleSaveSheet = useCallback(
    (
      id: string,
      payload: {
        name: string;
        hp: number;
        maxHp: number;
        sheet: CharacterSheet;
        ownerName?: string;
      }
    ) => {
      const existing = roomStateRef.current.miniatures[id];
      if (!existing || existing.isPropOnly) return;

      const nextMini: MiniatureData = {
        ...existing,
        name: payload.name,
        hp: payload.hp,
        maxHp: payload.maxHp,
        ownerName:
          role === 'gm' && typeof payload.ownerName === 'string'
            ? payload.ownerName
            : existing.ownerName,
        sheet: payload.sheet,
      };

      if (role === 'gm') {
        recordHistory({
          kind: 'mini-update',
          label: `Ficha ${existing.name}`,
          id,
          before: { ...existing },
          after: nextMini,
          timestamp: Date.now(),
        });
      }

      setRoomState((prev) => {
        if (!prev.miniatures[id]) return prev;
        return {
          ...prev,
          miniatures: { ...prev.miniatures, [id]: nextMini },
        };
      });

      sendWs({
        type: 'mini:sheet',
        payload: {
          id,
          name: payload.name,
          hp: payload.hp,
          maxHp: payload.maxHp,
          sheet: payload.sheet,
          ownerName: role === 'gm' ? payload.ownerName : undefined,
        },
      });
    },
    [role, recordHistory, sendWs]
  );

  const handleApplyAiSheet = useCallback(
    (patch: AiSheetPatch): { ok: true; name: string } | { ok: false; error: string } => {
      const editable = Object.values(roomStateRef.current.miniatures || {}).filter(
        (m) => !m.isPropOnly && canUserEditSheet(m, role, userName)
      );
      if (editable.length === 0) {
        return {
          ok: false,
          error: 'Nenhum personagem seu encontrado na mesa para atualizar a ficha.',
        };
      }

      const norm = (s?: string) => (s || '').trim().toLowerCase();
      const targetNameNorm = norm(patch.targetName || patch.name);
      const target =
        (patch.targetMiniId && editable.find((m) => m.id === patch.targetMiniId)) ||
        (targetNameNorm &&
          editable.find(
            (m) => norm(m.name) === targetNameNorm || norm(m.name).includes(targetNameNorm) || targetNameNorm.includes(norm(m.name))
          )) ||
        (selectedMiniId && editable.find((m) => m.id === selectedMiniId)) ||
        editable.find((m) => m.ownerName === userName) ||
        editable[0];

      const currentSheet = resolveMiniSheet(target);
      const clampStat = (v: unknown, fallback: number) => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n >= 1 && n <= 30 ? n : fallback;
      };
      const nextStats = {
        str: patch.stats?.str !== undefined ? clampStat(patch.stats.str, currentSheet.stats.str) : currentSheet.stats.str,
        dex: patch.stats?.dex !== undefined ? clampStat(patch.stats.dex, currentSheet.stats.dex) : currentSheet.stats.dex,
        con: patch.stats?.con !== undefined ? clampStat(patch.stats.con, currentSheet.stats.con) : currentSheet.stats.con,
        int: patch.stats?.int !== undefined ? clampStat(patch.stats.int, currentSheet.stats.int) : currentSheet.stats.int,
        wis: patch.stats?.wis !== undefined ? clampStat(patch.stats.wis, currentSheet.stats.wis) : currentSheet.stats.wis,
        cha: patch.stats?.cha !== undefined ? clampStat(patch.stats.cha, currentSheet.stats.cha) : currentSheet.stats.cha,
      };
      const nextAttacks = Array.isArray(patch.attacks)
        ? patch.attacks
            .slice(0, 10)
            .filter((a) => a && typeof a.name === 'string' && a.name.trim())
            .map((a) => ({
              name: String(a.name).slice(0, 48),
              bonus: String(a.bonus ?? '+0').slice(0, 12),
              damage: String(a.damage ?? '').slice(0, 48),
            }))
        : currentSheet.attacks;

      const mergedSheet: CharacterSheet = {
        ...currentSheet,
        raceOrType: typeof patch.raceOrType === 'string' ? patch.raceOrType.slice(0, 60) : currentSheet.raceOrType,
        classOrRole: typeof patch.classOrRole === 'string' ? patch.classOrRole.slice(0, 60) : currentSheet.classOrRole,
        levelOrCr: typeof patch.levelOrCr === 'string' ? patch.levelOrCr.slice(0, 32) : currentSheet.levelOrCr,
        ac:
          typeof patch.ac === 'number' && Number.isFinite(patch.ac)
            ? Math.max(1, Math.min(40, Math.round(patch.ac)))
            : currentSheet.ac,
        speed: typeof patch.speed === 'string' ? patch.speed.slice(0, 32) : currentSheet.speed,
        initiativeBonus:
          typeof patch.initiativeBonus === 'number' && Number.isFinite(patch.initiativeBonus)
            ? Math.max(-10, Math.min(20, Math.round(patch.initiativeBonus)))
            : currentSheet.initiativeBonus,
        stats: nextStats,
        attacks: nextAttacks,
        abilities: typeof patch.abilities === 'string' ? patch.abilities : currentSheet.abilities,
        equipment: typeof patch.equipment === 'string' ? patch.equipment : currentSheet.equipment,
        notes: typeof patch.notes === 'string' ? patch.notes : currentSheet.notes,
      };

      const nextMaxHp =
        typeof patch.maxHp === 'number' && Number.isFinite(patch.maxHp) && patch.maxHp > 0
          ? Math.min(9999, Math.round(patch.maxHp))
          : target.maxHp;
      const nextHp =
        typeof patch.hp === 'number' && Number.isFinite(patch.hp)
          ? Math.max(0, Math.min(nextMaxHp, Math.round(patch.hp)))
          : Math.min(target.hp, nextMaxHp);
      const nextName =
        typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 32) : target.name;

      handleSaveSheet(target.id, {
        name: nextName,
        hp: nextHp,
        maxHp: nextMaxHp,
        sheet: mergedSheet,
        ownerName: target.ownerName,
      });

      return { ok: true, name: nextName };
    },
    [role, userName, selectedMiniId, handleSaveSheet]
  );

  const handleTriggerAttack = useCallback(
    (clickedAttackerId: string, target: { targetId?: string; x: number; z: number }) => {
      // Combate por turnos: quem ataca é quem está na vez (ou quem escolheu o
      // ataque no menu), não a miniatura que por acaso está selecionada.
      let attackerId = clickedAttackerId;
      const combatState = roomStateRef.current.combat;
      if (combatState?.active && combatState.phase === 'turns' && combatState.turn) {
        const turnMiniId = combatState.turn.miniId;
        const turnMini = roomStateRef.current.miniatures?.[turnMiniId];
        if (pendingAttack?.attackerId === turnMiniId || controlsCombatant(turnMini, role, userName)) {
          attackerId = turnMiniId;
        }
      }
      const attacker = roomStateRef.current.miniatures?.[attackerId];
      if (!attacker) return;
      if (role !== 'gm') {
        const blocked = combatBlockReason(roomStateRef.current, attacker, 'attack');
        if (blocked) {
          showError(blocked);
          setToolMode((m) => (m === 'game' ? 'game' : 'interact'));
          return;
        }
      }
      const targetMini = target.targetId ? roomStateRef.current.miniatures?.[target.targetId] : undefined;
      if (targetMini && targetMini.id === attacker.id) return;

      // Combate por turnos: o servidor resolve (acerto contra a CA, depois dano).
      const combatNow = roomStateRef.current.combat;
      if (
        combatNow?.active &&
        combatNow.phase === 'turns' &&
        combatNow.entries?.some((e) => (e.miniId || e.id) === attacker.id)
      ) {
        if (!targetMini || targetMini.isPropOnly) {
          showError('Clique em um personagem para atacar.');
          return;
        }
        sendWs({
          type: 'combat:declare_attack',
          payload: {
            attackerId: attacker.id,
            targetId: targetMini.id,
            attackIndex: pendingAttack?.attackerId === attackerId ? pendingAttack.attackIndex : undefined,
            attackName: pendingAttack?.attackerId === attackerId ? pendingAttack.name : undefined,
          },
        });
        setToolMode((m) => (m === 'game' ? 'game' : 'interact'));
        setPendingAttack(null);
        return;
      }

      const toX = targetMini ? targetMini.x : target.x;
      const toZ = targetMini ? targetMini.z : target.z;
      const effect: AttackEffectEvent = {
        id: `atk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fromX: attacker.x,
        fromZ: attacker.z,
        toX,
        toZ,
        color: attacker.color || '#f97316',
        attackerName: attacker.name,
        attackerId: attacker.id,
        targetName: targetMini?.name,
        targetId: targetMini?.id,
        sceneId: viewSceneIdRef.current,
        timestamp: Date.now(),
      };
      setAttackEffect(effect);
      setToolMode((m) => (m === 'game' ? 'game' : 'interact'));
      sendWs({ type: 'attack:trigger', payload: { effect, sceneId: viewSceneIdRef.current } });
      if (pendingAttack && pendingAttack.attackerId === attackerId) {
        sendWs({
          type: 'dice:roll',
          payload: {
            die: 20,
            count: 1,
            modifier: pendingAttack.bonus,
            label: `${pendingAttack.name} · Acerto`,
          },
        });
        const dmg = parseDiceFormula(pendingAttack.damage);
        if (dmg) {
          sendWs({
            type: 'dice:roll',
            payload: {
              die: dmg.die,
              count: dmg.count,
              modifier: dmg.modifier,
              label: `${pendingAttack.name} · Dano`,
            },
          });
        }
        setPendingAttack(null);
      }
    },
    [pendingAttack, sendWs, role, userName, showError]
  );

  // ===== Modo Jogo: clique no chao anda ate la; clique em inimigo corre e golpeia =====
  type GameOrder =
    | { kind: 'move'; actorId: string; x: number; z: number }
    | { kind: 'attack'; actorId: string; targetId: string };
  const gameOrderRef = useRef<GameOrder | null>(null);
  const sceneFilteredRef = useRef(sceneFilteredRoomState);
  sceneFilteredRef.current = sceneFilteredRoomState;
  const handleTriggerAttackRef = useRef(handleTriggerAttack);
  handleTriggerAttackRef.current = handleTriggerAttack;
  const handleMoveMiniRef = useRef(handleMoveMini);
  handleMoveMiniRef.current = handleMoveMini;
  const openVendorStationRef = useRef<
    ((station: MiniatureData, actor: MiniatureData, kind: 'merchant' | 'blacksmith') => void) | null
  >(null);

  const handleGameClick = useCallback(
    (click: { miniId?: string; x: number; z: number }) => {
      const minis = roomStateRef.current.miniatures || {};
      const selected = selectedMiniIdRef.current ? minis[selectedMiniIdRef.current] : undefined;
      let actor: MiniatureData | undefined =
        selected && !selected.isPropOnly ? selected : undefined;
      if (role === 'player' || !actor) {
        actor =
          role === 'player' && selected && !selected.isPropOnly && !selected.sheet?.isMonster
            ? selected
            : findPlayerControlledMini(minis);
      }
      if (!actor) {
        showError('Selecione um personagem para jogar.');
        return;
      }
      const clicked = click.miniId ? minis[click.miniId] : undefined;
      if (clicked && !clicked.isPropOnly && clicked.id !== actor.id) {
        // Nunca ataca ao clicar em personagens/NPCs: se for NPC próximo, abre diálogo;
        // para o Mestre, permite selecionar o personagem normalmente.
        gameOrderRef.current = null;
        const clickedIsNpc =
          !isTrainingDummy(clicked) &&
          Boolean(clicked.aiControlled || clicked.sheet?.isMonster || clicked.ownerName === '__GM__');
        if (clickedIsNpc && Math.hypot(clicked.x - actor.x, clicked.z - actor.z) <= 3.5) {
          const vendorKind = inferAdventureStationKind(clicked);
          if (
            (vendorKind === 'merchant' || vendorKind === 'blacksmith') &&
            !clicked.dead &&
            (typeof clicked.hp !== 'number' || clicked.hp > 0)
          ) {
            openVendorStationRef.current?.(clicked, actor, vendorKind);
            return;
          }
          setNpcTalk({ npcId: clicked.id, playerMiniId: actor.id });
          sendWs({ type: 'npc:interact', payload: { npcId: clicked.id, playerMiniId: actor.id } });
          return;
        }
        if (role === 'gm') {
          setSelectedMiniId(clicked.id);
          setSelectedMiniIds([clicked.id]);
        }
        return;
      }
      if (clicked && clicked.id === actor.id) {
        setSelectedMiniId(actor.id);
        setSelectedMiniIds([actor.id]);
        gameOrderRef.current = null;
        return;
      }
      const combatBlocked = combatBlockReason(roomStateRef.current, actor, 'move');
      if (combatBlocked) {
        gameOrderRef.current = null;
        showError(combatBlocked);
        return;
      }
      const even = (actor.footprint || 1) % 2 === 0;
      const snap = (v: number) => (even ? Math.floor(v) + 0.5 : Math.round(v));
      gameOrderRef.current = {
        kind: 'move',
        actorId: actor.id,
        x: snap(click.x),
        z: snap(click.z),
      };
    },
    [role, findPlayerControlledMini, showError, sendWs]
  );

  useEffect(() => {
    gameOrderRef.current = null;
  }, [roomState.combat?.turnKey, roomState.combat?.phase, roomState.combat?.active]);

  useEffect(() => {
    if (toolMode !== 'game') {
      gameOrderRef.current = null;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') gameOrderRef.current = null;
    };
    window.addEventListener('keydown', onKey);

    const RUN_MS = 260;
    const WALK_MS = 430;
    const RUN_MIN_DIST = 3.5;
    const ATTACK_RANGE = 1.5;
    const NEIGHBORS: Array<[number, number]> = [
      [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
    ];
    let lastAttackAt = 0;
    let stuckTicks = 0;
    let lastKey = '';
    let warnedAt = 0;
    const warn = (msg: string) => {
      const t = Date.now();
      if (t - warnedAt > 2500) {
        warnedAt = t;
        showError(msg);
      }
    };

    let stopped = false;
    let nextDelay = 120;
    let timerId = 0;
    const tickBody = () => {
      const order = gameOrderRef.current;
      if (!order) return;
      const state = roomStateRef.current;
      const actor = state.miniatures?.[order.actorId];
      if (!actor || (actor.hp ?? 1) <= 0) {
        gameOrderRef.current = null;
        return;
      }
      const scene = sceneFilteredRef.current;
      const here = { x: actor.x, z: actor.z };

      let goalFn: (c: { x: number; z: number }) => boolean;
      let facePoint: { x: number; z: number } | null = null;
      if (order.kind === 'attack') {
        const target = state.miniatures?.[order.targetId];
        if (!target || (target.hp ?? 1) <= 0 || (target.sceneId || '') !== (actor.sceneId || '')) {
          gameOrderRef.current = null;
          return;
        }
        facePoint = { x: target.x, z: target.z };
        const reach = ATTACK_RANGE + ((target.footprint || 1) - 1) / 2;
        if (Math.hypot(target.x - here.x, target.z - here.z) <= reach) {
          gameOrderRef.current = null;
          const now = Date.now();
          if (now - lastAttackAt < 700) return;
          lastAttackAt = now;
          const rot = Math.atan2(target.x - here.x, target.z - here.z);
          if (Math.abs(rot - actor.rotationY) > 0.05) {
            handleMoveMiniRef.current(actor.id, actor.x, actor.z, rot);
          }
          handleTriggerAttackRef.current(actor.id, { targetId: target.id, x: target.x, z: target.z });
          return;
        }
        goalFn = (c) => Math.hypot(target.x - c.x, target.z - c.z) <= reach;
      } else {
        if (Math.hypot(order.x - here.x, order.z - here.z) < 0.3) {
          gameOrderRef.current = null;
          return;
        }
        goalFn = (c) => Math.abs(c.x - order.x) < 0.3 && Math.abs(c.z - order.z) < 0.3;
      }

      const aim = facePoint
        ? { x: facePoint.x - here.x, z: facePoint.z - here.z }
        : { x: (order as { x: number }).x - here.x, z: (order as { z: number }).z - here.z };
      const aimLen = Math.hypot(aim.x, aim.z) || 1;
      const dirs = [...NEIGHBORS].sort(
        (a, b) =>
          (b[0] * aim.x + b[1] * aim.z) / (Math.hypot(b[0], b[1]) * aimLen) -
          (a[0] * aim.x + a[1] * aim.z) / (Math.hypot(a[0], a[1]) * aimLen)
      );
      const key = (c: { x: number; z: number }) => `${c.x},${c.z}`;
      const free = (c: { x: number; z: number }) => {
        if (c.x < 0 || c.z < 0 || c.x > (scene.cols || 20) - 1 || c.z > (scene.rows || 20) - 1) return false;
        return canMiniOccupy(scene, actor, c.x, c.z);
      };
      const parents = new Map<string, { x: number; z: number } | null>([[key(here), null]]);
      let frontier = [here];
      let found: { x: number; z: number } | null = null;
      for (let depth = 0; depth < 60 && frontier.length && !found && parents.size < 3000; depth += 1) {
        const next: Array<{ x: number; z: number }> = [];
        for (const cell of frontier) {
          for (const [dx, dz] of dirs) {
            const c = { x: cell.x + dx, z: cell.z + dz };
            if (parents.has(key(c)) || !free(c)) continue;
            if (dx !== 0 && dz !== 0 && (!free({ x: cell.x + dx, z: cell.z }) || !free({ x: cell.x, z: cell.z + dz }))) {
              continue;
            }
            parents.set(key(c), cell);
            if (goalFn(c)) {
              found = c;
              break;
            }
            next.push(c);
          }
          if (found) break;
        }
        frontier = next;
      }
      if (!found) {
        warn('Sem caminho até lá.');
        gameOrderRef.current = null;
        return;
      }
      let step: { x: number; z: number } = found;
      for (;;) {
        const p = parents.get(key(step));
        if (!p || (p.x === here.x && p.z === here.z)) break;
        step = p;
      }

      const blocked = combatBlockReason(state, actor, 'move', step.x, step.z);
      if (blocked) {
        warn(blocked);
        gameOrderRef.current = null;
        return;
      }
      const stuckKey = `${actor.id}:${here.x},${here.z}`;
      stuckTicks = stuckKey === lastKey ? stuckTicks + 1 : 0;
      lastKey = stuckKey;
      if (stuckTicks >= 4) {
        gameOrderRef.current = null;
        return;
      }
      const remaining = Math.hypot(aim.x, aim.z);
      nextDelay = remaining > RUN_MIN_DIST || order.kind === 'attack' ? RUN_MS : WALK_MS;
      handleMoveMiniRef.current(actor.id, step.x, step.z, Math.atan2(step.x - here.x, step.z - here.z));
    };
    const tick = () => {
      nextDelay = 120;
      tickBody();
      if (!stopped) timerId = window.setTimeout(tick, nextDelay);
    };
    timerId = window.setTimeout(tick, 120);

    return () => {
      stopped = true;
      window.clearTimeout(timerId);
      window.removeEventListener('keydown', onKey);
    };
  }, [toolMode, role, showError]);

  const handleStartAttackAim = useCallback(
    (attackerId: string, attack: { name: string; bonus: number; damage: string; attackIndex?: number }) => {
      setSheetMiniId(null);
      setSelectedMiniId(attackerId);
      setPendingAttack({ attackerId, ...attack });
      setToolMode((m) => (m === 'game' && roomStateRef.current.combat?.active ? 'game' : 'attack'));
    },
    []
  );

  const handlePlaceAnnotation = useCallback(
    (x: number, z: number) => {
      if (role !== 'gm') return;
      const currSceneId = viewSceneIdRef.current;
      const scenes = roomStateRef.current.scenes || effectiveScenes;
      let targetMap = annotationBrush.targetMap;
      let targetMapName = annotationBrush.targetMapName;
      let targetX = annotationBrush.targetX;
      let targetZ = annotationBrush.targetZ;
      if (annotationBrush.kind === 'portal' && !targetMap) {
        const otherScene = Object.values(scenes).find((s) => s.id !== currSceneId);
        if (otherScene) {
          targetMap = otherScene.id;
          targetMapName = otherScene.name;
          if (typeof targetX !== 'number') targetX = Math.floor((otherScene.cols || 16) / 2);
          if (typeof targetZ !== 'number') targetZ = Math.floor((otherScene.rows || 16) / 2);
        } else {
          targetMap = 'blank';
          targetMapName = 'Mapa vazio';
          if (typeof targetX !== 'number') targetX = 8;
          if (typeof targetZ !== 'number') targetZ = 8;
        }
      }
      const annotation: MapAnnotation = {
        id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: annotationBrush.kind,
        x,
        z,
        radius: annotationBrush.radius,
        rotationY: annotationBrush.rotationY,
        color: annotationBrush.color,
        label: annotationBrush.label.trim(),
        gmOnly: annotationBrush.gmOnly,
        createdBy: userName,
        targetMap,
        targetMapName,
        targetX,
        targetZ,
        autoTeleport: false,
      };
      recordHistory({
        kind: 'annotation-create',
        label: `Marcador ${annotation.label || annotation.kind}`,
        annotation: { ...annotation },
      });
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        if (nextScenes && nextScenes[currSceneId]) {
          nextScenes[currSceneId] = {
            ...nextScenes[currSceneId],
            annotations: {
              ...(nextScenes[currSceneId].annotations || {}),
              [annotation.id]: annotation,
            },
          };
        }
        const firstSceneKey = nextScenes ? Object.keys(nextScenes)[0] : undefined;
        const isRootScene = !nextScenes || currSceneId === (prev.activeSceneId || firstSceneKey);
        return {
          ...prev,
          ...(isRootScene
            ? { annotations: { ...(prev.annotations || {}), [annotation.id]: annotation } }
            : {}),
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });
      setSelectedAnnotationId(annotation.id);
      sendWs({ type: 'annotation:create', payload: { annotation, sceneId: currSceneId } });
    },
    [role, annotationBrush, userName, effectiveScenes, recordHistory, sendWs]
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<MapAnnotation>) => {
      if (role !== 'gm') return;
      const currSceneId = viewSceneIdRef.current;
      const sceneAnns = roomStateRef.current.scenes?.[currSceneId]?.annotations;
      const sceneKey = findAnnotationKey(sceneAnns, id);
      const rootKey = findAnnotationKey(roomStateRef.current.annotations, id);
      const existing =
        (sceneKey && sceneAnns ? sceneAnns[sceneKey] : undefined) ||
        (rootKey && roomStateRef.current.annotations ? roomStateRef.current.annotations[rootKey] : undefined);
      if (!existing) return;
      const canonicalId = existing.id || id;
      const nextAnn: MapAnnotation = { ...existing, ...patch, id: canonicalId };
      recordHistory({
        kind: 'annotation-update',
        label: `Editar marcador`,
        id: canonicalId,
        before: { ...existing },
        after: nextAnn,
        timestamp: Date.now(),
      });
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        let updatedScene = false;
        if (nextScenes && nextScenes[currSceneId]?.annotations) {
          const prevKey = findAnnotationKey(nextScenes[currSceneId].annotations, canonicalId) ||
            findAnnotationKey(nextScenes[currSceneId].annotations, id);
          if (prevKey) {
            const nextSceneAnns = { ...nextScenes[currSceneId].annotations };
            if (prevKey !== canonicalId) delete nextSceneAnns[prevKey];
            nextSceneAnns[canonicalId] = nextAnn;
            nextScenes[currSceneId] = {
              ...nextScenes[currSceneId],
              annotations: nextSceneAnns,
            };
            updatedScene = true;
          }
        }
        const prevRootKey =
          findAnnotationKey(prev.annotations, canonicalId) || findAnnotationKey(prev.annotations, id);
        if (!prevRootKey && !updatedScene) return prev;
        let nextRootAnns = prev.annotations;
        if (prevRootKey) {
          nextRootAnns = { ...(prev.annotations || {}) };
          if (prevRootKey !== canonicalId) delete nextRootAnns[prevRootKey];
          nextRootAnns[canonicalId] = nextAnn;
        }
        return {
          ...prev,
          ...(prevRootKey ? { annotations: nextRootAnns } : {}),
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });
      sendWs({ type: 'annotation:update', payload: { id: canonicalId, patch, sceneId: currSceneId } });
    },
    [role, recordHistory, sendWs]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      if (role !== 'gm') return;
      const currSceneId = viewSceneIdRef.current;
      const sceneAnns = roomStateRef.current.scenes?.[currSceneId]?.annotations;
      const sceneKey = findAnnotationKey(sceneAnns, id);
      const rootKey = findAnnotationKey(roomStateRef.current.annotations, id);
      const existing =
        (sceneKey && sceneAnns ? sceneAnns[sceneKey] : undefined) ||
        (rootKey && roomStateRef.current.annotations ? roomStateRef.current.annotations[rootKey] : undefined);
      if (!existing) return;
      const canonicalId = existing.id || id;
      recordHistory({
        kind: 'annotation-delete',
        label: `Remover marcador`,
        annotation: { ...existing, id: canonicalId },
      });
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        let removedFromScene = false;
        if (nextScenes && nextScenes[currSceneId]?.annotations) {
          const prevKey =
            findAnnotationKey(nextScenes[currSceneId].annotations, canonicalId) ||
            findAnnotationKey(nextScenes[currSceneId].annotations, id);
          if (prevKey) {
            const nextSceneAnns = { ...nextScenes[currSceneId].annotations };
            delete nextSceneAnns[prevKey];
            delete nextSceneAnns[canonicalId];
            nextScenes[currSceneId] = {
              ...nextScenes[currSceneId],
              annotations: nextSceneAnns,
            };
            removedFromScene = true;
          }
        }
        const prevRootKey =
          findAnnotationKey(prev.annotations, canonicalId) || findAnnotationKey(prev.annotations, id);
        if (!prevRootKey && !removedFromScene) return prev;
        const next = { ...(prev.annotations || {}) };
        if (prevRootKey) delete next[prevRootKey];
        delete next[canonicalId];
        return {
          ...prev,
          annotations: next,
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });
      setSelectedAnnotationId((curr) => (curr === id || curr === canonicalId ? null : curr));
      sendWs({ type: 'annotation:delete', payload: { id: canonicalId, sceneId: currSceneId } });
    },
    [role, recordHistory, sendWs]
  );

  const handleChangePreset = useCallback(
    (preset: MapPresetId) => {
      const curr = roomStateRef.current;
      const before = cloneSnapshot(
        curr.presetName,
        curr.tiles,
        curr.miniatures,
        curr.annotations || {}
      );
      if (preset === 'demo_world') {
        const world = buildConnectedDemoWorld();
        const villageScene = world.scenes[world.activeSceneId];
        const mergedMinis: Record<string, MiniatureData> = { ...world.miniatures };
        // Preserva personagens criados pelos jogadores na entrada da Vila da Floresta
        for (const [mid, m] of Object.entries(curr.miniatures || {})) {
          if (!m.isPropOnly && !m.sheet?.isMonster && m.ownerName && m.ownerName !== '__GM__') {
            mergedMinis[mid] = {
              ...m,
              x: world.spawnPoint.x,
              z: world.spawnPoint.z,
              sceneId: world.activeSceneId,
            };
          }
        }
        setRoomState((prev) => ({
          ...prev,
          presetName: villageScene.presetName,
          activeSceneId: world.activeSceneId,
          scenes: world.scenes,
          cols: villageScene.cols,
          rows: villageScene.rows,
          environment: villageScene.environment,
          tiles: villageScene.tiles,
          annotations: villageScene.annotations,
          miniatures: mergedMinis,
        }));
        setViewSceneId(world.activeSceneId);
        setSelectedMiniId(null);
        setSelectedAnnotationId(null);
        sendWs({
          type: 'map:restore',
          payload: {
            sceneId: world.activeSceneId,
            activeSceneId: world.activeSceneId,
            scenes: world.scenes,
            presetName: villageScene.presetName,
            cols: villageScene.cols,
            rows: villageScene.rows,
            environment: villageScene.environment,
            tiles: villageScene.tiles,
            annotations: villageScene.annotations,
            miniatures: mergedMinis,
          },
        });
        return;
      }

      const next = buildMapPreset(preset);
      const targetSceneId = viewSceneIdRef.current || curr.activeSceneId || 'scene-default';
      // Vincula as miniaturas do cenario a cena ativa e preserva herois dos jogadores!
      const mergedMinis: Record<string, MiniatureData> = {};
      for (const [mid, m] of Object.entries(next.miniatures)) {
        mergedMinis[mid] = { ...m, sceneId: targetSceneId };
      }
      // Mantem miniaturas de OUTRAS cenas intactas
      for (const [mid, m] of Object.entries(curr.miniatures || {})) {
        const mScene = m.sceneId || 'scene-default';
        if (mScene !== targetSceneId) {
          mergedMinis[mid] = m;
        } else if (!m.isPropOnly && !m.sheet?.isMonster && m.ownerName && m.ownerName !== '__GM__') {
          // Preserva o personagem do jogador no ponto de chegada do novo cenario
          mergedMinis[mid] = {
            ...m,
            x: next.spawnPoint.x,
            z: next.spawnPoint.z,
            sceneId: targetSceneId,
          };
        }
      }

      const after = cloneSnapshot(preset, next.tiles, mergedMinis, next.annotations);
      if (userSessionRef.current.role === 'gm') {
        recordHistory({
          kind: 'preset',
          label: `Trocar mapa (${preset})`,
          before,
          after,
        });
      }
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        if (nextScenes && nextScenes[targetSceneId]) {
          nextScenes[targetSceneId] = {
            ...nextScenes[targetSceneId],
            presetName: preset,
            cols: next.cols,
            rows: next.rows,
            environment: next.environment,
            tiles: next.tiles,
            annotations: next.annotations,
          };
        }
        return {
          ...prev,
          presetName: preset,
          cols: next.cols,
          rows: next.rows,
          environment: next.environment,
          tiles: next.tiles,
          miniatures: mergedMinis,
          annotations: next.annotations,
          scenes: nextScenes,
        };
      });
      setSelectedMiniId(null);
      setSelectedAnnotationId(null);
      sendWs({
        type: 'map:restore',
        payload: {
          sceneId: targetSceneId,
          presetName: preset,
          cols: next.cols,
          rows: next.rows,
          environment: next.environment,
          tiles: next.tiles,
          miniatures: mergedMinis,
          annotations: next.annotations,
        },
      });
    },
    [recordHistory, sendWs]
  );

  const handleResizeBoard = useCallback(
    (cols: number, rows: number) => {
      if (role !== 'gm') return;
      if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 4 || rows < 4 || cols > 32 || rows > 32) {
        showError('Escolha de 4 a 32 colunas e linhas para o tabuleiro.');
        return;
      }

      const current = sceneFilteredRoomState;
      if (cols === current.cols && rows === current.rows) return;

      const nextTiles = Object.fromEntries(
        Object.entries(current.tiles || {}).filter(
          ([, tile]) => tile.x >= 0 && tile.z >= 0 && tile.x < cols && tile.z < rows
        )
      );
      const nextAnnotations = Object.fromEntries(
        Object.entries(current.annotations || {}).filter(
          ([, annotation]) =>
            annotation.x >= 0 &&
            annotation.z >= 0 &&
            annotation.x < cols &&
            annotation.z < rows
        )
      );
      const outOfBoundsMiniIds = new Set(
        Object.values(current.miniatures || {})
          .filter((mini) => mini.x < 0 || mini.z < 0 || mini.x >= cols || mini.z >= rows)
          .map((mini) => mini.id)
      );
      const nextMiniatures = Object.fromEntries(
        Object.entries(roomStateRef.current.miniatures || {}).filter(
          ([id]) => !outOfBoundsMiniIds.has(id)
        )
      );
      const removedTiles = Object.keys(current.tiles || {}).length - Object.keys(nextTiles).length;
      const removedAnnotations =
        Object.keys(current.annotations || {}).length - Object.keys(nextAnnotations).length;

      if (
        (removedTiles > 0 || outOfBoundsMiniIds.size > 0 || removedAnnotations > 0) &&
        !window.confirm(
          `Reduzir o tabuleiro removerá ${removedTiles} terrenos, ${outOfBoundsMiniIds.size} miniaturas e ${removedAnnotations} marcadores que ficarem fora dos limites. Continuar?`
        )
      ) {
        return;
      }

      const sceneId = viewSceneIdRef.current;
      setRoomState((prev) => {
        const scenes =
          prev.scenes?.[sceneId]
            ? {
                ...prev.scenes,
                [sceneId]: {
                  ...prev.scenes[sceneId],
                  cols,
                  rows,
                  tiles: nextTiles,
                  annotations: nextAnnotations,
                },
              }
            : prev.scenes;
        return {
          ...prev,
          cols,
          rows,
          tiles: nextTiles,
          miniatures: nextMiniatures,
          annotations: nextAnnotations,
          scenes,
        };
      });
      sendWs({
        type: 'map:restore',
        payload: {
          sceneId,
          cols,
          rows,
          tiles: nextTiles,
          miniatures: nextMiniatures,
          annotations: nextAnnotations,
        },
      });
    },
    [role, sceneFilteredRoomState, showError, sendWs]
  );

  const handleLoadScenarioOrPreset = useCallback(
    (
      targetMapId: string,
      keepPlayerHeroes = true,
      arrival?: { x: number; z: number; miniId?: string }
    ) => {
      const curr = roomStateRef.current;
      const before = cloneSnapshot(
        curr.presetName,
        curr.tiles,
        curr.miniatures,
        curr.annotations || {}
      );

      const savedList = getSavedScenarios();
      const custom = savedList.find((s) => s.id === targetMapId || s.name === targetMapId);

      let targetTiles: Record<string, TileCell>;
      let targetMinis: Record<string, MiniatureData>;
      let targetAnns: Record<string, MapAnnotation>;
      let sceneTitle: string;
      let targetCols = curr.cols || BOARD_COLS;
      let targetRows = curr.rows || BOARD_ROWS;

      if (custom) {
        targetTiles = JSON.parse(JSON.stringify(custom.tiles || {}));
        targetMinis = JSON.parse(JSON.stringify(custom.miniatures || {}));
        targetAnns = JSON.parse(JSON.stringify(custom.annotations || {}));
        sceneTitle = custom.name;
        if (custom.cols) targetCols = custom.cols;
        if (custom.rows) targetRows = custom.rows;
      } else {
        const preset = buildMapPreset((targetMapId || 'blank') as MapPresetId);
        targetTiles = preset.tiles;
        targetMinis = preset.miniatures;
        targetAnns = preset.annotations;
        sceneTitle = targetMapId;
      }

      const currSceneId = viewSceneIdRef.current;
      for (const m of Object.values(targetMinis)) {
        m.sceneId = currSceneId;
      }

      // Preserva e migra heróis dos jogadores para o novo cenário
      if (keepPlayerHeroes) {
        const playerHeroes = Object.values(curr.miniatures || {}).filter(
          (m) => !m.isPropOnly && !m.sheet?.isMonster && m.ownerName !== '__GM__'
        );
        for (const hero of playerHeroes) {
          if (arrival && arrival.miniId === hero.id) {
            targetMinis[hero.id] = {
              ...hero,
              x: arrival.x,
              z: arrival.z,
            };
          } else if (arrival && !targetMinis[hero.id]) {
            targetMinis[hero.id] = {
              ...hero,
              x: arrival.x + (Math.random() - 0.5) * 1.5,
              z: arrival.z + (Math.random() - 0.5) * 1.5,
            };
          } else if (!targetMinis[hero.id]) {
            targetMinis[hero.id] = hero;
          }
        }
      }

      audioSynth.playPortalTeleport();

      const after = cloneSnapshot(sceneTitle, targetTiles, targetMinis, targetAnns);
      if (userSessionRef.current.role === 'gm') {
        recordHistory({
          kind: 'preset',
          label: `Carregar cenário (${sceneTitle})`,
          before,
          after,
        });
      }

      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        if (nextScenes && nextScenes[currSceneId]) {
          nextScenes[currSceneId] = {
            ...nextScenes[currSceneId],
            name: sceneTitle,
            presetName: sceneTitle,
            cols: targetCols,
            rows: targetRows,
            tiles: targetTiles,
            annotations: targetAnns,
          };
        }
        return {
          ...prev,
          presetName: sceneTitle,
          cols: targetCols,
          rows: targetRows,
          tiles: targetTiles,
          miniatures: targetMinis,
          annotations: targetAnns,
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });

      setSelectedMiniId(arrival?.miniId || null);
      setSelectedAnnotationId(null);

      sendWs({
        type: 'map:restore',
        payload: {
          sceneId: currSceneId,
          presetName: sceneTitle,
          cols: targetCols,
          rows: targetRows,
          tiles: targetTiles,
          miniatures: targetMinis,
          annotations: targetAnns,
        },
      });

      if (custom?.music && custom.music.videoId) {
        sendWs({
          type: 'music:control',
          payload: {
            action: 'set_and_play',
            videoId: custom.music.videoId,
            title: custom.music.title,
          },
        });
      }
    },
    [recordHistory, sendWs]
  );

  const purgeUnusedModelsForScene = useCallback((targetSceneId: string, keepMiniId?: string) => {
    const allMinis = roomStateRef.current.miniatures || {};
    const firstSceneId = Object.keys(roomStateRef.current.scenes || effectiveScenes)[0] || 'scene-default';
    const activeSceneMinis: Record<string, MiniatureData> = {};
    for (const [id, m] of Object.entries(allMinis)) {
      const mScene = m.sceneId || firstSceneId;
      if (mScene === targetSceneId || id === keepMiniId) {
        activeSceneMinis[id] = m;
      }
    }
    clearUnusedModelCache(activeSceneMinis);
  }, [effectiveScenes]);

  // Sempre que o cenário visível muda (aba, portal, preset ou WS), libera da memória
  // tudo que pertencia ao cenário anterior logo após o Viewport desmontar os objetos antigos.
  useEffect(() => {
    const t = window.setTimeout(() => {
      purgeUnusedModelsForScene(viewSceneId);
    }, 120);
    return () => window.clearTimeout(t);
  }, [viewSceneId, roomState.presetName, purgeUnusedModelsForScene]);

  const prewarmedPortalsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const target = activePortalPrompt?.portal?.targetMap;
    if (!target || target === '__RETURN__' || prewarmedPortalsRef.current.has(target)) return;
    const scenes = roomStateRef.current.scenes || effectiveScenes;
    const firstSceneId = Object.keys(scenes)[0] || 'scene-default';
    const destScene =
      scenes[target] ||
      Object.values(scenes).find((s) => s.presetName === target);
    const list: Array<{ assetId?: string; remoteUrl?: string }> = [];
    if (destScene) {
      for (const m of Object.values(roomStateRef.current.miniatures || {})) {
        const mScene = m.sceneId || firstSceneId;
        if (mScene === destScene.id && m.format === 'glb' && (m.assetId || m.remoteUrl)) {
          list.push({ assetId: m.assetId, remoteUrl: m.remoteUrl });
        }
      }
    } else if (!target.startsWith('scene-')) {
      const built = buildMapPreset(target as MapPresetId);
      for (const m of Object.values(built.miniatures || {})) {
        if (m.format === 'glb' && (m.assetId || m.remoteUrl)) {
          list.push({ assetId: m.assetId, remoteUrl: m.remoteUrl });
        }
      }
    }
    if (list.length > 0) {
      prewarmedPortalsRef.current.add(target);
      void prewarmAssetBytes(list);
    }
  }, [activePortalPrompt, effectiveScenes]);

  const isDoorPortalTransition = useCallback(
    (portal: MapAnnotation | null, sourceSceneId: string, targetSceneId: string): boolean => {
      const scenes = roomStateRef.current.scenes || effectiveScenes;
      const srcEnv = scenes[sourceSceneId]?.environment || roomStateRef.current.environment;
      const dstEnv = scenes[targetSceneId]?.environment;
      // Entrando ou saindo de interior (taverna, casa, mansão, castelo) -> sempre porta!
      if (srcEnv?.startsWith('interior-') || dstEnv?.startsWith('interior-')) return true;
      if (!portal) return false;
      const labelStr = `${portal.label || ''} ${portal.targetMapName || ''}`.toLowerCase();
      if (/(porta|entrar|taverna|casa|interior|masmorra|catacumba|templo)/.test(labelStr)) {
        return true;
      }
      // Verifica se existe um objeto/modelo de porta ou arco próximo ao portal no cenário de origem
      const allMinis = Object.values(roomStateRef.current.miniatures || {});
      const firstSceneId = Object.keys(scenes)[0] || 'scene-default';
      return allMinis.some((m) => {
        if (!m.isPropOnly) return false;
        const mScene = m.sceneId || firstSceneId;
        if (mScene !== sourceSceneId) return false;
        const idStr = `${m.assetId || ''} ${m.remoteUrl || ''} ${m.name || ''}`.toLowerCase();
        if (!/(door|porta|gate|portao|portão)/.test(idStr)) return false;
        return Math.hypot(m.x - portal.x, m.z - portal.z) <= 2.4;
      });
    },
    [effectiveScenes]
  );

  const runDoorTransition = useCallback(
    (
      targetName: string,
      targetSceneId: string,
      performSwap: () => void,
      keepMiniId?: string,
      variant: 'door' | 'carousel' = 'door',
      arrivalCoords?: { x: number; z: number }
    ) => {
      doorTimersRef.current.forEach((t) => window.clearTimeout(t));
      doorTimersRef.current = [];
      const safeName = targetName || 'Novo Cenário';
      if (variant === 'door') audioSynth.preloadDoorSounds();
      const targetEnv =
        roomStateRef.current.scenes?.[targetSceneId]?.environment ||
        roomStateRef.current.environment ||
        'sunny';
      setDoorTransition({
        targetName: safeName,
        phase: 'entering',
        variant,
        environment: targetEnv,
        loadedAssets: 0,
        totalAssets: 0,
      });

      const t1 = window.setTimeout(async () => {
        // 1. Executa a troca para a nova cena e aguarda 1 frame para o Viewport desmontar
        // a cena antiga e atualizar roomStateRef antes de limpar modelos da RAM/VRAM.
        performSwap();
        await new Promise<void>((resolve) =>
          window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
        );
        purgeUnusedModelsForScene(targetSceneId, keepMiniId);

        // 2. Prioriza o herói do jogador + os objetos próximos ao ponto de chegada;
        // o cenário distante carrega suavemente em fatias logo após abrir a porta (sem engasgar).
        const allMinis = Object.values(roomStateRef.current.miniatures || {});
        const firstSceneId =
          Object.keys(roomStateRef.current.scenes || effectiveScenes)[0] || 'scene-default';
        const arrivalMini = keepMiniId ? roomStateRef.current.miniatures?.[keepMiniId] : undefined;
        const ax = arrivalCoords?.x ?? arrivalMini?.x ?? 8;
        const az = arrivalCoords?.z ?? arrivalMini?.z ?? 8;

        const seenAssetKeys = new Set<string>();
        const assetsToPreload: Array<{
          format: MiniatureData['format'];
          assetId?: string;
          remoteUrl?: string;
          isPropOnly?: boolean;
          priority: number;
          distSq: number;
        }> = [];

        for (const m of allMinis) {
          const mScene = m.sceneId || firstSceneId;
          if (mScene !== targetSceneId && m.id !== keepMiniId) continue;
          if (m.format === 'builtin' || m.format === 'image') continue;
          const key = m.remoteUrl || m.assetId || '';
          if (!key) continue;
          const isHero = m.id === keepMiniId;
          const distSq = (m.x - ax) * (m.x - ax) + (m.z - az) * (m.z - az);
          const priority = isHero ? 0 : distSq <= 144 || !m.isPropOnly ? 1 : 2;
          if (priority > 1) continue;
          if (seenAssetKeys.has(key)) continue;
          seenAssetKeys.add(key);
          assetsToPreload.push({
            format: m.format,
            assetId: m.assetId,
            remoteUrl: m.remoteUrl,
            isPropOnly: m.isPropOnly,
            priority,
            distSq,
          });
        }
        assetsToPreload.sort((a, b) => a.priority - b.priority || a.distSq - b.distSq);

        const totalAssets = assetsToPreload.length;
        let loadedAssets = 0;
        setDoorTransition({
          targetName: safeName,
          phase: 'loading',
          variant,
          environment: targetEnv,
          loadedAssets: 0,
          totalAssets,
        });

        const minWait = new Promise<void>((resolve) => {
          const id = window.setTimeout(resolve, variant === 'carousel' ? 2200 : 280);
          doorTimersRef.current.push(id);
        });

        const preloadEssential =
          totalAssets > 0
            ? Promise.allSettled(
                assetsToPreload.map((asset) => {
                  const source = resolveModelLodSource(
                    asset.assetId,
                    asset.remoteUrl,
                    asset.isPropOnly && asset.priority > 0 ? 'medium' : 'high'
                  );
                  return loadAndParseAsset(
                    asset.format,
                    source.assetId,
                    source.remoteUrl,
                    asset.priority
                  ).finally(() => {
                    loadedAssets += 1;
                    setDoorTransition((curr) =>
                      curr && curr.phase === 'loading'
                        ? { ...curr, loadedAssets, totalAssets }
                        : curr
                    );
                  });
                })
              )
            : Promise.resolve();

        // Garante abertura ágil mantendo o herói e a entrada da sala já montados
        const safetyTimeout = new Promise<void>((resolve) => {
          const id = window.setTimeout(resolve, 2200);
          doorTimersRef.current.push(id);
        });

        await Promise.all([minWait, Promise.race([preloadEssential, safetyTimeout])]);

        // 3. Cenário imediato carregado: abre a porta e libera movimentação sem travar
        if (variant === 'door') audioSynth.playDoorOpen();
        setDoorTransition({
          targetName: safeName,
          phase: 'opening',
          variant,
          environment: targetEnv,
          loadedAssets: totalAssets,
          totalAssets,
        });

        const t2 = window.setTimeout(() => {
          setDoorTransition((curr) => (curr ? { ...curr, phase: 'exiting' } : null));
        }, variant === 'carousel' ? 280 : 780);

        const t3 = window.setTimeout(() => {
          setDoorTransition(null);
        }, variant === 'carousel' ? 640 : 1080);

        doorTimersRef.current.push(t2, t3);
      }, 220);

      doorTimersRef.current = [t1];
    },
    [effectiveScenes, purgeUnusedModelsForScene]
  );

  const handleSelectScene = useCallback(
    (sceneId: string) => {
      setViewSceneId(sceneId);
      setSelectedMiniId(null);
      setSelectedMiniIds([]);
      setSelectedAnnotationId(null);
      sendWs({ type: 'scene:switch', payload: { sceneId } });
    },
    [sendWs]
  );

  const handleCreateScene = useCallback(
    (scene: RoomScene) => {
      setRoomState((prev) => ({
        ...prev,
        scenes: {
          ...(prev.scenes || effectiveScenes),
          [scene.id]: scene,
        },
      }));
      setViewSceneId(scene.id);
      setSelectedMiniId(null);
      setSelectedMiniIds([]);
      setSelectedAnnotationId(null);
      sendWs({ type: 'scene:create', payload: { scene } });
    },
    [effectiveScenes, sendWs]
  );

  const handleChangeEnvironment = useCallback(
    (environment: SceneEnvironment) => {
      if (role !== 'gm') return;
      const currSceneId = viewSceneIdRef.current;
      setRoomState((prev) => {
        const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
        if (nextScenes && nextScenes[currSceneId]) {
          nextScenes[currSceneId] = {
            ...nextScenes[currSceneId],
            environment,
          };
        }
        return {
          ...prev,
          environment,
          ...(nextScenes ? { scenes: nextScenes } : {}),
        };
      });
      sendWs({
        type: 'scene:update',
        payload: { sceneId: currSceneId, patch: { environment } },
      });
    },
    [role, sendWs]
  );

  const handleApplyAiScenario = useCallback(
    (plan: AiScenarioPlan, mode: 'replace' | 'new' = 'replace') => {
      if (userSessionRef.current.role !== 'gm') return;
      const currScene = roomStateRef.current.scenes?.[viewSceneIdRef.current];
      const baseCols = currScene?.cols || roomStateRef.current.cols || BOARD_COLS;
      const baseRows = currScene?.rows || roomStateRef.current.rows || BOARD_ROWS;
      const validDim = (v: unknown) =>
        typeof v === 'number' && Number.isInteger(v) && v >= 4 && v <= 32 ? v : null;
      const requestedCols = validDim(plan.cols);
      const requestedRows = validDim(plan.rows);
      const cols = (mode === 'new' || plan.clear !== false) && requestedCols ? requestedCols : baseCols;
      const rows = (mode === 'new' || plan.clear !== false) && requestedRows ? requestedRows : baseRows;
      if (mode === 'replace' && plan.clear !== false && (cols !== baseCols || rows !== baseRows)) {
        const sceneId = viewSceneIdRef.current;
        setRoomState((prev) => ({
          ...prev,
          cols,
          rows,
          scenes: prev.scenes?.[sceneId]
            ? {
                ...prev.scenes,
                [sceneId]: { ...prev.scenes[sceneId], cols, rows },
              }
            : prev.scenes,
        }));
      }
      const clampInt = (value: unknown, max: number) =>
        Math.max(0, Math.min(max - 1, Math.round(Number(value) || 0)));
      const clampElev = (value: unknown) => Math.max(0, Math.min(4, Math.round(Number(value) || 0)));
      const planned = new Map<string, TileCell>();
      const blank = (x: number, z: number): TileCell => ({
        x,
        z,
        terrain: 'void',
        elevation: 0,
        prop: 'none',
        propRotation: 0,
      });
      const activeTiles =
        roomStateRef.current.scenes?.[viewSceneIdRef.current]?.tiles ||
        roomStateRef.current.tiles ||
        {};
      const isPartialReplace = mode === 'replace' && plan.clear === false;
      const getCell = (x: number, z: number) => {
        const key = tileKey(x, z);
        let cell = planned.get(key);
        if (!cell) {
          const existing = isPartialReplace ? activeTiles[key] : undefined;
          cell = existing ? { ...existing } : blank(x, z);
          planned.set(key, cell);
        }
        return cell;
      };

      for (const fill of plan.fills || []) {
        const terrain = normalizeAiTerrain(fill.terrain);
        if (!terrain) continue;
        const x1 = clampInt(Math.min(fill.x1, fill.x2), cols);
        const x2 = clampInt(Math.max(fill.x1, fill.x2), cols);
        const z1 = clampInt(Math.min(fill.z1, fill.z2), rows);
        const z2 = clampInt(Math.max(fill.z1, fill.z2), rows);
        for (let x = x1; x <= x2; x += 1) {
          for (let z = z1; z <= z2; z += 1) {
            const cell = getCell(x, z);
            cell.terrain = terrain;
            cell.elevation = clampElev(fill.elevation);
          }
        }
      }
      // Converte eventuais props legados da IA em objetos 3D reais do catálogo homologado
      const translatedLegacyObjects: NonNullable<AiScenarioPlan['objects']> = [];
      for (const item of plan.props || []) {
        const mappedId = LEGACY_PROP_TO_CATALOG_ID[String(item.prop || '').trim().toLowerCase()];
        if (mappedId) {
          translatedLegacyObjects.push({
            asset: mappedId,
            x: item.x,
            z: item.z,
            rotation: item.rotation,
          });
        }
      }
      for (const block of plan.blocks || []) {
        const x1 = clampInt(Math.min(block.x1, block.x2 ?? block.x1), cols);
        const x2 = clampInt(Math.max(block.x1, block.x2 ?? block.x1), cols);
        const z1 = clampInt(Math.min(block.z1, block.z2 ?? block.z1), rows);
        const z2 = clampInt(Math.max(block.z1, block.z2 ?? block.z1), rows);
        for (let x = x1; x <= x2; x += 1) {
          for (let z = z1; z <= z2; z += 1) {
            const cell = getCell(x, z);
            cell.collision = true;
            if (cell.terrain === 'void' && block.elevation !== undefined) {
              cell.elevation = clampElev(block.elevation);
            }
          }
        }
      }
      for (const block of plan.unblocks || []) {
        const x1 = clampInt(Math.min(block.x1, block.x2 ?? block.x1), cols);
        const x2 = clampInt(Math.max(block.x1, block.x2 ?? block.x1), cols);
        const z1 = clampInt(Math.min(block.z1, block.z2 ?? block.z1), rows);
        const z2 = clampInt(Math.max(block.z1, block.z2 ?? block.z1), rows);
        for (let x = x1; x <= x2; x += 1) {
          for (let z = z1; z <= z2; z += 1) {
            const cell = getCell(x, z);
            cell.collision = false;
          }
        }
      }

      const newSceneId = `scene-${Date.now()}`;
      const targetSceneId = mode === 'new' ? newSceneId : viewSceneIdRef.current;
      const buildObjects = () => {
        const created: MiniatureData[] = [];
        const existingMinis = Object.values(roomStateRef.current.miniatures || {});
        const catalogList = getEffectiveCatalog();
        const normalizeKey = (s: string) =>
          s
            .trim()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        const resolveCatalogAsset = (rawId: string) => {
          const cleanId = rawId.replace(/^cat:/, '').trim();
          const direct = getEffectiveCatalogItem(cleanId);
          if (direct) return direct;
          const kebab = normalizeKey(cleanId);
          const byKebab = getEffectiveCatalogItem(kebab);
          if (byKebab) return byKebab;
          return catalogList.find(
            (c) => normalizeKey(c.title) === kebab || normalizeKey(c.name) === kebab
          );
        };
        const allPlannedObjects = [...(plan.objects || []), ...translatedLegacyObjects];
        for (const item of allPlannedObjects) {
          const rawAsset = String(item.asset || '').trim();
          const cleanId = rawAsset.replace(/^cat:/, '');
          const asset = resolveCatalogAsset(rawAsset);
          if (asset) {
            const offset = asset.footprint % 2 === 0 ? 0.5 : 0;
            const isMonster = !asset.isPropOnly && asset.category === 'monster';
            created.push({
              id: `mini-${Math.random().toString(36).slice(2, 10)}`,
              name: String(item.name || asset.name).slice(0, 32),
              format: asset.format,
              assetId: `cat:${asset.id}`,
              assetName: asset.name,
              remoteUrl: asset.url,
              x: clampInt(item.x, cols) + offset,
              z: clampInt(item.z, rows) + offset,
              rotationY: (((Math.round(Number(item.rotation) || 0) % 4) + 4) % 4) * (Math.PI / 2),
              footprint: asset.footprint,
              scaleMultiplier: asset.scaleMultiplier * (Number(item.scale) > 0 ? Math.min(3, Number(item.scale)) : 1),
              fixZUp: asset.fixZUp,
              modelRotX: asset.modelRotX || 0,
              modelRotY: asset.modelRotY || 0,
              modelRotZ: asset.modelRotZ || 0,
              showBase: asset.isPropOnly ? false : asset.showBase,
              baseStyle: asset.baseStyle,
              color: asset.color,
              finish: asset.finish,
              hp: asset.isPropOnly ? 0 : isMonster ? 40 : 35,
              maxHp: asset.isPropOnly ? 0 : isMonster ? 40 : 35,
              ownerName: asset.isPropOnly || isMonster ? '__GM__' : '',
              isPropOnly: asset.isPropOnly,
              aiDescription: asset.description,
              collision: asset.collision,
              collisionWidth: asset.collisionWidth,
              collisionDepth: asset.collisionDepth,
              autoRig: asset.autoRig,
              rigConfig: asset.rigConfig ?? undefined,
              modularEquipment: asset.modularEquipment ? { ...asset.modularEquipment } : undefined,
              pickupItem: asset.pickupItem ? { ...asset.pickupItem } : undefined,
              sceneId: targetSceneId,
            });
            continue;
          }
          // Se não está no catálogo fixo, permite clonar um objeto/modelo customizado já presente na mesa (ex.: casas importadas)
          const templateMini = existingMinis.find(
            (m) =>
              m.assetId === rawAsset ||
              m.assetId === cleanId ||
              (m.assetId && m.assetId.replace(/^cat:/, '') === cleanId) ||
              m.name.toLowerCase() === rawAsset.toLowerCase()
          );
          if (templateMini) {
            const offset = (templateMini.footprint || 1) % 2 === 0 ? 0.5 : 0;
            created.push({
              ...structuredClone(templateMini),
              id: `mini-${Math.random().toString(36).slice(2, 10)}`,
              name: String(item.name || templateMini.name).slice(0, 32),
              x: clampInt(item.x, cols) + offset,
              z: clampInt(item.z, rows) + offset,
              rotationY: (((Math.round(Number(item.rotation) || 0) % 4) + 4) % 4) * (Math.PI / 2),
              scaleMultiplier:
                templateMini.scaleMultiplier * (Number(item.scale) > 0 ? Math.min(3, Number(item.scale)) : 1),
              sceneId: targetSceneId,
            });
          }
        }
        return created;
      };
      const spawnObjects = () => buildObjects().forEach((mini) => handleCreateMini(mini));
      const removeObjectsIn = (areas: Array<{ x1: number; z1: number; x2: number; z2: number }> | 'all') => {
        for (const mini of Object.values(roomStateRef.current.miniatures)) {
          if (!mini.isPropOnly) continue;
          if (mini.sceneId && mini.sceneId !== viewSceneIdRef.current) continue;
          const inside =
            areas === 'all' ||
            areas.some(
              (a) =>
                mini.x >= Math.min(a.x1, a.x2) - 0.5 &&
                mini.x <= Math.max(a.x1, a.x2) + 0.5 &&
                mini.z >= Math.min(a.z1, a.z2) - 0.5 &&
                mini.z <= Math.max(a.z1, a.z2) + 0.5
            );
          if (inside) handleDeleteMini(mini.id);
        }
      };

      if (mode === 'replace') handleSculptStrokeStart();
      if (mode === 'replace' && plan.clear !== false) {
        for (const existing of Object.values(activeTiles)) {
          if (planned.has(tileKey(existing.x, existing.z))) continue;
          if (existing.terrain === 'void' && existing.prop === 'none' && !existing.collision) continue;
          handlePaintTile(blank(existing.x, existing.z));
        }
      }
      const requestedEnv =
        plan.environment && VALID_ENVIRONMENTS.includes(plan.environment)
          ? plan.environment
          : undefined;
      if (mode === 'replace') {
        planned.forEach((cell) => handlePaintTile(cell));
        handleSculptStrokeEnd();
        if (requestedEnv) handleChangeEnvironment(requestedEnv);
        if (plan.clear !== false) removeObjectsIn('all');
        else if (plan.removeObjects?.length) removeObjectsIn(plan.removeObjects);
        spawnObjects();
      }

      const newAnnotations: MapAnnotation[] = [];
      (plan.portals || []).forEach((portal, index) => {
        newAnnotations.push({
          id: `ann-${Date.now()}-p${index}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'portal',
          x: clampInt(portal.x, cols),
          z: clampInt(portal.z, rows),
          radius: Math.max(1, Math.min(6, Math.round(Number(portal.radius) || 1))),
          rotationY: 0,
          color: '#a855f7',
          label: String(portal.label || portal.targetMapName || 'Portal').slice(0, 60),
          gmOnly: false,
          createdBy: userName,
          targetMapName: portal.targetMapName ? String(portal.targetMapName).slice(0, 80) : undefined,
          targetX: portal.targetX !== undefined ? Number(portal.targetX) : undefined,
          targetZ: portal.targetZ !== undefined ? Number(portal.targetZ) : undefined,
          autoTeleport: false,
        });
      });
      (plan.markers || []).forEach((marker, index) => {
        newAnnotations.push({
          id: `ann-${Date.now()}-m${index}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'marker',
          x: clampInt(marker.x, cols),
          z: clampInt(marker.z, rows),
          radius: Math.max(1, Math.min(6, Math.round(Number(marker.radius) || 1))),
          rotationY: 0,
          color: '#f59e0b',
          label: String(marker.label || '').slice(0, 60),
          gmOnly: Boolean(marker.gmOnly),
          createdBy: userName,
        });
      });
      if (mode === 'new') {
        const tiles: Record<string, TileCell> = {};
        planned.forEach((cell, key) => {
          tiles[key] = cell;
        });
        const annotations: Record<string, MapAnnotation> = {};
        newAnnotations.forEach((annotation) => {
          annotations[annotation.id] = annotation;
        });
        handleCreateScene({
          id: newSceneId,
          name: String(plan.name || 'Cenário da IA').slice(0, 60),
          presetName: 'blank',
          environment: requestedEnv,
          cols,
          rows,
          tiles,
          annotations,
        });
        spawnObjects();
        return;
      }
      for (const annotation of newAnnotations) {
        recordHistory({
          kind: 'annotation-create',
          label: `Marcador ${annotation.label || annotation.kind}`,
          annotation: { ...annotation },
        });
        setRoomState((prev) => {
          const currSceneId = viewSceneIdRef.current;
          const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
          if (nextScenes && nextScenes[currSceneId]) {
            nextScenes[currSceneId] = {
              ...nextScenes[currSceneId],
              annotations: {
                ...(nextScenes[currSceneId].annotations || {}),
                [annotation.id]: annotation,
              },
            };
          }
          return {
            ...prev,
            annotations: { ...(prev.annotations || {}), [annotation.id]: annotation },
            ...(nextScenes ? { scenes: nextScenes } : {}),
          };
        });
        sendWs({ type: 'annotation:create', payload: { annotation, sceneId: viewSceneIdRef.current } });
      }
    },
    [handleChangeEnvironment, handleCreateScene, handleCreateMini, handleDeleteMini, handlePaintTile, handleSculptStrokeStart, handleSculptStrokeEnd, recordHistory, sendWs, userName]
  );

  const handleDeleteScene = useCallback(
    (sceneId: string) => {
      const scenes = roomStateRef.current.scenes || effectiveScenes;
      if (Object.keys(scenes).length <= 1) {
        alert('A mesa precisa ter ao menos um mapa ativo.');
        return;
      }
      const firstSceneId = Object.keys(scenes)[0];
      const nextScenes = { ...scenes };
      delete nextScenes[sceneId];
      const remainingId = Object.keys(nextScenes)[0];
      if (viewSceneIdRef.current === sceneId) {
        setViewSceneId(remainingId);
      }
      setRoomState((prev) => {
        const nextMinis: Record<string, MiniatureData> = {};
        for (const [id, m] of Object.entries(prev.miniatures || {})) {
          const belongsToDeleted = m.sceneId === sceneId || (!m.sceneId && sceneId === firstSceneId);
          if (!belongsToDeleted) {
            nextMinis[id] = m;
          } else if (!m.isPropOnly && !m.sheet?.isMonster) {
            nextMinis[id] = { ...m, sceneId: remainingId };
          }
        }
        return {
          ...prev,
          scenes: nextScenes,
          miniatures: nextMinis,
        };
      });
      sendWs({ type: 'scene:delete', payload: { sceneId } });
    },
    [effectiveScenes, sendWs]
  );

  const handleMoveMiniToScene = useCallback(
    (
      miniId: string,
      sceneId: string,
      targetX = 8,
      targetZ = 8,
      targetRotY?: number,
      opts?: {
        portalReturnStack?: MiniatureData['portalReturnStack'];
        sceneOverride?: RoomScene;
        cooldownMs?: number;
      }
    ) => {
      const existing = roomStateRef.current.miniatures[miniId];
      if (!existing) return;
      // Cancela qualquer movimento em lote pendente no modo Game: sem isso,
      // o flush agendado (550ms) sobrescrevia o teleporte e puxava o personagem
      // de volta para a cena e posição antigas!
      delete pendingMiniMovesRef.current[miniId];
      cancelPendingWsMove(miniId);
      delete lastWsMoveSentPayloadRef.current[miniId];
      if (
        Object.keys(pendingMiniMovesRef.current).length === 0 &&
        flushMiniMovesTimerRef.current !== null
      ) {
        window.clearTimeout(flushMiniMovesTimerRef.current);
        flushMiniMovesTimerRef.current = null;
      }
      const prevSceneId = existing.sceneId || viewSceneIdRef.current;
      const nextRotY = typeof targetRotY === 'number' && Number.isFinite(targetRotY)
        ? targetRotY
        : existing.rotationY;
      // Nunca chega dentro de parede/porta com colisão (era o que travava o
      // personagem ao voltar por uma porta).
      if (!existing.isPropOnly) {
        const spot = findFreeArrivalSpot(
          roomStateRef.current,
          sceneId,
          existing,
          targetX,
          targetZ,
          nextRotY,
          opts?.sceneOverride
        );
        targetX = spot.x;
        targetZ = spot.z;
      }
      // Quem acabou de atravessar não reabre o prompt do portal onde chegou:
      // precisa sair do raio dele primeiro.
      portalCooldownRef.current[miniId] = Date.now() + (opts?.cooldownMs ?? 1500);
      delete portalEntryPositionsRef.current[miniId];
      const arrivalScene =
        opts?.sceneOverride ||
        roomStateRef.current.scenes?.[sceneId] ||
        effectiveScenes[sceneId];
      const arrivalAnns = arrivalScene?.annotations || {};
      const arrivalPortal = Object.values(arrivalAnns).find(
        (a) =>
          a.kind === 'portal' &&
          a.targetMap &&
          Math.hypot(targetX - a.x, targetZ - a.z) <= Math.max(0.65, (a.radius || 1) * 0.95)
      );
      if (arrivalPortal) portalInsideRef.current[miniId] = arrivalPortal.id;
      else delete portalInsideRef.current[miniId];
      if (gameOrderRef.current?.actorId === miniId) gameOrderRef.current = null;

      const now = Date.now();
      localMoveAtRef.current[miniId] = now;
      localTeleportRef.current[miniId] = {
        sceneId,
        x: targetX,
        z: targetZ,
        rotationY: nextRotY,
        at: now,
      };
      if (opts?.portalReturnStack !== undefined) {
        portalReturnStackRef.current[miniId] = opts.portalReturnStack;
      }

      const updated: MiniatureData = {
        ...existing,
        sceneId,
        x: targetX,
        z: targetZ,
        rotationY: nextRotY,
        ...(opts?.portalReturnStack !== undefined
          ? { portalReturnStack: opts.portalReturnStack }
          : {}),
      };
      setRoomState((prev) => ({
        ...prev,
        miniatures: {
          ...prev.miniatures,
          [miniId]: updated,
        },
      }));
      if (prevSceneId === sceneId) {
        viewportMoveRef.current?.(miniId, targetX, targetZ, nextRotY);
      }
      sendWs({
        type: 'mini:move',
        payload: {
          id: miniId,
          x: targetX,
          z: targetZ,
          rotationY: nextRotY,
          sceneId,
        },
      });
      if (opts?.portalReturnStack !== undefined) {
        sendWs({
          type: 'mini:update',
          payload: { id: miniId, patch: { portalReturnStack: opts.portalReturnStack } },
        });
      }
      if (role === 'player' && existing.ownerName && existing.ownerName.toLowerCase() === userName.toLowerCase()) {
        setViewSceneId(sceneId);
      }
    },
    [effectiveScenes, role, userName, sendWs]
  );

  const handleGatherAllToScene = useCallback(
    (sceneId: string) => {
      if (role !== 'gm') return;
      const curr = roomStateRef.current;
      const targetScene = curr.scenes?.[sceneId];
      const targetCols = Math.max(4, Math.min(32, targetScene?.cols || curr.cols || 20));
      const targetRows = Math.max(4, Math.min(32, targetScene?.rows || curr.rows || 20));
      const startX = Math.max(1, Math.floor(targetCols / 2) - 2);
      const startZ = Math.max(1, Math.floor(targetRows / 2));
      const nextMinis = { ...curr.miniatures };
      let offset = 0;
      for (const [id, mini] of Object.entries(nextMinis)) {
        if (mini.isPropOnly) continue;
        if (mini.sheet?.isMonster) continue;
        const cleanId = (mini.assetId || '').replace(/^cat:/, '');
        if (getEffectiveCatalogItem(cleanId)?.category === 'monster') continue;
        const owner = (mini.ownerName || '').trim();
        // Reúne apenas personagens vinculados a um jogador ou ao nome do Mestre (exclui NPCs/monstros sem dono ou '__GM__')
        if (!owner || owner === '__GM__') continue;

        const nx = Math.min(targetCols - 1, startX + (offset % 5) * 1.5);
        const nz = Math.min(targetRows - 1, startZ + Math.floor(offset / 5) * 1.5);
        offset++;
        nextMinis[id] = {
          ...mini,
          sceneId,
          x: nx,
          z: nz,
        };
        sendWs({
          type: 'mini:move',
          payload: {
            id,
            x: nx,
            z: nz,
            rotationY: mini.rotationY,
            sceneId,
          },
        });
      }
      setRoomState((prev) => ({
        ...prev,
        miniatures: nextMinis,
      }));
    },
    [role, sendWs]
  );

  const computePortalArrivalRotation = useCallback(
    (
      targetScene: RoomScene | undefined,
      tx: number,
      tz: number,
      miniId: string,
      preferredRotY?: number
    ): number => {
      const cols = Math.max(4, Math.min(32, targetScene?.cols || roomStateRef.current.cols || 20));
      const rows = Math.max(4, Math.min(32, targetScene?.rows || roomStateRef.current.rows || 20));
      const tiles = targetScene?.tiles || {};
      const sceneId = targetScene?.id;
      const sceneProps = Object.values(roomStateRef.current.miniatures || {}).filter(
        (m) => m.id !== miniId && m.isPropOnly && (!sceneId || !m.sceneId || m.sceneId === sceneId)
      );

      const isCellSolidOrEdge = (cx: number, cz: number): boolean => {
        if (cx < 0 || cz < 0 || cx >= cols || cz >= rows) return true;
        const tile = tiles[tileKey(cx, cz)];
        if (tile?.collision === true) return true;
        return sceneProps.some((p) => hasMiniCollision(p) && miniCoversCell(p, cx, cz));
      };

      const centerDx = (cols - 1) / 2 - tx;
      const centerDz = (rows - 1) / 2 - tz;
      const centerLen = Math.hypot(centerDx, centerDz) || 1;

      const dirs: Array<[number, number]> = [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
      ];

      let bestRot = preferredRotY ?? Math.PI;
      let bestScore = -Infinity;

      for (const [dx, dz] of dirs) {
        const behindBlocked = isCellSolidOrEdge(Math.round(tx - dx), Math.round(tz - dz));
        const frontBlocked = isCellSolidOrEdge(Math.round(tx + dx), Math.round(tz + dz));
        const towardCenter = (dx * centerDx + dz * centerDz) / centerLen;

        let score = 0;
        if (behindBlocked) score += 4;
        if (!frontBlocked) score += 3;
        score += towardCenter * 1.5;

        const dirRot = Math.atan2(dx, dz);
        if (typeof preferredRotY === 'number') {
          const align = Math.cos(dirRot - preferredRotY);
          score += align * 1.2;
        }

        if (score > bestScore) {
          bestScore = score;
          bestRot = dirRot;
        }
      }

      return bestRot;
    },
    []
  );

  const resolveReturnPortalOrigin = useCallback(
    (
      mini: MiniatureData | undefined,
      miniId: string,
      currentSceneId: string,
      scenes: Record<string, RoomScene>,
      portal: MapAnnotation
    ): {
      sceneId: string;
      x: number;
      z: number;
      sceneName: string;
      entryRotY?: number;
      nextStack: Array<{ sceneId: string; x: number; z: number; sceneName: string; entryRotY: number }>;
    } | null => {
      const stack = mini?.portalReturnStack ?? portalReturnStackRef.current[miniId] ?? [];
      // 1) Procura do topo para baixo a entrada mais recente que esteja em OUTRA cena válida
      // (evita ficar preso voltando para a própria cena atual se a pilha ficou defasada).
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        const candidate = stack[i];
        if (candidate && candidate.sceneId !== currentSceneId && scenes[candidate.sceneId]) {
          return {
            sceneId: candidate.sceneId,
            x: candidate.x,
            z: candidate.z,
            sceneName: candidate.sceneName || scenes[candidate.sceneId].name,
            entryRotY: candidate.entryRotY,
            nextStack: stack.slice(0, i),
          };
        }
      }

      // 2) Fallback inteligente: procura em outro mapa um portal que aponte para a cena atual
      const currentScene = scenes[currentSceneId];
      const currentPreset =
        currentScene?.presetName && currentScene.presetName !== 'blank'
          ? currentScene.presetName
          : undefined;
      for (const otherScene of Object.values(scenes)) {
        if (otherScene.id === currentSceneId) continue;
        const incomingPortal = Object.values(otherScene.annotations || {}).find(
          (a) =>
            a.kind === 'portal' &&
            (a.targetMap === currentSceneId || (currentPreset && a.targetMap === currentPreset))
        );
        if (incomingPortal) {
          return {
            sceneId: otherScene.id,
            x: incomingPortal.x,
            z: incomingPortal.z,
            sceneName: otherScene.name,
            nextStack: [],
          };
        }
      }

      // 3) Último fallback: primeira outra cena ativa da mesa (impede o personagem de ficar preso)
      const fallbackScene = Object.values(scenes).find((s) => s.id !== currentSceneId);
      if (fallbackScene) {
        const fx =
          typeof portal.targetX === 'number' && Number.isFinite(portal.targetX)
            ? portal.targetX
            : Math.floor((fallbackScene.cols || 16) / 2);
        const fz =
          typeof portal.targetZ === 'number' && Number.isFinite(portal.targetZ)
            ? portal.targetZ
            : Math.floor((fallbackScene.rows || 16) / 2);
        return {
          sceneId: fallbackScene.id,
          x: fx,
          z: fz,
          sceneName: fallbackScene.name,
          nextStack: [],
        };
      }

      return null;
    },
    []
  );

  const handleExecutePortalTeleport = useCallback(
    (portal: MapAnnotation, miniId: string) => {
      setActivePortalPrompt(null);
      if (!portal.targetMap) return;
      delete pendingMiniMovesRef.current[miniId];
      cancelPendingWsMove(miniId);
      delete lastWsMoveSentPayloadRef.current[miniId];
      if (gameOrderRef.current?.actorId === miniId) gameOrderRef.current = null;
      const scenes = roomStateRef.current.scenes || effectiveScenes;
      const movingMini = roomStateRef.current.miniatures[miniId];
      const portalEntry = portalEntryPositionsRef.current[miniId];
      const currentSceneId = portalEntry?.sceneId || movingMini?.sceneId || viewSceneIdRef.current;

      // Portal dinâmico (ou saída de casa/interior com histórico de porta na pilha):
      // volta exatamente para a porta de onde este personagem entrou, de costas para a porta
      const rawStack = movingMini?.portalReturnStack ?? portalReturnStackRef.current[miniId] ?? [];
      const hasStackOrigin = rawStack.some(
        (candidate) => candidate && candidate.sceneId !== currentSceneId && Boolean(scenes[candidate.sceneId])
      );
      const isInteriorExitWithHistory =
        hasStackOrigin &&
        String(scenes[currentSceneId]?.environment || '').startsWith('interior-') &&
        /^\s*sair\b/i.test(portal.label || '');

      if (portal.targetMap === '__RETURN__' || isInteriorExitWithHistory) {
        const resolved = resolveReturnPortalOrigin(movingMini, miniId, currentSceneId, scenes, portal);
        if (resolved && scenes[resolved.sceneId]) {
          if (role === 'gm') audioSynth.playPortalTeleport();
          const arrivalRot = computePortalArrivalRotation(
            scenes[resolved.sceneId],
            resolved.x,
            resolved.z,
            miniId,
            typeof resolved.entryRotY === 'number' ? resolved.entryRotY + Math.PI : undefined
          );
          const useDoor = isDoorPortalTransition(portal, currentSceneId, resolved.sceneId);
          runDoorTransition(
            resolved.sceneName || scenes[resolved.sceneId].name,
            resolved.sceneId,
            () => {
              handleMoveMiniToScene(miniId, resolved.sceneId, resolved.x, resolved.z, arrivalRot, {
                portalReturnStack: resolved.nextStack,
                cooldownMs: useDoor ? 2200 : 5200,
              });
              if (role === 'gm') setViewSceneId(resolved.sceneId);
            },
            miniId,
            useDoor ? 'door' : 'carousel',
            { x: resolved.x, z: resolved.z }
          );
          return;
        }
        if (portal.targetMap === '__RETURN__') {
          showError('Não há outro mapa ativo na mesa para retornar. Adicione ou selecione outro destino para este portal.');
          return;
        }
      }

      const targetX =
        typeof portal.targetX === 'number' && Number.isFinite(portal.targetX) ? portal.targetX : 8;
      const targetZ =
        typeof portal.targetZ === 'number' && Number.isFinite(portal.targetZ) ? portal.targetZ : 8;

      // 1) Portal para o MESMO mapa (teleporte interno de um ponto para outro da mesma cena)
      const directScene = scenes[portal.targetMap];
      if (directScene && directScene.id === currentSceneId) {
        if (Math.hypot(targetX - portal.x, targetZ - portal.z) <= 0.5) {
          showError(
            'Este portal está apontando para o mesmo lugar de origem. Edite o destino ou marque outra casa de chegada.'
          );
          return;
        }
        audioSynth.playPortalTeleport();
        const arrivalRot = computePortalArrivalRotation(directScene, targetX, targetZ, miniId);
        handleMoveMiniToScene(miniId, currentSceneId, targetX, targetZ, arrivalRot, {
          cooldownMs: 1500,
        });
        return;
      }

      // Prepara a pilha de retorno (só persistida no momento da troca para evitar eco de cena antiga)
      const currentSceneName = scenes[currentSceneId]?.name || 'Mapa Anterior';
      const stack = movingMini?.portalReturnStack ?? portalReturnStackRef.current[miniId] ?? [];
      const top = stack[stack.length - 1];
      const originX = portalEntry?.x ?? movingMini?.x ?? portal.x;
      const originZ = portalEntry?.z ?? movingMini?.z ?? portal.z;
      const originRotY = portalEntry?.rotationY ?? movingMini?.rotationY ?? 0;
      const nextStack = [...stack];
      if (
        !top ||
        top.sceneId !== currentSceneId ||
        Math.hypot(top.x - originX, top.z - originZ) > 0.25
      ) {
        nextStack.push({
          sceneId: currentSceneId,
          x: originX,
          z: originZ,
          sceneName: currentSceneName,
          entryRotY: originRotY,
        });
        if (nextStack.length > 8) nextStack.shift();
      }

      // 2) Portal para outro mapa já existente na mesa (por ID direto, por preset nomeado ou por nome)
      const cleanedTargetName = stripLeadingEmojiLabel(portal.targetMapName || '').toLowerCase();
      const existingDest =
        (directScene && directScene.id !== currentSceneId ? directScene : undefined) ||
        (portal.targetMap !== 'blank'
          ? Object.values(scenes).find(
              (s) => s.id !== currentSceneId && s.presetName === portal.targetMap
            )
          : undefined) ||
        (portal.targetMap.startsWith('scene-') && cleanedTargetName
          ? Object.values(scenes).find(
              (s) => s.id !== currentSceneId && s.name.trim().toLowerCase() === cleanedTargetName
            )
          : undefined);

      if (existingDest) {
        if (role === 'gm') audioSynth.playPortalTeleport();
        const destScene = existingDest;
        const arrivalRot = computePortalArrivalRotation(
          destScene,
          targetX,
          targetZ,
          miniId
        );
        const useDoor = isDoorPortalTransition(portal, currentSceneId, destScene.id);
        runDoorTransition(
          destScene.name,
          destScene.id,
          () => {
            handleMoveMiniToScene(miniId, destScene.id, targetX, targetZ, arrivalRot, {
              portalReturnStack: nextStack,
              cooldownMs: useDoor ? 2200 : 5200,
            });
            if (role === 'gm') setViewSceneId(destScene.id);
          },
          miniId,
          useDoor ? 'door' : 'carousel',
          { x: targetX, z: targetZ }
        );
        return;
      }

      // Se era um ID de cena ativa que foi excluída, avisa em vez de criar um mapa vazio quebrado
      if (portal.targetMap.startsWith('scene-')) {
        showError('O mapa de destino deste portal não existe mais na mesa. Edite o destino do portal.');
        return;
      }

      // 3) Se for cenário salvo ou preset não instanciado
      const savedList = getSavedScenarios();
      const custom = savedList.find((s) => s.id === portal.targetMap || s.name === portal.targetMap);

      // Se o cenário salvo já estiver instanciado na mesa pelo nome, reutiliza em vez de duplicar
      if (custom) {
        const alreadyLoadedCustom = Object.values(scenes).find(
          (s) => s.id !== currentSceneId && s.name.trim().toLowerCase() === custom.name.trim().toLowerCase()
        );
        if (alreadyLoadedCustom) {
          if (role === 'gm') audioSynth.playPortalTeleport();
          const arrivalRot = computePortalArrivalRotation(alreadyLoadedCustom, targetX, targetZ, miniId);
          const useDoor = isDoorPortalTransition(portal, currentSceneId, alreadyLoadedCustom.id);
          runDoorTransition(
            alreadyLoadedCustom.name,
            alreadyLoadedCustom.id,
            () => {
              handleMoveMiniToScene(miniId, alreadyLoadedCustom.id, targetX, targetZ, arrivalRot, {
                portalReturnStack: nextStack,
                cooldownMs: useDoor ? 2200 : 5200,
              });
              if (role === 'gm') setViewSceneId(alreadyLoadedCustom.id);
            },
            miniId,
            useDoor ? 'door' : 'carousel',
            { x: targetX, z: targetZ }
          );
          return;
        }
      }

      let targetTiles: Record<string, TileCell>;
      let targetAnns: Record<string, MapAnnotation>;
      let targetCols = 20;
      let targetRows = 20;
      let targetEnvironment: SceneEnvironment | undefined;
      let presetMinis: Record<string, MiniatureData> = {};
      let sceneTitle: string;
      let presetName: MapPresetId;

      if (custom) {
        targetTiles = JSON.parse(JSON.stringify(custom.tiles || {}));
        targetAnns = normalizeAnnotationsMap(JSON.parse(JSON.stringify(custom.annotations || {})));
        targetCols = custom.cols || 16;
        targetRows = custom.rows || 16;
        targetEnvironment = ((custom as SavedScenario & { environment?: SceneEnvironment }).environment) || 'sunny';
        presetMinis = JSON.parse(JSON.stringify(custom.miniatures || {}));
        sceneTitle = custom.name;
        presetName = 'blank';
      } else {
        const preset = buildMapPreset((portal.targetMap || 'blank') as MapPresetId);
        targetTiles = preset.tiles;
        targetAnns = normalizeAnnotationsMap(preset.annotations);
        targetCols = preset.cols;
        targetRows = preset.rows;
        targetEnvironment = preset.environment;
        presetMinis = preset.miniatures;
        sceneTitle = stripLeadingEmojiLabel(portal.targetMapName || '') || portal.targetMap;
        presetName = portal.targetMap as MapPresetId;
      }

      if (role === 'gm') audioSynth.playPortalTeleport();
      const newSceneId = `scene-${Date.now()}`;
      const newScene: RoomScene = {
        id: newSceneId,
        name: sceneTitle,
        presetName,
        cols: targetCols,
        rows: targetRows,
        environment: targetEnvironment,
        tiles: targetTiles,
        annotations: targetAnns,
      };

      const arrivalRot = computePortalArrivalRotation(newScene, targetX, targetZ, miniId);
      const useDoor =
        (targetEnvironment || '').startsWith('interior-') ||
        isDoorPortalTransition(portal, currentSceneId, newSceneId);
      runDoorTransition(
        sceneTitle,
        newSceneId,
        () => {
          handleCreateScene(newScene);
          Object.values(presetMinis).forEach((m) => {
            handleCreateMini({
              ...m,
              id: `mini-${Math.random().toString(36).slice(2, 10)}`,
              sceneId: newSceneId,
            });
          });
          handleMoveMiniToScene(miniId, newSceneId, targetX, targetZ, arrivalRot, {
            portalReturnStack: nextStack,
            sceneOverride: newScene,
            cooldownMs: useDoor ? 2200 : 5200,
          });
        },
        miniId,
        useDoor ? 'door' : 'carousel',
        { x: targetX, z: targetZ }
      );
    },
    [
      computePortalArrivalRotation,
      effectiveScenes,
      handleCreateMini,
      handleCreateScene,
      handleMoveMiniToScene,
      isDoorPortalTransition,
      resolveReturnPortalOrigin,
      role,
      runDoorTransition,
      showError,
    ]
  );

  const handleStartPickPortalDestination = useCallback(
    (targetSceneId: string, annotationId: string | null, portalLabel: string) => {
      const scenes = roomStateRef.current.scenes || effectiveScenes;
      if (!scenes[targetSceneId]) return;
      setPortalPickState({
        sourceSceneId: viewSceneIdRef.current,
        annotationId,
        targetSceneId,
        portalLabel: portalLabel || 'Portal',
      });
      setViewSceneId(targetSceneId);
    },
    [effectiveScenes]
  );

  const handleConfirmPickPortalDestination = useCallback(
    (x: number, z: number) => {
      if (!portalPickState) return;
      const { sourceSceneId, annotationId } = portalPickState;
      if (annotationId) {
        const patch = { targetX: x, targetZ: z };
        let resolvedId = annotationId;
        const sourceSceneAnns = roomStateRef.current.scenes?.[sourceSceneId]?.annotations;
        const matchedSourceKey = findAnnotationKey(sourceSceneAnns, annotationId);
        if (matchedSourceKey && sourceSceneAnns?.[matchedSourceKey]?.id) {
          resolvedId = sourceSceneAnns[matchedSourceKey].id;
        }
        setRoomState((prev) => {
          const nextScenes = { ...(prev.scenes || effectiveScenes) };
          if (nextScenes[sourceSceneId]?.annotations) {
            const key =
              findAnnotationKey(nextScenes[sourceSceneId].annotations, resolvedId) ||
              findAnnotationKey(nextScenes[sourceSceneId].annotations, annotationId);
            if (key) {
              const prevAnn = nextScenes[sourceSceneId].annotations[key];
              const canonicalId = prevAnn.id || resolvedId;
              const nextSceneAnns = { ...nextScenes[sourceSceneId].annotations };
              if (key !== canonicalId) delete nextSceneAnns[key];
              nextSceneAnns[canonicalId] = { ...prevAnn, ...patch, id: canonicalId };
              nextScenes[sourceSceneId] = {
                ...nextScenes[sourceSceneId],
                annotations: nextSceneAnns,
              };
            }
          }
          const rootKey =
            findAnnotationKey(prev.annotations, resolvedId) ||
            findAnnotationKey(prev.annotations, annotationId);
          let nextRootAnns = prev.annotations;
          if (rootKey && prev.annotations?.[rootKey]) {
            const prevRoot = prev.annotations[rootKey];
            const canonicalId = prevRoot.id || resolvedId;
            nextRootAnns = { ...prev.annotations };
            if (rootKey !== canonicalId) delete nextRootAnns[rootKey];
            nextRootAnns[canonicalId] = { ...prevRoot, ...patch, id: canonicalId };
          }
          return {
            ...prev,
            scenes: nextScenes,
            ...(rootKey ? { annotations: nextRootAnns } : {}),
          };
        });
        sendWs({
          type: 'annotation:update',
          payload: { id: resolvedId, patch, sceneId: sourceSceneId },
        });
      } else {
        setAnnotationBrush((prev) => ({ ...prev, targetX: x, targetZ: z }));
      }
      setViewSceneId(sourceSceneId);
      setPortalPickState(null);
    },
    [portalPickState, effectiveScenes, sendWs]
  );

  const handleTriggerPortal = useCallback(
    (portal: MapAnnotation, miniId: string) => {
      const curr = roomStateRef.current;
      const mini = curr.miniatures[miniId];
      if (!mini) return;
      const scenes: Record<string, RoomScene> =
        curr.scenes && Object.keys(curr.scenes).length > 0
          ? curr.scenes
          : {
              [curr.activeSceneId || 'scene-default']: {
                id: curr.activeSceneId || 'scene-default',
                name: 'Mapa Vazio',
                presetName: curr.presetName || 'blank',
                cols: curr.cols || BOARD_COLS,
                rows: curr.rows || BOARD_ROWS,
                tiles: curr.tiles || {},
                annotations: curr.annotations || {},
                environment: curr.environment || 'starry',
              },
            };
      const currentSceneId = mini.sceneId || viewSceneIdRef.current;
      let displayPortal = portal;
      if (portal.targetMap === '__RETURN__') {
        const resolved = resolveReturnPortalOrigin(mini, miniId, currentSceneId, scenes, portal);
        if (resolved) {
          displayPortal = {
            ...portal,
            targetMapName: `${resolved.sceneName} (${Math.round(resolved.x)}, ${Math.round(resolved.z)})`,
          };
        }
      } else if (portal.targetMap && scenes[portal.targetMap]) {
        const destScene = scenes[portal.targetMap];
        if (destScene.id === currentSceneId) {
          const tx = typeof portal.targetX === 'number' ? Math.round(portal.targetX) : 8;
          const tz = typeof portal.targetZ === 'number' ? Math.round(portal.targetZ) : 8;
          displayPortal = {
            ...portal,
            targetMapName: `${portal.label || destScene.name} (${tx}, ${tz})`,
          };
        } else if (!portal.targetMapName || portal.targetMapName === portal.targetMap) {
          displayPortal = {
            ...portal,
            targetMapName: destScene.name,
          };
        }
      }
      setActivePortalPrompt({
        portal: displayPortal,
        miniId,
        miniName: mini.name,
      });
    },
    [resolveReturnPortalOrigin]
  );

  const showNearbyActions = !inLobby && !playerPhotoMode && !npcTalk && !adventureActivity &&
    !doorTransition && !sheetMiniId && !roomState.combat?.active &&
    (toolMode !== 'game' || gameHudMode === 'ready');
  const visiblePortal = showNearbyActions ? activePortalPrompt : null;

  // Atalho de teclado: pressionar Enter quando estiver sobre um portal para entrar sem modal travando a tela
  useEffect(() => {
    if (!visiblePortal) return;
    const onPortalKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.key !== 'Enter') return;
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      handleExecutePortalTeleport(visiblePortal.portal, visiblePortal.miniId);
    };
    window.addEventListener('keydown', onPortalKeyDown);
    return () => window.removeEventListener('keydown', onPortalKeyDown);
  }, [visiblePortal, handleExecutePortalTeleport]);

  /** Alvo do Enter agora (NPC, cama ou levantar) para o personagem controlado. */
  const resolveInteractTarget = useCallback(
    (state: RoomState, sceneId: string, selectedId: string | null): InteractTarget | null => {
      const minis = state.miniatures || {};
      const lowerUser = userName.trim().toLowerCase();
      const selectedMini = selectedId ? minis[selectedId] : undefined;
      let actor: MiniatureData | undefined;
      if (
        selectedMini &&
        !selectedMini.isPropOnly &&
        (selectedMini.sceneId || 'scene-default') === sceneId
      ) {
        if (role === 'gm' && toolMode === 'game') {
          actor = selectedMini;
        } else if (
          role === 'player' &&
          !selectedMini.aiControlled &&
          !selectedMini.sheet?.isMonster &&
          (!selectedMini.ownerName || selectedMini.ownerName.trim().toLowerCase() === lowerUser)
        ) {
          actor = selectedMini;
        }
      }
      if (!actor) {
        const humanMinis: Record<string, MiniatureData> = {};
        for (const id in minis) {
          const mini = minis[id];
          if (
            mini &&
            !mini.isPropOnly &&
            !mini.aiControlled &&
            (mini.sceneId || 'scene-default') === sceneId &&
            (!mini.ownerName || mini.ownerName.trim().toLowerCase() === lowerUser)
          ) {
            humanMinis[id] = mini;
          }
        }
        actor = findPlayerControlledMini(humanMinis);
      }
      if (!actor) return null;
      const pending = pendingMiniMovesRef.current[actor.id];
      return findInteractTarget(minis, pending ? { ...actor, ...pending } : actor, sceneId);
    },
    [findPlayerControlledMini, role, toolMode, userName]
  );

  const [pickupBanner, setPickupBanner] = useState<string | null>(null);
  const lastJumpTriggerAtRef = useRef<number>(0);
  const lastRollTriggerAtRef = useRef<number>(0);
  const gamepadStatus = useGamepadStatus();
  const gpLabels = useMemo(() => getGamepadLabels(gamepadStatus.brand), [gamepadStatus.brand]);
  const [showGamepadHelp, setShowGamepadHelp] = useState(false);
  const showPickupBanner = useCallback((msg: string) => {
    setPickupBanner(msg);
    window.setTimeout(() => {
      setPickupBanner((cur) => (cur === msg ? null : cur));
    }, 3200);
  }, []);

  const handleDropItemOnGround = useCallback(
    (actor: MiniatureData, item: InventoryItem) => {
      const forwardX = Math.sin(actor.rotationY || 0) * 0.85;
      const forwardZ = Math.cos(actor.rotationY || 0) * 0.85;
      const isWeaponOrShield = item.kind === 'weapon' || item.kind === 'shield';
      const fallbackUrl =
        item.modelUrl ||
        (item.weaponId
          ? `/models/quaternius/weapons/${item.weaponId}.glb`
          : item.kind === 'potion_hp'
            ? '/models/quaternius/props/potion_red.glb'
            : item.kind === 'potion_mp'
              ? '/models/quaternius/props/potion_blue.glb'
              : item.kind === 'coins'
                ? '/models/quaternius/props/coin_pile.glb'
                : '/models/quaternius/props/chest_wood.glb');
      const dropped: MiniatureData = {
        id: `item-${Math.random().toString(36).slice(2, 10)}`,
        name: item.name,
        format: 'glb',
        assetName: item.name,
        remoteUrl: fallbackUrl,
        x: Math.max(0.5, Math.min((roomStateRef.current.cols || 16) - 0.5, actor.x + forwardX)),
        z: Math.max(0.5, Math.min((roomStateRef.current.rows || 16) - 0.5, actor.z + forwardZ)),
        rotationY: actor.rotationY || 0,
        footprint: 0.5,
        scaleMultiplier: isWeaponOrShield ? 0.95 : 0.7,
        fixZUp: false,
        modelRotX: isWeaponOrShield ? 90 : 0,
        modelRotY: 0,
        modelRotZ: 0,
        showBase: false,
        baseStyle: 'cobble',
        color: '#f59e0b',
        finish: 'original',
        hp: 0,
        maxHp: 0,
        ownerName: '__GM__',
        isPropOnly: true,
        collision: false,
        collisionWidth: 0.5,
        collisionDepth: 0.5,
        autoRig: false,
        sceneId: actor.sceneId || viewSceneIdRef.current,
        pickupItem: {
          kind: item.kind,
          weaponId: item.weaponId,
          armorPatch: item.armorPatch,
          healHp: item.healHp,
          coins: item.coins,
          modelUrl: fallbackUrl,
          description: item.description,
        },
      };
      // Otimista local + envia pro servidor sincronizar com todos
      setRoomState((prev) => ({
        ...prev,
        miniatures: { ...prev.miniatures, [dropped.id]: dropped },
      }));
      sendWs({ type: 'item:drop', payload: { mini: dropped } });
      showPickupBanner(`Largou no chão: ${item.name}`);
    },
    [sendWs, showPickupBanner]
  );

  const scheduleRestAfterSheath = useCallback(
    (
      actor: MiniatureData,
      buildPlacement: (latestActor: MiniatureData) => Partial<MiniatureData> | null,
      waypoints: SeatApproachWaypoint[] = []
    ) => {
      cancelPendingRest();

      const runSheathAndRest = () => {
        const latest = roomStateRef.current.miniatures?.[actor.id];
        if (!latest || latest.pose === 'sitting' || latest.pose === 'lying') return;
        const hasGear = latest.weaponsDrawn && hasEquippedModularGear(latest.remoteUrl || latest.assetId, latest.modularEquipment);
        if (!hasGear) {
          const patch = buildPlacement(latest);
          if (patch) handleUpdateMini(latest.id, { ...patch, weaponsDrawn: false });
          return;
        }
        // Animação de guardar/retirar espada e escudo antes de sentar ou deitar
        handleUpdateMini(latest.id, {
          weaponsDrawn: false,
          actionAnim: { kind: 'sheath', seq: Date.now() },
        });
        const startX = latest.x;
        const startZ = latest.z;
        pendingRestTimerRef.current = window.setTimeout(() => {
          pendingRestTimerRef.current = null;
          const afterSheath = roomStateRef.current.miniatures?.[actor.id];
          if (!afterSheath || afterSheath.pose === 'sitting' || afterSheath.pose === 'lying') return;
          if (Math.hypot(afterSheath.x - startX, afterSheath.z - startZ) > 0.65) return;
          const patch = buildPlacement(afterSheath);
          if (patch) handleUpdateMini(afterSheath.id, { ...patch, weaponsDrawn: false });
        }, EQUIPMENT_MS);
      };

      if (waypoints.length === 0) {
        runSheathAndRest();
        return;
      }

      // Percorre os pontos de aproximação (ex.: contornar encosto da cadeira e alinhar de frente para a mesa)
      let stepIdx = 0;
      const runWaypoint = () => {
        const wp = waypoints[stepIdx];
        if (!wp) {
          runSheathAndRest();
          return;
        }
        const latest = roomStateRef.current.miniatures?.[actor.id];
        if (!latest || latest.pose === 'sitting' || latest.pose === 'lying') return;
        viewportMoveRef.current?.(latest.id, wp.x, wp.z, wp.rotationY, 2.35);
        handleMoveMiniRef.current(latest.id, wp.x, wp.z, wp.rotationY);
        flushPendingMiniMoves();
        stepIdx += 1;
        pendingRestTimerRef.current = window.setTimeout(() => {
          pendingRestTimerRef.current = null;
          runWaypoint();
        }, wp.durationMs);
      };
      runWaypoint();
    },
    [cancelPendingRest, flushPendingMiniMoves, handleUpdateMini]
  );

  const gathering = adventureActivity?.kind === 'fishing' || adventureActivity?.kind === 'mining';
  const handleRest = useCallback((target: Extract<InteractTarget, { kind: 'stand' | 'bed' | 'chair' }>) => {
    if (gathering || target.actor.dead || roomStateRef.current.combat?.active) return;
    gameOrderRef.current = null;
    const scene = sceneFilteredRef.current;
    if (target.kind === 'stand') {
      const actor = target.actor;
      cancelPendingRest();
      const standPlan = computeStandUpPlan(scene, actor);
      if (standPlan.standInPlacePatch.pose === 'lying') {
        showPickupBanner('Libere uma lateral da cama para levantar.');
        return;
      }
      const wakingFromBed = actor.pose === 'lying';
      const hasWalkOut = Boolean(standPlan.walkOutTarget);
      handleUpdateMini(actor.id, {
        ...standPlan.standInPlacePatch,
        // Mantém o vínculo com o banco durante o clipe de levantar até caminhar para o ponto livre
        ...(hasWalkOut && actor.restingOnId ? { restingOnId: actor.restingOnId, restingSlot: actor.restingSlot ?? 0 } : {}),
        ...(wakingFromBed ? {
          survival: {
            hunger: Math.max(0, (actor.survival?.hunger ?? 100) - 5),
            energy: 100,
            hydration: actor.survival?.hydration ?? 100,
            lastUpdated: Date.now(),
          },
        } : {}),
      });
      if (wakingFromBed) showPickupBanner('Você descansou na cama. Energia restaurada, fome -5.');
      // A cadeira/banco caminha até o ponto 100% livre fora da colisão do móvel após levantar.
      if (standPlan.walkOutTarget) {
        const exit = standPlan.walkOutTarget;
        const startX = actor.x;
        const startZ = actor.z;
        pendingRestTimerRef.current = window.setTimeout(() => {
          pendingRestTimerRef.current = null;
          const latest = roomStateRef.current.miniatures?.[actor.id];
          if (!latest || latest.pose === 'sitting' || latest.pose === 'lying') return;
          if (Math.hypot(latest.x - startX, latest.z - startZ) > 0.35) {
            if (latest.restingOnId) {
              handleUpdateMini(latest.id, { restingOnId: null, restingSlot: null });
            }
            return;
          }
          viewportMoveRef.current?.(latest.id, exit.x, exit.z, exit.rotationY, 2.25);
          handleUpdateMini(latest.id, {
            x: exit.x,
            z: exit.z,
            rotationY: exit.rotationY,
            pose: 'standing',
            restingOnId: null,
            restingSlot: null,
          });
        }, standPlan.waitMs);
      }
      return;
    }

    const { actor, slot, capacity } = target;
    const support = target.kind === 'bed' ? target.bed : target.chair;
    const plan = target.kind === 'bed'
      ? computeBedApproachPlan(scene, actor, support, slot, capacity)
      : computeSeatApproachPlan(scene, actor, support, slot, capacity);
    if (!plan) {
      showPickupBanner('Libere uma lateral da cama para deitar.');
      return;
    }
    scheduleRestAfterSheath(actor, latest => {
      const current = sceneFilteredRef.current;
      const furniture = current.miniatures[support.id];
      if (!furniture || latest.dead || current.combat?.active ||
          Math.hypot(furniture.x - support.x, furniture.z - support.z) > 0.1) return null;
      const occupied = Object.values(current.miniatures).some(other =>
        other.id !== actor.id && other.restingOnId === support.id && (other.restingSlot ?? 0) === slot);
      if (occupied) {
        showPickupBanner('Este lugar já está ocupado.');
        return null;
      }
      return plan.placement;
    }, plan.waypoints);
  }, [cancelPendingRest, gathering, handleUpdateMini, scheduleRestAfterSheath, showPickupBanner]);
  const handleVendorSpeak = useCallback((vendor: MiniatureData, line: string) => {
    const clean = String(line || '').trim();
    if (!clean) return;
    const sceneId = vendor.sceneId || viewSceneIdRef.current;
    const speech: NpcSpeechEvent = {
      id: `vendor-say-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      miniId: vendor.id,
      text: clean,
      sceneId,
      shout: false,
      voice: 'human',
      talk: true,
    };
    if (showBalloonsRef.current) {
      setNpcSpeeches((prev) => [...prev.slice(-11), speech]);
    }
    if (npcTts.isEnabled) {
      npcTts.stop();
      npcTts.speak({
        miniId: vendor.id,
        name: vendor.name,
        raceOrType: vendor.sheet?.raceOrType,
        classOrRole: vendor.sheet?.classOrRole,
        assetId: vendor.assetId,
        assetName: vendor.assetName,
        description: vendor.aiDescription,
        hint: [vendor.name, vendor.sheet?.raceOrType, vendor.sheet?.classOrRole]
          .filter(Boolean)
          .join(' '),
        text: clean,
        kind: 'human',
        shout: false,
        talk: true,
      });
    } else {
      audioSynth.playNpcVoice('human', { x: vendor.x, z: vendor.z });
    }
  }, []);

  const openVendorStation = useCallback(
    (station: MiniatureData, actor: MiniatureData, kind: 'merchant' | 'blacksmith') => {
      const currentSceneId = viewSceneIdRef.current;
      const { vendor: existingVendor, hasDeadVendor } = findStationVendor(
        roomStateRef.current.miniatures || {},
        station,
        kind,
        currentSceneId
      );

      if (!existingVendor && hasDeadVendor) {
        showPickupBanner(
          kind === 'blacksmith'
            ? 'O ferreiro desta forja não está mais vivo para negociar.'
            : 'O mercador desta loja não está mais vivo para negociar.'
        );
        return;
      }

      let vendor = existingVendor;
      if (!vendor) {
        const spot = findFreeVendorSpotNearProp(sceneFilteredRef.current, station);
        const vendorYaw = Math.atan2(actor.x - spot.x, actor.z - spot.z);
        const spawned = buildVendorNpcTemplate(kind, spot.x, spot.z, vendorYaw, currentSceneId);
        handleCreateMini(spawned);
        vendor = spawned;
        showPickupBanner(
          kind === 'blacksmith'
            ? 'Mestre Ferreiro assumiu a bigorna para atender você!'
            : 'Mercador Misterioso abriu o manto atrás do balcão!'
        );
      } else if (Math.hypot(actor.x - vendor.x, actor.z - vendor.z) > 0.1) {
        const vendorYaw = Math.atan2(actor.x - vendor.x, actor.z - vendor.z);
        handleUpdateMini(vendor.id, { rotationY: vendorYaw });
      }

      if (Math.hypot(vendor.x - actor.x, vendor.z - actor.z) > 0.1) {
        const actorYaw = Math.atan2(vendor.x - actor.x, vendor.z - actor.z);
        handleMoveMiniRef.current(actor.id, actor.x, actor.z, actorYaw);
      }

      setNpcTalk(null);
      setAdventureActivity({
        stationId: station.id,
        vendorId: vendor.id,
        actorId: actor.id,
        kind,
      });
    },
    [handleCreateMini, handleUpdateMini, showPickupBanner]
  );
  openVendorStationRef.current = openVendorStation;

  const runInteractTarget = useCallback(() => {
    if (gathering) {
      window.dispatchEvent(new Event('rpg-adventure-activity-enter'));
      return;
    }
    const target = resolveInteractTarget(
      roomStateRef.current,
      viewSceneIdRef.current,
      selectedMiniIdRef.current
    );
    if (!target) return;
    if (target.kind === 'activity') {
      const { station, activity: kind } = target;
      const actor = target.actor;
      const scene = sceneFilteredRef.current;
      if (kind === 'merchant' || kind === 'blacksmith') {
        openVendorStation(station, actor, kind);
        return;
      }
      if (kind !== 'fishing' && kind !== 'mining' && kind !== 'campfire') {
        setAdventureActivity({ stationId: station.id, actorId: actor.id, kind });
        return;
      }

      const point = kind === 'fishing' ? findFishingSpot(scene, actor) : station;
      if (!point) {
        showPickupBanner('Aproxime-se da água para lançar a linha.');
        return;
      }
      if (kind === 'mining' && rockStage(station.adventureStation, Date.now()) === GATHER.hits) {
        showPickupBanner('O veio está se recompondo. Tente outra rocha.');
        return;
      }
      const approach = kind === 'mining' ? miningApproach(scene, actor, station) : { ...actor, travel: 0 };
      if (!approach) {
        showPickupBanner('Aproxime-se da rocha por um lado livre.');
        return;
      }
      gameOrderRef.current = null;
      cancelPendingRest();
      if (selectedMiniIdRef.current !== actor.id) {
        setSelectedMiniId(actor.id);
        setSelectedMiniIds([actor.id]);
      }
      const yaw = Math.atan2(point.x - approach.x, point.z - approach.z);
      handleMoveMiniRef.current(actor.id, approach.x, approach.z, yaw);
      flushPendingMiniMoves();
      setAdventureActivity({
        stationId: station.id, actorId: actor.id, kind,
        target: { stationId: station.id, x: point.x, z: point.z, originX: approach.x, originZ: approach.z },
        approachMs: approach.travel > 0.05 ? Math.ceil(approach.travel * 500) + 180 : 0,
      });
      return;
    }
    if (target.kind === 'stand' || target.kind === 'chair' || target.kind === 'bed') {
      handleRest(target);
      return;
    }
    if (target.kind === 'skin') {
      const { actor, creature } = target;
      if (creature.carcassHarvested) return;
      const inventory: InventoryItem[] = Array.isArray(actor.inventory) ? [...actor.inventory] : [];
      const addLoot = (name: string, quantity: number, foodValue?: number) => {
        const existingIndex = inventory.findIndex((item) => item.name === name && item.kind === 'misc');
        if (existingIndex >= 0) {
          const existing = inventory[existingIndex];
          inventory[existingIndex] = {
            ...existing,
            quantity: (existing.quantity || 1) + quantity,
            ...(foodValue ? { foodValue } : {}),
          };
        } else {
          inventory.push({
            id: `hunt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            kind: 'misc',
            quantity,
            ...(foodValue ? { foodValue } : {}),
            description: foodValue ? 'Carne crua recolhida de uma criatura caçada. Asse na fogueira para recuperar mais fome.' : 'Pele recolhida de uma criatura derrotada. Leve à forja para curtir.',
          });
        }
      };
      const previous = actor.adventureProgress || {};
      const huntingLevel = 1 + Math.floor((previous.huntingXp || 0) / 100);
      const hideAmount = 1 + (Math.random() < Math.min(0.7, 0.25 + (huntingLevel - 1) * 0.07) ? 1 : 0);
      const meatAmount = 1 + (Math.random() < Math.min(0.8, 0.4 + (huntingLevel - 1) * 0.06) ? 1 : 0);
      addLoot('Couro Cru', hideAmount);
      addLoot('Carne Crua', meatAmount, 12);
      handleUpdateMini(creature.id, { carcassHarvested: true });
      handleUpdateMini(actor.id, {
        inventory,
        adventureProgress: { ...previous, huntingXp: (previous.huntingXp || 0) + 25 },
        survival: {
          hunger: Math.max(0, (actor.survival?.hunger ?? 100) - 2),
          energy: Math.max(0, (actor.survival?.energy ?? 100) - 3),
          hydration: Math.max(0, (actor.survival?.hydration ?? 100) - 1),
          lastUpdated: Date.now(),
        },
        actionAnim: { kind: 'skin', seq: Date.now() },
      });
      showPickupBanner(`Caça coletada: +${hideAmount} Couro Cru, +${meatAmount} Carne Crua · Caça +25 XP`);
      return;
    }
    if (target.kind === 'train') {
      sendWs({
        type: 'combat:start_training',
        payload: { sceneId: viewSceneIdRef.current, dummyId: target.dummy.id },
      });
      return;
    }
    if (target.kind === 'pickup') {
      const { actor, item } = target;
      const pickup = item.pickupItem;
      if (!pickup) return;

      // Remove o item do chao imediatamente (local + servidor para todos na sala)
      if (item.embeddedArrow || pickup.wildlifeLoot) {
        flushPendingMiniMoves();
        sendWs({ type: 'item:pickup', payload: { itemMiniId: item.id, actorMiniId: actor.id } });
        return;
      }
      setRoomState((prev) => {
        const nextMinis = { ...prev.miniatures };
        delete nextMinis[item.id];
        return { ...prev, miniatures: nextMinis };
      });
      sendWs({ type: 'item:pickup', payload: { itemMiniId: item.id, actorMiniId: actor.id } });

      if (pickup.kind === 'coins') {
        const amount = pickup.coins || 50;
        const nextGold = (actor.gold || 0) + amount;
        handleUpdateMini(actor.id, {
          gold: nextGold,
          actionAnim: { kind: 'pickup', seq: Date.now() },
        });
        audioSynth.playCoinChime();
        showPickupBanner(`+${amount} moedas de ouro! (Total: ${nextGold} PO)`);
        return;
      }

      const currentInv = Array.isArray(actor.inventory) ? [...actor.inventory] : [];
      const stackable = pickup.kind === 'potion_hp' || pickup.kind === 'potion_mp' || pickup.kind === 'misc';
      const existingIdx = stackable
        ? currentInv.findIndex((entry) => entry.name === item.name && entry.kind === pickup.kind)
        : -1;
      if (existingIdx >= 0) {
        currentInv[existingIdx] = {
          ...currentInv[existingIdx],
          quantity: (currentInv[existingIdx].quantity || 1) + 1,
        };
      } else {
        currentInv.push({
          id: `inv-${Math.random().toString(36).slice(2, 10)}`,
          name: item.name.replace(/\s*\(Item\)\s*$/i, '').replace(/^Kit:\s*/i, ''),
          kind: pickup.kind,
          quantity: 1,
          weaponId: pickup.weaponId,
          armorPatch: pickup.armorPatch,
          healHp: pickup.healHp,
          foodValue: pickup.foodValue,
          waterValue: pickup.waterValue,
          coins: pickup.coins,
          modelUrl: pickup.modelUrl || item.remoteUrl,
          description: pickup.description,
        });
      }

      const patch: Partial<MiniatureData> = {
        inventory: currentInv,
        actionAnim: { kind: 'pickup', seq: Date.now() },
      };
      let notice = `Guardou na Mochila: ${item.name.replace(/\s*\(Item\)\s*$/i, '')}`;

      // Se o personagem for modular Quaternius e estiver com a mao livre (ou pegou armadura), ja equipa!
      const isModular = isQuaterniusModularUrl(actor.remoteUrl || actor.assetId);
      if (isModular) {
        const curEq = {
          ...getDefaultModularConfig(inferRaceFromUrl(actor.remoteUrl || actor.assetId)),
          ...(actor.modularEquipment || {}),
        };
        if (pickup.kind === 'weapon' && pickup.weaponId && (!curEq.rightHandWeapon || curEq.rightHandWeapon === 'none')) {
          patch.modularEquipment = { ...curEq, rightHandWeapon: pickup.weaponId };
          notice = `Pegou e equipou na mão direita: ${item.name.replace(/\s*\(Item\)\s*$/i, '')}!`;
        } else if (pickup.kind === 'shield' && pickup.weaponId && (!curEq.leftHandWeapon || curEq.leftHandWeapon === 'none')) {
          patch.modularEquipment = { ...curEq, leftHandWeapon: pickup.weaponId };
          notice = `Pegou e equipou na mão esquerda: ${item.name.replace(/\s*\(Item\)\s*$/i, '')}!`;
        } else if (pickup.kind === 'armor' && pickup.armorPatch && canWearOutfit(curEq.race, pickup.armorPatch)) {
          patch.modularEquipment = equipOutfit(curEq, pickup.armorPatch);
          notice = `Vestiu: ${item.name.replace(/^Kit:\s*/i, '')}!`;
        }
      }
      // Se pegou uma caneca de cerveja/hidromel ou cálice de vinho, já segura na mão para levar e beber!
      const pickupUrl = pickup.modelUrl || item.remoteUrl || '';
      if (pickupUrl.includes('mug.glb') || pickupUrl.includes('chalice.glb')) {
        const isWineCup = pickupUrl.includes('chalice.glb');
        const cupName = item.name.replace(/\s*\(Item\)\s*$/i, '');
        patch.heldDrink = {
          kind: isWineCup ? 'wine' : 'beer',
          name: cupName,
          modelUrl: pickupUrl,
          healHp: pickup.healHp || (isWineCup ? 18 : 12),
          sipsLeft: 3,
        };
        patch.weaponsDrawn = false;
        notice = `${isWineCup ? '🍷' : '🍺'} Pegou ${cupName} na mão! Leve à mesa, sente e aperte [G] para beber.`;
      }

      handleUpdateMini(actor.id, patch);
      showPickupBanner(notice);
      return;
    }
    if (target.kind === 'drink') {
      const { actor, drinkKind } = target;
      const isWine = drinkKind === 'wine';
      const itemName = isWine ? 'Cálice de Vinho Élfico' : 'Caneca de Cerveja';
      const modelUrl = isWine
        ? '/models/quaternius/props/chalice.glb'
        : '/models/quaternius/props/mug.glb';
      const healHp = isWine ? 18 : 12;
      const prevInv: InventoryItem[] = Array.isArray(actor.inventory) ? [...actor.inventory] : [];
      const existingIdx = prevInv.findIndex((it) => it.name === itemName);
      if (existingIdx >= 0) {
        prevInv[existingIdx] = {
          ...prevInv[existingIdx],
          quantity: (prevInv[existingIdx].quantity || 1) + 1,
        };
      } else {
        prevInv.push({
          id: `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: itemName,
          kind: isWine ? 'potion_mp' : 'potion_hp',
          quantity: 1,
          healHp,
          modelUrl,
          description: isWine
            ? 'Vinho nobre da taverna — recupera +18 PV ao beber!'
            : 'Cerveja gelada tirada do barril — recupera +12 PV ao beber!',
        });
      }
      handleUpdateMini(actor.id, {
        inventory: prevInv,
        weaponsDrawn: false,
        heldDrink: {
          kind: isWine ? 'wine' : 'beer',
          name: itemName,
          modelUrl,
          healHp,
          sipsLeft: 3,
        },
        actionAnim: { kind: 'pickup', seq: Date.now() },
      });
      showPickupBanner(
        `${isWine ? '🍷' : '🍺'} Serviu ${itemName} na mão! Leve para a mesa, sente-se e aperte [G] para beber.`
      );
      return;
    }
    setNpcTalk({ npcId: target.npc.id, playerMiniId: target.actor.id });
    sendWs({ type: 'npc:interact', payload: { npcId: target.npc.id, playerMiniId: target.actor.id } });
  }, [cancelPendingRest, flushPendingMiniMoves, gathering, handleRest, handleUpdateMini, openVendorStation, resolveInteractTarget, sendWs, showPickupBanner]);

  const canInteractWithEnter =
    !inLobby && ((role === 'player' && toolMode === 'interact') || toolMode === 'game');
  useEffect(() => {
    if (!adventureActivity?.target || (!gathering && adventureActivity.kind !== 'campfire')) return;
    const { actorId, stationId, target, kind } = adventureActivity;
    const actor = sceneFilteredRoomState.miniatures[actorId];
    const station = sceneFilteredRoomState.miniatures[stationId];
    if (!canInteractWithEnter || !actor || !station || actor.dead || actor.hp <= 0 || sceneFilteredRoomState.combat?.active ||
        (selectedMiniId && selectedMiniId !== actorId && !sceneFilteredRoomState.miniatures[selectedMiniId]?.isPropOnly) ||
        (kind === 'campfire'
          ? Math.hypot(actor.x - station.x, actor.z - station.z) > ACTIVITY_RANGE
          : Math.hypot(actor.x - target.originX, actor.z - target.originZ) > 0.4) ||
        (kind === 'fishing' && sceneFilteredRoomState.tiles[tileKey(target.x, target.z)]?.terrain !== 'water') ||
        (kind === 'mining' && Math.hypot(station.x - target.x, station.z - target.z) > 0.15)) {
      setAdventureActivity(null);
    }
  }, [adventureActivity, gathering, canInteractWithEnter, sceneFilteredRoomState, selectedMiniId]);

  // Recalcula a partir da posição final, inclusive ao parar sem nova mensagem da sala.
  const interactTarget = useMemo(
    () =>
      canInteractWithEnter && showNearbyActions && !visiblePortal
        ? resolveInteractTarget(roomState, viewSceneId, selectedMiniId)
        : null,
    [canInteractWithEnter, showNearbyActions, visiblePortal, resolveInteractTarget, roomState, viewSceneId, selectedMiniId]
  );

  const handleSipHeldDrink = useCallback(
    (actor: MiniatureData) => {
      const drink = actor.heldDrink;
      if (!drink || actor.dead || actor.pose === 'lying' || actor.activityPose) return;
      if (actor.actionAnim?.kind === 'consume' && Date.now() - actor.actionAnim.seq < SIP_MS) return;
      const sips = Math.max(1, drink.sipsLeft ?? 3);
      const healPerSip = Math.max(4, Math.round((drink.healHp || 12) / 3));
      const nextHp = Math.min(actor.maxHp || 30, (actor.hp || 0) + healPerSip);
      const remaining = sips - 1;
      const patch: Partial<MiniatureData> = {
        hp: nextHp,
        weaponsDrawn: false,
        actionAnim: { kind: 'consume', seq: Date.now(), drinkUrl: drink.modelUrl },
      };
      if (drink.kind === 'beer' || drink.kind === 'wine') {
        const survival = actor.survival || { hunger: 100, energy: 100, hydration: 100, lastUpdated: Date.now() };
        patch.survival = {
          ...survival,
          hydration: Math.min(100, (survival.hydration ?? 100) + 8),
          lastUpdated: Date.now(),
        };
      }
      if (remaining <= 0) {
        patch.heldDrink = null;
        if (Array.isArray(actor.inventory)) {
          let removed = false;
          patch.inventory = actor.inventory
            .map((it) => {
              if (!removed && it.name === drink.name) {
                removed = true;
                return { ...it, quantity: (it.quantity || 1) - 1 };
              }
              return it;
            })
            .filter((it) => (it.quantity || 0) > 0);
        }
      } else {
        patch.heldDrink = { ...drink, sipsLeft: remaining };
      }
      handleUpdateMini(actor.id, patch);
      const icon = drink.kind === 'wine' ? '🍷' : '🍺';
      showPickupBanner(
        remaining > 0
          ? `${icon} Bebeu ${drink.name} (+${healPerSip} PV · ${remaining} gole${remaining === 1 ? '' : 's'} restante${remaining === 1 ? '' : 's'})`
          : `${icon} Terminou ${drink.name}! (+${healPerSip} PV)`
      );
    },
    [handleUpdateMini, showPickupBanner]
  );

  // Ativação rápida da Hotbar Dragonwilds (teclas 1–8 ou clique no slot)
  const handleActivateHotbarSlot = useCallback(
    (actor: MiniatureData, slot: HotbarSlot) => {
      if (actor.dead || actor.hp <= 0) return;

      if (slot.kind === 'spell') {
        setSelectedSpell(slot.spell);
        showPickupBanner(`✨ Magia selecionada: ${slot.name}`);
        return;
      }

      if (slot.kind === 'weapon' || slot.kind === 'shield') {
        const baseEq = actor.modularEquipment || getDefaultModularConfig(inferRaceFromUrl(actor.remoteUrl));
        const isAlreadyRight = baseEq.rightHandWeapon === slot.weaponId;
        const isAlreadyLeft = baseEq.leftHandWeapon === slot.weaponId;
        if (isAlreadyRight || isAlreadyLeft) {
          const nextDrawn = !actor.weaponsDrawn;
          handleUpdateMini(actor.id, {
            weaponsDrawn: nextDrawn,
            actionAnim: { kind: 'sheath', seq: Date.now() },
          });
          showPickupBanner(nextDrawn ? `⚔️ Sacou ${slot.name}` : `🛡️ Guardou ${slot.name}`);
          return;
        }
        const nextEq =
          slot.kind === 'shield'
            ? { ...baseEq, leftHandWeapon: slot.weaponId }
            : { ...baseEq, rightHandWeapon: slot.weaponId };
        handleUpdateMini(actor.id, {
          modularEquipment: nextEq,
          weaponsDrawn: true,
          actionAnim: { kind: 'sheath', seq: Date.now() },
        });
        showPickupBanner(`⚔️ Equipou ${slot.name}`);
        return;
      }

      if (slot.kind === 'consumable') {
        const inv = actor.inventory || [];
        const targetItem = inv.find((it) => it.id === slot.item.id && (it.quantity || 1) > 0);
        if (!targetItem) return;
        const nextInv = inv
          .map((it) =>
            it.id === targetItem.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it
          )
          .filter((it) => (it.quantity || 0) > 0);
        const heal = targetItem.healHp || 0;
        const food = targetItem.foodValue || 0;
        const water = targetItem.waterValue || 0;
        const curSurvival = actor.survival || {
          hunger: 100,
          energy: 100,
          hydration: 100,
          lastUpdated: Date.now(),
        };
        const patch: Partial<MiniatureData> = {
          inventory: nextInv,
          actionAnim: { kind: 'consume', seq: Date.now(), drinkUrl: targetItem.modelUrl },
          ...(heal > 0 ? { hp: Math.min(actor.maxHp || 30, (actor.hp || 0) + heal) } : {}),
          ...(food > 0 || water > 0
            ? {
                survival: {
                  ...curSurvival,
                  hunger: Math.min(100, curSurvival.hunger + food),
                  hydration: Math.min(100, (curSurvival.hydration ?? 100) + water),
                  lastUpdated: Date.now(),
                },
              }
            : {}),
        };
        handleUpdateMini(actor.id, patch);
        const effects: string[] = [];
        if (heal > 0) effects.push(`+${heal} PV`);
        if (food > 0) effects.push(`+${food} Fome`);
        if (water > 0) effects.push(`+${water} Água`);
        showPickupBanner(`🧪 Usou ${targetItem.name}${effects.length ? ` (${effects.join(' · ')})` : ''}`);
      }
    },
    [handleUpdateMini, showPickupBanner]
  );

  // Detecta Level Up real de qualquer Skill do personagem controlado e dispara banner + fanfarra
  const activeHeroForSkills =
    !inLobby && selectedMiniId && roomState.miniatures[selectedMiniId] && !roomState.miniatures[selectedMiniId].isPropOnly
      ? roomState.miniatures[selectedMiniId]
      : null;
  useEffect(() => {
    if (!activeHeroForSkills) {
      prevSkillProgressRef.current = null;
      return;
    }
    const prev = prevSkillProgressRef.current;
    const nextProg = activeHeroForSkills.adventureProgress;
    if (prev && prev.miniId === activeHeroForSkills.id) {
      const ups = detectSkillLevelUps(prev.progress, nextProg);
      if (ups.length > 0) {
        const latest = ups[ups.length - 1];
        setLevelUpBanner(latest);
        audioSynth.playLevelUp();
        if (levelUpTimerRef.current !== null) window.clearTimeout(levelUpTimerRef.current);
        levelUpTimerRef.current = window.setTimeout(() => {
          setLevelUpBanner(null);
          levelUpTimerRef.current = null;
        }, 4200);
      }
    }
    prevSkillProgressRef.current = {
      miniId: activeHeroForSkills.id,
      progress: nextProg ? { ...nextProg } : undefined,
    };
  }, [activeHeroForSkills]);

  // Desbloqueia o Web Audio no primeiro gesto do usuário para a paisagem sonora
  // (passarinhos, fogueira, vento, água) iniciar automaticamente sem bloqueio do navegador.
  useEffect(() => {
    const unlockAudio = () => {
      if (!audioSynth.muted) {
        audioSynth.unlock();
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
    };
  }, []);

  // Atalho Esc: abre o Menu do Jogo & Mixer de Áudio quando nenhum modal/ação está aberto
  useEffect(() => {
    if (inLobby) return;
    const onEscapeMenu = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        showGameMenu ||
        document.querySelector('[aria-modal="true"]') ||
        npcTalk ||
        adventureActivity ||
        activePortalPrompt ||
        portalPickState ||
        contextMenu ||
        localRuler ||
        pendingAttack ||
        sheetMiniId ||
        combatBagMiniId ||
        showSkillsModal ||
        showGamepadHelp
      ) {
        return;
      }
      e.preventDefault();
      setShowGameMenu(true);
    };
    window.addEventListener('keydown', onEscapeMenu);
    return () => window.removeEventListener('keydown', onEscapeMenu);
  }, [
    inLobby,
    showGameMenu,
    npcTalk,
    adventureActivity,
    activePortalPrompt,
    portalPickState,
    contextMenu,
    localRuler,
    pendingAttack,
    sheetMiniId,
    combatBagMiniId,
    showSkillsModal,
    showGamepadHelp,
  ]);

  // Atalho V no Modo Jogar: alterna instantaneamente entre 3ª Pessoa (Ombro) e 1ª Pessoa (estilo Skyrim)
  useEffect(() => {
    if (inLobby || toolMode !== 'game') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key !== 'v' && e.key !== 'V') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      setPlayerPhotoMode(false);
      setFollowCameraMode((prev) => {
        const next = prev === 'first-person' ? 'shoulder' : 'first-person';
        if (role === 'player') savePlayerCameraCookie(next);
        return next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inLobby, toolMode, role]);

  // No modo Interagir (jogador) ou no modo Game (jogador/mestre), Enter
  // interage com camas/cadeiras/barris/itens/NPCs e G dá um gole na bebida na mão (em pé ou sentado!).
  useEffect(() => {
    if (!canInteractWithEnter) return;
    const onTalkKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }

      if (document.querySelector('[aria-modal="true"]')) return;

      if (gathering && e.key !== 'Enter') return;
      if (toolModeRef.current === 'game' && gameHudMode === 'aiming') return;
      if ((e.key === 'g' || e.key === 'G') && !e.ctrlKey && !e.metaKey && !e.altKey && !roomStateRef.current.combat?.active) {
        const rs = roomStateRef.current;
        const sid = viewSceneIdRef.current;
        const curSel = selectedMiniIdRef.current;
        const minis = Object.values(rs.miniatures || {});
        const actor =
          (curSel && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly ? rs.miniatures[curSel] : null) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && m.ownerName === userName) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && !m.sheet?.isMonster);
        if (actor?.heldDrink) {
          e.preventDefault();
          handleSipHeldDrink(actor);
          return;
        }
      }

      if (
        e.code === 'Space' &&
        toolModeRef.current === 'game' &&
        !npcTalk &&
        !activePortalPrompt &&
        !roomStateRef.current.combat?.active
      ) {
        const rs = roomStateRef.current;
        const sid = viewSceneIdRef.current;
        const curSel = selectedMiniIdRef.current;
        const minis = Object.values(rs.miniatures || {});
        const actor =
          (curSel && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly ? rs.miniatures[curSel] : null) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && m.ownerName === userName) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && !m.sheet?.isMonster);
        if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
          const now = Date.now();
          if (now - lastJumpTriggerAtRef.current >= 620) {
            lastJumpTriggerAtRef.current = now;
            e.preventDefault();
            handleUpdateMini(actor.id, {
              pose: 'standing',
              actionAnim: { kind: 'jump', seq: now },
            });
          }
          return;
        }
      }

      if (
        (e.key === 'Control' || (e.key === '1' && !e.ctrlKey && !e.metaKey && !e.altKey)) &&
        toolModeRef.current === 'game' &&
        !npcTalk &&
        !activePortalPrompt &&
        !roomStateRef.current.combat?.active
      ) {
        const rs = roomStateRef.current;
        const sid = viewSceneIdRef.current;
        const curSel = selectedMiniIdRef.current;
        const minis = Object.values(rs.miniatures || {});
        const actor =
          (curSel && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly ? rs.miniatures[curSel] : null) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && m.ownerName === userName) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && !m.sheet?.isMonster);
        if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
          const now = Date.now();
          if (now - lastRollTriggerAtRef.current >= ROLL_SECONDS * 1000) {
            lastRollTriggerAtRef.current = now;
            e.preventDefault();
            handleUpdateMini(actor.id, {
              pose: 'standing',
              restingOnId: null,
              restingSlot: null,
              actionAnim: { kind: 'roll', seq: now },
            });
          }
          return;
        }
      }

      if (
        (e.key === 'c' || e.key === 'C') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        toolModeRef.current === 'game' &&
        !npcTalk &&
        !activePortalPrompt &&
        !roomStateRef.current.combat?.active
      ) {
        const rs = roomStateRef.current;
        const sid = viewSceneIdRef.current;
        const curSel = selectedMiniIdRef.current;
        const minis = Object.values(rs.miniatures || {});
        const actor =
          (curSel && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly ? rs.miniatures[curSel] : null) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && m.ownerName === userName) ||
          minis.find((m) => !m.isPropOnly && (m.sceneId || 'scene-default') === sid && !m.sheet?.isMonster);
        if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
          e.preventDefault();
          handleUpdateMini(actor.id, {
            pose: actor.pose === 'crouching' ? 'standing' : 'crouching',
            restingOnId: null,
            restingSlot: null,
          });
          return;
        }
      }

      if (e.key !== 'Enter' || activePortalPrompt || roomStateRef.current.combat?.active ||
          (!showNearbyActions && !gathering && !npcTalk)) return;

      // No modo Interagir / Game, Enter fica reservado para interações próximas.
      e.preventDefault();
      e.stopImmediatePropagation();

      if (npcTalk) {
        document.getElementById('npc-talk-input')?.focus();
        return;
      }

      runInteractTarget();
    };
    window.addEventListener('keydown', onTalkKeyDown, true);
    return () => window.removeEventListener('keydown', onTalkKeyDown, true);
  }, [activePortalPrompt, canInteractWithEnter, gameHudMode, showNearbyActions, gathering, npcTalk, runInteractTarget, handleSipHeldDrink, handleUpdateMini, userName]);

  const handleRollDiceRef = useRef<
    ((die: number, modifier?: number, count?: number, label?: string) => void) | null
  >(null);

  // Ref estável para o loop do controle nunca reiniciar `prevButtons` quando o personagem se move
  const gpPollCtxRef = useRef({
    gathering,
    inLobby,
    showNearbyActions,
    gameHudMode,
    activePortalPrompt: visiblePortal,
    npcTalk,
    showGamepadHelp,
    sheetMiniId,
    role,
    userName,
    handleExecutePortalTeleport,
    resolveInteractTarget,
    runInteractTarget,
    handleUpdateMini,
    handleSipHeldDrink,
    handleSetToolMode,
    showPickupBanner,
  });
  gpPollCtxRef.current = {
    gathering,
    inLobby,
    showNearbyActions,
    gameHudMode,
    activePortalPrompt: visiblePortal,
    npcTalk,
    showGamepadHelp,
    sheetMiniId,
    role,
    userName,
    handleExecutePortalTeleport,
    resolveInteractTarget,
    runInteractTarget,
    handleUpdateMini,
    handleSipHeldDrink,
    handleSetToolMode,
    showPickupBanner,
  };

  // Controle de videogame completo (layout Fortnite + navegação universal de Lobby/Modais/Inventário/Ficha/Combate).
  // Só roda enquanto houver um controle conectado; sem controle, teclado e mouse seguem 100% livres.
  useEffect(() => {
    if (!gamepadStatus.connected) {
      clearGamepadFocus();
      return;
    }
    let rafId = 0;
    const prevButtons = new Array<boolean>(18).fill(false);
    let prevRtPressed = false;
    let prevLtPressed = false;
    let lastStickNavAt = 0;
    let lastAttackAt = 0;

    const resolveActiveActor = (): MiniatureData | null => {
      const { role: curRole, userName: curUser } = gpPollCtxRef.current;
      const rs = roomStateRef.current;
      const sid = viewSceneIdRef.current;
      const curSel = selectedMiniIdRef.current;
      const minis = Object.values(rs.miniatures || {});
      if (curSel && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly) {
        const m = rs.miniatures[curSel];
        if ((m.sceneId || 'scene-default') === sid) return m;
      }
      return (
        minis.find(
          (m) =>
            !m.isPropOnly &&
            !m.aiControlled &&
            (m.sceneId || 'scene-default') === sid &&
            (curRole === 'gm' || m.ownerName === curUser)
        ) ||
        minis.find(
          (m) => !m.isPropOnly && !m.sheet?.isMonster && (m.sceneId || 'scene-default') === sid
        ) ||
        null
      );
    };

    const cycleControllableMini = (dir: 1 | -1) => {
      const { role: curRole, userName: curUser, showPickupBanner: banner } = gpPollCtxRef.current;
      const rs = roomStateRef.current;
      const sid = viewSceneIdRef.current;
      const list = Object.values(rs.miniatures || {}).filter(
        (m) =>
          !m.isPropOnly &&
          (m.sceneId || 'scene-default') === sid &&
          (curRole === 'gm' || (!m.aiControlled && m.ownerName === curUser))
      );
      if (list.length === 0) return;
      const curIdx = list.findIndex((m) => m.id === selectedMiniIdRef.current);
      const next = list[(curIdx + dir + list.length) % list.length];
      if (!next) return;
      setSelectedMiniId(next.id);
      setSelectedMiniIds([next.id]);
      if (toolModeRef.current !== 'game') {
        setCameraCommand((prev) => ({ preset: 'iso', seq: (prev?.seq || 0) + 1 }));
      }
      banner(`Personagem: ${shortName(next.name)}`);
    };

    const toggleGameAndBoardMode = () => {
      const { handleSetToolMode: setMode, showPickupBanner: banner } = gpPollCtxRef.current;
      if (roomStateRef.current.combat?.active) return;
      const nextIsGame = toolModeRef.current !== 'game';
      setMode(nextIsGame ? 'game' : 'interact');
      banner(nextIsGame ? '🎮 Modo Game ativado' : '🗺️ Modo Tabuleiro / Mapa');
    };

    const dispatchKey = (key: string, code?: string) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, code: code || key, bubbles: true }));
    };

    const pollButtons = () => {
      const gp = readGamepadSnapshot();
      if (gp.connected) {
        const ctx = gpPollCtxRef.current;
        const justPressed = (idx: number) => Boolean(gp.buttons[idx] && !prevButtons[idx]);
        const rtPressed = gp.rt > 0.45 || Boolean(gp.buttons[7]);
        const ltPressed = gp.lt > 0.45 || Boolean(gp.buttons[6]);
        const rtJust = rtPressed && !prevRtPressed;
        const ltJust = ltPressed && !prevLtPressed;
        const now = performance.now();

        const uiOpen = hasBlockingGamepadUi(ctx.inLobby);
        const combatActive = !ctx.inLobby && Boolean(roomStateRef.current.combat?.active);
        const aimActor = toolModeRef.current === 'game' && ltPressed ? resolveActiveActor() ?? undefined : undefined;
        const bowAim = canAim(aimActor);
        const magicAim = bowAim && usesMagic(aimActor);

        if (uiOpen) {
          // === MODO MENU / MODAL / INVENTÁRIO / FICHA / DIÁLOGO / LOBBY ===
          if (justPressed(12)) moveGamepadFocus('up', ctx.inLobby);
          if (justPressed(13)) moveGamepadFocus('down', ctx.inLobby);
          if (justPressed(14)) moveGamepadFocus('left', ctx.inLobby);
          if (justPressed(15)) moveGamepadFocus('right', ctx.inLobby);

          // Analógico esquerdo também navega os menus com repetição suave
          if (now - lastStickNavAt >= 190 && (Math.abs(gp.lx) > 0.55 || Math.abs(gp.ly) > 0.55)) {
            lastStickNavAt = now;
            if (Math.abs(gp.lx) > Math.abs(gp.ly)) {
              moveGamepadFocus(gp.lx > 0 ? 'right' : 'left', ctx.inLobby);
            } else {
              moveGamepadFocus(gp.ly > 0 ? 'down' : 'up', ctx.inLobby);
            }
          }

          if (justPressed(4)) stepGamepadFocus(-1, ctx.inLobby);
          if (justPressed(5)) stepGamepadFocus(1, ctx.inLobby);
          if (justPressed(0)) activateGamepadFocus(ctx.inLobby);

          if (justPressed(1) || justPressed(9)) {
            clearGamepadFocus();
            if (ctx.showGamepadHelp) setShowGamepadHelp(false);
            else if (ctx.npcTalk) setNpcTalk(null);
            else if (ctx.sheetMiniId) setSheetMiniId(null);
            else dispatchKey('Escape');
          }
          if (justPressed(12) === false && justPressed(8) && !ctx.inLobby) {
            clearGamepadFocus();
            dispatchKey('Escape');
          }
        } else if (ctx.gathering && !combatActive) {
          if (justPressed(1)) dispatchKey('Escape');
          else if (justPressed(2) || rtJust) ctx.runInteractTarget();
        } else if (combatActive) {
          // === MODO COMBATE POR TURNOS (controles diretos estilo Expedition 33 / Fortnite) ===
          clearGamepadFocus();
          if (justPressed(0)) dispatchKey(' ', 'Space'); // Rolar ataque / dano / morte (QTE)
          if (justPressed(3)) dispatchKey('y'); // Habilidade 1
          if (justPressed(2)) dispatchKey('x'); // Habilidade 2
          if (rtJust && !bowAim) dispatchKey('1'); // Ataque principal
          if (ltJust && !bowAim) dispatchKey('3'); // Habilidade 3
          if (justPressed(1)) dispatchKey('b'); // Cancelar ataque
          if (justPressed(4) || (!magicAim && justPressed(14))) dispatchKey('ArrowLeft'); // Alvo anterior
          if (justPressed(5) || (!magicAim && justPressed(15))) dispatchKey('ArrowRight'); // Próximo alvo
          if (justPressed(9) || justPressed(13)) dispatchKey('p'); // Passar turno
          if (justPressed(11)) dispatchKey('c'); // Alternar câmera cinematográfica
          if (justPressed(12)) dispatchKey('i'); // Inventário
        } else {
          // === EXPLORAÇÃO 3D — CONTROLE PADRÃO COMUM E FÁCIL ===
          clearGamepadFocus();
          const isGame = toolModeRef.current === 'game';

          // A / ✕: PULAR no Modo Game | Centralizar câmera no Tabuleiro
          if (justPressed(0)) {
            if (isGame) {
              const actor = resolveActiveActor();
              if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
                const nowMs = Date.now();
                if (nowMs - lastJumpTriggerAtRef.current >= 620) {
                  lastJumpTriggerAtRef.current = nowMs;
                  ctx.handleUpdateMini(actor.id, {
                    pose: 'standing',
                    actionAnim: { kind: 'jump', seq: nowMs },
                  });
                }
              }
            } else {
              setCameraCommand((prev) => ({ preset: 'iso', seq: (prev?.seq || 0) + 1 }));
            }
          }

          // X / □: INTERAGIR — Portal, Sentar, Deitar, Levantar, Falar, Pegar, Treinar, Beber
          if (justPressed(2) && ctx.showNearbyActions && !bowAim) {
            if (ctx.activePortalPrompt) {
              ctx.handleExecutePortalTeleport(ctx.activePortalPrompt.portal, ctx.activePortalPrompt.miniId);
            } else {
              const target = ctx.resolveInteractTarget(
                roomStateRef.current,
                viewSceneIdRef.current,
                selectedMiniIdRef.current
              );
              if (target) {
                ctx.runInteractTarget();
              } else {
                const actor = resolveActiveActor();
                if (actor?.heldDrink) {
                  ctx.handleSipHeldDrink(actor);
                }
              }
            }
          }

          // B / ○: Levantar (se sentado/deitado) ou dar cambalhota/esquiva (roll) no Modo Game!
          if (justPressed(1) && ctx.gameHudMode !== 'aiming') {
            const actor = resolveActiveActor();
            if (actor && (actor.pose === 'sitting' || actor.pose === 'lying')) {
              ctx.runInteractTarget();
            } else if (actor && isGame) {
              const nowMs = Date.now();
              if (nowMs - lastRollTriggerAtRef.current >= ROLL_SECONDS * 1000) {
                lastRollTriggerAtRef.current = nowMs;
                ctx.handleUpdateMini(actor.id, {
                  pose: 'standing',
                  restingOnId: null,
                  restingSlot: null,
                  actionAnim: { kind: 'roll', seq: nowMs },
                });
              }
            }
          }

          // Y / △: Sacar / Guardar espada e escudo
          if (justPressed(3)) {
            const actor = resolveActiveActor();
            if (actor && !actor.dead && actor.pose !== 'lying' && actor.pose !== 'sitting' &&
                !actor.activityPose && isQuaterniusModularUrl(actor.remoteUrl || actor.assetId)) {
              const nextDrawn = !actor.weaponsDrawn;
              ctx.handleUpdateMini(actor.id, {
                weaponsDrawn: nextDrawn,
                actionAnim: { kind: 'sheath', seq: Date.now() },
              });
              ctx.showPickupBanner(nextDrawn ? '⚔️ Armas sacadas!' : '🎒 Armas guardadas!');
            }
          }

          // R3 (clicar analógico direito): Agachar / Levantar no Modo Game | Centralizar câmera no Tabuleiro
          if (justPressed(11)) {
            if (isGame) {
              const actor = resolveActiveActor();
              if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
                ctx.handleUpdateMini(actor.id, {
                  pose: actor.pose === 'crouching' ? 'standing' : 'crouching',
                  restingOnId: null,
                  restingSlot: null,
                });
              }
            } else {
              setCameraCommand((prev) => ({ preset: 'iso', seq: (prev?.seq || 0) + 1 }));
            }
          }

          // RT / R2 no Modo Game: Atacar inimigo ou boneco de treino próximo
          if (isGame && rtJust && !bowAim && now - lastAttackAt >= 650) {
            const actor = resolveActiveActor();
            if (actor && actor.pose !== 'sitting' && actor.pose !== 'lying') {
              const sid = viewSceneIdRef.current;
              const minis = Object.values(roomStateRef.current.miniatures || {});
              const nearTarget = minis
                .filter(
                  (m) =>
                    m.id !== actor.id &&
                    (m.sceneId || 'scene-default') === sid &&
                    (isTrainingDummy(m) || (!m.isPropOnly && Boolean(m.sheet?.isMonster)))
                )
                .sort(
                  (a, b) =>
                    Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(b.x - actor.x, b.z - actor.z)
                )[0];
              if (nearTarget && Math.hypot(nearTarget.x - actor.x, nearTarget.z - actor.z) <= 2.4) {
                lastAttackAt = now;
                if (isTrainingDummy(nearTarget)) {
                  sendWs({
                    type: 'combat:start_training',
                    payload: { sceneId: sid, dummyId: nearTarget.id },
                  });
                } else {
                  handleTriggerAttackRef.current(actor.id, {
                    targetId: nearTarget.id,
                    x: nearTarget.x,
                    z: nearTarget.z,
                  });
                }
              }
            }
          }

          // LB / RB: no Game LB bebe poção/troca personagem e RB alterna câmera; no Tabuleiro LB+LS move câmera e RB troca personagem
          if (justPressed(4)) {
            const actor = resolveActiveActor();
            if (isGame && actor?.heldDrink) {
              ctx.handleSipHeldDrink(actor);
            } else if (isGame || Math.hypot(gp.lx, gp.ly) <= 0.25) {
              cycleControllableMini(-1);
            }
          }
          if (justPressed(5)) {
            if (isGame) {
              setFollowCameraMode((prev) => {
                const next: FollowCameraMode = prev === 'first-person' ? 'shoulder' : 'first-person';
                savePlayerCameraCookie(next);
                ctx.showPickupBanner(next === 'first-person' ? '👁️ Câmera 1ª Pessoa' : '🎥 Câmera no Ombro');
                return next;
              });
            } else {
              cycleControllableMini(1);
            }
          }

          // Select / View / Share / Touchpad: Alterna Modo Game ↔ Tabuleiro / Mapa
          if (justPressed(8) || justPressed(17)) {
            toggleGameAndBoardMode();
          }

          // Start / Menu / Options: Abre/Fecha Ficha do Personagem
          if (justPressed(9)) {
            const actor = resolveActiveActor();
            if (actor) {
              setSheetMiniId((curr) => (curr === actor.id ? null : actor.id));
            }
          }

          // Setas (D-Pad):
          // ↑ Inventário | ↓ Trocar Modo Game ↔ Tabuleiro | ← Rolar d20 | → Mostrar/Ocultar Painel HUD
          if (justPressed(12)) {
            dispatchKey('i');
          }
          if (justPressed(13)) {
            toggleGameAndBoardMode();
          }
          if (!magicAim && justPressed(14)) {
            handleRollDiceRef.current?.(20, 0, 1, 'd20 Rápido');
          }
          if (!magicAim && justPressed(15)) {
            dispatchKey('h');
          }
        }

        for (let i = 0; i < prevButtons.length; i += 1) {
          prevButtons[i] = Boolean(gp.buttons[i]);
        }
        prevRtPressed = rtPressed;
        prevLtPressed = ltPressed;
      }
      rafId = window.requestAnimationFrame(pollButtons);
    };

    rafId = window.requestAnimationFrame(pollButtons);
    return () => {
      window.cancelAnimationFrame(rafId);
      clearGamepadFocus();
    };
  }, [gamepadStatus.connected, sendWs]);

  const handleClearCharacters = useCallback(() => {
    const curr = roomStateRef.current;
    const nextMinis: Record<string, MiniatureData> = {};
    for (const [id, m] of Object.entries(curr.miniatures || {})) {
      if (m.isPropOnly) {
        nextMinis[id] = m;
      }
    }
    const before = cloneSnapshot(curr.presetName, curr.tiles, curr.miniatures, curr.annotations);
    const after = cloneSnapshot(curr.presetName, curr.tiles, nextMinis, curr.annotations);
    recordHistory({
      kind: 'preset',
      label: 'Limpar todos os personagens do mapa',
      before,
      after,
    });
    setRoomState((prev) => ({
      ...prev,
      miniatures: nextMinis,
    }));
    setSelectedMiniId(null);
    sendWs({
      type: 'map:restore',
      payload: {
        presetName: curr.presetName,
        tiles: curr.tiles,
        miniatures: nextMinis,
        annotations: curr.annotations,
      },
    });
  }, [cloneSnapshot, recordHistory, sendWs]);

  const handleClearSceneProps = useCallback(() => {
    if (role !== 'gm') return;
    const currSceneId = viewSceneIdRef.current;
    const curr = roomStateRef.current;
    const firstSceneId = Object.keys(curr.scenes || effectiveScenes)[0] || 'scene-default';
    const nextMinis: Record<string, MiniatureData> = {};
    for (const [id, m] of Object.entries(curr.miniatures || {})) {
      const inCurrScene = m.sceneId === currSceneId || (!m.sceneId && currSceneId === firstSceneId);
      if (inCurrScene && m.isPropOnly) continue;
      nextMinis[id] = m;
    }
    const activeTiles = curr.scenes?.[currSceneId]?.tiles || curr.tiles;
    const activeAnns = curr.scenes?.[currSceneId]?.annotations || curr.annotations;
    const before = cloneSnapshot(curr.presetName, activeTiles, curr.miniatures, activeAnns);
    const after = cloneSnapshot(curr.presetName, activeTiles, nextMinis, activeAnns);
    recordHistory({
      kind: 'preset',
      label: 'Limpar objetos 3D do cenário',
      before,
      after,
    });
    setRoomState((prev) => ({
      ...prev,
      miniatures: nextMinis,
    }));
    setSelectedMiniId(null);
    sendWs({
      type: 'map:restore',
      payload: {
        sceneId: currSceneId,
        presetName: curr.presetName,
        tiles: activeTiles,
        miniatures: nextMinis,
        annotations: activeAnns,
      },
    });
  }, [role, effectiveScenes, cloneSnapshot, recordHistory, sendWs]);

  const handleResetSceneFromScratch = useCallback(() => {
    if (role !== 'gm') return;
    const currSceneId = viewSceneIdRef.current;
    const curr = roomStateRef.current;
    const firstSceneId = Object.keys(curr.scenes || effectiveScenes)[0] || 'scene-default';
    const nextMinis: Record<string, MiniatureData> = {};
    for (const [id, m] of Object.entries(curr.miniatures || {})) {
      const inCurrScene = m.sceneId === currSceneId || (!m.sceneId && currSceneId === firstSceneId);
      if (inCurrScene) continue;
      nextMinis[id] = m;
    }
    const emptyTiles: Record<string, TileCell> = {};
    const emptyAnns: Record<string, MapAnnotation> = {};
    const activeTiles = curr.scenes?.[currSceneId]?.tiles || curr.tiles;
    const activeAnns = curr.scenes?.[currSceneId]?.annotations || curr.annotations;
    const before = cloneSnapshot(curr.presetName, activeTiles, curr.miniatures, activeAnns);
    const after = cloneSnapshot('blank', emptyTiles, nextMinis, emptyAnns);
    recordHistory({
      kind: 'preset',
      label: 'Zerar mapa do zero',
      before,
      after,
    });
    setRoomState((prev) => {
      const nextScenes = prev.scenes ? { ...prev.scenes } : undefined;
      if (nextScenes && nextScenes[currSceneId]) {
        nextScenes[currSceneId] = {
          ...nextScenes[currSceneId],
          presetName: 'blank',
          tiles: emptyTiles,
          annotations: emptyAnns,
        };
      }
      return {
        ...prev,
        presetName: 'blank',
        tiles: emptyTiles,
        miniatures: nextMinis,
        annotations: emptyAnns,
        ...(nextScenes ? { scenes: nextScenes } : {}),
      };
    });
    setSelectedMiniId(null);
    setSelectedAnnotationId(null);
    sendWs({
      type: 'map:restore',
      payload: {
        sceneId: currSceneId,
        presetName: 'blank',
        tiles: emptyTiles,
        miniatures: nextMinis,
        annotations: emptyAnns,
      },
    });
  }, [role, effectiveScenes, cloneSnapshot, recordHistory, sendWs]);

  const handleSaveCurrentScenario = useCallback(
    (name: string, description?: string, overwriteId?: string) => {
      const curr = sceneFilteredRoomState;
      const saved = saveScenario(name, curr.tiles, curr.miniatures, curr.annotations || {}, {
        id: overwriteId || undefined,
        description,
        cols: curr.cols,
        rows: curr.rows,
        music: curr.music,
      });
      setSavedScenariosList(getSavedScenarios());
      return saved;
    },
    [sceneFilteredRoomState]
  );

  const handleDeleteScenario = useCallback((id: string) => {
    deleteScenario(id);
    setSavedScenariosList(getSavedScenarios());
  }, []);

  const handleExportScenario = useCallback((scenario: SavedScenario) => {
    exportScenarioAsJson(scenario);
  }, []);

  const handleImportScenario = useCallback(
    async (file: File) => {
      try {
        const imported = await importScenarioFromJson(file);
        setSavedScenariosList(getSavedScenarios());
        handleLoadScenarioOrPreset(imported.id, true);
      } catch (err: any) {
        alert(err?.message || 'Falha ao importar cenário JSON.');
      }
    },
    [handleLoadScenarioOrPreset]
  );

  const handleSaveActorToLibrary = useCallback((mini: MiniatureData) => {
    saveActorFromMini(mini);
    setSavedActorsList(getSavedActors());
  }, []);

  const handleSpawnActorFromLibrary = useCallback(
    (actor: SavedActorTemplate) => {
      const now = Date.now();
      const id = `actor-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const currScene = roomStateRef.current.scenes?.[viewSceneIdRef.current];
      const cols = currScene?.cols || roomStateRef.current.cols || BOARD_COLS;
      const rows = currScene?.rows || roomStateRef.current.rows || BOARD_ROWS;
      const newMini: MiniatureData = {
        id,
        name: actor.name,
        format: actor.format,
        assetId: actor.assetId,
        assetName: actor.assetName,
        remoteUrl: actor.remoteUrl,
        x: Math.floor(cols / 2),
        z: Math.floor(rows / 2),
        rotationY: 0,
        footprint: actor.footprint,
        scaleMultiplier: actor.scaleMultiplier,
        fixZUp: actor.fixZUp,
        showBase: actor.showBase,
        baseStyle: actor.baseStyle,
        color: actor.color,
        finish: actor.finish,
        hp: actor.hp,
        maxHp: actor.maxHp,
        ownerName: actor.type === 'monster' ? '__GM__' : (actor.ownerName || ''),
        isPropOnly: false,
        sheet: actor.sheet ? JSON.parse(JSON.stringify(actor.sheet)) : undefined,
      };

      handleCreateMini(newMini);
      setSelectedMiniId(id);
      audioSynth.playMiniDrop();
    },
    [handleCreateMini]
  );

  const handleDeleteSavedActor = useCallback((id: string) => {
    deleteSavedActor(id);
    setSavedActorsList(getSavedActors());
  }, []);

  const handleExportActor = useCallback((actor: SavedActorTemplate) => {
    exportActorAsJson(actor);
  }, []);

  const handleImportActor = useCallback(
    async (file: File) => {
      try {
        const imported = await importActorFromJson(file);
        setSavedActorsList(getSavedActors());
        handleSpawnActorFromLibrary(imported);
      } catch (err: any) {
        alert(err?.message || 'Falha ao importar ficha JSON.');
      }
    },
    [handleSpawnActorFromLibrary]
  );

  const handleRollDice = useCallback(
    (die: number, modifier = 0, count = 1, label?: string) => {
      const safeCount = Math.max(1, Math.min(20, Math.round(count || 1)));
      audioSynth.playDiceRoll();
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        sendWs({
          type: 'dice:roll',
          payload: { die, modifier, count: safeCount, ...(label ? { label } : {}) },
        });
      } else {
        const rolls: number[] = [];
        for (let i = 0; i < safeCount; i += 1) {
          rolls.push(1 + Math.floor(Math.random() * die));
        }
        const result = rolls.reduce((acc, v) => acc + v, 0);
        const roll: DiceRollEvent = {
          id: Math.random().toString(36).substring(2, 9),
          userName: userSessionRef.current.name || 'Aventureiro',
          color: userSessionRef.current.color || '#f59e0b',
          count: safeCount,
          die,
          rolls,
          result,
          modifier,
          total: result + modifier,
          ...(label ? { label } : {}),
          timestamp: Date.now(),
        };
        setRoomState((prev) => ({
          ...prev,
          recentRolls: [roll, ...(prev.recentRolls || [])].slice(0, 50),
        }));
      }
    },
    [sendWs]
  );
  handleRollDiceRef.current = handleRollDice;

  const handleLocalRulerChange = useCallback(
    (coords: RulerLineCoords | null, isDragging: boolean) => {
      setLocalRuler(coords);
      if (!measureShare) return;

      const now = performance.now();
      if (isDragging && now - lastRulerBroadcastRef.current < 65) return;
      lastRulerBroadcastRef.current = now;

      if (!coords) {
        sendWs({
          type: 'ruler:update',
          payload: { startX: 0, startZ: 0, endX: 0, endZ: 0, rule: measureRule, active: false },
        });
      } else {
        sendWs({
          type: 'ruler:update',
          payload: {
            startX: coords.startX,
            startZ: coords.startZ,
            endX: coords.endX,
            endZ: coords.endZ,
            rule: measureRule,
            active: true,
          },
        });
      }
    },
    [measureShare, measureRule, sendWs]
  );

  const handleChangeMeasureRule = useCallback(
    (nextRule: MeasureRule) => {
      setMeasureRule(nextRule);
      if (measureShare && localRuler) {
        sendWs({
          type: 'ruler:update',
          payload: {
            startX: localRuler.startX,
            startZ: localRuler.startZ,
            endX: localRuler.endX,
            endZ: localRuler.endZ,
            rule: nextRule,
            active: true,
          },
        });
      }
    },
    [measureShare, localRuler, sendWs]
  );

  const handleToggleMeasureShare = useCallback(
    (nextShare: boolean) => {
      setMeasureShare(nextShare);
      if (!nextShare) {
        sendWs({
          type: 'ruler:update',
          payload: { startX: 0, startZ: 0, endX: 0, endZ: 0, rule: measureRule, active: false },
        });
      } else if (localRuler) {
        sendWs({
          type: 'ruler:update',
          payload: {
            startX: localRuler.startX,
            startZ: localRuler.startZ,
            endX: localRuler.endX,
            endZ: localRuler.endZ,
            rule: measureRule,
            active: true,
          },
        });
      }
    },
    [localRuler, measureRule, sendWs]
  );

  const handleControlMusic = useCallback(
    (payload: {
      action: 'set_and_play' | 'play' | 'pause' | 'seek' | 'toggle_loop' | 'stop';
      videoId?: string;
      title?: string;
      positionSec?: number;
    }) => {
      if (userSessionRef.current.role !== 'gm') return;
      sendWs({ type: 'music:control', payload });
    },
    [sendWs]
  );

  const handleStartCombat = useCallback(() => {
    sendWs({ type: 'combat:start', payload: { sceneId: viewSceneIdRef.current } });
  }, [sendWs]);

  const handleStartTrainingCombat = useCallback(() => {
    sendWs({ type: 'combat:start_training', payload: { sceneId: viewSceneIdRef.current } });
  }, [sendWs]);

  const handleRollInitiative = useCallback(
    (miniId: string) => {
      sendWs({ type: 'combat:roll', payload: { miniId } });
    },
    [sendWs]
  );

  const handleRollAllInitiative = useCallback(() => {
    sendWs({ type: 'combat:roll_all' });
  }, [sendWs]);

  const handleRollMonstersInitiative = useCallback(() => {
    sendWs({ type: 'combat:roll_monsters' });
  }, [sendWs]);

  const handleNextTurn = useCallback(() => {
    sendWs({ type: 'combat:next_turn' });
  }, [sendWs]);

  const handlePrevTurn = useCallback(() => {
    sendWs({ type: 'combat:prev_turn' });
  }, [sendWs]);

  const handleSetTurn = useCallback(
    (turnIndex: number) => {
      sendWs({ type: 'combat:set_turn', payload: { turnIndex } });
    },
    [sendWs]
  );

  const handleCombatRollHit = useCallback(() => {
    sendWs({ type: 'combat:roll_hit' });
  }, [sendWs]);

  const handleQuickCombatAttack = useCallback(
    (
      attackerId: string,
      targetId: string,
      attack: { name: string; bonus: number; damage: string; attackIndex: number }
    ) => {
      sendWs({
        type: 'combat:declare_attack',
        payload: {
          attackerId,
          targetId,
          attackIndex: attack.attackIndex,
          attackName: attack.name,
        },
      });
    },
    [sendWs]
  );

  const handleCastCombatSpell = useCallback(
    (attackerId: string, targetId: string | null, spell: Spell) => {
      const rs = roomStateRef.current;
      const actor = rs.miniatures[attackerId];
      if (!actor || !canAim(actor) || !usesMagic(actor)) {
        showPickupBanner('Equipe um cajado ou manto mágico e fique em pé para conjurar.');
        return;
      }
      const target = targetId ? rs.miniatures[targetId] : null;
      flushPendingMiniMoves();
      const payload = buildSpellShotPayload(rs, actor, spell, {
        target,
        charge: 1,
      });
      sendWs({ type: 'bow:shoot', payload });
    },
    [flushPendingMiniMoves, sendWs, showPickupBanner]
  );

  const handleCombatRollDamage = useCallback(() => {
    sendWs({ type: 'combat:roll_damage' });
  }, [sendWs]);

  const handleCombatDeathSave = useCallback(() => {
    sendWs({ type: 'combat:death_save' });
  }, [sendWs]);

  const handleCombatCancelAttack = useCallback(() => {
    sendWs({ type: 'combat:cancel_attack' });
  }, [sendWs]);

  const handleEndCombat = useCallback(() => {
    sendWs({ type: 'combat:end', payload: { flee: role !== 'gm' } });
  }, [sendWs, role]);

  const handleAddCombatParticipant = useCallback(
    (miniId: string, enemyOfId?: string) => {
      sendWs({ type: 'combat:add_participant', payload: { miniId, enemyOfId } });
    },
    [sendWs]
  );

  const handleRemoveCombatParticipant = useCallback(
    (miniId: string) => {
      sendWs({ type: 'combat:remove_participant', payload: { miniId } });
    },
    [sendWs]
  );

  const handleToggleBalloons = () => {
    const next = !showBalloons;
    setShowBalloons(next);
    try {
      localStorage.setItem('npc-balloons', next ? '1' : '0');
    } catch {
      /* sem localStorage: só nesta sessão */
    }
    if (!next) setNpcSpeeches([]);
  };

  const handleToggleNpcVoice = () => {
    const next = !npcVoiceOn;
    npcTts.setEnabled(next);
    setNpcVoiceOn(next);
  };

  const handleToggleMute = () => {
    const next = !muted;
    audioSynth.muted = next;
    npcTts.setMuted(next);
    setMuted(next);
  };

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#0d1015]"
      style={{ height: '100dvh' }}
    >
      <TabletopViewport
        roomState={sceneFilteredRoomState}
        role={role}
        gmLayer={role === 'gm' ? gmLayer : 'all'}
        showCollisionAreas={role === 'gm' && showCollisionAreas}
        userName={userName}
        userColor={userColor}
        isLobby={inLobby}
        toolMode={toolMode}
        sculptBrush={sculptBrush}
        annotationBrush={annotationBrush}
        measureRule={measureRule}
        measureSnap={measureSnap}
        localRuler={localRuler}
        selectedMiniId={selectedMiniId}
        selectedMiniIds={selectedMiniIds}
        selectedAnnotationId={selectedAnnotationId}
        followCameraMode={playerPhotoMode ? 'none' : followCameraMode}
        cinematicCombatCamera={cinematicCombatCamera}
        combatFocusTargetId={combatFocusTargetId}
        playerPhotoMode={playerPhotoMode}
        photoCommand={photoCommand}
        portalPickMode={Boolean(portalPickState)}
        onPickPortalCell={handleConfirmPickPortalDestination}
        attackEffect={attackEffect}
        npcSpeeches={npcSpeeches}
        onNpcInteract={(npcId, playerMiniId) => {
          const npc = roomStateRef.current.miniatures?.[npcId];
          const playerMini = roomStateRef.current.miniatures?.[playerMiniId];
          const vendorKind = npc ? inferAdventureStationKind(npc) : undefined;
          if (
            npc &&
            playerMini &&
            (vendorKind === 'merchant' || vendorKind === 'blacksmith') &&
            !npc.dead &&
            (typeof npc.hp !== 'number' || npc.hp > 0)
          ) {
            openVendorStation(npc, playerMini, vendorKind);
            return;
          }
          setNpcTalk({ npcId, playerMiniId });
          sendWs({ type: 'npc:interact', payload: { npcId, playerMiniId } });
        }}
        onTriggerAttack={handleTriggerAttack}
        onBowShot={(payload) => {
          flushPendingMiniMoves();
          sendWs({ type: 'bow:shoot', payload });
        }}
        selectedSpell={selectedSpell}
        onSelectSpell={setSelectedSpell}
        magicControlRef={magicControlRef}
        onGameClick={gathering ? runInteractTarget : handleGameClick}
        onGameHudChange={setGameHudMode}
        onGameManualMove={() => {
          gameOrderRef.current = null;
          cancelPendingRest();
          if (gathering) setAdventureActivity(null);
        }}
        cameraCommand={cameraCommand}
        onSelectMini={(id) => {
          if (role === 'player' && !id) {
            const fallback =
              findPlayerControlledMini(sceneFilteredRoomState.miniatures) ||
              findPlayerControlledMini(roomState.miniatures);
            setSelectedMiniId(fallback?.id || null);
            setSelectedMiniIds(fallback ? [fallback.id] : []);
            return;
          }
          setSelectedMiniId(id);
          setSelectedMiniIds(id ? [id] : []);
        }}
        onSelectMinis={(ids) => {
          setSelectedMiniIds(ids);
          setSelectedMiniId(ids[0] || null);
        }}
        onSelectAnnotation={setSelectedAnnotationId}
        onMoveMini={handleMoveMini}
        localRollRef={localRollRef}
        imperativeMoveRef={viewportMoveRef}
        compassTelemetryRef={compassTelemetryRef}
        onDeleteMini={handleDeleteMini}
        onPaintTile={handlePaintTile}
        onSculptStrokeStart={handleSculptStrokeStart}
        onSculptStrokeEnd={handleSculptStrokeEnd}
        onPlaceAnnotation={handlePlaceAnnotation}
        onUpdateAnnotation={handleUpdateAnnotation}
        onDeleteAnnotation={handleDeleteAnnotation}
        onLocalRulerChange={handleLocalRulerChange}
        onHoverInfo={setHoverInfo}
        onOpenContextMenu={(target) => {
          if (role === 'gm') setContextMenu(target);
        }}
        onDismissContextMenu={() => setContextMenu(null)}
      />
      {npcTalk && (role === 'player' || toolMode === 'game') && (() => {
        const npc = roomState.miniatures[npcTalk.npcId];
        const me = roomState.miniatures[npcTalk.playerMiniId];
        const near =
          npc && me && (npc.sceneId || '') === (me.sceneId || '') && Math.hypot(npc.x - me.x, npc.z - me.z) <= 4.5;
        if (!near || (toolMode !== 'interact' && toolMode !== 'game')) return null;
        return (
          <NpcTalkBox
            npcName={npc.name}
            aiEnabled={hasAiAccount}
            relationship={npc.relationships?.[me.id] || null}
            lastReply={npcLastReplyByMini[npc.id] || null}
            onClose={() => setNpcTalk(null)}
            onSay={(text) => {
              setNpcLastReplyByMini((prev) => ({ ...prev, [npc.id]: '…' }));
              sendWs({
                type: 'npc:talk',
                payload: { npcId: npcTalk.npcId, playerMiniId: npcTalk.playerMiniId, text },
              });
            }}
          />
        );
      })()}

      {adventureActivity && (() => {
        const station = roomState.miniatures[adventureActivity.stationId];
        const actor = roomState.miniatures[adventureActivity.actorId];
        if (!station || !actor) return null;
        const vendor =
          adventureActivity.kind === 'merchant' || adventureActivity.kind === 'blacksmith'
            ? (adventureActivity.vendorId ? roomState.miniatures[adventureActivity.vendorId] : null) ||
              findStationVendor(
                roomState.miniatures,
                station,
                adventureActivity.kind,
                viewSceneId
              ).vendor
            : null;
        return (
          <AdventureActivityHUD
            key={`${station.id}:${vendor?.id || 'none'}:${actor.id}`}
            actor={actor}
            station={station}
            vendor={vendor}
            kind={adventureActivity.kind}
            target={adventureActivity.target}
            approachMs={adventureActivity.approachMs}
            onUpdateMini={handleUpdateMini}
            onVendorSpeak={handleVendorSpeak}
            onOpenFreeTalk={(v) => {
              setNpcTalk({ npcId: v.id, playerMiniId: actor.id });
              sendWs({ type: 'npc:interact', payload: { npcId: v.id, playerMiniId: actor.id } });
            }}
            onClose={() => setAdventureActivity(null)}
            onNotice={showPickupBanner}
          />
        );
      })()}

      {!inLobby && !roomState.combat?.active && toolMode === 'game' && selectedMiniId && roomState.miniatures[selectedMiniId] && !roomState.miniatures[selectedMiniId].isPropOnly && (() => {
        const activeHero = roomState.miniatures[selectedMiniId];
        const totalLvl = getTotalSkillLevel(activeHero.adventureProgress);
        const curSceneName = roomState.scenes?.[viewSceneId]?.name;
        const showHotbar = !hudDockOpen && !adventureActivity && !npcTalk && !gathering;
        const canUseHotkeys =
          showHotbar && !sheetMiniId && !showSkillsModal && !showGameMenu && gameHudMode !== 'busy';
        return (
          <>
            <SkyrimCompass
              telemetryRef={compassTelemetryRef}
              miniatures={roomState.miniatures}
              annotations={sceneFilteredRoomState.annotations}
              activeSceneId={viewSceneId}
              sceneName={curSceneName}
              playerMiniId={activeHero.id}
            />
            <SurvivalHud mini={activeHero} compact={gameHudMode !== 'ready'} />
            {showHotbar && (
              <DragonwildsHotbar
                actor={activeHero}
                selectedSpell={selectedSpell}
                hotkeysEnabled={canUseHotkeys}
                onActivateSlot={(slot) => handleActivateHotbarSlot(activeHero, slot)}
                onOpenBag={() =>
                  setOpenBagRequest((prev) => ({ seq: (prev?.seq || 0) + 1, miniId: activeHero.id }))
                }
                onOpenSkills={() => setShowSkillsModal(true)}
                totalSkillLevel={totalLvl}
                compact={gameHudMode !== 'ready'}
              />
            )}
          </>
        );
      })()}

      {!inLobby && showSkillsModal && activeHeroForSkills && (
        <SkillsModal actor={activeHeroForSkills} onClose={() => setShowSkillsModal(false)} />
      )}

      {!inLobby && showGameMenu && (
        <GameEscMenuModal
          onClose={() => setShowGameMenu(false)}
          muted={muted}
          onToggleMute={handleToggleMute}
          npcVoiceOn={npcVoiceOn}
          npcVoiceSupported={npcTts.isSupported}
          onToggleNpcVoice={handleToggleNpcVoice}
          showBalloons={showBalloons}
          onToggleBalloons={handleToggleBalloons}
          hasActiveHero={Boolean(activeHeroForSkills)}
          isGameMode={toolMode === 'game'}
          followCameraMode={followCameraMode}
          onToggleCamera={() => {
            setPlayerPhotoMode(false);
            setFollowCameraMode((prev) => {
              const next = prev === 'first-person' ? 'shoulder' : 'first-person';
              if (role === 'player') savePlayerCameraCookie(next);
              return next;
            });
          }}
          onOpenBag={
            activeHeroForSkills
              ? () =>
                  setOpenBagRequest((prev) => ({
                    seq: (prev?.seq || 0) + 1,
                    miniId: activeHeroForSkills.id,
                  }))
              : undefined
          }
          onOpenSkills={activeHeroForSkills ? () => setShowSkillsModal(true) : undefined}
          onOpenHelp={() => setOpenHelpRequest((n) => n + 1)}
        />
      )}

      {levelUpBanner && <LevelUpBanner event={levelUpBanner} />}

      {pickupBanner && (
        <div className="dw-top-toast pointer-events-none fixed left-1/2 z-[70] -translate-x-1/2 rounded-full border border-emerald-400/70 bg-[#0d1614]/95 px-4 py-1.5 text-xs font-semibold text-emerald-200 shadow-xl">
          🎒 {pickupBanner}
        </div>
      )}

      {interactTarget && (
        <InteractPrompt
          target={
            interactTarget.kind === 'pickup'
              ? shortName(interactTarget.item.name.replace(/\s*\(Item\)\s*$/i, ''))
              : interactTarget.kind === 'skin'
                ? shortName(interactTarget.creature.name)
              : interactTarget.kind === 'train'
                ? shortName(interactTarget.dummy.name) || 'Boneco de Treino'
                : interactTarget.kind === 'chair'
                  ? shortName(interactTarget.chair.name) || 'Cadeira'
                  : interactTarget.kind === 'drink'
                    ? interactTarget.drinkKind === 'wine'
                      ? 'Prateleira de Vinhos'
                      : 'Barril de Cerveja'
                    : interactTarget.kind === 'activity'
                      ? interactTarget.activity === 'merchant' || interactTarget.activity === 'blacksmith'
                        ? (() => {
                            const { vendor, hasDeadVendor } = findStationVendor(
                              roomState.miniatures,
                              interactTarget.station,
                              interactTarget.activity,
                              viewSceneId
                            );
                            const placeLabel = interactTarget.activity === 'merchant' ? 'Loja' : 'Forja';
                            if (vendor) return `${shortName(vendor.name)} · ${placeLabel}`;
                            if (hasDeadVendor) return `${placeLabel} (sem atendente)`;
                            return interactTarget.activity === 'merchant'
                              ? 'Loja · Chamar Mercador'
                              : 'Forja · Chamar Ferreiro';
                          })()
                        : interactTarget.activity === 'fishing'
                          ? 'Píer de Pesca'
                          : interactTarget.activity === 'mining'
                            ? 'Veio de Minério'
                          : interactTarget.activity === 'fruit'
                            ? 'Pomar Silvestre'
                            : 'Fogueira'
                    : interactTarget.kind === 'npc'
                      ? shortName(interactTarget.npc.name)
                      : interactTarget.kind === 'bed'
                        ? shortName(interactTarget.bed.name) || 'Cama'
                        : ''
          }
          action={
            interactTarget.kind === 'pickup'
              ? interactTarget.item.pickupItem?.wildlifeLoot?.kind === 'fish' ||
                interactTarget.item.wildlifeDrop?.kind === 'fish'
                ? 'Capturar peixe'
                : interactTarget.item.pickupItem?.wildlifeLoot?.kind === 'bird' ||
                    interactTarget.item.wildlifeDrop?.kind === 'bird'
                  ? 'Recolher ave'
                  : 'Pegar'
              : interactTarget.kind === 'skin'
                ? 'Retirar couro e carne'
              : interactTarget.kind === 'train'
                ? 'Treinar'
                : interactTarget.kind === 'chair'
                  ? 'Sentar'
                  : interactTarget.kind === 'drink'
                    ? interactTarget.drinkKind === 'wine'
                      ? 'Pegar Vinho'
                      : 'Pegar Cerveja'
                    : interactTarget.kind === 'activity'
                      ? interactTarget.activity === 'merchant' || interactTarget.activity === 'blacksmith'
                        ? 'Negociar'
                        : interactTarget.activity === 'fishing'
                          ? 'Pescar'
                          : interactTarget.activity === 'mining'
                            ? 'Minerar'
                            : interactTarget.activity === 'fruit'
                              ? 'Colher'
                              : interactTarget.activity === 'campfire'
                                ? 'Cozinhar'
                              : 'Abrir'
                    : interactTarget.kind === 'npc'
                      ? 'Falar'
                      : interactTarget.kind === 'bed'
                        ? 'Deitar'
                        : 'Levantar'
          }
          primaryKey={gamepadStatus.inputMode === 'gamepad' ? gpLabels.actionX : 'Enter'}
          onActivate={runInteractTarget}
          secondaryKey={
            interactTarget.kind === 'stand' &&
            interactTarget.actor.pose === 'sitting' &&
            interactTarget.actor.heldDrink
              ? gamepadStatus.inputMode === 'gamepad'
                ? gpLabels.lb
                : 'G'
              : undefined
          }
          secondaryAction={
            interactTarget.kind === 'stand' &&
            interactTarget.actor.pose === 'sitting' &&
            interactTarget.actor.heldDrink
              ? `Beber (${interactTarget.actor.heldDrink.sipsLeft ?? 1})`
              : undefined
          }
          onSecondaryActivate={
            interactTarget.kind === 'stand' &&
            interactTarget.actor.pose === 'sitting' &&
            interactTarget.actor.heldDrink
              ? () => handleSipHeldDrink(interactTarget.actor)
              : undefined
          }
        />
      )}

      {/* Indicador discreto quando há um controle de videogame conectado */}
      {!inLobby && gamepadStatus.connected && (toolMode !== 'game' || gameHudMode === 'ready') && (
        <div className="fixed left-4 bottom-4 z-[52] flex flex-col items-start gap-2">
          {showGamepadHelp && (
            <div className="w-[min(20rem,calc(100vw-2rem))] max-h-[65dvh] overflow-y-auto rounded-xl border border-[#c4a363]/55 bg-[#10141c]/95 p-3 text-[11px] text-[#e8ddc2] shadow-2xl">
              <div className="mb-2 flex items-center justify-between border-b border-stone-700/70 pb-1.5">
                <span className="font-semibold text-[#f0d58c]">
                  🎮 Controle ({toolMode === 'game' ? 'Modo Game' : 'Tabuleiro / Mapa'})
                </span>
                <button
                  type="button"
                  onClick={() => setShowGamepadHelp(false)}
                  className="text-stone-400 hover:text-stone-200 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              {toolMode === 'game' ? (
                <ul className="space-y-1 text-stone-300">
                  <li><strong className="text-[#f0d58c]">Analógico Esq. / L3:</strong> Andar / Correr (Fortnite)</li>
                  <li><strong className="text-[#f0d58c]">Analógico Dir. / R3:</strong> Câmera / Agachar</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.confirm}:</strong> Pular (ou Confirmar em menus)</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.actionX}:</strong> Interagir / Sentar / Deitar / Falar / Pegar</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.cancel}:</strong> Cambalhota / Levantar / Fechar</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.actionY}:</strong> Sacar / Guardar espada e escudo</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.rt}:</strong> Atacar alvo próximo</li>
                  <li><strong className="text-[#f0d58c]">Magias</strong> · Mire com {gpLabels.lt}, escolha com ← → e segure e solte {gpLabels.rt} para lançar</li>
                  <li><strong className="text-[#f0d58c]">Arco</strong> · Segure {gpLabels.lt} para mirar, puxe e solte {gpLabels.rt} para disparar</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.rb}:</strong> Câmera Ombro ↔ 1ª Pessoa</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.back} / Seta ↓:</strong> Modo Game ↔ Tabuleiro</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.start} / Seta ↑:</strong> Ficha / Inventário</li>
                  <li><strong className="text-[#f0d58c]">Seta ← / Seta →:</strong> Rolar d20 / Painel HUD</li>
                </ul>
              ) : (
                <ul className="space-y-1 text-stone-300">
                  <li><strong className="text-[#f0d58c]">Analógico Esq.:</strong> Mover personagem no tabuleiro</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.lb} + Analógico Esq.:</strong> Arrastar câmera pelo mapa</li>
                  <li><strong className="text-[#f0d58c]">Analógico Dir.:</strong> Girar / inclinar câmera</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.lt} / {gpLabels.rt}:</strong> Zoom − / Zoom +</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.back} / Seta ↓:</strong> Entrar no Modo Game</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.actionX}:</strong> Interagir com alvo próximo</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.lb} / {gpLabels.rb}:</strong> Trocar personagem</li>
                  <li><strong className="text-[#f0d58c]">{gpLabels.start} / Seta ↑:</strong> Ficha / Inventário</li>
                  <li><strong className="text-[#f0d58c]">Seta ← / Seta →:</strong> Rolar d20 / Painel HUD</li>
                </ul>
              )}
              <div className="mt-2 border-t border-stone-700/70 pt-1.5 text-[10px] text-stone-400">
                Em menus/inventário/ficha: <strong className="text-stone-200">Analógico/Setas</strong> navegam ·{' '}
                <strong className="text-stone-200">{gpLabels.confirm}</strong> clica ·{' '}
                <strong className="text-stone-200">{gpLabels.cancel}</strong> fecha.
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowGamepadHelp((v) => !v)}
            title={gamepadStatus.name}
            className="flex items-center gap-1.5 rounded-full border border-[#c4a363]/55 bg-[#121620]/95 px-3 py-1 text-[11px] font-medium text-[#f0d58c] shadow-lg hover:border-[#f0d58c] cursor-pointer"
          >
            <span>🎮</span>
            <span>{gamepadStatus.inputMode === 'gamepad' ? 'Controle ativo' : 'Controle pronto'}</span>
            <span className="text-[10px] text-stone-400">· botões</span>
          </button>
        </div>
      )}

      {!inLobby && <DiceRollToast recentRolls={roomState.recentRolls} />}

      {!inLobby && role === 'gm' && (selectedMiniIds.length > 1 || copiedGroup) && (
        <div className="fixed left-1/2 top-16 z-40 flex -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-full border border-emerald-500/70 bg-[#101620]/95 px-3 py-1.5 text-xs text-stone-100 shadow-xl">
          {selectedMiniIds.length > 1 && (
            <>
              <span className="font-semibold text-emerald-300">
                ✓ {selectedMiniIds.length} selecionados
              </span>
              <span className="hidden sm:inline text-[11px] text-stone-400">
                (WASD mover · Q/E girar grupo)
              </span>
              <button
                type="button"
                onClick={handleCopySelectedGroup}
                title="Copiar grupo selecionado (Ctrl+C)"
                className="rounded-full border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-900/70 cursor-pointer"
              >
                📋 Copiar
              </button>
              <button
                type="button"
                onClick={() => {
                  selectedMiniIds.forEach((id) =>
                    handleUpdateMini(id, { isPropOnly: true, showBase: false, ownerName: '__GM__' })
                  );
                }}
                title="Marcar todos os selecionados como Objeto de Cenário"
                className="rounded-full border border-emerald-500/50 bg-emerald-950/60 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-900/70 cursor-pointer"
              >
                🧱 Objeto
              </button>
              <button
                type="button"
                onClick={() => {
                  selectedMiniIds.forEach((id) =>
                    handleUpdateMini(id, { isPropOnly: false, showBase: true })
                  );
                }}
                title="Marcar todos os selecionados como Personagem"
                className="rounded-full border border-sky-500/50 bg-sky-950/60 px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-900/70 cursor-pointer"
              >
                🧙 Personagem
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm(`Apagar todos os ${selectedMiniIds.length} itens selecionados?`)) return;
                  selectedMiniIds.forEach((id) => handleDeleteMini(id));
                  setSelectedMiniIds([]);
                  setSelectedMiniId(null);
                }}
                className="rounded-full border border-rose-500/60 bg-rose-950/70 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/80 cursor-pointer"
              >
                🗑 Apagar ({selectedMiniIds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedMiniIds([]);
                  setSelectedMiniId(null);
                }}
                className="rounded-full bg-stone-800 px-2 py-0.5 text-[11px] text-stone-300 hover:bg-stone-700 cursor-pointer"
              >
                Limpar
              </button>
            </>
          )}
          {copiedGroup && (
            <button
              type="button"
              onClick={() => handlePasteGroup(hoverInfoRef.current?.x, hoverInfoRef.current?.z)}
              title="Colar grupo copiado no mapa (Ctrl+V)"
              className="rounded-full border border-cyan-500/60 bg-cyan-950/70 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-900/80 cursor-pointer"
            >
              📌 Colar ({copiedGroup.items.length})
            </button>
          )}
        </div>
      )}

      {!inLobby && combatFinishedText && (
        <div className="pointer-events-none fixed inset-x-0 top-[36%] z-[55] flex justify-center">
          <div className="combat-finish-banner w-full py-4 text-center bg-gradient-to-r from-transparent via-black/85 to-transparent border-y border-emerald-400/60">
            <div className="text-[11px] uppercase tracking-[0.35em] text-emerald-300/90">Vitória</div>
            <div className="font-display text-2xl font-bold text-emerald-100 drop-shadow-[0_0_12px_rgba(16,185,129,0.6)]">
              {combatFinishedText}
            </div>
          </div>
        </div>
      )}

      {!inLobby && (
        <CombatOverlay
          roomState={roomState}
          role={role}
          userName={userName}
          cinematicCamera={cinematicCombatCamera}
          onToggleCinematicCamera={() => setCinematicCombatCamera((v) => !v)}
          focusTargetId={combatFocusTargetId}
          onSelectFocusTarget={setCombatFocusTargetId}
          selectedSpell={selectedSpell}
          onSelectSpell={setSelectedSpell}
          onCastSpell={handleCastCombatSpell}
          onStartManualAim={
            toolMode === 'game' ? () => magicControlRef.current?.startAim() : undefined
          }
          onOpenBag={(id) => setCombatBagMiniId(id)}
          onRollInitiative={handleRollInitiative}
          onRollMonstersInitiative={handleRollMonstersInitiative}
          onRollAllInitiative={handleRollAllInitiative}
          onEndCombat={handleEndCombat}
          onNextTurn={handleNextTurn}
          onAimAttack={handleStartAttackAim}
          onQuickAttack={handleQuickCombatAttack}
          onRollHit={handleCombatRollHit}
          onRollDamage={handleCombatRollDamage}
          onCancelAttack={handleCombatCancelAttack}
          onDeathSave={handleCombatDeathSave}
          onAddCombatParticipant={handleAddCombatParticipant}
          onRemoveCombatParticipant={handleRemoveCombatParticipant}
        />
      )}

      {!inLobby && combatBagMiniId && roomState.miniatures[combatBagMiniId] && (() => {
        const bagOwner = roomState.miniatures[combatBagMiniId];
        const bagScene = bagOwner.sceneId || viewSceneId || 'scene-default';
        const ownerIsMonster = Boolean(bagOwner.sheet?.isMonster);
        const sceneAllies = Object.values(roomState.miniatures).filter(
          (m) =>
            m.id !== bagOwner.id &&
            !m.isPropOnly &&
            (m.sceneId || 'scene-default') === bagScene &&
            Boolean(m.sheet?.isMonster) === ownerIsMonster
        );
        return (
          <InventoryModal
            mini={bagOwner}
            allies={sceneAllies}
            initialAllyId={combatFocusTargetId}
            inCombat={Boolean(roomState.combat?.active)}
            onUpdateMini={handleUpdateMini}
            onDropItem={handleDropItemOnGround}
            onClose={() => setCombatBagMiniId(null)}
          />
        );
      })()}

      {!inLobby && toolMode === 'attack' && (
        <div className="fixed left-1/2 top-16 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-rose-500/70 bg-rose-950/90 px-3.5 py-1.5 text-xs font-semibold text-rose-100 shadow-lg">
          <span>
            ⚔️ {pendingAttack ? `Mirando: ${pendingAttack.name}` : 'Modo Ataque'} — clique no inimigo ou direção para disparar
          </span>
          <button
            type="button"
            onClick={() => {
              setPendingAttack(null);
              setToolMode('interact');
            }}
            className="rounded-full bg-rose-800/80 px-2 py-0.5 text-[11px] text-white hover:bg-rose-700 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}

      {!inLobby && role === 'gm' && contextMenu && (
        <BoardContextMenu
          target={contextMenu}
          mini={contextMenu.miniId ? sceneFilteredRoomState.miniatures[contextMenu.miniId] || null : null}
          annotation={
            contextMenu.annotationId
              ? sceneFilteredRoomState.annotations?.[contextMenu.annotationId] || null
              : null
          }
          selectedMini={selectedMiniId ? sceneFilteredRoomState.miniatures[selectedMiniId] || null : null}
          clipboard={clipboardItem}
          onCopyMini={handleCopyMini}
          onCopyAnnotation={handleCopyAnnotation}
          onPasteAt={handlePasteAt}
          onRotateMini={(m) => handleMoveMini(m.id, m.x, m.z, m.rotationY + Math.PI / 4)}
          onSelectMini={(id) => {
            setSelectedMiniId(id);
            setSelectedAnnotationId(null);
          }}
          onOpenSheet={(m) => setSheetMiniId(m.id)}
          onDeleteMini={handleDeleteMini}
          canDeleteMini={role === 'gm'}
          onDeleteAnnotation={handleDeleteAnnotation}
          onClose={() => setContextMenu(null)}
        />
      )}

      {!inLobby &&
        sheetMiniId &&
        roomState.miniatures[sheetMiniId] &&
        !roomState.miniatures[sheetMiniId].isPropOnly && (
          <CharacterSheetModal
            mini={roomState.miniatures[sheetMiniId]}
            role={role}
            userName={userName}
            users={roomState.users}
            inCombat={Boolean(roomState.combat?.active)}
            onSaveSheet={handleSaveSheet}
            onUpdateMini={handleUpdateMini}
            onDropItem={handleDropItemOnGround}
            onRollDice={handleRollDice}
            onStartAttackAim={handleStartAttackAim}
            onClose={() => setSheetMiniId(null)}
          />
        )}

      {inLobby ? (
        <EntryLobby
          initialRoomId={roomId}
          firebaseUser={firebaseUser}
          savedRooms={savedRooms}
          onGoogleSignOut={handleGoogleSignOut}
          onRoleChange={setRole}
          onEnter={handleEnterRoom}
        />
      ) : (
        <TabletopHUD
          onRest={handleRest}
          roomState={sceneFilteredRoomState}
          allMiniatures={roomState.miniatures}
          aiRoomState={sceneFilteredRoomState}
          connected={connected}
          role={role}
          gmLayer={role === 'gm' ? gmLayer : 'all'}
          onSetGmLayer={role === 'gm' ? handleSetGmLayer : undefined}
          showCollisionAreas={role === 'gm' && showCollisionAreas}
          onSetShowCollisionAreas={handleSetShowCollisionAreas}
          onPaintTile={handlePaintTile}
          onApplyAiScenario={handleApplyAiScenario}
          onApplyAiSheet={handleApplyAiSheet}
          onDropItem={handleDropItemOnGround}
          userName={userName}
          userColor={userColor}
          firebaseUser={firebaseUser}
          cloudSyncing={cloudSyncing}
          cloudSavedAt={cloudSavedAt}
          onGoogleSignOut={handleGoogleSignOut}
          onSaveCloud={() => handleSaveCloud(false)}
          onLoadCloud={() => handleLoadCloud(false)}
          toolMode={toolMode}
          sculptBrush={sculptBrush}
          annotationBrush={annotationBrush}
          measureRule={measureRule}
          measureSnap={measureSnap}
          measureShare={measureShare}
          localRuler={localRuler}
          selectedMiniId={selectedMiniId}
          selectedAnnotationId={selectedAnnotationId}
          hoverInfo={hoverInfo}
          muted={muted}
          errorToast={errorToast}
          blockedMovementLog={blockedMovementLog}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          undoLabel={undoStack[undoStack.length - 1]?.label}
          redoLabel={redoStack[redoStack.length - 1]?.label}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSetToolMode={handleSetToolMode}
          onSetSculptBrush={setSculptBrush}
          onSetAnnotationBrush={setAnnotationBrush}
          onSetMeasureRule={handleChangeMeasureRule}
          onSetMeasureSnap={setMeasureSnap}
          onSetMeasureShare={handleToggleMeasureShare}
          onClearRuler={() => handleLocalRulerChange(null, false)}
          onSelectMini={setSelectedMiniId}
          onSelectAnnotation={setSelectedAnnotationId}
          onCreateMini={handleCreateMini}
          onUpdateMini={handleUpdateMini}
          onMoveMini={handleMoveMini}
          onDeleteMini={handleDeleteMini}
          onUpdateAnnotation={handleUpdateAnnotation}
          onDuplicateAnnotation={handleDuplicateAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onChangePreset={handleChangePreset}
          onResizeBoard={handleResizeBoard}
          onFillBoard={handleFillBoard}
          onRollDice={handleRollDice}
          onCameraPreset={(preset) => {
            setFollowCameraMode('none');
            setCameraCommand((prev) => ({ preset, seq: (prev?.seq || 0) + 1 }));
          }}
          followCameraMode={playerPhotoMode ? 'none' : followCameraMode}
          playerPhotoMode={playerPhotoMode}
          onTogglePlayerPhotoMode={() => {
            setPlayerPhotoMode((prev) => {
              const next = !prev;
              if (next) {
                setFollowCameraMode('none');
                setSelectedMiniId(null);
                setSelectedMiniIds([]);
                setToolMode('interact');
              } else {
                setFollowCameraMode('none');
              }
              return next;
            });
          }}
          onCapturePhoto={() => setPhotoCommand({ seq: Date.now() })}
          onChangeFollowCamera={(mode) => {
            setPlayerPhotoMode(false);
            setFollowCameraMode((prev) => {
              const next = toolMode === 'game' ? mode : prev === mode ? 'none' : mode;
              if (role === 'player') {
                savePlayerCameraCookie(next);
              }
              return next;
            });
          }}
          openBagRequest={openBagRequest}
          openHelpRequest={openHelpRequest}
          onOpenGameMenu={() => setShowGameMenu(true)}
          onDockOpenChange={setHudDockOpen}
          onOpenSkills={() => setShowSkillsModal(true)}
          onToggleMute={handleToggleMute}
          npcVoiceOn={npcVoiceOn}
          npcVoiceSupported={npcTts.isSupported}
          onToggleNpcVoice={handleToggleNpcVoice}
          showBalloons={showBalloons}
          onToggleBalloons={handleToggleBalloons}
          onSwitchRole={handleSwitchRole}
          onOpenSheet={(id) => setSheetMiniId(id)}
          onControlMusic={handleControlMusic}
          onStartCombat={handleStartCombat}
          onStartTrainingCombat={handleStartTrainingCombat}
          onRollInitiative={handleRollInitiative}
          onRollMonstersInitiative={handleRollMonstersInitiative}
          onRollAllInitiative={handleRollAllInitiative}
          onNextTurn={handleNextTurn}
          onPrevTurn={handlePrevTurn}
          onSetTurn={handleSetTurn}
          onEndCombat={handleEndCombat}
          savedScenarios={savedScenariosList}
          onSaveCurrentScenario={handleSaveCurrentScenario}
          onLoadScenario={(id) => handleLoadScenarioOrPreset(id, true)}
          onDeleteScenario={handleDeleteScenario}
          onExportScenario={handleExportScenario}
          onImportScenario={handleImportScenario}
          onClearCharacters={handleClearCharacters}
          onClearSceneProps={handleClearSceneProps}
          onResetSceneFromScratch={handleResetSceneFromScratch}
          savedActors={savedActorsList}
          onSaveActorToLibrary={handleSaveActorToLibrary}
          onSpawnActorFromLibrary={handleSpawnActorFromLibrary}
          onDeleteSavedActor={handleDeleteSavedActor}
          onExportActor={handleExportActor}
          onImportActor={handleImportActor}
          activePortalPrompt={visiblePortal}
          portalActionKey={gamepadStatus.inputMode === 'gamepad' ? gpLabels.actionX : 'Enter'}
          onConfirmPortalTeleport={() => {
            if (activePortalPrompt) {
              handleExecutePortalTeleport(activePortalPrompt.portal, activePortalPrompt.miniId);
            }
          }}
          onCancelPortalTeleport={() => setActivePortalPrompt(null)}
          portalPickState={portalPickState}
          onStartPickPortalDestination={handleStartPickPortalDestination}
          onCancelPickPortalDestination={() => {
            if (portalPickState) {
              setViewSceneId(portalPickState.sourceSceneId);
              setPortalPickState(null);
            }
          }}
          scenes={effectiveScenes}
          activeSceneId={viewSceneId}
          onSelectScene={handleSelectScene}
          onChangeEnvironment={handleChangeEnvironment}
          onCreateScene={handleCreateScene}
          onDeleteScene={handleDeleteScene}
          onMoveMiniToScene={handleMoveMiniToScene}
          onGatherAllToScene={handleGatherAllToScene}
        />
      )}

      {/* 🎙️📹 Dock Flutuante de Voz e Vídeo P2P (WebRTC) */}
      {!inLobby && (
        <VoiceVideoDock
          myUserId={myUserId}
          roomState={roomState}
          className={
            roomState.combat?.active && roomState.combat?.phase === 'turns'
              ? '!top-[66px] !bottom-auto !right-4'
              : ''
          }
          onFocusMiniature={(miniId) => {
            const m = roomState.miniatures[miniId];
            if (m) {
              setSelectedMiniId(m.id);
            }
          }}
        />
      )}
      {/* 🚪 Animação de Porta 3D ou Loading com Carrossel durante transição de cenário */}
      <DoorTransitionOverlay
        transition={doorTransition}
        onSkipCarousel={() => {
          doorTimersRef.current.forEach((t) => window.clearTimeout(t));
          doorTimersRef.current = [];
          setDoorTransition(null);
        }}
      />
    </main>
  );
}

const SurvivalHud: FC<{ mini: MiniatureData; compact: boolean }> = ({ mini, compact }) => {
  const hunger = Math.max(0, Math.min(100, mini.survival?.hunger ?? 100));
  const hydration = Math.max(0, Math.min(100, mini.survival?.hydration ?? 100));
  const energy = Math.max(0, Math.min(100, mini.survival?.energy ?? 100));
  const hp = Math.max(0, mini.hp || 0);
  const maxHp = Math.max(1, mini.maxHp || 1);
  const health = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));

  const ring = (
    label: string,
    value: number,
    stroke: string,
    icon: ReactNode
  ) => {
    const low = value <= 20;
    const r = 17;
    const c = 2 * Math.PI * r;
    const offset = c * (1 - value / 100);
    return (
      <div className="dw-ring-item flex flex-col items-center gap-1" data-meter title={`${label}: ${Math.round(value)}%`}>
        <div className="dw-ring-wrap relative grid h-11 w-11 place-items-center rounded-full">
          <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 42 42" fill="none">
            <circle cx="21" cy="21" r={r} stroke="rgba(255,244,220,0.16)" strokeWidth="3" />
            <circle
              cx="21"
              cy="21"
              r={r}
              stroke={low ? '#fb7185' : stroke}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
              style={{ transition: 'stroke-dashoffset 400ms ease' }}
            />
          </svg>
          <span className={`relative z-10 ${low ? 'text-rose-300 animate-pulse' : 'text-[#f6e8c8]'}`}>
            {icon}
          </span>
        </div>
        <span className="dw-ring-val font-mono-tabular text-[10px] font-semibold leading-none">
          {Math.round(value)}
        </span>
      </div>
    );
  };

  return (
    <div
      data-compact={compact}
      className="survival-hud dw-survival-hud pointer-events-none fixed left-4 bottom-20 z-[46] flex flex-col gap-2 select-none"
    >
      {/* Barra fina de vida estilo Dragonwilds */}
      <div className="dw-hp-strip w-44 px-2.5 py-1.5">
        <div data-meter-title className="mb-1 flex items-center justify-between gap-2 text-[10px]">
          <span className="min-w-0 truncate font-display font-semibold uppercase tracking-[0.1em] text-[#f6e6be]">
            {mini.name}
          </span>
          <span className="shrink-0 font-mono-tabular font-semibold text-[#f4e8cd]">
            {hp}/{maxHp}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-black/70 ring-1 ring-[#d9be83]/25">
          <div
            className="h-full transition-[width] duration-400"
            style={{
              width: `${health}%`,
              background: health <= 25
                ? 'linear-gradient(90deg, #9f1239, #fb7185)'
                : 'linear-gradient(90deg, #b9382c, #e56b4e 65%, #f5b971)',
            }}
          />
        </div>
      </div>

      {/* Anéis circulares de sobrevivência estilo Dragonwilds */}
      <div className="flex items-center gap-2">
        {ring(
          'Hidratação',
          hydration,
          '#5cc8f5',
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
          </svg>
        )}
        {ring(
          'Fome',
          hunger,
          '#e9b65c',
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
            <path d="M7 2v20" />
            <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
          </svg>
        )}
        {ring(
          'Energia',
          energy,
          '#8dd39e',
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
          </svg>
        )}
      </div>

      {(hunger <= 20 || energy <= 20 || hydration <= 20) && (
        <div
          data-meter-alert
          className="max-w-48 rounded border border-rose-400/40 bg-[#1c1012]/90 px-2.5 py-1 text-[10px] leading-snug text-rose-200 backdrop-blur-md"
        >
          {hunger <= 20 ? 'Coma algo da mochila. ' : ''}
          {hydration <= 20 ? 'Beba água ou poção. ' : ''}
          {energy <= 20 ? 'Descanse em uma cama.' : ''}
        </div>
      )}
    </div>
  );
};
