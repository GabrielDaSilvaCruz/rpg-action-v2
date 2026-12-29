import React, { useEffect, useRef, useState } from 'react';
import { InteractPrompt } from './InteractPrompt';
import {
  computeStandUpPlacement,
  findNearestBed,
  findNearestSeat,
  type InteractTarget,
} from '../utils/interactTargets';
import { createPortal } from 'react-dom';
import type * as THREE from 'three';
import { User } from 'firebase/auth';
import {
  Backpack,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cloud,
  Copy,
  Crown,
  Database,
  Dices,
  Disc,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  Bookmark,
  DoorOpen,
  Download,
  FolderDown,
  FolderPlus,
  Globe,
  Hammer,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  LogOut,
  Map,
  MapPin,
  MousePointer,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Search,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Square,
  Swords,
  Target,
  Gamepad2,
  Bone,
  Trash2,
  Undo2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
  Bot,
  Megaphone,
  MessageSquare,
  MessageSquareOff,
} from 'lucide-react';
import {
  BlockedMovementLogEntry,
  AnnotationKind,
  AdventureStationKind,
  BaseStyle,
  DiceRollEvent,
  FootprintSize,
  MapAnnotation,
  MapPresetId,
  MeasureRule,
  MiniFinish,
  MiniatureData,
  ModelDimensionsInfo,
  ModelFormat,
  Role,
  RoomScene,
  RoomState,
  SavedActorTemplate,
  SavedScenario,
  SceneEnvironment,
  TerrainKind,
  tileKey,
} from '../types/vtt';
import { buildMapPreset, MAP_PRESET_OPTIONS } from '../utils/mapPresets';
import { DieShapeIcon } from './DieShapeIcon';
import {
  AnnotationBrush,
  CameraPreset,
  FollowCameraMode,
  RulerLineCoords,
  SculptBrush,
} from './TabletopViewport';
import {
  fetchAssetBuffer,
  normalizeAndDimensionModel,
  parseRawModel,
  clearUnusedModelCache,
} from '../engine/modelNormalizer';
import { uploadImageFileAsTazoAsset } from '../engine/tazoTokenBuilder';
import { buildVendorNpcTemplate } from '../utils/vendorDialogues';
import { RigMapperModal } from './RigMapperModal';
import { ModularCustomizerModal } from './ModularCustomizerModal';
import { InventoryModal } from './InventoryModal';
import {
  getDefaultModularConfig,
  getRaceUrl,
  isQuaterniusModularUrl,
} from '../engine/modularCharacter';
import {
  CATALOG_BY_ID,
  CURATED_3D_CATALOG,
  CatalogCategory,
  CatalogHomologationOverride,
  CuratedAssetItem,
  getEffectiveCatalog,
  getEffectiveCatalogItem,
  resetCatalogOverride,
  saveCatalogOverride,
} from '../utils/assetCatalog';
import { MEASURE_RULES, calculateGridDistance } from '../utils/distanceRules';
import { shouldUseHumanoidRig } from '../utils/humanoidRig';
import {
  RPG_MUSIC_PRESETS,
  RpgMusicTrack,
  extractYouTubeVideoId,
} from '../utils/youtubeMusic';
import { YouTubeSyncPlayer } from './YouTubeSyncPlayer';
import { ModelPreview3D } from './ModelPreview3D';
import { AIAssistantDialog } from './AIAssistantDialog';
import { apiUrl } from '../utils/backendUrl';
import { combatMoveLeft } from '../utils/combatTurns';
import {
  HERO_SHEET_TEMPLATES,
  MONSTER_SHEET_TEMPLATES,
  cloneSheet,
  createDefaultSheet,
  resolveMiniSheet,
} from '../utils/sheetTemplates';

interface TabletopHUDProps {
  roomState: RoomState | null;
  allMiniatures?: Record<string, MiniatureData>;
  aiRoomState?: RoomState | null;
  connected: boolean;
  role: Role;
  gmLayer?: 'all' | 'characters' | 'props';
  onSetGmLayer?: (layer: 'all' | 'characters' | 'props') => void;
  userName: string;
  userColor: string;
  firebaseUser: User | null;
  cloudSyncing: boolean;
  cloudSavedAt: number | null;
  onGoogleSignOut: () => void;
  onSaveCloud: () => void;
  onLoadCloud: () => void;
  toolMode: 'interact' | 'select' | 'sculpt' | 'annotate' | 'measure' | 'attack' | 'game';
  sculptBrush: SculptBrush;
  showCollisionAreas: boolean;
  onPaintTile?: (cell: import('../types/vtt').TileCell) => void;
  onApplyAiScenario?: (plan: import('../utils/aiScenario').AiScenarioPlan, mode?: 'replace' | 'new') => void;
  onApplyAiSheet?: (
    patch: import('../utils/aiScenario').AiSheetPatch
  ) => { ok: true; name: string } | { ok: false; error: string };
  onDropItem?: (actor: MiniatureData, item: import('../types/vtt').InventoryItem) => void;
  annotationBrush: AnnotationBrush;
  measureRule: MeasureRule;
  measureSnap: boolean;
  measureShare: boolean;
  localRuler: RulerLineCoords | null;
  selectedMiniId: string | null;
  selectedAnnotationId: string | null;
  hoverInfo: { x: number; z: number; distanceCells: number | null } | null;
  muted: boolean;
  errorToast: string | null;
  blockedMovementLog: BlockedMovementLogEntry[];
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  onUndo: () => void;
  onRedo: () => void;
  onSetToolMode: (mode: 'interact' | 'select' | 'sculpt' | 'annotate' | 'measure' | 'attack' | 'game') => void;
  onSetSculptBrush: (brush: SculptBrush) => void;
  onSetShowCollisionAreas: (show: boolean) => void;
  onSetAnnotationBrush: (brush: AnnotationBrush) => void;
  onSetMeasureRule: (rule: MeasureRule) => void;
  onSetMeasureSnap: (snap: boolean) => void;
  onSetMeasureShare: (share: boolean) => void;
  onClearRuler: () => void;
  onSelectMini: (id: string | null) => void;
  onSelectAnnotation: (id: string | null) => void;
  onCreateMini: (mini: MiniatureData) => void;
  onUpdateMini: (id: string, patch: Partial<MiniatureData>) => void;
  onRest: (target: Extract<InteractTarget, { kind: 'stand' | 'chair' | 'bed' }>) => void;
  onMoveMini: (id: string, x: number, z: number, rotationY?: number) => void;
  onDeleteMini: (id: string) => void;
  onUpdateAnnotation: (id: string, patch: Partial<MapAnnotation>) => void;
  onDuplicateAnnotation?: (annotation: MapAnnotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onChangePreset: (preset: MapPresetId) => void;
  onResizeBoard: (cols: number, rows: number) => void;
  onFillBoard: (terrain: TerrainKind) => void;
  onRollDice: (die: number, modifier?: number, count?: number, label?: string) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  followCameraMode?: FollowCameraMode;
  playerPhotoMode?: boolean;
  onTogglePlayerPhotoMode?: () => void;
  onCapturePhoto?: () => void;
  onChangeFollowCamera?: (mode: FollowCameraMode) => void;
  onToggleMute: () => void;
  npcVoiceOn?: boolean;
  npcVoiceSupported?: boolean;
  onToggleNpcVoice?: () => void;
  showBalloons?: boolean;
  onToggleBalloons?: () => void;
  onSwitchRole: (nextRole: Role) => void;
  onOpenSheet: (miniId: string) => void;
  onControlMusic: (payload: {
    action: 'set_and_play' | 'play' | 'pause' | 'seek' | 'toggle_loop' | 'stop';
    videoId?: string;
    title?: string;
    positionSec?: number;
  }) => void;
  onStartCombat: () => void;
  onStartTrainingCombat?: () => void;
  onRollInitiative: (miniId: string) => void;
  onRollMonstersInitiative?: () => void;
  onRollAllInitiative: () => void;
  onNextTurn: () => void;
  onPrevTurn: () => void;
  onSetTurn: (turnIndex: number) => void;
  onEndCombat: () => void;
  savedScenarios?: SavedScenario[];
  onSaveCurrentScenario?: (name: string, description?: string, overwriteId?: string) => SavedScenario;
  onLoadScenario?: (scenarioIdOrPreset: string) => void;
  onDeleteScenario?: (id: string) => void;
  onExportScenario?: (scenario: SavedScenario) => void;
  onImportScenario?: (file: File) => void;
  onClearCharacters?: () => void;
  onClearSceneProps?: () => void;
  onResetSceneFromScratch?: () => void;
  savedActors?: SavedActorTemplate[];
  onSaveActorToLibrary?: (mini: MiniatureData) => void;
  onSpawnActorFromLibrary?: (actor: SavedActorTemplate) => void;
  onDeleteSavedActor?: (id: string) => void;
  onExportActor?: (actor: SavedActorTemplate) => void;
  onImportActor?: (file: File) => void;
  activePortalPrompt?: {
    portal: MapAnnotation;
    miniId: string;
    miniName: string;
  } | null;
  portalActionKey?: string;
  onConfirmPortalTeleport?: () => void;
  onCancelPortalTeleport?: () => void;
  portalPickState?: {
    sourceSceneId: string;
    annotationId: string | null;
    targetSceneId: string;
    portalLabel: string;
  } | null;
  onStartPickPortalDestination?: (
    targetSceneId: string,
    annotationId: string | null,
    portalLabel: string
  ) => void;
  onCancelPickPortalDestination?: () => void;
  scenes?: Record<string, RoomScene>;
  activeSceneId?: string;
  onSelectScene?: (sceneId: string) => void;
  onChangeEnvironment?: (env: SceneEnvironment) => void;
  onCreateScene?: (scene: RoomScene) => void;
  onDeleteScene?: (sceneId: string) => void;
  onMoveMiniToScene?: (miniId: string, sceneId: string, targetX?: number, targetZ?: number) => void;
  onGatherAllToScene?: (sceneId: string) => void;
}

interface GoogleDriveAssetItem {
  id: string;
  name: string;
  mimeType: string;
  size: number | null;
  path: string;
  url: string;
  anchorsFileId?: string;
  rigFileId?: string;
}

const CHARACTER_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1TnSmdAVE1As-2vt0EhdfptsGWViDxFSA?usp=drive_link';

function formatAssetSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'tamanho desconhecido';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

const TERRAINS: {
  id: TerrainKind;
  label: string;
  swatch: string;
  desc: string;
  previewBg: string;
}[] = [
  {
    id: 'stone',
    label: 'Pedra',
    swatch: '#525866',
    desc: 'Lajes de masmorra talhadas com rachaduras e relevo',
    previewBg: 'linear-gradient(135deg, #5d6474 0%, #3d4350 55%, #2a2f3a 100%)',
  },
  {
    id: 'cobble',
    label: 'Paralelepípedo',
    swatch: '#7b756d',
    desc: 'Blocos rústicos de pedra medieval com rejunte e musgo',
    previewBg: 'linear-gradient(135deg, #8b8276 0%, #6d6b68 50%, #4b4742 100%)',
  },
  {
    id: 'wood',
    label: 'Madeira',
    swatch: '#7c5334',
    desc: 'Tábuas envelhecidas de carvalho com veios, nós e pregos',
    previewBg: 'linear-gradient(180deg, #8b5d3a 0%, #6c4427 48%, #472a16 100%)',
  },
  {
    id: 'grass',
    label: 'Grama',
    swatch: '#5d7b32',
    desc: 'Relva natural de campo com trechos secos e folhas densas',
    previewBg: 'linear-gradient(135deg, #74913b 0%, #5b722f 52%, #8e7e44 100%)',
  },
  {
    id: 'water',
    label: 'Água',
    swatch: '#166596',
    desc: 'Ondas profundas animadas com brilho e transparência',
    previewBg: 'linear-gradient(135deg, #1d7db3 0%, #104e78 55%, #0a3352 100%)',
  },
  {
    id: 'lava',
    label: 'Lava',
    swatch: '#ea580c',
    desc: 'Crosta vulcânica negra cortada por veios incandescentes',
    previewBg: 'radial-gradient(circle at 35% 45%, #fde047 0%, #f97316 32%, #9a3412 62%, #1c1210 100%)',
  },
  {
    id: 'snow',
    label: 'Neve',
    swatch: '#dbeafe',
    desc: 'Neve fofa de inverno com ondas de vento e brilho gelado',
    previewBg: 'linear-gradient(135deg, #f8fafc 0%, #dbeafe 55%, #93c5fd 100%)',
  },
  {
    id: 'sand',
    label: 'Areia / Terra',
    swatch: '#c29b67',
    desc: 'Areia de deserto ou estrada de terra batida com ondulações',
    previewBg: 'linear-gradient(135deg, #d8b27c 0%, #b58d58 55%, #8c6a3e 100%)',
  },
];

const SCENE_ENVIRONMENTS: { id: SceneEnvironment; label: string; title: string; description: string }[] = [
  { id: 'starry', label: '🌌 Estrelado', title: 'Noite Estrelada', description: 'Lua, estrelas distantes e nuvens em movimento.' },
  { id: 'sunny', label: '☀️ Ensolarado', title: 'Ensolarado', description: 'Céu azul claro com nuvens iluminadas.' },
  { id: 'sunset', label: '🌅 Pôr do Sol', title: 'Pôr do Sol', description: 'Entardecer dourado e atmosfera quente.' },
  { id: 'sinister', label: '🕯️ Sinistro', title: 'Sinistro', description: 'Céu rubro e iluminação ameaçadora.' },
  { id: 'fog', label: '🌫️ Névoa', title: 'Névoa Densa', description: 'Visibilidade curta e clima no estilo Silent Hill.' },
  { id: 'snow', label: '❄️ Neve', title: 'Nevasca', description: 'Inverno encoberto, frio e neve forte.' },
  { id: 'volcano', label: '🌋 Vulcão', title: 'Vulcão em Erupção', description: 'Vulcão ativo no horizonte com pluma de fogo, cinzas e brasas incandescentes.' },
  { id: 'hurricane', label: '🌀 Furacão', title: 'Olho do Furacão', description: 'Muralha giratória de tempestade com ventos fortíssimos passando em volta.' },
  { id: 'interior-wood', label: '🏠 Casa / Taverna', title: 'Casa / Taverna', description: 'Interior modular com blocos de madeira.' },
  { id: 'interior-mansion', label: '🖼️ Mansão', title: 'Mansão', description: 'Interior escuro com materiais nobres.' },
  { id: 'interior-castle', label: '🏰 Castelo', title: 'Castelo', description: 'Interior medieval construído em pedra.' },
];

const FOOTPRINTS: { value: FootprintSize; label: string }[] = [
  { value: 0.5, label: '0.5x' },
  { value: 1, label: '1x1' },
  { value: 2, label: '2x2' },
  { value: 3, label: '3x3' },
  { value: 4, label: '4x4' },
];

const COLLISION_SIZES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4];

const BASE_STYLES: { id: BaseStyle; label: string }[] = [
  { id: 'rune', label: 'Base Runica' },
  { id: 'cobble', label: 'Base Pedra' },
  { id: 'moss', label: 'Base Musgo' },
  { id: 'magma', label: 'Base Magma' },
  { id: 'royal', label: 'Base Real' },
];

const FINISHES: { id: MiniFinish; label: string }[] = [
  { id: 'stone', label: 'Pedra de Xadrez' },
  { id: 'resin', label: 'Resina 3D' },
  { id: 'bronze', label: 'Bronze' },
  { id: 'gold', label: 'Ouro' },
  { id: 'arcane', label: 'Arcano' },
  { id: 'original', label: 'Manter Textura Original' },
];

const MINI_COLORS = ['#d97706', '#0ea5e9', '#10b981', '#ef4444', '#a855f7', '#a8a29e'];

const ANNOTATION_KINDS: { id: AnnotationKind; label: string }[] = [
  { id: 'marker', label: 'Marcador Texto' },
  { id: 'portal', label: '🚪 Área de Transferência / Portal' },
  { id: 'circle', label: 'Circulo' },
  { id: 'square', label: 'Quadrado' },
  { id: 'cone', label: 'Cone 60°' },
  { id: 'line', label: 'Linha' },
];

const ANNOTATION_COLORS = ['#f59e0b', '#ef4444', '#a855f7', '#0ea5e9', '#10b981', '#f8fafc'];

const QUICK_ANNOTATION_TAGS = ['Tesouro', 'Armadilha', 'Perigo', 'Segredo', 'Zona Magica'];

const EXTERNAL_REPOS = [
  {
    title: 'MakerWorld · Colecao TTRPG (Baixar .STL)',
    desc: 'Baixe os .STL da colecao e envie no botao "Enviar .STL" — o sistema dimensiona e aplica Pedra de Xadrez automaticamente',
    url: 'https://makerworld.com/pt/collections/25327872-ttrpg',
  },
  {
    title: 'GitHub · triangletodd/dnd_models',
    desc: 'Repositorio comunitario com herois e monstros D&D esculpidos em .STL',
    url: 'https://github.com/triangletodd/dnd_models',
  },
  {
    title: 'GitHub · ToxSam/open-source-3D-assets',
    desc: 'Acervo CC0 com centenas de props medievais e arquitetura .GLB',
    url: 'https://github.com/ToxSam/open-source-3D-assets',
  },
  {
    title: 'mz4250 · Colecao Completa D&D',
    desc: 'Milhares de miniaturas gratuitas de todos os monstros e herois de D&D 5e',
    url: 'https://mz4250.com/',
  },
];

const formatShortId = (id: string): string =>
  `#${id.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase()}`;

const QUICK_ACTIVITY_STATIONS: Array<{
  assetId: string;
  kind: AdventureStationKind;
  name: string;
  label: string;
  emoji: string;
}> = [
  { assetId: 'q-tavern-stall', kind: 'merchant', name: 'Mercado + Mercador', label: 'Loja', emoji: '🛒' },
  { assetId: 'q-home-anvil', kind: 'blacksmith', name: 'Forja + Ferreiro', label: 'Forja', emoji: '⚒️' },
  { assetId: 'quaternius-elf-ranger', kind: 'fishing', name: 'Pescador de Arne', label: 'Pesca', emoji: '🎣' },
  { assetId: 'q-nature-rock-2', kind: 'mining', name: 'Veio de Minério', label: 'Mineração', emoji: '⛏️' },
  { assetId: 'q-nature-bush', kind: 'fruit', name: 'Pomar Silvestre', label: 'Frutas', emoji: '🍎' },
  { assetId: 'proc-brazier', kind: 'campfire', name: 'Fogueira', label: 'Fogueira', emoji: '🔥' },
];

export const TabletopHUD: React.FC<TabletopHUDProps> = ({
  roomState,
  allMiniatures,
  aiRoomState,
  connected,
  role,
  gmLayer = 'all',
  onSetGmLayer,
  userName,
  userColor,
  firebaseUser,
  cloudSyncing,
  cloudSavedAt,
  onGoogleSignOut,
  onSaveCloud,
  onLoadCloud,
  toolMode,
  sculptBrush,
  showCollisionAreas,
  onPaintTile,
  onApplyAiScenario,
  onApplyAiSheet,
  onDropItem,
  annotationBrush,
  measureRule,
  measureSnap,
  measureShare,
  localRuler,
  selectedMiniId,
  selectedAnnotationId,
  hoverInfo,
  muted,
  errorToast,
  blockedMovementLog,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onSetToolMode,
  onSetSculptBrush,
  onSetShowCollisionAreas,
  onSetAnnotationBrush,
  onSetMeasureRule,
  onSetMeasureSnap,
  onSetMeasureShare,
  onClearRuler,
  onSelectMini,
  onSelectAnnotation,
  onCreateMini,
  onUpdateMini,
  onRest,
  onMoveMini,
  onDeleteMini,
  onUpdateAnnotation,
  onDuplicateAnnotation,
  onDeleteAnnotation,
  onChangePreset,
  onResizeBoard,
  onFillBoard,
  onRollDice,
  onCameraPreset,
  followCameraMode = 'none',
  playerPhotoMode = false,
  onTogglePlayerPhotoMode,
  onCapturePhoto,
  onChangeFollowCamera,
  onToggleMute,
  npcVoiceOn,
  npcVoiceSupported,
  onToggleNpcVoice,
  showBalloons,
  onToggleBalloons,
  onSwitchRole,
  onOpenSheet,
  onControlMusic,
  onStartCombat,
  onStartTrainingCombat,
  onRollInitiative,
  onRollMonstersInitiative,
  onRollAllInitiative,
  onNextTurn,
  onPrevTurn,
  onSetTurn,
  onEndCombat,
  savedScenarios = [],
  onSaveCurrentScenario,
  onLoadScenario,
  onDeleteScenario,
  onExportScenario,
  onImportScenario,
  onClearCharacters,
  onClearSceneProps,
  onResetSceneFromScratch,
  savedActors = [],
  onSaveActorToLibrary,
  onSpawnActorFromLibrary,
  onDeleteSavedActor,
  onExportActor,
  onImportActor,
  activePortalPrompt,
  portalActionKey,
  onConfirmPortalTeleport,
  onCancelPortalTeleport,
  portalPickState = null,
  onStartPickPortalDestination,
  onCancelPickPortalDestination,
  scenes,
  activeSceneId,
  onSelectScene,
  onChangeEnvironment,
  onCreateScene,
  onDeleteScene,
  onMoveMiniToScene,
  onGatherAllToScene,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const topBarRef = useRef<HTMLDivElement | null>(null);
  const bottomDockRef = useRef<HTMLDivElement | null>(null);
  const quickActivityBtnRef = useRef<HTMLButtonElement | null>(null);
  const [quickActivityPos, setQuickActivityPos] = useState<{ left: number; bottom: number } | null>(null);
  const prevToolModeRef = useRef(toolMode);
  const inActiveCombatTurns = Boolean(
    roomState?.combat?.active && roomState?.combat?.phase === 'turns'
  );
  useEffect(() => {
    if (inActiveCombatTurns) {
      setDockCollapsed(true);
    }
  }, [inActiveCombatTurns]);
  useEffect(() => {
    if (toolMode === 'game' && prevToolModeRef.current !== 'game') {
      setDockCollapsed(true);
    }
    prevToolModeRef.current = toolMode;
  }, [toolMode]);
  const [showAddMapModal, setShowAddMapModal] = useState(false);
  const [showMapSelectorModal, setShowMapSelectorModal] = useState(false);
  const [showEnvironmentModal, setShowEnvironmentModal] = useState(false);
  const [showTerrainModal, setShowTerrainModal] = useState(false);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [quickActivityOpen, setQuickActivityOpen] = useState(false);

  // Publica altura real do topo e do painel inferior para alinhar SurvivalHud,
  // botão de interação, mira e VoiceVideoDock sem sobreposições em qualquer tela.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const syncMetrics = () => {
      const topRect = topBarRef.current?.getBoundingClientRect();
      const dockRect = bottomDockRef.current?.getBoundingClientRect();
      if (topRect) {
        root.style.setProperty('--hud-top-height', `${Math.ceil(topRect.bottom)}px`);
      }
      if (dockRect) {
        const dockHeight = Math.max(0, Math.ceil(window.innerHeight - dockRect.top));
        root.style.setProperty('--hud-dock-height', `${dockHeight}px`);
      }
      root.dataset.hudDockOpen = dockCollapsed ? 'false' : 'true';
    };
    syncMetrics();
    const rafId = window.requestAnimationFrame(syncMetrics);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncMetrics) : null;
    if (ro) {
      if (topBarRef.current) ro.observe(topBarRef.current);
      if (bottomDockRef.current) ro.observe(bottomDockRef.current);
    }
    window.addEventListener('resize', syncMetrics);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', syncMetrics);
      root.style.removeProperty('--hud-top-height');
      root.style.removeProperty('--hud-dock-height');
      delete root.dataset.hudDockOpen;
    };
  }, [dockCollapsed, role, toolMode, gmTab]);

  // Posiciona o menu "Locais" em portal acima do botão (evita recorte do overflow do dock).
  useEffect(() => {
    if (!quickActivityOpen) {
      setQuickActivityPos(null);
      return;
    }
    const updatePos = () => {
      const rect = quickActivityBtnRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuWidth = 224;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.left));
      const bottom = Math.max(8, window.innerHeight - rect.top + 8);
      setQuickActivityPos({ left, bottom });
    };
    updatePos();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickActivityOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (quickActivityBtnRef.current?.contains(target)) return;
      if ((target as HTMLElement | null)?.closest?.('[data-quick-activity-menu="true"]')) return;
      setQuickActivityOpen(false);
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [quickActivityOpen, dockCollapsed]);
  const [showSceneObjectsModal, setShowSceneObjectsModal] = useState(false);
  const [showMusicLibraryModal, setShowMusicLibraryModal] = useState(false);
  const [showAdjustSizeModal, setShowAdjustSizeModal] = useState(false);
  const [showAdjustAppearanceModal, setShowAdjustAppearanceModal] = useState(false);
  const [showAnnotationPickerModal, setShowAnnotationPickerModal] = useState(false);
  const [showAnnotationListModal, setShowAnnotationListModal] = useState(false);
  const [catalogMode, setCatalogMode] = useState<'table' | 'player-character'>('table');
  const [newMapName, setNewMapName] = useState('');
  const [newMapTemplate, setNewMapTemplate] = useState<string>('blank');
  const [boardCols, setBoardCols] = useState(String(roomState?.cols || 16));
  const [boardRows, setBoardRows] = useState(String(roomState?.rows || 16));
  const [gmTab, setGmTab] = useState<'map' | 'minis' | 'scale' | 'annotations' | 'music' | 'players'>('map');
  const [assetSourceView, setAssetSourceView] = useState<'catalog' | 'import'>('import');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'scenery' | CatalogCategory>('all');
  const charCount = Object.values(roomState?.miniatures || {}).filter((m) => !m.isPropOnly).length;
  const propCount = Object.values(roomState?.miniatures || {}).filter((m) => !!m.isPropOnly).length;
  const [previewCatalogId, setPreviewCatalogId] = useState<string>(CURATED_3D_CATALOG[0]?.id || '');
  const [previewFinish, setPreviewFinish] = useState<MiniFinish>(CURATED_3D_CATALOG[0]?.finish || 'original');
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [showHomologationEditor, setShowHomologationEditor] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [dicePaletteOpen, setDicePaletteOpen] = useState(false);

  // Esc fecha o aviso de porta (substitui o antigo botão ✕).
  useEffect(() => {
    if (!activePortalPrompt || !onCancelPortalTeleport) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancelPortalTeleport();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePortalPrompt, onCancelPortalTeleport]);

  useEffect(() => {
    setBoardCols(String(roomState?.cols || 16));
    setBoardRows(String(roomState?.rows || 16));
  }, [roomState?.cols, roomState?.rows]);

  useEffect(() => {
    const refreshCatalog = () => setCatalogRevision((value) => value + 1);
    window.addEventListener('rpg-catalog-updated', refreshCatalog);
    window.addEventListener('storage', refreshCatalog);
    return () => {
      window.removeEventListener('rpg-catalog-updated', refreshCatalog);
      window.removeEventListener('storage', refreshCatalog);
    };
  }, []);

  useEffect(() => {
    if (!showCatalogModal && !showSceneObjectsModal && !showMusicLibraryModal) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setShowCatalogModal(false);
      setShowSceneObjectsModal(false);
      setShowMusicLibraryModal(false);
    };
    window.addEventListener('keydown', closeOnEscape, true);
    return () => window.removeEventListener('keydown', closeOnEscape, true);
  }, [showCatalogModal, showSceneObjectsModal, showMusicLibraryModal]);
  const [diceModifier, setDiceModifier] = useState<number>(0);
  const [showDiceLog, setShowDiceLog] = useState(false);
  const [showAIAssistant, setShowAIAssistant] = useState(false);
  const [rigMapperMiniId, setRigMapperMiniId] = useState<string | null>(null);
  const [modularCustomizerMiniId, setModularCustomizerMiniId] = useState<string | null>(null);
  const [inventoryMiniId, setInventoryMiniId] = useState<string | null>(null);
  const [customCreateMode, setCustomCreateMode] = useState<'gm' | 'player' | null>(null);
  const [playerCustomModular, setPlayerCustomModular] = useState<import('../types/vtt').ModularEquipmentConfig | null>(null);

  // Modais de Cenários e Biblioteca Pessoal
  const [showSaveScenarioModal, setShowSaveScenarioModal] = useState(false);
  const [newScenarioName, setNewScenarioName] = useState('');
  const [newScenarioDesc, setNewScenarioDesc] = useState('');
  const [overwriteScenarioId, setOverwriteScenarioId] = useState('');
  const [showScenarioManagerModal, setShowScenarioManagerModal] = useState(false);
  const [showQuickHelpModal, setShowQuickHelpModal] = useState(false);
  const [shortcutsCollapsed, setShortcutsCollapsed] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [sheetSearch, setSheetSearch] = useState('');
  const [scenarioSearch, setScenarioSearch] = useState('');
  const scenarioImportInputRef = useRef<HTMLInputElement | null>(null);
  const actorImportInputRef = useRef<HTMLInputElement | null>(null);
  const [libraryToast, setLibraryToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setLibraryToast(msg);
    setTimeout(() => setLibraryToast(null), 3000);
  };

  // Monster & Hero-for-Player sheet creator state (GM)
  const [newMonsterTplId, setNewMonsterTplId] = useState<string>(MONSTER_SHEET_TEMPLATES[0].id);
  const [newMonsterAssetId, setNewMonsterAssetId] = useState<string>(
    MONSTER_SHEET_TEMPLATES[0].catalogAssetId || 'goblin-shaman'
  );
  const [newMonsterFinish, setNewMonsterFinish] = useState<MiniFinish>('stone');
  const [newMonsterName, setNewMonsterName] = useState('');
  const [newMonsterTazoFile, setNewMonsterTazoFile] = useState<File | null>(null);
  const [newMonsterTazoPreview, setNewMonsterTazoPreview] = useState<string | null>(null);
  const [creatingMonsterTazo, setCreatingMonsterTazo] = useState(false);
  const monsterTazoInputRef = useRef<HTMLInputElement | null>(null);

  const [gmHeroTplId, setGmHeroTplId] = useState<string>(HERO_SHEET_TEMPLATES[0].id);
  const [gmHeroOwner, setGmHeroOwner] = useState<string>('');
  const [gmHeroName, setGmHeroName] = useState<string>('');
  const [gmHeroTazoFile, setGmHeroTazoFile] = useState<File | null>(null);
  const [creatingGmHeroTazo, setCreatingGmHeroTazo] = useState(false);
  const gmHeroTazoInputRef = useRef<HTMLInputElement | null>(null);

  // Player 1-Character Self-Creator state (supports 3D mini OR circular Tazo image)
  const [showPlayerCreator, setShowPlayerCreator] = useState(false);
  const [playerTokenMode, setPlayerTokenMode] = useState<'3d' | 'tazo'>('3d');
  const [playerCharName, setPlayerCharName] = useState('');
  const [playerHeroTplId, setPlayerHeroTplId] = useState<string>(HERO_SHEET_TEMPLATES[0].id);
  const [playerHeroAssetId, setPlayerHeroAssetId] = useState<string>(
    CURATED_3D_CATALOG[0]?.id || 'quaternius-knight'
  );
  const [playerHeroColor, setPlayerHeroColor] = useState<string>(userColor || '#0ea5e9');
  const [playerCustomFile, setPlayerCustomFile] = useState<File | null>(null);
  const [playerTazoFile, setPlayerTazoFile] = useState<File | null>(null);
  const [playerTazoUrl, setPlayerTazoUrl] = useState('');
  const [playerTazoPreview, setPlayerTazoPreview] = useState<string | null>(null);
  const [playerCreating, setPlayerCreating] = useState(false);
  const [playerCreateError, setPlayerCreateError] = useState<string | null>(null);
  const playerFileInputRef = useRef<HTMLInputElement | null>(null);
  const playerImageInputRef = useRef<HTMLInputElement | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  // YouTube Music DJ state (GM)
  const [ytUrlInput, setYtUrlInput] = useState('');
  const [ytTitleInput, setYtTitleInput] = useState('');
  const [customTracks, setCustomTracks] = useState<RpgMusicTrack[]>([]);
  const [loadingYtInfo, setLoadingYtInfo] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);

  // Remote URL importer state
  const [remoteUrl, setRemoteUrl] = useState('');
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [driveAssets, setDriveAssets] = useState<GoogleDriveAssetItem[]>([]);
  const [driveAssetCache, setDriveAssetCache] = useState<
    Record<string, { assetId: string; name: string; format: ModelFormat }>
  >({});
  const [loadingDriveAssetId, setLoadingDriveAssetId] = useState<string | null>(null);
  const [refreshingDriveCatalog, setRefreshingDriveCatalog] = useState(false);

  // 3D Model & Image Tazo Import State (.stl, .obj, .glb, .gltf, .png, .jpg, .webp)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [importDraft, setImportDraft] = useState<{
    file?: File;
    preUploadedAssetId?: string;
    previewUrl?: string;
    fileName: string;
    format: ModelFormat;
    name: string;
    aiDescription: string;
    footprint: FootprintSize;
    scaleMultiplier: number;
    fixZUp: boolean;
    modelRotX: number;
    modelRotY: number;
    modelRotZ: number;
    showBase: boolean;
    baseStyle: BaseStyle;
    finish: MiniFinish;
    color: string;
    ownerName: string;
    isPropOnly: boolean;
    collision: boolean;
    collisionWidth: number;
    collisionDepth: number;
    autoRig?: boolean;
    rigConfig?: MiniatureData['rigConfig'];
    dimInfo: ModelDimensionsInfo | null;
    rawObject: unknown;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const selectedMini = selectedMiniId ? roomState?.miniatures[selectedMiniId] || null : null;
  const selectedSceneId = selectedMini?.sceneId || activeSceneId || 'scene-default';
  // Só calcula cadeira/cama próxima quando o painel inferior está aberto (evita varrer o mapa durante corrida no Modo Game)
  const nearestSeatForSelected =
    !dockCollapsed && selectedMini && !selectedMini.isPropOnly && roomState
      ? findNearestSeat(roomState.miniatures, selectedMini, selectedSceneId, 2.1)
      : null;
  const nearestBedForSelected =
    !dockCollapsed && selectedMini && !selectedMini.isPropOnly && roomState
      ? findNearestBed(roomState.miniatures, selectedMini, selectedSceneId, 2.3)
      : null;

  const playSelectedEmote = (kind: 'roll' | 'dance') => {
    if (!selectedMini || !roomState) return;
    const exit = computeStandUpPlacement(roomState, selectedMini);
    if (exit.pose === 'lying') return showToast('Libere uma lateral da cama para levantar.');
    onUpdateMini(selectedMini.id, { ...exit, actionAnim: { kind, seq: Date.now() } });
  };

  const drinkWithSelectedMini = () => {
    if (!selectedMini) return;
    const drink = selectedMini.heldDrink || {
      kind: 'beer' as const,
      name: 'Caneca de Cerveja',
      modelUrl: '/models/quaternius/props/mug.glb',
      healHp: 12,
      sipsLeft: 3,
    };
    onUpdateMini(selectedMini.id, {
      weaponsDrawn: false,
      heldDrink: drink,
      actionAnim: { kind: 'consume', seq: Date.now(), drinkUrl: drink.modelUrl },
    });
  };

  const handleToggleSelectedPose = (pose: 'sitting' | 'crouching' | 'lying') => {
    if (!selectedMini || !roomState) return;
    if (selectedMini.pose === 'lying' || selectedMini.pose === 'sitting') {
      onRest({ kind: 'stand', actor: selectedMini });
      return;
    }
    if (pose === 'crouching') {
      onUpdateMini(selectedMini.id, {
        pose: selectedMini.pose === 'crouching' ? 'standing' : 'crouching',
        restingOnId: null, restingSlot: null,
      });
    } else if (pose === 'sitting') {
      if (!nearestSeatForSelected) return showToast('Aproxime-se de uma cadeira, banco ou banqueta para sentar.');
      onRest({ kind: 'chair', actor: selectedMini, ...nearestSeatForSelected });
    } else {
      if (!nearestBedForSelected) return showToast('Aproxime-se de uma cama para deitar.');
      onRest({ kind: 'bed', actor: selectedMini, ...nearestBedForSelected });
    }
  };
  const selectedAnnotation = selectedAnnotationId
    ? roomState?.annotations?.[selectedAnnotationId] ||
      Object.values(roomState?.annotations || {}).find((a) => a.id === selectedAnnotationId) ||
      null
    : null;

  useEffect(() => {
    if (role === 'gm' && selectedMini && gmTab === 'map' && toolMode === 'interact') {
      setGmTab('scale');
    }
  }, [selectedMiniId]);

  useEffect(() => {
    if (role === 'gm' && selectedAnnotation) {
      setGmTab('annotations');
    }
  }, [selectedAnnotationId]);

  const refreshDriveCatalog = async (force = false) => {
    if (refreshingDriveCatalog) return;
    setRefreshingDriveCatalog(true);
    try {
      const res = await fetch(apiUrl('/api/assets/drive-folder'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: CHARACTER_DRIVE_FOLDER_URL, refresh: force }),
      });
      const data = (await res.json().catch(() => ({}))) as { items?: GoogleDriveAssetItem[] };
      if (res.ok && Array.isArray(data.items) && data.items.length > 0) {
        setDriveAssets(data.items);
        if (force) {
          showToast(`Catálogo do Google Drive atualizado (${data.items.length} modelos).`);
        }
      }
    } catch {
      if (force) showToast('Falha ao atualizar lista do Google Drive.');
    } finally {
      setRefreshingDriveCatalog(false);
    }
  };

  // Catálogo 3D exibe exclusivamente os novos personagens modulares Quaternius.

  useEffect(() => {
    if (!showCatalogModal || !previewCatalogId.startsWith('gdrive:')) return;
    const driveId = previewCatalogId.slice(7);
    if (driveAssetCache[driveId] || loadingDriveAssetId) return;
    const item = driveAssets.find((d) => d.id === driveId);
    if (!item) return;
    let cancelled = false;
    setLoadingDriveAssetId(driveId);
    downloadDriveAssetToStorage(item)
      .catch(() => {
        // Usuario pode tentar novamente pelo botao se falhar
      })
      .finally(() => {
        if (!cancelled) setLoadingDriveAssetId((cur) => (cur === driveId ? null : cur));
      });
    return () => {
      cancelled = true;
    };
  }, [showCatalogModal, previewCatalogId, driveAssets]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'i' || e.key === 'I') {
        const activeId =
          selectedMiniId ||
          (role === 'player'
            ? Object.values(roomState?.miniatures || {}).find(
                (m) => !m.isPropOnly && m.ownerName === userName
              )?.id
            : null);
        if (activeId && roomState?.miniatures[activeId] && !roomState.miniatures[activeId].isPropOnly) {
          e.preventDefault();
          setInventoryMiniId((prev) => (prev === activeId ? null : activeId));
        }
      } else if (e.key === 'r' || e.key === 'R') {
        const activeId =
          selectedMiniId ||
          (role === 'player'
            ? Object.values(roomState?.miniatures || {}).find(
                (m) => !m.isPropOnly && m.ownerName === userName
              )?.id
            : null);
        const target = activeId ? roomState?.miniatures[activeId] : null;
        if (target && !target.isPropOnly && !target.dead && !target.activityPose &&
            target.pose !== 'lying' && target.pose !== 'sitting' && isQuaterniusModularUrl(target.remoteUrl || target.assetId)) {
          e.preventDefault();
          const nextDrawn = !target.weaponsDrawn;
          onUpdateMini(target.id, {
            weaponsDrawn: nextDrawn,
            actionAnim: { kind: 'sheath', seq: Date.now() },
          });
          showToast(nextDrawn ? '⚔️ Armas sacadas nas mãos!' : '🎒 Armas guardadas nas costas!');
        }
      } else if (e.key === 'm' || e.key === 'M') {
        onSetToolMode(toolMode === 'measure' ? 'interact' : 'measure');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toolMode, onSetToolMode, selectedMiniId, roomState?.miniatures, role, userName, onUpdateMini]);

  const copyInviteLink = () => {
    const url = new URL(window.location.href);
    if (roomState?.roomId) url.searchParams.set('room', roomState.roomId);
    navigator.clipboard.writeText(url.toString()).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const clearImportDraft = () => {
    setImportDraft((prev) => {
      if (prev?.previewUrl && prev.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
  };

  const stageParsedModel = async (
    buffer: ArrayBuffer,
    fileName: string,
    format: ModelFormat,
    file?: File,
    preUploadedAssetId?: string,
    rigHint?: { autoRig?: boolean; rigConfig?: MiniatureData['rigConfig'] }
  ) => {
    if (format === 'image') {
      const previewUrl = file
        ? URL.createObjectURL(file)
        : preUploadedAssetId
        ? apiUrl(`/api/assets/${encodeURIComponent(preUploadedAssetId)}`)
        : undefined;
      setImportDraft((prev) => {
        if (prev?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl);
        return {
          file,
          preUploadedAssetId,
          previewUrl,
          fileName,
          format: 'image',
          name: fileName.replace(/\.[^.]+$/, '').slice(0, 40) || 'Tazo',
          aiDescription: '',
          footprint: 1,
          scaleMultiplier: 1,
          fixZUp: false,
          modelRotX: 0,
          modelRotY: 0,
          modelRotZ: 0,
          showBase: false,
          baseStyle: 'rune',
          finish: 'original',
          color: '#d97706',
          ownerName: '',
          isPropOnly: false,
          collision: true,
          collisionWidth: 1,
          collisionDepth: 1,
          dimInfo: null,
          rawObject: null,
        };
      });
      return;
    }

    const defaultZUp = format === 'stl';
    const rawObj = await parseRawModel(format, buffer);
    let hasEmbeddedTexture = format === 'glb' || format === 'gltf';
    if (!hasEmbeddedTexture) {
      rawObj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (mesh.geometry?.attributes?.color) {
          hasEmbeddedTexture = true;
          return;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'map' in m && (m as THREE.MeshStandardMaterial).map) {
            hasEmbeddedTexture = true;
            return;
          }
        }
      });
    }
    const defaultFinish: MiniFinish = hasEmbeddedTexture ? 'original' : 'stone';
    const { info } = normalizeAndDimensionModel(rawObj, {
      footprint: 1,
      scaleMultiplier: 1,
      fixZUp: defaultZUp,
      showBase: true,
      finish: defaultFinish,
      color: '#d97706',
      isPropOnly: false,
    });

    setImportDraft((prev) => {
      if (prev?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(prev.previewUrl);
      return {
        file,
        preUploadedAssetId,
        fileName,
        format,
        name: fileName.replace(/\.[^.]+$/, '').slice(0, 40),
        aiDescription: '',
        footprint: 1,
        scaleMultiplier: 1,
        fixZUp: defaultZUp,
        modelRotX: 0,
        modelRotY: 0,
        modelRotZ: 0,
        showBase: true,
        baseStyle: 'rune',
        finish: defaultFinish,
        color: '#d97706',
        ownerName: '',
        isPropOnly: false,
        collision: true,
        collisionWidth: 1,
        collisionDepth: 1,
        autoRig: rigHint?.autoRig,
        rigConfig: rigHint?.rigConfig,
        dimInfo: info,
        rawObject: rawObj,
      };
    });
  };

  const readFileBufferSafe = async (file: File): Promise<ArrayBuffer> => {
    try {
      return await file.arrayBuffer();
    } catch {
      return await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () =>
          reject(
            reader.error ||
              new Error(
                'O navegador perdeu permissão de leitura deste arquivo. Se ele estiver em uma pasta compactada (.zip) ou sem permissão, extraia para Documentos/Downloads e tente novamente.'
              )
          );
        reader.readAsArrayBuffer(file);
      });
    }
  };

  const handleFileChosen = async (file: File) => {
    setImportError(null);
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
      try {
        const buffer = await readFileBufferSafe(file);
        const memFile = new File([buffer], file.name, { type: file.type });
        await stageParsedModel(buffer, file.name, 'image', memFile);
      } catch (err) {
        console.error(err);
        setImportError('Nao foi possivel ler esta imagem para criar o Tazo.');
      }
      return;
    }

    if (!['stl', 'obj', 'glb', 'gltf'].includes(ext)) {
      setImportError(
        'Formato nao suportado. Envie modelos .STL, .OBJ, .GLB, .GLTF ou imagem .PNG, .JPG, .WEBP.'
      );
      return;
    }

    try {
      const buffer = await readFileBufferSafe(file);
      const memFile = new File([buffer], file.name, { type: file.type });
      await stageParsedModel(buffer, file.name, ext as ModelFormat, memFile);
    } catch (err) {
      console.error(err);
      const detail = err instanceof Error && err.message ? ` (${err.message.slice(0, 140)})` : '';
      const gltfHint =
        ext === 'gltf'
          ? ' Arquivos .GLTF dependem de .bin/texturas externas — prefira exportar como .GLB único.'
          : '';
      setImportError(`Nao foi possivel ler a malha 3D deste arquivo.${detail}${gltfHint}`);
    }
  };

  const readApiError = (data: { error?: string; message?: string | string[] }, fallback: string) => {
    if (Array.isArray(data.message)) return data.message.join(' ');
    return data.message || data.error || fallback;
  };

  const importRemoteAsset = async (
    url: string,
    name?: string,
    rigHint?: { autoRig?: boolean; rigConfig?: MiniatureData['rigConfig'] }
  ) => {
    const res = await fetch(apiUrl('/api/assets/from-url'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, ...(name ? { name } : {}) }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      assetId?: string;
      name?: string;
      format?: ModelFormat;
      error?: string;
      message?: string | string[];
    };
    if (!res.ok || !data.assetId || !data.format) {
      throw new Error(readApiError(data, 'Falha ao baixar arquivo da URL.'));
    }
    const buf = await fetchAssetBuffer(data.assetId);
    await stageParsedModel(buf, data.name || name || 'modelo', data.format, undefined, data.assetId, rigHint);
  };

  const handleImportFromUrl = async (overrideUrl?: string) => {
    const url = (overrideUrl || remoteUrl).trim();
    if (!url) return;
    if (overrideUrl) setRemoteUrl(url);
    setImportError(null);
    setFetchingUrl(true);

    try {
      const isDriveFolder = /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//i.test(url);
      if (isDriveFolder) {
        const res = await fetch(apiUrl('/api/assets/drive-folder'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          items?: GoogleDriveAssetItem[];
          error?: string;
          message?: string | string[];
        };
        if (!res.ok || !Array.isArray(data.items)) {
          throw new Error(readApiError(data, 'Falha ao listar a pasta do Google Drive.'));
        }
        setDriveAssets(data.items);
        if (data.items.length === 0) {
          throw new Error('Nenhum modelo 3D ou imagem compatível foi encontrado nessa pasta.');
        }
        return;
      }

      setDriveAssets([]);
      await importRemoteAsset(url);
      setRemoteUrl('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao importar URL.');
    } finally {
      setFetchingUrl(false);
    }
  };

  const downloadDriveAssetToStorage = async (item: GoogleDriveAssetItem) => {
    const cached = driveAssetCache[item.id];
    if (cached) return cached;
    const res = await fetch(apiUrl('/api/assets/from-url'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: item.url, name: item.name }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      assetId?: string;
      name?: string;
      format?: ModelFormat;
      error?: string;
      message?: string | string[];
    };
    if (!res.ok || !data.assetId || !data.format) {
      throw new Error(readApiError(data, 'Falha ao baixar personagem do Google Drive.'));
    }
    const entry = {
      assetId: data.assetId,
      name: data.name || item.name,
      format: data.format,
    };
    setDriveAssetCache((prev) => ({ ...prev, [item.id]: entry }));
    return entry;
  };

  const spawnDriveCatalogAsset = async (
    driveItem: GoogleDriveAssetItem,
    displayName: string,
    overrideFinish?: MiniFinish,
    isMonster = false
  ) => {
    setImportError(null);
    setLoadingDriveAssetId(driveItem.id);
    try {
      const { assetId, name, format } = await downloadDriveAssetToStorage(driveItem);
      const spawnX = hoverInfo ? Math.round(hoverInfo.x) : 7;
      const spawnZ = hoverInfo ? Math.round(hoverInfo.z) : 8;
      const newMini: MiniatureData = {
        id: `mini-${crypto.randomUUID().slice(0, 8)}`,
        name: displayName,
        format,
        assetId,
        assetName: name,
        x: spawnX,
        z: spawnZ,
        rotationY: Math.PI,
        footprint: 1,
        scaleMultiplier: 1,
        fixZUp: false,
        modelRotX: 0,
        modelRotY: 0,
        modelRotZ: 0,
        showBase: true,
        baseStyle: 'rune',
        color: isMonster ? '#dc2626' : '#10b981',
        finish: overrideFinish || 'original',
        hp: isMonster ? 40 : 35,
        maxHp: isMonster ? 40 : 35,
        ownerName: isMonster ? '__GM__' : '',
        isPropOnly: false,
        collision: true,
        collisionWidth: 1,
        collisionDepth: 1,
        autoRig: true,
        sheet: createDefaultSheet(isMonster, displayName),
      };
      onCreateMini(newMini);
      onSelectMini(newMini.id);
      onSetToolMode('interact');
      onCameraPreset('top');
      setShowCatalogModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao baixar do Google Drive.');
    } finally {
      setLoadingDriveAssetId(null);
    }
  };

  const applyDriveCatalogAssetToSelected = async (
    driveItem: GoogleDriveAssetItem,
    displayName: string,
    overrideFinish?: MiniFinish
  ) => {
    if (!selectedMini) return;
    setImportError(null);
    setLoadingDriveAssetId(driveItem.id);
    try {
      const { assetId, name, format } = await downloadDriveAssetToStorage(driveItem);
      onUpdateMini(selectedMini.id, {
        format,
        assetId,
        assetName: name,
        remoteUrl: undefined,
        footprint: 1,
        scaleMultiplier: 1,
        fixZUp: false,
        modelRotX: 0,
        modelRotY: 0,
        modelRotZ: 0,
        showBase: true,
        baseStyle: 'rune',
        finish: overrideFinish || 'original',
        isPropOnly: false,
        collision: true,
        collisionWidth: 1,
        collisionDepth: 1,
        autoRig: true,
        rigConfig: undefined,
      });
      setShowCatalogModal(false);
      showToast(`"${displayName}" aplicado em "${selectedMini.name}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao baixar do Google Drive.');
    } finally {
      setLoadingDriveAssetId(null);
    }
  };

  const handleImportDriveAsset = async (item: GoogleDriveAssetItem) => {
    setImportError(null);
    setLoadingDriveAssetId(item.id);
    try {
      const isChar = Boolean(
        item.anchorsFileId || item.rigFileId || item.path.toLowerCase().startsWith('caracteres/')
      );
      await importRemoteAsset(
        item.url,
        item.name,
        isChar ? { autoRig: true } : undefined
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Erro ao importar modelo do Google Drive.');
    } finally {
      setLoadingDriveAssetId(null);
    }
  };

  const updateImportDraft = (patch: Partial<NonNullable<typeof importDraft>>) => {
    setImportDraft((prev) => {
      if (!prev) return null;
      const next = { ...prev, ...patch };
      if (next.rawObject && next.format !== 'image') {
        try {
          const { info } = normalizeAndDimensionModel(next.rawObject as never, {
            footprint: next.footprint,
            scaleMultiplier: next.scaleMultiplier,
            fixZUp: next.fixZUp,
            modelRotX: next.modelRotX,
            modelRotY: next.modelRotY,
            modelRotZ: next.modelRotZ,
            showBase: next.showBase,
            finish: next.finish,
            color: next.color,
            isPropOnly: next.isPropOnly,
          });
          next.dimInfo = info;
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const uploadImportDraftAssetIfNeeded = async (): Promise<{
    assetId: string;
    assetName: string;
  }> => {
    if (!importDraft) {
      throw new Error('Nenhum modelo preparado para envio.');
    }
    if (importDraft.preUploadedAssetId) {
      return {
        assetId: importDraft.preUploadedAssetId,
        assetName: importDraft.fileName,
      };
    }
    if (!importDraft.file) {
      throw new Error('Arquivo 3D nao encontrado.');
    }
    if (importDraft.format === 'image') {
      const uploadedImg = await uploadImageFileAsTazoAsset(importDraft.file);
      return { assetId: uploadedImg.assetId, assetName: uploadedImg.name };
    }
    const readBlobAsBase64 = (blob: Blob) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = String(reader.result || '');
          resolve(str.includes(',') ? str.split(',')[1] : str);
        };
        reader.onerror = () => reject(new Error('Falha ao ler arquivo 3D no navegador.'));
        reader.readAsDataURL(blob);
      });

    const CHUNK_SIZE = 3 * 1024 * 1024; // 3 MB por parte (~4 MB em Base64) -> passa por Nginx e Cloudflare
    const file = importDraft.file;

    if (file.size > CHUNK_SIZE) {
      const uploadId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
      let finalResult: { assetId?: string; name?: string } | null = null;
      for (let i = 0; i < totalChunks; i += 1) {
        const slice = file.slice(i * CHUNK_SIZE, Math.min(file.size, (i + 1) * CHUNK_SIZE));
        const chunkBase64 = await readBlobAsBase64(slice);
        const res = await fetch(apiUrl('/api/assets/chunk'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uploadId,
            chunkIndex: i,
            totalChunks,
            name: file.name,
            format: importDraft.format,
            dataBase64: chunkBase64,
          }),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
            message?: string | string[];
          };
          const detail = Array.isArray(errData.message)
            ? errData.message.join(' ')
            : errData.message || errData.error;
          throw new Error(detail || `Erro ao enviar parte ${i + 1}/${totalChunks} do arquivo 3D (HTTP ${res.status})`);
        }
        finalResult = (await res.json()) as { assetId?: string; name?: string };
      }
      if (!finalResult?.assetId) {
        throw new Error('Falha ao concluir envio do arquivo 3D.');
      }
      return { assetId: finalResult.assetId, assetName: finalResult.name || file.name };
    }

    const base64Payload = await readBlobAsBase64(file);
    const res = await fetch(apiUrl('/api/assets'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: file.name,
        format: importDraft.format,
        dataBase64: base64Payload,
      }),
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string | string[];
      };
      const detail = Array.isArray(errData.message)
        ? errData.message.join(' ')
        : errData.message || errData.error;
      if (res.status === 413) {
        throw new Error('Arquivo 3D muito grande para o servidor (HTTP 413).');
      }
      throw new Error(detail || `Erro ao enviar arquivo 3D (HTTP ${res.status})`);
    }
    const uploaded = (await res.json()) as { assetId: string; name: string };
    return { assetId: uploaded.assetId, assetName: uploaded.name };
  };

  const handleConfirmImport = async (applyToSelected = false) => {
    if (!importDraft) return;
    setUploading(true);
    setImportError(null);

    try {
      const { assetId, assetName } = await uploadImportDraftAssetIfNeeded();

      if (applyToSelected && selectedMini) {
        onUpdateMini(selectedMini.id, {
          name: importDraft.name.trim() || selectedMini.name,
          aiDescription: importDraft.aiDescription.trim() || undefined,
          format: importDraft.format,
          assetId,
          assetName,
          remoteUrl: undefined,
          footprint: importDraft.footprint,
          scaleMultiplier: importDraft.scaleMultiplier,
          fixZUp: importDraft.fixZUp,
          modelRotX: importDraft.modelRotX,
          modelRotY: importDraft.modelRotY,
          modelRotZ: importDraft.modelRotZ,
          showBase: importDraft.format === 'image' ? false : importDraft.showBase,
          baseStyle: importDraft.baseStyle,
          finish: importDraft.finish,
          isPropOnly: importDraft.isPropOnly,
          collision: importDraft.collision,
          collisionWidth: importDraft.collision ? importDraft.collisionWidth : null,
          collisionDepth: importDraft.collision ? importDraft.collisionDepth : null,
          ...(importDraft.autoRig !== undefined ? { autoRig: importDraft.autoRig } : {}),
          ...(importDraft.rigConfig !== undefined ? { rigConfig: importDraft.rigConfig } : {}),
        });
        clearImportDraft();
        setGmTab('scale');
        return;
      }

      const offset = importDraft.footprint % 2 === 0 ? 0.5 : 0;
      const isMonster = !importDraft.isPropOnly && importDraft.ownerName === '__GM__';
      const newMini: MiniatureData = {
        id: `mini-${crypto.randomUUID().slice(0, 8)}`,
        name: importDraft.name.trim() || (importDraft.format === 'image' ? 'Tazo' : 'Miniatura 3D'),
        aiDescription: importDraft.aiDescription.trim() || undefined,
        format: importDraft.format,
        assetId,
        assetName,
        x: 7 + offset,
        z: 8 + offset,
        rotationY: 0,
        footprint: importDraft.footprint,
        scaleMultiplier: importDraft.scaleMultiplier,
        fixZUp: importDraft.fixZUp,
        modelRotX: importDraft.modelRotX,
        modelRotY: importDraft.modelRotY,
        modelRotZ: importDraft.modelRotZ,
        showBase: importDraft.format === 'image' ? false : importDraft.showBase,
        baseStyle: importDraft.baseStyle,
        color: importDraft.color,
        finish: importDraft.finish,
        hp: 35,
        maxHp: 35,
        ownerName: importDraft.isPropOnly ? '__GM__' : importDraft.ownerName,
        isPropOnly: importDraft.isPropOnly,
        collision: importDraft.collision,
        collisionWidth: importDraft.collision ? importDraft.collisionWidth : null,
        collisionDepth: importDraft.collision ? importDraft.collisionDepth : null,
        ...(importDraft.autoRig !== undefined ? { autoRig: importDraft.autoRig } : {}),
        ...(importDraft.rigConfig !== undefined ? { rigConfig: importDraft.rigConfig } : {}),
        sheet: importDraft.isPropOnly
          ? undefined
          : createDefaultSheet(isMonster, importDraft.name),
      };

      onCreateMini(newMini);
      onSelectMini(newMini.id);
      onCameraPreset('top');
      clearImportDraft();
      setGmTab('scale');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Falha ao importar arquivo.');
    } finally {
      setUploading(false);
    }
  };

  const spawnCatalogAsset = (
    item: CuratedAssetItem,
    overrideFinish?: MiniFinish,
    station?: { kind: AdventureStationKind; name: string }
  ) => {
    setImportError(null);
    const offset = item.footprint % 2 === 0 ? 0.5 : 0;
    const isMonster = !item.isPropOnly && item.category === 'monster';
    const defaultSheet = item.isPropOnly
      ? undefined
      : createDefaultSheet(isMonster, `${item.id} ${item.name}`);
    const suggestedTpl = MONSTER_SHEET_TEMPLATES.find((t) => t.catalogAssetId === item.id);
    const startHp = suggestedTpl ? suggestedTpl.suggestedHp : isMonster ? 40 : 35;

    const isEven = item.footprint % 2 === 0;
    const spawnX = hoverInfo ? (isEven ? Math.floor(hoverInfo.x) + 0.5 : Math.round(hoverInfo.x)) : (isEven ? 7.5 : 7);
    const spawnZ = hoverInfo ? (isEven ? Math.floor(hoverInfo.z) + 0.5 : Math.round(hoverInfo.z)) : (isEven ? 7.5 : 8);

    const newMini: MiniatureData = {
      id: `mini-${crypto.randomUUID().slice(0, 8)}`,
      name: station?.name || item.name,
      format: item.format,
      assetId: `cat:${item.id}`,
      assetName: item.name,
      remoteUrl: item.url,
      x: spawnX,
      z: spawnZ,
      rotationY: item.isPropOnly ? 0 : Math.PI,
      footprint: item.footprint,
      scaleMultiplier: item.scaleMultiplier,
      fixZUp: item.fixZUp,
      modelRotX: item.modelRotX || 0,
      modelRotY: item.modelRotY || 0,
      modelRotZ: item.modelRotZ || 0,
      showBase: item.isPropOnly ? false : item.showBase,
      baseStyle: item.baseStyle,
      color: item.color,
      finish: overrideFinish || item.finish,
      hp: startHp,
      maxHp: startHp,
      ownerName: station || item.isPropOnly || isMonster ? '__GM__' : '',
      isPropOnly: item.isPropOnly,
      aiControlled: station && !item.isPropOnly ? true : undefined,
      aiDescription: item.description,
      collision: item.collision,
      collisionWidth: item.collisionWidth,
      collisionDepth: item.collisionDepth,
      autoRig: item.autoRig,
      rigConfig: item.rigConfig ?? undefined,
      modularEquipment: item.modularEquipment ? { ...item.modularEquipment } : undefined,
      pickupItem: item.pickupItem ? { ...item.pickupItem } : undefined,
      adventureStation: station ? { kind: station.kind } : undefined,
      sheet: defaultSheet,
    };
    onCreateMini(newMini);
    onSelectMini(newMini.id);
    onSetToolMode('interact');
    onCameraPreset('top');
    clearUnusedModelCache({ ...roomState?.miniatures, [newMini.id]: newMini });
  };

  const spawnQuickActivity = (assetId: string, kind: AdventureStationKind, name: string) => {
    const item = getEffectiveCatalogItem(assetId);
    if (!item) {
      showToast(`Modelo indisponível: ${name}`);
      return;
    }
    if (kind === 'merchant' || kind === 'blacksmith') {
      // Loja e Forja SEMPRE criam o cenário (barraca/bigorna) + o personagem NPC atendente junto!
      const isEven = item.footprint % 2 === 0;
      const baseX = hoverInfo ? (isEven ? Math.floor(hoverInfo.x) + 0.5 : Math.round(hoverInfo.x)) : (isEven ? 7.5 : 7);
      const baseZ = hoverInfo ? (isEven ? Math.floor(hoverInfo.z) + 0.5 : Math.round(hoverInfo.z)) : (isEven ? 7.5 : 8);
      const sceneId = activeSceneId || roomState?.activeSceneId || 'scene-default';

      spawnCatalogAsset(item, undefined, {
        kind,
        name: kind === 'merchant' ? 'Barraca do Mercador' : 'Bigorna da Forja',
      });

      const vendorX = Math.max(0.5, baseX + (kind === 'merchant' ? 0 : 1));
      const vendorZ = Math.max(0.5, baseZ + (kind === 'merchant' ? -1.1 : 0));
      const vendorNpc = buildVendorNpcTemplate(kind, vendorX, vendorZ, 0, sceneId);
      onCreateMini(vendorNpc);
      onSelectMini(vendorNpc.id);
      setQuickActivityOpen(false);
      showToast(
        kind === 'merchant'
          ? 'Barraca + Mercador Misterioso colocados na mesa! Arraste para ajustar.'
          : 'Bigorna + Mestre Ferreiro colocados na mesa! Arraste para ajustar.'
      );
      return;
    }
    spawnCatalogAsset(item, undefined, { kind, name });
    setQuickActivityOpen(false);
    showToast(`${name} colocado perto do cursor. Arraste para ajustar a posição.`);
  };

  const applyCatalogAssetToSelected = (item: CuratedAssetItem, overrideFinish?: MiniFinish) => {
    if (!selectedMini) return;
    setImportError(null);
    onUpdateMini(selectedMini.id, {
      format: item.format,
      assetId: `cat:${item.id}`,
      assetName: item.name,
      remoteUrl: item.url,
      footprint: item.footprint,
      scaleMultiplier: item.scaleMultiplier,
      fixZUp: item.fixZUp,
      modelRotX: item.modelRotX || 0,
      modelRotY: item.modelRotY || 0,
      modelRotZ: item.modelRotZ || 0,
      showBase: item.isPropOnly ? false : item.showBase,
      baseStyle: item.baseStyle,
      finish: overrideFinish || item.finish,
      isPropOnly: item.isPropOnly,
      aiDescription: item.description,
      collision: item.collision,
      collisionWidth: item.collisionWidth,
      collisionDepth: item.collisionDepth,
      autoRig: item.autoRig,
      rigConfig: item.rigConfig ?? null,
      modularEquipment: item.modularEquipment ? { ...item.modularEquipment } : null,
      pickupItem: item.pickupItem ? { ...item.pickupItem } : null,
    });
    setGmTab('scale');
  };

  const handleCreateMonsterWithSheet = async () => {
    const tpl =
      MONSTER_SHEET_TEMPLATES.find((t) => t.id === newMonsterTplId) ||
      MONSTER_SHEET_TEMPLATES[0];
    const catItem =
      getEffectiveCatalogItem(newMonsterAssetId) ||
      (tpl.catalogAssetId && getEffectiveCatalogItem(tpl.catalogAssetId)) ||
      getEffectiveCatalogItem('goblin-shaman') ||
      CURATED_3D_CATALOG.find((c) => c.category === 'monster')!;

    const offset = catItem.footprint % 2 === 0 ? 0.5 : 0;
    const monsterName = (newMonsterName.trim() || tpl.label).slice(0, 32);

    let format: ModelFormat = catItem.format;
    let assetId: string = `cat:${catItem.id}`;
    let assetName: string = catItem.name;
    let remoteUrlField: string | undefined = catItem.url;
    let fixZUp = catItem.fixZUp;
    let showBase = catItem.showBase;
    let finish: MiniFinish = newMonsterFinish || catItem.finish;

    if (newMonsterTazoFile) {
      setCreatingMonsterTazo(true);
      try {
        const uploaded = await uploadImageFileAsTazoAsset(newMonsterTazoFile);
        format = 'image';
        assetId = uploaded.assetId;
        assetName = uploaded.name;
        remoteUrlField = undefined;
        fixZUp = false;
        showBase = false;
        finish = 'original';
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Falha ao enviar imagem do Tazo.');
        setCreatingMonsterTazo(false);
        return;
      } finally {
        setCreatingMonsterTazo(false);
      }
    }

    const newMini: MiniatureData = {
      id: `mini-${crypto.randomUUID().slice(0, 8)}`,
      name: monsterName,
      format,
      assetId,
      assetName,
      remoteUrl: remoteUrlField,
      x: 7 + offset,
      z: 6 + offset,
      rotationY: 0,
      footprint: catItem.footprint,
      scaleMultiplier: format === 'image' ? 1 : catItem.scaleMultiplier,
      fixZUp,
      modelRotX: format === 'image' ? 0 : catItem.modelRotX || 0,
      modelRotY: format === 'image' ? 0 : catItem.modelRotY || 0,
      modelRotZ: format === 'image' ? 0 : catItem.modelRotZ || 0,
      showBase,
      baseStyle: catItem.baseStyle,
      color: format === 'image' ? '#ef4444' : catItem.color,
      finish,
      hp: tpl.suggestedHp,
      maxHp: tpl.suggestedHp,
      ownerName: '__GM__',
      isPropOnly: false,
      autoRig: format === 'image' ? false : catItem.autoRig,
      rigConfig: format === 'image' ? null : catItem.rigConfig ?? undefined,
      sheet: cloneSheet(tpl.sheet),
    };
    onCreateMini(newMini);
    onSelectMini(newMini.id);
    onSetToolMode('interact');
    onCameraPreset('top');
    clearUnusedModelCache({ ...roomState?.miniatures, [newMini.id]: newMini });
    setNewMonsterName('');
    setNewMonsterTazoFile(null);
    if (newMonsterTazoPreview?.startsWith('blob:')) {
      URL.revokeObjectURL(newMonsterTazoPreview);
    }
    setNewMonsterTazoPreview(null);
    onOpenSheet(newMini.id);
  };

  const handleGmCreateHeroForPlayer = async () => {
    const tpl =
      HERO_SHEET_TEMPLATES.find((t) => t.id === gmHeroTplId) || HERO_SHEET_TEMPLATES[0];
    const catItem =
      (tpl.catalogAssetId && getEffectiveCatalogItem(tpl.catalogAssetId)) ||
      getEffectiveCatalogItem('eirvana-barbarian') ||
      CURATED_3D_CATALOG.find((c) => c.category === 'character')!;

    const existingCount = Object.values(roomState?.miniatures || {}).length;
    const spawnX = Math.max(1, Math.min(14, 5 + (existingCount % 6)));
    const spawnZ = Math.max(1, Math.min(14, 9 + Math.floor(existingCount / 6)));
    const charName = (gmHeroName.trim() || `${tpl.label.split(' ')[0]}`).slice(0, 32);

    let format: ModelFormat = catItem.format;
    let assetId: string = `cat:${catItem.id}`;
    let assetName: string = catItem.name;
    let remoteUrlField: string | undefined = catItem.url;
    let fixZUp = catItem.fixZUp;
    let showBase = catItem.showBase;
    let finish: MiniFinish = catItem.finish;

    if (gmHeroTazoFile) {
      setCreatingGmHeroTazo(true);
      try {
        const uploaded = await uploadImageFileAsTazoAsset(gmHeroTazoFile);
        format = 'image';
        assetId = uploaded.assetId;
        assetName = uploaded.name;
        remoteUrlField = undefined;
        fixZUp = false;
        showBase = false;
        finish = 'original';
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Falha ao enviar imagem do Tazo.');
        setCreatingGmHeroTazo(false);
        return;
      } finally {
        setCreatingGmHeroTazo(false);
      }
    }

    const newMini: MiniatureData = {
      id: `mini-${crypto.randomUUID().slice(0, 8)}`,
      name: charName,
      format,
      assetId,
      assetName,
      remoteUrl: remoteUrlField,
      x: spawnX,
      z: spawnZ,
      rotationY: format === 'image' ? 0 : Math.PI,
      footprint: catItem.footprint,
      scaleMultiplier: format === 'image' ? 1 : catItem.scaleMultiplier,
      fixZUp,
      modelRotX: format === 'image' ? 0 : catItem.modelRotX || 0,
      modelRotY: format === 'image' ? 0 : catItem.modelRotY || 0,
      modelRotZ: format === 'image' ? 0 : catItem.modelRotZ || 0,
      showBase,
      baseStyle: catItem.baseStyle,
      color: format === 'image' ? '#0ea5e9' : catItem.color,
      finish,
      hp: tpl.suggestedHp,
      maxHp: tpl.suggestedHp,
      ownerName: gmHeroOwner,
      isPropOnly: false,
      autoRig: format === 'image' ? false : catItem.autoRig,
      rigConfig: format === 'image' ? null : catItem.rigConfig ?? undefined,
      modularEquipment:
        format === 'image'
          ? null
          : catItem.modularEquipment
            ? { ...catItem.modularEquipment }
            : undefined,
      sheet: cloneSheet(tpl.sheet),
    };
    onCreateMini(newMini);
    onSelectMini(newMini.id);
    onSetToolMode('interact');
    onCameraPreset('top');
    clearUnusedModelCache({ ...roomState?.miniatures, [newMini.id]: newMini });
    setGmHeroName('');
    setGmHeroTazoFile(null);
    onOpenSheet(newMini.id);
  };

  const handlePlayerCreateOwnCharacter = async () => {
    setPlayerCreateError(null);
    setPlayerCreating(true);
    try {
      const tpl =
        HERO_SHEET_TEMPLATES.find((t) => t.id === playerHeroTplId) || HERO_SHEET_TEMPLATES[0];
      let assetId = '';
      let assetName = '';
      let format: ModelFormat = 'glb';
      let remoteUrlField: string | undefined;
      let fixZUp = false;
      let finish: MiniFinish = 'original';
      let showBase = true;
      let rotationY = 0;
      let scaleMultiplier = 1;
      let footprint: FootprintSize = 1;
      let baseStyle: BaseStyle = 'rune';
      let modelRotX = 0;
      let modelRotY = 0;
      let modelRotZ = 0;
      let autoRig: boolean | undefined;
      let rigConfig: MiniatureData['rigConfig'];
      let modularEquipment: MiniatureData['modularEquipment'];
      let aiDescription: string | undefined;

      if (playerTokenMode === 'tazo') {
        if (playerTazoFile) {
          const uploaded = await uploadImageFileAsTazoAsset(playerTazoFile);
          assetId = uploaded.assetId;
          assetName = uploaded.name;
        } else if (playerTazoUrl.trim()) {
          if (!/^https?:\/\//i.test(playerTazoUrl.trim())) {
            throw new Error('Informe uma URL HTTP/HTTPS valida para a imagem do Tazo.');
          }
          const res = await fetch(apiUrl('/api/assets/from-url'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: playerTazoUrl.trim() }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            assetId?: string;
            name?: string;
            format?: ModelFormat;
            error?: string;
          };
          if (!res.ok || !data.assetId || data.format !== 'image') {
            throw new Error(data.error || 'A URL informada nao retornou uma imagem PNG/JPG/WEBP valida.');
          }
          assetId = data.assetId;
          assetName = data.name || 'tazo.png';
        } else {
          throw new Error('Escolha uma imagem (.PNG, .JPG, .WEBP) ou cole a URL para criar seu Tazo.');
        }

        format = 'image';
        remoteUrlField = undefined;
        fixZUp = false;
        showBase = false;
        finish = 'original';
        rotationY = 0;
        scaleMultiplier = 1;
        footprint = 1;
        modelRotX = 0;
        modelRotY = 0;
        modelRotZ = 0;
        autoRig = false;
        rigConfig = undefined;
        aiDescription = undefined;
      } else if (playerCustomFile) {
        const ext = playerCustomFile.name.split('.').pop()?.toLowerCase() || '';
        if (!['stl', 'obj', 'glb', 'gltf'].includes(ext)) {
          throw new Error('Formato invalido. Use .STL, .OBJ, .GLB ou .GLTF.');
        }
        const readBlobAsBase64 = (blob: Blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const str = String(reader.result || '');
              resolve(str.includes(',') ? str.split(',')[1] : str);
            };
            reader.onerror = () => reject(new Error('Falha ao ler arquivo 3D no navegador.'));
            reader.readAsDataURL(blob);
          });
        const CHUNK_SIZE = 3 * 1024 * 1024;
        if (playerCustomFile.size > CHUNK_SIZE) {
          const uploadId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const totalChunks = Math.ceil(playerCustomFile.size / CHUNK_SIZE);
          let finalResult: { assetId?: string; name?: string } | null = null;
          for (let i = 0; i < totalChunks; i += 1) {
            const slice = playerCustomFile.slice(
              i * CHUNK_SIZE,
              Math.min(playerCustomFile.size, (i + 1) * CHUNK_SIZE)
            );
            const chunkBase64 = await readBlobAsBase64(slice);
            const res = await fetch(apiUrl('/api/assets/chunk'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                uploadId,
                chunkIndex: i,
                totalChunks,
                name: playerCustomFile.name,
                format: ext,
                dataBase64: chunkBase64,
              }),
            });
            if (!res.ok) {
              const errData = (await res.json().catch(() => ({}))) as {
                error?: string;
                message?: string | string[];
              };
              const detail = Array.isArray(errData.message)
                ? errData.message.join(' ')
                : errData.message || errData.error;
              throw new Error(detail || `Falha ao enviar parte ${i + 1}/${totalChunks} do modelo 3D (HTTP ${res.status}).`);
            }
            finalResult = (await res.json()) as { assetId?: string; name?: string };
          }
          if (!finalResult?.assetId) {
            throw new Error('Falha ao concluir envio do modelo 3D.');
          }
          assetId = finalResult.assetId;
          assetName = finalResult.name || playerCustomFile.name;
        } else {
          const base64Payload = await readBlobAsBase64(playerCustomFile);
          const res = await fetch(apiUrl('/api/assets'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: playerCustomFile.name,
              format: ext,
              dataBase64: base64Payload,
            }),
          });
          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as {
              error?: string;
              message?: string | string[];
            };
            const detail = Array.isArray(errData.message)
              ? errData.message.join(' ')
              : errData.message || errData.error;
            throw new Error(detail || `Falha ao enviar modelo 3D (HTTP ${res.status}).`);
          }
          const uploaded = (await res.json()) as { assetId: string; name: string };
          assetId = uploaded.assetId;
          assetName = uploaded.name;
        }
        format = ext as ModelFormat;
        remoteUrlField = undefined;
        fixZUp = ext === 'stl';
        finish = ext === 'glb' || ext === 'gltf' ? 'original' : 'stone';
        footprint = 1;
        baseStyle = 'rune';
        modelRotX = 0;
        modelRotY = 0;
        modelRotZ = 0;
        autoRig = undefined;
        rigConfig = undefined;
        aiDescription = undefined;
      } else if (playerCustomModular) {
        format = 'glb';
        assetId = '';
        assetName = 'Personagem Personalizado';
        remoteUrlField = getRaceUrl(playerCustomModular.race);
        fixZUp = false;
        finish = 'original';
        showBase = true;
        scaleMultiplier = 1;
        footprint = 1;
        baseStyle = 'rune';
        modelRotX = 0;
        modelRotY = 0;
        modelRotZ = 0;
        autoRig = false;
        rigConfig = undefined;
        modularEquipment = { ...playerCustomModular };
        aiDescription = 'Personagem modular personalizado pelo jogador.';
      } else if (
        (playerHeroAssetId && getEffectiveCatalogItem(playerHeroAssetId)) ||
        CURATED_3D_CATALOG[0]
      ) {
        const catItem =
          getEffectiveCatalogItem(playerHeroAssetId) || CURATED_3D_CATALOG[0]!;
        format = catItem.format;
        assetId = `cat:${catItem.id}`;
        assetName = catItem.name;
        remoteUrlField = catItem.url;
        fixZUp = catItem.fixZUp;
        finish = catItem.finish;
        showBase = catItem.showBase;
        scaleMultiplier = catItem.scaleMultiplier;
        footprint = catItem.footprint;
        baseStyle = catItem.baseStyle;
        modelRotX = catItem.modelRotX || 0;
        modelRotY = catItem.modelRotY || 0;
        modelRotZ = catItem.modelRotZ || 0;
        autoRig = catItem.autoRig;
        rigConfig = catItem.rigConfig ?? undefined;
        modularEquipment = catItem.modularEquipment ? { ...catItem.modularEquipment } : undefined;
        aiDescription = catItem.description;
      } else {
        throw new Error('Escolha um personagem no Catálogo 3D, envie um .GLB/.GLTF/.STL/.OBJ ou use uma imagem como Tazo.');
      }

      const existingCount = Object.values(roomState?.miniatures || {}).length;
      const spawnX = Math.max(1, Math.min(14, 6 + (existingCount % 5)));
      const spawnZ = Math.max(1, Math.min(14, 10 + Math.floor(existingCount / 5)));
      const cleanName = (playerCharName.trim() || userName || tpl.label).slice(0, 32);

      const newMini: MiniatureData = {
        id: `mini-${crypto.randomUUID().slice(0, 8)}`,
        name: cleanName,
        format,
        assetId,
        assetName,
        remoteUrl: remoteUrlField,
        x: spawnX,
        z: spawnZ,
        rotationY,
        footprint,
        scaleMultiplier,
        fixZUp,
        modelRotX,
        modelRotY,
        modelRotZ,
        showBase,
        baseStyle,
        color: playerHeroColor || userColor || '#0ea5e9',
        finish,
        hp: tpl.suggestedHp,
        maxHp: tpl.suggestedHp,
        ownerName: userName,
        ownerUid: firebaseUser?.uid,
        isPropOnly: false,
        autoRig,
        rigConfig,
        modularEquipment,
        aiDescription,
        sheet: {
          ...cloneSheet(tpl.sheet),
          isMonster: false,
          hiddenFromPlayers: false,
        },
      };

      onCreateMini(newMini);
      onSelectMini(newMini.id);
      onSetToolMode('interact');
      setShowPlayerCreator(false);
      setPlayerCharName('');
      setPlayerCustomFile(null);
      setPlayerTazoFile(null);
      setPlayerTazoUrl('');
      if (playerTazoPreview?.startsWith('blob:')) URL.revokeObjectURL(playerTazoPreview);
      setPlayerTazoPreview(null);
      onOpenSheet(newMini.id);
    } catch (err) {
      setPlayerCreateError(
        err instanceof Error ? err.message : 'Nao foi possivel criar seu personagem.'
      );
    } finally {
      setPlayerCreating(false);
    }
  };

  const handlePlayCustomYouTube = async () => {
    setMusicError(null);
    const vid = extractYouTubeVideoId(ytUrlInput);
    if (!vid) {
      setMusicError('Cole um link valido do YouTube (youtube.com/watch?v=... ou youtu.be/...)');
      return;
    }

    let finalTitle = ytTitleInput.trim();
    if (!finalTitle) {
      setLoadingYtInfo(true);
      try {
        const res = await fetch(apiUrl(`/api/music/info?url=${encodeURIComponent(ytUrlInput.trim())}`));
        if (res.ok) {
          const data = (await res.json()) as { title?: string };
          if (data.title) finalTitle = data.title;
        }
      } catch {
        // fallback below
      } finally {
        setLoadingYtInfo(false);
      }
    }

    const title = (finalTitle || `YouTube (${vid})`).slice(0, 80);
    setCustomTracks((prev) => {
      if (prev.some((t) => t.videoId === vid) || RPG_MUSIC_PRESETS.some((p) => p.videoId === vid)) {
        return prev;
      }
      return [{ videoId: vid, title, mood: 'YouTube', color: '#ef4444' }, ...prev];
    });

    onControlMusic({ action: 'set_and_play', videoId: vid, title, positionSec: 0 });
    setYtUrlInput('');
    setYtTitleInput('');
  };

  const latestRoll: DiceRollEvent | undefined = roomState?.recentRolls?.[0];
  const allMinis = Object.values(roomState?.miniatures || {});
  const controllableMinis =
    role === 'gm'
      ? allMinis
      : allMinis.filter(
          (m) =>
            !m.isPropOnly &&
            m.ownerName !== '__GM__' &&
            (!m.ownerName || m.ownerName.toLowerCase() === userName.toLowerCase())
        );
  const playerOwnChars = allMinis.filter(
    (m) =>
      !m.isPropOnly &&
      !m.sheet?.isMonster &&
      m.ownerName &&
      m.ownerName.toLowerCase() === userName.toLowerCase()
  );
  const canPlayerAddOwnChar = role === 'player' && playerOwnChars.length === 0;

  const rulerDist = localRuler
    ? (() => {
        const startTile = roomState?.tiles[tileKey(Math.round(localRuler.startX), Math.round(localRuler.startZ))];
        const endTile = roomState?.tiles[tileKey(Math.round(localRuler.endX), Math.round(localRuler.endZ))];
        const sElev = startTile && startTile.terrain !== 'void' ? startTile.elevation : 0;
        const eElev = endTile && endTile.terrain !== 'void' ? endTile.elevation : 0;
        return calculateGridDistance(
          localRuler.startX,
          localRuler.startZ,
          localRuler.endX,
          localRuler.endZ,
          measureRule,
          sElev,
          eElev
        );
      })()
    : null;

  const isMyMini = (miniId: string, miniName?: string) => {
    if (role === 'gm') return true;
    const target = roomState?.miniatures[miniId];
    if (target) {
      if (target.isPropOnly || target.sheet?.isMonster) return false;
      if (target.ownerName && target.ownerName.toLowerCase() === userName.toLowerCase()) return true;
      if (!target.ownerName && target.name.toLowerCase() === userName.toLowerCase()) return true;
    }
    if (miniName && miniName.toLowerCase() === userName.toLowerCase()) return true;
    return false;
  };

  const myMini =
    playerOwnChars[0] ||
    allMinis.find(
      (m) =>
        (!m.isPropOnly && !m.sheet?.isMonster && m.name.toLowerCase() === userName.toLowerCase()) ||
        (!m.isPropOnly && m.ownerName && m.ownerName.toLowerCase() === userName.toLowerCase())
    );
  const playerEntry = roomState?.combat?.entries?.find(
    (e) =>
      (myMini && (e.miniId === myMini.id || e.id === myMini.id)) ||
      e.name.toLowerCase() === userName.toLowerCase()
  );
  const playerNeedsRoll = Boolean(playerEntry && !playerEntry.hasRolled);
  const combatRolling = Boolean(roomState?.combat?.active && roomState.combat.phase === 'initiative');
  const activeCombatEntry = combatRolling
    ? undefined
    : roomState?.combat?.entries && roomState.combat.entries[roomState.combat.turnIndex];
  const combatMovesLeft = roomState ? combatMoveLeft(roomState) : null;
  const combatAttacked = Boolean(roomState?.combat?.turn && (roomState.combat.turn.attacks || 0) >= 1);
  const combatRolledCount = roomState?.combat?.entries?.filter((e) => e.hasRolled).length ?? 0;
  const isMyTurn = Boolean(
    roomState?.combat?.active &&
      activeCombatEntry &&
      ((myMini && (activeCombatEntry.miniId === myMini.id || activeCombatEntry.id === myMini.id)) ||
        activeCombatEntry.name.toLowerCase() === userName.toLowerCase())
  );

  return (
    <>
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2 sm:p-4">
      {/* Top Perimeter Bar - Responsive Ergonomic Header */}
      <div ref={topBarRef} className="flex flex-wrap items-start justify-between gap-1.5 sm:gap-2 px-1">
        {/* Top-Left: Room, Role, Online & Mute + Multi-Map Bar diretamente abaixo com o mesmo design */}
        <div className="flex max-w-full flex-col gap-1 items-start">
          <div className="pointer-events-auto flex max-w-full items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none px-2.5 py-1.5 bg-[#12161e]/95 border border-stone-700/60 rounded-xl shadow-lg">
            <div className="flex items-center gap-1.5 pr-1.5 border-r border-stone-800">
              <img
                src="/logo.png"
                alt="Logo"
                className="w-5 h-5 rounded-full object-cover border border-amber-500/60 shadow-[0_0_8px_rgba(245,158,11,0.3)] shrink-0"
              />
              <span className="font-display text-xs font-bold text-amber-400 whitespace-nowrap">
                RPG
              </span>
              <span className="text-xs font-mono text-stone-300 font-medium whitespace-nowrap">
                {roomState?.roomId || 'MESA-01'}
              </span>
              <button
                type="button"
                onClick={copyInviteLink}
                title="Copiar link de convite para a mesa"
                className="p-1 hover:bg-[#1b212d] text-stone-400 hover:text-amber-300 rounded transition-colors cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Role switcher */}
            <button
              type="button"
              onClick={() => onSwitchRole(role === 'gm' ? 'player' : 'gm')}
              title="Alternar visão Mestre / Jogador"
              className="flex items-center gap-1 px-2 py-0.5 text-xs bg-[#1b212d] hover:bg-[#242c3b] text-stone-300 border border-stone-700/70 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              {role === 'gm' ? <Crown className="w-3 h-3 text-amber-400" /> : <Shield className="w-3 h-3 text-sky-400" />}
              <span className="hidden sm:inline">{role === 'gm' ? 'Mestre' : 'Jogador'}</span>
            </button>

            {/* GM Layer Filter (oculto no Modo Game, onde a seleção tática fica inativa) */}
            {role === 'gm' && onSetGmLayer && toolMode !== 'game' && (
              <div className="flex shrink-0 items-center p-0.5 bg-[#0b0e14] border border-stone-800 rounded-md text-[11px] ml-0.5 whitespace-nowrap">
                <span className="text-[10px] text-stone-500 font-medium px-1 hidden xl:inline">Camada:</span>
                <button
                  type="button"
                  onClick={() => onSetGmLayer('all')}
                  title="Camada Todas: Seleciona qualquer miniatura ou prop no tabuleiro"
                  className={`whitespace-nowrap px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    gmLayer === 'all'
                      ? 'bg-amber-600 text-stone-950 font-bold'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  Todas ({charCount + propCount})
                </button>
                <button
                  type="button"
                  onClick={() => onSetGmLayer('characters')}
                  title="Camada Personagens: Seleciona APENAS Heróis e Monstros (ignora árvores, muros e móveis)"
                  className={`whitespace-nowrap px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    gmLayer === 'characters'
                      ? 'bg-sky-600 text-white font-bold'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  🧙 Personagens ({charCount})
                </button>
                <button
                  type="button"
                  onClick={() => onSetGmLayer('props')}
                  title="Camada Cenário: Seleciona APENAS Objetos e Props de Cenário (ignora personagens)"
                  className={`whitespace-nowrap px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    gmLayer === 'props'
                      ? 'bg-emerald-600 text-stone-950 font-bold'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  <span className="px-0.5">🧱 Objetos ({propCount})</span>
                </button>
                <span className="h-3.5 w-px bg-stone-800 mx-0.5" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => onSetShowCollisionAreas(!showCollisionAreas)}
                  aria-pressed={showCollisionAreas}
                  title="Mostrar ou ocultar os blocos invisíveis de colisão (apenas o Mestre vê)"
                  className={`whitespace-nowrap flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    showCollisionAreas
                      ? 'bg-rose-600 text-white font-bold'
                      : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {showCollisionAreas ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>Colisões</span>
                </button>
              </div>
            )}

            {/* Online count */}
            <span className="flex items-center gap-1 text-[11px] font-mono text-stone-400 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>{connected ? `${roomState?.users.length || 1}` : '...'}</span>
            </span>

            {/* Sound FX Mute */}
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Ativar som dos efeitos' : 'Silenciar som dos efeitos'}
              className="p-1 text-stone-400 hover:text-amber-400 transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            {/* Voz falada dos NPCs */}
            {npcVoiceSupported && onToggleNpcVoice && (
              <button
                type="button"
                onClick={onToggleNpcVoice}
                title={npcVoiceOn ? 'NPCs falando em voz alta (clique para só texto)' : 'NPCs só em texto (clique para ouvir a voz)'}
                aria-label={npcVoiceOn ? 'Desligar voz dos NPCs' : 'Ligar voz dos NPCs'}
                className={`p-1 transition-colors cursor-pointer ${npcVoiceOn ? 'text-amber-400' : 'text-stone-500'} hover:text-amber-300`}
              >
                <Megaphone className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Balões de fala em cima dos personagens */}
            {onToggleBalloons && (
              <button
                type="button"
                onClick={onToggleBalloons}
                title={showBalloons ? 'Balões de fala ligados (clique para esconder)' : 'Balões de fala escondidos (clique para mostrar)'}
                aria-label={showBalloons ? 'Esconder balões de fala' : 'Mostrar balões de fala'}
                className={`p-1 transition-colors cursor-pointer ${showBalloons ? 'text-amber-400' : 'text-stone-500'} hover:text-amber-300`}
              >
                {showBalloons ? <MessageSquare className="w-3.5 h-3.5" /> : <MessageSquareOff className="w-3.5 h-3.5" />}
              </button>
            )}

            {/* Quick Help / Shortcuts */}
            <button
              type="button"
              onClick={() => setShowQuickHelpModal(true)}
              title="Guia Rápido e Atalhos"
              aria-label="Abrir guia rápido e atalhos"
              className="flex h-5 w-5 items-center justify-center rounded-full border border-stone-700 bg-[#0b0e14] text-[11px] font-bold text-stone-300 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
            >
              ?
            </button>

            {/* Iniciar combate (mestre ou jogador) — Treino é exclusivo ao apertar Enter no Boneco de Treino */}
            {!roomState?.combat?.active && (
              <button
                type="button"
                onClick={onStartCombat}
                title="Iniciar combate por turnos com os personagens deste cenário (rola a iniciativa)"
                className="flex items-center gap-1 px-2 py-0.5 text-xs font-semibold bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 text-stone-950 rounded-md shadow border border-amber-400/50 transition-all cursor-pointer whitespace-nowrap ml-0.5"
              >
                <Swords className="w-3 h-3" />
                <span className="hidden md:inline">Combate</span>
              </button>
            )}
          </div>

          {/* Multi-Map Scene Selector Bar - Diretamente abaixo com o mesmo design do logo */}
          <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 bg-[#12161e]/95 border border-stone-700/60 rounded-xl shadow-lg text-xs overflow-x-auto max-w-full">
            {(() => {
              const currentScene = Object.values(scenes || {}).find(
                (scene) => scene.id === (activeSceneId || 'scene-default')
              ) || Object.values(scenes || {})[0];
              return (
                <button
                  type="button"
                  onClick={() => role === 'gm' && setShowMapSelectorModal(true)}
                  title={role === 'gm' ? 'Abrir seletor de mapas' : 'Mapa atual'}
                  className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1 font-semibold transition-colors ${
                    role === 'gm'
                      ? 'cursor-pointer border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                      : 'border-stone-700 bg-[#1b212d] text-stone-300'
                  }`}
                >
                  <Map className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="truncate">{currentScene?.name || 'Mapa atual'}</span>
                  {role === 'gm' && <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
                  {scenes && Object.keys(scenes).length > 1 && (
                    <span className="rounded-full bg-stone-950/80 px-1.5 py-0.5 text-[10px] font-mono text-stone-300">
                      {Object.keys(scenes).length}
                    </span>
                  )}
                </button>
              );
            })()}

            {/* GM Map Actions: Add New Map & Gather All Players */}
            {role === 'gm' && (
              <div className="flex items-center gap-1 pl-1.5 border-l border-stone-800 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setNewMapName('');
                    setShowAddMapModal(true);
                  }}
                  title="Adicionar um novo mapa/cenário à mesa"
                  className="flex items-center gap-1 px-2 py-0.5 text-xs bg-[#1b212d] hover:bg-[#242c3b] text-amber-300 border border-stone-700/70 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>Novo</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Deseja reunir todos os heróis no mapa atual?')) {
                      onGatherAllToScene?.(activeSceneId || 'scene-default');
                    }
                  }}
                  title="Teletransportar todos os personagens para este mapa agora"
                  className="flex items-center gap-1 px-2 py-0.5 text-xs bg-[#1b212d] hover:bg-[#242c3b] text-sky-300 border border-stone-700/70 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-3 h-3" />
                  <span className="hidden md:inline">Reunir</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Top-Center: Compact Synchronized YouTube Player */}
        <YouTubeSyncPlayer
          music={roomState?.music || null}
          role={role}
          onControlMusic={onControlMusic}
          onOpenMusicTab={() => {
            setDockCollapsed(false);
            setGmTab('music');
          }}
        />

        {/* Top-Right: Camera Presets & Compact Smart Dice Roller */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 max-w-full ml-auto">
          {/* Alternância principal: mesa tática ou exploração livre */}
          <div className="flex items-center p-0.5 bg-[#12161e]/95 border border-stone-700/60 rounded-xl shadow-sm text-xs">
            <button
              type="button"
              disabled={toolMode === 'game' && Boolean(roomState?.combat?.active)}
              onClick={() => onSetToolMode('interact')}
              aria-pressed={toolMode !== 'game'}
              title={
                toolMode === 'game' && roomState?.combat?.active
                  ? 'Modo Game mantido fixo durante a batalha'
                  : 'Modo Tabuleiro: seleção e movimentação tática'
              }
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                toolMode !== 'game'
                  ? 'bg-amber-500/25 text-amber-300 font-semibold'
                  : 'text-stone-300 hover:text-white hover:bg-[#1f2633]'
              }`}
            >
              Tabuleiro
            </button>
            <span className="h-4 w-px bg-stone-700/80" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSetToolMode('game')}
              aria-pressed={toolMode === 'game'}
              title="Modo Game · W/S para andar, A/D para girar e Shift para correr. Com arco ou magia, mire com o botão direito e segure e solte o esquerdo para disparar. Use 1–4 para trocar de magia."
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                toolMode === 'game'
                  ? 'bg-emerald-500/25 text-emerald-300 font-semibold'
                  : 'text-stone-300 hover:text-white hover:bg-[#1f2633]'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              Game
            </button>
          </div>

          {/* Segmented Camera Presets */}
          <div className="flex items-center p-0.5 bg-[#12161e]/95 border border-stone-700/60 rounded-xl shadow-sm text-xs">
            {(role === 'gm' || playerPhotoMode) && toolMode !== 'game' && (
              <>
                <button
                  type="button"
                  onClick={() => onCameraPreset('top')}
                  title="Visão Superior do Topo"
                  className="px-2 py-1 text-stone-300 hover:text-white hover:bg-[#1f2633] rounded-lg transition-colors cursor-pointer"
                >
                  Topo
                </button>
                <button
                  type="button"
                  onClick={() => onCameraPreset('dramatic')}
                  title="Visão Imersiva em 3D"
                  className="px-2 py-1 text-stone-300 hover:text-white hover:bg-[#1f2633] rounded-lg transition-colors cursor-pointer"
                >
                  3D
                </button>
              </>
            )}
            {onChangeFollowCamera && !(role === 'player' && playerPhotoMode) && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onChangeFollowCamera(
                      toolMode !== 'game' && followCameraMode === 'shoulder' ? 'none' : 'shoulder'
                    )
                  }
                  aria-pressed={followCameraMode === 'shoulder'}
                  title={
                    toolMode === 'game'
                      ? 'Câmera no ombro: WASD para andar, Shift para correr e mouse direito para olhar'
                      : 'Câmera no ombro (3ª pessoa) seguindo o personagem selecionado (clique novamente para voltar à câmera livre)'
                  }
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                    followCameraMode === 'shoulder'
                      ? 'bg-amber-500/25 text-amber-300 font-semibold'
                      : 'text-stone-300 hover:text-white hover:bg-[#1f2633]'
                  }`}
                >
                  Ombro
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeFollowCamera(
                      toolMode !== 'game' && followCameraMode === 'first-person'
                        ? 'none'
                        : 'first-person'
                    )
                  }
                  aria-pressed={followCameraMode === 'first-person'}
                  title={
                    toolMode === 'game'
                      ? 'Câmera em 1ª pessoa: WASD para andar, Shift para correr e mouse direito para olhar'
                      : 'Câmera em 1ª pessoa pelos olhos do personagem (clique novamente para voltar à câmera livre)'
                  }
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    followCameraMode === 'first-person'
                      ? 'bg-amber-500/25 text-amber-300 font-semibold'
                      : 'text-stone-300 hover:text-white hover:bg-[#1f2633]'
                  }`}
                >
                  1ª Pessoa
                </button>
              </>
            )}
            {role === 'player' && onTogglePlayerPhotoMode && (
              <>
                {playerPhotoMode && onCapturePhoto && (
                  <button
                    type="button"
                    onClick={onCapturePhoto}
                    title="Salvar foto (PNG) da visão atual da câmera"
                    className="px-2 py-1 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    📸 Foto
                  </button>
                )}
                <button
                  type="button"
                  onClick={onTogglePlayerPhotoMode}
                  aria-pressed={playerPhotoMode}
                  title={
                    playerPhotoMode
                      ? 'Sair do Modo Câmera e voltar para o seu personagem'
                      : 'Ativar Modo Câmera Livre (desvincula do personagem para observar em 3D/Topo e tirar fotos)'
                  }
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    playerPhotoMode
                      ? 'bg-sky-500/30 text-sky-200 font-semibold border border-sky-400/50'
                      : 'text-sky-300 hover:text-white hover:bg-[#1f2633]'
                  }`}
                >
                  {playerPhotoMode ? 'Sair Câmera' : '📷 Câmera'}
                </button>
              </>
            )}
          </div>

          {/* Compact Smart Dice Roller */}
          <div className="relative flex items-center">
            <div className="flex items-center p-0.5 bg-[#12161e]/95 border border-stone-700/60 rounded-xl shadow-sm">
              <button
                type="button"
                onClick={() => onRollDice(20, diceModifier)}
                title={`Rolar d20 ${diceModifier !== 0 ? (diceModifier > 0 ? `+${diceModifier}` : `${diceModifier}`) : ''}`}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold font-mono text-stone-200 hover:text-amber-300 hover:bg-[#1c2230] rounded-lg transition-colors cursor-pointer"
              >
                <DieShapeIcon sides={20} className="w-4 h-4 text-amber-400" strokeColor="#d1ad69" />
                <span>d20{diceModifier !== 0 ? (diceModifier > 0 ? `+${diceModifier}` : diceModifier) : ''}</span>
              </button>

              <button
                type="button"
                onClick={() => setDicePaletteOpen(!dicePaletteOpen)}
                title="Abrir painel com outros dados (d4..d100) e modificadores"
                className={`p-1 text-stone-400 hover:text-stone-200 hover:bg-[#1c2230] rounded-lg transition-colors cursor-pointer border-l border-stone-800 ${
                  dicePaletteOpen ? 'bg-[#1c2230] text-amber-400' : ''
                }`}
              >
                <ChevronDown className="w-3 h-3" />
              </button>

              {/* Latest Roll Pill (Clickable) */}
              {latestRoll && (() => {
                const rollCount = latestRoll.count || 1;
                const modStr =
                  latestRoll.modifier !== 0
                    ? latestRoll.modifier > 0
                      ? `+${latestRoll.modifier}`
                      : `${latestRoll.modifier}`
                    : '';
                const formula = `${rollCount}d${latestRoll.die}${modStr}`;
                return (
                  <button
                    type="button"
                    onClick={() => setShowDiceLog((prev) => !prev)}
                    className={`ml-1 px-2 py-0.5 text-xs font-mono font-bold rounded-lg border transition-all cursor-pointer ${
                      rollCount === 1 && latestRoll.result === 20 && latestRoll.die === 20
                        ? 'bg-emerald-950/80 border-emerald-500/80 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
                        : rollCount === 1 && latestRoll.result === 1 && latestRoll.die === 20
                        ? 'bg-rose-950/80 border-rose-500/80 text-rose-300'
                        : 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                    }`}
                    title={`${latestRoll.userName}${latestRoll.label ? ` (${latestRoll.label})` : ''} rolou ${formula} = ${latestRoll.total}. Clique para ver o histórico.`}
                  >
                    <span className="text-[10px] text-stone-400 font-normal mr-1">
                      {latestRoll.userName.slice(0, 8)} · {formula}:
                    </span>
                    <span>{latestRoll.total}</span>
                  </button>
                );
              })()}

              {/* Botão de Histórico de Rolagens */}
              <button
                type="button"
                onClick={() => setShowDiceLog((prev) => !prev)}
                title="Log da mesa: rolagens e movimentos bloqueados"
                className={`ml-1 flex items-center gap-1 px-2 py-1 text-xs rounded-lg transition-colors cursor-pointer border ${
                  showDiceLog
                    ? 'bg-amber-500/30 border-amber-400 text-amber-300 font-bold'
                    : 'bg-[#161c28] border-stone-800 text-stone-400 hover:text-stone-200 hover:bg-stone-800'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Log</span>
                <span className="font-mono text-[10px] text-stone-400">
                  ({(roomState?.recentRolls?.length || 0) + blockedMovementLog.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowAIAssistant(true)}
                title="Abrir assistente de IA para sessões, cenários e fichas"
                className="ml-1 flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-950/30 px-2 py-1 text-xs text-violet-200 transition-colors hover:bg-violet-900/50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>IA</span>
              </button>
            </div>

            {/* Floating Dice Palette Dropdown */}
            {dicePaletteOpen && (
              <div className="absolute top-full right-0 mt-1.5 p-2.5 bg-[#0e121a]/98 backdrop-blur-md border border-stone-700/80 rounded-2xl shadow-2xl z-50 w-64 text-stone-200 animate-fade-in">
                <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-stone-800 text-xs font-semibold text-stone-300">
                  <span className="flex items-center gap-1.5 text-amber-400">
                    <Dices className="w-3.5 h-3.5" />
                    <span>Rolar Dados</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setDicePaletteOpen(false)}
                    className="text-stone-500 hover:text-stone-200 text-xs cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                {/* Dice Grid com ícone fiel de cada dado (d4, d6, d8, d10, d12, d20, d100) */}
                <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                  {[4, 6, 8, 10, 12, 20, 100].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        onRollDice(d, diceModifier);
                        setDicePaletteOpen(false);
                      }}
                      className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-mono font-bold bg-[#161c28] hover:bg-amber-500 hover:text-stone-950 border border-stone-700/60 rounded-lg transition-all cursor-pointer text-center"
                    >
                      <DieShapeIcon sides={d} className="w-5 h-5" />
                      <span>d{d}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      onRollDice(20, diceModifier);
                      setDicePaletteOpen(false);
                    }}
                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-mono font-bold bg-amber-600/80 hover:bg-amber-500 text-stone-950 rounded-lg transition-all cursor-pointer text-center shadow-sm"
                  >
                    <DieShapeIcon sides={20} className="w-5 h-5" strokeColor="#1b1916" fillColor="rgba(255,255,255,0.2)" />
                    <span>d20★</span>
                  </button>
                </div>

                {/* Quick Modifiers */}
                <div className="flex items-center justify-between gap-1 text-[11px] pt-1.5 border-t border-stone-800">
                  <span className="text-stone-400">Modif:</span>
                  <div className="flex items-center gap-1">
                    {[-2, -1, 0, 1, 2, 3, 5].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDiceModifier(m)}
                        className={`w-6 h-6 rounded flex items-center justify-center font-mono text-[10px] cursor-pointer transition-colors ${
                          diceModifier === m
                            ? 'bg-amber-500 text-stone-950 font-bold'
                            : 'bg-[#161c28] text-stone-300 hover:bg-stone-700'
                        }`}
                      >
                        {m > 0 ? `+${m}` : m}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal / Painel Flutuante do Histórico de Rolagens */}
      {showDiceLog && (
        <div className="fixed top-14 right-4 w-88 max-w-[calc(100vw-2rem)] max-h-[75vh] bg-[#0e121a]/98 backdrop-blur-md border border-stone-700/80 rounded-2xl shadow-2xl z-50 flex flex-col pointer-events-auto animate-fade-in text-stone-200">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-stone-800">
            <div className="flex items-center gap-2">
              <ScrollText className="w-4 h-4 text-amber-400" />
              <span className="font-display text-xs font-bold text-stone-200">
                Log da Mesa
              </span>
              <span className="font-mono text-[11px] text-stone-400 px-1.5 py-0.5 bg-[#161c28] rounded border border-stone-800">
                {(roomState?.recentRolls?.length || 0) + blockedMovementLog.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowDiceLog(false)}
              className="p-1 text-stone-400 hover:text-stone-200 hover:bg-[#1a2230] rounded-lg transition-colors cursor-pointer text-xs"
              title="Fechar histórico"
            >
              ✕
            </button>
          </div>

          {/* Table activity log */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 scrollbar-thin">
            {blockedMovementLog.length > 0 && (
              <>
                <div className="px-1 pt-1 text-[10px] font-semibold uppercase tracking-wide text-rose-300">
                  Movimentos bloqueados
                </div>
                {blockedMovementLog.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-rose-500/25 bg-rose-950/20 p-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stone-200">
                        <Shield className="h-3.5 w-3.5 shrink-0 text-rose-300" />
                        <span className="truncate">{entry.characterName}</span>
                      </span>
                      <span className="shrink-0 text-[10px] font-mono text-stone-500">
                        {new Date(entry.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-rose-200/80">
                      Movimento bloqueado em ({entry.targetX}, {entry.targetZ})
                    </div>
                  </div>
                ))}
                {roomState?.recentRolls?.length ? (
                  <div className="px-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                    Rolagens
                  </div>
                ) : null}
              </>
            )}
            {roomState?.recentRolls?.length ? (
              roomState.recentRolls.map((r, i) => {
                const rollCount = r.count || 1;
                const isCritSuccess = rollCount === 1 && r.die === 20 && r.result === 20;
                const isCritFail = rollCount === 1 && r.die === 20 && r.result === 1;
                const timeStr = r.timestamp
                  ? new Date(r.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                  : '';
                return (
                  <div
                    key={r.id || `${r.timestamp}-${i}`}
                    className={`flex items-center justify-between p-2 rounded-xl border transition-colors ${
                      isCritSuccess
                        ? 'bg-emerald-950/40 border-emerald-500/60 shadow-[0_0_10px_rgba(16,185,129,0.15)]'
                        : isCritFail
                        ? 'bg-rose-950/40 border-rose-500/60 shadow-[0_0_10px_rgba(244,63,94,0.15)]'
                        : 'bg-[#141923]/90 border-stone-800 hover:border-stone-700'
                    }`}
                  >
                    <div className="flex flex-col min-w-0 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: r.color || '#f59e0b' }}
                        />
                        <span className="text-xs font-semibold text-stone-200 truncate">
                          {r.userName}
                        </span>
                        {r.label && (
                          <span className="text-[10px] text-amber-300/90 truncate">
                            · {r.label}
                          </span>
                        )}
                        {timeStr && (
                          <span className="text-[10px] font-mono text-stone-500 shrink-0">
                            {timeStr}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-stone-400 font-mono mt-0.5 flex flex-wrap items-center gap-1">
                        <span>{rollCount}d{r.die}</span>
                        {r.modifier !== 0 && (
                          <span className={r.modifier > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.modifier > 0 ? `+${r.modifier}` : r.modifier}
                          </span>
                        )}
                        <span className="text-stone-600">·</span>
                        <span className="text-stone-400">
                          {r.rolls && r.rolls.length > 1
                            ? `[${r.rolls.join('+')}] = ${r.result}`
                            : `base [${r.result}]`}
                        </span>
                        {isCritSuccess && (
                          <span className="text-[10px] font-bold text-emerald-400 px-1 py-0.5 bg-emerald-950/80 rounded border border-emerald-500/40 ml-1">
                            CRÍTICO! 🎯
                          </span>
                        )}
                        {isCritFail && (
                          <span className="text-[10px] font-bold text-rose-400 px-1 py-0.5 bg-rose-950/80 rounded border border-rose-500/40 ml-1">
                            FALHA! 💀
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center">
                      <span
                        className={`text-base font-mono font-bold px-2 py-0.5 rounded-lg border ${
                          isCritSuccess
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                            : isCritFail
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                            : 'bg-stone-900 text-amber-300 border-stone-700'
                        }`}
                      >
                        {r.total}
                      </span>
                    </div>
                  </div>
                );
              })
            ) : blockedMovementLog.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-500">
                <Dices className="w-6 h-6 mx-auto mb-2 text-stone-600 opacity-60" />
                <p>Nenhuma rolagem ou movimento bloqueado nesta sessão.</p>
                <p className="text-[11px] text-stone-600 mt-1">Use o botão de d20 no topo ou na ficha.</p>
              </div>
            ) : null}
          </div>
        </div>
      )}


      {/* Transient Error / Hover & Ruler Distance Readout */}
      <div className="flex flex-col items-center gap-2 pointer-events-none">
        {errorToast && (
          <div className="px-4 py-2 bg-rose-950/95 border border-rose-500/60 text-rose-200 text-xs rounded-lg shadow-lg">
            {errorToast}
          </div>
        )}
        {rulerDist && (
          <div className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-1.5 bg-[#12161e]/95 border border-cyan-500/60 text-cyan-200 text-xs font-mono-tabular rounded-lg shadow-lg">
            <Ruler className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>
              <strong>{rulerDist.feet} ft</strong> · {rulerDist.cells}{' '}
              {rulerDist.cells === 1 ? 'casa' : 'casas'} · {rulerDist.meters} m
              {rulerDist.elevationDiffFeet > 0 && (
                <span className="text-amber-300"> · Δ{rulerDist.elevationDiffFeet} ft alt</span>
              )}
            </span>
            <span className="text-stone-400 text-[11px] hidden sm:inline">
              ({rulerDist.ruleLabel})
            </span>
            <button
              type="button"
              onClick={onClearRuler}
              className="ml-1 px-1.5 py-0.5 text-[11px] bg-[#1a2230] hover:bg-stone-700 border border-stone-600 rounded text-stone-200 cursor-pointer"
            >
              Limpar
            </button>
          </div>
        )}
        {hoverInfo && hoverInfo.distanceCells !== null && hoverInfo.distanceCells > 0 && (
          <div className="px-3.5 py-1.5 bg-[#12161e]/95 border border-sky-500/50 text-sky-300 text-xs font-mono-tabular rounded-lg shadow-md">
            Movimento: {hoverInfo.distanceCells} {hoverInfo.distanceCells === 1 ? 'casa' : 'casas'} ·{' '}
            {(hoverInfo.distanceCells * 1.5).toFixed(1)} m ({hoverInfo.distanceCells * 5} ft)
          </div>
        )}
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        ref={bottomDockRef}
        className={`flex flex-col w-full pointer-events-none ${
          dockCollapsed ? 'items-start md:items-center' : 'items-center'
        }`}
      >
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 py-1 bg-[#12161e]/95 border border-stone-700/70 rounded-t-lg text-xs text-stone-300 hover:text-amber-400 transition-colors cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>
            {dockCollapsed ? (
              <>
                <span className="sm:hidden">Painel</span>
                <span className="hidden sm:inline">Mostrar Painel (H)</span>
              </>
            ) : (
              <>
                <span className="sm:hidden">Ocultar</span>
                <span className="hidden sm:inline">Ocultar Painel (H)</span>
              </>
            )}
          </span>
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto min-h-0 w-full max-w-[1000px] max-h-[45dvh] overflow-y-auto bg-[#12161e]/95 border border-stone-700/70 rounded-xl shadow-2xl p-2 sm:p-3 lg:max-h-[50dvh]">
            {role === 'gm' ? (
              <div>
                {/* GM Top Mode & Tab Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-stone-800">
                  <div className="flex flex-wrap items-center gap-1 p-0.5 bg-[#0b0e14] rounded-lg border border-stone-800 max-w-full">
                    <button
                      type="button"
                      onClick={() => onSetToolMode('interact')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'interact'
                          ? 'bg-amber-600 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <MousePointer className="w-3.5 h-3.5" />
                      <span>Mover Miniaturas</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetToolMode(toolMode === 'select' ? 'interact' : 'select')}
                      title="Arraste um retângulo no mapa para selecionar vários objetos ou personagens ao mesmo tempo (respeita a camada ativa)"
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'select'
                          ? 'bg-emerald-500 text-stone-950 font-semibold'
                          : 'text-emerald-300 hover:text-white'
                      }`}
                    >
                      <Box className="w-3.5 h-3.5" />
                      <span>Selecionar Área</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetToolMode('sculpt');
                        setGmTab('map');
                        onCameraPreset('top');
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'sculpt'
                          ? 'bg-emerald-600 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Hammer className="w-3.5 h-3.5" />
                      <span>Esculpir Mapa</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetToolMode('annotate');
                        onSelectAnnotation(null);
                        setGmTab('annotations');
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'annotate'
                          ? 'bg-purple-500 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Marcadores 3D</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetToolMode(toolMode === 'measure' ? 'interact' : 'measure')}
                      title="Medir distancia na grade (Atalho: M)"
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'measure'
                          ? 'bg-cyan-500 text-stone-950'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Ruler className="w-3.5 h-3.5" />
                      <span>Regua (M)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetToolMode(toolMode === 'attack' ? 'interact' : 'attack')}
                      title="Atacar inimigo: selecione seu personagem (opcional) e clique no alvo"
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        toolMode === 'attack'
                          ? 'bg-rose-500 text-stone-950 font-semibold'
                          : 'text-rose-300 hover:text-white'
                      }`}
                    >
                      <Swords className="w-3.5 h-3.5" />
                      <span>Atacar</span>
                    </button>
                    <div className="relative">
                      <button
                        ref={quickActivityBtnRef}
                        type="button"
                        onClick={() => setQuickActivityOpen((open) => !open)}
                        title="Colocar rapidamente uma loja, forja, pesca, mineração, pomar ou fogueira"
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${quickActivityOpen ? 'bg-emerald-500 text-stone-950' : 'text-emerald-300 hover:bg-[#1d2432] hover:text-white'}`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Locais</span>
                      </button>
                      {quickActivityOpen && quickActivityPos && typeof document !== 'undefined' && createPortal(
                        <div
                          data-quick-activity-menu="true"
                          style={{ left: quickActivityPos.left, bottom: quickActivityPos.bottom }}
                          className="pointer-events-auto fixed z-[140] grid w-56 grid-cols-2 gap-1 rounded-xl border border-emerald-700/50 bg-[#101620]/98 p-2 shadow-2xl"
                        >
                          <div className="col-span-2 px-1 pb-1 text-[10px] text-stone-400">Criar um ponto funcional perto do cursor</div>
                          {QUICK_ACTIVITY_STATIONS.map((station) => (
                            <button
                              key={station.kind}
                              type="button"
                              onClick={() => spawnQuickActivity(station.assetId, station.kind, station.name)}
                              className="flex items-center gap-2 rounded-lg border border-stone-700/70 bg-[#171e28] px-2 py-2 text-left text-xs text-stone-200 hover:border-emerald-500/50 hover:bg-emerald-950/50 cursor-pointer"
                            >
                              <span>{station.emoji}</span>
                              <span>{station.label}</span>
                            </button>
                          ))}
                        </div>,
                        document.body
                      )}
                    </div>

                    <span className="h-4 w-px bg-stone-800 mx-0.5" aria-hidden="true" />

                    <button
                      type="button"
                      disabled={!canUndo}
                      onClick={onUndo}
                      title={undoLabel ? `Desfazer: ${undoLabel} (Ctrl+Z)` : 'Desfazer edicao do mapa (Ctrl+Z)'}
                      aria-label="Desfazer (Ctrl+Z)"
                      className="flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md text-stone-200 hover:bg-[#1d2432] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Undo2 className="w-3.5 h-3.5 text-amber-300" />
                      <span className="hidden md:inline text-[11px] font-mono-tabular">Ctrl+Z</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canRedo}
                      onClick={onRedo}
                      title={redoLabel ? `Refazer: ${redoLabel} (Ctrl+Y)` : 'Refazer edicao do mapa (Ctrl+Y)'}
                      aria-label="Refazer (Ctrl+Y)"
                      className="flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md text-stone-200 hover:bg-[#1d2432] disabled:opacity-35 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Redo2 className="w-3.5 h-3.5 text-sky-300" />
                      <span className="hidden md:inline text-[11px] font-mono-tabular">Ctrl+Y</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto">
                    {[
                      { id: 'map', label: '🗺️ Mapa' },
                      { id: 'minis', label: '🧱 Objetos 3D' },
                      { id: 'scale', label: selectedMini ? `📐 Ajustar: ${selectedMini.name}` : '📐 Ajustar' },
                      { id: 'annotations', label: '📍 Portais & Marcadores' },
                      { id: 'music', label: '🎵 Música' },
                      { id: 'players', label: '👥 Mesa' },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setGmTab(tab.id as typeof gmTab)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          gmTab === tab.id
                            ? 'bg-[#222938] text-amber-300 border border-amber-500/40'
                            : 'text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Dica contextual rápida da ferramenta ativa para novos usuários */}
                <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#0b0e14]/90 border border-stone-800/80 px-2.5 py-1 text-[11px] text-stone-400">
                  <span>
                    {toolMode === 'interact' &&
                      '💡 Clique para selecionar · WASD/Setas movem · Q/E giram · Shift+Clique soma seleção · Botão direito gira a câmera'}
                    {toolMode === 'select' &&
                      '💡 Arraste um retângulo no mapa para selecionar vários itens · WASD move o grupo · Q/E gira o grupo · Ctrl+C / Ctrl+V copia e cola'}
                    {toolMode === 'sculpt' &&
                      '💡 Clique e arraste no tabuleiro para pintar terreno, elevação ou blocos invisíveis de colisão · Ctrl+Z desfaz'}
                    {toolMode === 'annotate' &&
                      '💡 Clique no mapa para criar um portal ou marcador · Arraste ou use WASD para mover · Delete apaga'}
                    {toolMode === 'measure' &&
                      '💡 Clique e arraste entre duas casas para medir distância (atalho: M)'}
                    {toolMode === 'attack' &&
                      '💡 Clique em um inimigo ou ponto do mapa para disparar o feixe de ataque com explosão'}
                  </span>
                </div>

                {/* Active Measurement Rules Bar for GM */}
                {toolMode === 'measure' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-cyan-500/30">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-cyan-300 mr-1">
                        Regra da Regua:
                      </span>
                      {MEASURE_RULES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          title={r.shortDesc}
                          onClick={() => onSetMeasureRule(r.id)}
                          className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                            measureRule === r.id
                              ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200 font-medium'
                              : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSetMeasureSnap(!measureSnap)}
                        title="Alternar encaixe na grade 1x1 (ou segure Shift)"
                        className={`px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                          measureSnap
                            ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200'
                            : 'bg-[#181d27] border-stone-700 text-stone-300'
                        }`}
                      >
                        {measureSnap ? 'Encaixe: Grade 1x1' : 'Encaixe: Livre'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSetMeasureShare(!measureShare)}
                        title="Mostrar sua linha de medicao para todos na sala"
                        className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                          measureShare
                            ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                            : 'bg-[#181d27] border-stone-700 text-stone-400'
                        }`}
                      >
                        {measureShare ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{measureShare ? 'Visivel na Mesa' : 'Apenas Voce'}</span>
                      </button>

                      {localRuler && (
                        <button
                          type="button"
                          onClick={onClearRuler}
                          className="px-2.5 py-1 text-xs bg-[#181d27] hover:bg-stone-700 border border-stone-600 rounded-lg text-stone-200 cursor-pointer"
                        >
                          Limpar (Esc)
                        </button>
                      )}

                      <span className="text-[11px] text-stone-400">
                        Clique e arraste no tabuleiro 3D
                      </span>
                    </div>
                  </div>
                )}

                {/* GM Tab: Map & Terrain Sculpting */}
                {gmTab === 'map' && (
                  <div className="space-y-2">
                    {/* Seletor compacto de Céu, Clima & Interiores (abre modal dedicado) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-stone-800/80">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-stone-400">
                          Céu & Ambiente:
                        </span>
                        {(() => {
                          const envLabels: Record<SceneEnvironment, string> = {
                            starry: '🌌 Estrelado',
                            sunny: '☀️ Ensolarado',
                            sunset: '🌅 Pôr do Sol',
                            sinister: '🕯️ Sinistro',
                            fog: '🌫️ Névoa',
                            snow: '❄️ Neve',
                            volcano: '🌋 Vulcão',
                            hurricane: '🌀 Furacão',
                            'interior-wood': '🏠 Casa / Taverna',
                            'interior-mansion': '🖼️ Mansão',
                            'interior-castle': '🏰 Castelo',
                          };
                          const currentEnv = (roomState?.environment || 'starry') as SceneEnvironment;
                          return (
                            <button
                              type="button"
                              onClick={() => setShowEnvironmentModal(true)}
                              title="Escolher céu, clima ou interior pré-renderizado"
                              className="flex items-center gap-2 px-3 py-1 text-xs font-semibold rounded-lg border border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer"
                            >
                              <span>{envLabels[currentEnv] || '🌌 Estrelado'}</span>
                              <ChevronDown className="w-3.5 h-3.5 text-amber-300" />
                            </button>
                          );
                        })()}
                      </div>
                      <span className="text-[10px] text-stone-500 hidden sm:inline">
                        8 céus & climas · 3 interiores (Casa, Mansão, Castelo)
                      </span>
                    </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(() => {
                        const activeTerrain =
                          TERRAINS.find((t) => t.id === sculptBrush.terrain) || TERRAINS[0];
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() => setShowTerrainModal(true)}
                              title="Abrir seletor de terrenos e preenchimento do chão"
                              className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60 transition-colors cursor-pointer"
                            >
                              <span
                                className="w-3 h-3 rounded-sm shrink-0 border border-white/30"
                                style={{ background: activeTerrain.previewBg }}
                              />
                              <span>Terreno: {activeTerrain.label}</span>
                              <ChevronDown className="w-3.5 h-3.5 text-emerald-300" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowTerrainModal(true)}
                              title="Escolher textura e preencher todo o chão do mapa"
                              className="flex items-center gap-1.5 rounded-lg border border-amber-500/60 bg-amber-600/20 px-2.5 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-600/35 cursor-pointer"
                            >
                              <span>Preencher chão...</span>
                            </button>
                          </>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => {
                          onSetToolMode('sculpt');
                          onSetSculptBrush({ ...sculptBrush, erase: !sculptBrush.erase });
                        }}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                          sculptBrush.erase
                            ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                            : 'border-stone-700/70 bg-[#181d27] text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        <span>Apagar</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-700/70 bg-[#181d27] px-2 py-1">
                        <span className="text-xs font-medium text-amber-300">Tamanho do tabuleiro</span>
                        <label className="flex items-center gap-1 text-[11px] text-stone-400">
                          Colunas
                          <input
                            type="number"
                            min={4}
                            max={32}
                            value={boardCols}
                            onChange={(e) => setBoardCols(e.target.value)}
                            className="w-14 rounded border border-stone-700 bg-[#0b0e14] px-1.5 py-1 text-center text-stone-100"
                            aria-label="Quantidade de colunas do tabuleiro"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[11px] text-stone-400">
                          Linhas
                          <input
                            type="number"
                            min={4}
                            max={32}
                            value={boardRows}
                            onChange={(e) => setBoardRows(e.target.value)}
                            className="w-14 rounded border border-stone-700 bg-[#0b0e14] px-1.5 py-1 text-center text-stone-100"
                            aria-label="Quantidade de linhas do tabuleiro"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => onResizeBoard(Number(boardCols), Number(boardRows))}
                          className="rounded bg-amber-600 px-2 py-1 text-[11px] font-semibold text-stone-950 transition-colors hover:bg-amber-500"
                        >
                          Aplicar
                        </button>
                      </div>

                      <div className="flex items-center gap-1 bg-[#181d27] border border-stone-700/70 rounded-lg px-2 py-1">
                        <span className="text-xs text-stone-400">Altura:</span>
                        {[0, 1, 2, 3, 4].map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => {
                              onSetToolMode('sculpt');
                              onSetSculptBrush({ ...sculptBrush, elevation: lvl, erase: false });
                            }}
                            className={`w-6 h-6 text-xs font-mono-tabular rounded transition-colors cursor-pointer ${
                              sculptBrush.elevation === lvl
                                ? 'bg-emerald-600 text-stone-950 font-semibold'
                                : 'text-stone-300 hover:bg-stone-700'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onSetToolMode('sculpt');
                          onSetSculptBrush({
                            ...sculptBrush,
                            collisionOnly: !sculptBrush.collisionOnly,
                            erase: false,
                          });
                        }}
                        title="Pinte no tabuleiro para criar um bloco invisível que bloqueia personagens. Use Apagar para remover a colisão."
                        aria-pressed={sculptBrush.collisionOnly}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          sculptBrush.collisionOnly
                            ? 'border-rose-500 bg-rose-950/60 text-rose-200'
                            : 'border-stone-700/70 bg-[#181d27] text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        <Shield className="h-3.5 w-3.5" />
                        <span>Bloco invisível de colisão</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetShowCollisionAreas(!showCollisionAreas)}
                        title="Mostrar ou ocultar, apenas para o Mestre, as áreas de colisão das casas e objetos."
                        aria-pressed={showCollisionAreas}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                          showCollisionAreas
                            ? 'border-rose-500/70 bg-rose-950/50 text-rose-200'
                            : 'border-stone-700/70 bg-[#181d27] text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        {showCollisionAreas ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                        <span>{showCollisionAreas ? 'Ocultar colisões' : 'Ver colisões'}</span>
                      </button>
                      {showCollisionAreas && (
                        <button
                          type="button"
                          onClick={() => {
                            onSetToolMode('sculpt');
                            onSetSculptBrush({
                              ...sculptBrush,
                              collisionOnly: true,
                              erase: true,
                            });
                          }}
                          title="Pinte sobre uma casa translúcida para remover somente sua colisão."
                          className="flex items-center gap-1.5 rounded-lg border border-rose-500/70 bg-rose-950/50 px-2.5 py-1.5 text-xs text-rose-200 transition-colors hover:bg-rose-900/60 cursor-pointer"
                        >
                          <Eraser className="h-3.5 w-3.5" />
                          <span>Apagar colisão</span>
                        </button>
                      )}
                      {showCollisionAreas && onPaintTile && (() => {
                        const blocked = Object.values(roomState?.tiles || {}).filter(
                          (t) => t.collision === true
                        );
                        const invisible = blocked.filter((t) => t.terrain === 'void');
                        return (
                          <>
                            <button
                              type="button"
                              disabled={invisible.length === 0}
                              onClick={() => {
                                if (!window.confirm(`Apagar ${invisible.length} bloco(s) invisível(is)?`)) return;
                                invisible.forEach((t) => onPaintTile({ ...t, collision: false }));
                              }}
                              className="flex items-center gap-1.5 rounded-lg border border-rose-500/70 bg-rose-950/50 px-2.5 py-1.5 text-xs text-rose-200 hover:bg-rose-900/60 disabled:opacity-40 cursor-pointer"
                            >
                              <Eraser className="h-3.5 w-3.5" />
                              <span>Apagar só invisíveis ({invisible.length})</span>
                            </button>
                            <button
                              type="button"
                              disabled={blocked.length === 0}
                              onClick={() => {
                                if (!window.confirm(`Remover colisão de ${blocked.length} bloco(s)?`)) return;
                                blocked.forEach((t) => onPaintTile({ ...t, collision: false }));
                              }}
                              className="flex items-center gap-1.5 rounded-lg border border-stone-700/70 bg-[#181d27] px-2.5 py-1.5 text-xs text-stone-300 hover:border-stone-500 disabled:opacity-40 cursor-pointer"
                            >
                              <span>Limpar todas colisões ({blocked.length})</span>
                            </button>
                          </>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => {
                          setGmTab('minis');
                          setAssetSourceView('import');
                          onSetToolMode('interact');
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700/70 rounded-lg text-sky-300 cursor-pointer"
                      >
                        <Box className="w-3.5 h-3.5" />
                        <span>Importar Personagem / Objeto 3D</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onChangePreset('demo_world');
                          showToast('Grande Vale Completo (32×32) carregado com todos os interiores reais (Taverna, Cabana de Caça, Chalé), Costa e Vila!');
                        }}
                        title="Carregar o Grande Vale Completo 32×32 (Pesca, Mineração, Caça, Loja/Ferreiro RE4, 7 NPCs, Ruínas & Dragão) com interiores reais para todas as casas!"
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold rounded-lg shadow cursor-pointer transition-colors"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Mundo Completo (Tudo em 1)</span>
                      </button>

                      <select
                        value={roomState?.presetName || 'blank'}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.startsWith('saved:')) {
                            onLoadScenario?.(val.slice(6));
                          } else {
                            onChangePreset(val as MapPresetId);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs bg-[#181d27] border border-stone-700/70 rounded-lg text-amber-300 focus:outline-none"
                      >
                        {savedScenarios.length > 0 && (
                          <optgroup label="── Meus Cenários Salvos ──">
                            {savedScenarios.map((sc) => (
                              <option key={sc.id} value={`saved:${sc.id}`}>
                                🗺️ {sc.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="── Cenários Prontos 3D ──">
                          {MAP_PRESET_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </optgroup>
                      </select>

                      <button
                        type="button"
                        onClick={() => {
                          setNewScenarioName(
                            `Cenário ${new Date().toLocaleDateString('pt-BR')} ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                          );
                          setNewScenarioDesc('');
                          setShowSaveScenarioModal(true);
                        }}
                        title="Salvar este mapa completo (elevação, pisos, props 3D, música)"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-semibold rounded-lg shadow cursor-pointer transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Salvar Cenário</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowScenarioManagerModal(true)}
                        title="Gerenciar cenários salvos, importar e exportar JSON"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700/70 rounded-lg text-amber-300 cursor-pointer"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Cenários ({savedScenarios.length})</span>
                      </button>

                      <span className="h-5 w-px bg-stone-800 mx-1 hidden sm:inline-block" aria-hidden="true" />

                      {charCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('Deseja remover todos os personagens e monstros do tabuleiro, mantendo todo o cenário e construções 3D?')) {
                              onClearCharacters?.();
                              showToast('Tabuleiro limpo: todos os personagens foram removidos!');
                            }
                          }}
                          title="Remover todos os personagens e monstros do tabuleiro, mantendo cenário e props intactos"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 rounded-lg text-rose-300 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Limpar Personagens ({charCount})</span>
                        </button>
                      )}

                      {propCount > 0 && onClearSceneProps && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Remover todos os ${propCount} objetos 3D de cenário deste mapa? (Dá para desfazer com Ctrl+Z)`)) {
                              onClearSceneProps();
                              showToast('Todos os objetos 3D deste mapa foram removidos!');
                            }
                          }}
                          title="Remover todos os modelos/objetos 3D de cenário da cena atual"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 rounded-lg text-rose-300 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Limpar Objetos 3D ({propCount})</span>
                        </button>
                      )}

                      {onResetSceneFromScratch && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm('Zerar TODO este mapa (terreno, objetos 3D, personagens, colisões e portais) para começar do zero? (Dá para desfazer com Ctrl+Z)')) {
                              onResetSceneFromScratch();
                              showToast('Mapa zerado do zero!');
                            }
                          }}
                          title="Deletar tudo neste mapa e começar do zero"
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-red-950/80 hover:bg-red-900 border border-red-500/50 rounded-lg text-red-200 font-semibold cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Zerar Tudo (do zero)</span>
                        </button>
                      )}
                    </div>
                  </div>
                  </div>
                )}

                {/* GM Tab: imports do Drive ou de arquivo local */}
                {gmTab === 'minis' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 p-0.5 bg-[#0b0e14] border border-stone-800 rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setCatalogMode('table');
                            setCatalogFilter('character');
                            setPreviewCatalogId(CURATED_3D_CATALOG[0]?.id || '');
                            setPreviewFinish(CURATED_3D_CATALOG[0]?.finish || 'original');
                            setShowCatalogModal(true);
                          }}
                          className="flex items-center gap-1.5 px-3 py-1 text-xs rounded-md bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-bold cursor-pointer transition-colors"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          <span>Catálogo 3D & Modulares</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAssetSourceView('import')}
                          className="px-2.5 py-1 text-xs rounded-md bg-[#222938] text-amber-300 font-medium cursor-pointer"
                        >
                          Drive / Importar Arquivo
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <input
                          ref={imageInputRef}
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={async (e) => {
                            const inputEl = e.currentTarget;
                            const f = inputEl.files?.[0];
                            if (f) {
                              setAssetSourceView('import');
                              await handleFileChosen(f);
                            }
                            inputEl.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-stone-950 rounded-lg transition-colors cursor-pointer"
                        >
                          <Disc className="w-3.5 h-3.5" />
                          <span>+ Tazo (Imagem)</span>
                        </button>

                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".stl,.obj,.glb,.gltf,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={async (e) => {
                            const inputEl = e.currentTarget;
                            const f = inputEl.files?.[0];
                            if (f) {
                              setAssetSourceView('import');
                              await handleFileChosen(f);
                            }
                            inputEl.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-stone-950 rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Enviar .STL / .OBJ / .GLB</span>
                        </button>
                      </div>
                    </div>

                    {/* Drive + arquivo/URL customizado */}
                    {assetSourceView === 'import' && (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex-1 min-w-[240px] flex items-center gap-2 px-2.5 py-1 bg-[#0c0f15] border border-stone-700/80 rounded-lg">
                            <Link2 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                            <input
                              type="url"
                              value={remoteUrl}
                              onChange={(e) => setRemoteUrl(e.target.value)}
                              placeholder="Cole uma pasta do Google Drive ou URL de modelo 3D/imagem..."
                              className="w-full text-xs bg-transparent text-stone-200 placeholder:text-stone-500 focus:outline-none"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={fetchingUrl || !remoteUrl.trim()}
                            onClick={() => handleImportFromUrl()}
                            className="px-3 py-1.5 text-xs font-medium bg-[#1f2634] hover:bg-[#2b3447] disabled:opacity-45 border border-stone-700 text-stone-200 rounded-lg cursor-pointer"
                          >
                            {fetchingUrl ? 'Lendo...' : 'Carregar URL'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowSources((v) => !v)}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-stone-200 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
                            <span>MakerWorld & GitHub</span>
                          </button>
                        </div>

                        {driveAssets.length > 0 && (
                          <div className="rounded-lg border border-emerald-600/40 bg-emerald-950/20 overflow-hidden">
                            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-emerald-700/30">
                              <div>
                                <div className="text-xs font-semibold text-emerald-300">
                                  Google Drive: {driveAssets.length} modelos encontrados
                                </div>
                                <div className="text-[10px] text-stone-400 mt-0.5">
                                  O modelo só será copiado para o RPG quando você clicar em importar.
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setDriveAssets([])}
                                className="p-1 text-stone-400 hover:text-white cursor-pointer"
                                title="Fechar lista"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="max-h-64 overflow-y-auto divide-y divide-stone-800/80">
                              {driveAssets.map((item) => {
                                const parentPath = item.path.includes('/')
                                  ? item.path.slice(0, item.path.lastIndexOf('/'))
                                  : '';
                                const loading = loadingDriveAssetId === item.id;
                                return (
                                  <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-stone-800/40"
                                  >
                                    <div className="min-w-0">
                                      <div className="text-xs text-stone-200 truncate">{item.name}</div>
                                      <div className="text-[10px] text-stone-500 truncate">
                                        {parentPath ? `${parentPath} · ` : ''}
                                        {formatAssetSize(item.size)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      disabled={Boolean(loadingDriveAssetId)}
                                      onClick={() => handleImportDriveAsset(item)}
                                      className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-600 disabled:opacity-45 text-white rounded-md cursor-pointer"
                                    >
                                      <FolderDown className="w-3.5 h-3.5" />
                                      {loading ? 'Baixando...' : 'Importar'}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {showSources && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 bg-[#0c0f15] border border-stone-700/70 rounded-lg">
                            {EXTERNAL_REPOS.map((repo) => (
                              <a
                                key={repo.url}
                                href={repo.url}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-start justify-between gap-2 p-2 rounded-lg bg-[#161b24] hover:bg-[#1e2532] border border-stone-800 transition-colors"
                              >
                                <div>
                                  <div className="text-xs font-semibold text-amber-300">
                                    {repo.title}
                                  </div>
                                  <div className="text-[11px] text-stone-400 mt-0.5">{repo.desc}</div>
                                </div>
                                <ExternalLink className="w-3.5 h-3.5 text-stone-400 shrink-0 mt-0.5" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {importError && (
                      <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-1.5">
                        {importError}
                      </div>
                    )}

                    {/* O modal 3D de ajuste/importação abre automaticamente em tela cheia quando importDraft está ativo */}
                  </div>
                )}

                {/* GM Tab: Dimensionar / Edit Selected Miniature or 3D Object */}
                {gmTab === 'scale' && (
                  <div>
                    {selectedMini ? (
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(selectedMini.id).catch(() => {});
                              showToast(`ID copiado: ${selectedMini.id}`);
                            }}
                            title={`ID completo: ${selectedMini.id} (clique para copiar)`}
                            className="px-2 py-1 text-[11px] font-mono font-bold rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                          >
                            {formatShortId(selectedMini.id)}
                          </button>
                          <input
                            type="text"
                            value={selectedMini.name}
                            onChange={(e) =>
                              onUpdateMini(selectedMini.id, { name: e.target.value })
                            }
                            className="px-2.5 py-1 text-xs font-semibold bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-100 w-32"
                          />

                          <button
                            type="button"
                            onClick={() => setShowAdjustSizeModal(true)}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#232b3b] border border-amber-500/40 rounded-lg text-amber-200 font-medium cursor-pointer"
                            title="Abrir modal de tamanho, escala, rotação 3D e área de colisão"
                          >
                            <span>
                              📐 {FOOTPRINTS.find((fp) => fp.value === selectedMini.footprint)?.label || `${selectedMini.footprint}x`} · {selectedMini.scaleMultiplier.toFixed(2)}x · {selectedMini.collision === false ? 'Sem colisão' : `Colisão ${selectedMini.collisionWidth ?? selectedMini.footprint}×${selectedMini.collisionDepth ?? selectedMini.footprint}`}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
                          </button>

                          {selectedMini.format === 'image' && (
                            <span className="px-2 py-1 text-[11px] font-medium bg-sky-950/60 border border-sky-500/40 rounded text-sky-200">
                              Tazo 3D
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setShowAdjustAppearanceModal(true)}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#232b3b] border border-stone-700 rounded-lg text-stone-200 cursor-pointer"
                            title="Abrir modal de cor, acabamento e estilo da base"
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-white/60 shrink-0"
                              style={{ backgroundColor: selectedMini.color }}
                            />
                            <span>
                              {FINISHES.find((f) => f.id === selectedMini.finish)?.label || selectedMini.finish}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              onUpdateMini(selectedMini.id, {
                                isPropOnly: !selectedMini.isPropOnly,
                                showBase:
                                  selectedMini.format === 'image'
                                    ? false
                                    : Boolean(selectedMini.isPropOnly),
                              })
                            }
                            title={
                              selectedMini.isPropOnly
                                ? 'Converter em Personagem (movido na camada de personagens)'
                                : 'Converter em Objeto de Cenário / Prop (movido na camada de cenário)'
                            }
                            className={`px-2.5 py-1 text-xs rounded border font-semibold cursor-pointer transition-colors flex items-center gap-1 ${
                              selectedMini.isPropOnly
                                ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300 hover:bg-emerald-900'
                                : 'bg-sky-950/80 border-sky-500 text-sky-300 hover:bg-sky-900'
                            }`}
                          >
                            {selectedMini.isPropOnly ? '🏰 Cenário 3D' : '🧙 Personagem'}
                          </button>

                          {role === 'gm' && scenes && Object.keys(scenes).length > 0 && (
                            <div className="flex items-center gap-1 bg-[#10141c] px-2 py-0.5 rounded-lg border border-stone-800">
                              <MapPin className="w-3.5 h-3.5 text-amber-400" />
                              <span className="text-[11px] text-stone-400">Mapa:</span>
                              <select
                                value={selectedMini.sceneId || activeSceneId || Object.keys(scenes)[0]}
                                onChange={(e) => {
                                  onMoveMiniToScene?.(selectedMini.id, e.target.value);
                                }}
                                title="Mover esta miniatura para outro mapa da mesa"
                                className="bg-[#181d27] text-amber-300 font-semibold text-xs border border-stone-700 rounded px-1.5 py-0.5 cursor-pointer"
                              >
                                {Object.values(scenes).map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    {sc.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            value={selectedMini.ownerName}
                            onChange={(e) =>
                              onUpdateMini(selectedMini.id, { ownerName: e.target.value })
                            }
                            className="px-2 py-1 text-xs bg-[#181d27] border border-stone-700 rounded-lg text-stone-200"
                          >
                            <option value="">Controle: Qualquer Jogador</option>
                            <option value="__GM__">Controle: Apenas Mestre</option>
                            {roomState?.users
                              .filter((u) => u.role === 'player')
                              .map((u) => (
                                <option key={u.id} value={u.name}>
                                  Jogador: {u.name}
                                </option>
                              ))}
                          </select>

                          {role === 'gm' && !selectedMini.isPropOnly && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMini(selectedMini.id, {
                                  aiControlled: !selectedMini.aiControlled,
                                })
                              }
                              title={
                                selectedMini.aiControlled
                                  ? 'IA ativa: este personagem anda, conversa e reage a jogadores sozinho. Clique para desligar.'
                                  : 'Ativar IA: o personagem passa a andar pelo mapa sozinho, como se fosse um jogador.'
                              }
                              className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors ${
                                selectedMini.aiControlled
                                  ? 'bg-emerald-900/50 border-emerald-500 text-emerald-200'
                                  : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                              }`}
                            >
                              <Bot className="w-3.5 h-3.5" />
                              {selectedMini.aiControlled ? 'IA ativa' : 'IA'}
                            </button>
                          )}
                          {!selectedMini.isPropOnly && (
                            <div className="flex items-center gap-1 px-1 py-0.5 bg-[#121722] border border-stone-700/80 rounded-lg">
                              {(
                                [
                                  {
                                    pose: 'sitting' as const,
                                    label: 'Sentar',
                                    available: Boolean(nearestSeatForSelected),
                                    hint: 'Aproxime-se de uma cadeira, banco ou banqueta',
                                  },
                                  {
                                    pose: 'crouching' as const,
                                    label: 'Agachar',
                                    available: true,
                                    hint: 'Agachar ou levantar',
                                  },
                                  {
                                    pose: 'lying' as const,
                                    label: 'Deitar',
                                    available: Boolean(nearestBedForSelected),
                                    hint: 'Aproxime-se de uma cama',
                                  },
                                ]
                              ).map((p) => {
                                const active = selectedMini.pose === p.pose;
                                const disabled = !active && !p.available;
                                return (
                                  <button
                                    key={p.pose}
                                    type="button"
                                    disabled={disabled}
                                    title={active ? `Levantar (${p.label})` : p.hint}
                                    onClick={() => handleToggleSelectedPose(p.pose)}
                                    className={`px-2 py-0.5 text-[11px] rounded-md transition-colors ${
                                      active
                                        ? 'bg-amber-500 text-stone-950 font-semibold cursor-pointer'
                                        : disabled
                                          ? 'text-stone-600 cursor-not-allowed opacity-55'
                                          : 'text-stone-300 hover:bg-stone-800 cursor-pointer'
                                    }`}
                                  >
                                    {p.label}
                                  </button>
                                );
                              })}
                              <button
                                type="button"
                                title="Dar cambalhota / esquiva (Ctrl ou 1 / B)"
                                onClick={() => playSelectedEmote('roll')}
                                disabled={!!selectedMini.activityPose || selectedMini.dead}
                                className="px-2 py-0.5 text-[11px] rounded-md text-stone-300 hover:bg-stone-800 cursor-pointer"
                              >
                                Cambalhota
                              </button>
                              <button
                                type="button"
                                onClick={() => playSelectedEmote('dance')}
                                disabled={!!selectedMini.activityPose || selectedMini.dead}
                                className="px-2 py-0.5 text-[11px] rounded-md text-stone-300 hover:bg-stone-800 cursor-pointer"
                              >
                                Dançar
                              </button>
                              <button
                                type="button"
                                onClick={drinkWithSelectedMini}
                                disabled={!!selectedMini.activityPose || selectedMini.dead || selectedMini.pose === 'lying'}
                                title="Beber em pé ou sentado"
                                className="px-2 py-0.5 text-[11px] rounded-md text-amber-200 hover:bg-stone-800 cursor-pointer"
                              >
                                🍺 Beber
                              </button>
                            </div>
                          )}

                          {!selectedMini.isPropOnly && isQuaterniusModularUrl(selectedMini.remoteUrl || selectedMini.assetId) && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextDrawn = !selectedMini.weaponsDrawn;
                                onUpdateMini(selectedMini.id, { weaponsDrawn: nextDrawn, actionAnim: { kind: 'sheath', seq: Date.now() } });
                                showToast(nextDrawn ? '⚔️ Armas sacadas!' : '🎒 Armas guardadas nas costas!');
                              }}
                              title="Sacar ou guardar espada/escudo nas costas (Tecla R)"
                              disabled={!!selectedMini.activityPose || selectedMini.pose === 'lying' || selectedMini.pose === 'sitting' || selectedMini.dead}
                              className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border font-medium transition-colors cursor-pointer ${
                                selectedMini.weaponsDrawn || roomState?.combat?.active
                                  ? 'bg-amber-600/25 border-amber-500 text-amber-200'
                                  : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                              }`}
                            >
                              <Swords className="w-3.5 h-3.5" />
                              <span>
                                {selectedMini.weaponsDrawn || roomState?.combat?.active
                                  ? 'Em Punho (R)'
                                  : 'Nas Costas (R)'}
                              </span>
                            </button>
                          )}

                          {!selectedMini.isPropOnly && (
                            <button
                              type="button"
                              onClick={() => setInventoryMiniId(selectedMini.id)}
                              title="Abrir Mochila (itens pegos no chão, poções, trocar armas e largar itens)"
                              className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border font-medium bg-emerald-950/60 hover:bg-emerald-600 hover:text-stone-950 border-emerald-500/50 text-emerald-200 transition-colors cursor-pointer"
                            >
                              <Backpack className="w-3.5 h-3.5" />
                              <span>
                                Mochila
                                {(selectedMini.inventory?.length || 0) > 0
                                  ? ` (${selectedMini.inventory!.length})`
                                  : ''}
                              </span>
                            </button>
                          )}

                          {!selectedMini.isPropOnly && (
                            <button
                              type="button"
                              onClick={() => setModularCustomizerMiniId(selectedMini.id)}
                              title="Escolher raça, trocar peças de armadura e equipar/destacar espada e escudo nas mãos (Quaternius Modular)"
                              className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border font-medium transition-colors cursor-pointer ${
                                isQuaterniusModularUrl(selectedMini.remoteUrl || selectedMini.assetId)
                                  ? 'bg-emerald-600/25 hover:bg-emerald-600 hover:text-stone-950 border-emerald-500/60 text-emerald-200'
                                  : 'bg-[#181d27] border-stone-700 text-amber-200 hover:border-amber-500'
                              }`}
                            >
                              <Swords className="w-3.5 h-3.5" />
                              <span>Armadura & Armas</span>
                            </button>
                          )}

                          {role === 'gm' && !selectedMini.isPropOnly && (
                            <button
                              type="button"
                              onClick={() => setRigMapperMiniId(selectedMini.id)}
                              title="Abrir editor visual de Rig / Esqueleto 3D (estilo Mixamo/Meshy): posicione as juntas sobre o modelo e teste andar, correr e atacar"
                              className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                                shouldUseHumanoidRig(selectedMini)
                                  ? 'bg-sky-900/50 border-sky-500 text-sky-200'
                                  : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                              }`}
                            >
                              <Bone className="w-3.5 h-3.5" />
                              {selectedMini.rigConfig?.enabled
                                ? 'Rig mapeado'
                                : shouldUseHumanoidRig(selectedMini)
                                  ? 'Rig humanoide'
                                  : 'Mapear Rig'}
                            </button>
                          )}
                          {role === 'gm' && !selectedMini.isPropOnly && selectedMini.aiControlled && (
                            <span
                              title="Limite fixo aplicado pelo servidor a cada fala automática"
                              className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border border-stone-700 bg-[#10141c] text-stone-400"
                            >
                              <Lock className="w-3 h-3" />
                              100 caracteres
                            </span>
                          )}
                          {!selectedMini.isPropOnly && selectedMini.recruitedByName && (
                            <span
                              title={`Recrutado para o grupo de ${selectedMini.recruitedByName}`}
                              className="flex items-center gap-1 px-2 py-1 text-[10px] rounded-lg border border-sky-600/70 bg-sky-950/50 text-sky-200"
                            >
                              <Users className="w-3 h-3" />
                              Grupo: {selectedMini.recruitedByName}
                            </span>
                          )}
                          {role === 'gm' && !selectedMini.isPropOnly && selectedMini.aiControlled && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateMini(selectedMini.id, {
                                  aiUsePortals: !selectedMini.aiUsePortals,
                                })
                              }
                              title={
                                selectedMini.aiUsePortals
                                  ? 'Portais ativos: de vez em quando entra num portal, passa um tempo no outro mapa e volta para onde estava. Clique para desligar.'
                                  : 'Permitir que a IA viaje sozinha por portais, visite o outro mapa e depois volte para onde estava. (Seguir/perseguir um jogador atravessa portais mesmo sem isso.)'
                              }
                              className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors ${
                                selectedMini.aiUsePortals
                                  ? 'bg-violet-900/50 border-violet-500 text-violet-200'
                                  : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                              }`}
                            >
                              <DoorOpen className="w-3.5 h-3.5" />
                              Portais
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              onMoveMini(
                                selectedMini.id,
                                selectedMini.x,
                                selectedMini.z,
                                selectedMini.rotationY + Math.PI / 4
                              )
                            }
                            title="Girar +45° (Tecla Q)"
                            className="px-2 py-1 text-xs bg-[#181d27] border border-stone-700 rounded-lg text-stone-200 hover:text-amber-300 cursor-pointer"
                          >
                            Girar
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const dup: MiniatureData = {
                                ...selectedMini,
                                id: `mini-${crypto.randomUUID().slice(0, 8)}`,
                                x: Math.min(15, selectedMini.x + 1),
                              };
                              onCreateMini(dup);
                              onSelectMini(dup.id);
                            }}
                            title="Duplicar objeto 3D / miniatura"
                            className="px-2 py-1 text-xs bg-[#181d27] border border-stone-700 rounded-lg text-stone-200 hover:text-emerald-300 cursor-pointer"
                          >
                            Duplicar
                          </button>

                          {!selectedMini.isPropOnly && (
                            <button
                              type="button"
                              onClick={() => onOpenSheet(selectedMini.id)}
                              title="Abrir Ficha do Personagem / Monstro"
                              className="flex items-center gap-1 px-2.5 py-1 text-xs bg-amber-600/20 hover:bg-amber-600 hover:text-stone-950 border border-amber-500/40 rounded-lg text-amber-300 font-medium cursor-pointer"
                            >
                              <ScrollText className="w-3.5 h-3.5" />
                              <span>Ficha</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              const isMon =
                                selectedMini.ownerName === '__GM__' ||
                                Boolean(selectedMini.sheet?.isMonster);
                              const nextCat: CatalogCategory = selectedMini.isPropOnly
                                ? 'dungeon'
                                : isMon
                                ? 'monster'
                                : 'character';
                              setCatalogFilter(nextCat);
                              const currentId = selectedMini.assetId?.startsWith('cat:')
                                ? selectedMini.assetId.slice(4)
                                : '';
                              if (currentId && CATALOG_BY_ID[currentId]) {
                                setPreviewCatalogId(currentId);
                                setPreviewFinish(selectedMini.finish);
                              } else {
                                const first = CURATED_3D_CATALOG.find(
                                  (c) => c.category === nextCat
                                );
                                if (first) {
                                  setPreviewCatalogId(first.id);
                                  setPreviewFinish(first.finish);
                                }
                              }
                              setAssetSourceView('import');
                              setGmTab('minis');
                            }}
                            title="Importar outro modelo 3D para esta miniatura"
                            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-[#181d27] hover:bg-[#242c3d] border border-sky-500/40 rounded-lg text-sky-300 font-medium cursor-pointer"
                          >
                            <Box className="w-3.5 h-3.5" />
                            <span>Trocar Modelo</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              onSaveActorToLibrary?.(selectedMini);
                              showToast(`"${selectedMini.name}" salvo na sua Biblioteca!`);
                            }}
                            title="Salvar modelo 3D e ficha deste personagem/monstro na sua biblioteca pessoal"
                            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-amber-600/20 hover:bg-amber-600 hover:text-stone-950 border border-amber-500/50 rounded-lg text-amber-300 font-medium cursor-pointer transition-colors"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>Salvar na Biblioteca</span>
                          </button>

                          {role === 'gm' && (
                            <button
                              type="button"
                              onClick={() => onDeleteMini(selectedMini.id)}
                              title="Remover miniatura"
                              className="p-1.5 text-rose-400 hover:text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-stone-400 py-1">
                        Clique em qualquer miniatura ou objeto 3D no tabuleiro (ou escolha abaixo) para iluminá-lo, ver seu ID e ajustar tamanho/rotação.
                      </p>
                    )}

                    {allMinis.length > 0 && (
                      <div className="mt-2 border-t border-stone-800/80 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowSceneObjectsModal(true)}
                          className="flex items-center gap-2 rounded-lg border border-stone-700 bg-[#181d27] px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                        >
                          <Box className="h-3.5 w-3.5 text-amber-400" />
                          <span>Objetos neste cenário ({allMinis.length})</span>
                          <ChevronDown className="h-3.5 w-3.5 text-stone-400" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* GM Tab: 3D Markers & Tactical Shapes */}
                {gmTab === 'annotations' && (() => {
                  const activeTarget = selectedAnnotation || annotationBrush;
                  const patchActive = (patch: Partial<AnnotationBrush>) => {
                    if (selectedAnnotation) {
                      onUpdateAnnotation(selectedAnnotation.id, patch);
                    } else {
                      onSetAnnotationBrush({ ...annotationBrush, ...patch });
                      if (toolMode !== 'annotate') onSetToolMode('annotate');
                    }
                  };
                  const annotationsList = Object.values(roomState?.annotations || {});

                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowAnnotationPickerModal(true)}
                            className="flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg border border-purple-400/50 bg-purple-950/50 hover:bg-purple-900/50 text-purple-100 font-medium cursor-pointer"
                            title="Abrir seletor de tipo, etiquetas rápidas e cor do marcador"
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-white/60 shrink-0"
                              style={{ backgroundColor: activeTarget.color }}
                            />
                            <span>
                              Tipo: {ANNOTATION_KINDS.find((k) => k.id === activeTarget.kind)?.label || activeTarget.kind}
                            </span>
                            <ChevronDown className="w-3.5 h-3.5 text-purple-300" />
                          </button>

                          {annotationsList.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowAnnotationListModal(true)}
                              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border border-stone-700 bg-[#181d27] hover:bg-[#232b3b] text-stone-200 cursor-pointer"
                              title="Ver e gerenciar todos os marcadores deste cenário"
                            >
                              <MapPin className="w-3.5 h-3.5 text-purple-400" />
                              <span>Marcadores no mapa ({annotationsList.length})</span>
                              <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {selectedAnnotation ? (
                            <>
                              <span className="text-xs text-purple-300 font-medium flex items-center gap-1.5">
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-200">
                                  {formatShortId(selectedAnnotation.id)}
                                </span>
                                Editando marcador ({selectedAnnotation.x}, {selectedAnnotation.z})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectAnnotation(null);
                                  onSetToolMode('annotate');
                                }}
                                className="flex items-center gap-1 px-2.5 py-1 text-xs bg-purple-600 hover:bg-purple-500 text-stone-950 font-semibold rounded-lg cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Novo no Mapa</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSetToolMode(toolMode === 'annotate' ? 'interact' : 'annotate')}
                              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                                toolMode === 'annotate'
                                  ? 'bg-purple-600 border-purple-400 text-stone-950 font-semibold'
                                  : 'bg-[#181d27] border-stone-700 text-stone-300 hover:text-white'
                              }`}
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              <span>
                                {toolMode === 'annotate'
                                  ? 'Clique no mapa 3D para colocar'
                                  : 'Ativar Pincel no Mapa'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          type="text"
                          value={activeTarget.label}
                          maxLength={48}
                          onChange={(e) => patchActive({ label: e.target.value })}
                          placeholder="Texto 3D (ex: Tesouro, Armadilha, Perigo...)"
                          className="px-2.5 py-1.5 text-xs bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 w-56 focus:outline-none focus:border-purple-400"
                        />

                        <button
                          type="button"
                          onClick={() => setShowAnnotationPickerModal(true)}
                          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#242c3c] border border-stone-700 rounded-lg text-stone-200 cursor-pointer"
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-white/60 shrink-0"
                            style={{ backgroundColor: activeTarget.color }}
                          />
                          <span>Etiquetas & Cor</span>
                          <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                        </button>

                        <label className="flex items-center gap-1.5 text-xs text-stone-300">
                          <span className="font-mono-tabular">
                            Raio: {activeTarget.radius.toFixed(1)}u
                          </span>
                          <input
                            type="range"
                            min="0.5"
                            max="5"
                            step="0.5"
                            value={activeTarget.radius}
                            onChange={(e) =>
                              patchActive({ radius: parseFloat(e.target.value) })
                            }
                            className="w-20 accent-purple-400"
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() =>
                            patchActive({ rotationY: activeTarget.rotationY + Math.PI / 4 })
                          }
                          title="Girar forma +45°"
                          className="flex items-center gap-1 px-2 py-1 text-xs bg-[#181d27] border border-stone-700 rounded-lg text-stone-200 hover:text-purple-300 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span className="font-mono-tabular">
                            {Math.round(((activeTarget.rotationY * 180) / Math.PI) % 360)}°
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => patchActive({ gmOnly: !activeTarget.gmOnly })}
                          title="Alternar se os jogadores podem ver este marcador"
                          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                            activeTarget.gmOnly
                              ? 'bg-amber-950/60 border-amber-500/60 text-amber-200'
                              : 'bg-[#181d27] border-stone-700 text-stone-300 hover:text-white'
                          }`}
                        >
                          {activeTarget.gmOnly ? (
                            <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                          <span>{activeTarget.gmOnly ? 'So Mestre' : 'Visivel p/ Todos'}</span>
                        </button>

                        {selectedAnnotation && (
                          <>
                            {onDuplicateAnnotation && (
                              <button
                                type="button"
                                onClick={() => onDuplicateAnnotation(selectedAnnotation)}
                                title="Duplicar marcador / área de transferência (ou use Ctrl+C / Ctrl+V)"
                                className="flex items-center gap-1 px-2.5 py-1 text-xs text-cyan-200 hover:text-white bg-cyan-950/50 border border-cyan-500/40 rounded-lg cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                <span>Duplicar</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteAnnotation(selectedAnnotation.id)}
                              title="Remover marcador selecionado"
                              className="p-1.5 text-rose-400 hover:text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>

                      {/* 🚪 Configurações de Área de Transferência / Portal */}
                      {activeTarget.kind === 'portal' && (() => {
                        const targetSceneMatch =
                          activeTarget.targetMap && scenes?.[activeTarget.targetMap]
                            ? scenes[activeTarget.targetMap]
                            : null;
                        const isSameSceneTarget = Boolean(
                          targetSceneMatch && activeSceneId && targetSceneMatch.id === activeSceneId
                        );
                        const effTargetX =
                          typeof activeTarget.targetX === 'number' && Number.isFinite(activeTarget.targetX)
                            ? activeTarget.targetX
                            : 8;
                        const effTargetZ =
                          typeof activeTarget.targetZ === 'number' && Number.isFinite(activeTarget.targetZ)
                            ? activeTarget.targetZ
                            : 8;
                        const pointsToSameSpot = Boolean(
                          isSameSceneTarget &&
                            selectedAnnotation &&
                            Math.hypot(effTargetX - selectedAnnotation.x, effTargetZ - selectedAnnotation.z) <= 0.5
                        );
                        return (
                        <div className="flex flex-wrap items-center gap-3 p-2 bg-[#0d141e] border border-cyan-500/50 rounded-xl text-xs text-stone-200">
                          <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                            <DoorOpen className="w-4 h-4 text-cyan-400" />
                            <span>Destino da Transferência:</span>
                          </div>

                          <select
                            value={activeTarget.targetMap || 'blank'}
                            onChange={(e) => {
                              const val = e.target.value;
                              const sceneDest = scenes?.[val];
                              const savedDest = savedScenarios.find((sc) => sc.id === val);
                              const targetName =
                                val === '__RETURN__'
                                  ? 'Voltar para a porta de origem'
                                  : sceneDest
                                    ? sceneDest.name
                                    : savedDest
                                      ? savedDest.name
                                      : val === 'blank'
                                        ? 'Mapa vazio'
                                        : (e.target.selectedOptions[0]?.text || val);
                              const nextPatch: Partial<AnnotationBrush> = {
                                targetMap: val,
                                targetMapName: targetName,
                              };
                              if (
                                sceneDest &&
                                (typeof activeTarget.targetX !== 'number' ||
                                  typeof activeTarget.targetZ !== 'number')
                              ) {
                                nextPatch.targetX = Math.floor((sceneDest.cols || 16) / 2);
                                nextPatch.targetZ = Math.floor((sceneDest.rows || 16) / 2);
                              }
                              patchActive(nextPatch);
                            }}
                            className="px-2.5 py-1 bg-[#16202e] border border-cyan-500/50 rounded-lg text-cyan-200 focus:outline-none"
                          >
                            <optgroup label="── Retorno Dinâmico (Reaproveitar Interior) ──">
                              <option value="__RETURN__">↩️ Voltar para a porta de origem</option>
                            </optgroup>
                            {scenes && Object.keys(scenes).length > 0 && (
                              <optgroup label="── Mapas Ativos na Mesa ──">
                                {Object.values(scenes).map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    📍 {sc.name}{sc.id === activeSceneId ? ' (mesmo mapa)' : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="── Mapas Padrão ──">
                              <option value="blank">Mapa vazio</option>
                            </optgroup>
                            {savedScenarios.length > 0 && (
                              <optgroup label="── Cenários Salvos ──">
                                {savedScenarios.map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    🗺️ {sc.name}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>

                          {activeTarget.targetMap === '__RETURN__' ? (
                            <span className="text-[11px] text-emerald-300 font-medium">
                              ✓ Sai automaticamente na mesma porta/casa por onde cada personagem entrou!
                            </span>
                          ) : (
                            <>
                              {targetSceneMatch && (() => {
                                const targetScene = targetSceneMatch;
                                const targetAnns = Object.values(targetScene.annotations || {});
                                return (
                                  <>
                                    {targetAnns.length > 0 && (
                                      <select
                                        value=""
                                        onChange={(e) => {
                                          const ann =
                                            targetScene.annotations?.[e.target.value] ||
                                            targetAnns.find((a) => a.id === e.target.value);
                                          if (ann) {
                                            patchActive({ targetX: ann.x, targetZ: ann.z });
                                          }
                                        }}
                                        className="px-2 py-1 bg-[#16202e] border border-emerald-500/50 rounded-lg text-emerald-200 focus:outline-none"
                                        title="Escolher um portal ou marcador já existente no mapa destino como ponto de chegada"
                                      >
                                        <option value="">📍 Chegar em marcador do destino...</option>
                                        {targetAnns.map((ann) => (
                                          <option key={ann.id} value={ann.id}>
                                            {ann.kind === 'portal' ? '🚪' : '📌'} {ann.label || ann.kind} ({ann.x}, {ann.z})
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    {onStartPickPortalDestination && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onStartPickPortalDestination(
                                            targetScene.id,
                                            selectedAnnotation ? selectedAnnotation.id : null,
                                            activeTarget.label || 'Portal'
                                          )
                                        }
                                        className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-500 text-stone-950 font-semibold rounded-lg cursor-pointer transition-colors"
                                        title="Ir para o mapa destino e clicar direto na casa onde o personagem deve aparecer"
                                      >
                                        🎯 Marcar chegada no mapa
                                      </button>
                                    )}
                                  </>
                                );
                              })()}

                              <div className="flex items-center gap-1.5 bg-[#16202e] border border-stone-700 rounded-lg px-2 py-1">
                                <span className="text-stone-400">Chegada X:</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={effTargetX}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    patchActive({ targetX: Number.isFinite(n) ? n : 0 });
                                  }}
                                  className="w-14 bg-transparent text-cyan-300 text-center focus:outline-none"
                                />
                                <span className="text-stone-400">Z:</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={effTargetZ}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    patchActive({ targetZ: Number.isFinite(n) ? n : 0 });
                                  }}
                                  className="w-14 bg-transparent text-cyan-300 text-center focus:outline-none"
                                />
                              </div>
                            </>
                          )}

                          {pointsToSameSpot ? (
                            <span className="text-[11px] text-amber-300 font-medium">
                              ⚠️ Este portal aponta para a mesma casa onde ele está. Escolha outro mapa ou marque outra casa de chegada.
                            </span>
                          ) : (
                            <span className="text-[11px] text-cyan-300/80">
                              Sempre pede confirmação ao jogador antes de trocar de mapa.
                            </span>
                          )}
                        </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* GM Tab: YouTube Music DJ for Everyone */}
                {gmTab === 'music' && (() => {
                  const activeMusic = roomState?.music || null;
                  const allTracks = [...customTracks, ...RPG_MUSIC_PRESETS];
                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-[230px] flex items-center gap-2 px-2.5 py-1.5 bg-[#0c0f15] border border-stone-700/80 rounded-lg">
                          <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <input
                            type="text"
                            value={ytUrlInput}
                            onChange={(e) => setYtUrlInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handlePlayCustomYouTube();
                            }}
                            placeholder="Cole link do YouTube (ex: https://youtu.be/...) ou ID"
                            className="w-full text-xs bg-transparent text-stone-100 placeholder:text-stone-500 focus:outline-none"
                          />
                        </div>

                        <input
                          type="text"
                          value={ytTitleInput}
                          maxLength={60}
                          onChange={(e) => setYtTitleInput(e.target.value)}
                          placeholder="Nome da musica (opcional)"
                          className="w-44 px-2.5 py-1.5 text-xs bg-[#0c0f15] border border-stone-700/80 rounded-lg text-stone-200 placeholder:text-stone-500 focus:outline-none"
                        />

                        <button
                          type="button"
                          disabled={loadingYtInfo || !ytUrlInput.trim()}
                          onClick={handlePlayCustomYouTube}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 disabled:opacity-45 text-stone-950 rounded-lg transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{loadingYtInfo ? 'Buscando...' : 'Tocar p/ Todos'}</span>
                        </button>

                        {activeMusic && (
                          <div className="flex items-center gap-1 pl-2 border-l border-stone-800">
                            <button
                              type="button"
                              onClick={() =>
                                onControlMusic({
                                  action: activeMusic.isPlaying ? 'pause' : 'play',
                                })
                              }
                              className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#232b3b] border border-stone-700 rounded-lg text-amber-300 cursor-pointer"
                            >
                              {activeMusic.isPlaying ? (
                                <>
                                  <Pause className="w-3.5 h-3.5" />
                                  <span>Pausar</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5" />
                                  <span>Retomar</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onControlMusic({ action: 'seek', positionSec: 0 })}
                              title="Reiniciar musica do inicio"
                              className="p-1.5 bg-[#181d27] hover:bg-[#232b3b] border border-stone-700 rounded-lg text-stone-200 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onControlMusic({ action: 'toggle_loop' })}
                              title="Alternar repeticao automatica (Loop)"
                              className={`flex items-center gap-1 px-2 py-1.5 text-xs rounded-lg border cursor-pointer ${
                                activeMusic.loop
                                  ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-200'
                                  : 'bg-[#181d27] border-stone-700 text-stone-400'
                              }`}
                            >
                              <Repeat className="w-3.5 h-3.5" />
                              <span>Loop</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onControlMusic({ action: 'stop' })}
                              title="Encerrar musica na mesa"
                              className="p-1.5 bg-rose-950/40 hover:bg-rose-950/70 border border-rose-500/30 rounded-lg text-rose-300 cursor-pointer"
                            >
                              <Square className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {musicError && (
                        <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-1.5">
                          {musicError}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowMusicLibraryModal(true)}
                        className="flex items-center gap-2 rounded-lg border border-stone-700 bg-[#181d27] px-3 py-1.5 text-xs text-stone-200 hover:border-amber-500/60 hover:text-amber-200 cursor-pointer"
                      >
                        <Music className="h-3.5 w-3.5 text-amber-400" />
                        <span>Biblioteca de trilhas ({allTracks.length})</span>
                        <ChevronDown className="h-3.5 w-3.5 text-stone-400" />
                      </button>
                    </div>
                  );
                })()}

                {/* GM Tab: Players & Database Sync */}
                {gmTab === 'players' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Users className="w-4 h-4 text-stone-400" />
                        {(roomState?.users || []).map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center gap-2 px-2.5 py-1 bg-[#181d27] border border-stone-700/70 rounded-lg text-xs"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: u.color }}
                            />
                            <span className="text-stone-200 font-medium">{u.name}</span>
                            <span className="text-stone-400">
                              ({u.role === 'gm' ? 'Mestre' : 'Jogador'})
                            </span>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={copyInviteLink}
                        className="px-3 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-amber-300 cursor-pointer"
                      >
                        Copiar Link da Sala ({roomState?.roomId})
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-stone-800/80">
                      <div className="flex items-center gap-2 text-xs text-stone-300">
                        <Database className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>
                          Persistencia em disco ativa (.data)
                        </span>
                        <span className="text-stone-600" aria-hidden="true">·</span>
                        {firebaseUser ? (
                          <span className="text-emerald-300">
                            Nuvem Firestore: {firebaseUser.displayName || firebaseUser.email}
                            {cloudSyncing
                              ? ' (Salvando...)'
                              : cloudSavedAt
                              ? ` (Salvo as ${new Date(cloudSavedAt).toLocaleTimeString('pt-BR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })})`
                              : ''}
                          </span>
                        ) : (
                          <span className="text-stone-400">
                            Backup na nuvem indisponivel
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {firebaseUser ? (
                          <>
                            <button
                              type="button"
                              disabled={cloudSyncing}
                              onClick={onSaveCloud}
                              className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>Salvar na Nuvem</span>
                            </button>
                            <button
                              type="button"
                              disabled={cloudSyncing}
                              onClick={onLoadCloud}
                              className="flex items-center gap-1 px-2.5 py-1 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 text-sky-300 rounded-lg cursor-pointer"
                            >
                              <FolderDown className="w-3.5 h-3.5" />
                              <span>Carregar da Nuvem</span>
                            </button>
                            <button
                              type="button"
                              onClick={onGoogleSignOut}
                              className="flex items-center gap-1 px-2 py-1 text-xs bg-[#181d27] hover:bg-stone-800 border border-stone-700 text-stone-400 rounded-lg cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Sair</span>
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* PLAYER MODE: Move characters + Add Own Character (max 1) + Distance Ruler */
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 p-0.5 bg-[#0b0e14] rounded-lg border border-stone-800 mr-1">
                      <button
                        type="button"
                        onClick={() => onSetToolMode('interact')}
                        className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          toolMode === 'interact'
                            ? 'bg-amber-600 text-stone-950'
                            : 'text-stone-300 hover:text-white'
                        }`}
                      >
                        <MousePointer className="w-3.5 h-3.5" />
                        <span>Interagir (Enter)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetToolMode(toolMode === 'measure' ? 'interact' : 'measure')}
                        title="Medir distancia na grade (Atalho: M)"
                        className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          toolMode === 'measure'
                            ? 'bg-cyan-500 text-stone-950'
                            : 'text-stone-300 hover:text-white'
                        }`}
                      >
                        <Ruler className="w-3.5 h-3.5" />
                        <span>Regua (M)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetToolMode(toolMode === 'attack' ? 'interact' : 'attack')}
                        title="Atacar inimigo: clique no alvo para disparar o ataque"
                        className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          toolMode === 'attack'
                            ? 'bg-rose-500 text-stone-950 font-semibold'
                            : 'text-rose-300 hover:text-white'
                        }`}
                      >
                        <Swords className="w-3.5 h-3.5" />
                        <span>Atacar</span>
                      </button>
                    </div>

                    <span className="text-xs text-stone-400 mr-1">Seus Personagens:</span>
                    {controllableMinis.length > 0 ? (
                      controllableMinis.map((m) => (
                        <div
                          key={m.id}
                          className={`flex items-center rounded-lg border overflow-hidden transition-colors ${
                            selectedMiniId === m.id && toolMode === 'interact'
                              ? 'bg-sky-600/25 border-sky-400 text-sky-200 font-medium'
                              : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSetToolMode('interact');
                              onSelectMini(m.id === selectedMiniId ? null : m.id);
                            }}
                            className="flex items-center gap-2 px-2.5 py-1.5 text-xs cursor-pointer"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: m.color }}
                            />
                            <span>{m.name}</span>
                            <span className="font-mono-tabular text-[11px] text-emerald-300">
                              {m.hp}/{m.maxHp}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setInventoryMiniId(m.id)}
                            title={`Abrir Mochila de ${m.name} (poções, armas pegas no chão e largar itens)`}
                            className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium bg-[#12161e] hover:bg-sky-600 hover:text-stone-950 border-l border-stone-700/80 text-sky-300 transition-colors cursor-pointer"
                          >
                            <Backpack className="w-3 h-3" />
                            <span>
                              Mochila{(m.inventory?.length || 0) > 0 ? ` (${m.inventory!.length})` : ''}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setModularCustomizerMiniId(m.id)}
                            title={`Personalizar armadura e armas de ${m.name}`}
                            className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium bg-[#12161e] hover:bg-emerald-600 hover:text-stone-950 border-l border-stone-700/80 text-emerald-300 transition-colors cursor-pointer"
                          >
                            <Swords className="w-3 h-3" />
                            <span>Equipar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenSheet(m.id)}
                            title={`Abrir ficha de ${m.name}`}
                            className="flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium bg-[#12161e] hover:bg-amber-600 hover:text-stone-950 border-l border-stone-700/80 text-amber-300 transition-colors cursor-pointer"
                          >
                            <ScrollText className="w-3 h-3" />
                            <span>Ficha</span>
                          </button>
                        </div>
                      ))
                    ) : (
                      <span className="text-xs text-stone-400">
                        Nenhum personagem ainda — crie o seu ao lado!
                      </span>
                    )}

                    {canPlayerAddOwnChar ? (
                      <button
                        type="button"
                        onClick={() => setShowPlayerCreator((v) => !v)}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-stone-950 rounded-lg transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Adicionar Meu Personagem (0/1)</span>
                      </button>
                    ) : (
                      <span
                        title="Cada jogador adiciona 1 personagem proprio. Personagens extras sao adicionados pelo Mestre."
                        className="px-2 py-1 text-[11px] bg-[#181d27] border border-stone-700/70 rounded-md text-stone-400"
                      >
                        Seu personagem: 1/1 (extras via Mestre)
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {firebaseUser ? (
                      <button
                        type="button"
                        disabled={cloudSyncing}
                        onClick={onSaveCloud}
                        title="Salvar sua ficha na nuvem Firestore"
                        className="flex items-center gap-1 px-2 py-1 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 text-emerald-300 rounded-lg cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        <span>{cloudSyncing ? 'Salvando...' : 'Nuvem'}</span>
                      </button>
                    ) : null}

                    {toolMode === 'measure' ? (
                      <span className="text-xs text-cyan-300">
                        Clique e arraste no tabuleiro 3D
                      </span>
                    ) : selectedMini ? (
                      <>
                        {!selectedMini.isPropOnly && (
                          <div className="flex items-center gap-1 px-1 py-0.5 bg-[#121722] border border-stone-700/80 rounded-lg">
                            {(
                              [
                                {
                                  pose: 'sitting' as const,
                                  label: 'Sentar',
                                  available: Boolean(nearestSeatForSelected),
                                  hint: 'Aproxime-se de uma cadeira, banco ou banqueta',
                                },
                                {
                                  pose: 'crouching' as const,
                                  label: 'Agachar',
                                  available: true,
                                  hint: 'Agachar ou levantar',
                                },
                                {
                                  pose: 'lying' as const,
                                  label: 'Deitar',
                                  available: Boolean(nearestBedForSelected),
                                  hint: 'Aproxime-se de uma cama',
                                },
                              ]
                            ).map((p) => {
                              const active = selectedMini.pose === p.pose;
                              const disabled = !active && !p.available;
                              return (
                                <button
                                  key={p.pose}
                                  type="button"
                                  disabled={disabled}
                                  title={active ? `Levantar (${p.label})` : p.hint}
                                  onClick={() => handleToggleSelectedPose(p.pose)}
                                  className={`px-2 py-0.5 text-[11px] rounded-md transition-colors ${
                                    active
                                      ? 'bg-amber-500 text-stone-950 font-semibold cursor-pointer'
                                      : disabled
                                        ? 'text-stone-600 cursor-not-allowed opacity-55'
                                        : 'text-stone-300 hover:bg-stone-800 cursor-pointer'
                                  }`}
                                >
                                  {p.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              title="Dar cambalhota / esquiva (Ctrl ou 1 / B)"
                              onClick={() => playSelectedEmote('roll')}
                              disabled={!!selectedMini.activityPose || selectedMini.dead}
                              className="px-2 py-0.5 text-[11px] rounded-md text-stone-300 hover:bg-stone-800 cursor-pointer"
                            >
                              Cambalhota
                            </button>
                            <button
                              type="button"
                              onClick={() => playSelectedEmote('dance')}
                              disabled={!!selectedMini.activityPose || selectedMini.dead}
                              className="px-2 py-0.5 text-[11px] rounded-md text-stone-300 hover:bg-stone-800 cursor-pointer"
                            >
                              Dançar
                            </button>
                            <button
                              type="button"
                              onClick={drinkWithSelectedMini}
                              disabled={!!selectedMini.activityPose || selectedMini.dead || selectedMini.pose === 'lying'}
                              title="Beber em pé ou sentado"
                              className="px-2 py-0.5 text-[11px] rounded-md text-amber-200 hover:bg-stone-800 cursor-pointer"
                            >
                              🍺 Beber
                            </button>
                          </div>
                        )}
                        {!selectedMini.isPropOnly && (
                          <button
                            type="button"
                            onClick={() => onOpenSheet(selectedMini.id)}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-stone-950 rounded-lg cursor-pointer"
                          >
                            <ScrollText className="w-3.5 h-3.5" />
                            <span>Abrir Ficha</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onMoveMini(
                              selectedMini.id,
                              selectedMini.x,
                              selectedMini.z,
                              selectedMini.rotationY + Math.PI / 4
                            )
                          }
                          className="px-2.5 py-1.5 text-xs bg-[#181d27] border border-stone-700 rounded-lg text-stone-200 hover:text-sky-300 cursor-pointer"
                        >
                          Girar (Q/E)
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>

                {/* Player Self-Creation Drawer (1 own character max: 3D Mini OR Tazo Image) */}
                {canPlayerAddOwnChar && showPlayerCreator && (
                  <div className="p-2.5 bg-[#0c0f15] border border-emerald-500/40 rounded-lg space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-emerald-300">
                          Criar Seu Personagem (1 por jogador)
                        </span>
                        <div className="flex items-center gap-1 p-0.5 bg-[#161b24] border border-stone-700/80 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setPlayerTokenMode('3d')}
                            className={`flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                              playerTokenMode === '3d'
                                ? 'bg-amber-600 text-stone-950 font-semibold'
                                : 'text-stone-300 hover:text-white'
                            }`}
                          >
                            <Box className="w-3 h-3" />
                            <span>Miniatura 3D</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPlayerTokenMode('tazo')}
                            className={`flex items-center gap-1 px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                              playerTokenMode === 'tazo'
                                ? 'bg-sky-500 text-stone-950 font-semibold'
                                : 'text-stone-300 hover:text-white'
                            }`}
                          >
                            <Disc className="w-3 h-3" />
                            <span>Apenas Imagem (Tazo)</span>
                          </button>
                        </div>
                      </div>
                      <span className="text-[11px] text-stone-400">
                        Apos criar na mesa, sua ficha abrira para preenchimento.
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={playerCharName}
                        maxLength={32}
                        onChange={(e) => setPlayerCharName(e.target.value)}
                        placeholder={`Nome (ex: ${userName})`}
                        className="w-36 px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-emerald-500"
                      />

                      <select
                        value={playerHeroTplId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setPlayerHeroTplId(id);
                          const tpl = HERO_SHEET_TEMPLATES.find((t) => t.id === id);
                          if (tpl?.catalogAssetId && getEffectiveCatalogItem(tpl.catalogAssetId)) {
                            setPlayerHeroAssetId(tpl.catalogAssetId);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-200"
                      >
                        {HERO_SHEET_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>
                            Classe: {t.label} ({t.suggestedHp} PV)
                          </option>
                        ))}
                      </select>

                      {playerTokenMode === 'tazo' ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={playerImageInputRef}
                            type="file"
                            accept=".png,.jpg,.jpeg,.webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                if (playerTazoPreview?.startsWith('blob:')) {
                                  URL.revokeObjectURL(playerTazoPreview);
                                }
                                setPlayerTazoFile(f);
                                setPlayerTazoUrl('');
                                setPlayerTazoPreview(URL.createObjectURL(f));
                              }
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => playerImageInputRef.current?.click()}
                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/50 rounded-lg text-sky-200 font-medium cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                            <span>
                              {playerTazoFile ? playerTazoFile.name.slice(0, 18) : 'Escolher Imagem'}
                            </span>
                          </button>

                          <input
                            type="url"
                            value={playerTazoUrl}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPlayerTazoUrl(val);
                              if (val.trim()) {
                                setPlayerTazoFile(null);
                                if (playerTazoPreview?.startsWith('blob:')) {
                                  URL.revokeObjectURL(playerTazoPreview);
                                }
                                setPlayerTazoPreview(val.trim());
                              } else {
                                setPlayerTazoPreview(null);
                              }
                            }}
                            placeholder="...ou cole link da imagem (.png/.jpg)"
                            className="w-48 px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-sky-500"
                          />

                          {playerTazoPreview && (
                            <img
                              src={playerTazoPreview}
                              alt="Previa do Tazo"
                              className="w-8 h-8 rounded-full object-cover border-2 bg-[#141923] shrink-0"
                              style={{ borderColor: playerHeroColor }}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          )}
                        </div>
                      ) : (
                        <>
                          <input
                            ref={playerFileInputRef}
                            type="file"
                            accept=".stl,.obj,.glb,.gltf"
                            className="hidden"
                            onChange={async (e) => {
                              const inputEl = e.currentTarget;
                              const f = inputEl.files?.[0];
                              if (!f) return;
                              try {
                                const buf = await readFileBufferSafe(f);
                                setPlayerCustomFile(new File([buf], f.name, { type: f.type }));
                                setPlayerCreateError(null);
                              } catch (err) {
                                const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
                                setPlayerCreateError(
                                  `Não foi possível ler o arquivo selecionado${detail}.`
                                );
                              } finally {
                                inputEl.value = '';
                              }
                            }}
                          />
                          <select
                            value={
                              playerCustomFile
                                ? '__custom__'
                                : playerCustomModular
                                  ? '__modular_custom__'
                                  : playerHeroAssetId
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val !== '__custom__' && val !== '__modular_custom__') {
                                setPlayerHeroAssetId(val);
                                setPlayerCustomFile(null);
                                setPlayerCustomModular(null);
                                setPlayerCreateError(null);
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs bg-[#161b24] border border-emerald-500/50 rounded-lg text-emerald-100 font-medium"
                            title="Escolha um boneco inicial ou clique em Personalizar Boneco ao lado!"
                          >
                            {playerCustomModular && (
                              <option value="__modular_custom__">
                                🎨 Meu Boneco Personalizado
                              </option>
                            )}
                            {CURATED_3D_CATALOG.filter((item) => item.category === 'character').map((item) => (
                              <option key={item.id} value={item.id}>
                                ⚔️ {item.name}
                              </option>
                            ))}
                            {playerCustomFile && (
                              <option value="__custom__">
                                Arquivo: {playerCustomFile.name.slice(0, 22)}
                              </option>
                            )}
                          </select>

                          <button
                            type="button"
                            onClick={() => setCustomCreateMode('player')}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/60 rounded-lg text-emerald-200 font-semibold cursor-pointer"
                            title="Escolher raça, pele, cabelo, barba, roupa inicial e se começa sem armas"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Personalizar Boneco</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCatalogMode('player-character');
                              setCatalogFilter('character');
                              setPreviewCatalogId(playerHeroAssetId || CURATED_3D_CATALOG[0]?.id || '');
                              setPreviewFinish('original');
                              setShowCatalogModal(true);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 rounded-lg text-amber-200 font-medium cursor-pointer"
                          >
                            <Swords className="w-3.5 h-3.5" />
                            <span>Catálogo 3D</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => playerFileInputRef.current?.click()}
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-stone-300 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 text-amber-400" />
                            <span>
                              {playerCustomFile ? playerCustomFile.name.slice(0, 18) : 'Enviar .GLB'}
                            </span>
                          </button>
                        </>
                      )}

                      <div className="flex items-center gap-1">
                        {MINI_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setPlayerHeroColor(c)}
                            aria-label={`Cor ${c}`}
                            className={`w-4 h-4 rounded-full border cursor-pointer ${
                              playerHeroColor === c
                                ? 'border-white scale-110'
                                : 'border-transparent opacity-70'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => setShowPlayerCreator(false)}
                          className="px-2.5 py-1.5 text-xs text-stone-400 hover:text-stone-200 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={playerCreating}
                          onClick={handlePlayerCreateOwnCharacter}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer"
                        >
                          {playerCreating
                            ? 'Criando...'
                            : playerTokenMode === 'tazo'
                            ? 'Criar Tazo & Abrir Ficha'
                            : 'Colocar na Mesa & Abrir Ficha'}
                        </button>
                      </div>
                    </div>

                    {playerCreateError && (
                      <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded px-2.5 py-1">
                        {playerCreateError}
                      </div>
                    )}
                  </div>
                )}

                {toolMode === 'measure' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-500/30">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-cyan-300 mr-1">Regra:</span>
                      {MEASURE_RULES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          title={r.shortDesc}
                          onClick={() => onSetMeasureRule(r.id)}
                          className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                            measureRule === r.id
                              ? 'bg-cyan-950/70 border-cyan-400 text-cyan-200 font-medium'
                              : 'bg-[#181d27] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSetMeasureSnap(!measureSnap)}
                        className={`px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                          measureSnap
                            ? 'bg-cyan-950/60 border-cyan-500/60 text-cyan-200'
                            : 'bg-[#181d27] border-stone-700 text-stone-300'
                        }`}
                      >
                        {measureSnap ? 'Encaixe: Grade 1x1' : 'Encaixe: Livre'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSetMeasureShare(!measureShare)}
                        className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                          measureShare
                            ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                            : 'bg-[#181d27] border-stone-700 text-stone-400'
                        }`}
                      >
                        {measureShare ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span>{measureShare ? 'Visivel na Mesa' : 'Apenas Voce'}</span>
                      </button>

                      {localRuler && (
                        <button
                          type="button"
                          onClick={onClearRuler}
                          className="px-2.5 py-1 text-xs bg-[#181d27] hover:bg-stone-700 border border-stone-600 rounded-lg text-stone-200 cursor-pointer"
                        >
                          Limpar (Esc)
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>

      {/* 🎯 Banner de marcação visual da chegada do portal no mapa destino */}
      {portalPickState && (
        <div className="pointer-events-auto fixed top-16 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#0e1726]/95 border-2 border-cyan-400 shadow-2xl text-xs text-cyan-100">
          <span className="font-semibold">
            🎯 Clique na casa do mapa onde o portal &ldquo;{portalPickState.portalLabel}&rdquo; deve chegar
          </span>
          {onCancelPickPortalDestination && (
            <button
              type="button"
              onClick={onCancelPickPortalDestination}
              className="px-2.5 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          )}
        </div>
      )}

      {/* 🌀 Aviso flutuante discreto de Portal (sem bloquear a tela — pressione Enter para entrar) */}
      {/* Porta/portal no estilo Skyrim: destino + [Enter] Entrar (Esc fecha). */}
      {activePortalPrompt && (
        <InteractPrompt
          target={
            activePortalPrompt.portal.targetMapName ||
            activePortalPrompt.portal.label ||
            activePortalPrompt.portal.targetMap ||
            'Porta'
          }
          action="Entrar"
          primaryKey={portalActionKey}
          onActivate={onConfirmPortalTeleport}
        />
      )}

      {/* 💾 Modal Salvar Cenário Atual */}
      {showSaveScenarioModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4">
          <div className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden p-4 sm:p-6 bg-[#10141d] border border-emerald-500/50 rounded-2xl shadow-2xl gap-4">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-base min-w-0">
                <Save className="w-5 h-5 shrink-0" />
                <span className="truncate">Salvar Cenário Atual</span>
              </div>
              <button
                type="button"
                onClick={() => setShowSaveScenarioModal(false)}
                className="p-1 text-stone-400 hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-3 text-xs pr-0.5">
              {savedScenarios.length > 0 && (
                <div>
                  <label className="block text-stone-300 mb-1 font-medium">
                    Salvar como novo ou sobrescrever existente:
                  </label>
                  <select
                    value={overwriteScenarioId}
                    onChange={(e) => {
                      const chosenId = e.target.value;
                      setOverwriteScenarioId(chosenId);
                      const chosen = savedScenarios.find((s) => s.id === chosenId);
                      if (chosen) {
                        setNewScenarioName(chosen.name);
                        setNewScenarioDesc(chosen.description || '');
                      }
                    }}
                    className="w-full px-3 py-2 bg-[#181d27] border border-stone-700 rounded-lg text-stone-100 focus:outline-none focus:border-emerald-400"
                  >
                    <option value="">+ Criar novo cenário</option>
                    {savedScenarios.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        Sobrescrever: {sc.name} ({sc.cols}×{sc.rows})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-stone-300 mb-1 font-medium">Nome do Cenário:</label>
                <input
                  type="text"
                  value={newScenarioName}
                  onChange={(e) => setNewScenarioName(e.target.value)}
                  placeholder="Ex: Tumba do Faraó Negro, Andar 2"
                  className="w-full px-3 py-2 bg-[#181d27] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-stone-300 mb-1 font-medium">Descrição (opcional):</label>
                <textarea
                  value={newScenarioDesc}
                  onChange={(e) => setNewScenarioDesc(e.target.value)}
                  placeholder="Ex: Sala com armadilhas de fogo e portais de saída..."
                  rows={2}
                  className="w-full px-3 py-2 bg-[#181d27] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-emerald-400 resize-none"
                />
              </div>
              {(overwriteScenarioId ||
                savedScenarios.some(
                  (s) => s.name.trim().toLowerCase() === newScenarioName.trim().toLowerCase()
                )) && (
                <p className="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-500/40 rounded-lg px-2.5 py-1.5">
                  Atenção: isto vai substituir o mapa salvo selecionado (mantendo o mesmo ID para portais).
                </p>
              )}
              <p className="text-[11px] text-stone-400">
                Serão salvos: relevo de elevação, tipos de piso, props 3D, música ambiente e marcadores táticos. Os heróis dos jogadores permanecerão protegidos na transição!
              </p>
            </div>
            <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-stone-800">
              <button
                type="button"
                onClick={() => {
                  setOverwriteScenarioId('');
                  setShowSaveScenarioModal(false);
                }}
                className="px-3.5 py-1.5 bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!newScenarioName.trim()) return;
                  const targetById = overwriteScenarioId
                    ? savedScenarios.find((s) => s.id === overwriteScenarioId)
                    : undefined;
                  const targetByName = !targetById
                    ? savedScenarios.find(
                        (s) => s.name.trim().toLowerCase() === newScenarioName.trim().toLowerCase()
                      )
                    : undefined;
                  const target = targetById || targetByName;
                  if (
                    target &&
                    !window.confirm(`Sobrescrever o cenário salvo "${target.name}" com o mapa atual?`)
                  ) {
                    return;
                  }
                  onSaveCurrentScenario?.(
                    newScenarioName.trim(),
                    newScenarioDesc.trim(),
                    target?.id
                  );
                  setOverwriteScenarioId('');
                  setShowSaveScenarioModal(false);
                  showToast(
                    target
                      ? `Cenário "${newScenarioName.trim()}" sobrescrito com sucesso!`
                      : `Cenário "${newScenarioName.trim()}" salvo com sucesso!`
                  );
                }}
                disabled={!newScenarioName.trim()}
                className={`px-4 py-1.5 disabled:opacity-50 text-stone-950 text-xs font-bold rounded-lg shadow cursor-pointer transition-colors flex items-center gap-1.5 ${
                  overwriteScenarioId
                    ? 'bg-amber-500 hover:bg-amber-400'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{overwriteScenarioId ? 'Sobrescrever Cenário' : 'Salvar Agora'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 📁 Modal Gerenciador de Cenários */}
      {showScenarioManagerModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4">
          <div className="w-full max-w-2xl p-4 sm:p-6 bg-[#10141d] border border-stone-700/80 rounded-2xl shadow-2xl space-y-4 max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-3 shrink-0">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-sm sm:text-base min-w-0">
                <FolderPlus className="w-5 h-5 shrink-0" />
                <span className="truncate">Gerenciador de Cenários & Mapas ({savedScenarios.length})</span>
              </div>
              <div className="flex items-center gap-2 ml-auto shrink-0">
                <input
                  ref={scenarioImportInputRef}
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      onImportScenario?.(f);
                      e.target.value = '';
                      showToast('Cenário importado com sucesso!');
                    }
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => scenarioImportInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#181d27] hover:bg-stone-700 border border-stone-700 rounded-lg text-xs text-stone-200 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importar Cenário (.JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowScenarioManagerModal(false)}
                  className="p-1 text-stone-400 hover:text-stone-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {savedScenarios.length > 0 && (
              <div className="relative shrink-0">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={scenarioSearch}
                  onChange={(e) => setScenarioSearch(e.target.value)}
                  placeholder="Pesquisar cenários salvos por nome ou descrição..."
                  className="w-full pl-9 pr-8 py-1.5 text-xs bg-[#0c0f15] border border-stone-700/80 rounded-lg text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-500/70"
                />
                {scenarioSearch && (
                  <button
                    type="button"
                    onClick={() => setScenarioSearch('')}
                    aria-label="Limpar pesquisa de cenários"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {savedScenarios.length === 0 ? (
                <div className="p-8 text-center bg-[#0c0f15] border border-dashed border-stone-800 rounded-xl space-y-2">
                  <p className="text-sm text-stone-400">Você ainda não tem cenários salvos no navegador.</p>
                  <p className="text-xs text-stone-500">
                    Crie seu mapa (esculpindo relevo, adicionando pinheiros, muros e tochas) e clique em "Salvar Cenário" na aba Terreno.
                  </p>
                </div>
              ) : (() => {
                const scQ = scenarioSearch.trim().toLowerCase();
                const filteredScenarios = scQ
                  ? savedScenarios.filter(
                      (sc) =>
                        sc.name.toLowerCase().includes(scQ) ||
                        (sc.description || '').toLowerCase().includes(scQ)
                    )
                  : savedScenarios;
                if (filteredScenarios.length === 0) {
                  return (
                    <div className="p-6 text-center bg-[#0c0f15] border border-dashed border-stone-800 rounded-xl text-xs text-stone-400">
                      Nenhum cenário encontrado para "{scenarioSearch}".
                    </div>
                  );
                }
                return filteredScenarios.map((sc) => (
                  <div
                    key={sc.id}
                    className="p-3 sm:p-3.5 bg-[#141923] border border-stone-800 hover:border-amber-500/40 rounded-xl flex flex-wrap items-center justify-between gap-3 transition-colors"
                  >
                    <div className="space-y-1 min-w-0 flex-1 basis-[220px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-stone-100 text-sm truncate">{sc.name}</span>
                        <span className="text-[10px] px-2 py-0.5 bg-stone-800 rounded text-stone-400 whitespace-nowrap">
                          {Object.keys(sc.tiles || {}).length} blocos · {Object.keys(sc.miniatures || {}).length} props 3D
                        </span>
                      </div>
                      {sc.description && (
                        <p className="text-xs text-stone-400 line-clamp-1">{sc.description}</p>
                      )}
                      <p className="text-[10px] text-stone-500">
                        Atualizado em {new Date(sc.updatedAt || sc.createdAt).toLocaleString('pt-BR')}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Sobrescrever o cenário "${sc.name}" com o mapa atual da mesa?`
                            )
                          ) {
                            return;
                          }
                          onSaveCurrentScenario?.(sc.name, sc.description, sc.id);
                          showToast(`Cenário "${sc.name}" sobrescrito com o mapa atual!`);
                        }}
                        title="Salvar o mapa atual por cima deste cenário (mantém portais ligados a ele)"
                        className="px-3 py-1.5 bg-emerald-600/90 hover:bg-emerald-500 text-stone-950 font-bold text-xs rounded-lg cursor-pointer transition-colors shadow"
                      >
                        Sobrescrever
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onLoadScenario?.(sc.id);
                          setShowScenarioManagerModal(false);
                          showToast(`Cenário "${sc.name}" carregado na mesa!`);
                        }}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-stone-950 font-bold text-xs rounded-lg cursor-pointer transition-colors shadow"
                      >
                        Carregar na Mesa
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportScenario?.(sc)}
                        title="Baixar arquivo .JSON deste cenário"
                        className="p-1.5 bg-[#181d27] hover:bg-stone-700 border border-stone-700 rounded-lg text-stone-300 hover:text-white cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Deseja realmente excluir o cenário "${sc.name}"?`)) {
                            onDeleteScenario?.(sc.id);
                            showToast(`Cenário "${sc.name}" excluído.`);
                          }
                        }}
                        title="Excluir cenário"
                        className="p-1.5 bg-rose-950/40 hover:bg-rose-900 border border-rose-500/30 rounded-lg text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {/* 🗺️ Modal Seletor de Mapas / Cenários */}
      {showMapSelectorModal && (() => {
        const sceneList = Object.values(scenes || {});
        const curActiveId = activeSceneId || 'scene-default';
        return (
          <div
            className="pointer-events-auto fixed inset-0 z-[115] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
            onClick={() => setShowMapSelectorModal(false)}
          >
            <div
              className="w-full max-w-2xl max-h-[90dvh] overflow-hidden rounded-2xl border border-amber-500/50 bg-[#10141d] text-stone-100 shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Map className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-amber-200 truncate">
                      Mapas & Cenários ({sceneList.length})
                    </h3>
                    <p className="text-[11px] text-stone-400 truncate">
                      Selecione um cenário para abrir, reunir os jogadores ou gerenciar.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  {role === 'gm' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMapSelectorModal(false);
                        setNewMapName('');
                        setShowAddMapModal(true);
                      }}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Novo Mapa</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMapSelectorModal(false)}
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                    aria-label="Fechar seletor de cenários"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
                {sceneList.map((scene) => {
                  const isActive = scene.id === curActiveId;
                  const usersInScene = (roomState?.users || []).filter(
                    (u) => (u.currentSceneId || 'scene-default') === scene.id
                  ).length;
                  return (
                    <div
                      key={scene.id}
                      onClick={() => {
                        onSelectScene?.(scene.id);
                        setShowMapSelectorModal(false);
                      }}
                      className={`flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-amber-500/15 border-amber-400/70'
                          : 'bg-[#161b24] border-stone-800 hover:border-stone-600 hover:bg-[#1c2330]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Map className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-300' : 'text-stone-400'}`} />
                          <span className="text-sm font-bold text-stone-100 truncate">
                            {scene.name}
                          </span>
                          {isActive && (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-500/25 text-amber-200 border border-amber-400/40">
                              ✓ Atual
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-stone-400">
                          <span className="font-mono-tabular">
                            Grade {scene.cols}×{scene.rows}
                          </span>
                          {usersInScene > 0 && (
                            <span className="text-emerald-300">
                              • {usersInScene} jogador(es) aqui
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectScene?.(scene.id);
                              setShowMapSelectorModal(false);
                            }}
                            className="px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-lg cursor-pointer"
                          >
                            Abrir
                          </button>
                        )}
                        {role === 'gm' && onGatherAllToScene && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Reunir todos os personagens em "${scene.name}"?`)) {
                                onGatherAllToScene(scene.id);
                                onSelectScene?.(scene.id);
                                setShowMapSelectorModal(false);
                              }
                            }}
                            title="Trazer todos os personagens para este mapa"
                            className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0c0f15] hover:bg-sky-950/60 text-sky-300 border border-stone-700 hover:border-sky-500/50 rounded-lg cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Reunir</span>
                          </button>
                        )}
                        {role === 'gm' && onDeleteScene && sceneList.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Excluir o mapa "${scene.name}" permanentemente?`)) {
                                onDeleteScene(scene.id);
                              }
                            }}
                            title="Excluir este mapa"
                            className="p-1.5 text-stone-400 hover:text-rose-300 hover:bg-rose-950/50 rounded-lg border border-transparent hover:border-rose-500/40 cursor-pointer"
                            aria-label={`Excluir mapa ${scene.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {sceneList.length === 0 && (
                  <p className="text-center text-xs text-stone-500 py-8">
                    Nenhum cenário cadastrado ainda.
                  </p>
                )}
              </div>

              {/* Footer */}
              <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
                <button
                  type="button"
                  onClick={() => setShowMapSelectorModal(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-stone-200 bg-stone-800 hover:bg-stone-700 rounded-lg cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 🗺️ Modal para Criar Novo Mapa na Mesa */}
      {showAddMapModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 bg-[#10141d] border border-amber-500/60 rounded-2xl shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-800">
              <div className="flex items-center gap-2 min-w-0">
                <Map className="w-5 h-5 text-amber-400 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold text-amber-200 truncate">Adicionar Novo Mapa à Mesa</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMapModal(false)}
                className="text-stone-400 hover:text-stone-200 p-1 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-stone-200">
              <div>
                <label className="block text-stone-400 mb-1 font-medium">Nome do Mapa / Cenário:</label>
                <input
                  type="text"
                  placeholder="Ex: Cripta Subterrânea, Taverna do Pônei..."
                  value={newMapName}
                  onChange={(e) => setNewMapName(e.target.value)}
                  className="w-full px-3 py-2 bg-[#161c28] border border-stone-700 rounded-xl text-stone-100 placeholder-stone-500 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-stone-400 mb-1 font-medium">Modelo / Origem do Mapa:</label>
                <select
                  value={newMapTemplate}
                  onChange={(e) => setNewMapTemplate(e.target.value)}
                  className="w-full px-3 py-2 bg-[#161c28] border border-stone-700 rounded-xl text-stone-100 focus:outline-none focus:border-amber-400"
                >
                  <optgroup label="── Cenários Prontos 3D ──">
                    {MAP_PRESET_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                  {savedScenarios.length > 0 && (
                    <optgroup label="── Seus Cenários Salvos na Biblioteca ──">
                      {savedScenarios.map((sc) => (
                        <option key={sc.id} value={`saved:${sc.id}`}>
                          🗺️ {sc.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              <p className="text-[11px] text-stone-400">
                O novo mapa será adicionado à lista da mesa. Você e os jogadores poderão alternar entre mapas ou transferir personagens entre eles.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-800">
              <button
                type="button"
                onClick={() => setShowAddMapModal(false)}
                className="px-3 py-1.5 text-xs text-stone-400 hover:text-stone-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const title = newMapName.trim() || 'Novo Mapa';
                  const sceneId = `scene-${Date.now()}`;
                  let tiles = {};
                  let annotations = {};
                  let presetName: MapPresetId = 'blank';
                  let cols = 20;
                  let rows = 20;
                  let environment: import('../types/vtt').SceneEnvironment | undefined;
                  let builtMinis: Record<string, MiniatureData> = {};

                  if (newMapTemplate.startsWith('saved:')) {
                    const savedId = newMapTemplate.replace('saved:', '');
                    const sc = savedScenarios.find((s) => s.id === savedId);
                    if (sc) {
                      tiles = JSON.parse(JSON.stringify(sc.tiles || {}));
                      annotations = JSON.parse(JSON.stringify(sc.annotations || {}));
                    }
                  } else {
                    presetName = (newMapTemplate || 'blank') as MapPresetId;
                    const built = buildMapPreset(presetName);
                    tiles = built.tiles;
                    annotations = built.annotations;
                    cols = built.cols;
                    rows = built.rows;
                    environment = built.environment;
                    builtMinis = built.miniatures;
                  }

                  const newScene: RoomScene = {
                    id: sceneId,
                    name: title,
                    presetName,
                    cols,
                    rows,
                    environment,
                    tiles,
                    annotations,
                  };

                  onCreateScene?.(newScene);
                  Object.values(builtMinis).forEach((m) => {
                    onCreateMini({
                      ...m,
                      id: `mini-${crypto.randomUUID().slice(0, 8)}`,
                      sceneId,
                    });
                  });
                  setShowAddMapModal(false);
                  showToast(`Mapa "${title}" criado com sucesso!`);
                }}
                className="px-4 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-xl shadow cursor-pointer transition-colors"
              >
                Criar e Ir para o Mapa
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🍞 Toast Informativo Flutuante */}
      {libraryToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[130] px-4 py-2 bg-emerald-600 text-stone-950 font-bold text-xs rounded-full shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-200">
          {libraryToast}
        </div>
      )}
      {showQuickHelpModal && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowQuickHelpModal(false);
          }}
        >
          <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-stone-700 bg-[#11151d] p-4 sm:p-5 text-stone-100 shadow-2xl gap-4">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 pb-2.5">
              <h2 className="text-sm font-bold text-amber-300 truncate">Guia Rápido & Atalhos — RPG Ação</h2>
              <button
                type="button"
                onClick={() => setShowQuickHelpModal(false)}
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
                aria-label="Fechar guia rápido"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-stone-800 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-amber-200">🎥 Câmera</p>
                <p className="text-stone-300">• <strong>Botão direito + arrastar:</strong> girar câmera</p>
                <p className="text-stone-300">• <strong>Scroll:</strong> aproximar / afastar zoom</p>
                <p className="text-stone-300">• <strong>Botão Ombro:</strong> visão 3ª pessoa seguindo seu herói</p>
              </div>
              <div className="rounded-xl border border-amber-800/50 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-violet-200">Magias no Modo Game</p>
                <p>Use um mago ou equipe um cajado. Se tiver um arco equipado, guarde-o na mochila.</p>
                <p>Segure o botão direito para mirar. Escolha com a roda do mouse ou com as teclas <strong>1–4</strong>.</p>
                <p>Segure o esquerdo para carregar e solte para lançar. Solte o direito, mova-se ou pressione Esc para cancelar.</p>
                <p>1 Fogo · Dano intenso. 2 Água · Cura você ao acertar. 3 Vento · Maior alcance. 4 Veneno · Dano por três segundos.</p>
              </div>
              <div className="rounded-xl border border-amber-800/50 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-amber-200">Arco e caça no Modo Game</p>
                <p>Abra a mochila com <strong>I</strong> para equipar o arco e fabricar flechas.</p>
                <p>Segure o botão direito para mirar. Puxe o esquerdo e solte para disparar. Solte o direito, mova-se ou pressione Esc para cancelar.</p>
                <p>Agache com <strong>C</strong> e acerte por trás para causar dano dobrado antes do combate.</p>
                <p>Chegue perto do monstro abatido e pressione <strong>Enter</strong> para recolher carne e couro.</p>
              </div>
              <div className="rounded-xl border border-stone-800 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-sky-300">🧙 Mover & Girar</p>
                <p className="text-stone-300">• <strong>F:</strong> abrir / fechar ficha do seu personagem</p>
                <p className="text-stone-300">• <strong>Clique</strong> na miniatura ou marcador para selecionar</p>
                <p className="text-stone-300">• <strong>WASD / Setas:</strong> andar casa a casa</p>
                <p className="text-stone-300">• <strong>Q / E:</strong> girar 90° (esquerda / direita)</p>
              </div>
              <div className="rounded-xl border border-stone-800 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-emerald-300">🧱 Edição em Grupo (Mestre)</p>
                <p className="text-stone-300">• <strong>Selecionar Área:</strong> arraste no mapa para pegar vários</p>
                <p className="text-stone-300">• <strong>Q / E:</strong> gira o grupo inteiro junto</p>
                <p className="text-stone-300">• <strong>Ctrl+C / Ctrl+V:</strong> copiar e colar · <strong>Ctrl+Z:</strong> desfazer</p>
              </div>
              <div className="rounded-xl border border-stone-800 bg-[#0b0e14] p-3 space-y-1">
                <p className="font-semibold text-rose-300">⚔️ Combate & IA</p>
                <p className="text-stone-300">• <strong>Atacar</strong> (ou botão na Ficha): mire e clique no alvo</p>
                <p className="text-stone-300">• <strong>M:</strong> régua de distância · <strong>H:</strong> ocultar/mostrar painel</p>
                <p className="text-stone-300">• <strong>IA:</strong> crie/edite mapas, envie imagem ou atualize fichas</p>
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setShowQuickHelpModal(false)}
                className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}

      {showTerrainModal && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-sm"
          onClick={() => setShowTerrainModal(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[90dvh] overflow-hidden rounded-2xl border border-emerald-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-emerald-200 truncate">
                  Terrenos & Preenchimento do Chão
                </h2>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Escolha um terreno para pintar casa a casa com o pincel ou preencha todo o tabuleiro de uma vez.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTerrainModal(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
                aria-label="Fechar modal de terrenos"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {TERRAINS.map((t) => {
                  const isSelected = !sculptBrush.erase && sculptBrush.terrain === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`rounded-xl border overflow-hidden flex flex-col transition-colors ${
                        isSelected
                          ? 'bg-emerald-950/35 border-emerald-400 shadow-sm'
                          : 'bg-[#161b24] border-stone-800 hover:border-stone-600'
                      }`}
                    >
                      <div
                        className="h-16 w-full relative border-b border-black/30"
                        style={{ background: t.previewBg }}
                      >
                        {isSelected && (
                          <span className="absolute top-1.5 right-1.5 px-2 py-0.5 text-[10px] font-bold rounded-full bg-black/70 text-emerald-300 border border-emerald-400/50">
                            ✓ Pincel ativo
                          </span>
                        )}
                      </div>
                      <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                        <div>
                          <p className="text-xs font-bold text-stone-100">{t.label}</p>
                          <p className="text-[10px] text-stone-400 mt-0.5 leading-snug">
                            {t.desc}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onSetToolMode('sculpt');
                              onSetSculptBrush({ ...sculptBrush, terrain: t.id, erase: false });
                              setShowTerrainModal(false);
                            }}
                            className={`w-full py-1.5 text-[11px] font-semibold rounded-lg cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-emerald-500 text-stone-950'
                                : 'bg-[#222938] hover:bg-emerald-600 text-stone-100 hover:text-stone-950'
                            }`}
                          >
                            Usar no Pincel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSetSculptBrush({ ...sculptBrush, terrain: t.id, erase: false });
                              onFillBoard(t.id);
                              setShowTerrainModal(false);
                            }}
                            className="w-full py-1.5 text-[11px] font-medium rounded-lg border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-200 cursor-pointer transition-colors"
                          >
                            Preencher todo o chão
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
              <button
                type="button"
                onClick={() => setShowTerrainModal(false)}
                className="px-4 py-1.5 text-xs font-semibold bg-stone-800 hover:bg-stone-700 text-stone-200 rounded-lg cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {showAdjustSizeModal && selectedMini && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm"
          onClick={() => setShowAdjustSizeModal(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90dvh] overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-amber-200 truncate">
                  Tamanho, Orientação & Colisão — {selectedMini.name}
                </h2>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Configure o espaço no grid, escala fina, rotação 3D e área de bloqueio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdjustSizeModal(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 space-y-5">
              <div>
                <div className="text-xs font-semibold text-stone-300 mb-2">Tamanho no Grid (Footprint)</div>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {FOOTPRINTS.map((fp) => (
                    <button
                      key={fp.value}
                      type="button"
                      onClick={() => onUpdateMini(selectedMini.id, { footprint: fp.value })}
                      className={`px-3 py-2 text-xs font-mono-tabular rounded-xl border cursor-pointer transition-colors ${
                        selectedMini.footprint === fp.value
                          ? 'bg-amber-600 text-stone-950 border-amber-400 font-bold'
                          : 'bg-[#181d27] text-stone-200 border-stone-700 hover:border-stone-500'
                      }`}
                    >
                      {fp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-stone-300 mb-1.5">
                  <span className="font-semibold">Escala Visual</span>
                  <span className="font-mono-tabular text-amber-300 font-bold">
                    {selectedMini.scaleMultiplier.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.25"
                  max="2.5"
                  step="0.05"
                  value={selectedMini.scaleMultiplier}
                  onChange={(e) =>
                    onUpdateMini(selectedMini.id, {
                      scaleMultiplier: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-amber-500"
                />
              </div>

              {selectedMini.format !== 'builtin' && selectedMini.format !== 'image' && (
                <div>
                  <div className="text-xs font-semibold text-stone-300 mb-2">Orientação do Modelo 3D</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMini(selectedMini.id, { fixZUp: !selectedMini.fixZUp })
                      }
                      className={`px-3 py-2 text-xs rounded-xl border cursor-pointer ${
                        selectedMini.fixZUp
                          ? 'bg-sky-900/60 border-sky-500 text-sky-200 font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      Eixo: {selectedMini.fixZUp ? 'Z-Up' : 'Y-Up'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMini(selectedMini.id, {
                          modelRotX: ((selectedMini.modelRotX || 0) + 90) % 360,
                        })
                      }
                      className={`px-3 py-2 text-xs rounded-xl border cursor-pointer ${
                        (selectedMini.modelRotX || 0) !== 0
                          ? 'bg-amber-900/50 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      ↻ X {selectedMini.modelRotX || 0}°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMini(selectedMini.id, {
                          modelRotY: ((selectedMini.modelRotY || 0) + 90) % 360,
                        })
                      }
                      className={`px-3 py-2 text-xs rounded-xl border cursor-pointer ${
                        (selectedMini.modelRotY || 0) !== 0
                          ? 'bg-amber-900/50 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      ↻ Y {selectedMini.modelRotY || 0}°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMini(selectedMini.id, {
                          modelRotZ: ((selectedMini.modelRotZ || 0) + 90) % 360,
                        })
                      }
                      className={`px-3 py-2 text-xs rounded-xl border cursor-pointer ${
                        (selectedMini.modelRotZ || 0) !== 0
                          ? 'bg-amber-900/50 border-amber-500 text-amber-200 font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      ↻ Z {selectedMini.modelRotZ || 0}°
                    </button>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-stone-700/80 bg-[#151a24] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-200">Colisão 3D no Tabuleiro</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onUpdateMini(selectedMini.id, { collision: true })}
                      className={`px-3 py-1 text-xs rounded-lg border cursor-pointer ${
                        selectedMini.collision !== false
                          ? 'bg-rose-600/80 border-rose-400 text-white font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      Bloquear passagem
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateMini(selectedMini.id, { collision: false })}
                      className={`px-3 py-1 text-xs rounded-lg border cursor-pointer ${
                        selectedMini.collision === false
                          ? 'bg-emerald-600/80 border-emerald-400 text-white font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-300'
                      }`}
                    >
                      Permitir passagem
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-stone-300">
                  <label className="flex items-center gap-1.5">
                    <span>Largura X:</span>
                    <select
                      value={selectedMini.collisionWidth ?? selectedMini.footprint}
                      onChange={(e) =>
                        onUpdateMini(selectedMini.id, {
                          collisionWidth: Number(e.target.value),
                        })
                      }
                      className="rounded-lg border border-stone-700 bg-[#0b0e14] px-2 py-1 text-stone-100"
                    >
                      {COLLISION_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {size} {size === 1 ? 'casa' : 'casas'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span>Profundidade Z:</span>
                    <select
                      value={selectedMini.collisionDepth ?? selectedMini.footprint}
                      onChange={(e) =>
                        onUpdateMini(selectedMini.id, {
                          collisionDepth: Number(e.target.value),
                        })
                      }
                      className="rounded-lg border border-stone-700 bg-[#0b0e14] px-2 py-1 text-stone-100"
                    >
                      {COLLISION_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {size} {size === 1 ? 'casa' : 'casas'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMini(selectedMini.id, {
                        collisionWidth: null,
                        collisionDepth: null,
                      })
                    }
                    className="rounded-lg border border-stone-700 px-2.5 py-1 text-[11px] text-stone-300 hover:bg-stone-700 cursor-pointer"
                  >
                    Igualar ao tamanho
                  </button>
                </div>
              </div>
            </div>

            <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
              <button
                type="button"
                onClick={() => setShowAdjustSizeModal(false)}
                className="px-4 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-stone-950 rounded-lg cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {showAdjustAppearanceModal && selectedMini && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm"
          onClick={() => setShowAdjustAppearanceModal(false)}
        >
          <div
            className="w-full max-w-xl max-h-[90dvh] overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-amber-200 truncate">
                  Aparência — {selectedMini.name}
                </h2>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Escolha cor de destaque, material/acabamento e pedestal da miniatura.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdjustAppearanceModal(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 space-y-5">
              <div>
                <div className="text-xs font-semibold text-stone-300 mb-2">Cor da Peça / Anel</div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {MINI_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdateMini(selectedMini.id, { color: c })}
                      className={`w-8 h-8 rounded-full border-2 cursor-pointer transition-transform ${
                        selectedMini.color === c
                          ? 'border-white scale-110 ring-2 ring-amber-400/60'
                          : 'border-stone-700 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-stone-300 mb-2">Acabamento / Material</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {FINISHES.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onUpdateMini(selectedMini.id, { finish: f.id as MiniFinish })}
                      className={`px-3 py-2 text-xs rounded-xl border text-left cursor-pointer transition-colors ${
                        selectedMini.finish === f.id
                          ? 'bg-amber-600/90 border-amber-400 text-stone-950 font-bold'
                          : 'bg-[#181d27] border-stone-700 text-stone-200 hover:border-stone-500'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {!selectedMini.isPropOnly && selectedMini.format !== 'image' && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-stone-300">Pedestal / Base</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMini(selectedMini.id, { showBase: !selectedMini.showBase })
                      }
                      className={`px-2.5 py-1 text-xs rounded-lg border cursor-pointer ${
                        selectedMini.showBase
                          ? 'bg-emerald-700/70 border-emerald-400 text-white font-semibold'
                          : 'bg-[#181d27] border-stone-700 text-stone-400'
                      }`}
                    >
                      {selectedMini.showBase ? 'Base Visível' : 'Base Oculta'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {BASE_STYLES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          onUpdateMini(selectedMini.id, {
                            baseStyle: b.id as BaseStyle,
                            showBase: true,
                          })
                        }
                        className={`px-3 py-2 text-xs rounded-xl border text-left cursor-pointer transition-colors ${
                          (selectedMini.baseStyle || 'rune') === b.id && selectedMini.showBase
                            ? 'bg-sky-600/80 border-sky-400 text-white font-semibold'
                            : 'bg-[#181d27] border-stone-700 text-stone-200 hover:border-stone-500'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
              <button
                type="button"
                onClick={() => setShowAdjustAppearanceModal(false)}
                className="px-4 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-stone-950 rounded-lg cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {showAnnotationPickerModal && (() => {
        const activeTarget = selectedAnnotation || annotationBrush;
        const patchActive = (patch: Partial<AnnotationBrush>) => {
          if (selectedAnnotation) {
            onUpdateAnnotation(selectedAnnotation.id, patch);
          } else {
            onSetAnnotationBrush({ ...annotationBrush, ...patch });
            if (toolMode !== 'annotate') onSetToolMode('annotate');
          }
        };
        return (
          <div
            className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm"
            onClick={() => setShowAnnotationPickerModal(false)}
          >
            <div
              className="w-full max-w-2xl max-h-[90dvh] overflow-hidden rounded-2xl border border-purple-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-purple-200 truncate">
                    Tipo, Etiquetas Rápidas & Cor do Marcador
                  </h2>
                  <p className="text-[11px] text-stone-400 mt-0.5">
                    Escolha a forma, uma etiqueta pronta ou a cor do marcador/portal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAnnotationPickerModal(false)}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 space-y-5">
                <div>
                  <div className="text-xs font-semibold text-stone-300 mb-2">Tipo de Marcador</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {ANNOTATION_KINDS.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => {
                          if (k.id === 'portal' && !activeTarget.targetMap) {
                            const otherScene = scenes
                              ? Object.values(scenes).find((s) => s.id !== activeSceneId)
                              : undefined;
                            patchActive({
                              kind: 'portal',
                              targetMap: otherScene ? otherScene.id : 'blank',
                              targetMapName: otherScene ? otherScene.name : 'Mapa vazio',
                              targetX: otherScene ? Math.floor((otherScene.cols || 16) / 2) : 8,
                              targetZ: otherScene ? Math.floor((otherScene.rows || 16) / 2) : 8,
                              ...(!selectedAnnotation ? { gmOnly: false, color: '#38bdf8' } : {}),
                            });
                          } else {
                            patchActive({ kind: k.id });
                          }
                        }}
                        className={`px-3 py-2.5 text-xs rounded-xl border text-left transition-colors cursor-pointer ${
                          activeTarget.kind === k.id
                            ? 'border-purple-400 bg-purple-950/70 text-purple-100 font-semibold'
                            : 'border-stone-700/70 bg-[#181d27] text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-stone-300 mb-2">Etiquetas Rápidas</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {QUICK_ANNOTATION_TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          const isSecret = tag === 'Tesouro' || tag === 'Armadilha' || tag === 'Segredo';
                          patchActive({
                            label: tag,
                            ...(isSecret ? { gmOnly: true } : {}),
                          });
                        }}
                        className={`px-3 py-2 text-xs rounded-xl border transition-colors cursor-pointer ${
                          activeTarget.label === tag
                            ? 'border-purple-400 bg-purple-950/60 text-purple-100 font-semibold'
                            : 'border-stone-700/80 bg-[#181d27] hover:bg-[#242c3c] text-stone-200'
                        }`}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-stone-300 mb-2">Cor do Marcador</div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {ANNOTATION_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => patchActive({ color: c })}
                        className={`w-8 h-8 rounded-full border-2 cursor-pointer transition-transform ${
                          activeTarget.color === c
                            ? 'border-white scale-110 ring-2 ring-purple-400/60'
                            : 'border-stone-700 opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
                <button
                  type="button"
                  onClick={() => setShowAnnotationPickerModal(false)}
                  className="px-4 py-1.5 text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-stone-950 rounded-lg cursor-pointer"
                >
                  Concluir
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showAnnotationListModal && (() => {
        const annotationsList = Object.values(roomState?.annotations || {});
        return (
          <div
            className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm"
            onClick={() => setShowAnnotationListModal(false)}
          >
            <div
              className="w-full max-w-2xl max-h-[90dvh] overflow-hidden rounded-2xl border border-purple-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-purple-200 truncate">
                    Marcadores & Portais no Cenário ({annotationsList.length})
                  </h2>
                  <p className="text-[11px] text-stone-400 mt-0.5">
                    Clique em um marcador para selecionar e editar ou remova direto da lista.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAnnotationListModal(false)}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
                {annotationsList.length === 0 ? (
                  <p className="text-xs text-stone-400 text-center py-8">
                    Nenhum marcador neste cenário ainda.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {annotationsList.map((ann) => (
                      <div
                        key={ann.id}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border ${
                          selectedAnnotationId === ann.id
                            ? 'bg-purple-950/60 border-purple-400 text-purple-100'
                            : 'bg-[#181d27] border-stone-700/80 text-stone-200 hover:border-stone-500'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectAnnotation(selectedAnnotationId === ann.id ? null : ann.id);
                            setShowAnnotationListModal(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: ann.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                              <span className="truncate">{ann.label || ann.kind}</span>
                              {ann.gmOnly && <EyeOff className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <div className="text-[10px] text-stone-400 font-mono">
                              {formatShortId(ann.id)} · ({ann.x}, {ann.z}) · {ANNOTATION_KINDS.find((k) => k.id === ann.kind)?.label || ann.kind}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAnnotation(ann.id)}
                          aria-label={`Excluir ${ann.label || ann.kind}`}
                          className="p-1.5 rounded-lg text-stone-400 hover:text-rose-400 hover:bg-rose-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
                <button
                  type="button"
                  onClick={() => setShowAnnotationListModal(false)}
                  className="px-4 py-1.5 text-xs font-semibold bg-stone-800 hover:bg-stone-700 text-stone-200 rounded-lg cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {showEnvironmentModal && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-sm"
          onClick={() => setShowEnvironmentModal(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-amber-200 truncate">
                  Céu, Clima & Ambientes Internos
                </h2>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Escolha um céu com nuvens ou um interior pré-renderizado para o mapa atual.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnvironmentModal(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer shrink-0"
                aria-label="Fechar seletor de ambiente"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5 space-y-5">
              {/* Outdoor Skies */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Céus & Clima (Externos)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'starry',
                        icon: '🌌',
                        name: 'Estrelado',
                        desc: 'Noite gótica com lua cheia detalhada e nuvens ao luar',
                      },
                      {
                        id: 'sunny',
                        icon: '☀️',
                        name: 'Ensolarado',
                        desc: 'Céu azul vibrante com nuvens cúmulos e raios solares',
                      },
                      {
                        id: 'sunset',
                        icon: '🌅',
                        name: 'Pôr do Sol',
                        desc: 'Entardecer dourado com nuvens iluminadas em contraluz',
                      },
                      {
                        id: 'sinister',
                        icon: '🕯️',
                        name: 'Sinistro',
                        desc: 'Tempestade rubro-alaranjada com brasas e névoa sombria',
                      },
                      {
                        id: 'fog',
                        icon: '🌫️',
                        name: 'Névoa',
                        desc: 'Neblina densa, nuvens baixas e iluminação difusa',
                      },
                      {
                        id: 'snow',
                        icon: '❄️',
                        name: 'Neve',
                        desc: 'Céu invernal nublado com flocos caindo no tabuleiro',
                      },
                      {
                        id: 'volcano',
                        icon: '🌋',
                        name: 'Vulcão em Erupção',
                        desc: 'Vulcão ativo no horizonte com pluma de fogo, cinzas e brasas incandescentes',
                      },
                      {
                        id: 'hurricane',
                        icon: '🌀',
                        name: 'Olho do Furacão',
                        desc: 'Muralha giratória de tempestade com ventos fortíssimos passando em volta',
                      },
                    ] as { id: SceneEnvironment; icon: string; name: string; desc: string }[]
                  ).map((env) => {
                    const active = (roomState?.environment || 'starry') === env.id;
                    return (
                      <button
                        key={env.id}
                        type="button"
                        onClick={() => onChangeEnvironment?.(env.id)}
                        className={`text-left p-3 rounded-xl border transition-colors cursor-pointer flex flex-col gap-1 ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-amber-100 shadow-sm'
                            : 'bg-[#161b24] border-stone-800 text-stone-200 hover:border-stone-600 hover:bg-[#1c2330]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <span>{env.icon}</span>
                            <span>{env.name}</span>
                          </span>
                          {active && (
                            <span className="text-[10px] font-bold text-amber-300">✓ Ativo</span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-400 leading-snug">{env.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pre-Rendered Interiors */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Interiores Pré-Renderizados (Paredes 360°)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'interior-wood',
                        icon: '🏠',
                        name: 'Casa / Taverna',
                        desc: 'Paredes de madeira, quadros emoldurados, janela medieval e vigas no teto',
                      },
                      {
                        id: 'interior-mansion',
                        icon: '🖼️',
                        name: 'Mansão (RE)',
                        desc: 'Estilo Resident Evil com papel de parede gótico, retratos antigos e estantes',
                      },
                      {
                        id: 'interior-castle',
                        icon: '🏰',
                        name: 'Castelo',
                        desc: 'Salão medieval de pedra com estandartes, vitrais em arco e tochas',
                      },
                    ] as { id: SceneEnvironment; icon: string; name: string; desc: string }[]
                  ).map((env) => {
                    const active = (roomState?.environment || 'starry') === env.id;
                    return (
                      <button
                        key={env.id}
                        type="button"
                        onClick={() => onChangeEnvironment?.(env.id)}
                        className={`text-left p-3 rounded-xl border transition-colors cursor-pointer flex flex-col gap-1 ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100 shadow-sm'
                            : 'bg-[#161b24] border-stone-800 text-stone-200 hover:border-stone-600 hover:bg-[#1c2330]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <span>{env.icon}</span>
                            <span>{env.name}</span>
                          </span>
                          {active && (
                            <span className="text-[10px] font-bold text-emerald-300">✓ Ativo</span>
                          )}
                        </div>
                        <p className="text-[11px] text-stone-400 leading-snug">{env.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0 flex justify-end border-t border-stone-800 px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
              <button
                type="button"
                onClick={() => setShowEnvironmentModal(false)}
                className="px-4 py-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-lg cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {showSceneObjectsModal && typeof document !== 'undefined' && createPortal(
        <div
          className="pointer-events-auto fixed inset-0 z-[300] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
          onClick={() => setShowSceneObjectsModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Objetos neste cenário"
        >
          <div
            className="flex max-h-[88dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div>
                <h2 className="text-sm font-bold text-amber-200">Objetos neste cenário</h2>
                <p className="text-[11px] text-stone-400">
                  {allMinis.length} item(ns) · Selecione para destacar e editar no tabuleiro
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSceneObjectsModal(false)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                aria-label="Fechar objetos do cenário"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {allMinis.map((mini) => {
                  const isSelected = selectedMiniId === mini.id;
                  return (
                    <button
                      key={mini.id}
                      type="button"
                      onClick={() => {
                        onSetToolMode('interact');
                        onSelectMini(mini.id);
                        setShowSceneObjectsModal(false);
                      }}
                      className={`flex min-w-0 items-center gap-2 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                          : 'border-stone-800 bg-[#161b24] text-stone-200 hover:border-stone-600 hover:bg-[#1e2533]'
                      }`}
                    >
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          mini.isPropOnly ? 'bg-emerald-400' : mini.sheet?.isMonster ? 'bg-rose-400' : 'bg-sky-400'
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold">{mini.name}</span>
                        <span className="block truncate font-mono text-[10px] text-stone-400">
                          {formatShortId(mini.id)} · X {Math.round(mini.x)} · Z {Math.round(mini.z)}
                        </span>
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showMusicLibraryModal && typeof document !== 'undefined' && createPortal((() => {
        const tracks = [...customTracks, ...RPG_MUSIC_PRESETS];
        const activeMusic = roomState?.music || null;
        return (
          <div
            className="pointer-events-auto fixed inset-0 z-[300] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
            onClick={() => setShowMusicLibraryModal(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Biblioteca de trilhas"
          >
            <div
              className="flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
                <div>
                  <h2 className="text-sm font-bold text-amber-200">Biblioteca de trilhas</h2>
                  <p className="text-[11px] text-stone-400">
                    {tracks.length} trilha(s) · A música escolhida será reproduzida para todos
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMusicLibraryModal(false)}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                  aria-label="Fechar biblioteca de trilhas"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {tracks.map((track) => {
                    const isCurrent = activeMusic?.videoId === track.videoId;
                    return (
                      <button
                        key={track.videoId}
                        type="button"
                        onClick={() => {
                          onControlMusic({
                            action: 'set_and_play',
                            videoId: track.videoId,
                            title: track.title,
                            positionSec: 0,
                          });
                          setShowMusicLibraryModal(false);
                        }}
                        className={`flex items-center gap-2 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                          isCurrent
                            ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                            : 'border-stone-800 bg-[#161b24] text-stone-200 hover:border-stone-600 hover:bg-[#1e2533]'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: track.color }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold">
                            {isCurrent && activeMusic?.isPlaying ? `Tocando: ${track.title}` : track.title}
                          </span>
                          <span className="block truncate font-mono text-[10px] text-stone-400">
                            {track.mood} · YouTube
                          </span>
                        </span>
                        {isCurrent && <Music className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {showCatalogModal && typeof document !== 'undefined' && createPortal((() => {
        void catalogRevision;
        const driveById: Record<string, GoogleDriveAssetItem> = {};
        const fullCatalog = [...getEffectiveCatalog()];
        const effectiveCatalog =
          catalogMode === 'player-character'
            ? fullCatalog.filter((item) => item.category === 'character')
            : fullCatalog;
        const normalizeSearchText = (value: string) =>
          value
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        const q = normalizeSearchText(catalogSearch.trim());
        const filteredCatalog = effectiveCatalog.filter((c) => {
          const matchCat =
            catalogFilter === 'all'
              ? true
              : catalogFilter === 'scenery'
                ? Boolean(c.isPropOnly)
                : c.category === catalogFilter;
          if (!matchCat) return false;
          if (!q) return true;
          const searchableText = [c.name, c.title, c.description, c.id, c.category]
            .map(normalizeSearchText)
            .join(' ');
          return q.split(/\s+/).every((term) => searchableText.includes(term));
        });
        const previewItem =
          filteredCatalog.find((item) => item.id === previewCatalogId) ||
          filteredCatalog[0] ||
          effectiveCatalog[0];

        return (
          <div
            className="pointer-events-auto fixed inset-0 z-[300] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm"
            onClick={() => setShowCatalogModal(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Catálogo 3D"
          >
            <div
              className="w-full max-w-5xl h-[min(90dvh,780px)] max-h-[90dvh] overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-amber-200 truncate">
                    {catalogMode === 'player-character'
                      ? 'Escolher miniatura do seu personagem'
                      : 'Catálogo 3D — Cenários, Heróis & Monstros'}
                  </h2>
                  <p className="text-[11px] text-stone-400">
                    {filteredCatalog.length} modelo(s) disponível(is) · Clique em um item para inspecionar em 3D
                    {catalogMode === 'player-character'
                      ? ' e escolher para seu personagem.'
                      : ' e colocar na mesa.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                  {catalogMode !== 'player-character' && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCatalogModal(false);
                        setCustomCreateMode('gm');
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-stone-950 rounded-lg cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>+ Criar Personagem Personalizado</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const res = clearUnusedModelCache(allMiniatures || roomState?.miniatures);
                      setCacheNotice(`Cache limpo: ${res.clearedModels} modelos e ${res.clearedBuffers} arquivos liberados da memória.`);
                      setTimeout(() => setCacheNotice(null), 3500);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] bg-[#1a202c] hover:bg-stone-700 border border-stone-700 rounded-lg text-stone-300 hover:text-amber-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3 text-stone-400" />
                    <span>Limpar Cache</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCatalogModal(false)}
                    className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                    aria-label="Fechar catálogo 3D"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_280px] lg:grid-cols-[minmax(0,1fr)_310px] md:overflow-hidden">
                {/* Left: Categories + Search + Grid */}
                <div className="flex flex-col min-h-[240px] max-h-[44dvh] md:max-h-none md:min-h-0 md:overflow-hidden p-3 sm:p-4 gap-2.5 sm:gap-3">
                  <div className="shrink-0 flex flex-nowrap sm:flex-wrap items-center gap-1 p-1 bg-[#0b0e14] border border-stone-800 rounded-xl overflow-x-auto">
                    {(catalogMode === 'player-character'
                      ? [{ id: 'character', label: `🧙 Heróis (${effectiveCatalog.length})` }]
                      : [
                          { id: 'all', label: `Todos (${effectiveCatalog.length})` },
                          { id: 'item', label: '🎁 Itens & Loot' },
                          { id: 'scenery', label: '🏰 Cenário & Props' },
                          { id: 'character', label: '🧙 Heróis' },
                          { id: 'monster', label: '👹 Monstros' },
                          { id: 'home', label: '🏠 Construções' },
                          { id: 'dungeon', label: 'Masmorra' },
                          { id: 'tavern', label: 'Taverna' },
                          { id: 'nature', label: 'Natureza' },
                        ]
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          const nextCat = f.id as typeof catalogFilter;
                          setCatalogFilter(nextCat);
                          const firstInCat = effectiveCatalog.find(
                            (c) =>
                              nextCat === 'all' ||
                              (nextCat === 'scenery' ? Boolean(c.isPropOnly) : c.category === nextCat)
                          );
                          if (firstInCat) {
                            setPreviewCatalogId(firstInCat.id);
                            setPreviewFinish(firstInCat.finish);
                          }
                        }}
                        className={`px-2.5 py-1 text-xs rounded-lg cursor-pointer transition-colors shrink-0 whitespace-nowrap ${
                          catalogFilter === f.id
                            ? 'bg-amber-500/20 text-amber-200 font-semibold border border-amber-500/40'
                            : 'text-stone-400 hover:text-stone-200 border border-transparent'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="shrink-0 relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      autoFocus
                      placeholder="Pesquisar objetos de cenário, heróis ou monstros..."
                      className="w-full pl-9 pr-8 py-2 text-xs bg-[#0b0e14] border border-stone-700/80 rounded-xl text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-amber-500/70"
                    />
                    {catalogSearch && (
                      <button
                        type="button"
                        onClick={() => setCatalogSearch('')}
                        aria-label="Limpar pesquisa"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {cacheNotice && (
                    <div className="shrink-0 text-[11px] text-emerald-400 bg-emerald-950/50 border border-emerald-500/40 rounded-lg px-3 py-1.5">
                      {cacheNotice}
                    </div>
                  )}

                  <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {filteredCatalog.map((item) => {
                        const isPreviewed = previewItem?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setPreviewCatalogId(item.id);
                              setPreviewFinish(item.finish);
                            }}
                            className={`flex flex-col items-start gap-1 p-2.5 text-xs border rounded-xl text-left cursor-pointer transition-colors ${
                              isPreviewed
                                ? 'bg-amber-500/15 border-amber-400 text-amber-100'
                                : 'bg-[#161b24] hover:bg-[#1e2533] border-stone-800 text-stone-200'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 font-semibold w-full">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="truncate">{item.name}</span>
                            </div>
                            <span className="text-[10px] font-mono-tabular text-stone-400">
                              {item.footprint}x{item.footprint} · .{item.format.toUpperCase()} · {item.collision ? 'colisão' : 'livre'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {filteredCatalog.length === 0 && (
                      <p className="text-center text-xs text-stone-500 py-10">
                        Nenhum modelo encontrado para "{catalogSearch}".
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: 3D Preview & Actions */}
                <div className="shrink-0 border-t md:border-t-0 md:border-l border-stone-800 bg-[#0c0f15] p-3.5 sm:p-4 flex flex-col items-center justify-between gap-3 md:min-h-0 md:overflow-y-auto">
                  {previewItem && (
                    <>
                      <div className="w-full flex flex-col items-center gap-2.5">
                        {previewItem.id.startsWith('gdrive:') ? (
                          driveAssetCache[previewItem.id.slice(7)] ? (
                            <ModelPreview3D
                              format={driveAssetCache[previewItem.id.slice(7)].format}
                              assetId={driveAssetCache[previewItem.id.slice(7)].assetId}
                              footprint={previewItem.footprint}
                              scaleMultiplier={previewItem.scaleMultiplier}
                              fixZUp={false}
                              showBase={true}
                              baseStyle="rune"
                              finish={previewFinish}
                              color={previewItem.color}
                              isPropOnly={false}
                              label={previewItem.name}
                              sizePx={230}
                            />
                          ) : (
                            <div className="w-full h-[230px] rounded-xl border border-emerald-500/30 bg-emerald-950/20 flex flex-col items-center justify-center gap-2.5 p-4 text-center">
                              <FolderDown className="w-8 h-8 text-emerald-400" />
                              <div className="text-xs font-bold text-emerald-200">{previewItem.name}</div>
                              <button
                                type="button"
                                disabled={Boolean(loadingDriveAssetId)}
                                onClick={async () => {
                                  const driveItem = driveById[previewItem.id];
                                  if (!driveItem) return;
                                  setLoadingDriveAssetId(driveItem.id);
                                  try {
                                    await downloadDriveAssetToStorage(driveItem);
                                  } catch (err) {
                                    showToast(err instanceof Error ? err.message : 'Erro ao carregar preview do Drive.');
                                  } finally {
                                    setLoadingDriveAssetId(null);
                                  }
                                }}
                                className="px-3 py-1.5 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                              >
                                {loadingDriveAssetId === previewItem.id.slice(7) ? 'Carregando 3D...' : 'Visualizar em 3D'}
                              </button>
                            </div>
                          )
                        ) : (
                          <ModelPreview3D
                            format={previewItem.format}
                            assetId={`cat:${previewItem.id}`}
                            remoteUrl={previewItem.url}
                            footprint={previewItem.footprint}
                            scaleMultiplier={previewItem.scaleMultiplier}
                            fixZUp={previewItem.fixZUp}
                            modelRotX={previewItem.modelRotX}
                            modelRotY={previewItem.modelRotY}
                            modelRotZ={previewItem.modelRotZ}
                            showBase={!previewItem.isPropOnly && previewItem.showBase}
                            baseStyle={previewItem.baseStyle}
                            finish={previewFinish}
                            color={previewItem.color}
                            isPropOnly={previewItem.isPropOnly}
                            modularEquipment={previewItem.modularEquipment}
                            label={previewItem.name}
                            sizePx={230}
                          />
                        )}
                        <div className="w-full text-center space-y-1">
                          <p className="text-xs font-bold text-amber-200">{previewItem.title}</p>
                          <p className="text-[10px] font-mono-tabular text-stone-400">
                            Grade {previewItem.footprint}×{previewItem.footprint} · colisão {previewItem.collision ? `${previewItem.collisionWidth}×${previewItem.collisionDepth}` : 'desativada'}
                          </p>
                          <p className="text-[10px] leading-relaxed text-stone-400">{previewItem.description}</p>
                        </div>
                        <label className="w-full space-y-1 text-[11px] text-stone-300">
                          <span>Acabamento / Material</span>
                          <select
                            value={previewFinish}
                            onChange={(e) => setPreviewFinish(e.target.value as MiniFinish)}
                            className="w-full px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-200"
                          >
                            {FINISHES.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {role === 'gm' && (
                          <div className="w-full space-y-2 border-t border-stone-800 pt-2">
                            <button
                              type="button"
                              onClick={() => setShowHomologationEditor((value) => !value)}
                              className="w-full rounded-lg border border-sky-500/40 bg-sky-950/30 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-900/40"
                            >
                              {showHomologationEditor ? 'Ocultar homologação' : 'Ajustar posição, colisão e IA'}
                            </button>
                            {showHomologationEditor && (
                              <form
                                key={`${previewItem.id}-${catalogRevision}`}
                                className="space-y-2 rounded-lg border border-stone-800 bg-[#111722] p-2 text-left"
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  const data = new FormData(event.currentTarget);
                                  const number = (key: string, fallback: number) => {
                                    const value = Number(data.get(key));
                                    return Number.isFinite(value) ? value : fallback;
                                  };
                                  const override: CatalogHomologationOverride = {
                                    title: String(data.get('title') || previewItem.title).trim(),
                                    name: String(data.get('title') || previewItem.title).trim(),
                                    description: String(data.get('description') || '').trim(),
                                    footprint: number('footprint', previewItem.footprint) as FootprintSize,
                                    scaleMultiplier: number('scaleMultiplier', previewItem.scaleMultiplier),
                                    modelRotX: number('modelRotX', previewItem.modelRotX || 0),
                                    modelRotY: number('modelRotY', previewItem.modelRotY || 0),
                                    modelRotZ: number('modelRotZ', previewItem.modelRotZ || 0),
                                    collision: data.has('collision'),
                                    collisionWidth: number('collisionWidth', previewItem.collisionWidth),
                                    collisionDepth: number('collisionDepth', previewItem.collisionDepth),
                                  };
                                  saveCatalogOverride(previewItem.id, override);
                                  setPreviewFinish(previewItem.finish);
                                  showToast(`Homologação de "${override.title}" salva neste navegador.`);
                                }}
                              >
                                <label className="block space-y-1 text-[10px] text-stone-300">
                                  <span>Título para o catálogo e para a IA</span>
                                  <input name="title" required defaultValue={previewItem.title} className="w-full rounded border border-stone-700 bg-[#0b0e14] px-2 py-1 text-[11px]" />
                                </label>
                                <label className="block space-y-1 text-[10px] text-stone-300">
                                  <span>Descrição semântica para a IA</span>
                                  <textarea name="description" required rows={3} defaultValue={previewItem.description} className="w-full resize-y rounded border border-stone-700 bg-[#0b0e14] px-2 py-1 text-[11px]" />
                                </label>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <label className="text-[10px] text-stone-300">Grade
                                    <select name="footprint" defaultValue={previewItem.footprint} className="mt-1 w-full rounded border border-stone-700 bg-[#0b0e14] px-1 py-1 text-[11px]">
                                      {[0.5, 1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}×{value}</option>)}
                                    </select>
                                  </label>
                                  <label className="text-[10px] text-stone-300">Escala
                                    <input name="scaleMultiplier" type="number" min="0.05" max="10" step="0.05" defaultValue={previewItem.scaleMultiplier} className="mt-1 w-full rounded border border-stone-700 bg-[#0b0e14] px-1 py-1 text-[11px]" />
                                  </label>
                                </div>
                                <div className="grid grid-cols-3 gap-1.5">
                                  {(['X', 'Y', 'Z'] as const).map((axis) => (
                                    <label key={axis} className="text-[10px] text-stone-300">Rotação {axis}
                                      <select name={`modelRot${axis}`} defaultValue={previewItem[`modelRot${axis}`] || 0} className="mt-1 w-full rounded border border-stone-700 bg-[#0b0e14] px-1 py-1 text-[11px]">
                                        {[0, 90, 180, 270].map((value) => <option key={value} value={value}>{value}°</option>)}
                                      </select>
                                    </label>
                                  ))}
                                </div>
                                <label className="flex items-center gap-2 text-[10px] text-stone-300">
                                  <input name="collision" type="checkbox" defaultChecked={previewItem.collision} className="accent-rose-500" />
                                  Bloquear passagem
                                </label>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <label className="text-[10px] text-stone-300">Colisão X
                                    <input name="collisionWidth" type="number" min="0.5" max="8" step="0.5" defaultValue={previewItem.collisionWidth} className="mt-1 w-full rounded border border-stone-700 bg-[#0b0e14] px-1 py-1 text-[11px]" />
                                  </label>
                                  <label className="text-[10px] text-stone-300">Colisão Z
                                    <input name="collisionDepth" type="number" min="0.5" max="8" step="0.5" defaultValue={previewItem.collisionDepth} className="mt-1 w-full rounded border border-stone-700 bg-[#0b0e14] px-1 py-1 text-[11px]" />
                                  </label>
                                </div>
                                <div className="flex gap-1.5">
                                  <button type="submit" className="flex-1 rounded bg-sky-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-sky-500">Salvar ajuste</button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      resetCatalogOverride(previewItem.id);
                                      showToast('Ajustes locais removidos; usando homologação padrão.');
                                    }}
                                    className="rounded border border-stone-700 px-2 py-1 text-[10px] text-stone-300 hover:bg-stone-800"
                                  >
                                    Restaurar
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="w-full flex flex-col gap-2 pt-2 border-t border-stone-800">
                        {previewItem.id.startsWith('gdrive:') ? (
                          catalogMode === 'player-character' ? (
                            <button
                              type="button"
                              disabled={Boolean(loadingDriveAssetId)}
                              onClick={async () => {
                                const driveItem = driveById[previewItem.id];
                                if (!driveItem) return;
                                setLoadingDriveAssetId(driveItem.id);
                                try {
                                  const { assetId, name } = await downloadDriveAssetToStorage(driveItem);
                                  const buf = await fetchAssetBuffer(assetId);
                                  const file = new File([buf], name, { type: 'model/gltf-binary' });
                                  setPlayerCustomFile(file);
                                  setPlayerTokenMode('3d');
                                  setShowCatalogModal(false);
                                  showToast(`"${previewItem.name}" escolhido para seu personagem.`);
                                } catch (err) {
                                  showToast(err instanceof Error ? err.message : 'Erro ao baixar do Google Drive.');
                                } finally {
                                  setLoadingDriveAssetId(null);
                                }
                              }}
                              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{loadingDriveAssetId === previewItem.id.slice(7) ? 'Baixando do Drive...' : 'Escolher para meu personagem'}</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={Boolean(loadingDriveAssetId)}
                                onClick={() => {
                                  const driveItem = driveById[previewItem.id];
                                  if (driveItem) {
                                    void spawnDriveCatalogAsset(
                                      driveItem,
                                      previewItem.name,
                                      previewFinish,
                                      previewItem.category === 'monster'
                                    );
                                  }
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>{loadingDriveAssetId === previewItem.id.slice(7) ? 'Baixando do Drive...' : 'Colocar na Mesa'}</span>
                              </button>
                              {selectedMini && (
                                <button
                                  type="button"
                                  disabled={Boolean(loadingDriveAssetId)}
                                  onClick={() => {
                                    const driveItem = driveById[previewItem.id];
                                    if (driveItem) void applyDriveCatalogAssetToSelected(driveItem, previewItem.name, previewFinish);
                                  }}
                                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Aplicar em "{selectedMini.name}"</span>
                                </button>
                              )}
                            </>
                          )
                        ) : catalogMode === 'player-character' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPlayerHeroAssetId(previewItem.id);
                              setPlayerCustomFile(null);
                              setPlayerTokenMode('3d');
                              setShowCatalogModal(false);
                              showToast(`Miniatura "${previewItem.title}" escolhida para seu personagem.`);
                            }}
                            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Escolher para meu personagem</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                spawnCatalogAsset(previewItem, previewFinish);
                                setShowCatalogModal(false);
                              }}
                              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-lg cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Colocar na Mesa</span>
                            </button>
                            {selectedMini && (
                              <button
                                type="button"
                                onClick={() => {
                                  applyCatalogAssetToSelected(previewItem, previewFinish);
                                  setShowCatalogModal(false);
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-stone-950 rounded-lg cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Aplicar em "{selectedMini.name}"</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {importDraft && (
        <div
          className="pointer-events-auto fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-sm"
          onClick={clearImportDraft}
        >
          <div
            className="w-full max-w-5xl max-h-[92dvh] overflow-hidden rounded-2xl border border-amber-500/40 bg-[#10141c] text-stone-100 shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-stone-800 px-3.5 sm:px-5 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-amber-200 flex flex-wrap items-center gap-2">
                  <span>Importar e Alinhar Modelo 3D</span>
                  <span className="rounded bg-sky-950/80 border border-sky-500/40 px-1.5 py-0.5 text-[10px] font-mono-tabular text-sky-300">
                    {importDraft.format === 'image'
                      ? 'TAZO (IMAGEM)'
                      : `.${importDraft.format.toUpperCase()}`}
                  </span>
                </h2>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Confira a frente do modelo, ajuste a posição de pé, descreva para a IA e configure a colisão antes de colocar na mesa.
                </p>
              </div>
              <button
                type="button"
                onClick={clearImportDraft}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
                aria-label="Fechar modal de importação"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body: 3D Preview Left + Form Right */}
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)] gap-4 sm:gap-5 p-3.5 sm:p-5">
              {/* Left Column: 3D Preview + Orientation Quick Controls */}
              <div className="flex flex-col items-center gap-3">
                <ModelPreview3D
                  format={importDraft.format}
                  assetId={importDraft.preUploadedAssetId}
                  rawObject={importDraft.rawObject as THREE.Object3D | null}
                  imagePreviewUrl={importDraft.previewUrl}
                  footprint={importDraft.footprint}
                  scaleMultiplier={importDraft.scaleMultiplier}
                  fixZUp={importDraft.fixZUp}
                  modelRotX={importDraft.modelRotX}
                  modelRotY={importDraft.modelRotY}
                  modelRotZ={importDraft.modelRotZ}
                  showBase={importDraft.format === 'image' ? false : importDraft.showBase}
                  baseStyle={importDraft.baseStyle}
                  finish={importDraft.finish}
                  color={importDraft.color}
                  isPropOnly={importDraft.isPropOnly}
                  showFrontIndicator={importDraft.format !== 'image'}
                  autoRotate={false}
                  showCollision={importDraft.collision}
                  collisionWidth={importDraft.collisionWidth}
                  collisionDepth={importDraft.collisionDepth}
                  label={importDraft.name}
                  sizePx={290}
                />

                {importDraft.format !== 'image' && (
                  <div className="w-full space-y-2.5 rounded-xl border border-stone-800 bg-[#0b0e14] p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-emerald-300">
                        1. Frente do modelo (seta verde)
                      </span>
                      <span className="font-mono-tabular text-stone-400">
                        Y: {importDraft.modelRotY}°
                      </span>
                    </div>
                    <p className="text-[10px] leading-relaxed text-stone-400">
                      Arraste o 3D acima para inspecionar. O rosto/frente deve apontar para a seta <strong className="text-emerald-300">FRENTE</strong>.
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[0, 90, 180, 270].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => updateImportDraft({ modelRotY: deg })}
                          className={`py-1 text-xs font-mono-tabular rounded-lg border cursor-pointer transition-colors ${
                            importDraft.modelRotY === deg
                              ? 'bg-emerald-600 text-stone-950 border-emerald-400 font-bold'
                              : 'bg-[#161b24] text-stone-300 border-stone-700 hover:border-stone-500'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>

                    <div className="pt-1 border-t border-stone-800/80 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-amber-200">
                          2. Posição de pé (se veio deitado)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateImportDraft({
                              fixZUp: false,
                              modelRotX: 0,
                              modelRotY: 0,
                              modelRotZ: 0,
                            })
                          }
                          className="text-[10px] text-stone-400 hover:text-white underline cursor-pointer"
                        >
                          Resetar
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateImportDraft({ fixZUp: !importDraft.fixZUp })}
                          className={`px-2 py-1.5 text-[11px] rounded-lg border cursor-pointer ${
                            importDraft.fixZUp
                              ? 'bg-sky-900/60 border-sky-500 text-sky-200 font-semibold'
                              : 'bg-[#161b24] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          {importDraft.fixZUp ? 'Z-Up ✓' : 'Y-Up'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateImportDraft({
                              modelRotX: (importDraft.modelRotX + 90) % 360,
                            })
                          }
                          title="Inclinar 90° no eixo X (frente/trás)"
                          className={`px-2 py-1.5 text-[11px] font-mono-tabular rounded-lg border cursor-pointer ${
                            importDraft.modelRotX !== 0
                              ? 'bg-amber-900/50 border-amber-500 text-amber-200 font-semibold'
                              : 'bg-[#161b24] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          ↻ X {importDraft.modelRotX}°
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateImportDraft({
                              modelRotZ: (importDraft.modelRotZ + 90) % 360,
                            })
                          }
                          title="Inclinar 90° no eixo Z (lateral)"
                          className={`px-2 py-1.5 text-[11px] font-mono-tabular rounded-lg border cursor-pointer ${
                            importDraft.modelRotZ !== 0
                              ? 'bg-amber-900/50 border-amber-500 text-amber-200 font-semibold'
                              : 'bg-[#161b24] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          ↻ Z {importDraft.modelRotZ}°
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {importDraft.dimInfo && (
                  <p className="text-[10px] font-mono-tabular text-stone-400 text-center">
                    Bruto: {importDraft.dimInfo.rawWidth}×{importDraft.dimInfo.rawHeight}×
                    {importDraft.dimInfo.rawDepth} · Final: {importDraft.dimInfo.finalHeight}u
                  </p>
                )}
              </div>

              {/* Right Column: Name, Type, AI Description, Collision, Scale & Visual */}
              <div className="space-y-4">
                {/* Type Selector */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-stone-300">Tipo na Mesa</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateImportDraft({
                          isPropOnly: false,
                          ownerName: importDraft.ownerName === '__GM__' ? '' : importDraft.ownerName,
                          showBase: importDraft.format !== 'image',
                        })
                      }
                      className={`px-2.5 py-2 text-xs rounded-xl border cursor-pointer transition-colors ${
                        !importDraft.isPropOnly && importDraft.ownerName !== '__GM__'
                          ? 'bg-sky-600 text-white border-sky-400 font-semibold'
                          : 'bg-[#161b24] text-stone-300 border-stone-700 hover:border-stone-500'
                      }`}
                    >
                      🧙 Personagem
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateImportDraft({
                          isPropOnly: false,
                          ownerName: '__GM__',
                          showBase: importDraft.format !== 'image',
                        })
                      }
                      className={`px-2.5 py-2 text-xs rounded-xl border cursor-pointer transition-colors ${
                        !importDraft.isPropOnly && importDraft.ownerName === '__GM__'
                          ? 'bg-rose-600 text-white border-rose-400 font-semibold'
                          : 'bg-[#161b24] text-stone-300 border-stone-700 hover:border-stone-500'
                      }`}
                    >
                      👹 Monstro / NPC
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateImportDraft({
                          isPropOnly: true,
                          ownerName: '__GM__',
                          showBase: false,
                        })
                      }
                      className={`px-2.5 py-2 text-xs rounded-xl border cursor-pointer transition-colors ${
                        importDraft.isPropOnly
                          ? 'bg-emerald-600 text-stone-950 border-emerald-400 font-semibold'
                          : 'bg-[#161b24] text-stone-300 border-stone-700 hover:border-stone-500'
                      }`}
                    >
                      🧱 Cenário / Objeto
                    </button>
                  </div>
                </div>

                {/* Name & Owner */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-stone-300">
                      Nome do {importDraft.isPropOnly ? 'Objeto / Cenário' : 'Personagem'}
                    </span>
                    <input
                      type="text"
                      maxLength={60}
                      value={importDraft.name}
                      onChange={(e) => updateImportDraft({ name: e.target.value })}
                      placeholder="Ex.: Mesa de Taverna, Cavaleiro..."
                      className="w-full px-3 py-2 text-xs font-medium bg-[#0b0e14] border border-stone-700 rounded-lg text-stone-100 focus:border-amber-400 focus:outline-none"
                    />
                  </label>

                  {!importDraft.isPropOnly && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-stone-300">Controle / Dono</span>
                      <select
                        value={importDraft.ownerName}
                        onChange={(e) => updateImportDraft({ ownerName: e.target.value })}
                        className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-stone-700 rounded-lg text-stone-200"
                      >
                        <option value="">Qualquer Jogador</option>
                        <option value="__GM__">Somente Mestre (Monstro / NPC)</option>
                        {(roomState?.users || [])
                          .filter((u) => u.role === 'player')
                          .map((u) => (
                            <option key={u.id} value={u.name}>
                              Jogador: {u.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                </div>

                {/* AI Description */}
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-amber-200">
                    Descrição para o Assistente de IA
                  </span>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={importDraft.aiDescription}
                    onChange={(e) => updateImportDraft({ aiDescription: e.target.value })}
                    placeholder={
                      importDraft.isPropOnly
                        ? 'Ex.: Casa medieval de pedra com porta na frente, mesa grande de madeira, árvore alta...'
                        : 'Ex.: Arqueira elfa ciumenta, romântica e protetora. Não abandona os amigos...'
                    }
                    className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-stone-700 rounded-lg text-stone-100 placeholder:text-stone-500 focus:border-amber-400 focus:outline-none resize-none"
                  />
                  <span className="block text-[10px] text-stone-400">
                    Para personagens, escreva aparência, personalidade e vínculos. Ex.: ciumenta, leal, tímida ou “não sente ciúme”.
                  </span>
                </label>

                {/* Collision Configuration */}
                <div className="rounded-xl border border-stone-800 bg-[#0b0e14] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-rose-300">Colisão (Bloqueio de Movimento)</p>
                      <p className="text-[10px] text-stone-400">
                        Quando ativa, impede que personagens atravessem a área destacada em vermelho no 3D.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateImportDraft({
                          collision: !importDraft.collision,
                          collisionWidth: importDraft.collisionWidth || importDraft.footprint,
                          collisionDepth: importDraft.collisionDepth || importDraft.footprint,
                        })
                      }
                      aria-pressed={importDraft.collision}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer shrink-0 transition-colors ${
                        importDraft.collision
                          ? 'bg-rose-600 text-white border-rose-400'
                          : 'bg-[#161b24] text-stone-300 border-stone-700 hover:border-stone-500'
                      }`}
                    >
                      {importDraft.collision ? '✓ Colisão Ativa' : 'Sem Colisão'}
                    </button>
                  </div>

                  {importDraft.collision && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-stone-800/80">
                      <label className="space-y-1 text-[11px] text-stone-300">
                        <div className="flex justify-between">
                          <span>Largura (X)</span>
                          <span className="font-mono-tabular text-rose-300">
                            {importDraft.collisionWidth.toFixed(1)} casas
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.5"
                          max="4"
                          step="0.5"
                          value={importDraft.collisionWidth}
                          onChange={(e) =>
                            updateImportDraft({ collisionWidth: parseFloat(e.target.value) })
                          }
                          className="w-full accent-rose-500"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-stone-300">
                        <div className="flex justify-between">
                          <span>Profundidade (Z)</span>
                          <span className="font-mono-tabular text-rose-300">
                            {importDraft.collisionDepth.toFixed(1)} casas
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.5"
                          max="4"
                          step="0.5"
                          value={importDraft.collisionDepth}
                          onChange={(e) =>
                            updateImportDraft({ collisionDepth: parseFloat(e.target.value) })
                          }
                          className="w-full accent-rose-500"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Grid Size, Scale & Material */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-stone-300">Tamanho na Grade</span>
                    <div className="flex flex-wrap gap-1">
                      {FOOTPRINTS.map((fp) => (
                        <button
                          key={fp.value}
                          type="button"
                          onClick={() =>
                            updateImportDraft({
                              footprint: fp.value,
                              collisionWidth: fp.value,
                              collisionDepth: fp.value,
                            })
                          }
                          className={`px-2 py-1 text-xs font-mono-tabular rounded-lg border cursor-pointer ${
                            importDraft.footprint === fp.value
                              ? 'bg-amber-600 text-stone-950 border-amber-500 font-semibold'
                              : 'bg-[#161b24] text-stone-300 border-stone-700'
                          }`}
                        >
                          {fp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="space-y-1 text-xs text-stone-300">
                    <div className="flex justify-between">
                      <span className="font-semibold">Escala Visual</span>
                      <span className="font-mono-tabular text-amber-300">
                        {importDraft.scaleMultiplier.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.25"
                      max="2.5"
                      step="0.05"
                      value={importDraft.scaleMultiplier}
                      onChange={(e) =>
                        updateImportDraft({ scaleMultiplier: parseFloat(e.target.value) })
                      }
                      className="w-full accent-amber-500 mt-1"
                    />
                  </label>
                </div>

                {/* Visual Finish / Base / Color */}
                <div className="flex flex-wrap items-center gap-2">
                  {importDraft.format !== 'image' && (
                    <button
                      type="button"
                      onClick={() =>
                        updateImportDraft({
                          finish: importDraft.finish === 'original' ? 'stone' : 'original',
                        })
                      }
                      className={`px-2.5 py-1.5 text-xs rounded-lg border cursor-pointer ${
                        importDraft.finish === 'original'
                          ? 'bg-emerald-900/60 border-emerald-500 text-emerald-200 font-medium'
                          : 'bg-[#161b24] border-stone-700 text-stone-300'
                      }`}
                    >
                      {importDraft.finish === 'original' ? '✓ Textura Original' : 'Manter Textura'}
                    </button>
                  )}

                  <select
                    value={importDraft.finish}
                    onChange={(e) =>
                      updateImportDraft({ finish: e.target.value as MiniFinish })
                    }
                    className="px-2.5 py-1.5 text-xs bg-[#0b0e14] border border-stone-700 rounded-lg text-stone-200"
                  >
                    {FINISHES.map((f) => (
                      <option key={f.id} value={f.id}>
                        {importDraft.format === 'image' ? 'Borda' : 'Material'}: {f.label}
                      </option>
                    ))}
                  </select>

                  {importDraft.format !== 'image' && !importDraft.isPropOnly && (
                    <select
                      value={importDraft.baseStyle}
                      onChange={(e) =>
                        updateImportDraft({ baseStyle: e.target.value as BaseStyle })
                      }
                      className="px-2.5 py-1.5 text-xs bg-[#0b0e14] border border-stone-700 rounded-lg text-stone-200"
                    >
                      {BASE_STYLES.map((b) => (
                        <option key={b.id} value={b.id}>
                          Base: {b.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {importDraft.format === 'image' && (
                    <div className="flex items-center gap-1">
                      {MINI_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => updateImportDraft({ color: c })}
                          aria-label={`Cor ${c}`}
                          className={`w-4 h-4 rounded-full border cursor-pointer ${
                            importDraft.color === c
                              ? 'border-white scale-110'
                              : 'border-transparent opacity-70'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {importError && (
                  <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-2">
                    {importError}
                  </div>
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 sm:gap-2.5 border-t border-stone-800 px-3.5 sm:px-5 py-3 bg-[#0c0f15] rounded-b-2xl">
              <button
                type="button"
                onClick={clearImportDraft}
                className="px-3.5 py-2 text-xs font-medium text-stone-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              {selectedMini && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => handleConfirmImport(true)}
                  className="px-3.5 py-2 text-xs font-semibold bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer"
                >
                  {uploading ? 'Salvando...' : `Aplicar em "${selectedMini.name}"`}
                </button>
              )}
              <button
                type="button"
                disabled={uploading}
                onClick={() => handleConfirmImport(false)}
                className="px-4 py-2 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-stone-950 rounded-lg cursor-pointer shadow-sm"
              >
                {uploading ? 'Salvando...' : 'Salvar e Colocar na Mesa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAIAssistant && (
        <AIAssistantDialog
          roomState={aiRoomState || roomState}
          role={role}
          userName={userName}
          onClose={() => setShowAIAssistant(false)}
          onApplyScenario={onApplyAiScenario}
          onApplySheet={onApplyAiSheet}
          canUndo={canUndo}
          onUndo={onUndo}
        />
      )}

      {inventoryMiniId && roomState?.miniatures[inventoryMiniId] && (() => {
        const bagOwner = roomState.miniatures[inventoryMiniId];
        const bagScene = bagOwner.sceneId || 'scene-default';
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
            inCombat={Boolean(roomState?.combat?.active)}
            onUpdateMini={onUpdateMini}
            onDropItem={onDropItem}
            onOpenCustomizer={() => setModularCustomizerMiniId(inventoryMiniId)}
            onNotice={(msg) => showToast(msg)}
            onClose={() => setInventoryMiniId(null)}
          />
        );
      })()}

      {customCreateMode && (
        <ModularCustomizerModal
          mini={{
            id: '__new_custom__',
            name:
              customCreateMode === 'player'
                ? playerCharName.trim() || userName || 'Novo Herói'
                : 'Personagem Personalizado',
            format: 'glb',
            remoteUrl: getRaceUrl(playerCustomModular?.race || 'human_male'),
            x: 7,
            z: 7,
            rotationY: 0,
            footprint: 1,
            scaleMultiplier: 1,
            fixZUp: false,
            showBase: true,
            baseStyle: 'rune',
            color: customCreateMode === 'player' ? playerHeroColor || '#10b981' : '#10b981',
            finish: 'original',
            hp: 35,
            maxHp: 35,
            ownerName: customCreateMode === 'player' ? userName : '',
            isPropOnly: false,
            modularEquipment:
              customCreateMode === 'player' && playerCustomModular
                ? playerCustomModular
                : getDefaultModularConfig('human_male'),
          }}
          defaultTab="body"
          titleOverride={
            customCreateMode === 'player'
              ? 'Criar Seu Personagem Personalizado'
              : 'Criar Novo Personagem Personalizado na Mesa'
          }
          confirmLabel={
            customCreateMode === 'player' ? 'Usar Esta Aparência' : 'Colocar Personagem na Mesa'
          }
          onApply={(patch) => {
            if (customCreateMode === 'player') {
              setPlayerCustomModular(patch.modularEquipment || getDefaultModularConfig('human_male'));
              setPlayerCustomFile(null);
              setPlayerCreateError(null);
              showToast('Aparência personalizada pronta! Clique em "Colocar na Mesa & Abrir Ficha".');
            } else {
              const existingCount = Object.values(roomState?.miniatures || {}).length;
              const newMini: MiniatureData = {
                id: `mini-${crypto.randomUUID().slice(0, 8)}`,
                name: 'Aventureiro',
                format: 'glb',
                remoteUrl: patch.remoteUrl || getRaceUrl('human_male'),
                assetName: patch.assetName || 'Personagem Personalizado',
                x: Math.max(1, Math.min(14, 5 + (existingCount % 6))),
                z: Math.max(1, Math.min(14, 6 + Math.floor(existingCount / 6))),
                rotationY: 0,
                footprint: 1,
                scaleMultiplier: 1,
                fixZUp: false,
                showBase: true,
                baseStyle: 'rune',
                color: '#10b981',
                finish: 'original',
                hp: 35,
                maxHp: 35,
                ownerName: '',
                isPropOnly: false,
                collision: true,
                collisionWidth: 1,
                collisionDepth: 1,
                autoRig: false,
                modularEquipment: patch.modularEquipment || getDefaultModularConfig('human_male'),
                inventory: [],
                gold: 0,
                sheet: cloneSheet(HERO_SHEET_TEMPLATES[0].sheet),
              };
              onCreateMini(newMini);
              onSelectMini(newMini.id);
              onSetToolMode('interact');
              showToast('Personagem personalizado colocado na mesa! Ele pode pegar armas e poções no chão com Enter.');
            }
          }}
          onClose={() => setCustomCreateMode(null)}
        />
      )}

      {modularCustomizerMiniId && roomState?.miniatures[modularCustomizerMiniId] && (
        <ModularCustomizerModal
          mini={roomState.miniatures[modularCustomizerMiniId]}
          onApply={(patch) => {
            onUpdateMini(modularCustomizerMiniId, patch);
            showToast('Armadura e armas atualizadas na mesa 3D!');
          }}
          onClose={() => setModularCustomizerMiniId(null)}
        />
      )}

      {rigMapperMiniId && roomState?.miniatures[rigMapperMiniId] && (
        <RigMapperModal
          mini={roomState.miniatures[rigMapperMiniId]}
          onSave={(patch) => {
            const target = roomState.miniatures[rigMapperMiniId];
            onUpdateMini(rigMapperMiniId, patch);
            // Persiste tambem como padrao homologado do catalogo e aplica em todas
            // as copias desse mesmo personagem que ja estejam no tabuleiro!
            if (target?.assetId?.startsWith('cat:')) {
              const catId = target.assetId.slice(4);
              saveCatalogOverride(catId, {
                ...(patch.rigConfig !== undefined ? { rigConfig: patch.rigConfig } : {}),
                ...(patch.autoRig !== undefined ? { autoRig: patch.autoRig } : {}),
                ...(patch.modelRotX !== undefined ? { modelRotX: patch.modelRotX } : {}),
                ...(patch.modelRotY !== undefined ? { modelRotY: patch.modelRotY } : {}),
                ...(patch.modelRotZ !== undefined ? { modelRotZ: patch.modelRotZ } : {}),
                ...(patch.fixZUp !== undefined ? { fixZUp: patch.fixZUp } : {}),
              });
              for (const other of Object.values(roomState.miniatures || {})) {
                if (other.id !== target.id && !other.isPropOnly && other.assetId === target.assetId) {
                  onUpdateMini(other.id, patch);
                }
              }
            }
          }}
          onClose={() => setRigMapperMiniId(null)}
        />
      )}
    </>
  );
};
