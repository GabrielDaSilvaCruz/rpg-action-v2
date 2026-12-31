import { createTerrainMask, worldTerrain } from '../engine/terrainFinish';
import { beginJump, fishHasDepth, getCharacterGroundY, swimWeight, stepJump } from '../engine/traversal';
import { floatBody, createSwimRig } from '../engine/swimming';
import {
  createBirdDropPhysics,
  FISH_BODY_RADIUS,
  stepBirdDropPhysics,
  swim,
  swimRoute,
  type BirdDropPhysicsState,
  type Swimmer,
  type WildlifeThreat,
  type WildlifeWaterQuery,
} from '../engine/wildlifeMotion';
import { wildlifeModels } from '../engine/wildlifeModels';
import { wildlifeHunt } from '../engine/wildlifeHunt';
import { GameHud, type GameHudMode } from '../utils/gameHud';
import type { CompassTelemetry } from './SkyrimCompass';
import { advanceRoll, ROLL_SECONDS, startRoll } from '../utils/rollMotion';
import React, { useEffect, useRef, useState } from 'react';
import { isFeminineCharacter } from '../utils/npcTts';
import { createAimPointer } from '../engine/aimPointer';
import { arrowCount, BowInput, buildSpellShotPayload, canAim, equippedBow, ELEMENTS, SPELLS, usesMagic } from '../utils/archery';
import { createSpellVisual } from '../engine/spellVisual';
import { combatArrow, hasSheetAxe, isAxeAttack, isBowAttack } from '../engine/combatWeapon';
import { createArcheryVisual } from '../engine/archeryVisual';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildGroveTree, buildHorizon, buildRidgePine, buildWildflowers, type TreeSite } from '../engine/landscape';
import { applySkylight, configureWorldColor, finishModel, shadeProp, cloneWithShaders } from '../engine/surfaceFinish';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  NpcSpeechEvent,
  AnnotationKind,
  AttackEffectEvent,
  BowShot,
  BASE_THICKNESS,
  DiceRollEvent,
  ELEVATION_STEP,
  MapAnnotation,
  MeasureRule,
  MiniatureData,
  PropKind,
  Role,
  RoomState,
  RulerMeasurement,
  SceneEnvironment,
  Spell,
  TILE_SIZE,
  TerrainKind,
  TileCell,
  getTileSurfaceY,
  tileKey,
} from '../types/vtt';
import { createAnnotationVisual } from '../engine/annotationBuilder';
import { createRulerVisual, RulerVisualHandle } from '../engine/rulerBuilder';
import {
  DieVisualInstance,
  create3DDieInstance,
  disposeSharedDiceResources,
} from '../engine/dice3d';
import { createProceduralTextures, ProceduralTexturePack } from '../engine/proceduralTextures';
import {
  addBatFlightToDragon,
  enhanceDragonwildsCreatureLook,
  isQuaterniusDragonUrl,
} from '../engine/dragonwildsCreature';
import {
  createBuiltinMiniature,
  createContactShadow,
  createMiniBase,
  createTerrainProp,
  disposeTerrainProp,
  updateStylizedFlameTime,
} from '../engine/proceduralModels';
import {
  fetchAssetBuffer,
  loadAndParseAsset,
  MiniAnimationControl,
  ModelLodLevel,
  normalizeAndDimensionModel,
  resolveModelLodSource,
  setActiveSceneModelKeys,
} from '../engine/modelNormalizer';
import {
  assembleQuaterniusCharacter,
  attachUalAnimationsToMonster,
  getRaceUrl,
  isQuaterniusModularUrl,
  isQuaterniusUalMonsterUrl,
  WeaponHolsterControl,
} from '../engine/modularCharacter';
import { createTazoTokenGroup } from '../engine/tazoTokenBuilder';
import { isTrainingDummy } from '../utils/interactTargets';
import { createGatheringVisual } from '../engine/gatheringVisual';
import { createBedMotion } from '../engine/bedPose';
import { alignSeat, restoreRestPose } from '../engine/restPose';
import { createRockDebris } from '../engine/rockDebris';
import { disposeMiningRock, syncMiningRock } from '../engine/miningRock';
import { EMPTY_GAMEPAD_SNAPSHOT, readGamepadSnapshot } from '../utils/gamepad';
import { hasBlockingGamepadUi } from '../utils/gamepadUiNav';
import { combatBlockReason, combatMovementSummary, controlsCombatant } from '../utils/combatTurns';
import {
  getHurricaneVortexWallTexture,
  getInteriorRoomMaterials,
  getOutdoorCloudTexture,
  getOutdoorSkyTexture,
  isInteriorEnvironment,
} from '../engine/skyEnvironments';
import {
  audioSynth,
  FootstepSurface,
  resolveMeleeWeaponStyle,
  type HitSurface,
  type SoundPosition,
} from '../engine/audioSynth';
import { ambientSoundscape, type AmbientFireSource } from '../engine/ambientSoundscape';
import {
  type JumpClearance,
  computeDepenetrationStep,
  getContinuousCollisionPenetration,
  getMiniGridBounds,
  getMiniCollisionDimensions,
  getRotatedCollisionDimensions,
  hasMiniCollision,
  isPointBlockedByStaticWorld,
  miniCoversCell,
  type ExtraCircleObstacle,
  type LiveActorPositions,
} from '../utils/collision';
import {
  StaticPropBatcher,
  computeWorldBoxFromLocalBounds,
  setStaticSubtreeFrozen,
  type LocalBounds,
} from '../engine/propBatcher';
import { getStackedSurfaceOffsetY } from '../utils/surfaceStacking';
import { shouldUseHumanoidRig } from '../utils/humanoidRig';
import { resolveCatalogItemForMini } from '../utils/assetCatalog';

export type CameraPreset = 'iso' | 'top' | 'dramatic';
export type FollowCameraMode = 'none' | 'shoulder' | 'first-person';

export interface SculptBrush {
  terrain: TerrainKind;
  elevation: number;
  prop: PropKind;
  propRotation: number;
  collisionMode: 'auto' | 'blocked' | 'free';
  collisionOnly: boolean;
  erase: boolean;
}

export interface AnnotationBrush {
  kind: AnnotationKind;
  radius: number;
  rotationY: number;
  color: string;
  label: string;
  gmOnly: boolean;
  targetMap?: string;
  targetMapName?: string;
  targetX?: number;
  targetZ?: number;
  autoTeleport?: boolean;
}

export interface RulerLineCoords {
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
}

export interface ViewportContextMenuTarget {
  screenX: number;
  screenY: number;
  miniId: string | null;
  annotationId: string | null;
  gridX: number | null;
  gridZ: number | null;
}

/**
 * Deixa a miniatura transparente (efeito de morrer/apagar). Na primeira vez
 * clona os materiais dela, para não apagar junto outras miniaturas que usam
 * o mesmo modelo.
 */
function applyFadeOpacity(group: THREE.Object3D, opacity: number) {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    if (!mesh.userData.fadeCloned) {
      mesh.material = cloneWithShaders(mesh.material);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mesh.userData.fadeOrig = mats.map((m) => ({
        opacity: m.opacity,
        transparent: m.transparent,
        depthWrite: m.depthWrite,
      }));
      mesh.userData.fadeCloned = true;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const orig = mesh.userData.fadeOrig as { opacity: number; transparent: boolean; depthWrite: boolean }[];
    mats.forEach((m, i) => {
      const o = orig[i] || { opacity: 1, transparent: false, depthWrite: true };
      if (opacity >= 0.999) {
        m.opacity = o.opacity;
        m.transparent = o.transparent;
        m.depthWrite = o.depthWrite;
      } else {
        m.transparent = true;
        m.opacity = o.opacity * opacity;
        m.depthWrite = opacity > 0.9 && o.depthWrite;
      }
      m.needsUpdate = true;
    });
  });
}

interface TabletopViewportProps {
  roomState: RoomState | null;
  role: Role;
  gmLayer?: 'all' | 'characters' | 'props';
  showCollisionAreas?: boolean;
  userName: string;
  userColor: string;
  isLobby: boolean;
  toolMode: 'interact' | 'select' | 'sculpt' | 'annotate' | 'measure' | 'attack' | 'game';
  sculptBrush: SculptBrush;
  annotationBrush: AnnotationBrush;
  measureRule: MeasureRule;
  measureSnap: boolean;
  localRuler: RulerLineCoords | null;
  selectedMiniId: string | null;
  selectedMiniIds?: string[];
  selectedAnnotationId: string | null;
  followCameraMode?: FollowCameraMode;
  cinematicCombatCamera?: boolean;
  combatFocusTargetId?: string | null;
  playerPhotoMode?: boolean;
  photoCommand?: { seq: number } | null;
  portalPickMode?: boolean;
  onPickPortalCell?: (x: number, z: number) => void;
  attackEffect?: AttackEffectEvent | null;
  /** Falas dos NPCs com IA: viram baloes em cima do personagem. */
  npcSpeeches?: NpcSpeechEvent[];
  /** Jogador clicou num NPC para conversar (modo interagir). */
  onNpcInteract?: (npcId: string, playerMiniId: string) => void;
  onTriggerAttack?: (attackerId: string, target: { targetId?: string; x: number; z: number }) => void;
  /** Modo Jogo: clique no chao (x,z) ou em um personagem (miniId). */
  onGameClick?: (click: { miniId?: string; x: number; z: number }) => void;
  /** Cancela uma ordem por clique quando o jogador assume o controle por WASD. */
  onGameManualMove?: () => void;
  onGameHudChange?: (mode: GameHudMode) => void;
  onBowShot?: (shot: BowShot) => void;
  selectedSpell?: Spell;
  onSelectSpell?: (spell: Spell) => void;
  magicControlRef?: React.MutableRefObject<{
    startAim: () => void;
    castForward: (spell?: Spell) => void;
  } | null>;
  cameraCommand: { preset: CameraPreset; seq: number } | null;
  onSelectMini: (id: string | null) => void;
  onSelectMinis?: (ids: string[]) => void;
  onSelectAnnotation: (id: string | null) => void;
  onMoveMini: (id: string, x: number, z: number, rotationY?: number, immediate?: boolean, jump?: JumpClearance) => void;
  localRollRef?: React.MutableRefObject<{ id: string; seq: number } | null>;
  imperativeMoveRef?: React.MutableRefObject<
    ((id: string, x: number, z: number, rotationY: number, drivenSpeed?: number) => void) | null
  >;
  compassTelemetryRef?: React.MutableRefObject<CompassTelemetry>;
  onDeleteMini?: (id: string) => void;
  onPaintTile: (cell: TileCell) => void;
  onSculptStrokeStart?: () => void;
  onSculptStrokeEnd?: () => void;
  onPlaceAnnotation: (x: number, z: number) => void;
  onUpdateAnnotation?: (id: string, patch: Partial<MapAnnotation>) => void;
  onDeleteAnnotation?: (id: string) => void;
  onLocalRulerChange: (coords: RulerLineCoords | null, isDragging: boolean) => void;
  onHoverInfo: (info: { x: number; z: number; distanceCells: number | null } | null) => void;
  onOpenContextMenu?: (target: ViewportContextMenuTarget) => void;
  onDismissContextMenu?: () => void;
}

interface MiniVisualEntry {
  group: THREE.Group;
  targetX: number;
  targetZ: number;
  targetY: number;
  targetRotY: number;
  hopProgress: number;
  isCharacter: boolean;
  walkPhase: number;
  walkBlend: number;
  walkHoldTimer: number;
  /** Distância andada desde o último passo (som de passo por distância). */
  stepDistAccum?: number;
  /** Opacidade atual (morrendo = meio apagado; morto = vai a 0 e some). */
  fadeOpacity?: number;
  /** Transparência automática quando uma casa/estrutura bloqueia a visão da câmera. */
  camFade?: number;
  camFadedActive?: boolean;
  camHidden?: boolean;
  camOccBox?: THREE.Box3;
  camOccBoxKey?: string;
  camOccBoxX?: number;
  camOccBoxY?: number;
  camOccBoxZ?: number;
  camOccBoxChildren?: number;
  isFrozenStatic?: boolean;
  cullRadius?: number;
  shoulderBoxX?: number;
  shoulderBoxY?: number;
  shoulderBoxZ?: number;
  shoulderBoxRotY?: number;
  idleElapsed: number;
  idleGestureElapsed: number;
  idleGestureStyle: number;
  idleBreathOffset: number;
  pose: 'standing' | 'sitting' | 'lying' | 'crouching';
  restingOnId?: string | null;
  bedMotion?: ReturnType<typeof createBedMotion>;
  afterRest?: 'roll' | 'dance' | 'interact';
  jumpOffsetY?: number;
  jumpVelY?: number;
  jumpSupport?: number;
  swimBlend?: number;
  swimPhase?: number;
  swimMotion?: number;
  swimRig?: ReturnType<typeof createSwimRig>;
  lastActionSeq?: number;
  lastEmoteAt?: number;
  conversationPartnerId?: string;
  /** Velocidade visual suavizada (casas/s) para escolher andar x correr. */
  speedSmooth?: number;
  idleAnimElapsed?: number;
  /** Ritmo dos passos recebidos (casas/s): o visual anda a velocidade constante. */
  moveSpeed?: number;
  /** Velocidade real de quem este cliente está pilotando no modo Game (sem estimar). */
  drivenSpeed?: number;
  drivenUntil?: number;
  /** Distância até o alvo, filtrada (folga de interpolação). */
  lagDistF?: number;
  /** Velocidade de deslocamento suavizada (acelera/desacelera ao trocar andar↔correr). */
  speedVis?: number;
  /** Modo Tabuleiro: eixo do trecho atual do movimento em L e o destino dele. */
  pieceAxis?: 'x' | 'z';
  /** Personagem pilotado aqui no modo Game: giro direto da câmera, sem esperar pacote. */
  drivenRotY?: number;
  drivenRotUntil?: number;
  /** Velocidade de giro do corpo (rad/s), filtrada. */
  yawRateF?: number;
  pieceAxisKey?: string;
  lastTargetAt?: number;
  lastPosX?: number;
  wildlifeDropVis?: {
    kind: 'bird' | 'fish';
    root: THREE.Group;
    wingL?: THREE.Mesh;
    wingR?: THREE.Mesh;
    tailPivot?: THREE.Group;
    startX: number;
    startY: number;
    startZ: number;
    startedAt: number;
    fallMs: number;
    inWater: boolean;
    birdPhys?: BirdDropPhysicsState;
    rollScale: number;
    tiltSide: number;
  };
  lastPosZ?: number;
  running?: boolean;
  /** Postura de alerta (clip de combate) ate este instante, apos atacar/ser atacado. */
  alertUntil?: number;
  ambientFacingY?: number;
  interactionFacingY?: number;
  manualFacingOverride: boolean;
  animVisual?: THREE.Object3D;
  animControl?: MiniAnimationControl;
  weaponHolster?: WeaponHolsterControl;
  axeUntil?: number;
  lodLevel?: ModelLodLevel;
  lodSwapToken?: number;
  lodSwapPending?: boolean;
  roofObjects?: THREE.Object3D[];
  doorObjects?: THREE.Object3D[];
  roofHidden?: boolean;
  doorHidden?: boolean;
  isCeilingMounted?: boolean;
  propShadowSize?: number;
  behindSince?: number;
  unloadedOutOfView?: boolean;
  loadingQueued?: boolean;
  spit?: ReturnType<typeof createTerrainProp>['spit'];
  flameMesh?: THREE.Object3D;
  ceilingLightSource?: {
    x: number;
    y: number;
    z: number;
    color: number;
    baseIntensity: number;
    distance: number;
    decay: number;
  };
  shoulderBox?: THREE.Box3;
  shoulderBoxKey?: string;
  seat?: { id: string; slot: number };
  liveCeilingLight?: TileLightSource;
  lastMiniRef?: MiniatureData;
  lastTilesRef?: RoomState['tiles'];
  lastRigRef?: unknown;
  lastRigSig?: string;
  lastModularRef?: unknown;
  lastModularSig?: string;
  imperativeUntil?: number;
  signature: string;
  selectionRing: THREE.Object3D;
}

interface TileLightSource {
  x: number;
  y: number;
  z: number;
  color: number;
  baseIntensity: number;
  distance: number;
  decay: number;
  hasFlame: boolean;
}

interface TileVisualEntry {
  group: THREE.Group;
  signature: string;
  cap?: THREE.Mesh;
  cliff?: THREE.Mesh;
  terrain?: TerrainKind;
  tileLightSource?: TileLightSource;
  flameMesh?: THREE.Object3D;
}

interface AnnotationVisualEntry {
  group: THREE.Group;
  signature: string;
  crystalMesh?: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  portalBeamMesh?: THREE.Mesh;
  portalWispsGroup?: THREE.Group;
}

// Pre-allocated scratch math helpers outside loop (zero GC)
const _mouse = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _diceSpinAxis = new THREE.Vector3(1, 0.7, 0.5).normalize();
const _diceSpinQuat = new THREE.Quaternion();

function createBeveledTileCapGeometry(
  width = 0.99,
  height = BASE_THICKNESS,
  depth = 0.99,
  bevel = 0.022
): THREE.BufferGeometry {
  const hw = width / 2 - bevel;
  const hd = depth / 2 - bevel;
  const r = 0.03;
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.quadraticCurveTo(hw, -hd, hw, -hd + r);
  s.lineTo(hw, hd - r);
  s.quadraticCurveTo(hw, hd, hw - r, hd);
  s.lineTo(-hw + r, hd);
  s.quadraticCurveTo(-hw, hd, -hw, hd - r);
  s.lineTo(-hw, -hd + r);
  s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.02, height - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  // Remap UVs cleanly into [0..1] based on top-down X/Z coordinates so 512px textures tile seamlessly
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const isTop = Math.abs(py) > height * 0.34;
    if (isTop) {
      uv.setXY(i, px / width + 0.5, pz / depth + 0.5);
    } else {
      uv.setXY(i, (px + pz) * 0.5 + 0.5, py / height + 0.5);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Cria a moldura/cursor com 4 cantoneiras angulares em L estilo Yu-Gi-Oh! Forbidden Memories
 */
function createYugiohCornerFrame(size = 1.0, color = 0xfbbf24): THREE.Group {
  const group = new THREE.Group();
  const half = (size * 0.98) / 2;
  const armLen = Math.min(0.28, size * 0.28);
  const thick = Math.min(0.045, size * 0.045);

  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const borderMat = new THREE.LineBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.55,
  });

  // Fundo suave do quadrado
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const innerPlane = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.96, size * 0.96), innerMat);
  innerPlane.rotation.x = -Math.PI / 2;
  innerPlane.position.y = 0.012;
  group.add(innerPlane);

  // Borda fina perimetral
  const edges = new THREE.EdgesGeometry(new THREE.PlaneGeometry(size * 0.98, size * 0.98));
  const borderLine = new THREE.LineSegments(edges, borderMat);
  borderLine.rotation.x = -Math.PI / 2;
  borderLine.position.y = 0.015;
  group.add(borderLine);

  // 4 Cantoneiras angulares em L estilo Yu-Gi-Oh Forbidden Memories
  const corners = [
    { cx: -half, cz: -half, sx: 1, sz: 1 },
    { cx: half, cz: -half, sx: -1, sz: 1 },
    { cx: -half, cz: half, sx: 1, sz: -1 },
    { cx: half, cz: half, sx: -1, sz: -1 },
  ];

  corners.forEach(({ cx, cz, sx, sz }) => {
    // Barra horizontal do L
    const hMesh = new THREE.Mesh(new THREE.PlaneGeometry(armLen, thick), mat);
    hMesh.rotation.x = -Math.PI / 2;
    hMesh.position.set(cx + (sx * armLen) / 2, 0.02, cz + (sz * thick) / 2);
    group.add(hMesh);

    // Barra vertical do L
    const vMesh = new THREE.Mesh(new THREE.PlaneGeometry(thick, armLen), mat);
    vMesh.rotation.x = -Math.PI / 2;
    vMesh.position.set(cx + (sx * thick) / 2, 0.02, cz + (sz * armLen) / 2);
    group.add(vMesh);
  });

  group.traverse((c) => {
    c.raycast = () => {};
    c.userData.isSelectionRing = true;
  });

  return group;
}

// Evita criar dez malhas e três materiais para cada peça nunca selecionada.
function createSelectionSlot(size: number, color: number) {
  const slot = new THREE.Group();
  slot.visible = false;
  slot.userData = { isSelectionRing: true, size, color };
  return slot;
}

function setYugiohFrameColor(group: THREE.Group, colorHex: number) {
  group.traverse((c) => {
    if (c instanceof THREE.Mesh && c.material && 'color' in c.material) {
      (c.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    }
  });
}

/**
 * Determina o setor cardeal em que a câmera está olhando no plano XZ (0 a 3).
 * 0: Norte (-Z)
 * 1: Leste (+X)
 * 2: Sul (+Z)
 * 3: Oeste (-X)
 */
function getCameraSector(camera: THREE.Camera): 0 | 1 | 2 | 3 {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  dir.y = 0;
  dir.normalize();
  let angle = Math.atan2(dir.x, -dir.z); // -PI a +PI
  let deg = (angle * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return (Math.floor(((deg + 45) % 360) / 90) as 0 | 1 | 2 | 3);
}

/**
 * Converte a intenção de movimento relativa à tela (Cima/Baixo/Esquerda/Direita)
 * para o passo no grid discreto (dx, dz).
 * Em modo de edição ou em vista de topo (zenital), o eixo é rigorosamente FIXO:
 * Esquerda é sempre -X, Direita é +X, Cima é -Z, Baixo é +Z.
 * Desta forma, Esquerda NUNCA vai para baixo ou para cima.
 */
function getCameraRelativeGridStep(
  camera: THREE.Camera,
  screenDx: number, // -1: esquerda na tela, +1: direita na tela
  screenDz: number, // -1: para cima na tela, +1: para baixo na tela
  forceFixedAxis = false
): { dx: number; dz: number } {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);

  // Se a câmera estiver em vista de topo (olhando de cima para baixo: dir.y < -0.65)
  // ou se forceFixedAxis estiver ativo (editando mapa/adicionando coisas):
  // O eixo é 100% cartesiano fixo!
  if (forceFixedAxis || dir.y < -0.65) {
    return { dx: screenDx, dz: screenDz };
  }

  const sector = getCameraSector(camera);
  switch (sector) {
    case 0: // Olhando para o Norte (-Z): Cima = -Z, Baixo = +Z, Esq = -X, Dir = +X
      return { dx: screenDx, dz: screenDz };
    case 1: // Olhando para o Leste (+X): Cima = +X, Baixo = -X, Esq = -Z, Dir = +Z
      return { dx: -screenDz, dz: screenDx };
    case 2: // Olhando para o Sul (+Z): Cima = +Z, Baixo = -Z, Esq = +X, Dir = -X
      return { dx: -screenDx, dz: -screenDz };
    case 3: // Olhando para o Oeste (-X): Cima = -X, Baixo = +X, Esq = +Z, Dir = -Z
      return { dx: screenDz, dz: -screenDx };
  }
}

function detectGpuTier(): { isSoftwareGl: boolean; isIntegratedGpu: boolean } {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return { isSoftwareGl: true, isIntegratedGpu: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    const isIntegratedGpu =
      !isSoftwareGl &&
      /(Intel\(R\)\s*(Iris|UHD|HD|Graphics)|Mesa Intel|Mali|Adreno|PowerVR)/i.test(gpu);
    return { isSoftwareGl, isIntegratedGpu };
  } catch {
    return { isSoftwareGl: false, isIntegratedGpu: false };
  }
}

function createBoardGridGeometry(cols: number, rows: number): THREE.BufferGeometry {
  const vertices: number[] = [];
  for (let x = 0; x <= cols; x++) {
    const gridX = x - cols / 2;
    vertices.push(gridX, 0, -rows / 2, gridX, 0, rows / 2);
  }
  for (let z = 0; z <= rows; z++) {
    const gridZ = z - rows / 2;
    vertices.push(-cols / 2, 0, gridZ, cols / 2, 0, gridZ);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

export const TabletopViewport: React.FC<TabletopViewportProps> = React.memo(({
  roomState,
  role,
  gmLayer = 'all',
  showCollisionAreas = false,
  userName,
  userColor,
  isLobby,
  toolMode,
  sculptBrush,
  annotationBrush,
  measureRule,
  measureSnap,
  localRuler,
  selectedMiniId,
  selectedMiniIds = [],
  selectedAnnotationId,
  followCameraMode = 'none',
  cinematicCombatCamera = true,
  combatFocusTargetId = null,
  playerPhotoMode = false,
  photoCommand = null,
  portalPickMode = false,
  onPickPortalCell,
  attackEffect = null,
  npcSpeeches,
  onNpcInteract,
  onTriggerAttack,
  onGameClick,
  onGameManualMove,
  onGameHudChange,
  onBowShot,
  selectedSpell,
  onSelectSpell,
  magicControlRef,
  cameraCommand,
  onSelectMini,
  onSelectMinis,
  onSelectAnnotation,
  onMoveMini,
  localRollRef,
  imperativeMoveRef,
  compassTelemetryRef,
  onDeleteMini,
  onPaintTile,
  onSculptStrokeStart,
  onSculptStrokeEnd,
  onPlaceAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onLocalRulerChange,
  onHoverInfo,
  onOpenContextMenu,
  onDismissContextMenu,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const aimHud = useRef<HTMLDivElement | null>(null);
  const spellBar = useRef<HTMLDivElement | null>(null);
  const aimSwitchHint = useRef<HTMLSpanElement | null>(null);
  const aimReadout = useRef<HTMLSpanElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [renderKey, setRenderKey] = useState(0);

  // Mutable refs for 60fps loop without recreating WebGLRenderer
  const propsRef = useRef({
    roomState,
    role,
    gmLayer,
    showCollisionAreas,
    userName,
    userColor,
    isLobby,
    toolMode,
    sculptBrush,
    annotationBrush,
    measureRule,
    measureSnap,
    localRuler,
    selectedMiniId,
    selectedMiniIds,
    selectedAnnotationId,
    followCameraMode,
    cinematicCombatCamera,
    combatFocusTargetId,
    playerPhotoMode,
    portalPickMode,
    onPickPortalCell,
    onTriggerAttack,
    onGameClick,
    onGameManualMove,
    onGameHudChange,
    onBowShot,
    selectedSpell,
    onSelectSpell,
    onNpcInteract,
    onSelectMini,
    onSelectMinis,
    onSelectAnnotation,
    onMoveMini,
    onDeleteMini,
    onPaintTile,
    onSculptStrokeStart,
    onSculptStrokeEnd,
    onPlaceAnnotation,
    onUpdateAnnotation,
    onDeleteAnnotation,
    onLocalRulerChange,
    onHoverInfo,
    onOpenContextMenu,
    onDismissContextMenu,
  });
  propsRef.current = {
    roomState,
    role,
    gmLayer,
    showCollisionAreas,
    userName,
    userColor,
    isLobby,
    toolMode,
    sculptBrush,
    annotationBrush,
    measureRule,
    measureSnap,
    localRuler,
    selectedMiniId,
    selectedMiniIds,
    selectedAnnotationId,
    followCameraMode,
    cinematicCombatCamera,
    combatFocusTargetId,
    playerPhotoMode,
    portalPickMode,
    onPickPortalCell,
    onTriggerAttack,
    onGameClick,
    onGameManualMove,
    onGameHudChange,
    onBowShot,
    selectedSpell,
    onSelectSpell,
    onNpcInteract,
    onSelectMini,
    onSelectMinis,
    onSelectAnnotation,
    onMoveMini,
    onDeleteMini,
    onPaintTile,
    onSculptStrokeStart,
    onSculptStrokeEnd,
    onPlaceAnnotation,
    onUpdateAnnotation,
    onDeleteAnnotation,
    onLocalRulerChange,
    onHoverInfo,
    onOpenContextMenu,
    onDismissContextMenu,
  };

  const sceneSyncRef = useRef<{
    syncTiles: (state: RoomState) => void;
    syncCollisionOverlays: (state: RoomState | null, visible: boolean) => void;
    syncMinis: (state: RoomState) => void;
    syncAnnotations: (state: RoomState, activeRole: Role, activeAnnId: string | null) => void;
    syncLocalRuler: (coords: RulerLineCoords | null, rule: MeasureRule, color: string) => void;
    syncRemoteRulers: (rulers: Record<string, RulerMeasurement> | undefined) => void;
    syncDiceRolls: (rolls: DiceRollEvent[], state: RoomState) => void;
    applyCameraPreset: (preset: CameraPreset) => void;
    triggerAttackVisual: (effect: AttackEffectEvent) => void;
    showSpeech: (speech: NpcSpeechEvent) => void;
    syncBoardBounds: (cols: number, rows: number) => void;
    updateSelectionVisuals: (selectedId: string | null, selectedIds?: string[]) => void;
    updateLayerVisuals: (layer: 'all' | 'characters' | 'props') => void;
    syncEnvironment: (env?: SceneEnvironment) => void;
    focusOnMini: (miniId: string) => void;
    focusOnAction: (attackerId: string, targetId: string) => void;
    capturePhoto: () => void;
  } | null>(null);

  useEffect(() => {
    if (toolMode === 'game' && !isLobby) audioSynth.preloadFootsteps();
  }, [toolMode, isLobby]);

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { isSoftwareGl, isIntegratedGpu } = detectGpuTier();
    const renderer = new THREE.WebGLRenderer({
      // Em GPUs integradas (ex.: Intel Iris Xe / Mesa), desligar MSAA 4x evita saturação de banda
      // e permite manter pixelRatio nítido (1.0) sem travamentos de 60–110ms no compositor.
      antialias: !isSoftwareGl && !isIntegratedGpu,
      powerPreference: 'high-performance',
    });
    configureWorldColor(renderer);
    // Keep the CSS resolution intact while allowing the GPU workload to adapt.
    // This is considerably cheaper than dropping animation/simulation frames.
    const maxPixelRatio = isSoftwareGl
      ? 0.85
      : isIntegratedGpu
        ? Math.min(window.devicePixelRatio || 1, 1)
        : Math.min(window.devicePixelRatio || 1, 1.25);
    const minPixelRatio = isSoftwareGl ? 0.5 : Math.min(maxPixelRatio, 0.68);
    let adaptivePixelRatio = maxPixelRatio;
    renderer.setPixelRatio(adaptivePixelRatio);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.domElement.style.touchAction = 'none';

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      setRenderKey((k) => k + 1);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1015);
    scene.fog = new THREE.FogExp2(0x0d1015, 0.022);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    // RoomEnvironment also lights outdoor meshes. Keep headroom for painted
    // shadows and let the directional lights define the time of day.
    scene.environmentIntensity = .47;
    pmremGenerator.dispose();

    const initialCols = propsRef.current.roomState?.cols || 16;
    const initialRows = propsRef.current.roomState?.rows || 16;
    const initialCenterX = (initialCols - 1) / 2;
    const initialCenterZ = (initialRows - 1) / 2;
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    const camera = new THREE.PerspectiveCamera(42, aspect, 0.18, 180);
    camera.position.set(initialCenterX + 9.5, 14.5, initialCenterZ + 11.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = false;
    controls.zoomToCursor = true;
    controls.panSpeed = 1.25;
    controls.zoomSpeed = 1.15;
    controls.rotateSpeed = 0.85;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.minDistance = propsRef.current.role === 'gm' ? 0.25 : 2.5;
    controls.maxDistance = propsRef.current.role === 'gm' ? 120 : Math.max(36, Math.max(initialCols, initialRows) * 1.9);
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = propsRef.current.role === 'gm' ? Math.PI * 0.96 : Math.PI / 2.1;
    controls.target.set(initialCenterX, 0.5, initialCenterZ);
    controls.update();

    // Camera transition state & RTS/VTT smooth pan state
    let cameraTargetPos: THREE.Vector3 | null = null;
    let cameraTargetLook: THREE.Vector3 | null = null;
    let isSpacePanning = false;
    const cameraPanKeys = new Set<string>();
    const gameMoveKeys = new Set<string>();
    const _camPanForward = new THREE.Vector3();
    const _camPanRight = new THREE.Vector3();
    const _camPanDelta = new THREE.Vector3();
    const _gpCamOffset = new THREE.Vector3();
    const _gpCamSpherical = new THREE.Spherical();
    let gpWasAnalogMoving = false;
    let gpSprintLatched = false;
    let gpPrevL3 = false;
    let gpStopSprintAccum = 0;
    let gpBoardStepCooldown = 0;
    let gameMoveAccum = 0;
    let gameFootstepAccum = 0;
    // Controle estilo Resident Evil 5: o personagem sempre olha para onde a
    // câmera do ombro aponta. W/S andam para frente/trás, A/D (e o mouse)
    // giram o corpo, Shift corre e Shift+S faz o giro rápido de 180°.
    let gameQuickTurnLeft = 0;
    let gameRotSendAccum = 0;
    const _listenerForward = new THREE.Vector3();
    const getFootSurface = (x: number, z: number): FootstepSurface => {
      const tiles = propsRef.current.roomState?.tiles;
      const terrain = tiles?.[tileKey(Math.round(x), Math.round(z))]?.terrain;
      return (terrain as FootstepSurface | undefined) || 'stone';
    };
    let gameLastFollowPos: { x: number; z: number; sceneId: string } | null = null;
    let gameCameraYaw = 0;
    let gameCameraPitch = -0.12;
    let gameFreeLookYaw = 0;
    let gameFreeLookPitch = 0;
    let gameCameraFollowId: string | null = null;
    let isGameLooking = false;
    let gameLookLastX: number | null = null;
    let gameLookLastY: number | null = null;
    let wasGameShoulder = false;
    let wasGameMode = false;
    let boardCameraSnapshot: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
    const setSpacePanMode = (active: boolean) => {
      if (isSpacePanning === active) return;
      isSpacePanning = active;
      controls.mouseButtons.LEFT = active ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      renderer.domElement.style.cursor = active ? 'grab' : '';
    };

    const _cullFrustum = new THREE.Frustum();
    const _cullProjScreenMatrix = new THREE.Matrix4();
    const _cullSphere = new THREE.Sphere();
    const _unitVec3 = new THREE.Vector3(1, 1, 1);
    const _shoulderPivot = new THREE.Vector3();
    const _shoulderDesired = new THREE.Vector3();
    const _shoulderLook = new THREE.Vector3();
    const _shoulderRayDir = new THREE.Vector3();
    const _shoulderRaycaster = new THREE.Raycaster();
    const _shoulderBoxHit = new THREE.Vector3();
    const _occFocus = new THREE.Vector3();
    const _occDir = new THREE.Vector3();
    const _occRay = new THREE.Ray();
    const _occHit = new THREE.Vector3();
    const _occExpanded = new THREE.Box3();
    const _occSize = new THREE.Vector3();
    const _occPadVec = new THREE.Vector3(0.85, 0.45, 0.85);
    const _fpDesiredPos = new THREE.Vector3();
    const _fpDesiredLook = new THREE.Vector3();
    let shoulderCurrentDist = 3.5;
    let shoulderTargetDist = 3.5;
    let shoulderRayAccum = 0.05;

    // Pool estável de PointLights para tochas/braseiros: evita alternar `.visible`
    // no frustum culling (que mudava NUM_POINT_LIGHTS e recompilava shaders ao girar a câmera).
    const MAX_TILE_LIGHT_POOL = isSoftwareGl ? 2 : isIntegratedGpu ? 3 : 6;
    const tileLightPool: THREE.PointLight[] = [];
    const activeTileLightCandidates: Array<{
      ls: {
        x: number;
        y: number;
        z: number;
        color: number;
        baseIntensity: number;
        distance: number;
        decay: number;
        hasFlame: boolean;
      };
      distSq: number;
      idx: number;
    }> = [];
    // Dimensionar antes do primeiro desenho. Contar modelos à medida que
    // carregam recompila todos os materiais a cada nova tocha ou lustre.
    let hasTileLight = false;
    const syncTileLightPoolSize = (state: RoomState) => {
      const needed = hasTileLight || Object.values(state.miniatures).some(m =>
        /^proc:(wall_torch|brazier|campfire|fireplace|crystal)$|props\/chandelier\.glb/.test(m.remoteUrl || '') ||
        m.assetId === 'cat:q-tavern-chandelier'
      );
      const targetCount = needed ? MAX_TILE_LIGHT_POOL : 0;
      while (tileLightPool.length < targetCount) {
        const light = new THREE.PointLight(0xff8c32, 0, 6, 1.8);
        light.visible = true;
        scene.add(light);
        tileLightPool.push(light);
      }
      while (tileLightPool.length > targetCount) {
        const removed = tileLightPool.pop()!;
        scene.remove(removed);
      }
    };

    // Contadores leves para diagnóstico de travadas (> 38 ms) em tempo real.
    let perfSyncMinisCount = 0;
    let perfSyncMinisMs = 0;
    let perfLodSwapsCount = 0;
    const perfLodSwapNames: string[] = [];
    let perfResizedThisFrame = false;
    let cachedTreeAnchors: Array<{ x: number; z: number }> = [];
    let didInitialEnvSync = false;
    let lastAppliedGmLayer: 'all' | 'characters' | 'props' = 'all';
    let layerVisualsDirty = false;
    let anyCamFadedActive = false;
    // Câmera que segue o personagem: presa a ele no plano horizontal e só o
    // deslocamento relativo (giro/colisão) e a altura são suavizados. Seguir
    // com lerp na posição absoluta deixa um atraso ~v·dt/2 que muda a cada
    // quadro e faz o personagem tremer na tela ao andar/correr.
    const _followRelPos = new THREE.Vector3();
    const _followRelLook = new THREE.Vector3();
    const _followPivot = new THREE.Vector3();
    let followCamKey: string | null = null;
    let followPivotY = 0;
    const updateFollowPivot = (key: string, pos: THREE.Vector3, dt: number, lookNow: THREE.Vector3) => {
      if (followCamKey !== key) {
        followCamKey = key;
        followPivotY = pos.y;
        _followPivot.set(pos.x, followPivotY, pos.z);
        _followRelPos.subVectors(camera.position, _followPivot);
        _followRelLook.subVectors(lookNow, _followPivot);
      }
      followPivotY = THREE.MathUtils.damp(followPivotY, pos.y, 10, dt);
      _followPivot.set(pos.x, followPivotY, pos.z);
      return _followPivot;
    };
    const _lastCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
    const _lastCamQuat = new THREE.Quaternion();
    let tilesCullDirty = true;
    let shadowsDirty = true;
    let shadowRefreshAccum = 0;
    let shadowStreamThrottleUntil = 0;
    let wasAnyMiniMoved = false;
    const markShadowsDirty = () => {
      shadowsDirty = true;
    };
    const pendingBuildQueue: Array<{
      id: string;
      mini: MiniatureData;
      group: THREE.Group;
      priority: number;
      distSq: number;
    }> = [];
    const pendingMountQueue: Array<{
      id: string;
      buildToken: number;
      priority: number;
      distSq: number;
      run: () => void;
    }> = [];
    const isStreamingModels = () =>
      pendingBuildQueue.length > 0 || pendingMountQueue.length > 0;

    // First-person camera freelook & hidden-self state
    let fpYawOffset = 0;
    let fpPitch = -0.06;
    let isFpLooking = false;
    let fpLookLastX = 0;
    let fpLookLastY = 0;
    let hiddenFirstPersonMiniId: string | null = null;
    let lastFpFollowId: string | null = null;
    let wasFirstPerson = false;
    const fpLookTarget = new THREE.Vector3(initialCenterX, 1.2, initialCenterZ);

    const restoreHiddenFirstPersonMini = () => {
      if (hiddenFirstPersonMiniId) {
        const prevEntry = miniEntries.get(hiddenFirstPersonMiniId);
        if (prevEntry) prevEntry.group.visible = true;
        hiddenFirstPersonMiniId = null;
      }
    };

    controls.addEventListener('start', () => {
      cameraTargetPos = null;
      cameraTargetLook = null;
    });

    // 3-Point TaleSpire Studio Lighting
    const hemiLight = new THREE.HemisphereLight(0x88b0e6, 0x261e1a, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0d6, 1.85);
    keyLight.position.set(16, 22, 14);
    keyLight.position.x += initialCenterX - 7.5;
    keyLight.position.z += initialCenterZ - 7.5;
    keyLight.castShadow = !isSoftwareGl;
    const shadowMapDim = isIntegratedGpu ? 768 : 1024;
    keyLight.shadow.mapSize.width = shadowMapDim;
    keyLight.shadow.mapSize.height = shadowMapDim;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 80;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.target.position.set(initialCenterX, 0, initialCenterZ);
    scene.add(keyLight.target);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6da4e8, 0.7);
    rimLight.position.set(-10, 11, -12);
    scene.add(rimLight);

    // ── Sky Dome, Pre-Rendered Interiors, Stars & Weather Particles ──
    const atmosphereGroup = new THREE.Group();
    scene.add(atmosphereGroup);

    // 0. Lightweight procedural / panoramic outdoor sky dome
    const skyDomeGeo = new THREE.SphereGeometry(92, 48, 28);
    const skyDomeMat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyDomeMesh = new THREE.Mesh(skyDomeGeo, skyDomeMat);
    skyDomeMesh.position.set(initialCenterX, 0, initialCenterZ);
    atmosphereGroup.add(skyDomeMesh);

    // Independent transparent cloud dome. It sits closer than the celestial
    // bodies, allowing clouds to naturally cross in front of the Sun and Moon.
    const cloudDomeGeo = new THREE.SphereGeometry(52, 40, 24);
    const cloudDomeMat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    const cloudDomeMesh = new THREE.Mesh(cloudDomeGeo, cloudDomeMat);
    cloudDomeMesh.position.set(initialCenterX, 0, initialCenterZ);
    cloudDomeMesh.renderOrder = 2;
    atmosphereGroup.add(cloudDomeMesh);

    // 0b. Casca externa justa para interiores (fundo quente atrás das janelas, sem caixa gigante sobrando!)
    const interiorBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const interiorBackdropMat = new THREE.MeshBasicMaterial({
      color: 0x160d07,
      side: THREE.BackSide,
      fog: false,
    });
    const interiorBackdropMats: THREE.MeshBasicMaterial[] = [
      interiorBackdropMat,
      interiorBackdropMat,
      interiorBackdropMat,
      interiorBackdropMat,
      interiorBackdropMat,
      interiorBackdropMat,
    ];
    const interiorRoomMesh = new THREE.Mesh(
      interiorBoxGeo,
      getInteriorRoomMaterials('interior-wood')
    );
    interiorRoomMesh.visible = false;
    atmosphereGroup.add(interiorRoomMesh);

    // 0c. Teto de madeira com vigas aparentes estilo Zelda (encaixa rente no topo das paredes 3D
    // e desaparece automaticamente na visão de cima ou quando a câmera sobe acima do teto!)
    const interiorCeilingGroup = new THREE.Group();
    interiorCeilingGroup.visible = false;
    atmosphereGroup.add(interiorCeilingGroup);
    let interiorCeilingSignature = '';
    const interiorCeilingDisposables: Array<{ dispose: () => void }> = [];

    const createInteriorCeilingPlankTexture = (env: SceneEnvironment) => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const isStone = env === 'interior-castle';
        const isMansion = env === 'interior-mansion';
        ctx.fillStyle = isStone ? '#25262e' : isMansion ? '#261d18' : '#4a2c17';
        ctx.fillRect(0, 0, 512, 512);
        const plankH = 64;
        for (let row = 0; row < 8; row++) {
          const y = row * plankH;
          const shade = ((row * 37) % 19) - 9;
          if (isStone) {
            ctx.fillStyle = `rgb(${40 + shade}, ${42 + shade}, ${49 + shade})`;
          } else if (isMansion) {
            ctx.fillStyle = `rgb(${42 + shade}, ${31 + shade}, ${26 + shade})`;
          } else {
            ctx.fillStyle = `rgb(${78 + shade}, ${47 + Math.round(shade * 0.6)}, ${25 + Math.round(shade * 0.35)})`;
          }
          ctx.fillRect(0, y + 2, 512, plankH - 4);
          // Veios sutis de madeira
          ctx.strokeStyle = isStone ? 'rgba(18,20,26,0.22)' : 'rgba(26,12,4,0.28)';
          ctx.lineWidth = 1.5;
          for (let g = 0; g < 6; g++) {
            const gy = y + 8 + g * 9 + ((row + g) % 3);
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.bezierCurveTo(170, gy + ((g % 2) ? 3 : -3), 340, gy - ((g % 2) ? 3 : -3), 512, gy);
            ctx.stroke();
          }
          // Junta horizontal escura entre tábuas
          ctx.fillStyle = isStone ? '#17181e' : '#1d0e05';
          ctx.fillRect(0, y, 512, 3);
          // Emendas verticais alternadas
          const splitX = ((row * 173 + 96) % 420) + 46;
          ctx.fillRect(splitX, y, 3, plankH);
        }
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      return tex;
    };

    const rebuildInteriorCeiling = (curCols: number, curRows: number, env: SceneEnvironment) => {
      const sig = `${curCols}x${curRows}:${env}`;
      if (sig === interiorCeilingSignature) return;
      interiorCeilingSignature = sig;
      while (interiorCeilingGroup.children.length > 0) {
        interiorCeilingGroup.remove(interiorCeilingGroup.children[0]);
      }
      while (interiorCeilingDisposables.length > 0) {
        interiorCeilingDisposables.pop()?.dispose();
      }

      const cx = (curCols - 1) / 2;
      const cz = (curRows - 1) / 2;
      const ceilingY = BASE_THICKNESS + 3.12; // 3.26: encaixa rente no topo das paredes de 3.13!

      const plankTex = createInteriorCeilingPlankTexture(env);
      plankTex.repeat.set(Math.max(2, curCols / 2.6), Math.max(2, curRows / 2.6));
      interiorCeilingDisposables.push(plankTex);

      // Forro de tábuas voltado para baixo (FrontSide -> transparente se olhado de cima!)
      const slabGeo = new THREE.PlaneGeometry(curCols + 0.72, curRows + 0.72);
      const slabMat = new THREE.MeshStandardMaterial({
        map: plankTex,
        roughness: 0.86,
        metalness: 0.04,
        side: THREE.FrontSide,
      });
      interiorCeilingDisposables.push(slabGeo, slabMat);
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      slabMesh.rotation.x = Math.PI / 2;
      slabMesh.position.set(cx, ceilingY + 0.07, cz);
      slabMesh.receiveShadow = false;
      interiorCeilingGroup.add(slabMesh);

      // Vigas aparentes de carvalho escuro com textura real de madeira (estilo casa medieval do Zelda)
      const beamColor =
        env === 'interior-castle' ? 0x3b3e4a : env === 'interior-mansion' ? 0x453128 : 0x6b3e1d;
      const beamMat = new THREE.MeshStandardMaterial({
        map: env === 'interior-castle' ? textures.stoneMap : textures.woodMap,
        color: beamColor,
        roughness: 0.84,
        metalness: 0.05,
      });
      interiorCeilingDisposables.push(beamMat);

      const addBeam = (w: number, h: number, d: number, x: number, y: number, z: number) => {
        const g = new THREE.BoxGeometry(w, h, d);
        interiorCeilingDisposables.push(g);
        const m = new THREE.Mesh(g, beamMat);
        m.position.set(x, y, z);
        interiorCeilingGroup.add(m);
      };

      // Beiral perimetral selando os 4 encontros parede-teto (zero fresta!)
      addBeam(curCols + 0.72, 0.22, 0.30, cx, ceilingY - 0.02, -0.22);
      addBeam(curCols + 0.72, 0.22, 0.30, cx, ceilingY - 0.02, curRows - 0.78);
      addBeam(0.30, 0.22, curRows + 0.72, -0.22, ceilingY - 0.02, cz);
      addBeam(0.30, 0.22, curRows + 0.72, curCols - 0.78, ceilingY - 0.02, cz);

      // Vigas transversais grossas a cada 3 tiles (estilo casa medieval do Zelda)
      for (let bx = 2.5; bx <= curCols - 2.5; bx += 3.0) {
        addBeam(0.22, 0.22, curRows + 0.4, bx, ceilingY - 0.03, cz);
      }

      // Duas terças longitudinais cruzando as vigas no alto do teto
      const zBeam1 = Math.max(1.5, curRows * 0.32 - 0.5);
      const zBeam2 = Math.min(curRows - 2.5, curRows * 0.68 - 0.5);
      addBeam(curCols + 0.4, 0.16, 0.18, cx, ceilingY + 0.01, zBeam1);
      addBeam(curCols + 0.4, 0.16, 0.18, cx, ceilingY + 0.01, zBeam2);
    };

    // 1. Distant shader starfield: fixed pixel-size points never stretch at the pole.
    const starCount = 3600;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starPhases = new Float32Array(starCount);
    const starBrightness = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const bandNoise = (Math.random() + Math.random() + Math.random() - 1.5) * 0.13;
      const yNorm = i < 2200
        ? 0.08 + Math.random() * 0.88
        : THREE.MathUtils.clamp(0.48 + Math.sin(theta + 0.55) * 0.18 + bandNoise, 0.08, 0.96);
      const horizontal = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const radius = 88 + Math.random() * 1.5;
      starPositions[i * 3] = radius * horizontal * Math.cos(theta);
      starPositions[i * 3 + 1] = radius * yNorm;
      starPositions[i * 3 + 2] = radius * horizontal * Math.sin(theta);

      const tint = Math.random();
      const color = tint < 0.06
        ? [1, 0.88, 0.65]
        : tint < 0.38
        ? [0.7, 0.84, 1]
        : [0.96, 0.98, 1];
      starColors.set(color, i * 3);
      starPhases[i] = Math.random() * Math.PI * 2;
      starBrightness[i] = 0.58 + Math.pow(Math.random(), 2.2) * 0.42;
    }
    const starsGeo = new THREE.BufferGeometry();
    starsGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starsGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    starsGeo.setAttribute('phase', new THREE.BufferAttribute(starPhases, 1));
    starsGeo.setAttribute('brightness', new THREE.BufferAttribute(starBrightness, 1));
    const starsMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        attribute vec3 color;
        attribute float phase;
        attribute float brightness;
        uniform float uTime;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float twinkle = 0.82 + 0.18 * sin(uTime * (1.15 + brightness) + phase);
          vColor = color;
          vAlpha = brightness * twinkle;
          gl_PointSize = mix(0.7, 1.35, brightness) * (0.9 + twinkle * 0.1);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float core = 1.0 - smoothstep(0.08, 0.5, d);
          if (core <= 0.01) discard;
          gl_FragColor = vec4(vColor * (1.0 + vAlpha * 0.38), core * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const starsPoints = new THREE.Points(starsGeo, starsMat);
    starsPoints.position.set(initialCenterX, 0, initialCenterZ);
    starsPoints.visible = false;
    atmosphereGroup.add(starsPoints);

    // 2. Detailed Sun / Moon discs + soft radial halo
    const createBodyTexture = (kind: 'sun' | 'moon') => {
      const canvas = document.createElement('canvas');
      canvas.width = 192;
      canvas.height = 192;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const radial = ctx.createRadialGradient(82, 72, 5, 96, 96, 82);
        if (kind === 'sun') {
          radial.addColorStop(0, 'rgba(255,255,244,1)');
          radial.addColorStop(0.58, 'rgba(255,232,142,1)');
          radial.addColorStop(0.86, 'rgba(255,177,62,0.96)');
          radial.addColorStop(1, 'rgba(255,135,24,0)');
        } else {
          radial.addColorStop(0, 'rgba(255,253,232,1)');
          radial.addColorStop(0.72, 'rgba(215,220,211,1)');
          radial.addColorStop(0.96, 'rgba(158,168,164,1)');
          radial.addColorStop(1, 'rgba(130,140,138,0)');
        }
        ctx.fillStyle = radial;
        ctx.fillRect(0, 0, 192, 192);
        if (kind === 'moon') {
          const craters = [
            [65, 62, 14, 0.12], [118, 55, 9, 0.1], [126, 104, 17, 0.14],
            [74, 122, 11, 0.13], [99, 82, 6, 0.1], [52, 95, 7, 0.09],
          ] as const;
          for (const [x, y, radius, alpha] of craters) {
            const crater = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, radius);
            crater.addColorStop(0, `rgba(95,108,112,${alpha})`);
            crater.addColorStop(0.68, `rgba(75,88,92,${alpha * 0.72})`);
            crater.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = crater;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const sunBodyTex = createBodyTexture('sun');
    const moonBodyTex = createBodyTexture('moon');
    const celestialMat = new THREE.SpriteMaterial({
      map: moonBodyTex,
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const celestialMesh = new THREE.Sprite(celestialMat);
    celestialMesh.scale.set(7, 7, 1);
    celestialMesh.renderOrder = 1;
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 128;
    haloCanvas.height = 128;
    const hctx = haloCanvas.getContext('2d');
    if (hctx) {
      const grad = hctx.createRadialGradient(64, 64, 6, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.35, 'rgba(255,245,210,0.45)');
      grad.addColorStop(1, 'rgba(255,245,210,0)');
      hctx.fillStyle = grad;
      hctx.fillRect(0, 0, 128, 128);
    }
    const haloTex = new THREE.CanvasTexture(haloCanvas);
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xfde047,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const celestialHalo = new THREE.Sprite(haloMat);
    celestialHalo.scale.set(20, 20, 1);
    celestialHalo.renderOrder = 1;
    const celestialGroup = new THREE.Group();
    celestialGroup.add(celestialMesh);
    celestialGroup.add(celestialHalo);
    atmosphereGroup.add(celestialGroup);

    // 3. Weather particles (Snow / Fog wisps / Sinister embers)
    const weatherCount = 1000;
    const weatherPositions = new Float32Array(weatherCount * 3);
    const weatherSeeds = new Float32Array(weatherCount);
    const weatherScales = new Float32Array(weatherCount);
    for (let i = 0; i < weatherCount; i++) {
      weatherPositions[i * 3] = (Math.random() - 0.5) * 44;
      weatherPositions[i * 3 + 1] = Math.random() * 18;
      weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 44;
      weatherSeeds[i] = Math.random() * Math.PI * 2;
      weatherScales[i] = Math.random();
    }
    const weatherGeo = new THREE.BufferGeometry();
    weatherGeo.setAttribute('position', new THREE.BufferAttribute(weatherPositions, 3));
    weatherGeo.setAttribute('flakeScale', new THREE.BufferAttribute(weatherScales, 1));
    const weatherCanvas = document.createElement('canvas');
    weatherCanvas.width = 64;
    weatherCanvas.height = 64;
    const weatherCtx = weatherCanvas.getContext('2d');
    if (weatherCtx) {
      const particleGlow = weatherCtx.createRadialGradient(32, 32, 2, 32, 32, 31);
      particleGlow.addColorStop(0, 'rgba(255,255,255,1)');
      particleGlow.addColorStop(0.22, 'rgba(255,255,255,0.88)');
      particleGlow.addColorStop(0.62, 'rgba(255,255,255,0.22)');
      particleGlow.addColorStop(1, 'rgba(255,255,255,0)');
      weatherCtx.fillStyle = particleGlow;
      weatherCtx.fillRect(0, 0, 64, 64);
    }
    const weatherTexture = new THREE.CanvasTexture(weatherCanvas);
    const weatherMat = new THREE.PointsMaterial({
      map: weatherTexture,
      color: 0xffffff,
      size: 0.18,
      transparent: true,
      opacity: 0.85,
      alphaTest: 0.015,
      depthWrite: false,
    });
    const weatherPoints = new THREE.Points(weatherGeo, weatherMat);
    weatherPoints.visible = false;
    const weatherAnchor = new THREE.Group();
    weatherAnchor.position.set(camera.position.x, 0, camera.position.z);
    atmosphereGroup.add(weatherAnchor);
    weatherAnchor.add(weatherPoints);

    // Camera-local round snowflakes, separate from the large soft fog wisps.
    const snowMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float flakeScale;
        varying float vAlpha;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float distanceScale = clamp(75.0 / max(20.0, -mvPosition.z), 0.62, 1.18);
          gl_PointSize = (2.2 + flakeScale * 3.8) * distanceScale;
          gl_Position = projectionMatrix * mvPosition;
          vAlpha = 0.72 + flakeScale * 0.28;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float softCircle = 1.0 - smoothstep(0.22, 0.5, d);
          float core = 1.0 - smoothstep(0.0, 0.2, d);
          float alpha = (softCircle * 0.72 + core * 0.28) * vAlpha;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(0.94, 0.98, 1.0, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      fog: false,
      toneMapped: false,
    });
    const snowPoints = new THREE.Points(weatherGeo, snowMat);
    snowPoints.visible = false;
    weatherAnchor.add(snowPoints);

    const seedSnowAroundCamera = () => {
      const positions = weatherGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < weatherCount; i++) {
        const offset = i * 3;
        positions[offset] = (Math.random() - 0.5) * 44;
        positions[offset + 1] = -7 + Math.random() * 28;
        positions[offset + 2] = (Math.random() - 0.5) * 44;
      }
      (weatherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    // 4. Volcano Landmark (aligned crater glow + ballistic lava fountain/bombs + flowing lava streams)
    const skyUvToOffset = (u: number, v: number, radius: number, out: [number, number, number]) => {
      const phi = u * Math.PI * 2;
      const theta = v * Math.PI;
      const sinT = Math.sin(theta);
      out[0] = -radius * Math.cos(phi) * sinT;
      out[1] = radius * Math.cos(theta);
      out[2] = radius * Math.sin(phi) * sinT;
    };

    const CRATER_U = 0.8549;
    const CRATER_V = 0.3464;
    const craterPos: [number, number, number] = [0, 0, 0];
    skyUvToOffset(CRATER_U, CRATER_V, 84, craterPos);

    const volcanoGroup = new THREE.Group();
    volcanoGroup.visible = false;
    atmosphereGroup.add(volcanoGroup);

    const volcanoGlowMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xff9a28,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const volcanoGlowSprite = new THREE.Sprite(volcanoGlowMat);
    volcanoGlowSprite.position.set(craterPos[0], craterPos[1], craterPos[2]);
    volcanoGlowSprite.scale.set(18, 18, 1);
    volcanoGlowSprite.renderOrder = 1;
    volcanoGroup.add(volcanoGlowSprite);

    // Ballistic erupting lava fountain & arcing molten lava bombs
    const ejectaCount = 150;
    const ejectaPositions = new Float32Array(ejectaCount * 3);
    const ejectaHeats = new Float32Array(ejectaCount);
    const ejectaSizes = new Float32Array(ejectaCount);
    const ejectaState: {
      age: number;
      life: number;
      vx: number;
      vy: number;
      vz: number;
    }[] = [];
    for (let i = 0; i < ejectaCount; i++) {
      const life = 1.35 + Math.random() * 1.45;
      const spreadAng = Math.random() * Math.PI * 2;
      const spreadSpd = 1.2 + Math.random() * 7.8;
      ejectaState.push({
        age: Math.random() * life,
        life,
        vx: Math.cos(spreadAng) * spreadSpd,
        vy: 10.5 + Math.random() * 13.5,
        vz: Math.sin(spreadAng) * spreadSpd,
      });
      ejectaSizes[i] = 3.2 + Math.random() * 5.8;
      ejectaHeats[i] = 1.0;
    }
    const lavaEjectaGeo = new THREE.BufferGeometry();
    lavaEjectaGeo.setAttribute('position', new THREE.BufferAttribute(ejectaPositions, 3));
    lavaEjectaGeo.setAttribute('aHeat', new THREE.BufferAttribute(ejectaHeats, 1));
    lavaEjectaGeo.setAttribute('aSize', new THREE.BufferAttribute(ejectaSizes, 1));
    const lavaEjectaMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float aHeat;
        attribute float aSize;
        varying float vHeat;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float distScale = clamp(145.0 / max(24.0, -mvPosition.z), 0.75, 1.55);
          gl_PointSize = aSize * distScale;
          gl_Position = projectionMatrix * mvPosition;
          vHeat = aHeat;
        }
      `,
      fragmentShader: `
        varying float vHeat;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float core = 1.0 - smoothstep(0.06, 0.5, d);
          if (core < 0.02) discard;
          vec3 cool = vec3(0.85, 0.14, 0.03);
          vec3 mid = vec3(1.0, 0.45, 0.07);
          vec3 hot = vec3(1.0, 0.94, 0.62);
          vec3 col = vHeat < 0.55
            ? mix(cool, mid, vHeat / 0.55)
            : mix(mid, hot, (vHeat - 0.55) / 0.45);
          gl_FragColor = vec4(col, core * (0.45 + vHeat * 0.55));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const lavaEjectaPoints = new THREE.Points(lavaEjectaGeo, lavaEjectaMat);
    lavaEjectaPoints.renderOrder = 2;
    lavaEjectaPoints.frustumCulled = false;
    volcanoGroup.add(lavaEjectaPoints);

    // Animated downward-flowing molten lava streams aligned to volcano-sky.jpg channels
    const lavaStreamPaths: [number, number][][] = [
      [[0.8286, 0.4512], [0.8125, 0.5215], [0.8013, 0.5576], [0.7598, 0.623]],
      [[0.8555, 0.4648], [0.8062, 0.5312], [0.7993, 0.6016], [0.7935, 0.6436]],
      [[0.8638, 0.3887], [0.8467, 0.4775], [0.8428, 0.5312]],
      [[0.8706, 0.3613], [0.8882, 0.4609], [0.9087, 0.541], [0.9214, 0.5977]],
    ];
    const flowCount = 120;
    const flowPositions = new Float32Array(flowCount * 3);
    const flowHeats = new Float32Array(flowCount);
    const flowSizes = new Float32Array(flowCount);
    const flowState: {
      pathIdx: number;
      t: number;
      speed: number;
      phase: number;
    }[] = [];
    for (let i = 0; i < flowCount; i++) {
      flowState.push({
        pathIdx: i % lavaStreamPaths.length,
        t: (i / flowCount + Math.random() * 0.08) % 1,
        speed: 0.14 + Math.random() * 0.12,
        phase: Math.random() * Math.PI * 2,
      });
      flowSizes[i] = 4.2 + Math.random() * 4.8;
      flowHeats[i] = 0.8;
    }
    const lavaFlowGeo = new THREE.BufferGeometry();
    lavaFlowGeo.setAttribute('position', new THREE.BufferAttribute(flowPositions, 3));
    lavaFlowGeo.setAttribute('aHeat', new THREE.BufferAttribute(flowHeats, 1));
    lavaFlowGeo.setAttribute('aSize', new THREE.BufferAttribute(flowSizes, 1));
    const lavaFlowMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float aHeat;
        attribute float aSize;
        varying float vHeat;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float distScale = clamp(145.0 / max(24.0, -mvPosition.z), 0.75, 1.45);
          gl_PointSize = aSize * distScale;
          gl_Position = projectionMatrix * mvPosition;
          vHeat = aHeat;
        }
      `,
      fragmentShader: `
        varying float vHeat;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float glow = 1.0 - smoothstep(0.05, 0.5, d);
          if (glow < 0.02) discard;
          vec3 orange = vec3(1.0, 0.34, 0.04);
          vec3 gold = vec3(1.0, 0.84, 0.36);
          vec3 col = mix(orange, gold, vHeat);
          gl_FragColor = vec4(col, glow * (0.28 + vHeat * 0.38));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const lavaFlowPoints = new THREE.Points(lavaFlowGeo, lavaFlowMat);
    lavaFlowPoints.renderOrder = 2;
    lavaFlowPoints.frustumCulled = false;
    volcanoGroup.add(lavaFlowPoints);
    const scratchFlowCoord: [number, number, number] = [0, 0, 0];

    // Camera-local glowing volcanic embers
    const emberMat = new THREE.ShaderMaterial({
      vertexShader: `
        attribute float flakeScale;
        varying float vScale;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float distanceScale = clamp(75.0 / max(18.0, -mvPosition.z), 0.65, 1.35);
          gl_PointSize = (2.4 + flakeScale * 4.2) * distanceScale;
          gl_Position = projectionMatrix * mvPosition;
          vScale = flakeScale;
        }
      `,
      fragmentShader: `
        varying float vScale;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float core = 1.0 - smoothstep(0.05, 0.5, d);
          if (core < 0.02) discard;
          vec3 hot = mix(vec3(1.0, 0.32, 0.06), vec3(1.0, 0.82, 0.28), vScale);
          gl_FragColor = vec4(hot, core * (0.65 + vScale * 0.35));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    });
    const emberPoints = new THREE.Points(weatherGeo, emberMat);
    emberPoints.visible = false;
    weatherAnchor.add(emberPoints);

    const seedEmbersAroundCamera = () => {
      const positions = weatherGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < weatherCount; i++) {
        const offset = i * 3;
        positions[offset] = (Math.random() - 0.5) * 44;
        positions[offset + 1] = -6 + Math.random() * 22;
        positions[offset + 2] = (Math.random() - 0.5) * 44;
      }
      (weatherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    // 5. Hurricane Eyewall Cylinders & High-Speed Swirling Wind Streaks
    const hurricaneGroup = new THREE.Group();
    hurricaneGroup.visible = false;
    atmosphereGroup.add(hurricaneGroup);

    const hurricaneWallGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
    const hurricaneVortexWallTex = getHurricaneVortexWallTexture();
    const hurricaneInnerWallMat = new THREE.MeshBasicMaterial({
      map: hurricaneVortexWallTex,
      color: 0xcbd5e1,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      fog: false,
    });
    const hurricaneOuterWallMat = new THREE.MeshBasicMaterial({
      map: hurricaneVortexWallTex,
      color: 0x94a3b8,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      fog: false,
    });
    const hurricaneInnerWall = new THREE.Mesh(hurricaneWallGeo, hurricaneInnerWallMat);
    hurricaneInnerWall.renderOrder = 2;
    const hurricaneOuterWall = new THREE.Mesh(hurricaneWallGeo, hurricaneOuterWallMat);
    hurricaneOuterWall.renderOrder = 2;
    hurricaneGroup.add(hurricaneInnerWall);
    hurricaneGroup.add(hurricaneOuterWall);

    const windStreakCount = 160;
    const windLinePositions = new Float32Array(windStreakCount * 6);
    const windStreaks: {
      radiusFactor: number;
      baseY: number;
      arcLen: number;
      angle: number;
      angularSpeed: number;
      yPhase: number;
      tilt: number;
    }[] = [];
    for (let i = 0; i < windStreakCount; i++) {
      windStreaks.push({
        radiusFactor: 0.56 + Math.random() * 0.52,
        baseY: -0.5 + Math.random() * 17,
        arcLen: 0.22 + Math.random() * 0.34,
        angle: Math.random() * Math.PI * 2,
        angularSpeed: 2.4 + Math.random() * 2.8,
        yPhase: Math.random() * Math.PI * 2,
        tilt: (Math.random() - 0.5) * 1.1,
      });
    }
    const windLineGeo = new THREE.BufferGeometry();
    windLineGeo.setAttribute('position', new THREE.BufferAttribute(windLinePositions, 3));
    const windLineMat = new THREE.LineBasicMaterial({
      color: 0xe2eefc,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      fog: false,
    });
    const hurricaneWindLines = new THREE.LineSegments(windLineGeo, windLineMat);
    hurricaneWindLines.renderOrder = 2;
    hurricaneGroup.add(hurricaneWindLines);

    let hurricaneRadiusBase = 24;

    const seedHurricaneWeatherAroundCamera = () => {
      const positions = weatherGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < weatherCount; i++) {
        const offset = i * 3;
        const ang = Math.random() * Math.PI * 2;
        const rad = 5 + Math.random() * 17;
        positions[offset] = Math.cos(ang) * rad;
        positions[offset + 1] = Math.random() * 16;
        positions[offset + 2] = Math.sin(ang) * rad;
      }
      (weatherGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    };

    let activeEnvironment: SceneEnvironment = 'starry';
    let weatherFrame = 0;
    const syncEnvironment = (envInput?: SceneEnvironment) => {
      const env: SceneEnvironment = envInput || 'starry';
      const previousEnvironment = activeEnvironment;
      activeEnvironment = env;
      const rs = propsRef.current.roomState;
      const curCols = rs?.cols || initialCols;
      const curRows = rs?.rows || initialRows;
      const cx = (curCols - 1) / 2;
      const cz = (curRows - 1) / 2;
      keyLight.target.position.set(cx, 0, cz);
      weatherPoints.visible = false;
      snowPoints.visible = false;
      emberPoints.visible = false;
      volcanoGroup.visible = false;
      hurricaneGroup.visible = false;

      if (isInteriorEnvironment(env)) {
        skyDomeMesh.visible = false;
        cloudDomeMesh.visible = false;
        starsPoints.visible = false;
        celestialGroup.visible = false;
        weatherPoints.visible = false;
        emberPoints.visible = false;
        volcanoGroup.visible = false;
        hurricaneGroup.visible = false;
        interiorRoomMesh.visible = true;
        interiorRoomMesh.material =
          env === 'interior-wood' ? interiorBackdropMats : getInteriorRoomMaterials(env);
        const roomW = curCols + 0.86;
        const roomD = curRows + 0.86;
        const roomH = 3.56;
        interiorRoomMesh.scale.set(roomW, roomH, roomD);
        interiorRoomMesh.position.set(cx, roomH / 2 - 0.14, cz);
        rebuildInteriorCeiling(curCols, curRows, env);
        interiorCeilingGroup.visible = true;

        if (env === 'interior-wood') {
          scene.background = new THREE.Color(0x120a05);
          scene.fog = new THREE.FogExp2(0x1f1108, 0.0055);
          hemiLight.color.setHex(0xffcb8c);
          hemiLight.groundColor.setHex(0x4d2812);
          hemiLight.intensity = 0.92;
          keyLight.color.setHex(0xffd28c);
          keyLight.intensity = 1.65;
          keyLight.position.set(cx + 5, 14, cz + 5);
          rimLight.color.setHex(0xf97316);
          rimLight.intensity = 0.75;
        } else if (env === 'interior-mansion') {
          scene.background = new THREE.Color(0x0d1514);
          scene.fog = new THREE.FogExp2(0x111c1a, 0.013);
          hemiLight.color.setHex(0x9ab8b0);
          hemiLight.groundColor.setHex(0x1b120e);
          hemiLight.intensity = 0.82;
          keyLight.color.setHex(0xfde0b0);
          keyLight.intensity = 1.5;
          keyLight.position.set(cx - 8, 17, cz + 8);
          rimLight.color.setHex(0x60a5fa);
          rimLight.intensity = 0.65;
        } else {
          // interior-castle
          scene.background = new THREE.Color(0x11131a);
          scene.fog = new THREE.FogExp2(0x171a24, 0.011);
          hemiLight.color.setHex(0x94a3b8);
          hemiLight.groundColor.setHex(0x1e1815);
          hemiLight.intensity = 0.85;
          keyLight.color.setHex(0xfdba74);
          keyLight.intensity = 1.7;
          keyLight.position.set(cx + 8, 19, cz - 6);
          rimLight.color.setHex(0x64748b);
          rimLight.intensity = 0.65;
        }
        return;
      }

      // Outdoor environments with detailed procedural cloud sky dome
      interiorRoomMesh.visible = false;
      interiorCeilingGroup.visible = false;
      skyDomeMesh.visible = true;
      cloudDomeMesh.visible = true;
      skyDomeMesh.position.set(cx, 0, cz);
      cloudDomeMesh.position.set(cx, 0, cz);
      starsPoints.position.set(cx, 0, cz);
      const nextSkyTex = getOutdoorSkyTexture(env);
      const nextCloudTex = getOutdoorCloudTexture(env);
      if (skyDomeMat.map !== nextSkyTex) {
        skyDomeMat.map = nextSkyTex;
        skyDomeMat.needsUpdate = true;
      }
      if (cloudDomeMat.map !== nextCloudTex) {
        cloudDomeMat.map = nextCloudTex;
        cloudDomeMat.needsUpdate = true;
      }
      celestialGroup.visible = false;
      const showCelestial = (
        x: number,
        y: number,
        z: number,
        bodyColor: number,
        haloColor: number,
        haloOpacity: number,
        haloSize: number,
        bodyScale = 1,
        bodyTexture: THREE.Texture = moonBodyTex
      ) => {
        celestialGroup.visible = true;
        celestialGroup.position.set(x, y, z);
        celestialMesh.scale.set(7 * bodyScale, 7 * bodyScale, 1);
        celestialMat.map = bodyTexture;
        celestialMat.needsUpdate = true;
        celestialMat.color.setHex(bodyColor);
        haloMat.color.setHex(haloColor);
        haloMat.opacity = haloOpacity;
        celestialHalo.scale.set(haloSize, haloSize, 1);
      };

      if (env === 'sunny') {
        // Céu cerúleo luminoso + luz solar dourada estilo RuneScape: Dragonwilds
        scene.background = new THREE.Color(0x63b3e6);
        scene.fog = new THREE.FogExp2(0xb1c9dd, 0.022);
        hemiLight.color.setHex(0xcfe8ff);
        hemiLight.groundColor.setHex(0x906563);
        hemiLight.intensity = 1.17;
        keyLight.color.setHex(0xffe1b5);
        keyLight.intensity = 2.85;
        keyLight.position.set(cx + 22, 27, cz - 16);
        rimLight.color.setHex(0x99caff);
        rimLight.intensity = .82;
        starsPoints.visible = false;
        weatherPoints.visible = false;
        showCelestial(cx + 34, 32, cz - 46, 0xfff3c4, 0xffd56b, 0.88, 28, 1.14, sunBodyTex);
      } else if (env === 'sunset') {
        scene.background = new THREE.Color(0x3b1d36);
        scene.fog = new THREE.FogExp2(0xd68376, 0.017);
        hemiLight.color.setHex(0xfdba74);
        hemiLight.groundColor.setHex(0x2a1824);
        hemiLight.intensity = 0.98;
        keyLight.color.setHex(0xfb923c);
        keyLight.intensity = 2.2;
        keyLight.position.set(cx - 20, 14, cz - 18);
        rimLight.color.setHex(0xc084fc);
        rimLight.intensity = 0.75;
        starsPoints.visible = false;
        weatherPoints.visible = false;
        showCelestial(cx - 38, 17, cz - 45, 0xffb34d, 0xff7a32, 0.78, 27, 1.12, sunBodyTex);
      } else if (env === 'sinister') {
        scene.background = new THREE.Color(0x16060c);
        scene.fog = new THREE.FogExp2(0x240a12, 0.022);
        hemiLight.color.setHex(0xb91c1c);
        hemiLight.groundColor.setHex(0x18090f);
        hemiLight.intensity = 0.7;
        keyLight.color.setHex(0xfca5a5);
        keyLight.intensity = 1.35;
        keyLight.position.set(cx + 12, 20, cz - 14);
        rimLight.color.setHex(0xf97316);
        rimLight.intensity = 0.85;
        starsPoints.visible = false;
        // No unrelated floating embers: the dramatic sky is enough.
        weatherPoints.visible = false;
        showCelestial(cx - 31, 29, cz - 47, 0xdc2626, 0xef4444, 0.68, 22, 0.9);
      } else if (env === 'fog') {
        scene.background = new THREE.Color(0x7b858b);
        scene.fog = new THREE.FogExp2(0x8b9498, 0.072);
        hemiLight.color.setHex(0xb8c0c2);
        hemiLight.groundColor.setHex(0x4b5355);
        hemiLight.intensity = 0.72;
        keyLight.color.setHex(0xd4d8d6);
        keyLight.intensity = 0.82;
        keyLight.position.set(cx + 10, 22, cz + 10);
        rimLight.color.setHex(0x94a3b8);
        rimLight.intensity = 0.35;
        starsPoints.visible = false;
        weatherPoints.visible = true;
        weatherGeo.setDrawRange(0, 380);
        weatherMat.color.setHex(0xd8dddc);
        weatherMat.size = 5.6;
        weatherMat.opacity = 0.24;
        showCelestial(cx + 32, 31, cz - 46, 0xe9eef2, 0xd8e2e8, 0.25, 17, 0.72, sunBodyTex);
      } else if (env === 'snow') {
        scene.background = new THREE.Color(0xa9c0ce);
        scene.fog = new THREE.FogExp2(0xc6d7df, 0.055);
        hemiLight.color.setHex(0xe5f1f6);
        hemiLight.groundColor.setHex(0x6d8495);
        hemiLight.intensity = 0.86;
        keyLight.color.setHex(0xedf6f9);
        keyLight.intensity = 1.08;
        keyLight.position.set(cx + 14, 24, cz + 12);
        rimLight.color.setHex(0x60aee0);
        rimLight.intensity = 0.52;
        starsPoints.visible = false;
        snowPoints.visible = true;
        weatherGeo.setDrawRange(0, weatherCount);
        if (previousEnvironment !== 'snow') seedSnowAroundCamera();
        celestialGroup.visible = false;
      } else if (env === 'volcano') {
        scene.background = new THREE.Color(0x160d14);
        scene.fog = new THREE.FogExp2(0x281310, 0.013);
        cloudDomeMesh.visible = false;
        hemiLight.color.setHex(0xfb923c);
        hemiLight.groundColor.setHex(0x2a100c);
        hemiLight.intensity = 0.92;
        keyLight.color.setHex(0xff9e54);
        keyLight.intensity = 2.15;
        keyLight.position.set(cx - 24, 18, cz - 28);
        rimLight.color.setHex(0xef4444);
        rimLight.intensity = 0.95;
        starsPoints.visible = false;
        celestialGroup.visible = false;
        volcanoGroup.visible = true;
        volcanoGroup.position.set(cx, 0, cz);
        emberPoints.visible = true;
        weatherGeo.setDrawRange(0, 420);
        if (previousEnvironment !== 'volcano') seedEmbersAroundCamera();
      } else if (env === 'hurricane') {
        scene.background = new THREE.Color(0x182230);
        scene.fog = new THREE.FogExp2(0x2b394a, 0.022);
        hemiLight.color.setHex(0x94a3b8);
        hemiLight.groundColor.setHex(0x1e293b);
        hemiLight.intensity = 0.88;
        keyLight.color.setHex(0xdbeafe);
        keyLight.intensity = 1.35;
        keyLight.position.set(cx + 8, 26, cz + 8);
        rimLight.color.setHex(0x60a5fa);
        rimLight.intensity = 0.8;
        starsPoints.visible = false;
        celestialGroup.visible = false;
        hurricaneGroup.visible = true;
        hurricaneGroup.position.set(cx, 0, cz);
        const boardSpan = Math.max(curCols, curRows, 14);
        const innerR = Math.min(34, boardSpan * 0.82 + 9);
        const outerR = Math.min(44, innerR + 9);
        hurricaneRadiusBase = innerR * 0.92;
        hurricaneInnerWall.scale.set(innerR, 34, innerR);
        hurricaneInnerWall.position.y = 10;
        hurricaneOuterWall.scale.set(outerR, 44, outerR);
        hurricaneOuterWall.position.y = 13;
        weatherPoints.visible = true;
        weatherGeo.setDrawRange(0, 560);
        weatherMat.color.setHex(0xd8e4f0);
        weatherMat.size = 0.28;
        weatherMat.opacity = 0.45;
        if (previousEnvironment !== 'hurricane') seedHurricaneWeatherAroundCamera();
      } else {
        // starry (default: noite estrelada com lua cheia e nuvens dramáticas)
        scene.background = new THREE.Color(0x090d16);
        scene.fog = new THREE.FogExp2(0x0e1828, 0.013);
        hemiLight.color.setHex(0x88b0e6);
        hemiLight.groundColor.setHex(0x261e1a);
        hemiLight.intensity = 0.78;
        keyLight.color.setHex(0xdbeafe);
        keyLight.intensity = 1.9;
        keyLight.position.set(cx + 8.5, 22, cz + 6.5);
        rimLight.color.setHex(0x6da4e8);
        rimLight.intensity = 0.75;
        starsPoints.visible = true;
        weatherPoints.visible = false;
        showCelestial(cx - 31, 33, cz - 47, 0xf5f1d8, 0x9ecbff, 0.5, 18, 0.92);
      }
    };

    // Procedural Textures
    const textures: ProceduralTexturePack = createProceduralTextures(
      renderer.capabilities.getMaxAnisotropy()
    );

    // Physical tabletop frame
    const tableGroup = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({
      map: textures.tableWoodMap,
      roughness: 0.74,
      metalness: 0.08,
    });
    const brassFrameMat = new THREE.MeshStandardMaterial({
      color: 0xb98532,
      roughness: 0.3,
      metalness: 0.88,
    });
    scene.add(tableGroup);

    const innerBedMat = new THREE.MeshStandardMaterial({
      color: 0x13171e,
      roughness: 0.9,
      metalness: 0.05,
    });
    const syncTableFrame = (cols: number, rows: number) => {
      const oldGeometries = new Set<THREE.BufferGeometry>();
      tableGroup.traverse((object) => {
        if (object instanceof THREE.Mesh) oldGeometries.add(object.geometry);
      });
      tableGroup.clear();
      oldGeometries.forEach((geometry) => geometry.dispose());

      const centerX = (cols - 1) / 2;
      const centerZ = (rows - 1) / 2;
      const innerBed = new THREE.Mesh(
        new THREE.BoxGeometry(cols + 0.2, 0.3, rows + 0.2),
        innerBedMat
      );
      // Posicionado abaixo do leito submerso da água (-0.62) para não cobrir o fundo transparente do oceano
      innerBed.position.set(centerX, -0.82, centerZ);
      innerBed.receiveShadow = true;
      tableGroup.add(innerBed);

      const borderN = new THREE.Mesh(new THREE.BoxGeometry(cols + 1.4, 0.42, 0.6), frameMat);
      borderN.position.set(centerX, -0.1, -0.8);
      const borderS = borderN.clone();
      borderS.position.set(centerX, -0.1, rows - 0.2);
      const borderW = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.42, rows + 0.2), frameMat);
      borderW.position.set(-0.8, -0.1, centerZ);
      const borderE = borderW.clone();
      borderE.position.set(cols - 0.2, -0.1, centerZ);
      tableGroup.add(borderN, borderS, borderW, borderE);

      const cornerGeo = new THREE.BoxGeometry(0.76, 0.46, 0.76);
      [
        [-0.8, -0.8],
        [cols - 0.2, -0.8],
        [-0.8, rows - 0.2],
        [cols - 0.2, rows - 0.2],
      ].forEach(([x, z]) => {
        const corner = new THREE.Mesh(cornerGeo, brassFrameMat);
        corner.position.set(x, -0.09, z);
        tableGroup.add(corner);
      });
    };
    syncTableFrame(initialCols, initialRows);

    // Subtle Atmospheric Floating Ember / Dust Motes (90 lightweight particles)
    const moteCount = 90;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSeeds = new Float32Array(moteCount * 2);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = ((i * 73) % 160) / 10 - 0.5;
      motePositions[i * 3 + 1] = 0.4 + ((i * 37) % 32) / 10;
      motePositions[i * 3 + 2] = ((i * 113) % 160) / 10 - 0.5;
      moteSeeds[i * 2] = (i * 1.37) % (Math.PI * 2);
      moteSeeds[i * 2 + 1] = 0.25 + ((i * 17) % 10) * 0.04;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      map: textures.emberMap,
      size: 0.14,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motePoints = new THREE.Points(moteGeo, moteMat);
    // Do not fill the playable space from floor to ceiling with dust particles.
    // Atmospheric detail now lives only in the distant sky or explicit weather.
    motePoints.visible = false;
    scene.add(motePoints);

    // Subtle grid lines overlay
    const gridHelper = new THREE.LineSegments(
      createBoardGridGeometry(initialCols, initialRows),
      new THREE.LineBasicMaterial({ color: 0x303846, transparent: true, opacity: 0.28 })
    );
    gridHelper.position.set((initialCols - 1) / 2, 0.015, (initialRows - 1) / 2);
    scene.add(gridHelper);

    // Dynamic Scene Containers
    const tilesRoot = new THREE.Group();

    // 🌿 Grama 3D estilizada baixa, densa e ultra-leve (1 triângulo por lâmina + vento GPU)
    const createStylizedGrassTuftGeo = (): THREE.BufferGeometry => {
      const positions: number[] = [];
      const colors: number[] = [];
      const tips: number[] = [];
      const indices: number[] = [];
      const cBase = new THREE.Color(0x395c37);
      const cTip = new THREE.Color(0xb5c967);
      // Lâminas de comprimentos variados, com pontas suaves e tonalidade de folha natural.
      const bladeCount = 8;
      for (let b = 0; b < bladeCount; b++) {
        const ang = (b * Math.PI * 2) / bladeCount + (b % 2) * 0.27;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const w0 = .013 + (b % 3) * .004;
        const h2 = .113 + (b % 4) * .032;
        const bend2 = 0.05 + (b % 3) * 0.023;
        const rad = b < 2 ? 0.014 : 0.065;
        const ox = c * rad;
        const oz = s * rad;
        const baseIdx = b * 3;
        const bladeTint = 0.84 + (b % 4) * 0.045;
        const bladeBase = cBase.clone().multiplyScalar(bladeTint);
        const bladeTip = cTip.clone().multiplyScalar(bladeTint * (0.94 + (b % 3) * 0.035));

        // v0, v1: base (aTip = 0)
        positions.push(ox - s * w0, 0, oz + c * w0);
        colors.push(bladeBase.r, bladeBase.g, bladeBase.b);
        tips.push(0);
        positions.push(ox + s * w0, 0, oz - c * w0);
        colors.push(bladeBase.r, bladeBase.g, bladeBase.b);
        tips.push(0);
        // v2: ponta afilada iluminada pelo sol (aTip = 1.0)
        positions.push(ox + c * bend2, h2, oz + s * bend2);
        colors.push(bladeTip.r, bladeTip.g, bladeTip.b);
        tips.push(1.0);

        indices.push(baseIdx + 0, baseIdx + 1, baseIdx + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setAttribute('aTip', new THREE.Float32BufferAttribute(tips, 1));
      geo.setIndex(indices);
      // O material precisa das normais para iluminar cada lâmina;
      // sem elas, os tufos 3D ficam pretos apesar da cor verde dos vértices.
      geo.computeVertexNormals();
      return geo;
    };

    const grassTuftGeo = createStylizedGrassTuftGeo();
    const flowerGeo = buildWildflowers();
    const grassUniforms = {
      uTime: { value: 0 },
    };
    const grassMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    // Backlit blades still transmit some light through the leaf.
    grassMaterial.emissive.setHex(0x172817);
    grassMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = grassUniforms.uTime;
      // A double-sided blade should receive sky light on both faces.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
         normal = normalize(normal*.38 + viewMatrix[1].xyz);`
      );
      shader.vertexShader =
        `uniform float uTime;\nattribute float aTip;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec4 gInstWorld = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            gInstWorld = instanceMatrix * gInstWorld;
          #endif
          float gw1 = sin(gInstWorld.x * 0.78 + gInstWorld.z * 0.35 + uTime * 2.25);
          float gw2 = cos(gInstWorld.z * 0.68 - gInstWorld.x * 0.28 + uTime * 1.65);
          float gGust = (gw1 + gw2) * 0.5;
          float gBend = aTip * aTip;
          transformed.x += gGust * gBend * 0.068;
          transformed.z += gGust * gBend * 0.048;
          transformed.y -= abs(gGust) * gBend * 0.014;
          `
        );
    };

    // 🏖️ Pedrinhas e micro-relevos costeiros 3D ultra-leves para cada piso de areia (8 tris/pedra)
    const sandPebbleGeo = new THREE.OctahedronGeometry(0.048, 0);
    sandPebbleGeo.scale(1.35, 0.48, 1.05);
    const sandPebbleMaterial = new THREE.MeshLambertMaterial({
      color: 0xffffff,
    });

    // 🌊 Superfície contínua de oceano estilo Oceanhorn 2 (sem retângulos, sem emendas de grid,
    //    ondas suaves, reflexo Fresnel turquesa, brilhos cintilantes do sol e espuma animada na margem)
    const oceanWaterMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const swimmerWater = { value: new THREE.Vector3(-100,-100,0) };
    const fishingWater = { value: new THREE.Vector2(-100, -100) };
    oceanWaterMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uSwimmer = swimmerWater;
      shader.uniforms.uFishingWater = fishingWater;
      shader.uniforms.uWaterSun = { value: keyLight.position };
      shader.uniforms.uWaterTarget = { value: keyLight.target.position };
      shader.uniforms.uWaterTint = { value: hemiLight.color };
      shader.uniforms.uTime = grassUniforms.uTime;
      shader.vertexShader =
        `uniform float uTime;\nattribute float aShore;\nvarying vec3 vWaterWorld;\nvarying float vShore;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec3 wPre = (modelMatrix * vec4(transformed, 1.0)).xyz;
          float wAmp = 1.0 - aShore * 0.65;
          float wv1 = sin(wPre.x * 1.15 + wPre.z * 0.65 + uTime * 1.95) * 0.022;
          float wv2 = cos(wPre.z * 1.45 - wPre.x * 0.85 + uTime * 1.45) * 0.015;
          float wv3 = sin((wPre.x + wPre.z) * 2.15 - uTime * 2.35) * 0.008;
          transformed.y += (wv1 + wv2 + wv3) * wAmp;
          vWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vShore = aShore;
          `
        );
      shader.fragmentShader =
        `uniform float uTime;\nuniform vec2 uFishingWater; uniform vec3 uSwimmer;\nvarying vec3 vWaterWorld;\nvarying float vShore;\n
        uniform vec3 uWaterSun, uWaterTarget, uWaterTint;
        vec3 calcOceanNormal(vec2 p, float t) {
          p += vec2(sin(p.y * 0.83 + t * 0.6), cos(p.x * 0.72 - t * 0.4)) * 0.13;
          float dx = 0.0;
          float dz = 0.0;
          // Marolas finas e alongadas estilo Oceanhorn 2 (sem manchas grandes)
          float a1 = p.x * 3.2 + p.y * 7.8 + t * 2.1;
          float a2 = p.x * -6.4 + p.y * 4.5 + t * 1.8;
          float a3 = p.x * 11.5 + p.y * 14.2 - t * 2.9;
          float a4 = p.x * -13.2 + p.y * 9.6 + t * 2.5;
          float a5 = p.x * 19.0 - p.y * 22.0 - t * 3.4;
          dx += cos(a1) * 0.09 + cos(a2) * -0.08 + cos(a3) * 0.065 + cos(a4) * -0.055 + cos(a5) * 0.04;
          dz += cos(a1) * 0.14 + cos(a2) * 0.09 + cos(a3) * 0.075 + cos(a4) * 0.065 + cos(a5) * -0.045;
          return normalize(vec3(-dx, 1.0, -dz));
        }\n` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec2 wp = vWaterWorld.xz;
          // Fade sub-pixel waves before they alias into speckles near the horizon.
          float detail = 1.0 - smoothstep(0.05, 0.66, length(fwidth(wp)));
          vec3 N = normalize(mix(vec3(0., 1., 0.), calcOceanNormal(wp, uTime), 0.12 + detail * 0.88));
          vec3 V = normalize(cameraPosition - vWaterWorld);
          float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.8);

          float shoreDist = length(cameraPosition - vWaterWorld);
          float swell = sin(wp.x * 0.55 + wp.y * 0.34 + uTime * 0.58) *
                        cos(wp.y * 0.68 - wp.x * 0.43 + uTime * 0.49);
          float depths = smoothstep(3., 30., shoreDist + swell * 3.5);
          vec3 waterCol = mix(vec3(0.02, 0.37, 0.35), vec3(0.018, 0.09, 0.22), depths);
          waterCol = mix(waterCol, vec3(0.14, 0.62, 0.53), smoothstep(0.18, 0.95, vShore));
          waterCol *= 1.0 + swell * 0.14 + (N.x + N.z) * 0.19;
          vec3 reflection = mix(vec3(0.16, 0.44, 0.64), vec3(0.72, 0.65, 0.67), depths);
          waterCol = mix(waterCol, reflection, fresnel * 0.54);
          vec3 sunDir = normalize(uWaterSun - uWaterTarget);
          vec3 H = normalize(sunDir + V);
          float ndh = max(dot(N, H), 0.0);
          float microSpark = sin(wp.x * 23.0 + wp.y * 17.0 + uTime * 3.8) * cos(wp.x * 19.0 - wp.y * 27.0 - uTime * 3.1);
          float glint = pow(ndh, 380.0) * 3.5 + smoothstep(0.978, 0.996, ndh) * (0.65 + 0.55 * microSpark);
          waterCol += vec3(1.0, 0.99, 0.94) * max(glint, 0.0);

          // Espuma orgânica delicada na margem onde encontra areia/terra
          float fNoise = sin(wp.x * 5.4 + uTime * 1.45) * cos(wp.y * 4.9 - uTime * 1.15) * 0.5 + 0.5;
          float shorePulse = sin(vShore * 11.0 - uTime * 2.5 + fNoise * 2.8) * 0.5 + 0.5;
          float foamFront = vShore + fNoise * 0.18 + shorePulse * 0.16;
          float foam = smoothstep(0.72, 1.04, foamFront) * (0.26 + 0.54 * shorePulse);
          waterCol = mix(waterCol, vec3(0.95, 0.99, 1.0), foam * 0.85);
          waterCol *= mix(vec3(0.26), uWaterTint, 0.74);

          // Transparência cristalina deixando ver o fundo contínuo e as pernas do personagem
          float waterAlpha = clamp(mix(0.72, 0.44, vShore) + fresnel * 0.22 + foam * 0.38 + max(glint, 0.0) * 0.45, 0.42, 0.98);
          float wakeDist = distance(wp, uSwimmer.xy);
          if (wakeDist < 1.25 && uSwimmer.z > 0.0) {
            float waves = smoothstep(.65,1.0,sin(wakeDist*22.0 - uTime*6.0 + fNoise));
            float wake = waves * smoothstep(.12,.33,wakeDist) * (1.0-smoothstep(.35,1.25,wakeDist));
            waterCol = mix(waterCol,vec3(.85,.98,1.),wake*uSwimmer.z);
          }
          outgoingLight = waterCol;
          // Mantém a silhueta do peixe legível através do reflexo junto à isca.
          diffuseColor.a = mix(waterAlpha * 0.43, waterAlpha, smoothstep(0.35, 1.35, distance(wp, uFishingWater)));
          #include <opaque_fragment>
          `
        );
    };

    // Material invisível só para raycast do piso de água (sem desenhar quadrados/emendas)
    const waterHitMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    // 🏝️ Fundo contínuo do oceano (sem blocos 1×1) com areia turquesa + cáusticas de sol animadas
    const oceanBedMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    oceanBedMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = grassUniforms.uTime;
      shader.vertexShader =
        `varying vec3 vBedWorld;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vBedWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
          `
        );
      shader.fragmentShader =
        `uniform float uTime;\nvarying vec3 vBedWorld;\n` +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec2 bp = vBedWorld.xz;
          // Dunas suaves de areia submersa em espaço do mundo (zero quadrados de grid)
          float dune1 = sin(bp.x * 0.95 + bp.y * 0.55) * 0.5 + 0.5;
          float dune2 = cos(bp.x * 0.45 - bp.y * 1.15) * 0.5 + 0.5;
          float sandMix = dune1 * 0.6 + dune2 * 0.4;
          vec3 bedDeep = vec3(0.026, 0.19, 0.26);
          vec3 bedSand = vec3(0.14, 0.38, 0.35);
          vec3 bedCol = mix(bedDeep, bedSand, sandMix);

          // Cáusticas de luz solar dançando no fundo da água (efeito piscina/lagoa cristalina)
          float ca1 = sin(bp.x * 3.1 + bp.y * 2.2 + uTime * 1.7);
          float ca2 = sin(bp.x * -2.4 + bp.y * 3.6 - uTime * 1.35);
          float ca3 = cos((bp.x + bp.y) * 4.2 + uTime * 2.1);
          float web = 1.0 - abs(ca1 + ca2) * 0.5;
          float caustic = pow(clamp(web, 0.0, 1.0), 4.0) * (0.65 + 0.35 * ca3);
          bedCol += vec3(0.28, 0.82, 0.92) * caustic * 0.27;

          // Leve escurecimento nas paredes verticais da margem submersa
          float depthFade = clamp((vBedWorld.y + 0.56) * 0.8 + 0.72, 0.68, 1.08);
          outgoingLight = bedCol * depthFade;
          #include <opaque_fragment>
          `
        );
    };

    let flowerField: THREE.InstancedMesh | null = null;
    let grassFieldMesh: THREE.InstancedMesh | null = null;
    let sandDetailsMesh: THREE.InstancedMesh | null = null;
    let oceanSurfaceMesh: THREE.Mesh | null = null;
    let oceanSurfaceY = 0;
    let oceanBedMesh: THREE.Mesh | null = null;
    const _grassDummy = new THREE.Object3D();
    const _grassColor = new THREE.Color();

    const rebuildStylizedGrass = (state: RoomState) => {
      if (flowerField) {
        tilesRoot.remove(flowerField);
        flowerField.dispose();
        flowerField = null;
      }
      if (grassFieldMesh) {
        tilesRoot.remove(grassFieldMesh);
        grassFieldMesh.dispose();
        grassFieldMesh = null;
      }
      if (sandDetailsMesh) {
        tilesRoot.remove(sandDetailsMesh);
        sandDetailsMesh.dispose();
        sandDetailsMesh = null;
      }
      if (oceanSurfaceMesh) {
        tilesRoot.remove(oceanSurfaceMesh);
        oceanSurfaceMesh.geometry.dispose();
        oceanSurfaceMesh = null;
      }
      if (oceanBedMesh) {
        tilesRoot.remove(oceanBedMesh);
        oceanBedMesh.geometry.dispose();
        oceanBedMesh = null;
      }
      const curCols = state.cols || boardCols;
      const curRows = state.rows || boardRows;
      const grassCoords: Array<{ x: number; z: number; surfY: number }> = [];
      const sandCoords: Array<{ x: number; z: number; surfY: number }> = [];
      const waterCoords: Array<{ x: number; z: number; surfY: number }> = [];
      for (let gx = 0; gx < curCols; gx++) {
        for (let gz = 0; gz < curRows; gz++) {
          const cell = state.tiles?.[tileKey(gx, gz)];
          const terrain = cell ? cell.terrain : 'grass';
          if (terrain === 'grass') {
            grassCoords.push({ x: gx, z: gz, surfY: getTileSurfaceY(cell) });
          } else if (terrain === 'sand') {
            sandCoords.push({ x: gx, z: gz, surfY: getTileSurfaceY(cell) });
          } else if (terrain === 'water') {
            waterCoords.push({ x: gx, z: gz, surfY: getTileSurfaceY(cell) });
          }
        }
      }

      // 1) Grama 3D baixa, densa e ultra-leve (grade 2×2 em GPU integrada com tufos mais cheios, 3×3/4×4 em GPU dedicada)
      if (grassCoords.length > 0) {
        const gridSub = isSoftwareGl || (isIntegratedGpu && grassCoords.length > 180)
          ? 2
          : grassCoords.length > 260
            ? 3
            : 4;
        const grassScaleBoost = gridSub === 2 ? 1.26 : 1.0;
        const tuftsPerTile = gridSub * gridSub;
        const totalInstances = grassCoords.length * tuftsPerTile;
        const inst = new THREE.InstancedMesh(grassTuftGeo, grassMaterial, totalInstances);
        const flowers = new THREE.InstancedMesh(flowerGeo, grassMaterial, grassCoords.length);
        flowers.count = 0;
        inst.frustumCulled = false;
        inst.receiveShadow = !isIntegratedGpu;
        inst.castShadow = false;

        let idx = 0;
        const cellStep = 1 / gridSub;
        for (const gc of grassCoords) {
          const patch = 0.5 + 0.5 * Math.sin(gc.x * 0.73 + gc.z * 0.42) * Math.cos(gc.z * 0.94);
          const bloom = !isSoftwareGl &&
            Math.sin(gc.x * 34.77 + gc.z * 20.54) + patch > 0.64;
          for (let sx = 0; sx < gridSub; sx++) {
            for (let sz = 0; sz < gridSub; sz++) {
              const t = sx * gridSub + sz;
              const seed1 = Math.sin(gc.x * 127.1 + gc.z * 311.7 + t * 74.7) * 43758.5453;
              const seed2 = Math.sin(gc.x * 269.5 + gc.z * 183.3 + t * 19.1) * 24634.6345;
              const seed3 = Math.sin(gc.x * 419.2 + gc.z * 371.9 + t * 53.3) * 19283.4123;
              const r1 = seed1 - Math.floor(seed1);
              const r2 = seed2 - Math.floor(seed2);
              const r3 = seed3 - Math.floor(seed3);

              const localX = -0.5 + (sx + 0.12 + r1 * 0.76) * cellStep;
              const localZ = -0.5 + (sz + 0.12 + r2 * 0.76) * cellStep;
              // Se o tufo cair sobre a rampa suave de um terreno natural vizinho +1 nível acima, acompanha a inclinação
              const selfCell = state.tiles?.[tileKey(gc.x, gc.z)];
              const selfElev = selfCell ? selfCell.elevation : 0;
              const rampRun = 0.78;
              let rampLift = 0;
              const checkNeighborRamp = (nx: number, nz: number, distFromEdge: number) => {
                if (distFromEdge >= rampRun) return;
                const nc = state.tiles?.[tileKey(nx, nz)];
                if (!nc || (nc.terrain !== 'grass' && nc.terrain !== 'sand' && nc.terrain !== 'snow')) return;
                if (nc.elevation === selfElev + 1) {
                  const tRamp = 1 - distFromEdge / rampRun;
                  rampLift = Math.max(rampLift, tRamp * ELEVATION_STEP);
                }
              };
              checkNeighborRamp(gc.x - 1, gc.z, localX + 0.5);
              checkNeighborRamp(gc.x + 1, gc.z, 0.5 - localX);
              checkNeighborRamp(gc.x, gc.z - 1, localZ + 0.5);
              checkNeighborRamp(gc.x, gc.z + 1, 0.5 - localZ);
              _grassDummy.position.set(gc.x + localX, gc.surfY + rampLift - 0.008, gc.z + localZ);
              _grassDummy.rotation.set(0, r3 * Math.PI * 2, 0);
              const scXZ = 1.15 + r1 * 0.55;
              const scY = (.49 + r2 * .66) * (.85 + patch * .26);
              _grassDummy.scale.set(
                scXZ * grassScaleBoost,
                scY * (gridSub === 2 ? 1.12 : 1.0),
                scXZ * grassScaleBoost
              );
              _grassDummy.updateMatrix();
              inst.setMatrixAt(idx, _grassDummy.matrix);

              const tint = 0.76 + r3 * 0.33;
              _grassColor.setRGB(tint * (.63 + patch * .52), tint * .94, tint * (1.06 - patch * .34));
              inst.setColorAt(idx, _grassColor);
              if (bloom && t === (gc.x * 7 + gc.z * 5) % tuftsPerTile) {
                flowers.setMatrixAt(flowers.count++, _grassDummy.matrix);
              }
              idx += 1;
            }
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        if (flowers.count) {
          flowerField = flowers;
          tilesRoot.add(flowers);
        }
        grassFieldMesh = inst;
        tilesRoot.add(inst);
      }

      // 2) Areia 3D viva: pedrinhas douradas, seixos e conchas espalhadas (estilo trilha Oceanhorn 2)
      if (sandCoords.length > 0) {
        const pebblesPerTile = isSoftwareGl ? 2 : 4;
        const sandInst = new THREE.InstancedMesh(
          sandPebbleGeo,
          sandPebbleMaterial,
          sandCoords.length * pebblesPerTile
        );
        sandInst.frustumCulled = false;
        let sIdx = 0;
        const sandPalette = [0xd4b27a, 0xc49c62, 0xe8d5a8, 0xa88a64, 0xf2e4c2];
        for (const sc of sandCoords) {
          for (let p = 0; p < pebblesPerTile; p++) {
            const s1 = Math.sin(sc.x * 91.3 + sc.z * 217.9 + p * 43.1) * 31987.234;
            const s2 = Math.sin(sc.x * 173.7 + sc.z * 89.1 + p * 67.3) * 19453.871;
            const s3 = Math.sin(sc.x * 311.1 + sc.z * 149.3 + p * 29.7) * 28411.519;
            const r1 = s1 - Math.floor(s1);
            const r2 = s2 - Math.floor(s2);
            const r3 = s3 - Math.floor(s3);
            _grassDummy.position.set(
              sc.x + (r1 - 0.5) * 0.86,
              sc.surfY + 0.008,
              sc.z + (r2 - 0.5) * 0.86
            );
            _grassDummy.rotation.set((r1 - 0.5) * 0.35, r3 * Math.PI * 2, (r2 - 0.5) * 0.35);
            const sz = 0.45 + r3 * 0.95;
            _grassDummy.scale.set(sz, sz * (0.7 + r1 * 0.5), sz * (0.8 + r2 * 0.4));
            _grassDummy.updateMatrix();
            sandInst.setMatrixAt(sIdx, _grassDummy.matrix);
            _grassColor.setHex(sandPalette[Math.floor(r3 * sandPalette.length) % sandPalette.length]);
            sandInst.setColorAt(sIdx, _grassColor);
            sIdx += 1;
          }
        }
        sandInst.instanceMatrix.needsUpdate = true;
        if (sandInst.instanceColor) sandInst.instanceColor.needsUpdate = true;
        sandDetailsMesh = sandInst;
        tilesRoot.add(sandInst);
      }

      // 3) Água 3D contínua estilo Oceanhorn 2: fundo contínuo com cáusticas + superfície única sem emendas/blocos
      if (waterCoords.length > 0) {
        const isLandAt = (nx: number, nz: number) => {
          if (nx < 0 || nz < 0 || nx >= curCols || nz >= curRows) return false;
          const terrain = state.tiles?.[tileKey(nx, nz)]?.terrain || 'grass';
          return terrain !== 'water' && terrain !== 'void';
        };

        // O mar preenche todo o tabuleiro por baixo das ilhas, sem paredões
        // verticais que apareciam como placas soltas junto à praia.
        const waterLevel = Math.min(...waterCoords.map((wc) => wc.surfY + 0.032));
        oceanSurfaceY = waterLevel;
        const boardCenterX = (curCols - 1) / 2;
        const boardCenterZ = (curRows - 1) / 2;
        const bedGeo = new THREE.PlaneGeometry(curCols, curRows);
        bedGeo.rotateX(-Math.PI / 2);
        const bedMesh = new THREE.Mesh(bedGeo, oceanBedMaterial);
        bedMesh.frustumCulled = false;
        bedMesh.position.set(boardCenterX, waterLevel - 0.62, boardCenterZ);
        oceanBedMesh = bedMesh;
        tilesRoot.add(bedMesh);

        // Superfície única cobrindo o tabuleiro inteiro. Os pisos de terra ficam
        // acima dela e escondem a água; voids e falhas entre manchas ficam cobertos.
        const wPos: number[] = [];
        const wShore: number[] = [];
        const wIndices: number[] = [];
        const sub = 2;
        const half = 0.5;
        for (let gx = 0; gx < curCols; gx++) {
          for (let gz = 0; gz < curRows; gz++) {
            const baseV = wPos.length / 3;
            const ySurf = waterLevel;
            // A areia entra no mar em rampa. A espuma acompanha a interseção
            // da superfície com a margem em vez de ficar escondida sob a areia.
            const banks: Array<{ x: number; z: number; run: number }> = [];
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                if (!isLandAt(gx + dx, gz + dz)) continue;
                const tile = state.tiles[tileKey(gx + dx, gz + dz)];
                const slope = ['sand', 'grass', 'snow'].includes(tile.terrain);
                const height = getTileSurfaceY(tile) - waterLevel;
                const run = slope && height > 0 && height <= ELEVATION_STEP + 0.06
                  ? 0.88 * height / (height + 0.652) : 0;
                banks.push({ x: dx, z: dz, run });
              }
            }
            for (let iz = 0; iz <= sub; iz++) {
              const vz = -half + iz / sub;
              for (let ix = 0; ix <= sub; ix++) {
                const vx = -half + ix / sub;
                let shore = 0;
                for (const bank of banks) {
                  const dx = Math.max(0, Math.abs(vx - bank.x) - half);
                  const dz = Math.max(0, Math.abs(vz - bank.z) - half);
                  const dist = Math.max(0, Math.sqrt(dx * dx + dz * dz) - bank.run);
                  shore = Math.max(shore, 1 - dist / 0.61);
                }
                wPos.push(gx + vx, ySurf, gz + vz);
                wShore.push(shore);
              }
            }
            const stride = sub + 1;
            for (let iz = 0; iz < sub; iz++) {
              for (let ix = 0; ix < sub; ix++) {
                const a = baseV + iz * stride + ix;
                const b = a + 1;
                const c = a + stride;
                const d = c + 1;
                wIndices.push(a, c, b, b, c, d);
              }
            }
          }
        }
        const oceanGeo = new THREE.BufferGeometry();
        oceanGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        oceanGeo.setAttribute('aShore', new THREE.Float32BufferAttribute(wShore, 1));
        oceanGeo.setIndex(wIndices);
        oceanGeo.computeVertexNormals();
        const oceanMesh = new THREE.Mesh(oceanGeo, oceanWaterMaterial);
        oceanMesh.frustumCulled = false;
        oceanMesh.renderOrder = 2;
        oceanSurfaceMesh = oceanMesh;
        tilesRoot.add(oceanMesh);
      }
      rebuildAmbientWildlife(state);
    };

    // 🦋🐦✨ Vida ambiente 3D estilizada: borboletas pintadas, pássaros esculpidos e vagalumes delicados
    const ambientWildlifeRoot = new THREE.Group();
    const dayWildlifeGroup = new THREE.Group();
    const nightFirefliesGroup = new THREE.Group();
    const waterLifeGroup = new THREE.Group();
    ambientWildlifeRoot.add(dayWildlifeGroup, nightFirefliesGroup, waterLifeGroup);
    tilesRoot.add(ambientWildlifeRoot);

    const wildlifeDisposables: Array<{ dispose: () => void }> = [];

    // Textura radial delicada para vagalumes (núcleo dourado nítido + halo quente suave, sem borrão verde gigante)
    const fireflyCanvas = document.createElement('canvas');
    fireflyCanvas.width = 64;
    fireflyCanvas.height = 64;
    const fCtx = fireflyCanvas.getContext('2d');
    if (fCtx) {
      const grad = fCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
      grad.addColorStop(0.0, 'rgba(255, 254, 224, 1.0)');
      grad.addColorStop(0.16, 'rgba(255, 228, 102, 0.98)');
      grad.addColorStop(0.40, 'rgba(218, 245, 78, 0.42)');
      grad.addColorStop(0.72, 'rgba(170, 220, 48, 0.09)');
      grad.addColorStop(1.0, 'rgba(140, 200, 40, 0.0)');
      fCtx.fillStyle = grad;
      fCtx.fillRect(0, 0, 64, 64);
    }
    const fireflyTex = new THREE.CanvasTexture(fireflyCanvas);
    fireflyTex.colorSpace = THREE.SRGBColorSpace;
    wildlifeDisposables.push(fireflyTex);
    const fireflyBaseMat = new THREE.SpriteMaterial({
      map: fireflyTex,
      color: 0xffe97a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    wildlifeDisposables.push(fireflyBaseMat);

    // Textura pintada de asa de borboleta (asa anterior + asa posterior recortada com nervuras e pintinhas!)
    const createButterflyWingTexture = (primary: string, accent: string, rim: string) => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 128, 128);
        // Asa superior (forewing) ancorada na borda esquerda (x=4 = corpo)
        const foreGrad = ctx.createRadialGradient(22, 46, 6, 66, 42, 74);
        foreGrad.addColorStop(0, accent);
        foreGrad.addColorStop(0.55, primary);
        foreGrad.addColorStop(1, rim);
        ctx.fillStyle = foreGrad;
        ctx.beginPath();
        ctx.moveTo(4, 62);
        ctx.bezierCurveTo(18, 12, 92, 2, 122, 28);
        ctx.bezierCurveTo(126, 52, 98, 72, 4, 68);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = rim;
        ctx.stroke();

        // Asa inferior (hindwing) mais arredondada e delicada
        const hindGrad = ctx.createRadialGradient(24, 84, 5, 58, 92, 52);
        hindGrad.addColorStop(0, accent);
        hindGrad.addColorStop(0.6, primary);
        hindGrad.addColorStop(1, rim);
        ctx.fillStyle = hindGrad;
        ctx.beginPath();
        ctx.moveTo(4, 68);
        ctx.bezierCurveTo(78, 66, 108, 92, 82, 118);
        ctx.bezierCurveTo(50, 126, 16, 106, 4, 80);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = rim;
        ctx.stroke();

        // Nervuras sutis + pontinhos brancos nas bordas (visual artesanal RPG/Zelda!)
        ctx.strokeStyle = 'rgba(28, 18, 14, 0.55)';
        ctx.lineWidth = 2;
        for (const [tx, ty] of [[106, 30], [102, 52], [80, 96], [56, 112]]) {
          ctx.beginPath();
          ctx.moveTo(8, 66);
          ctx.quadraticCurveTo(tx * 0.52, (66 + ty) * 0.48, tx, ty);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255, 252, 240, 0.88)';
        for (const [dx, dy, r] of [[108, 26, 4.2], [112, 40, 3.6], [100, 52, 3.0], [82, 100, 3.4], [64, 110, 3.0]]) {
          ctx.beginPath();
          ctx.arc(dx, dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      wildlifeDisposables.push(tex);
      return tex;
    };

    // Geometrias com pivô na borda interna (x=0) para bater asas naturalmente a partir do corpo!
    const makePivotedWingPlane = (sign: 1 | -1, w: number, h: number) => {
      const geo = new THREE.PlaneGeometry(w, h);
      geo.rotateX(-Math.PI / 2);
      geo.translate(sign * (w / 2), 0, 0);
      if (sign === -1) {
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) {
          uv.setX(i, 1 - uv.getX(i));
        }
      }
      wildlifeDisposables.push(geo);
      return geo;
    };

    const butterflyWingLGeo = makePivotedWingPlane(-1, 0.145, 0.155);
    const butterflyWingRGeo = makePivotedWingPlane(1, 0.145, 0.155);
    const butterflyBodyGeo = new THREE.CapsuleGeometry(0.011, 0.085, 3, 6);
    butterflyBodyGeo.rotateX(Math.PI / 2);
    const butterflyBodyMat = new THREE.MeshStandardMaterial({ color: 0x261a16, roughness: 0.7 });
    wildlifeDisposables.push(butterflyBodyGeo, butterflyBodyMat);

    const butterflySpecs: Array<[string, string, string, number]> = [
      ['#f97316', '#fde047', '#29150b', 0x451a03], // Monarca Laranja & Ouro
      ['#38bdf8', '#bae6fd', '#0f294a', 0x082f49], // Morpho Azul-Turquesa
      ['#facc15', '#fef08a', '#422006', 0x422006], // Dourada do Sol
      ['#c084fc', '#f3e8ff', '#3b0764', 0x2e1065], // Lavanda Real
      ['#fef3c7', '#ffffff', '#78350f', 0x451a03], // Creme & Âmbar
    ];
    const butterflyMats = butterflySpecs.map(([p, a, r, em]) => {
      const mat = new THREE.MeshStandardMaterial({
        map: createButterflyWingTexture(p, a, r),
        alphaTest: 0.35,
        transparent: false,
        side: THREE.DoubleSide,
        roughness: 0.55,
        emissive: em,
        emissiveIntensity: 0.35,
      });
      wildlifeDisposables.push(mat);
      return mat;
    });

    const wildlife = wildlifeModels();
    const hunt = wildlifeHunt();
    wildlifeDisposables.push(wildlife);
    const createFish = wildlife.fish;

    interface AmbientButterfly {
      group: THREE.Group;
      wingL: THREE.Mesh;
      wingR: THREE.Mesh;
      cx: number;
      cy: number;
      cz: number;
      radiusX: number;
      radiusZ: number;
      speed: number;
      phase: number;
      flapSpeed: number;
    }
    interface AmbientBird {
      group: THREE.Group;
      wingL: THREE.Mesh;
      wingR: THREE.Mesh;
      cx: number;
      cy: number;
      cz: number;
      radiusX: number;
      radiusZ: number;
      speed: number;
      phase: number;
      dir: number;
    }
    interface AmbientFirefly {
      sprite: THREE.Sprite;
      mat: THREE.SpriteMaterial;
      cx: number;
      cy: number;
      cz: number;
      rx: number;
      rz: number;
      speed: number;
      phase: number;
      blinkSpeed: number;
      baseScale: number;
    }
    const ambientButterflies: AmbientButterfly[] = [];
    const ambientBirds: AmbientBird[] = [];
    const ambientFireflies: AmbientFirefly[] = [];
    const ambientFish: Swimmer[] = [];
    // Buffers reutilizáveis para física de peixes/aves (zero alocação por frame)
    const wildlifeThreats: WildlifeThreat[] = [];
    const wildlifeThreatPool: WildlifeThreat[] = [];
    const liveFishColliders: ExtraCircleObstacle[] = [];
    const liveFishColliderPool: ExtraCircleObstacle[] = [];
    let activeWildlifeState: RoomState | null = null;
    const fishWaterQuery: WildlifeWaterQuery = {
      isWater(gx: number, gz: number) {
        const tile = activeWildlifeState?.tiles?.[tileKey(gx, gz)];
        return tile?.terrain === 'water' && tile.prop !== 'bridge';
      },
      isBlocked(x: number, z: number, radius: number) {
        return activeWildlifeState
          ? !fishHasDepth(activeWildlifeState, x, z, oceanSurfaceY) ||
            isPointBlockedByStaticWorld(activeWildlifeState, x, z, radius)
          : false;
      },
    };
    let lastWildlifeSig = '';

    const rebuildAmbientWildlife = (state: RoomState) => {
      const minis = Object.values(state.miniatures || {});
      const treeAnchors: Array<{ x: number; y: number; z: number; count: number }> = [];
      const birdAnchors: Array<{ x: number; y: number; z: number }> = [];
      const sigParts: string[] = [state.activeSceneId || '', `${state.cols || boardCols}x${state.rows || boardRows}`];
      const curCols = state.cols || boardCols;
      const curRows = state.rows || boardRows;
      const waterCells: Array<{ x: number; z: number }> = [];
      let waterHash = 0;
      for (let x = 0; x < curCols; x += 1) {
        for (let z = 0; z < curRows; z += 1) {
          const tile = state.tiles?.[tileKey(x, z)];
          if (tile?.terrain !== 'water' || tile.prop === 'bridge') continue;
          waterCells.push({ x, z });
          waterHash = (waterHash * 31 + x * 37 + z * 17 + (tile.elevation || 0)) | 0;
        }
      }
      sigParts.push(`water:${waterCells.length}:${waterHash}`);

      for (const m of minis) {
        if (m.pickupItem) continue;
        const idStr = `${m.assetId || ''} ${m.remoteUrl || ''} ${m.name || ''}`.toLowerCase();
        if (m.assetId === 'ambient-butterflies' || /borboleta|butterfl/.test(idStr)) {
          const sy = getSurfaceYForCoord(state, m.x, m.z);
          treeAnchors.push({ x: m.x, y: sy + 0.95, z: m.z, count: 2 });
          sigParts.push(`bf:${m.id}:${Math.round(m.x)},${Math.round(m.z)}`);
        } else if (m.assetId === 'ambient-birds' || /pássaro|passaro|bird/.test(idStr)) {
          const sy = getSurfaceYForCoord(state, m.x, m.z);
          birdAnchors.push({ x: m.x, y: sy + 9.2, z: m.z });
          sigParts.push(`bd:${m.id}:${Math.round(m.x)},${Math.round(m.z)}`);
        } else if (/(tree|pine|bush_flowers|flowers|arvore|árvore|flor)/.test(idStr)) {
          const sy = getSurfaceYForCoord(state, m.x, m.z);
          treeAnchors.push({ x: m.x, y: sy + 1.25, z: m.z, count: 1 });
          sigParts.push(`tr:${m.id}:${Math.round(m.x)},${Math.round(m.z)}`);
        }
      }

      const nextSig = sigParts.join('|');
      if (nextSig === lastWildlifeSig) return;
      lastWildlifeSig = nextSig;

      dayWildlifeGroup.clear();
      waterLifeGroup.clear();
      nightFirefliesGroup.traverse((obj) => {
        if (obj instanceof THREE.Sprite && obj.material !== fireflyBaseMat) {
          (obj.material as THREE.SpriteMaterial).dispose();
        }
      });
      nightFirefliesGroup.clear();
      ambientButterflies.length = 0;
      ambientBirds.length = 0;
      ambientFireflies.length = 0;
      ambientFish.length = 0;

      if (treeAnchors.length === 0) {
        for (let i = 0; i < 4; i++) {
          const fx = curCols * (0.25 + (i % 2) * 0.5);
          const fz = curRows * (0.25 + Math.floor(i / 2) * 0.5);
          treeAnchors.push({ x: fx, y: getSurfaceYForCoord(state, fx, fz) + 0.9, z: fz, count: 2 });
        }
      }

      let bSeed = 1;
      const bfStep = treeAnchors.length > 8 ? Math.ceil(treeAnchors.length / 8) : 1;
      for (let aIdx = 0; aIdx < treeAnchors.length; aIdx += bfStep) {
        const anchor = treeAnchors[aIdx];
        if (ambientButterflies.length >= 8) break;
        for (let k = 0; k < anchor.count && ambientButterflies.length < 8; k++) {
          bSeed += 1;
          const r1 = (Math.sin(bSeed * 127.1 + anchor.x * 31.7) * 43758.5453) % 1;
          const f1 = r1 < 0 ? r1 + 1 : r1;
          const mat = butterflyMats[ambientButterflies.length % butterflyMats.length];
          const group = new THREE.Group();
          const body = new THREE.Mesh(butterflyBodyGeo, butterflyBodyMat);
          const wingL = new THREE.Mesh(butterflyWingLGeo, mat);
          const wingR = new THREE.Mesh(butterflyWingRGeo, mat);
          wingL.position.set(-0.008, 0.004, 0);
          wingR.position.set(0.008, 0.004, 0);
          group.add(body, wingL, wingR);
          const sc = 0.85 + f1 * 0.35;
          group.scale.setScalar(sc);
          dayWildlifeGroup.add(group);
          ambientButterflies.push({
            group,
            wingL,
            wingR,
            cx: anchor.x + (f1 - 0.5) * 1.4,
            cy: anchor.y + (k % 2) * 0.45,
            cz: anchor.z + ((bSeed % 5) - 2) * 0.35,
            radiusX: 0.8 + f1 * 1.15,
            radiusZ: 0.7 + ((bSeed * 0.37) % 1) * 1.1,
            speed: 0.55 + f1 * 0.42,
            phase: bSeed * 1.9,
            flapSpeed: 12 + f1 * 5,
          });
        }
      }

      // Pássaros esculpidos planando e batendo asas suavemente acima das copas e da baía
      const totalBirds = Math.min(10, 8 + birdAnchors.length);
      for (let i=0; i<totalBirds; i++) {
        const anchor = birdAnchors[i-8];
        const {group,wingL,wingR} = wildlife.bird(i);
        const cx = anchor ? anchor.x : (curCols-1)*(.28+(i*.37)%.48);
        const cz = anchor ? anchor.z : (curRows-1)*(.28+(i*.53)%.48);
        dayWildlifeGroup.add(group);
        ambientBirds.push({
          group,wingL,wingR,cx,cz,
          cy: anchor ? anchor.y+i%3*1.1 : getSurfaceYForCoord(state,cx,cz)+8.2+i%5*1.15,
          radiusX: anchor ? 2.5+i%3*.9 : Math.min(4.5+i%4*2,curCols*.26),
          radiusZ: anchor ? 2.2+i%2*.8 : Math.min(4+(i+2)%4*1.8,curRows*.26),
          speed: (.18+i%4*.044)*1.18, phase: i*1.43, dir: i%2===0 ? 1 : -1,
        });
      }

      // Peixes 3D pequenos nadam em qualquer faixa de água pintada pelo Mestre.
      // A amostra privilegia a margem, onde ficam visíveis sem ocupar o lago todo.
      if (waterCells.length > 0) {
        const isWaterAt = (x: number, z: number) => {
          const tile=state.tiles?.[tileKey(x,z)];
          return tile?.terrain === 'water' && tile.prop !== 'bridge';
        };
        const shoreline = waterCells.filter((cell) =>
          [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !isWaterAt(cell.x + dx, cell.z + dz))
        );
        const pool = shoreline.length > 0 ? shoreline : waterCells;
        const fishCount = Math.min(12, Math.max(1, Math.ceil(waterCells.length / 4)));
        for (let i = 0; i < fishCount; i += 1) {
          const cell = pool[Math.floor(((i + 0.5) * pool.length) / fishCount) % pool.length];
          const model = createFish(i);
          model.group.scale.setScalar(1.02 + (i % 4) * 0.12);
          waterLifeGroup.add(model.group);
          ambientFish.push({ ...model, route: swimRoute(cell.x,cell.z,i,isWaterAt) });
        }
      }

      hunt.reset(state.activeSceneId || 'scene-default',ambientBirds,ambientFish);

      // ✨ Vagalumes noturnos delicados com núcleo dourado nítido e pulso suave
      let fSeed = 1;
      for (const anchor of treeAnchors) {
        if (ambientFireflies.length >= 16) break;
        fSeed += 1;
        const r1 = (Math.sin(fSeed * 91.7 + anchor.x * 43.3) * 29183.51) % 1;
        const f1 = r1 < 0 ? r1 + 1 : r1;
        const r2 = (Math.sin(fSeed * 173.1 + anchor.z * 61.9) * 18421.37) % 1;
        const f2 = r2 < 0 ? r2 + 1 : r2;
        const mat = fireflyBaseMat.clone();
        mat.color.setHex(fSeed % 3 === 0 ? 0xffe47a : 0xdcff72);
        const sprite = new THREE.Sprite(mat);
        const baseScale = 0.10 + f1 * 0.08;
        sprite.scale.setScalar(baseScale);
        nightFirefliesGroup.add(sprite);
        ambientFireflies.push({
          sprite,
          mat,
          cx: anchor.x + (f1 - 0.5) * 2.2,
          cy: anchor.y - 0.15 + f2 * 0.95,
          cz: anchor.z + (f2 - 0.5) * 2.2,
          rx: 0.55 + f1 * 0.95,
          rz: 0.55 + f2 * 0.95,
          speed: 0.30 + f1 * 0.32,
          phase: fSeed * 1.7,
          blinkSpeed: 1.3 + f2 * 1.4,
          baseScale,
        });
      }
    };
    const collisionOverlayRoot = new THREE.Group();
    const collisionOverlayGeometry = new THREE.BoxGeometry(0.84, 0.14, 0.84);
    const collisionOverlayMaterial = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const minisRoot = new THREE.Group();
    const activityToolsRoot = new THREE.Group();
    const activityToolEntries = new Map<string, ReturnType<typeof createGatheringVisual>>();
    const activityCrackMat = new THREE.MeshBasicMaterial({ color: 0x251c16, side: THREE.DoubleSide });
    const rockDebris = createRockDebris();
    activityToolsRoot.add(rockDebris.group);
    let cameraActivityId: string | undefined;

    const annotationsRoot = new THREE.Group();
    const attackEffectsRoot = new THREE.Group();
    const archery = createArcheryVisual(attackEffectsRoot);
    const magic = createSpellVisual(attackEffectsRoot);
    const bow = new BowInput();
    const gameHud = new GameHud(mode => propsRef.current.onGameHudChange?.(mode));
    const bowDirection = new THREE.Vector3();
    let combatShot: { id: string; weapon: string; effect: AttackEffectEvent; release: number; fired: boolean } | undefined;
    const attackAimGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 1),
    ]);
    const attackAimMat = new THREE.LineBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.9,
    });
    const attackAimLine = new THREE.Line(attackAimGeo, attackAimMat);
    attackAimLine.visible = false;
    attackEffectsRoot.add(attackAimLine);

    // Retângulo 3D de área de seleção preso à grade do mapa
    const selectionAreaGroup = new THREE.Group();
    selectionAreaGroup.visible = false;
    const selectionAreaFillGeo = new THREE.PlaneGeometry(1, 1);
    selectionAreaFillGeo.rotateX(-Math.PI / 2);
    const selectionAreaFillMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const selectionAreaFill = new THREE.Mesh(selectionAreaFillGeo, selectionAreaFillMat);
    selectionAreaFill.renderOrder = 4;
    const selectionAreaBorderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.08, 1));
    const selectionAreaBorderMat = new THREE.LineBasicMaterial({ color: 0x34d399 });
    const selectionAreaBorder = new THREE.LineSegments(
      selectionAreaBorderGeo,
      selectionAreaBorderMat
    );
    selectionAreaBorder.renderOrder = 5;
    selectionAreaGroup.add(selectionAreaFill, selectionAreaBorder);
    attackEffectsRoot.add(selectionAreaGroup);

    const updateSelectionArea3D = (
      start: { x: number; z: number },
      end: { x: number; z: number }
    ) => {
      const minX = Math.min(start.x, end.x);
      const maxX = Math.max(start.x, end.x);
      const minZ = Math.min(start.z, end.z);
      const maxZ = Math.max(start.z, end.z);
      const w = maxX - minX + 1;
      const d = maxZ - minZ + 1;
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const surfY = getSurfaceYForCoord(propsRef.current.roomState, Math.round(cx), Math.round(cz));
      selectionAreaGroup.position.set(cx, surfY + 0.08, cz);
      selectionAreaFill.scale.set(w, 1, d);
      selectionAreaBorder.scale.set(w, 1, d);
      selectionAreaGroup.visible = true;
    };
    const activeAttacks: Array<{
      group: THREE.Group;
      start: THREE.Vector3;
      end: THREE.Vector3;
      beamMat: THREE.MeshBasicMaterial;
      orb: THREE.Mesh;
      orbMat: THREE.MeshBasicMaterial;
      fireball: THREE.Mesh;
      fireballMat: THREE.MeshBasicMaterial;
      ring: THREE.Mesh;
      ringMat: THREE.MeshBasicMaterial;
      light: THREE.PointLight;
      sparks: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; mat: THREE.MeshBasicMaterial }>;
      age: number;
      duration: number;
      disposables: Array<{ dispose: () => void }>;
    }> = [];
    const raycastFloorPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(initialCols, initialRows),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    raycastFloorPlane.rotation.x = -Math.PI / 2;
    raycastFloorPlane.position.set((initialCols - 1) / 2, 0, (initialRows - 1) / 2);
    scene.add(tilesRoot, collisionOverlayRoot, minisRoot, activityToolsRoot, annotationsRoot, attackEffectsRoot, raycastFloorPlane);

    // Barreira invisível reativa no limite do tabuleiro (Modo Game):
    // fica 100% invisível à distância e revela um campo de energia hexagonal
    // com onda de impacto quando o jogador se aproxima ou encosta na borda.
    const BOUNDARY_WALL_HEIGHT = 12.0;
    const boundaryWallsGroup = new THREE.Group();
    boundaryWallsGroup.visible = false;
    const boundaryWallGeo = new THREE.PlaneGeometry(1, 1);
    const boundaryWallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uPlayerPos: { value: new THREE.Vector3() },
        uTime: { value: 0 },
        uNearDist: { value: 10 },
        uTouchBoost: { value: 0 },
      },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
          #include <logdepthbuf_vertex>
        }
      `,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uPlayerPos;
        uniform float uTime;
        uniform float uNearDist;
        uniform float uTouchBoost;
        varying vec3 vWorldPos;

        float hexDist(vec2 p) {
          p = abs(p);
          float c = dot(p, normalize(vec2(1.0, 1.7320508)));
          return max(c, p.x);
        }

        float hexEdge(vec2 uv) {
          vec2 r = vec2(1.0, 1.7320508);
          vec2 h = r * 0.5;
          vec2 a = mod(uv, r) - h;
          vec2 b = mod(uv - h, r) - h;
          vec2 gv = dot(a, a) < dot(b, b) ? a : b;
          return 0.5 - hexDist(gv);
        }

        void main() {
          vec3 delta = vWorldPos - uPlayerPos;
          float dist3D = length(vec3(delta.x, delta.y * 0.8, delta.z));
          float radius = mix(3.1, 4.2, uTouchBoost);
          float radialFade = 1.0 - smoothstep(0.35, radius, dist3D);
          if (radialFade <= 0.001) discard;

          float groundFade = smoothstep(-1.35, -0.25, delta.y);
          float topFade = 1.0 - smoothstep(1.6, 3.4, delta.y);
          float proxStrength = 1.0 - smoothstep(0.55, 4.0, uNearDist);

          float wallU = vWorldPos.x + vWorldPos.z;
          float edge = hexEdge(vec2(wallU, vWorldPos.y) * 2.1);
          float hexLine = smoothstep(0.095, 0.015, edge);
          float scan = 0.85 + 0.15 * sin(vWorldPos.y * 5.0 - uTime * 3.6);
          float ripple = smoothstep(0.45, 1.0, sin(dist3D * 9.0 - uTime * 9.0))
            * uTouchBoost
            * exp(-dist3D * 0.45);

          float veil = (0.22 + hexLine * 0.78 + ripple * 0.9) * scan;
          float alpha = clamp(
            veil * radialFade * groundFade * topFade * (0.38 + 0.62 * proxStrength + 0.45 * uTouchBoost),
            0.0,
            0.88
          );
          if (alpha <= 0.006) discard;

          // Paleta 100% azul (campo azul profundo, linhas azul-elétrico e ondas azul-claro ao encostar)
          vec3 fieldCol = vec3(0.05, 0.28, 0.78);
          vec3 lineCol = vec3(0.24, 0.68, 1.0);
          vec3 touchCol = vec3(0.56, 0.88, 1.0);
          vec3 col = mix(fieldCol, lineCol, clamp(hexLine * 0.88, 0.0, 1.0));
          col = mix(col, touchCol, clamp(uTouchBoost * 0.55 + ripple * 0.85, 0.0, 1.0));

          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const makeBoundaryWall = () => {
      const mesh = new THREE.Mesh(boundaryWallGeo, boundaryWallMat);
      mesh.renderOrder = 12;
      mesh.frustumCulled = false;
      mesh.raycast = () => {};
      boundaryWallsGroup.add(mesh);
      return mesh;
    };
    const boundaryWallNorth = makeBoundaryWall();
    const boundaryWallSouth = makeBoundaryWall();
    const boundaryWallWest = makeBoundaryWall();
    const boundaryWallEast = makeBoundaryWall();
    const syncBoundaryWalls = (cols: number, rows: number) => {
      const cx = (cols - 1) / 2;
      const cz = (rows - 1) / 2;
      const yMid = 3.5;
      boundaryWallNorth.position.set(cx, yMid, -0.5);
      boundaryWallNorth.rotation.set(0, 0, 0);
      boundaryWallNorth.scale.set(cols, BOUNDARY_WALL_HEIGHT, 1);

      boundaryWallSouth.position.set(cx, yMid, rows - 0.5);
      boundaryWallSouth.rotation.set(0, Math.PI, 0);
      boundaryWallSouth.scale.set(cols, BOUNDARY_WALL_HEIGHT, 1);

      boundaryWallWest.position.set(-0.5, yMid, cz);
      boundaryWallWest.rotation.set(0, Math.PI / 2, 0);
      boundaryWallWest.scale.set(rows, BOUNDARY_WALL_HEIGHT, 1);

      boundaryWallEast.position.set(cols - 0.5, yMid, cz);
      boundaryWallEast.rotation.set(0, -Math.PI / 2, 0);
      boundaryWallEast.scale.set(rows, BOUNDARY_WALL_HEIGHT, 1);
    };
    syncBoundaryWalls(initialCols, initialRows);
    scene.add(boundaryWallsGroup);
    let boundaryTouchBoost = 0;

    let boardCols = initialCols;
    let boardRows = initialRows;
    const syncBoardBounds = (cols: number, rows: number) => {
      const safeCols = Math.max(1, Math.floor(cols));
      const safeRows = Math.max(1, Math.floor(rows));
      const centerShiftX = (safeCols - boardCols) / 2;
      const centerShiftZ = (safeRows - boardRows) / 2;
      camera.position.x += centerShiftX;
      camera.position.z += centerShiftZ;
      controls.target.x += centerShiftX;
      controls.target.z += centerShiftZ;
      keyLight.position.x += centerShiftX;
      keyLight.position.z += centerShiftZ;
      keyLight.target.position.x += centerShiftX;
      keyLight.target.position.z += centerShiftZ;
      keyLight.target.updateMatrixWorld();
      markShadowsDirty();
      boardCols = safeCols;
      boardRows = safeRows;
      controls.maxDistance = Math.max(36, Math.max(safeCols, safeRows) * 1.8);
      syncTableFrame(safeCols, safeRows);
      syncBoundaryWalls(safeCols, safeRows);
      gridHelper.geometry.dispose();
      gridHelper.geometry = createBoardGridGeometry(safeCols, safeRows);
      gridHelper.position.set((safeCols - 1) / 2, 0.015, (safeRows - 1) / 2);
      raycastFloorPlane.geometry.dispose();
      raycastFloorPlane.geometry = new THREE.PlaneGeometry(safeCols, safeRows);
      raycastFloorPlane.position.set((safeCols - 1) / 2, 0, (safeRows - 1) / 2);
    };

    // Cursor de Seleção do Grid Estilo Yu-Gi-Oh! Forbidden Memories
    const hoverCursor = createYugiohCornerFrame(1.0, 0xfbbf24);
    hoverCursor.visible = false;
    scene.add(hoverCursor);

    const pathLineGeo = new THREE.BufferGeometry();
    const pathLineMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 0.24,
      gapSize: 0.14,
      transparent: true,
      opacity: 0.9,
    });
    const pathLine = new THREE.Line(pathLineGeo, pathLineMat);
    pathLine.visible = false;
    scene.add(pathLine);

    // ========================================================================
    // 🌟 Feixe de Luz 3D & Holofote do Turno da Iniciativa
    // ========================================================================
    const turnHighlightGroup = new THREE.Group();
    turnHighlightGroup.visible = false;

    // Holofote Direcional de Cima para Baixo
    const turnSpotLight = new THREE.SpotLight(0xfff3a1, 5.5, 14, Math.PI / 6.5, 0.45, 1.2);
    turnSpotLight.castShadow = !isSoftwareGl;
    turnSpotLight.position.set(0, 3.8, 0);
    const turnLightTarget = new THREE.Object3D();
    turnSpotLight.target = turnLightTarget;
    // Sem holofote: a vez aparece só pelo anel no chão e pela etiqueta.

    // Luz de preenchimento suave ao redor da miniatura
    const turnPointLight = new THREE.PointLight(0xfbbf24, 2.2, 5, 1.5);
    turnPointLight.position.set(0, 1.1, 0);


    // Feixe volumétrico de luz translúcido descendo do céu
    const beamGeo = new THREE.CylinderGeometry(0.22, 0.85, 3.8, 32, 1, true);
    beamGeo.translate(0, 1.9, 0); // Base no chão (y = 0) até o topo (y = 3.8)
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffea75,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const turnBeamMesh = new THREE.Mesh(beamGeo, beamMat);


    // Anel / Halo no chão pulsante e giratório
    const turnHaloGeo = new THREE.RingGeometry(0.55, 0.72, 32);
    turnHaloGeo.rotateX(-Math.PI / 2);
    const turnHaloMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const turnHaloMesh = new THREE.Mesh(turnHaloGeo, turnHaloMat);
    turnHaloMesh.position.y = 0.02;
    turnHighlightGroup.add(turnHaloMesh);

    // Anel interno giratório secundário
    const turnInnerHaloGeo = new THREE.RingGeometry(0.35, 0.45, 24);
    turnInnerHaloGeo.rotateX(-Math.PI / 2);
    const turnInnerHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const turnInnerHaloMesh = new THREE.Mesh(turnInnerHaloGeo, turnInnerHaloMat);
    turnInnerHaloMesh.position.y = 0.022;
    turnHighlightGroup.add(turnInnerHaloMesh);

    // Marcador flutuante em forma de diamante / gema sobre a cabeça da miniatura
    const gemGeo = new THREE.OctahedronGeometry(0.18, 0);
    const gemMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.8,
    });
    const turnGemMesh = new THREE.Mesh(gemGeo, gemMat);

    // Etiqueta simples "Vez de X" acima do personagem da vez.
    const turnLabelCanvas = document.createElement('canvas');
    turnLabelCanvas.width = 512;
    turnLabelCanvas.height = 96;
    const turnLabelTex = new THREE.CanvasTexture(turnLabelCanvas);
    turnLabelTex.colorSpace = THREE.SRGBColorSpace;
    const turnLabelMat = new THREE.SpriteMaterial({ map: turnLabelTex, transparent: true, depthTest: false });
    const turnLabelSprite = new THREE.Sprite(turnLabelMat);
    turnLabelSprite.renderOrder = 999;
    turnLabelSprite.scale.set(1.0, 0.19, 1);
    turnLabelSprite.visible = false;
    turnHighlightGroup.add(turnLabelSprite);
    let turnLabelText = '';
    const drawTurnLabel = (text: string) => {
      if (text === turnLabelText) return;
      turnLabelText = text;
      const ctx = turnLabelCanvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, turnLabelCanvas.width, turnLabelCanvas.height);
      ctx.font = 'bold 40px Georgia, "Times New Roman", serif';
      const w = Math.min(500, ctx.measureText(text).width + 44);
      const x = (turnLabelCanvas.width - w) / 2;
      ctx.fillStyle = 'rgba(12, 14, 20, 0.82)';
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(x, 14, w, 68, 34);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, turnLabelCanvas.width / 2, 49, 470);
      turnLabelTex.needsUpdate = true;
    };

    scene.add(turnHighlightGroup);

    // ========================================================================
    // 🧭 Limite de Caminhada 3D no Turno de Combate (Borda Dourada no Chão)
    // ========================================================================
    const turnMoveBoundGroup = new THREE.Group();
    turnMoveBoundGroup.visible = false;
    const TURN_MOVE_SEGMENTS = 64;
    const turnMoveLinePositions = new Float32Array(TURN_MOVE_SEGMENTS * 3);
    const turnMoveLineGeo = new THREE.BufferGeometry();
    turnMoveLineGeo.setAttribute('position', new THREE.BufferAttribute(turnMoveLinePositions, 3));
    const turnMoveLineMat = new THREE.LineBasicMaterial({
      color: 0xf3d487,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const turnMoveLineLoop = new THREE.LineLoop(turnMoveLineGeo, turnMoveLineMat);
    turnMoveLineLoop.renderOrder = 18;
    turnMoveBoundGroup.add(turnMoveLineLoop);

    const turnMoveFillGeo = new THREE.PlaneGeometry(1, 1);
    turnMoveFillGeo.rotateX(-Math.PI / 2);
    const turnMoveFillMat = new THREE.MeshBasicMaterial({
      color: 0xe7c678,
      transparent: true,
      opacity: 0.065,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const turnMoveFillMesh = new THREE.Mesh(turnMoveFillGeo, turnMoveFillMat);
    turnMoveFillMesh.renderOrder = 16;
    turnMoveBoundGroup.add(turnMoveFillMesh);

    const turnOriginRingGeo = new THREE.RingGeometry(0.24, 0.34, 24);
    turnOriginRingGeo.rotateX(-Math.PI / 2);
    const turnOriginRingMat = new THREE.MeshBasicMaterial({
      color: 0xf5dfa6,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const turnOriginRingMesh = new THREE.Mesh(turnOriginRingGeo, turnOriginRingMat);
    turnOriginRingMesh.renderOrder = 17;
    turnMoveBoundGroup.add(turnOriginRingMesh);
    scene.add(turnMoveBoundGroup);
    let lastTurnMoveBoundKey = '';

    // ========================================================================
    // 🎙️ Aura Sonora de Fala em Tempo Real (quando jogador/mestre fala pelo personagem)
    // ========================================================================
    const voiceAuraGroup = new THREE.Group();
    voiceAuraGroup.visible = false;

    // Anel externo de onda sonora expansiva
    const voiceRingGeo = new THREE.RingGeometry(0.48, 0.62, 32);
    voiceRingGeo.rotateX(-Math.PI / 2);
    const voiceRingMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const voiceRingMesh = new THREE.Mesh(voiceRingGeo, voiceRingMat);
    voiceRingMesh.position.y = 0.05;
    voiceAuraGroup.add(voiceRingMesh);

    // Segundo anel pulsante menor (eco)
    const voiceEcoGeo = new THREE.RingGeometry(0.32, 0.44, 32);
    voiceEcoGeo.rotateX(-Math.PI / 2);
    const voiceEcoMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const voiceEcoMesh = new THREE.Mesh(voiceEcoGeo, voiceEcoMat);
    voiceEcoMesh.position.y = 0.07;
    voiceAuraGroup.add(voiceEcoMesh);

    // Luz esmeralda suave ao redor do personagem enquanto fala
    const voiceLight = new THREE.PointLight(0x34d399, 2.5, 4.5, 1.8);
    voiceLight.position.set(0, 0.8, 0);
    voiceAuraGroup.add(voiceLight);

    scene.add(voiceAuraGroup);

    // 3D Distance Measurement Rulers (Local + Remote Participants)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const localRulerVisual = createRulerVisual('#22d3ee', maxAniso, true);
    scene.add(localRulerVisual.group);
    const remoteRulersRoot = new THREE.Group();
    scene.add(remoteRulersRoot);
    const remoteRulerVisuals = new Map<string, RulerVisualHandle>();

    // Physical 3D Dice Root & Simulation Entries
    const diceRoot = new THREE.Group();
    scene.add(diceRoot);
    interface ActiveDieEntry {
      id: string;
      visual: DieVisualInstance;
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      spinSpeed: number;
      spinAxis: THREE.Vector3;
      bounces: number;
      settled: boolean;
      age: number;
      maxAge: number;
    }
    const activeDice: ActiveDieEntry[] = [];
    const seenRollIds = new Set<string>();
    let lastDiceRoomId = '';

    // Shared Tile Geometries & Materials (Beveled TaleSpire Slabs + Textured Cliffs)
    const unitBoxGeo = new THREE.BoxGeometry(0.97, 1, 0.97);
    const topCapGeo = createBeveledTileCapGeometry(0.99, BASE_THICKNESS, 0.99, 0.02);
    const terrainMaterials: Record<TerrainKind, THREE.MeshStandardMaterial> = {
      void: new THREE.MeshStandardMaterial({ visible: false }),
      stone: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xffffff),
        map: textures.stoneMap,
        normalMap: textures.stoneNormal,
        normalScale: new THREE.Vector2(.56, .56),
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.3,
      }),
      cobble: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xffffff),
        map: textures.cobbleMap,
        normalMap: textures.cobbleNormal,
        normalScale: new THREE.Vector2(.63, .63),
        roughness: 0.88,
        metalness: 0.04,
        envMapIntensity: 0.3,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xffffff),
        map: textures.woodMap,
        normalMap: textures.woodNormal,
        normalScale: new THREE.Vector2(.35, .35),
        roughness: 0.78,
        metalness: 0.04,
        envMapIntensity: 0.32,
      }),
      grass: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xe4ebd8),
        map: textures.grassMap,
        normalMap: textures.grassNormal,
        normalScale: new THREE.Vector2(.25, .25),
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.24,
      }),
      water: new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x52e0f5),
        map: textures.waterMap,
        bumpMap: textures.waterBump,
        bumpScale: 0.028,
        roughness: 0.12,
        metalness: 0.12,
        clearcoat: 0.95,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      lava: new THREE.MeshStandardMaterial({
        map: textures.lavaMap,
        normalMap: textures.lavaNormal,
        normalScale: new THREE.Vector2(1.15, 1.15),
        emissive: new THREE.Color(0xffffff),
        emissiveMap: textures.lavaEmissiveMap,
        emissiveIntensity: 1.65,
        roughness: 0.78,
        metalness: 0.06,
        envMapIntensity: 0.25,
      }),
      snow: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xf4f8ff),
        map: textures.snowMap,
        normalMap: textures.snowNormal,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughness: 0.76,
        metalness: 0.04,
        envMapIntensity: 0.32,
      }),
      sand: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xfff4e0),
        map: textures.sandMap,
        normalMap: textures.sandNormal,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughness: 0.92,
        metalness: 0.02,
        envMapIntensity: 0.26,
      }),
    };
    // Modo Game: chão contínuo, sem as linhas do tabuleiro. Placas inteiras
    // (sem chanfro nem vão) e textura pela posição no mundo, então o desenho
    // continua de uma casa para a outra em vez de recomeçar em cada uma.
    const flatCapGeo = new THREE.BoxGeometry(1, BASE_THICKNESS, 1);
    const terrainMask = createTerrainMask();
    const gameTerrainMaterials = Object.fromEntries(
      Object.entries(terrainMaterials).map(([kind, mat]) =>
        [kind, worldTerrain(mat, kind as TerrainKind, terrainMask, textures.grassMap)])
    ) as Record<TerrainKind, THREE.MeshStandardMaterial>;

    // ⛰️ Rampas suaves em degraus de terreno natural (grama, areia, neve) para evitar visual quadrado estilo Minecraft
    const terrainSlopesRoot = new THREE.Group();
    tilesRoot.add(terrainSlopesRoot);
    const rebuildTerrainSlopes = (state: RoomState) => {
      terrainSlopesRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      terrainSlopesRoot.clear();

      const buckets: Record<'grass' | 'sand' | 'snow', number[]> = {
        grass: [],
        sand: [],
        snow: [],
      };
      const pushTri = (
        arr: number[],
        ax: number, ay: number, az: number,
        bx: number, by: number, bz: number,
        cx: number, cy: number, cz: number
      ) => {
        arr.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      };
      const pushQuad = (
        arr: number[],
        ax: number, ay: number, az: number,
        bx: number, by: number, bz: number,
        cx: number, cy: number, cz: number,
        dx: number, dy: number, dz: number
      ) => {
        pushTri(arr, ax, ay, az, bx, by, bz, cx, cy, cz);
        pushTri(arr, ax, ay, az, cx, cy, cz, dx, dy, dz);
      };

      const h = 0.501;
      const landRun = 0.78;
      const waterRun = 0.88;
      for (const cell of Object.values(state.tiles || {})) {
        if (cell.terrain !== 'grass' && cell.terrain !== 'sand' && cell.terrain !== 'snow') continue;
        const arr = buckets[cell.terrain];
        const yTop = cell.elevation * ELEVATION_STEP + BASE_THICKNESS;
        const getLowerSlope = (nx: number, nz: number): { y: number; run: number } | null => {
          const nc = state.tiles?.[tileKey(nx, nz)];
          if (!nc || nc.terrain === 'void') return null;
          // Praia / margem inclinada suave descendo da areia/grama para dentro da água (mesmo na elevação 0!)
          if (nc.terrain === 'water' && nc.elevation <= cell.elevation && cell.elevation - nc.elevation <= 1) {
            return { y: nc.elevation * ELEVATION_STEP - 0.56, run: waterRun };
          }
          // Colina suave em degraus de 1 nível de elevação entre terrenos
          if (cell.elevation > 0 && nc.elevation === cell.elevation - 1) {
            return { y: nc.elevation * ELEVATION_STEP + BASE_THICKNESS, run: landRun };
          }
          return null;
        };

        const sE = getLowerSlope(cell.x + 1, cell.z);
        const sW = getLowerSlope(cell.x - 1, cell.z);
        const sS = getLowerSlope(cell.x, cell.z + 1);
        const sN = getLowerSlope(cell.x, cell.z - 1);

        // Lado Leste (+X)
        if (sE) {
          pushQuad(
            arr,
            cell.x + h, yTop, cell.z - h,
            cell.x + h, yTop, cell.z + h,
            cell.x + h + sE.run, sE.y, cell.z + h,
            cell.x + h + sE.run, sE.y, cell.z - h
          );
        }
        // Lado Oeste (-X)
        if (sW) {
          pushQuad(
            arr,
            cell.x - h, yTop, cell.z + h,
            cell.x - h, yTop, cell.z - h,
            cell.x - h - sW.run, sW.y, cell.z - h,
            cell.x - h - sW.run, sW.y, cell.z + h
          );
        }
        // Lado Sul (+Z)
        if (sS) {
          pushQuad(
            arr,
            cell.x + h, yTop, cell.z + h,
            cell.x - h, yTop, cell.z + h,
            cell.x - h, sS.y, cell.z + h + sS.run,
            cell.x + h, sS.y, cell.z + h + sS.run
          );
        }
        // Lado Norte (-Z)
        if (sN) {
          pushQuad(
            arr,
            cell.x - h, yTop, cell.z - h,
            cell.x + h, yTop, cell.z - h,
            cell.x + h, sN.y, cell.z - h - sN.run,
            cell.x - h, sN.y, cell.z - h - sN.run
          );
        }

        // Cantos externos arredondados (liga as 2 rampas adjacentes formando colina/praia suave)
        if (sE && sS) {
          const yc = Math.min(sE.y, sS.y);
          pushTri(arr, cell.x + h, yTop, cell.z + h, cell.x + h, yc, cell.z + h + sS.run, cell.x + h + sE.run, yc, cell.z + h);
        }
        if (sS && sW) {
          const yc = Math.min(sS.y, sW.y);
          pushTri(arr, cell.x - h, yTop, cell.z + h, cell.x - h - sW.run, yc, cell.z + h, cell.x - h, yc, cell.z + h + sS.run);
        }
        if (sW && sN) {
          const yc = Math.min(sW.y, sN.y);
          pushTri(arr, cell.x - h, yTop, cell.z - h, cell.x - h, yc, cell.z - h - sN.run, cell.x - h - sW.run, yc, cell.z - h);
        }
        if (sN && sE) {
          const yc = Math.min(sN.y, sE.y);
          pushTri(arr, cell.x + h, yTop, cell.z - h, cell.x + h + sE.run, yc, cell.z - h, cell.x + h, yc, cell.z - h - sN.run);
        }
      }

      (['grass', 'sand', 'snow'] as const).forEach((tk) => {
        const verts = buckets[tk];
        if (verts.length === 0) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        // O material calcula o UV pela posição no mundo.
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((verts.length / 3) * 2), 2));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, gameTerrainMaterials[tk]);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        terrainSlopesRoot.add(mesh);
      });
    };

    // Decoração além da área jogável, independente das colisões do tabuleiro.
    const outerWorldGroup = new THREE.Group();
    outerWorldGroup.visible = false;
    scene.add(outerWorldGroup);

    const groveGeos = [buildGroveTree(false), buildGroveTree(true), buildRidgePine()];
    const groveMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const bluffMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.96 });
    groveMat.onBeforeCompile = shader => {
      shader.uniforms.uTime = grassUniforms.uTime;
      shader.uniforms.uLeafPattern = { value: textures.grassMap };
      shader.vertexShader = 'uniform float uTime; varying vec3 treePoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        treePoint = position;
        float gust = sin(uTime * 1.36 + instanceMatrix[3].x * 0.66 + instanceMatrix[3].z);
        transformed.x += gust * position.y * position.y * 0.004;
        transformed.z += sin(uTime * 1.9 + position.x * 2.) * position.y * 0.006;`
      );
      shader.fragmentShader = 'uniform sampler2D uLeafPattern; varying vec3 treePoint;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 canopyUv = treePoint.xy + vec2(treePoint.z * 0.79, treePoint.z * 0.26);
        float fleck = texture2D(uLeafPattern, canopyUv * 0.48).g;
        diffuseColor.rgb *= clamp(0.69 + fleck * 1.32, 0.7, 1.55);`);
    };
    bluffMat.onBeforeCompile = shader => {
      shader.uniforms.uStone = { value: textures.cliffMap };
      shader.vertexShader = 'varying vec3 bluffPoint;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n bluffPoint = position;'
      );
      shader.fragmentShader = 'uniform sampler2D uStone; varying vec3 bluffPoint;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec3 face = abs(normalize(cross(dFdx(bluffPoint), dFdy(bluffPoint))));
        vec2 stoneUv = vec2(mix(bluffPoint.x, bluffPoint.z, step(face.z, face.x)), bluffPoint.y);
        float strata = texture2D(uStone, stoneUv * vec2(0.096, 0.17)).r;
        diffuseColor.rgb *= mix(0.69 + strata * 1.55, 1.0, smoothstep(0.4, 0.9, face.y));`);
    };
    applySkylight(bluffMat, .07);
    const rootShadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const rootShadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap, opacity: 0.61, transparent: true, depthWrite: false,
    });
    const outerMaterials = new Set<THREE.Material>();
    const clearOuterWorld = () => {
      outerWorldGroup.traverse((obj) => {
        if (obj instanceof THREE.InstancedMesh) obj.dispose();
        if (obj instanceof THREE.Mesh && obj.userData.__disposeOuterGeo) obj.geometry.dispose();
      });
      outerWorldGroup.clear();
      outerMaterials.forEach(mat => mat.dispose());
      outerMaterials.clear();
    };

    const buildStylizedMountainGeo = (): THREE.BufferGeometry => {
      const segU = 32;
      const segV = 18;
      const geo = new THREE.PlaneGeometry(2.0, 2.0, segU, segV);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.getAttribute('position');
      const normHeight = new Float32Array(pos.count);

      // Multi-pico orgânico de cordilheira (cadeia alongada com cume principal + 2 ombros naturais)
      const peakHeight = (x: number, z: number): number => {
        const edgeDist = Math.max(Math.abs(x), Math.abs(z));
        const borderMask = Math.max(0, 1 - Math.pow(Math.min(1, edgeDist), 2.2));
        if (borderMask <= 0) return 0;

        // Cume principal assimétrico + 2 picos secundários formando uma crista de cordilheira real
        const d1 = Math.hypot((x - 0.05) * 1.15, (z + 0.04) * 1.65);
        const d2 = Math.hypot((x + 0.42) * 1.35, (z - 0.12) * 1.75);
        const d3 = Math.hypot((x - 0.44) * 1.4, (z + 0.14) * 1.8);
        const p1 = Math.pow(Math.max(0, 1 - d1 * 1.05), 1.55);
        const p2 = Math.pow(Math.max(0, 1 - d2 * 1.15), 1.6) * 0.72;
        const p3 = Math.pow(Math.max(0, 1 - d3 * 1.2), 1.6) * 0.64;

        // Dobras e sulcos geológicos suaves (ridged noise orgânico)
        const f1 = 1 - Math.abs(Math.sin(x * 3.8 + z * 2.3 + 0.6));
        const f2 = 1 - Math.abs(Math.cos(x * 6.4 - z * 5.1 - 0.4));
        const f3 = Math.sin(x * 9.5 + z * 8.2) * 0.5 + 0.5;
        const ridgeDetail = (f1 * 0.14 + f2 * 0.07 + f3 * 0.03) * Math.max(p1, p2, p3);

        const combined = Math.min(1.0, (Math.max(p1, p2, p3) + ridgeDetail) * borderMask);
        return combined;
      };

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const base = peakHeight(x, z);
        const crags = Math.abs(Math.sin(x * 19 + z * 8) * Math.cos(z * 13 - x * 15));
        const h = base * (0.91 + crags * 0.25);
        pos.setY(i, h);
        normHeight[i] = h;
      }
      geo.setAttribute('aPeakH', new THREE.BufferAttribute(normHeight, 1));
      geo.computeVertexNormals();
      return geo;
    };

    const outerMountainGeo = buildStylizedMountainGeo();
    const outerMountainUniforms = {
      uCliffMap: { value: textures.cliffMap },
      uGrassMap: { value: textures.grassMap },
      uSnowMap: { value: textures.snowMap },
      uHazeColor: { value: new THREE.Color(0xc2e0f4) },
      uSunColor: { value: new THREE.Color(0xfffaf0) },
      uShadowColor: { value: new THREE.Color(0x88a8c6) },
      uSunDir: { value: new THREE.Vector3(0.48, 0.78, 0.40).normalize() },
      uSnowLevel: { value: 0.78 },
      uGrassTint: { value: new THREE.Color(0x82dc58) },
      uRockTint: { value: new THREE.Color(0xc2c7cc) },
    };
    const outerMountainMat = new THREE.ShaderMaterial({
      uniforms: outerMountainUniforms,
      vertexShader: `
        attribute float aPeakH;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vPeakH;
        void main() {
          vPeakH = aPeakH;
          vec4 localPos = vec4(position, 1.0);
          vec3 localNorm = normal;
          #ifdef USE_INSTANCING
            localPos = instanceMatrix * localPos;
            vec3 c0 = instanceMatrix[0].xyz;
            vec3 c1 = instanceMatrix[1].xyz;
            vec3 c2 = instanceMatrix[2].xyz;
            mat3 invTransInst = mat3(
              c0 / max(1e-5, dot(c0, c0)),
              c1 / max(1e-5, dot(c1, c1)),
              c2 / max(1e-5, dot(c2, c2))
            );
            localNorm = normalize(invTransInst * localNorm);
          #endif
          vec4 wp = modelMatrix * localPos;
          vWorldPos = wp.xyz;
          vWorldNorm = normalize(mat3(modelMatrix) * localNorm);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uCliffMap;
        uniform sampler2D uGrassMap;
        uniform sampler2D uSnowMap;
        uniform vec3 uHazeColor;
        uniform vec3 uSunColor;
        uniform vec3 uShadowColor;
        uniform vec3 uSunDir;
        uniform float uSnowLevel;
        uniform vec3 uGrassTint;
        uniform vec3 uRockTint;
        varying vec3 vWorldPos;
        varying vec3 vWorldNorm;
        varying float vPeakH;

        void main() {
          vec3 n = normalize(vWorldNorm);
          // Amostragem triplanar em coordenadas de mundo -> textura nítida de rocha e grama sem nenhum esticamento!
          vec3 blend = abs(n);
          blend = pow(blend, vec3(3.0));
          blend /= max(0.0001, blend.x + blend.y + blend.z);

          float rockScale = 0.20;
          vec3 rockX = texture2D(uCliffMap, vWorldPos.zy * rockScale).rgb;
          vec3 rockY = texture2D(uCliffMap, vWorldPos.xz * rockScale).rgb;
          vec3 rockZ = texture2D(uCliffMap, vWorldPos.xy * rockScale).rgb;
          vec3 rockTex = (rockX * blend.x + rockY * blend.y + rockZ * blend.z);
          // Mantém textura clara e viva em espaço linear
          rockTex = mix(vec3(0.45, 0.48, 0.50), rockTex * 1.45, 0.72) * uRockTint;

          float grassScale = 0.24;
          vec3 grassSample = texture2D(uGrassMap, vWorldPos.xz * grassScale).rgb;
          vec3 grassTex = mix(vec3(0.32, 0.56, 0.16), grassSample * 1.55, 0.68) * uGrassTint;

          vec3 snowSample = texture2D(uSnowMap, vWorldPos.xz * 0.18).rgb;
          vec3 snowTex = mix(vec3(0.86, 0.91, 0.96), snowSample * 1.15, 0.45);

          // Base e encostas mais suaves com grama viva; paredões íngremes com pedra clara texturizada
          float slopeGrass = smoothstep(0.48, 0.78, n.y);
          float lowGrass = 1.0 - smoothstep(0.18, 0.62, vPeakH);
          float grassMask = clamp(max(lowGrass * 0.95, slopeGrass * (1.0 - smoothstep(0.45, 0.76, vPeakH))), 0.0, 1.0);

          // Neve suave apenas nos cumes mais altos
          float snowMask = smoothstep(uSnowLevel - 0.09, uSnowLevel + 0.12, vPeakH + n.y * 0.12 + rockTex.r * 0.18)
            * smoothstep(10.0, 20.0, vWorldPos.y);

          vec3 albedo = mix(rockTex, grassTex, grassMask);
          albedo = mix(albedo, snowTex, snowMask);

          // Iluminação solar vibrante e arejada (sol claro + sombra azul-céu leve, nunca preto!)
          float ndl = dot(n, normalize(uSunDir)) * 0.5 + 0.5;
          float sunWrap = smoothstep(0.12, 0.84, ndl);
          vec3 lightCol = mix(uShadowColor, uSunColor, sunWrap) * 1.35;
          vec3 lit = albedo * lightCol;

          // Perspectiva aérea leve (bruma azulada de distância casando com o céu!)
          float camDist = length(vWorldPos - cameraPosition);
          float distHaze = smoothstep(17.0, 104.0, camDist) * 0.81;
          float valleyMist = (1.0 - smoothstep(0.0, 0.66, vPeakH)) * smoothstep(14.0, 61.0, camDist) * 0.46;
          float haze = clamp(distHaze + valleyMist, 0.0, 0.94);

          vec3 finalCol = mix(lit, uHazeColor, haze);
          gl_FragColor = vec4(finalCol, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    let lastOuterWorldSig = '';
    let outerWorldBuildGen = 0;
    const rebuildOuterWorld = (state: RoomState) => {
      const curCols = state.cols || boardCols;
      const curRows = state.rows || boardRows;
      // 1. Analisa objetos reais já presentes no cenário atual (árvores, pedras, arbustos, ruínas/casas)
      //    para replicar APENAS modelos e texturas que já estão na memória do cenário (zero peso extra!)
      const minisList = Object.values(state.miniatures || {});
      const countByUrl = (regex: RegExp) => {
        const counts = new Map<string, number>();
        for (const m of minisList) {
          // Replica SOMENTE objetos de cenário (nunca personagens, monstros ou itens pegáveis!)
          if (!m.isPropOnly || m.pickupItem || !m.remoteUrl || m.format !== 'glb') continue;
          const idStr = `${m.assetId || ''} ${m.remoteUrl} ${m.name || ''}`.toLowerCase();
          if (!regex.test(idStr)) continue;
          counts.set(m.remoteUrl, (counts.get(m.remoteUrl) || 0) + 1);
        }
        return Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([url]) => url);
      };

      const sceneTreeUrls = countByUrl(/(tree|pine|twisted_tree|dead_tree|arvore|árvore|pinheiro)/).slice(0, 2);
      const sceneBushUrls = countByUrl(/(bush|fern|shrub|arbusto|samambaia)/).slice(0, 1);
      const sceneRockUrls = countByUrl(/(rock|boulder|cliff|stone_pillar|rocha|pedra)/).slice(0, 1);
      const sceneLandmarkUrls = countByUrl(/(house|cottage|tower|windmill|arch|ruin|column|pillar|lighthouse|chalé|casa|torre|ruina)/).slice(0, 1);

      const sceneId = state.activeSceneId || state.presetName || '';
      const env = state.environment || 'starry';
      const border = (x: number, z: number) => {
        const tile = state.tiles?.[tileKey(x, z)];
        return `/${tile?.terrain || 'grass'}:${tile?.elevation || 0}`;
      };
      let borderSig = [sceneId, curCols, curRows, env, ...sceneTreeUrls, ...sceneBushUrls, ...sceneRockUrls, ...sceneLandmarkUrls].join('|');
      for (let x = 0; x < curCols; x++) borderSig += border(x, 0) + border(x, curRows - 1);
      for (let z = 0; z < curRows; z++) borderSig += border(0, z) + border(curCols - 1, z);
      if (borderSig === lastOuterWorldSig) return;
      lastOuterWorldSig = borderSig;
      outerWorldBuildGen += 1;
      const buildGen = outerWorldBuildGen;
      clearOuterWorld();
      if (env.startsWith('interior-')) return;

      const minX = -0.5;
      const maxX = curCols - 0.5;
      const minZ = -0.5;
      const maxZ = curRows - 0.5;
      const extDepth = 95;

      // Calcula exatamente o mesmo waterLevel usado por oceanSurfaceMesh/oceanBedMesh
      let minWaterSurf = Infinity;
      for (let gx = 0; gx < curCols; gx++) {
        for (let gz = 0; gz < curRows; gz++) {
          const cell = state.tiles?.[tileKey(gx, gz)];
          if (cell?.terrain === 'water') {
            const ws = getTileSurfaceY(cell) + 0.032;
            if (ws < minWaterSurf) minWaterSurf = ws;
          }
        }
      }
      const hasWater = Number.isFinite(minWaterSurf);
      const seaY = hasWater ? minWaterSurf : 0.092;

      const addQuad = (
        arr: number[],
        ax: number, ay: number, az: number,
        bx: number, by: number, bz: number,
        cx: number, cy: number, cz: number,
        dx: number, dy: number, dz: number
      ) => {
        arr.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
      };

      // 2. Continuidade fiel por borda:
      //    - onde o limite é ÁGUA -> continua água até o horizonte com vértices 100% coincidentes na emenda (zero sobreposição dupla!)
      //    - onde o limite é GRAMA/AREIA/NEVE/PEDRA -> continua o mesmo terreno na mesma altura + grama 3D!
      const oceanVerts: number[] = [];
      const outerGrassSpots: Array<{ x: number; y: number; z: number; sc: number; rot: number; tint: number }> = [];
      const landBuckets: Record<string, number[]> = {};
      const treeSpots: Array<{ x: number; y: number; z: number; sc: number; shade: number }> = [];
      const bushSpots: Array<{ x: number; y: number; z: number; sc: number; shade: number }> = [];
      const rockSpots: Array<{ x: number; y: number; z: number; sc: number; shade: number }> = [];
      const landmarkSpots: Array<{ x: number; y: number; z: number; sc: number; shade: number }> = [];

      // Faixas subdivididas de água externa: zero overlap + mesmos vértices (sub=2) da borda do tabuleiro
      // para o deslocamento de onda no vertex shader ser bit-a-bit idêntico nos dois lados da borda!
      const waterRings = [0, 0.5, 1.0, 2.0, 4.0, 8.0, 18.0, 42.0, extDepth];
      const pushWaterStrip = (
        arr: number[],
        edgeX: number,
        edgeZ: number,
        outDx: number,
        outDz: number,
        gx: number,
        gz: number,
        yWater: number
      ) => {
        const subAlong = 2;
        for (let r = 0; r < waterRings.length - 1; r++) {
          const d0 = waterRings[r];
          const d1 = waterRings[r + 1];
          for (let s = 0; s < subAlong; s++) {
            const t0 = -0.5 + s / subAlong;
            const t1 = -0.5 + (s + 1) / subAlong;
            if (outDx !== 0) {
              const x0 = edgeX + outDx * d0;
              const x1 = edgeX + outDx * d1;
              const z0 = gz + t0;
              const z1 = gz + t1;
              if (outDx > 0) {
                addQuad(arr, x0, yWater, z0, x0, yWater, z1, x1, yWater, z1, x1, yWater, z0);
              } else {
                addQuad(arr, x1, yWater, z0, x1, yWater, z1, x0, yWater, z1, x0, yWater, z0);
              }
            } else {
              const z0 = edgeZ + outDz * d0;
              const z1 = edgeZ + outDz * d1;
              const x0 = gx + t0;
              const x1 = gx + t1;
              if (outDz > 0) {
                addQuad(arr, x1, yWater, z0, x0, yWater, z0, x0, yWater, z1, x1, yWater, z1);
              } else {
                addQuad(arr, x0, yWater, z0, x1, yWater, z0, x1, yWater, z1, x0, yWater, z1);
              }
            }
          }
        }
      };

      const pushStrip = (
        arr: number[],
        edgeX: number,
        edgeZ: number,
        outDx: number,
        outDz: number,
        gx: number,
        gz: number,
        yNear: number,
        yFar: number,
        overlap = 0.008
      ) => {
        if (outDx !== 0) {
          const x0 = edgeX - outDx * overlap;
          const x1 = edgeX + outDx * extDepth;
          const z0 = gz - 0.5;
          const z1 = gz + 0.5;
          if (outDx > 0) {
            addQuad(arr, x0, yNear, z0, x0, yNear, z1, x1, yFar, z1, x1, yFar, z0);
          } else {
            addQuad(arr, x1, yFar, z0, x1, yFar, z1, x0, yNear, z1, x0, yNear, z0);
          }
        } else {
          const z0 = edgeZ - outDz * overlap;
          const z1 = edgeZ + outDz * extDepth;
          const x0 = gx - 0.5;
          const x1 = gx + 0.5;
          if (outDz > 0) {
            addQuad(arr, x1, yNear, z0, x0, yNear, z0, x0, yFar, z1, x1, yFar, z1);
          } else {
            addQuad(arr, x0, yNear, z0, x1, yNear, z0, x1, yFar, z1, x0, yFar, z1);
          }
        }
      };

      const ySkirtBot = seaY - 0.65;
      const pushVerticalWall = (
        arr: number[],
        ax: number, az: number,
        bx: number, bz: number,
        yTop: number, yBot: number
      ) => {
        // Dupla face (ambos sentidos) para garantir barranco fechado visto de qualquer ângulo da câmera
        addQuad(arr, ax, yTop, az, bx, yTop, bz, bx, yBot, bz, ax, yBot, az);
        addQuad(arr, bx, yTop, bz, ax, yTop, az, ax, yBot, az, bx, yBot, bz);
      };

      const processEdgeCell = (gx: number, gz: number, outDx: number, outDz: number) => {
        const cell = state.tiles?.[tileKey(gx, gz)];
        const terrain: TerrainKind = cell ? cell.terrain : 'grass';
        const edgeX = gx + outDx * 0.5;
        const edgeZ = gz + outDz * 0.5;

        // Sempre estende a superfície de água contínua por todo o perímetro externo quando há mar no mapa
        // (onde há terra externa acima, a terra cobre a água e impede qualquer pixel de fundo exposto sem água!)
        if (hasWater) {
          pushWaterStrip(oceanVerts, edgeX, edgeZ, outDx, outDz, gx, gz, seaY);
        }

        if (terrain === 'void' || terrain === 'water') return;

        // Borda de terra -> estende exatamente na mesma altura do chão jogável (sem degrau/fresta!)
        const outerTerrainKey: TerrainKind =
          terrain === 'sand' || terrain === 'snow' || terrain === 'stone' || terrain === 'cobble'
            ? terrain
            : 'grass';
        if (!landBuckets[outerTerrainKey]) landBuckets[outerTerrainKey] = [];
        const bucket = landBuckets[outerTerrainKey];

        const yEdge = (cell ? cell.elevation : 0) * ELEVATION_STEP + BASE_THICKNESS;
        const yFar = yEdge;
        pushStrip(bucket, edgeX, edgeZ, outDx, outDz, gx, gz, yEdge, yFar, 0.008);

        // Fecha o barranco/saia abaixo da folha de terra externa até o fundo do mar (ySkirtBot)
        // para que nunca exista vão aberto embaixo da grama externa quando vista de frente ou de lado na água!
        const getNeighborLandY = (nx: number, nz: number): number => {
          if (nx < 0 || nz < 0 || nx >= curCols || nz >= curRows) return ySkirtBot;
          const nc = state.tiles?.[tileKey(nx, nz)];
          const nt: TerrainKind = nc ? nc.terrain : 'grass';
          if (nt === 'water' || nt === 'void') return ySkirtBot;
          return (nc ? nc.elevation : 0) * ELEVATION_STEP + BASE_THICKNESS;
        };

        if (outDx !== 0) {
          const xNear = edgeX;
          const xFar = edgeX + outDx * extDepth;
          // Parede frontal encostada na borda do tabuleiro
          pushVerticalWall(bucket, xNear, gz - 0.5, xNear, gz + 0.5, yEdge, ySkirtBot);
          // Paredes laterais onde a terra externa encontra água ou degrau mais baixo
          if (getNeighborLandY(gx, gz - 1) < yEdge - 0.01) {
            pushVerticalWall(bucket, xNear, gz - 0.5, xFar, gz - 0.5, yEdge, ySkirtBot);
          }
          if (getNeighborLandY(gx, gz + 1) < yEdge - 0.01) {
            pushVerticalWall(bucket, xNear, gz + 0.5, xFar, gz + 0.5, yEdge, ySkirtBot);
          }
        } else {
          const zNear = edgeZ;
          const zFar = edgeZ + outDz * extDepth;
          pushVerticalWall(bucket, gx - 0.5, zNear, gx + 0.5, zNear, yEdge, ySkirtBot);
          if (getNeighborLandY(gx - 1, gz) < yEdge - 0.01) {
            pushVerticalWall(bucket, gx - 0.5, zNear, gx - 0.5, zFar, yEdge, ySkirtBot);
          }
          if (getNeighborLandY(gx + 1, gz) < yEdge - 0.01) {
            pushVerticalWall(bucket, gx + 0.5, zNear, gx + 0.5, zFar, yEdge, ySkirtBot);
          }
        }

        // Continua a grama 3D logo após a borda de grama (mescla perfeita sem corte seco!)
        if (outerTerrainKey === 'grass') {
          const gSeed = gx * 97.3 + gz * 191.7 + outDx * 23.1 + outDz * 37.9;
          for (let gr = 0; gr < 5; gr++) {
            for (let gs = 0; gs < 2; gs++) {
              const s1 = Math.sin(gSeed + gr * 31.7 + gs * 73.1) * 43758.5453;
              const f1 = s1 - Math.floor(s1);
              const s2 = Math.sin(gSeed * 1.4 + gr * 59.3 + gs * 19.7) * 24634.6345;
              const f2 = s2 - Math.floor(s2);
              const dOut = 0.14 + gr * 0.95 + f1 * 0.72;
              const sideOff = (gs - 0.5) * 0.52 + (f2 - 0.5) * 0.36;
              outerGrassSpots.push({
                x: edgeX + outDx * dOut + (outDz !== 0 ? sideOff : 0),
                y: yEdge - 0.008,
                z: edgeZ + outDz * dOut + (outDx !== 0 ? sideOff : 0),
                sc: 1.15 + f1 * 0.55,
                rot: f2 * Math.PI * 2,
                tint: 0.84 + f1 * 0.28,
              });
            }
          }
        }

        // Distribui objetos de cenário (árvores, arbustos, pedras e construções) fora da borda de terra
        const seedBase = gx * 73.1 + gz * 137.7 + outDx * 19.3 + outDz * 29.7;
        const rowsOut = [1.6, 4.8, 9.6];
        for (let r = 0; r < rowsOut.length; r++) {
          if ((gx + gz + r) % 2 !== 0 && r > 0) continue;
          const s1 = Math.sin(seedBase + r * 41.3) * 43758.5453;
          const f1 = s1 - Math.floor(s1);
          const s2 = Math.sin(seedBase * 1.7 + r * 91.1) * 24634.6345;
          const f2 = s2 - Math.floor(s2);
          const dist = rowsOut[r] + f1 * 1.5;
          const sideJit = (f2 - 0.5) * 1.25;
          const tx = edgeX + outDx * dist + (outDz !== 0 ? sideJit : 0);
          const tz = edgeZ + outDz * dist + (outDx !== 0 ? sideJit : 0);
          const ty = yEdge + (dist / extDepth) * (yFar - yEdge) - 0.05;
          const gap = Math.sin(tx * 0.53 + tz * 0.41) * 0.19;
          if (terrain !== 'sand' && f2 > 0.45 + gap - r * 0.09) {
            treeSpots.push({ x: tx, y: ty, z: tz, sc: 0.56 + f1 * 0.52 + r * 0.12, shade: (f2 * 9) % 1 });
          }
        }

        if ((gx + gz) % 3 === 0) {
          const sb = Math.sin(seedBase * 2.3) * 19381.4;
          const fb = sb - Math.floor(sb);
          const distB = 1.1 + fb * 1.8;
          bushSpots.push({
            x: edgeX + outDx * distB + (outDz !== 0 ? (fb - 0.5) * 0.9 : 0),
            y: yEdge + (distB / extDepth) * (yFar - yEdge) - 0.04,
            z: edgeZ + outDz * distB + (outDx !== 0 ? (fb - 0.5) * 0.9 : 0),
            sc: 0.75 + fb * 0.5,
            shade: fb,
          });
        }

        if ((gx + gz) % 4 === 1) {
          const sr = Math.sin(seedBase * 3.1) * 27149.7;
          const fr = sr - Math.floor(sr);
          const distR = 2.0 + fr * 4.5;
          rockSpots.push({
            x: edgeX + outDx * distR + (outDz !== 0 ? (fr - 0.5) * 1.4 : 0),
            y: yEdge + (distR / extDepth) * (yFar - yEdge) - 0.06,
            z: edgeZ + outDz * distR + (outDx !== 0 ? (fr - 0.5) * 1.4 : 0),
            sc: 0.8 + fr * 0.7,
            shade: fr,
          });
        }

        if ((gx + gz) % 9 === 4) {
          const sl = Math.sin(seedBase * 4.7) * 31943.2;
          const fl = sl - Math.floor(sl);
          const distL = 11.5 + fl * 7.5;
          landmarkSpots.push({
            x: edgeX + outDx * distL,
            y: yEdge + (distL / extDepth) * (yFar - yEdge) - 0.05,
            z: edgeZ + outDz * distL,
            sc: 1.0 + fl * 0.25,
            shade: fl,
          });
        }
      };

      for (let x = 0; x < curCols; x++) {
        processEdgeCell(x, 0, 0, -1);
        processEdgeCell(x, curRows - 1, 0, 1);
      }
      for (let z = 0; z < curRows; z++) {
        processEdgeCell(0, z, -1, 0);
        processEdgeCell(curCols - 1, z, 1, 0);
      }

      // Preenche os 4 cantos diagonais externos com o terreno exato da quina correspondente (água ou terra!)
      const corners: Array<{ gx: number; gz: number; sx: number; sz: number }> = [
        { gx: 0, gz: 0, sx: -1, sz: -1 },
        { gx: curCols - 1, gz: 0, sx: 1, sz: -1 },
        { gx: 0, gz: curRows - 1, sx: -1, sz: 1 },
        { gx: curCols - 1, gz: curRows - 1, sx: 1, sz: 1 },
      ];
      for (const c of corners) {
        const cell = state.tiles?.[tileKey(c.gx, c.gz)];
        const terrain: TerrainKind = cell ? cell.terrain : 'grass';
        const x0 = c.sx < 0 ? minX : maxX;
        const x1 = x0 + c.sx * extDepth;
        const z0 = c.sz < 0 ? minZ : maxZ;
        const z1 = z0 + c.sz * extDepth;
        const xa = Math.min(x0, x1);
        const xb = Math.max(x0, x1);
        const za = Math.min(z0, z1);
        const zb = Math.max(z0, z1);
        if (hasWater) {
          // Subdivide os cantos de água com os mesmos anéis das bordas (zero overlap, ondas contínuas!)
          for (let rx = 0; rx < waterRings.length - 1; rx++) {
            const dx0 = x0 + c.sx * waterRings[rx];
            const dx1 = x0 + c.sx * waterRings[rx + 1];
            const cxa = Math.min(dx0, dx1);
            const cxb = Math.max(dx0, dx1);
            for (let rz = 0; rz < waterRings.length - 1; rz++) {
              const dz0 = z0 + c.sz * waterRings[rz];
              const dz1 = z0 + c.sz * waterRings[rz + 1];
              const cza = Math.min(dz0, dz1);
              const czb = Math.max(dz0, dz1);
              addQuad(oceanVerts, cxa, seaY, cza, cxa, seaY, czb, cxb, seaY, czb, cxb, seaY, cza);
            }
          }
        }
        if (terrain !== 'void' && terrain !== 'water') {
          const tk: TerrainKind =
            terrain === 'sand' || terrain === 'snow' || terrain === 'stone' || terrain === 'cobble'
              ? terrain
              : 'grass';
          if (!landBuckets[tk]) landBuckets[tk] = [];
          const ye = (cell ? cell.elevation : 0) * ELEVATION_STEP + BASE_THICKNESS;
          addQuad(
            landBuckets[tk],
            xa, ye, za,
            xa, ye, zb,
            xb, ye, zb,
            xb, ye, za
          );
          pushVerticalWall(landBuckets[tk], x0, z0, x1, z0, ye, ySkirtBot);
          pushVerticalWall(landBuckets[tk], x0, z0, x0, z1, ye, ySkirtBot);
        }
      }

      if (oceanVerts.length > 0) {
        // Usa EXATAMENTE o mesmo oceanWaterMaterial (transparência + ondas + brilhos) e renderOrder da água jogável:
        // vértices coincidentes + zero overlap = mesclagem 100% invisível entre o mar do tabuleiro e o oceano externo!
        const outerOceanGeo = new THREE.BufferGeometry();
        outerOceanGeo.setAttribute('position', new THREE.Float32BufferAttribute(oceanVerts, 3));
        outerOceanGeo.setAttribute('aShore', new THREE.Float32BufferAttribute(new Float32Array(oceanVerts.length / 3), 1));
        outerOceanGeo.computeVertexNormals();
        const outerOceanMesh = new THREE.Mesh(outerOceanGeo, oceanWaterMaterial);
        outerOceanMesh.frustumCulled = false;
        outerOceanMesh.renderOrder = 2;
        outerOceanMesh.userData.__disposeOuterGeo = true;
        outerWorldGroup.add(outerOceanMesh);
      }

      // Um único plano contínuo de fundo marinho cobrindo o tabuleiro + horizonte inteiro em Modo Game
      // (elimina 100% qualquer emenda, faixa clara ou triângulo escuro perto de cais/cantos!)
      if (hasWater) {
        const outerBedGeo = new THREE.PlaneGeometry(curCols + extDepth * 2, curRows + extDepth * 2);
        outerBedGeo.rotateX(-Math.PI / 2);
        const outerBedMesh = new THREE.Mesh(outerBedGeo, oceanBedMaterial);
        outerBedMesh.frustumCulled = false;
        outerBedMesh.position.set((curCols - 1) / 2, seaY - 0.62, (curRows - 1) / 2);
        outerBedMesh.userData.__disposeOuterGeo = true;
        outerWorldGroup.add(outerBedMesh);
      }

      // Grama 3D externa contínua (1 único draw call usando o mesmo grassTuftGeo + grassMaterial!)
      if (outerGrassSpots.length > 0) {
        const cappedGrass = outerGrassSpots.slice(0, 900);
        const ogInst = new THREE.InstancedMesh(grassTuftGeo, grassMaterial, cappedGrass.length);
        ogInst.frustumCulled = false;
        for (let i = 0; i < cappedGrass.length; i++) {
          const gs = cappedGrass[i];
          _grassDummy.position.set(gs.x, gs.y, gs.z);
          _grassDummy.rotation.set(0, gs.rot, 0);
          _grassDummy.scale.set(gs.sc, 0.65 + (gs.tint - 0.84) * 1.4, gs.sc);
          _grassDummy.updateMatrix();
          ogInst.setMatrixAt(i, _grassDummy.matrix);
          _grassColor.setRGB(gs.tint * 0.8, gs.tint * 0.96, gs.tint * 0.66);
          ogInst.setColorAt(i, _grassColor);
        }
        ogInst.instanceMatrix.needsUpdate = true;
        if (ogInst.instanceColor) ogInst.instanceColor.needsUpdate = true;
        outerWorldGroup.add(ogInst);
      }

      // Cria 1 malha por tipo de terreno da borda reaproveitando o material/textura já existente!
      for (const [tk, verts] of Object.entries(landBuckets)) {
        if (verts.length === 0) continue;
        const landGeo = new THREE.BufferGeometry();
        landGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        landGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((verts.length / 3) * 2), 2));
        landGeo.computeVertexNormals();
        const mat = gameTerrainMaterials[tk as TerrainKind] || gameTerrainMaterials.grass;
        const landMesh = new THREE.Mesh(landGeo, mat);
        landMesh.userData.__disposeOuterGeo = true;
        landMesh.receiveShadow = false;
        outerWorldGroup.add(landMesh);
      }

      // 4. Instanciação GPU com orçamento estrito de triângulos + culling por quadrante
      // (evita explodir 1M+ triângulos fora do mapa jogável e mantém 60–120 FPS estáveis!)
      const mapMidX = (minX + maxX) * 0.5;
      const mapMidZ = (minZ + maxZ) * 0.5;
      const splitByQuadrant = <T extends { x: number; z: number }>(list: T[]): T[][] => {
        const quads: T[][] = [[], [], [], []];
        for (const item of list) {
          const qi = (item.x >= mapMidX ? 1 : 0) | (item.z >= mapMidZ ? 2 : 0);
          quads[qi].push(item);
        }
        return quads;
      };

      const horizon = buildHorizon(curCols, curRows, seaY, env, sceneId,
        (x, z) => state.tiles?.[tileKey(x, z)]?.terrain === 'water');
      const bluffs = new THREE.Mesh(horizon.bluffs, bluffMat);
      bluffs.userData.__disposeOuterGeo = true;
      outerWorldGroup.add(bluffs);

      const plantGrove = (spots: TreeSite[], distant = false) => {
        const groups: TreeSite[][] = [[], [], []];
        for (const spot of spots) {
          const pine = spot.sc < 0.5 || spot.shade < (env === 'snow' ? 0.86 : 0.51);
          groups[distant ? 2 : Number(pine)].push(spot);
        }
        groups.forEach((group, kind) => {
          // Os quadrantes englobavam a câmera e enviavam quase todo o
          // bosque à GPU. Lotes locais permitem descartar as árvores fora da vista.
          const patches = new Map<string, TreeSite[]>();
          for (const spot of group) {
            const key = distant ? 'ridge' : Math.floor(spot.x / 16) + ',' + Math.floor(spot.z / 16);
            const patch = patches.get(key);
            if (patch) patch.push(spot);
            else patches.set(key, [spot]);
          }
          for (const patch of patches.values()) {
            const inst = new THREE.InstancedMesh(groveGeos[kind], groveMat, patch.length);
            patch.forEach((spot, i) => {
              const t = (spot.shade * 13) % 1;
              _grassDummy.position.set(spot.x, spot.y, spot.z);
              _grassDummy.rotation.set(0, t * Math.PI * 2, 0);
              _grassDummy.scale.set(spot.sc, spot.sc * (0.86 + t * 0.39), spot.sc);
              _grassDummy.updateMatrix();
              inst.setMatrixAt(i, _grassDummy.matrix);
              _grassColor.setRGB(0.7 + t * 0.55, 0.78 + t * 0.28, 1.14 - t * 0.4);
              if (env === 'volcano') _grassColor.setRGB(1.6, 0.38, 0.51);
              if (env === 'snow') _grassColor.setRGB(0.95, 1.24, 1.85);
              inst.setColorAt(i, _grassColor);
            });
            inst.computeBoundingSphere();
            outerWorldGroup.add(inst);
          }
        });
      };

      const spawnInstancedOuterGlb = async (
        url: string,
        spots: Array<{ x: number; y: number; z: number; sc: number; shade: number }>,
        targetHeight: number,
        isTreeModel: boolean,
        triBudget: number
      ) => {
        if (!url || spots.length === 0) return;
        try {
          const raw = await loadAndParseAsset('glb', undefined, url);
          if (buildGen !== outerWorldBuildGen) return;
          raw.updateMatrixWorld(true);
          const rawBox = new THREE.Box3().setFromObject(raw);
          if (rawBox.isEmpty()) return;
          const rawSize = new THREE.Vector3();
          const rawCenter = new THREE.Vector3();
          rawBox.getSize(rawSize);
          rawBox.getCenter(rawCenter);
          const normScale = targetHeight / Math.max(0.2, rawSize.y);
          const rootInv = raw.matrixWorld.clone().invert();
          const offsetMat = new THREE.Matrix4().makeScale(normScale, normScale, normScale).multiply(
            new THREE.Matrix4().makeTranslation(-rawCenter.x, -rawBox.min.y, -rawCenter.z)
          );

          let modelTris = 0;
          const parts: Array<{
            geo: THREE.BufferGeometry;
            mat: THREE.Material;
            localMat: THREE.Matrix4;
          }> = [];
          raw.traverse((ch) => {
            if (!(ch as THREE.Mesh).isMesh) return;
            const mesh = ch as THREE.Mesh;
            const m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
            if (!mesh.geometry || !m) return;
            const idxAttr = mesh.geometry.index;
            const posAttr = mesh.geometry.getAttribute('position');
            modelTris += idxAttr ? idxAttr.count / 3 : posAttr ? posAttr.count / 3 : 0;
            const localMat = offsetMat.clone().multiply(rootInv.clone().multiply(mesh.matrixWorld));
            const clonedMat = m.clone();
            outerMaterials.add(clonedMat);
            if (clonedMat instanceof THREE.MeshStandardMaterial) {
              shadeProp(clonedMat, url);
            }
            parts.push({ geo: mesh.geometry, mat: clonedMat, localMat });
          });

          // Limita instâncias de GLB pesado pelo orçamento de triângulos; árvores excedentes usam versão low-poly!
          const maxGlbCount = modelTris > 12000 && !isTreeModel
            ? 0
            : Math.max(0, Math.min(spots.length, Math.floor(triBudget / Math.max(200, modelTris))));
          const glbSpots = spots.slice(0, maxGlbCount);
          if (isTreeModel && targetHeight > 2) plantGrove(spots.slice(maxGlbCount));
          if (glbSpots.length === 0) {
            parts.forEach(({ mat }) => {
              mat.dispose();
              outerMaterials.delete(mat);
            });
            return;
          }

          const instMat4 = new THREE.Matrix4();
          for (const quad of splitByQuadrant(glbSpots)) {
            if (quad.length === 0) continue;
            for (const part of parts) {
              const inst = new THREE.InstancedMesh(part.geo, part.mat, quad.length);
              inst.castShadow = false;
              inst.receiveShadow = false;
              for (let i = 0; i < quad.length; i++) {
                const s = quad[i];
                _grassDummy.position.set(s.x, s.y, s.z);
                _grassDummy.rotation.set(0, s.shade * Math.PI * 2, 0);
                _grassDummy.scale.setScalar(s.sc);
                _grassDummy.updateMatrix();
                instMat4.multiplyMatrices(_grassDummy.matrix, part.localMat);
                inst.setMatrixAt(i, instMat4);
              }
              inst.instanceMatrix.needsUpdate = true;
              inst.computeBoundingSphere();
              inst.frustumCulled = true;
              outerWorldGroup.add(inst);
            }
          }
        } catch {
          if (buildGen === outerWorldBuildGen && isTreeModel && targetHeight > 2) plantGrove(spots);
        }
      };

      // Os modelos locais são detalhes próximos. O bosque sempre existe, mesmo durante o carregamento.
      const byProximity = treeSpots.sort((a, b) =>
        Math.hypot(a.x - mapMidX, a.z - mapMidZ) - Math.hypot(b.x - mapMidX, b.z - mapMidZ));
      const nearGrove = byProximity.slice(0, 112);
      if (nearGrove.length) {
        const shadows = new THREE.InstancedMesh(rootShadowGeo, rootShadowMat, nearGrove.length);
        nearGrove.forEach((site, i) => {
          _grassDummy.position.set(site.x, site.y + 0.066, site.z);
          _grassDummy.rotation.set(0, site.shade * Math.PI, 0);
          _grassDummy.scale.set(site.sc * 2.75, 1, site.sc * 2.32);
          _grassDummy.updateMatrix();
          shadows.setMatrixAt(i, _grassDummy.matrix);
        });
        outerWorldGroup.add(shadows);
      }
      const closeTrees = nearGrove.slice(0, 10);
      plantGrove(horizon.trees, true);
      plantGrove(nearGrove.slice(closeTrees.length));
      const trees = [sceneTreeUrls[0] || '/models/quaternius/nature/tree_2.glb',
        sceneTreeUrls[1] || '/models/quaternius/nature/pine_1.glb'];
      trees.forEach((url, i) => {
        void spawnInstancedOuterGlb(url, closeTrees.filter((_, j) => j % 2 === i), 3.8, true, 24000);
      });
      if (sceneBushUrls[0] && bushSpots.length > 0) {
        void spawnInstancedOuterGlb(sceneBushUrls[0], bushSpots.slice(0, 14), 1.05, true, 12000);
      }
      if (sceneRockUrls[0] && rockSpots.length > 0) {
        void spawnInstancedOuterGlb(sceneRockUrls[0], rockSpots.slice(0, 8), 1.5, false, 12000);
      }
      if (sceneLandmarkUrls[0] && landmarkSpots.length > 0) {
        void spawnInstancedOuterGlb(sceneLandmarkUrls[0], landmarkSpots.slice(0, 3), 4.4, false, 18000);
      }

      // 5. Cordilheira estilizada com textura triplanar (rocha + grama + neve + névoa do horizonte)
      if (env === 'sunset') {
        outerMountainUniforms.uHazeColor.value.setHex(0xf2b58b);
        outerMountainUniforms.uSunColor.value.setHex(0xffd8ab);
        outerMountainUniforms.uShadowColor.value.setHex(0x886c82);
        outerMountainUniforms.uSnowLevel.value = 0.78;
        outerMountainUniforms.uGrassTint.value.setHex(0x8bb854);
        outerMountainUniforms.uRockTint.value.setHex(0xc9b4ab);
      } else if (env === 'starry' || env === 'sinister') {
        outerMountainUniforms.uHazeColor.value.setHex(0x283a5c);
        outerMountainUniforms.uSunColor.value.setHex(0x89a8d6);
        outerMountainUniforms.uShadowColor.value.setHex(0x263552);
        outerMountainUniforms.uSnowLevel.value = 0.78;
        outerMountainUniforms.uGrassTint.value.setHex(0x4b7d5e);
        outerMountainUniforms.uRockTint.value.setHex(0x7c90a8);
      } else if (env === 'fog') {
        outerMountainUniforms.uHazeColor.value.setHex(0xb8c8d6);
        outerMountainUniforms.uSunColor.value.setHex(0xeaf2f7);
        outerMountainUniforms.uShadowColor.value.setHex(0x8da0b0);
        outerMountainUniforms.uSnowLevel.value = 0.8;
        outerMountainUniforms.uGrassTint.value.setHex(0x74a368);
        outerMountainUniforms.uRockTint.value.setHex(0xa8b4be);
      } else if (env === 'volcano') {
        outerMountainUniforms.uHazeColor.value.setHex(0x6e3528);
        outerMountainUniforms.uSunColor.value.setHex(0xffa46b);
        outerMountainUniforms.uShadowColor.value.setHex(0x472c2e);
        outerMountainUniforms.uSnowLevel.value = 1.4;
        outerMountainUniforms.uGrassTint.value.setHex(0x6e5442);
        outerMountainUniforms.uRockTint.value.setHex(0x7a6868);
      } else if (env === 'snow') {
        outerMountainUniforms.uHazeColor.value.setHex(0xd6e6f2);
        outerMountainUniforms.uSunColor.value.setHex(0xffffff);
        outerMountainUniforms.uShadowColor.value.setHex(0x94aec4);
        outerMountainUniforms.uSnowLevel.value = 0.34;
        outerMountainUniforms.uGrassTint.value.setHex(0x8eb09b);
        outerMountainUniforms.uRockTint.value.setHex(0xa6b5c2);
      } else {
        outerMountainUniforms.uHazeColor.value.setHex(0xb8c5e1);
        outerMountainUniforms.uSunColor.value.setHex(0xfffaf0);
        outerMountainUniforms.uShadowColor.value.setHex(0x555889);
        outerMountainUniforms.uSnowLevel.value = 0.78;
        outerMountainUniforms.uGrassTint.value.setHex(0x749c70);
        outerMountainUniforms.uRockTint.value.setHex(0xc2c7cc);
      }

      outerMountainUniforms.uSunDir.value.copy(keyLight.position).sub(keyLight.target.position).normalize();
      const mountainPlacements = horizon.ridges;
      if (mountainPlacements.length > 0) {
        const mountainsInst = new THREE.InstancedMesh(
          outerMountainGeo,
          outerMountainMat,
          mountainPlacements.length
        );
        mountainsInst.frustumCulled = false;
        for (let i = 0; i < mountainPlacements.length; i++) {
          const mp = mountainPlacements[i];
          _grassDummy.position.set(mp.x, mp.y, mp.z);
          _grassDummy.rotation.set(0, mp.rotY, 0);
          _grassDummy.scale.set(mp.sx, mp.sy, mp.sz);
          _grassDummy.updateMatrix();
          mountainsInst.setMatrixAt(i, _grassDummy.matrix);
        }
        mountainsInst.instanceMatrix.needsUpdate = true;
        outerWorldGroup.add(mountainsInst);
      }
    };
    let tileLookGame = false;
    const applyTileLook = (entry: TileVisualEntry, _game: boolean) => {
      if (entry.cap && entry.terrain) {
        if (entry.terrain === 'water') {
          entry.cap.geometry = flatCapGeo;
          entry.cap.material = waterHitMaterial;
        } else {
          // Todos os terrenos (grama, areia, pedra, madeira, etc.) sempre contínuos e inteiros, sem chanfro nem frestas de blocos
          entry.cap.geometry = flatCapGeo;
          entry.cap.material = gameTerrainMaterials[entry.terrain];
        }
      }
      if (entry.cliff) {
        const k = 1 / 0.97 + 0.002;
        entry.cliff.scale.x = k;
        entry.cliff.scale.z = k;
        if (entry.terrain && entry.terrain !== 'water' && entry.terrain !== 'void') {
          entry.cliff.material = cliffSideMat;
        }
      }
    };
    const cliffSideMat = worldTerrain(new THREE.MeshStandardMaterial({
      map: textures.cliffMap,
      normalMap: textures.cliffNormal,
      normalScale: new THREE.Vector2(.52, .52),
      roughness: 0.88,
      metalness: 0.06,
      envMapIntensity: 0.3,
    }), 'cliff', terrainMask, textures.grassMap);

    const tileEntries = new Map<string, TileVisualEntry>();
    const tileLightOrFlameEntries = new Set<TileVisualEntry>();
    const tileBatchGroup = new THREE.Group();
    tilesRoot.add(tileBatchGroup);
    const tileBatchedMeshes: THREE.InstancedMesh[] = [];
    let lastBatchedTileCount = 0;
    let lastTileBatchSig = '';
    const collisionOverlayEntries = new Map<string, THREE.Mesh>();
    const miniEntries = new Map<string, MiniVisualEntry>();
    const heightOf = (id:string): number | undefined =>
      miniEntries.get(id)?.animVisual?.userData.normalizedHeight;
    const boundsOf = (id:string) => miniEntries.get(id)?.animVisual?.userData.localBounds;
    const landing = {feet:0, heightOf, boundsOf, support:{height:0}};
    const clearance = {feet:0, heightOf};

    // Índices especializados por papel: evitam varrer todos os 100-500 objetos
    // múltiplas vezes por quadro no loop de animação/luzes/telhados/colisão de câmera.
    const characterEntries = new Map<string, MiniVisualEntry>();
    const propEntries = new Map<string, MiniVisualEntry>();
    const movingPropEntries = new Map<string, MiniVisualEntry>();
    const roastsByStation = new Map<string, NonNullable<MiniatureData['roast']>>();
    const lightOrFlameEntries = new Map<string, MiniVisualEntry>();
    const roofOrDoorEntries = new Map<string, MiniVisualEntry>();
    const miningRockEntries = new Map<string, MiniVisualEntry>();
    const shoulderColliderEntries = new Map<string, MiniVisualEntry>();
    const liveActorPositions: LiveActorPositions = new Map();

    // Hitbox cilíndrica compartilhada entre todas as miniaturas/props (1 geometria + 1 material)
    const sharedHitboxGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
    sharedHitboxGeo.translate(0, 0.5, 0);
    const sharedHitboxMat = new THREE.MeshBasicMaterial({ visible: false, depthWrite: false });
    sharedHitboxMat.userData.__sharedMaterial = true;

    // Agrupador automático de props estáticos repetidos em THREE.InstancedMesh (por bloco 12x12)
    const propBatcher = new StaticPropBatcher(12);
    scene.add(propBatcher.root);
    let propBatchesDirty = false;
    let propShadowsDirty = true;

    const removeEntryFromIndexes = (id: string) => {
      characterEntries.delete(id);
      propEntries.delete(id);
      movingPropEntries.delete(id);
      lightOrFlameEntries.delete(id);
      roofOrDoorEntries.delete(id);
      miningRockEntries.delete(id);
      shoulderColliderEntries.delete(id);
      liveActorPositions.delete(id);
    };

    const syncEntryIndexes = (id: string, entry: MiniVisualEntry, mini?: MiniatureData) => {
      if (entry.isCharacter) {
        characterEntries.set(id, entry);
        propEntries.delete(id);
        movingPropEntries.delete(id);
        shoulderColliderEntries.delete(id);
        let live = liveActorPositions.get(id);
        if (!live) {
          live = { x: entry.group.position.x, z: entry.group.position.z };
          liveActorPositions.set(id, live);
        } else {
          live.x = entry.group.position.x;
          live.z = entry.group.position.z;
        }
      } else {
        propEntries.set(id, entry);
        characterEntries.delete(id);
        liveActorPositions.delete(id);
        const lb = entry.animVisual?.userData?.localBounds as LocalBounds | undefined;
        const estHeight = lb ? lb.maxY : (entry.animVisual?.userData?.normalizedHeight as number | undefined) ?? ((mini?.footprint || 1) * (mini?.scaleMultiplier || 1) * 1.15);
        if (estHeight >= 0.85 || !entry.animVisual) {
          shoulderColliderEntries.set(id, entry);
        } else {
          shoulderColliderEntries.delete(id);
        }
      }

      if (entry.flameMesh || entry.ceilingLightSource) {
        lightOrFlameEntries.set(id, entry);
      } else {
        lightOrFlameEntries.delete(id);
      }

      if (entry.roofObjects || entry.doorObjects || entry.isCeilingMounted) {
        roofOrDoorEntries.set(id, entry);
      } else {
        roofOrDoorEntries.delete(id);
      }

      if (!entry.isCharacter && mini?.adventureStation?.kind === 'mining') {
        miningRockEntries.set(id, entry);
      } else {
        miningRockEntries.delete(id);
      }

      const fp = mini?.footprint || 1;
      const sc = mini?.scaleMultiplier || 1;
      entry.cullRadius = Math.max(1.8, fp * sc * 1.15);
    };

    const unfreezeStaticProp = (id: string, entry: MiniVisualEntry) => {
      if (entry.isFrozenStatic) {
        setStaticSubtreeFrozen(entry.group, false);
        entry.isFrozenStatic = false;
      }
      if (!entry.isCharacter) {
        movingPropEntries.set(id, entry);
        if (propBatcher.isPropBatched(id)) {
          propBatcher.clear();
          propBatchesDirty = true;
        }
      }
    };

    const rebuildPropBatchesIfDirty = () => {
      if (!propBatchesDirty || isStreamingModels()) return;
      propBatchesDirty = false;
      const isGm = propsRef.current.role === 'gm';
      const activeLayer = propsRef.current.gmLayer || 'all';
      if (isGm && activeLayer !== 'all') {
        propBatcher.clear();
        return;
      }
      const isGmEdit = isGm && propsRef.current.toolMode !== 'game';
      const selId = isGmEdit ? propsRef.current.selectedMiniId : null;
      const selIds = isGmEdit ? propsRef.current.selectedMiniIds : undefined;
      const selSet = selIds && selIds.length > 0 ? new Set(selIds) : null;
      const rsMinis = propsRef.current.roomState?.miniatures;
      const candidates: Array<{ id: string; group: THREE.Group; visual: THREE.Object3D }> = [];

      propEntries.forEach((entry, id) => {
        if (!entry.animVisual || entry.unloadedOutOfView || entry.loadingQueued) return;
        if (movingPropEntries.has(id)) return;
        if (entry.roofObjects || entry.doorObjects || entry.isCeilingMounted) return;
        if (entry.flameMesh || entry.wildlifeDropVis) return;
        if (entry.camFadedActive || entry.camHidden) return;
        if (entry.fadeOpacity !== undefined && entry.fadeOpacity < 0.999) return;
        if (selId === id || (selSet && selSet.has(id))) return;
        const mData = rsMinis?.[id];
        if (!mData?.isPropOnly) return;
        if (mData.adventureStation?.kind === 'mining') return;
        candidates.push({ id, group: entry.group, visual: entry.animVisual });
      });

      propBatcher.rebuild(candidates);
      markShadowsDirty();
    };

    // Sombras de contato dos objetos seguem a edição e o recorte da câmera
    // em uma chamada. Só reenvia o buffer para a GPU quando algo muda.
    const propShadowMat = rootShadowMat.clone();
    propShadowMat.opacity = 0.79;
    let propShadows: THREE.InstancedMesh | undefined;
    const shadowMatrix = new THREE.Matrix4();
    const shadowScale = new THREE.Vector3();
    const syncPropShadows = () => {
      if (!propShadowsDirty) return;
      propShadowsDirty = false;
      if (!propEntries.size && !propShadows) return;
      if (!propShadows || propShadows.instanceMatrix.count < Math.max(1, propEntries.size)) {
        propShadows?.removeFromParent();
        propShadows?.dispose();
        const capacity = THREE.MathUtils.ceilPowerOfTwo(Math.max(32, propEntries.size));
        propShadows = new THREE.InstancedMesh(rootShadowGeo, propShadowMat, capacity);
        propShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        propShadows.frustumCulled = false;
        propShadows.raycast = () => {};
        scene.add(propShadows);
      }
      const batch = propShadows;
      batch.count = 0;
      propEntries.forEach((entry, id) => {
        if (!entry.group.visible || !entry.propShadowSize) return;
        if (miningRockEntries.has(id) && entry.animVisual?.visible === false) return;
        const fade = (entry.camFade ?? 1) * (entry.fadeOpacity ?? 1);
        const p = entry.group.position;
        const bounds = entry.animVisual?.userData.localBounds as LocalBounds | undefined;
        const width = bounds ? bounds.maxX - bounds.minX : 0;
        const depth = bounds ? bounds.maxZ - bounds.minZ : 0;
        const sx = bounds ? Math.max(.24, width * 1.88) : entry.propShadowSize;
        const sz = bounds ? Math.max(.24, depth * 1.88) : entry.propShadowSize;
        shadowMatrix.makeRotationY(entry.group.rotation.y)
          .scale(shadowScale.set(sx * fade, 1, sz * fade))
          .setPosition(p.x, p.y + 0.008, p.z);
        batch.setMatrixAt(batch.count++, shadowMatrix);
      });
      batch.visible = batch.count > 0;
      if (batch.visible) batch.instanceMatrix.needsUpdate = true;
    };

    let activeNpcInteraction: {
      npcId: string;
      playerId: string;
      expiresAt: number;
    } | null = null;
    const annotationEntries = new Map<string, AnnotationVisualEntry>();
    const tileRaycastTargets: THREE.Object3D[] = [raycastFloorPlane];

    const rebuildTileRaycastTargets = () => {
      tileRaycastTargets.length = 0;
      tileRaycastTargets.push(raycastFloorPlane);
      for (const bm of tileBatchedMeshes) {
        tileRaycastTargets.push(bm);
      }
      tileEntries.forEach((entry) => {
        tileRaycastTargets.push(entry.group);
      });
    };

    const disposeTileBatches = () => {
      for (const bm of tileBatchedMeshes) {
        tileBatchGroup.remove(bm);
        bm.dispose();
      }
      tileBatchedMeshes.length = 0;
    };

    const syncTiles = (state: RoomState) => {
      const seenProps = new Set<string>();
      const capBuckets = new Map<
        string,
        {
          terrain: TerrainKind;
          isWater: boolean;
          castShadow: boolean;
          items: Array<{ x: number; y: number; z: number; sy: number }>;
        }
      >();
      const cliffs: Array<{ x: number; y: number; z: number; sy: number }> = [];
      const sigParts: string[] = [String(state.cols), String(state.rows)];
      let totalTiles = 0;

      for (const [key, cell] of Object.entries(state.tiles)) {
        const isVoid = cell.terrain === 'void';
        const hasProp = Boolean(cell.prop && cell.prop !== 'none');
        if (isVoid && !hasProp) continue;
        totalTiles += 1;

        const isLiquid = cell.terrain === 'water' || cell.terrain === 'lava';
        const isWater = cell.terrain === 'water';
        const elevHeight = isVoid ? 0 : cell.elevation * ELEVATION_STEP;

        if (!isVoid) {
          sigParts.push(`${key}:${cell.terrain}:${cell.elevation}`);
          const capCast = !isLiquid && cell.elevation > 0;
          const capKey = `${cell.terrain}:${capCast ? 1 : 0}`;
          let capBucket = capBuckets.get(capKey);
          if (!capBucket) {
            capBucket = {
              terrain: cell.terrain,
              isWater,
              castShadow: capCast,
              items: [],
            };
            capBuckets.set(capKey, capBucket);
          }
          capBucket.items.push({
            x: cell.x,
            y: elevHeight + (isWater ? 0.085 : isLiquid ? 0.032 : BASE_THICKNESS / 2),
            z: cell.z,
            sy: isWater ? 0.22 : isLiquid ? 0.45 : 1,
          });

          if (elevHeight > 0.01 && !isWater) {
            cliffs.push({
              x: cell.x,
              y: elevHeight / 2,
              z: cell.z,
              sy: elevHeight,
            });
          }
        }

        if (hasProp) {
          seenProps.add(key);
          const propSig = `${cell.elevation}:${cell.prop}:${cell.propRotation}`;
          const existing = tileEntries.get(key);
          if (!existing || existing.signature !== propSig) {
            if (existing) {
              disposeTerrainProp(existing.group);
              tilesRoot.remove(existing.group);
              tileEntries.delete(key);
            }
            const group = new THREE.Group();
            group.position.set(cell.x, 0, cell.z);
            group.userData = { gridX: cell.x, gridZ: cell.z };

            const propBuilt = createTerrainProp(cell.prop!, {
              stoneMap: textures.stoneMap,
              woodMap: textures.woodMap,
            });
            const propRotY = (cell.propRotation || 0) * (Math.PI / 2);
            propBuilt.group.position.y = elevHeight + BASE_THICKNESS;
            propBuilt.group.rotation.y = propRotY;
            propBuilt.group.traverse((child) => {
              child.userData = { gridX: cell.x, gridZ: cell.z };
            });
            let tileLightSource: TileLightSource | undefined;
            if (propBuilt.pointLight) {
              const pl = propBuilt.pointLight;
              const cosR = Math.cos(propRotY);
              const sinR = Math.sin(propRotY);
              const lx = pl.position.x;
              const ly = pl.position.y;
              const lz = pl.position.z;
              tileLightSource = {
                x: cell.x + lx * cosR + lz * sinR,
                y: elevHeight + BASE_THICKNESS + ly,
                z: cell.z - lx * sinR + lz * cosR,
                color: pl.color.getHex(),
                baseIntensity: pl.intensity,
                distance: pl.distance,
                decay: pl.decay,
                hasFlame: Boolean(propBuilt.flameMesh),
              };
              pl.parent?.remove(pl);
            }
            group.add(propBuilt.group);
            tilesRoot.add(group);
            tileEntries.set(key, {
              group,
              signature: propSig,
              tileLightSource,
              flameMesh: propBuilt.flameMesh,
              terrain: cell.terrain,
            });
          }
        }
      }

      for (const [key, entry] of tileEntries.entries()) {
        if (!seenProps.has(key)) {
          disposeTerrainProp(entry.group);
          tilesRoot.remove(entry.group);
          tileEntries.delete(key);
        }
      }

      lastBatchedTileCount = totalTiles;
      const nextBatchSig = sigParts.join('|');
      if (nextBatchSig !== lastTileBatchSig) {
        lastTileBatchSig = nextBatchSig;
        terrainMask.update(state.cols, state.rows, state.tiles);
        disposeTileBatches();

        // Agrupa todos os pisos em poucos InstancedMeshes (~4-8 draw calls em vez de 576+!)
        const dummy = _grassDummy;
        capBuckets.forEach((bucket) => {
          const count = bucket.items.length;
          if (count === 0) return;
          const mat = bucket.isWater ? waterHitMaterial : gameTerrainMaterials[bucket.terrain];
          const inst = new THREE.InstancedMesh(flatCapGeo, mat, count);
          inst.receiveShadow = !bucket.isWater;
          inst.castShadow = bucket.castShadow;
          const coords: Array<{ x: number; z: number }> = new Array(count);
          for (let i = 0; i < count; i++) {
            const it = bucket.items[i];
            dummy.position.set(it.x, it.y, it.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(1, it.sy, 1);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
            coords[i] = { x: it.x, z: it.z };
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          inst.frustumCulled = true;
          inst.userData.instanceCoords = coords;
          tileBatchGroup.add(inst);
          tileBatchedMeshes.push(inst);
        });

        const cliffScaleXZ = 1 / 0.97 + 0.002;
        if (cliffs.length) {
          const count = cliffs.length;
          const inst = new THREE.InstancedMesh(unitBoxGeo, cliffSideMat, count);
          inst.castShadow = true;
          inst.receiveShadow = true;
          const coords: Array<{ x: number; z: number }> = new Array(count);
          for (let i = 0; i < count; i++) {
            const it = cliffs[i];
            dummy.position.set(it.x, it.y, it.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(cliffScaleXZ, it.sy, cliffScaleXZ);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
            coords[i] = { x: it.x, z: it.z };
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          inst.frustumCulled = true;
          inst.userData.instanceCoords = coords;
          tileBatchGroup.add(inst);
          tileBatchedMeshes.push(inst);
        }
        // A edição de objetos e colisões não muda o relevo nem a vegetação.
        rebuildStylizedGrass(state);
        rebuildTerrainSlopes(state);
      }

      hasTileLight = false;
      tileLightOrFlameEntries.clear();
      tileEntries.forEach((t) => {
        if (t.tileLightSource) hasTileLight = true;
        if (t.tileLightSource || t.flameMesh) tileLightOrFlameEntries.add(t);
      });
      syncTileLightPoolSize(state);
      rebuildOuterWorld(state);
      rebuildTileRaycastTargets();
      tilesCullDirty = true;
      markShadowsDirty();
    };

    const syncCollisionOverlays = (state: RoomState | null, visible: boolean) => {
      collisionOverlayRoot.visible = visible && Boolean(state);
      if (!collisionOverlayRoot.visible || !state) return;

      const seen = new Set<string>();
      const getOverlay = (key: string, x: number, z: number) => {
        let overlay = collisionOverlayEntries.get(key);
        if (!overlay) {
          overlay = new THREE.Mesh(collisionOverlayGeometry, collisionOverlayMaterial);
          overlay.renderOrder = 3;
          collisionOverlayEntries.set(key, overlay);
          collisionOverlayRoot.add(overlay);
        }
        overlay.userData = { gridX: x, gridZ: z, isCollisionOverlay: true };
        return overlay;
      };

      for (const [key, cell] of Object.entries(state.tiles)) {
        if (cell.collision !== true || cell.terrain === 'water') continue;
        const overlayKey = `tile:${key}`;
        seen.add(overlayKey);
        const overlay = getOverlay(overlayKey, cell.x, cell.z);
        overlay.scale.set(1, 1, 1);
        overlay.rotation.y = 0;
        const surfaceY =
          cell.terrain === 'void'
            ? cell.elevation * ELEVATION_STEP + BASE_THICKNESS
            : getTileSurfaceY(cell);
        overlay.position.set(cell.x, surfaceY + 0.07, cell.z);
      }

      for (const mini of Object.values(state.miniatures || {})) {
        if (!hasMiniCollision(mini)) continue;
        const overlayKey = `mini:${mini.id}`;
        seen.add(overlayKey);
        const overlay = getOverlay(overlayKey, mini.x, mini.z);
        const dimensions = getMiniCollisionDimensions(mini);
        const rotated = getRotatedCollisionDimensions(
          dimensions.width,
          dimensions.depth,
          mini.rotationY
        );
        overlay.scale.set(rotated.width / 0.84, 1, rotated.depth / 0.84);
        overlay.rotation.y = 0;
        const tile = state.tiles[tileKey(Math.round(mini.x), Math.round(mini.z))];
        overlay.position.set(mini.x, getTileSurfaceY(tile) + 0.07, mini.z);
      }

      for (const [key, overlay] of collisionOverlayEntries) {
        if (seen.has(key)) continue;
        collisionOverlayRoot.remove(overlay);
        collisionOverlayEntries.delete(key);
      }
    };

    const getSurfaceYForCoord = (state: RoomState | null, gx: number, gz: number) => {
      if (!state) return BASE_THICKNESS;
      const rx = Math.round(gx);
      const rz = Math.round(gz);
      const cell = state.tiles[tileKey(rx, rz)];
      return getTileSurfaceY(cell);
    };

    const getElevationForCoord = (state: RoomState | null, gx: number, gz: number) => {
      if (!state) return 0;
      const cell = state.tiles[tileKey(Math.round(gx), Math.round(gz))];
      return cell && cell.terrain !== 'void' ? cell.elevation : 0;
    };

    const isInsideSelectionRing = (obj: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (cur.userData?.isSelectionRing) return true;
        cur = cur.parent;
      }
      return false;
    };

    const glowingGroups = new WeakSet<THREE.Object3D>();
    const applyMeshSelectionGlow = (
      root: THREE.Object3D,
      active: boolean,
      hexColor = 0xfbbf24,
      intensity = 0.48
    ) => {
      if (active) glowingGroups.add(root);
      else if (!glowingGroups.delete(root)) return;
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isInsideSelectionRing(obj)) return;
        // Shaders de chama compartilham o relógio da cena. Cloná-los ao
        // selecionar um braseiro faria o fogo parar de se mover.
        if (!Array.isArray(obj.material) && !('emissive' in obj.material)) return;
        if (active && !obj.userData.__glowMaterialCloned) {
          obj.material = cloneWithShaders(obj.material);
          obj.userData.__glowMaterialCloned = true;
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat || !('emissive' in mat)) continue;
          const stdMat = mat as THREE.MeshStandardMaterial;
          if (active) {
            if (!stdMat.userData.__origEmissive) {
              stdMat.userData.__origEmissive = {
                color: stdMat.emissive.getHex(),
                intensity: stdMat.emissiveIntensity ?? 1,
              };
            }
            stdMat.emissive.setHex(hexColor);
            stdMat.emissiveIntensity = intensity;
          } else if (stdMat.userData?.__origEmissive) {
            stdMat.emissive.setHex(stdMat.userData.__origEmissive.color);
            stdMat.emissiveIntensity = stdMat.userData.__origEmissive.intensity;
            delete stdMat.userData.__origEmissive;
          }
        }
      });
    };

    const getDesiredModelLod = (
      mini: MiniatureData,
      group: THREE.Group,
      currentLevel?: ModelLodLevel
    ): ModelLodLevel => {
      // Personagens/monstros podem ter skin e animacoes: ficam no original.
      if (!mini.isPropOnly || mini.format !== 'glb') return 'high';
      const source = mini.remoteUrl || mini.assetId || '';
      if (!source.startsWith('/catalog-assets/')) return 'high';

      const distance = camera.position.distanceTo(group.position);
      const sizeAllowance = Math.max(0, (mini.footprint || 1) - 1) * 2;

      // Histerese evita ficar alternando dois GLBs quando a camera para bem na
      // fronteira entre faixas.
      if (currentLevel === 'high') {
        if (distance <= 14 + sizeAllowance) return 'high';
        return distance <= 31 + sizeAllowance ? 'medium' : 'low';
      }
      if (currentLevel === 'medium') {
        if (distance < 10 + sizeAllowance) return 'high';
        return distance <= 31 + sizeAllowance ? 'medium' : 'low';
      }
      if (currentLevel === 'low') {
        if (distance < 10 + sizeAllowance) return 'high';
        return distance < 25 + sizeAllowance ? 'medium' : 'low';
      }

      if (distance <= 12 + sizeAllowance) return 'high';
      if (distance <= 28 + sizeAllowance) return 'medium';
      return 'low';
    };

    const sharedMiniMaterialCache = new Map<string, THREE.Material>();
    let sharedWindowAssets:
      | {
          woodFrameMat: THREE.MeshStandardMaterial;
          glassMat: THREE.MeshStandardMaterial;
          glassGeo: THREE.ShapeGeometry;
          frameGeo: THREE.BufferGeometry;
        }
      | null = null;
    const getSharedWindowAssets = () => {
      if (sharedWindowAssets) return sharedWindowAssets;
      const woodFrameMat = new THREE.MeshStandardMaterial({
        map: textures.woodMap,
        color: 0x7c4a24,
        roughness: 0.82,
        metalness: 0.04,
      });
      shadeProp(woodFrameMat);
      woodFrameMat.userData.__sharedMaterial = true;
      const glassShape = new THREE.Shape();
      glassShape.moveTo(-0.62, 0.92);
      glassShape.lineTo(0.62, 0.92);
      glassShape.lineTo(0.62, 2.04);
      glassShape.absarc(0, 2.04, 0.62, 0, Math.PI, false);
      glassShape.lineTo(-0.62, 0.92);
      const glassGeo = new THREE.ShapeGeometry(glassShape, 18);
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xf4c97e,
        emissive: 0xd9842c,
        emissiveIntensity: 0.36,
        roughness: 0.32,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      glassMat.name = 'MI_WindowGlass';
      shadeProp(glassMat);
      glassMat.userData.__sharedMaterial = true;
      // Uma moldura compartilhada por todas as janelas, com o vidro separado.
      const frameGeo = mergeGeometries([
        new THREE.BoxGeometry(1.44, 0.11, 0.38).translate(0, 0.91, 0),
        ...[-0.59, 0.59].map(x => new THREE.BoxGeometry(0.09, 1.18, 0.26).translate(x, 1.48, 0)),
        new THREE.BoxGeometry(0.065, 1.72, 0.12).translate(0, 1.78, 0),
        ...[1.46, 2.02].map(y => new THREE.BoxGeometry(1.22, 0.06, 0.12).translate(0, y, 0)),
        ...[-0.08, 0.08].map(z => new THREE.RingGeometry(0.55, 0.66, 18, 1, 0, Math.PI).translate(0, 2.04, z)),
      ]);
      sharedWindowAssets = { woodFrameMat, glassMat, glassGeo, frameGeo };
      return sharedWindowAssets;
    };
    let sharedDoorGlassAssets:
      | { geo: THREE.PlaneGeometry; mat: THREE.MeshStandardMaterial }
      | null = null;
    const getSharedDoorGlassAssets = () => {
      if (sharedDoorGlassAssets) return sharedDoorGlassAssets;
      const geo = new THREE.PlaneGeometry(0.72, 0.56);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf4c97e,
        emissive: 0xd9842c,
        emissiveIntensity: 0.38,
        roughness: 0.34,
        side: THREE.DoubleSide,
      });
      mat.name = 'MI_WindowGlass';
      shadeProp(mat);
      mat.userData.__sharedMaterial = true;
      sharedDoorGlassAssets = { geo, mat };
      return sharedDoorGlassAssets;
    };

    const loadNormalizedMiniModel = async (
      mini: MiniatureData,
      requestedLevel: ModelLodLevel,
      loadPriority = 1
    ) => {
      const catOverride = resolveCatalogItemForMini(mini.assetId, mini.remoteUrl);
      const isDragon = isQuaterniusDragonUrl(mini.remoteUrl || mini.assetId);
      const effectiveUrl = isDragon
        ? catOverride?.url || '/models/quaternius/monsters/dragon.glb'
        : mini.modularEquipment?.race && isQuaterniusModularUrl(mini.remoteUrl || mini.assetId)
          ? getRaceUrl(mini.modularEquipment.race)
          : mini.remoteUrl;
      const source = resolveModelLodSource(
        mini.assetId,
        effectiveUrl,
        mini.isPropOnly ? requestedLevel : 'high'
      );
      let rawObj: THREE.Object3D;
      let loadedLevel = source.level;
      const { userName, selectedMiniId } = propsRef.current;
      const localCharacter = !mini.isPropOnly && (mini.id === selectedMiniId ||
        Boolean(mini.ownerName && mini.ownerName.toLowerCase() === userName.toLowerCase()));
      const effectivePriority = localCharacter ? 0 : loadPriority;
      const modelFormat = isDragon ? 'glb' : catOverride?.format || mini.format;
      const modelFootprint = isDragon
        ? (Math.max(4, mini.footprint) as MiniatureData['footprint'])
        : mini.footprint;
      try {
        rawObj = await loadAndParseAsset(modelFormat, source.assetId, source.remoteUrl, effectivePriority);
      } catch (error) {
        if (source.level === 'high') throw error;
        // Catalogos antigos ou incompletos continuam funcionando com o original.
        rawObj = await loadAndParseAsset(modelFormat, mini.assetId, effectiveUrl, effectivePriority);
        loadedLevel = 'high';
      }

      const rawSourceStr = effectiveUrl || mini.assetId || '';
      if (!mini.isPropOnly && isQuaterniusModularUrl(rawSourceStr)) {
        const startDrawn = Boolean(
          propsRef.current.roomState?.combat?.active || mini.weaponsDrawn
        );
        rawObj = await assembleQuaterniusCharacter(
          rawObj,
          mini.modularEquipment,
          rawSourceStr,
          (url) =>
            loadAndParseAsset(
              'glb',
              undefined,
              url,
              localCharacter || url.includes('/animations/') ? 0 : effectivePriority
            ),
          startDrawn, hasSheetAxe(mini)
        );
      } else if (!mini.isPropOnly && isQuaterniusUalMonsterUrl(rawSourceStr)) {
        rawObj = await attachUalAnimationsToMonster(rawObj, (url) =>
          loadAndParseAsset('glb', undefined, url, url.includes('/animations/') ? 0 : effectivePriority)
        );
      }
      if (isDragon) {
        const bat = await loadAndParseAsset(
          'glb',
          undefined,
          '/models/quaternius/monsters/bat.glb',
          effectivePriority
        );
        addBatFlightToDragon(rawObj, bat);
      }

      const isNativeNormalized = Boolean(catOverride?.nativeNormalized);
      const effectiveRigConfig = isNativeNormalized
        ? null
        : mini.rigConfig ?? catOverride?.rigConfig ?? null;
      const effectiveAutoRig = isNativeNormalized
        ? true
        : typeof mini.autoRig === 'boolean'
          ? mini.autoRig
          : typeof catOverride?.autoRig === 'boolean'
            ? catOverride.autoRig
            : shouldUseHumanoidRig(mini);
      const isWallBanner =
        mini.assetId === 'cat:q-tavern-banner' ||
        (mini.remoteUrl || '').includes('props/banner.glb');
      const isCeilingChandelier =
        mini.assetId === 'cat:q-tavern-chandelier' ||
        (mini.remoteUrl || '').includes('props/chandelier.glb');
      const { normalizedRoot } = normalizeAndDimensionModel(rawObj, {
        footprint: modelFootprint,
        scaleMultiplier: mini.scaleMultiplier,
        fixZUp: isNativeNormalized ? false : mini.fixZUp,
        modelRotX: isNativeNormalized ? 0 : mini.modelRotX || catOverride?.modelRotX || 0,
        modelRotY: isNativeNormalized ? 0 : mini.modelRotY || catOverride?.modelRotY || 0,
        modelRotZ: isNativeNormalized ? 0 : mini.modelRotZ || catOverride?.modelRotZ || 0,
        showBase: mini.showBase,
        finish: mini.finish,
        color: mini.color,
        isPropOnly: mini.isPropOnly,
        enableWalkAnimation: !mini.isPropOnly,
        autoRig: effectiveAutoRig,
        rigConfig: effectiveRigConfig,
        walkClipName: mini.walkClipName,
        runClipName: mini.runClipName,
        wallMountOffsetY: isWallBanner ? 1.45 : isCeilingChandelier ? 2.02 : 0,
        resinBump: textures.resinBump,
        stoneMap: textures.chessStoneMap,
        stoneBump: textures.chessStoneBump,
      });
      if (isDragon) {
        enhanceDragonwildsCreatureLook(normalizedRoot, textures.resinBump);
      }

      finishModel(normalizedRoot, rawSourceStr, Boolean(mini.isPropOnly), sharedMiniMaterialCache);

      // 🪟 Janela medieval com moldura de madeira texturizada, grades e vidro âmbar quente
      if (
        mini.assetId === 'cat:q-home-wall-window' ||
        (mini.remoteUrl || '').includes('wall_plaster_window.glb')
      ) {
        const winAssets = getSharedWindowAssets();
        const winGroup = new THREE.Group();
        const glassMesh = new THREE.Mesh(winAssets.glassGeo, winAssets.glassMat);
        glassMesh.position.z = 0.0;
        winGroup.add(glassMesh);

        winGroup.add(new THREE.Mesh(winAssets.frameGeo, winAssets.woodFrameMat));
        normalizedRoot.add(winGroup);
      }

      // 🚪 Porta medieval Quaternius real (door_round.glb) encaixada rente ao vão arqueado!
      if (
        mini.assetId === 'cat:q-home-wall-door' ||
        (mini.remoteUrl || '').includes('wall_plaster_door.glb')
      ) {
        const doorSlot = new THREE.Group();
        normalizedRoot.add(doorSlot);
        void loadAndParseAsset(
          'glb',
          'cat:q-home-door-round',
          '/models/quaternius/village/door_round.glb'
        )
          .then((doorRaw) => {
            const doorModel = doorRaw.clone(true);
            // Encaixe exato no vão de wall_plaster_door (1.48w x 2.50h) sem frestas nem invadir o portal!
            doorModel.scale.set(1.33, 1.095, 1.25);
            doorModel.position.set(-0.678, -0.03, 0.0);
            finishModel(doorModel, 'door_round', true, sharedMiniMaterialCache);
            const doorGlassAssets = getSharedDoorGlassAssets();
            const doorGlass = new THREE.Mesh(doorGlassAssets.geo, doorGlassAssets.mat);
            doorGlass.position.set(0.51, 1.54, 0.0);
            doorModel.add(doorGlass);
            doorModel.traverse((child) => {
              child.userData.miniId = mini.id;
            });
            doorSlot.add(doorModel);
          })
          .catch(() => {
            // fallback silencioso caso falhe
          });
      }

      return { normalizedRoot, loadedLevel };
    };

    const collectHouseRoofAndDoors = (
      root: THREE.Object3D,
      entry: MiniVisualEntry,
      mini?: MiniatureData
    ) => {
      const roofs: THREE.Object3D[] = [];
      const doors: THREE.Object3D[] = [];
      root.traverse((obj) => {
        if (!obj.name) return;
        if (/^(piv_)?(Roof_|Prop_Chimney)/i.test(obj.name)) {
          roofs.push(obj);
        } else if (/^piv_Door_1_Round/i.test(obj.name)) {
          doors.push(obj);
          // Veda folgas laterais e superiores da porta redonda nos modelos de casas Quaternius
          if (!obj.userData.__doorSealed) {
            obj.userData.__doorSealed = true;
            obj.scale.set(obj.scale.x * 1.33, obj.scale.y * 1.095, obj.scale.z * 1.2);
            obj.position.x -= 0.158;
            obj.position.y -= 0.03;
            const doorGlass = new THREE.Mesh(
              new THREE.PlaneGeometry(0.72, 0.56),
              new THREE.MeshStandardMaterial({
                color: 0xf4c97e,
                emissive: 0xd9842c,
                emissiveIntensity: 0.35,
                roughness: 0.35,
                side: THREE.DoubleSide,
              })
            );
            doorGlass.position.set(0.51, 1.54, -0.02);
            obj.add(doorGlass);
          }
        } else if (/^Door_1_Round/i.test(obj.name)) {
          doors.push(obj);
        }
      });
      entry.roofObjects = roofs.length > 0 ? roofs : undefined;
      entry.doorObjects = doors.length > 0 ? doors : undefined;
      entry.roofHidden = false;
      entry.doorHidden = false;
      const isChandelier = Boolean(
        mini &&
          (mini.assetId === 'cat:q-tavern-chandelier' ||
            (mini.remoteUrl || '').includes('props/chandelier.glb'))
      );
      entry.isCeilingMounted = isChandelier;
      if (isChandelier && mini) {
        entry.ceilingLightSource = {
          x: mini.x,
          y: BASE_THICKNESS + 2.38,
          z: mini.z,
          color: 0xffa84c,
          baseIntensity: 2.9,
          distance: 12.5,
          decay: 1.5,
        };
      } else {
        entry.ceilingLightSource = undefined;
      }
    };

    const swapMiniLod = async (
      mini: MiniatureData,
      entry: MiniVisualEntry,
      requestedLevel: ModelLodLevel
    ) => {
      if (entry.lodSwapPending || entry.lodLevel === requestedLevel) return;
      const token = (entry.lodSwapToken || 0) + 1;
      entry.lodSwapToken = token;
      entry.lodSwapPending = true;
      const buildToken = Number(entry.group.userData.buildToken) || 0;

      try {
        const { normalizedRoot, loadedLevel } = await loadNormalizedMiniModel(mini, requestedLevel);
        if (
          disposed ||
          entry.lodSwapToken !== token ||
          entry.group.userData.buildToken !== buildToken ||
          miniEntries.get(mini.id) !== entry
        ) {
          return;
        }

        const previousVisual = entry.animVisual;
        if (entry.isFrozenStatic) {
          setStaticSubtreeFrozen(entry.group, false);
          entry.isFrozenStatic = false;
        }
        if (propBatcher.isPropBatched(mini.id)) {
          propBatcher.clear();
        }
        entry.group.add(normalizedRoot);
        normalizedRoot.traverse((child) => {
          child.userData.miniId = mini.id;
        });
        entry.animVisual = normalizedRoot;
        entry.animControl = undefined;
        entry.lodLevel = loadedLevel;
        collectHouseRoofAndDoors(normalizedRoot, entry, mini);
        entry.shoulderBox = undefined;
        entry.shoulderBoxKey = undefined;
        entry.shoulderBoxX = undefined;
        entry.camOccBox = undefined;
        entry.camOccBoxKey = undefined;
        entry.camOccBoxX = undefined;
        syncEntryIndexes(mini.id, entry, mini);
        if (mini.isPropOnly) {
          movingPropEntries.set(mini.id, entry);
          propBatchesDirty = true;
          propShadowsDirty = true;
        }
        perfLodSwapsCount += 1;
        if (perfLodSwapNames.length < 4) {
          perfLodSwapNames.push(`${mini.name}:${loadedLevel}`);
        }
        disposeMiningRock(previousVisual);
        if (previousVisual) entry.group.remove(previousVisual);

        const isCurrentlySelected =
          propsRef.current.role === 'gm' && propsRef.current.toolMode !== 'game' &&
          (propsRef.current.selectedMiniId === mini.id ||
            (propsRef.current.selectedMiniIds || []).includes(mini.id));
        if (isCurrentlySelected) {
          applyMeshSelectionGlow(entry.group, true, 0x34d399, 0.48);
        }
        markShadowsDirty();
      } catch (error) {
        console.warn(`Nao foi possivel trocar LOD de ${mini.name}:`, error);
      } finally {
        if (entry.lodSwapToken === token) entry.lodSwapPending = false;
      }
    };

    const disposeMiniSubtree = (
      root: THREE.Object3D,
      includeRing: boolean,
      inheritedOwned = false
    ) => {
      if (root.userData.isTerrainProp) return disposeTerrainProp(root);
      if (root.userData.isSelectionRing && !includeRing) return;
      const ownedHere =
        inheritedOwned ||
        Boolean(
          root.userData.isHitbox ||
          root.userData.isShadow ||
          root.userData.isMiniBase ||
          root.userData.isSelectionRing ||
          root.userData.isLoadingMarker ||
          root.userData.isOwnedPropAddon
        );
      if (root instanceof THREE.Mesh || root instanceof THREE.LineSegments) {
        if (ownedHere && !root.userData.isSharedHitbox) {
          root.geometry?.dispose();
        }
        const mats = Array.isArray(root.material) ? root.material : [root.material];
        mats.forEach((m) => {
          if (
            m &&
            !m.userData?.__sharedMaterial &&
            (ownedHere || root.userData.__glowMaterialCloned || m.userData?.__clonedMaterial)
          ) {
            m.dispose();
          }
        });
      }
      for (const child of root.children) {
        disposeMiniSubtree(child, includeRing, ownedHere);
      }
    };

    const buildMiniGroup = async (
      mini: MiniatureData,
      containerGroup: THREE.Group,
      loadPriority = 1,
      distSq = 0
    ) => {
      const buildToken = (Number(containerGroup.userData.buildToken) || 0) + 1;
      containerGroup.userData.buildToken = buildToken;
      const existingEntry = miniEntries.get(mini.id);
      if (existingEntry) {
        if (existingEntry.isFrozenStatic) {
          setStaticSubtreeFrozen(containerGroup, false);
          existingEntry.isFrozenStatic = false;
        }
        if (propBatcher.isPropBatched(mini.id)) {
          propBatcher.clear();
          propBatchesDirty = true;
        }
      }
      if (existingEntry?.animControl?.mixer) {
        existingEntry.animControl.mixer.stopAllAction();
        existingEntry.animControl.mixer.uncacheRoot(containerGroup);
      }
      const isGiantDragon = isQuaterniusDragonUrl(mini.remoteUrl || mini.assetId);
      const visualFootprint = isGiantDragon
        ? (Math.max(4, mini.footprint) as MiniatureData['footprint'])
        : mini.footprint;

      // Clear previous children except selectionRing
      for (let i = containerGroup.children.length - 1; i >= 0; i--) {
        const ch = containerGroup.children[i];
        if (!ch.userData.isSelectionRing) {
          disposeMiningRock(ch);
          disposeMiniSubtree(ch, false);
          containerGroup.remove(ch);
        }
      }

      if (existingEntry) {
        existingEntry.propShadowSize = mini.isPropOnly ? visualFootprint * TILE_SIZE * 1.15 : undefined;
        propShadowsDirty = true;
      }
      if (!mini.isPropOnly) {
        containerGroup.add(createContactShadow(textures.contactShadowMap, visualFootprint));
      }

      // Hitbox cilíndrica compartilhada para cliques confiáveis em modelos 3D finos
      const hitboxRadius = Math.max(0.36, visualFootprint * TILE_SIZE * 0.44);
      const hitboxHeight = Math.max(1.4, visualFootprint * 1.6);
      const hitbox = new THREE.Mesh(sharedHitboxGeo, sharedHitboxMat);
      hitbox.scale.set(hitboxRadius, hitboxHeight, hitboxRadius);
      hitbox.position.y = 0;
      hitbox.userData.miniId = mini.id;
      hitbox.userData.isHitbox = true;
      hitbox.userData.isSharedHitbox = true;
      containerGroup.add(hitbox);

      if (mini.showBase && !mini.isPropOnly && mini.format !== 'image') {
        const base = createMiniBase(visualFootprint, mini.color, mini.baseStyle || 'rune');
        base.userData.isMiniBase = true;
        containerGroup.add(base);
      }

      if (mini.format === 'builtin' && !isGiantDragon) {
        const wildlifeMatch = (mini.remoteUrl || '').match(/^wildlife:(bird|fish):(\d+)$/i);
        const procMatch = (mini.remoteUrl || '').match(/^proc:([a-z0-9_-]+)$/i);
        if (mini.embeddedArrow) {
          const shaft = archery.embedded(mini.embeddedArrow.pitch, mini.embeddedArrow.ornate);
          shaft.traverse(child => { child.userData.miniId = mini.id; });
          containerGroup.add(shaft);
          const entry = miniEntries.get(mini.id);
          if (entry) {
            entry.animVisual = shaft;
            entry.loadingQueued = false;
            entry.lodLevel = 'high';
            syncEntryIndexes(mini.id, entry, mini);
          }
        } else if (wildlifeMatch) {
          const wKind = wildlifeMatch[1].toLowerCase() as 'bird' | 'fish';
          const wSlot = Number(wildlifeMatch[2]) || 0;
          const drop = mini.wildlifeDrop;
          const created = wKind === 'bird' ? wildlife.bird(wSlot) : wildlife.fish(wSlot);
          const builtGroup = created.group;
          builtGroup.scale.multiplyScalar(mini.scaleMultiplier || 1);
          if (drop?.arrow) {
            const shaft = archery.embedded(drop.arrow.pitch,drop.arrow.ornate);
            shaft.rotation.order = 'YXZ';
            shaft.rotation.y = drop.arrow.yaw;
            // Preserve arrow length across different species and body sizes.
            shaft.scale.setScalar(1 / builtGroup.scale.x);
            builtGroup.add(shaft);
          }
          builtGroup.traverse((child) => {
            child.userData.miniId = mini.id;
          });
          containerGroup.add(builtGroup);
          const landTile = propsRef.current.roomState?.tiles?.[tileKey(Math.round(mini.x), Math.round(mini.z))];
          const inWater = landTile?.terrain === 'water' && landTile.prop !== 'bridge';
          const elapsedSinceDrop = drop ? Math.max(0, Date.now() - drop.droppedAt) : 9999;
          const fallMs = drop?.fallMs ?? (wKind === 'bird' ? 850 : 420);
          const startX = drop?.startX ?? mini.x;
          const startY =
            drop?.startY ??
            (wKind === 'fish'
              ? oceanSurfaceY - 0.16
              : getSurfaceYForCoord(propsRef.current.roomState, mini.x, mini.z) + 0.08);
          const startZ = drop?.startZ ?? mini.z;
          if (elapsedSinceDrop < fallMs) {
            containerGroup.position.set(startX, startY, startZ);
          }
          const builtEntry = miniEntries.get(mini.id);
          if (builtEntry) {
            const restYInit = inWater
              ? oceanSurfaceY + 0.04
              : getSurfaceYForCoord(propsRef.current.roomState, mini.x, mini.z) + 0.075;
            const birdPhys =
              wKind === 'bird'
                ? createBirdDropPhysics(startX, startY, startZ, mini.x, mini.z, fallMs)
                : undefined;
            if (birdPhys && elapsedSinceDrop >= fallMs) {
              birdPhys.x = mini.x;
              birdPhys.y = restYInit;
              birdPhys.z = mini.z;
              birdPhys.vx = 0;
              birdPhys.vy = 0;
              birdPhys.vz = 0;
              birdPhys.rotX = 0.22;
              birdPhys.rotZ = 1.42;
              birdPhys.landed = true;
            }
            builtEntry.animVisual = builtGroup;
            builtEntry.animControl = undefined;
            builtEntry.loadingQueued = false;
            builtEntry.lodLevel = 'high';
            builtEntry.wildlifeDropVis = {
              kind: wKind,
              root: builtGroup,
              wingL: 'wingL' in created ? created.wingL : undefined,
              wingR: 'wingR' in created ? created.wingR : undefined,
              tailPivot: 'tailPivot' in created ? created.tailPivot : undefined,
              startX,
              startY,
              startZ,
              startedAt: performance.now() - elapsedSinceDrop,
              fallMs,
              inWater,
              birdPhys,
              // Rest on the opposite flank so the shaft stays above ground.
              rollScale: drop?.arrow
                ? (Math.sin(drop.arrow.yaw)>0 ? -1 : 1) * (Math.PI/2 - .42*Math.sin(drop.arrow.pitch))/1.42
                : 1,
              tiltSide: drop?.arrow && Math.cos(drop.arrow.yaw)<0 ? -1 : 1,
            };
            syncEntryIndexes(mini.id, builtEntry, mini);
            movingPropEntries.set(mini.id, builtEntry);
            propShadowsDirty = true;
          }
        } else if (procMatch) {
          // Fogueiras de mapas salvos antes do espeto usavam o modelo do braseiro.
          const propKind = procMatch[1] === 'brazier' && mini.adventureStation?.kind === 'campfire'
            ? 'campfire' : procMatch[1] as PropKind | 'campfire';
          const built = createTerrainProp(propKind, textures);
          const builtGroup = built.group;
          const scaleMul = mini.scaleMultiplier || 1;
          builtGroup.scale.multiplyScalar(scaleMul);
          // Remove PointLight embutida e usa o pool estável de luzes (zero recompilação de shader!)
          if (built.pointLight) {
            builtGroup.remove(built.pointLight);
          }
          builtGroup.traverse((child) => {
            child.userData.miniId = mini.id;
          });
          containerGroup.add(builtGroup);
          const builtEntry = miniEntries.get(mini.id);
          if (builtEntry) {
            builtEntry.animVisual = builtGroup;
            builtEntry.animControl = undefined;
            builtEntry.loadingQueued = false;
            builtEntry.flameMesh = built.flameMesh;
            builtEntry.spit = built.spit;
            if (built.pointLight) {
              builtEntry.ceilingLightSource = {
                x: mini.x,
                y: BASE_THICKNESS + (built.pointLight.position.y || 0.6) * scaleMul,
                z: mini.z,
                color: built.pointLight.color.getHex(),
                baseIntensity: propKind === 'fireplace' ? 3.8 : 2.9,
                distance: propKind === 'fireplace' ? 11.5 : 8.5,
                decay: 1.6,
              };
            }
            syncEntryIndexes(mini.id, builtEntry, mini);
            if (mini.isPropOnly) {
              movingPropEntries.set(mini.id, builtEntry);
              propBatchesDirty = true;
              propShadowsDirty = true;
            }
          }
        } else {
          const fig = createBuiltinMiniature(
            mini.builtinKind || 'paladin',
            mini.finish,
            mini.color,
            visualFootprint,
            textures.resinBump
          );
          fig.scale.multiplyScalar(mini.scaleMultiplier || 1);
          fig.traverse((child) => {
            child.userData.miniId = mini.id;
          });
          containerGroup.add(fig);
          const builtEntry = miniEntries.get(mini.id);
          if (builtEntry) {
            builtEntry.animVisual = fig;
            builtEntry.animControl = undefined;
            builtEntry.loadingQueued = false;
            builtEntry.lodLevel = 'high';
            syncEntryIndexes(mini.id, builtEntry, mini);
            if (mini.isPropOnly) {
              movingPropEntries.set(mini.id, builtEntry);
              propBatchesDirty = true;
              propShadowsDirty = true;
            }
          }
        }
      } else if (mini.format === 'image' && (mini.assetId || mini.remoteUrl)) {
        const loadingDisc = new THREE.Mesh(
          new THREE.CylinderGeometry(
            0.4 * mini.footprint * TILE_SIZE,
            0.4 * mini.footprint * TILE_SIZE,
            0.06,
            24
          ),
          new THREE.MeshStandardMaterial({
            color: mini.color || '#d97706',
            roughness: 0.4,
            metalness: 0.6,
          })
        );
        loadingDisc.position.y = 0.035;
        containerGroup.add(loadingDisc);

        try {
          const cacheKey = mini.remoteUrl || mini.assetId || mini.id;
          const buf = await fetchAssetBuffer(mini.assetId, mini.remoteUrl);
          if (containerGroup.userData.buildToken !== buildToken) {
            containerGroup.remove(loadingDisc);
            loadingDisc.geometry.dispose();
            loadingDisc.material.dispose();
            return;
          }
          const tazoGroup = await createTazoTokenGroup(buf, cacheKey, {
            footprint: mini.footprint,
            scaleMultiplier: mini.scaleMultiplier,
            color: mini.color,
            finish: mini.finish,
          });
          if (containerGroup.userData.buildToken !== buildToken) {
            containerGroup.remove(loadingDisc);
            loadingDisc.geometry.dispose();
            loadingDisc.material.dispose();
            return;
          }
          containerGroup.remove(loadingDisc);
          loadingDisc.geometry.dispose();
          loadingDisc.material.dispose();
          containerGroup.add(tazoGroup);
          const tazoEntry = miniEntries.get(mini.id);
          if (tazoEntry) {
            tazoEntry.animVisual = tazoGroup;
            tazoEntry.animControl = undefined;
            tazoEntry.loadingQueued = false;
            syncEntryIndexes(mini.id, tazoEntry, mini);
            if (mini.isPropOnly) {
              movingPropEntries.set(mini.id, tazoEntry);
              propShadowsDirty = true;
            }
          }
          containerGroup.traverse((child) => {
            child.userData.miniId = mini.id;
          });
        } catch (err) {
          containerGroup.remove(loadingDisc);
          loadingDisc.geometry.dispose();
          loadingDisc.material.dispose();
          const failedTazoEntry = miniEntries.get(mini.id);
          if (failedTazoEntry) {
            failedTazoEntry.loadingQueued = false;
          }
          console.error('Erro ao carregar Tazo de imagem:', err);
        }
      } else if (mini.assetId || mini.remoteUrl) {
        const showSpinnerMarker = loadPriority <= 1 || !mini.isPropOnly;
        const loadingPlaceholder = showSpinnerMarker
          ? new THREE.Mesh(
              new THREE.OctahedronGeometry(0.24 * mini.footprint, 0),
              new THREE.MeshStandardMaterial({
                color: 0x38bdf8,
                emissive: 0x0284c7,
                emissiveIntensity: 0.9,
                wireframe: true,
              })
            )
          : null;
        if (loadingPlaceholder) {
          loadingPlaceholder.userData.isLoadingMarker = true;
          loadingPlaceholder.visible = propsRef.current.toolMode !== 'game';
          loadingPlaceholder.position.y = 0.45 * mini.footprint;
          containerGroup.add(loadingPlaceholder);
        }

        const disposePlaceholder = () => {
          if (!loadingPlaceholder) return;
          if (loadingPlaceholder.parent) loadingPlaceholder.parent.remove(loadingPlaceholder);
          loadingPlaceholder.geometry.dispose();
          (loadingPlaceholder.material as THREE.Material).dispose();
        };

        try {
          const requestedLod = getDesiredModelLod(mini, containerGroup);
          const { normalizedRoot, loadedLevel } = await loadNormalizedMiniModel(
            mini,
            requestedLod,
            loadPriority
          );
          if (disposed || containerGroup.userData.buildToken !== buildToken) {
            disposePlaceholder();
            return;
          }

          // Compile os materiais do cenário e do personagem antes de exibi-lo. Evita
          // bloquear o primeiro quadro de movimento esperando os shaders.
          if (renderer.extensions.has('KHR_parallel_shader_compile')) {
            await renderer.compileAsync(normalizedRoot, camera, scene);
          }

          const attachResolved = () => {
            if (disposed || containerGroup.userData.buildToken !== buildToken) {
              disposePlaceholder();
              return;
            }
            disposePlaceholder();
            containerGroup.add(normalizedRoot);
            markShadowsDirty();
            const modelEntry = miniEntries.get(mini.id);
            if (modelEntry) {
              modelEntry.loadingQueued = false;
              modelEntry.unloadedOutOfView = false;
              modelEntry.behindSince = undefined;
              modelEntry.animVisual = normalizedRoot;
              modelEntry.animControl = normalizedRoot.userData?.animControl as MiniAnimationControl | undefined;
              modelEntry.weaponHolster = normalizedRoot.userData?.weaponHolster as WeaponHolsterControl | undefined;
              modelEntry.animControl?.setGaitStyle?.(
                isFeminineCharacter([
                  mini.name,
                  mini.assetName,
                  mini.assetId,
                  mini.remoteUrl,
                  mini.aiDescription,
                  String(mini.sheet?.raceOrType || ''),
                  String(mini.sheet?.classOrRole || ''),
                ])
                  ? 1
                  : 0
              );
              modelEntry.lodLevel = loadedLevel;
              collectHouseRoofAndDoors(normalizedRoot, modelEntry, mini);
              modelEntry.shoulderBox = undefined;
              modelEntry.shoulderBoxX = undefined;
              modelEntry.camOccBox = undefined;
              modelEntry.camOccBoxX = undefined;
              syncEntryIndexes(mini.id, modelEntry, mini);
              if (mini.isPropOnly) {
                if (modelEntry.isFrozenStatic) {
                  setStaticSubtreeFrozen(containerGroup, false);
                  modelEntry.isFrozenStatic = false;
                }
                movingPropEntries.set(mini.id, modelEntry);
                propBatchesDirty = true;
                propShadowsDirty = true;
              }
            }
            containerGroup.traverse((child) => {
              child.userData.miniId = mini.id;
            });
            const isCurrentlySelected =
              propsRef.current.role === 'gm' && propsRef.current.toolMode !== 'game' &&
              (propsRef.current.selectedMiniId === mini.id ||
                (propsRef.current.selectedMiniIds || []).includes(mini.id));
            if (isCurrentlySelected) {
              applyMeshSelectionGlow(
                containerGroup,
                true,
                mini.isPropOnly ? 0x34d399 : 0xfbbf24,
                0.48
              );
            }
          };

          if (loadPriority === 0) {
            attachResolved();
          } else {
            pendingMountQueue.push({
              id: mini.id,
              buildToken,
              priority: loadPriority,
              distSq,
              run: attachResolved,
            });
          }
        } catch (err) {
          console.error('Erro ao carregar miniatura 3D:', err);
          disposePlaceholder();
          if (disposed || containerGroup.userData.buildToken !== buildToken) return;
          const fallback = createBuiltinMiniature(
            'paladin',
            mini.finish,
            mini.color,
            mini.footprint,
            textures.resinBump
          );
          containerGroup.add(fallback);
          const fallbackEntry = miniEntries.get(mini.id);
          if (fallbackEntry) {
            fallbackEntry.animVisual = fallback;
            fallbackEntry.animControl = undefined;
            fallbackEntry.loadingQueued = false;
          }
          containerGroup.traverse((child) => {
            child.userData.miniId = mini.id;
          });
        }
      }

      containerGroup.traverse((child) => {
        child.userData.miniId = mini.id;
      });
    };

    let lastSyncedSceneId: string | undefined = propsRef.current.roomState?.activeSceneId;
    let rolling: ReturnType<typeof startRoll> | null = null;
    let pendingRollId: string | null = null;
    let gameMoveDirty = false;
    let gameMoveDirtyId: string | null = null;

    const syncMinis = (state: RoomState) => {
      const syncStart = performance.now();
      const sceneChanged = Boolean(
        state.activeSceneId && lastSyncedSceneId && state.activeSceneId !== lastSyncedSceneId
      );
      if (state.activeSceneId) {
        lastSyncedSceneId = state.activeSceneId;
      }
      if (sceneChanged) {
        gameMoveDirty = false;
        gameMoveDirtyId = null;
        pendingBuildQueue.length = 0;
        pendingMountQueue.length = 0;
        followCamKey = null;
        gameCameraFollowId = null;
        propBatcher.clear();
        propBatchesDirty = true;
        propShadowsDirty = true;
      }
      const minisMap = state.miniatures;

      // Verifica em O(N) ultra-leve se algum prop mudou/entrou/saiu.
      // Quando só personagens andam/correm no Modo Game, pulamos trabalho pesado
      // de topologia (pool de luzes, chaves de cache, empilhamento O(N²) e varredura de deleção).
      let propsTopologyChanged = sceneChanged;
      let hasNewMini = false;
      let totalInState = 0;
      for (const id in minisMap) {
        totalInState += 1;
        const mini = minisMap[id];
        const ex = miniEntries.get(id);
        if (!ex) {
          hasNewMini = true;
          propsTopologyChanged = true;
        } else if (mini.isPropOnly && (ex.lastMiniRef !== mini || ex.lastTilesRef !== state.tiles)) {
          propsTopologyChanged = true;
        }
      }
      const hasRemovedMini = totalInState !== miniEntries.size || hasNewMini;
      if (hasRemovedMini) {
        propsTopologyChanged = true;
      }

      if (propsTopologyChanged || !didInitialEnvSync) {
        syncTileLightPoolSize(state);
        setActiveSceneModelKeys(minisMap);
      }

      const { selectedMiniId: curSelId, userName: curUser, toolMode: curToolMode } = propsRef.current;
      let focusHero: MiniatureData | undefined;
      let focusX = controls.target.x;
      let focusZ = controls.target.z;
      if (hasNewMini || propsTopologyChanged) {
        focusHero =
          (curSelId && minisMap[curSelId] && !minisMap[curSelId].isPropOnly ? minisMap[curSelId] : undefined) ||
          Object.values(minisMap).find(
            (m) =>
              !m.isPropOnly &&
              !m.sheet?.isMonster &&
              m.ownerName !== '__GM__' &&
              (!m.ownerName || m.ownerName.toLowerCase() === curUser.toLowerCase())
          );
        if (focusHero) {
          focusX = focusHero.x;
          focusZ = focusHero.z;
        }
      }

      const getPriorityForMini = (m: MiniatureData) => {
        const dx = m.x - focusX;
        const dz = m.z - focusZ;
        const dSq = dx * dx + dz * dz;
        const isLocalHero = Boolean(
          (focusHero && m.id === focusHero.id) ||
            (!m.isPropOnly &&
              !m.sheet?.isMonster &&
              m.ownerName !== '__GM__' &&
              (!m.ownerName || m.ownerName.toLowerCase() === curUser.toLowerCase()))
        );
        const prio = isLocalHero ? 0 : dSq <= 49 ? 0 : dSq <= 196 ? 1 : 2;
        return { prio, dSq };
      };
      const enqueueBuild = (m: MiniatureData, grp: THREE.Group, targetEntry?: MiniVisualEntry) => {
        const { prio, dSq } = getPriorityForMini(m);
        if (targetEntry) {
          targetEntry.unloadedOutOfView = false;
          targetEntry.loadingQueued = true;
          targetEntry.behindSince = undefined;
          grp.visible = true;
        }
        if (prio === 0 || m.format === 'builtin') {
          void buildMiniGroup(m, grp, prio, dSq);
          return;
        }
        for (let qi = pendingBuildQueue.length - 1; qi >= 0; qi -= 1) {
          if (pendingBuildQueue[qi].id === m.id) pendingBuildQueue.splice(qi, 1);
        }
        pendingBuildQueue.push({ id: m.id, mini: m, group: grp, priority: prio, distSq: dSq });
      };

      const seen = hasRemovedMini ? new Set<string>() : null;
      let needsEnvSync = false;

      for (const id in minisMap) {
        const mini = minisMap[id];
        if (seen) seen.add(id);
        const existing = miniEntries.get(id);
        const dragonNeedsRevision = isQuaterniusDragonUrl(mini.remoteUrl || mini.assetId);
        // Fast-path O(1): objeto idêntico e terreno/props inalterados -> nada a sincronizar!
        if (
          existing &&
          !sceneChanged &&
          existing.lastMiniRef === mini &&
          existing.lastTilesRef === state.tiles &&
          (!dragonNeedsRevision || existing.signature.endsWith(':dragon-rig-large-v2')) &&
          (!mini.isPropOnly || !propsTopologyChanged)
        ) {
          continue;
        }
        // Todo ser vivo participa das animacoes, inclusive monstros e atores do Mestre.
        const isCharacter = !mini.isPropOnly;
        let rigSig: string;
        if (existing && existing.lastRigRef === mini.rigConfig) {
          rigSig = existing.lastRigSig || '';
        } else {
          rigSig = mini.rigConfig ? JSON.stringify(mini.rigConfig) : '';
        }
        let modularSig: string;
        if (existing && existing.lastModularRef === mini.modularEquipment) {
          modularSig = existing.lastModularSig || '';
        } else {
          modularSig = mini.modularEquipment ? JSON.stringify(mini.modularEquipment) : '';
        }
        const humanoidRigEnabled = shouldUseHumanoidRig(mini);
        const visualRevision = dragonNeedsRevision ? 'dragon-rig-large-v2' : '';
        const visualSig = `${mini.format}:${mini.builtinKind}:${mini.assetId}:${mini.remoteUrl || ''}:${mini.footprint}:${mini.scaleMultiplier}:${mini.fixZUp}:${mini.modelRotX || 0}:${mini.modelRotY || 0}:${mini.modelRotZ || 0}:${mini.showBase}:${mini.baseStyle || 'rune'}:${mini.color}:${mini.finish}:${mini.isPropOnly}:${Boolean(mini.sheet?.isMonster)}:${humanoidRigEnabled}:${rigSig}:${modularSig}:${hasSheetAxe(mini)}:${visualRevision}`;
        // Micro-deslocamento determinístico invisível (~1-3mm) para props evitarem Z-fighting em cantos/paredes encostadas
        let idHash = 0;
        for (let hi = 0; hi < id.length; hi += 1) {
          idHash = ((idHash << 5) - idHash + id.charCodeAt(hi)) | 0;
        }
        const zfY = mini.isPropOnly ? ((idHash & 31) - 16) * 0.00025 : 0;
        const zfX = mini.isPropOnly ? (((idHash >> 5) & 15) - 8) * 0.00025 : 0;
        const zfZ = mini.isPropOnly ? (((idHash >> 9) & 15) - 8) * 0.00025 : 0;
        const targetX = mini.x + zfX;
        const targetZ = mini.z + zfZ;
        const stackOffsetY = !isCharacter
          ? getStackedSurfaceOffsetY(state, mini, mini.x, mini.z)
          : 0;
        const targetY = mini.embeddedArrow?.y ?? (isCharacter
          ? getCharacterGroundY(state, mini.x, mini.z)
          : getSurfaceYForCoord(state, mini.x, mini.z) + stackOffsetY + zfY);

        if (existing) {
          existing.lastMiniRef = mini;
          existing.lastTilesRef = state.tiles;
          existing.lastRigRef = mini.rigConfig;
          existing.lastRigSig = rigSig;
          existing.lastModularRef = mini.modularEquipment;
          existing.lastModularSig = modularSig;
          const nextPose: MiniVisualEntry['pose'] =
            mini.pose === 'lying' || mini.pose === 'sitting' || mini.pose === 'crouching'
              ? mini.pose
              : 'standing';
          const nextRestingOnId = mini.restingOnId ?? null;
          const poseOrSupportChanged =
            nextPose !== existing.pose || nextRestingOnId !== (existing.restingOnId ?? null);
          const nowPerf = performance.now();
          const isActivelyDrivenLocally =
            !sceneChanged &&
            !poseOrSupportChanged &&
            !mini.dead &&
            isCharacter &&
            ((existing.drivenUntil ?? 0) > nowPerf || gameMoveDirtyId === id);
          const stepDistFromExisting = Math.hypot(targetX - existing.targetX, targetZ - existing.targetZ);
          const teleported =
            sceneChanged || (!isActivelyDrivenLocally && isCharacter && stepDistFromExisting > 3.2);
          if (poseOrSupportChanged || teleported) {
            if (rolling?.id === id) rolling = null;
            if (pendingRollId === id) pendingRollId = null;
            // Entrar/sair de cadeira/cama ou atravessar portal sempre vence movimento imperativo recente
            existing.imperativeUntil = 0;
            existing.drivenUntil = 0;
            existing.drivenRotUntil = 0;
            existing.drivenSpeed = undefined;
            existing.moveSpeed = undefined;
            if (nextPose === 'sitting' || nextPose === 'lying' || teleported) {
              existing.walkHoldTimer = 0;
              existing.walkBlend = 0;
            }
          }
          const staleImperative =
            !poseOrSupportChanged &&
            !teleported &&
            (isActivelyDrivenLocally ||
              ((existing.imperativeUntil ?? 0) > nowPerf && stepDistFromExisting <= 2.2));
          const moved =
            !staleImperative &&
            (Math.abs(existing.targetX - targetX) > 0.01 ||
              Math.abs(existing.targetZ - targetZ) > 0.01);
          if (moved && mini.isPropOnly) {
            needsEnvSync = true;
            existing.shoulderBox = undefined;
            existing.shoulderBoxKey = undefined;
            existing.shoulderBoxX = undefined;
            existing.camOccBox = undefined;
            existing.camOccBoxX = undefined;
            unfreezeStaticProp(id, existing);
            propShadowsDirty = true;
          }
          if (!staleImperative) {
            let rotationChange = mini.rotationY - existing.targetRotY;
            while (rotationChange > Math.PI) rotationChange -= Math.PI * 2;
            while (rotationChange < -Math.PI) rotationChange += Math.PI * 2;
            if (Math.abs(rotationChange) > 0.01) {
              // Q/E (ou qualquer rotacao enviada pela sala) sempre vence a
              // orientacao ambiente e permanece livre ate o ator se mover.
              existing.manualFacingOverride = true;
              existing.conversationPartnerId = undefined;
              existing.ambientFacingY = undefined;
              if (mini.isPropOnly) {
                unfreezeStaticProp(id, existing);
                existing.shoulderBox = undefined;
                existing.shoulderBoxX = undefined;
              }
            }
            if (mini.isPropOnly && Math.abs(existing.targetY - targetY) > 0.005) {
              unfreezeStaticProp(id, existing);
              propShadowsDirty = true;
            }
            if (moved && isCharacter && !teleported && nextPose !== 'sitting' && nextPose !== 'lying') {
              const nowT = performance.now();
              const stepDist = stepDistFromExisting;
              const gap = nowT - (existing.lastTargetAt ?? 0);
              existing.lastTargetAt = nowT;
              if (existing.drivenSpeed && (existing.drivenUntil ?? 0) > nowT && stepDist <= 3.2) {
                // Personagem pilotado aqui: usa a velocidade exata, não a medida
                // pelo intervalo entre pacotes (que oscila e dava trancos).
                existing.moveSpeed = existing.drivenSpeed;
              } else if (stepDist <= 2.4 && gap >= 40 && gap <= 1200) {
                const measured = Math.min(9, Math.max(1.5, (stepDist / gap) * 1000));
                existing.moveSpeed = existing.moveSpeed
                  ? existing.moveSpeed * 0.4 + measured * 0.6
                  : measured;
              } else if (stepDist <= 2.4 && !existing.moveSpeed) {
                existing.moveSpeed = 2.1;
              } else if (stepDist > 3.2) {
                existing.moveSpeed = undefined; // teleporte / portal
              }
            }
            if (stepDistFromExisting > 2.2 || teleported) {
              existing.imperativeUntil = 0;
            }
            existing.targetX = targetX;
            existing.targetZ = targetZ;
            existing.targetY = targetY;
            existing.targetRotY = mini.rotationY;
            if (teleported) {
              existing.group.position.set(targetX, targetY, targetZ);
              existing.group.rotation.y = mini.rotationY;
              existing.hopProgress = 1;
              if (gameCameraFollowId === id) {
                gameCameraYaw = mini.rotationY;
              }
            }
          }
          existing.isCharacter = isCharacter;
          existing.pose = nextPose;
          existing.restingOnId = nextRestingOnId;
          if (mini.actionAnim && mini.actionAnim.seq && mini.actionAnim.seq !== existing.lastActionSeq) {
            existing.lastActionSeq = mini.actionAnim.seq;
            existing.lastEmoteAt = performance.now();
            const kind = mini.actionAnim.kind;
            // Só o cliente que iniciou a ação move a miniatura. Os demais recebem onMoveMini.
            const request = localRollRef?.current;
            if (localRollRef && request?.id === id && request.seq === mini.actionAnim.seq) {
              localRollRef.current = null;
              if (kind === 'roll' && curToolMode === 'game') pendingRollId = id;
            }
            const actionPos: SoundPosition = {
              x: existing.group.position.x,
              y: existing.group.position.y + 1.1,
              z: existing.group.position.z,
            };
            if (kind === 'sheath') {
              existing.alertUntil = 0;
              audioSynth.playWeaponSheath(actionPos, Boolean(mini.weaponsDrawn));
            }
            else if (kind === 'pickup') existing.animControl?.playPickup?.();
            else if (kind === 'consume') {
              const url = mini.actionAnim.drinkUrl;
              if (url) existing.alertUntil = 0;
              audioSynth.playConsume(actionPos, Boolean(url));
              if (url && existing.weaponHolster) existing.weaponHolster.playSip(url);
              else existing.animControl?.playConsume?.();
            }
            else if (kind === 'fishCast' || kind === 'fishReel' || kind === 'hunt' || kind === 'skin' || kind === 'mine' || kind === 'forage' || kind === 'craft' || kind === 'persuade') {
              if (kind === 'skin') audioSynth.playKnifeCut(actionPos);
              existing.animControl?.playActivity?.(kind);
            }
            else if (kind === 'jump') {
              if (nextPose !== 'sitting' && nextPose !== 'lying' &&
                  !swimWeight(state,mini.x,mini.z,oceanSurfaceY) && beginJump(existing)) {
                existing.animControl?.setAirborne?.(true);
                audioSynth.playJump(actionPos);
              }
            }
            else if (kind === 'roll' || kind === 'dance' || kind === 'interact') {
              if (kind === 'roll') audioSynth.playRoll(actionPos);
              if (existing.bedMotion || poseOrSupportChanged || existing.animControl?.isStandingUp?.()) {
                existing.afterRest = kind;
              } else existing.animControl?.playEmote?.(kind);
            }
          }
          if (moved && nextPose !== 'sitting' && nextPose !== 'lying') {
            existing.manualFacingOverride = false;
            // No modo Tabuleiro o personagem também "pula" como peça; no modo
            // Game o pulo é ignorado e vale a caminhada.
            existing.hopProgress = 0;
            if (existing.isCharacter) {
              existing.walkHoldTimer = 0.26;
            }
          }

          if (existing.signature !== visualSig) {
            existing.signature = visualSig;
            existing.shoulderBox = undefined;
            existing.shoulderBoxKey = undefined;
            existing.shoulderBoxX = undefined;
            existing.camOccBox = undefined;
            existing.camOccBoxX = undefined;
            if (propBatcher.isPropBatched(id)) {
              propBatcher.clear();
            }
            propBatchesDirty = true;
            propShadowsDirty = true;
            needsEnvSync = true;
            layerVisualsDirty = true;
            disposeMiniSubtree(existing.selectionRing, true);
            existing.group.remove(existing.selectionRing);
            const isProp = Boolean(mini.isPropOnly);
            const selectionFootprint = isQuaterniusDragonUrl(mini.remoteUrl || mini.assetId)
              ? Math.max(4, mini.footprint)
              : mini.footprint;
            const selectionRing = createSelectionSlot(
              selectionFootprint * TILE_SIZE,
              isProp ? 0x10b981 : 0xfbbf24
            );
            existing.selectionRing = selectionRing;
            existing.group.add(selectionRing);
            syncEntryIndexes(id, existing, mini);
            enqueueBuild(mini, existing.group, existing);
          } else {
            syncEntryIndexes(id, existing, mini);
          }
        } else {
          needsEnvSync = true;
          layerVisualsDirty = true;
          propBatchesDirty = true;
          propShadowsDirty = true;
          const group = new THREE.Group();
          group.position.set(targetX, targetY, targetZ);
          group.rotation.y = mini.rotationY;

          const isProp = Boolean(mini.isPropOnly);
          const selectionFootprint = isQuaterniusDragonUrl(mini.remoteUrl || mini.assetId)
            ? Math.max(4, mini.footprint)
            : mini.footprint;
          const selectionRing = createSelectionSlot(
            selectionFootprint * TILE_SIZE,
            isProp ? 0x10b981 : 0xfbbf24
          );
          group.add(selectionRing);

          minisRoot.add(group);
          markShadowsDirty();
          const entry: MiniVisualEntry = {
            group,
            targetX,
            targetZ,
            targetY,
            targetRotY: mini.rotationY,
            hopProgress: 1,
            isCharacter,
            walkPhase: 0,
            walkBlend: 0,
            walkHoldTimer: 0,
            idleElapsed: (Math.abs(idHash) % 1500) / 1000,
            idleGestureElapsed: 0,
            idleGestureStyle: Math.abs(idHash) % 3,
            idleBreathOffset: (Math.abs(idHash) % 628) / 100,
            pose:
              mini.pose === 'lying' || mini.pose === 'sitting' || mini.pose === 'crouching'
                ? mini.pose
                : 'standing',
            restingOnId: mini.restingOnId ?? null,
            lastActionSeq: mini.actionAnim?.seq,
            manualFacingOverride: false,
            lastMiniRef: mini,
            lastTilesRef: state.tiles,
            lastRigRef: mini.rigConfig,
            lastRigSig: rigSig,
            lastModularRef: mini.modularEquipment,
            lastModularSig: modularSig,
            signature: visualSig,
            selectionRing,
          };
          miniEntries.set(id, entry);
          syncEntryIndexes(id, entry, mini);
          if (isProp) movingPropEntries.set(id, entry);
          enqueueBuild(mini, group, entry);
        }
      }

      if (seen) {
        for (const [id, entry] of miniEntries.entries()) {
          if (!seen.has(id)) {
            needsEnvSync = true;
            if (propBatcher.isPropBatched(id)) {
              propBatcher.clear();
            }
            propBatchesDirty = true;
            propShadowsDirty = true;
            for (let qi = pendingBuildQueue.length - 1; qi >= 0; qi -= 1) {
              if (pendingBuildQueue[qi].id === id) pendingBuildQueue.splice(qi, 1);
            }
            for (let qi = pendingMountQueue.length - 1; qi >= 0; qi -= 1) {
              if (pendingMountQueue[qi].id === id) pendingMountQueue.splice(qi, 1);
            }
            const stopAllAction = entry.animControl?.mixer?.stopAllAction;
            if (typeof stopAllAction === 'function') {
              stopAllAction.call(entry.animControl?.mixer);
              entry.animControl?.mixer?.uncacheRoot?.(entry.group);
            }
            disposeMiningRock(entry.animVisual);
            disposeMiniSubtree(entry.group, true);
            minisRoot.remove(entry.group);
            miniEntries.delete(id);
            removeEntryFromIndexes(id);
            markShadowsDirty();
          }
        }
      }

      if (needsEnvSync || !didInitialEnvSync) {
        didInitialEnvSync = true;
        rebuildAmbientWildlife(state);
        rebuildOuterWorld(state);
        cachedTreeAnchors = Object.values(state.miniatures || {})
          .filter(
            (mini) =>
              mini.isPropOnly &&
              /q-nature-(tree|pine)/i.test(`${mini.assetId || ''} ${mini.assetName || ''} ${mini.name || ''}`)
          )
          .map((mini) => ({ x: mini.x, z: mini.z }));
      }
      perfSyncMinisCount += 1;
      perfSyncMinisMs += performance.now() - syncStart;
    };

    const syncAnnotations = (
      state: RoomState,
      activeRole: Role,
      activeAnnId: string | null
    ) => {
      const seen = new Set<string>();
      const maxAniso = renderer.capabilities.getMaxAnisotropy();

      for (const [id, ann] of Object.entries(state.annotations || {})) {
        if (activeRole === 'player' && ann.gmOnly) continue;
        seen.add(id);

        const isSel = activeAnnId === id;
        const surfY = getSurfaceYForCoord(state, ann.x, ann.z);
        const sig = `${ann.kind}:${ann.x}:${ann.z}:${surfY}:${ann.radius}:${ann.rotationY}:${ann.color}:${ann.label}:${ann.targetMapName || ''}:${ann.gmOnly}:${isSel}`;

        const existing = annotationEntries.get(id);
        if (existing && existing.signature === sig) continue;

        if (existing) {
          annotationsRoot.remove(existing.group);
          annotationEntries.delete(id);
        }

        const built = createAnnotationVisual(ann, maxAniso, isSel);
        built.group.position.set(ann.x, surfY, ann.z);
        built.group.traverse((child) => {
          child.userData.annotationId = id;
        });
        if (isSel && activeRole === 'gm') {
          applyMeshSelectionGlow(built.group, true, 0xfbbf24, 0.72);
        }
        annotationsRoot.add(built.group);
        annotationEntries.set(id, {
          group: built.group,
          signature: sig,
          crystalMesh: built.crystalMesh,
          ringMesh: built.ringMesh,
          portalBeamMesh: built.portalBeamMesh,
          portalWispsGroup: built.portalWispsGroup,
        });
      }

      for (const [id, entry] of annotationEntries.entries()) {
        if (!seen.has(id)) {
          annotationsRoot.remove(entry.group);
          annotationEntries.delete(id);
        }
      }
    };

    const syncLocalRuler = (
      coords: RulerLineCoords | null,
      rule: MeasureRule,
      color: string
    ) => {
      if (!coords) {
        localRulerVisual.setVisible(false);
        return;
      }
      const rs = propsRef.current.roomState;
      const getSurf = (gx: number, gz: number) => getSurfaceYForCoord(rs, gx, gz);
      localRulerVisual.setVisible(true);
      localRulerVisual.update({
        startX: coords.startX,
        startZ: coords.startZ,
        startY: getSurf(coords.startX, coords.startZ),
        endX: coords.endX,
        endZ: coords.endZ,
        endY: getSurf(coords.endX, coords.endZ),
        startElev: getElevationForCoord(rs, coords.startX, coords.startZ),
        endElev: getElevationForCoord(rs, coords.endX, coords.endZ),
        rule,
        color: color || '#22d3ee',
        getSurfaceY: getSurf,
      });
    };

    const syncRemoteRulers = (rulers: Record<string, RulerMeasurement> | undefined) => {
      const activeIds = new Set<string>();
      const rs = propsRef.current.roomState;
      const getSurf = (gx: number, gz: number) => getSurfaceYForCoord(rs, gx, gz);

      if (rulers) {
        for (const [uid, r] of Object.entries(rulers)) {
          if (!r.active) continue;
          activeIds.add(uid);
          let handle = remoteRulerVisuals.get(uid);
          if (!handle) {
            handle = createRulerVisual(r.color || '#38bdf8', maxAniso, false);
            remoteRulerVisuals.set(uid, handle);
            remoteRulersRoot.add(handle.group);
          }
          handle.setVisible(true);
          handle.update({
            startX: r.startX,
            startZ: r.startZ,
            startY: getSurf(r.startX, r.startZ),
            endX: r.endX,
            endZ: r.endZ,
            endY: getSurf(r.endX, r.endZ),
            startElev: getElevationForCoord(rs, r.startX, r.startZ),
            endElev: getElevationForCoord(rs, r.endX, r.endZ),
            rule: r.rule,
            color: r.color || '#38bdf8',
            ownerLabel: r.userName,
            getSurfaceY: getSurf,
          });
        }
      }

      for (const [uid, handle] of remoteRulerVisuals.entries()) {
        if (!activeIds.has(uid)) {
          remoteRulersRoot.remove(handle.group);
          handle.dispose();
          remoteRulerVisuals.delete(uid);
        }
      }
    };

    const syncDiceRolls = (rolls: DiceRollEvent[], state: RoomState) => {
      if (state.roomId !== lastDiceRoomId) {
        lastDiceRoomId = state.roomId;
        seenRollIds.clear();
        while (activeDice.length > 0) {
          const old = activeDice.shift()!;
          diceRoot.remove(old.visual.group);
          old.visual.dispose();
        }
        for (const r of rolls) {
          if (Date.now() - r.timestamp > 10000) {
            seenRollIds.add(r.id);
          }
        }
      }

      const freshRolls = (rolls || []).slice(0, 4).filter((r) => !seenRollIds.has(r.id));
      // Dados 3D no tabuleiro desativados — rolagens aparecem com ícone do dado no canto superior direito
      for (const roll of freshRolls) {
        seenRollIds.add(roll.id);
      }
      return;
      const boardCols = state.cols || 20;
      const boardRows = state.rows || 20;
      for (const roll of freshRolls.reverse()) {
        seenRollIds.add(roll.id);
        const individualValues =
          Array.isArray(roll.rolls) && roll.rolls.length > 0
            ? roll.rolls.slice(0, 10)
            : [roll.result];

        individualValues.forEach((faceVal, idx) => {
          const singleRoll: DiceRollEvent = {
            ...roll,
            id: `${roll.id}-${idx}`,
            result: faceVal,
            modifier: idx === 0 ? roll.modifier : 0,
            total: individualValues.length > 1 ? faceVal : roll.total,
          };
          const yawJitter = (Math.random() - 0.5) * 0.9;
          const visual = create3DDieInstance(singleRoll, maxAniso, yawJitter);

          const baseCenterX = Math.max(2, Math.min(boardCols - 3, controls.target.x));
          const baseCenterZ = Math.max(2, Math.min(boardRows - 3, controls.target.z));
          const spreadAngle = (idx / Math.max(1, individualValues.length)) * Math.PI * 2;
          const spreadRadius = individualValues.length > 1 ? 1.1 : 0;
          const targetX = Math.max(
            1,
            Math.min(
              boardCols - 2,
              baseCenterX + Math.cos(spreadAngle) * spreadRadius + (Math.random() - 0.5) * 2.0
            )
          );
          const targetZ = Math.max(
            1,
            Math.min(
              boardRows - 2,
              baseCenterZ + Math.sin(spreadAngle) * spreadRadius + (Math.random() - 0.5) * 2.0
            )
          );
          const vx = (Math.random() - 0.5) * 3.4;
          const vz = (Math.random() - 0.5) * 3.4;
          const startX = Math.max(0.5, Math.min(boardCols - 1.5, targetX - vx * 0.55));
          const startZ = Math.max(0.5, Math.min(boardRows - 1.5, targetZ - vz * 0.55));
          const surfY = getSurfaceYForCoord(state, startX, startZ);
          const startY = surfY + 3.1 + Math.random() * 0.6 + idx * 0.18;

          visual.dieMesh.quaternion.setFromEuler(
            new THREE.Euler(
              Math.random() * Math.PI * 2,
              Math.random() * Math.PI * 2,
              Math.random() * Math.PI * 2
            )
          );
          visual.group.position.set(startX, 0, startZ);
          visual.dieMesh.position.y = startY;
          visual.shadowMesh.position.y = surfY + 0.014;
          visual.badgeSprite.visible = false;
          visual.badgeSprite.position.y = surfY + visual.restingOffsetY + 0.62;

          diceRoot.add(visual.group);
          activeDice.push({
            id: singleRoll.id,
            visual,
            x: startX,
            y: startY,
            z: startZ,
            vx,
            vy: -1.4,
            vz,
            spinSpeed: 10 + Math.random() * 6,
            spinAxis: new THREE.Vector3(
              Math.random() - 0.5,
              Math.random() - 0.5,
              Math.random() - 0.5
            ).normalize(),
            bounces: 0,
            settled: false,
            age: 0,
            maxAge: 7.5,
          });
        });

        while (activeDice.length > 14) {
          const oldest = activeDice.shift()!;
          diceRoot.remove(oldest.visual.group);
          oldest.visual.dispose();
        }
      }
    };

    const selectionGlowLight = new THREE.PointLight(0xfbbf24, 0, 8.5, 1.4);
    selectionGlowLight.castShadow = false;
    scene.add(selectionGlowLight);

    const updateSelectionVisuals = (selectedId: string | null, selectedIds?: string[]) => {
      const idSet = new Set(selectedIds || []);
      if (selectedId) idSet.add(selectedId);
      const rs = propsRef.current.roomState;
      const isGm = propsRef.current.role === 'gm' && propsRef.current.toolMode !== 'game';
      const hideRings = propsRef.current.toolMode === 'game';
      let touchedBatchedProp = false;
      miniEntries.forEach((entry, id) => {
        const isSel = idSet.has(id);
        entry.selectionRing.visible = isSel && !hideRings;
        if (entry.selectionRing.visible && !entry.selectionRing.children.length) {
          entry.selectionRing.add(
            createYugiohCornerFrame(entry.selectionRing.userData.size, entry.selectionRing.userData.color)
          );
        }
        const isProp = Boolean(rs?.miniatures?.[id]?.isPropOnly);
        if (isProp && (isSel || propBatcher.isPropBatched(id))) {
          if (isSel && propBatcher.isPropBatched(id)) touchedBatchedProp = true;
        }
        applyMeshSelectionGlow(entry.group, isSel && isGm, isProp ? 0x34d399 : 0xfbbf24, 0.48);
      });
      if (touchedBatchedProp || (isGm && idSet.size > 0)) {
        propBatcher.clear();
        propBatchesDirty = true;
      } else if (!isGm && propEntries.size > 0 && propBatcher.getStats().batchCount === 0) {
        propBatchesDirty = true;
      }
    };

    const focusOnMini = (miniId: string) => {
      const rs = propsRef.current.roomState;
      const mini = rs?.miniatures[miniId];
      if (!mini) return;
      const surfY = getSurfaceYForCoord(rs, mini.x, mini.z);
      cameraTargetLook = new THREE.Vector3(mini.x, surfY + 0.35, mini.z);
      cameraTargetPos = new THREE.Vector3(mini.x + 3.8, surfY + 4.5, mini.z + 4.8);
    };

    // Camera de batalha (estilo RPG de turno): por cima do ombro de quem ataca,
    // olhando para o meio entre ele e o alvo.
    const focusOnAction = (attackerId: string, targetId: string) => {
      const rs = propsRef.current.roomState;
      const a = rs?.miniatures[attackerId];
      const t = rs?.miniatures[targetId];
      if (!a || !t) {
        if (a) focusOnMini(attackerId);
        return;
      }
      const ay = getSurfaceYForCoord(rs, a.x, a.z);
      const ty = getSurfaceYForCoord(rs, t.x, t.z);
      let dx = t.x - a.x;
      let dz = t.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      // Perpendicular para a camera ficar de lado (atras do ombro direito).
      const px = -dz;
      const pz = dx;
      const back = Math.min(5.5, 2.6 + len * 0.35);
      cameraTargetLook = new THREE.Vector3((a.x + t.x) / 2, (ay + ty) / 2 + 0.5, (a.z + t.z) / 2);
      cameraTargetPos = new THREE.Vector3(
        a.x - dx * back + px * 1.8,
        Math.max(ay, ty) + 2.6 + len * 0.25,
        a.z - dz * back + pz * 1.8
      );
    };

    // Baloes de fala dos NPCs: sprite com textura de canvas preso ao grupo
    // da miniatura (anda junto com ela e sempre olha para a camera).
    const activeSpeeches: Array<{
      miniId: string;
      sprite: THREE.Sprite;
      mat: THREE.SpriteMaterial;
      tex: THREE.Texture;
      baseW: number;
      baseH: number;
      born: number;
      until: number;
    }> = [];
    const removeSpeechAt = (index: number) => {
      const sp = activeSpeeches[index];
      sp.sprite.parent?.remove(sp.sprite);
      sp.tex.dispose();
      sp.mat.dispose();
      activeSpeeches.splice(index, 1);
    };
    const showSpeech = (speech: NpcSpeechEvent) => {
      const entry = miniEntries.get(speech.miniId);
      if (!entry || !entry.group.visible) return;
      // Conversa com NPC em andamento: cada fala mantem os dois virados um
      // para o outro um pouco mais.
      if (
        activeNpcInteraction &&
        (speech.miniId === activeNpcInteraction.npcId || speech.miniId === activeNpcInteraction.playerId)
      ) {
        activeNpcInteraction.expiresAt = Math.max(activeNpcInteraction.expiresAt, performance.now() + 10000);
      }
      for (let i = activeSpeeches.length - 1; i >= 0; i -= 1) {
        if (activeSpeeches[i].miniId === speech.miniId) removeSpeechAt(i);
      }

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const font = `${speech.shout ? 'bold ' : ''}34px Georgia, "Times New Roman", serif`;
      ctx.font = font;
      const words = speech.text.split(/\s+/);
      const maxLineW = 460;
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxLineW && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      const padX = 26;
      const padY = 16;
      const lineH = 42;
      const tail = 18;
      const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
      canvas.width = Math.ceil(textW + padX * 2 + 8);
      canvas.height = Math.ceil(lines.length * lineH + padY * 2 + tail + 8);
      ctx.font = font;

      const w = canvas.width - 8;
      const h = canvas.height - tail - 8;
      const x0 = 4;
      const y0 = 4;
      const r = 18;
      ctx.beginPath();
      ctx.moveTo(x0 + r, y0);
      ctx.lineTo(x0 + w - r, y0);
      ctx.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
      ctx.lineTo(x0 + w, y0 + h - r);
      ctx.quadraticCurveTo(x0 + w, y0 + h, x0 + w - r, y0 + h);
      ctx.lineTo(x0 + w / 2 + 14, y0 + h);
      ctx.lineTo(x0 + w / 2, y0 + h + tail);
      ctx.lineTo(x0 + w / 2 - 14, y0 + h);
      ctx.lineTo(x0 + r, y0 + h);
      ctx.quadraticCurveTo(x0, y0 + h, x0, y0 + h - r);
      ctx.lineTo(x0, y0 + r);
      ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
      ctx.closePath();
      const isMusic = speech.text.includes('♪');
      ctx.fillStyle = speech.shout ? '#fff1ee' : isMusic ? '#fef6dc' : '#f7efd8';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = speech.shout ? '#b91c1c' : isMusic ? '#b45309' : '#4a3520';
      ctx.stroke();
      ctx.fillStyle = speech.shout ? '#7f1d1d' : isMusic ? '#78350f' : '#2b1d10';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((l, i) => {
        ctx.fillText(l, x0 + w / 2, y0 + padY + lineH * i + lineH / 2);
      });

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        opacity: 0,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0);
      sprite.renderOrder = 999;

      // Fica logo acima da cabeca do modelo.
      const box = new THREE.Box3().setFromObject(entry.animVisual || entry.group);
      const groupScale = entry.group.scale.y || 1;
      const headY = box.isEmpty() ? 1.6 : box.max.y - entry.group.position.y;
      sprite.position.set(0, (headY + 0.2) / groupScale, 0);
      const pxToWorld = 1 / 190;
      const baseW = (canvas.width * pxToWorld) / groupScale;
      const baseH = (canvas.height * pxToWorld) / groupScale;
      sprite.scale.set(baseW * 0.7, baseH * 0.7, 1);
      entry.group.add(sprite);

      const now = performance.now();
      const duration = Math.min(6500, 2400 + speech.text.length * 55);
      activeSpeeches.push({ miniId: speech.miniId, sprite, mat, tex, baseW, baseH, born: now, until: now + duration });
    };

    const triggerAttackVisual = (effect: AttackEffectEvent) => {
      hunt.reserve(effect,performance.now());
      if (effect.arrow && effect.spell) {
        magic.fire(effect, performance.now());
        audioSynth.playSpell({ x: effect.fromX, y: effect.arrow.fromY, z: effect.fromZ }, effect.spell, false);
        if (!bow.active && effect.attackerId) {
          const casterEntry = miniEntries.get(effect.attackerId);
          if (casterEntry) {
            const sdx = effect.toX - effect.fromX;
            const sdz = effect.toZ - effect.fromZ;
            if (Math.hypot(sdx, sdz) > 0.05) {
              casterEntry.targetRotY = Math.atan2(sdx, sdz);
            }
            casterEntry.animControl?.playAttack();
          }
        }
        return;
      }
      if (effect.arrow) {
        const shooter = effect.attackerId ? propsRef.current.roomState?.miniatures[effect.attackerId] : undefined;
        archery.fire(effect, performance.now(), equippedBow(shooter));
        audioSynth.playBowRelease({ x: effect.fromX, y: effect.arrow.fromY, z: effect.fromZ }, effect.arrow.charge);
        return;
      }
      const state = propsRef.current.roomState;
      const actor = effect.attackerId ? state?.miniatures[effect.attackerId] : undefined;
      const entry = actor && miniEntries.get(actor.id);
      const action = state?.combat?.action;
      const matchingAction = action && action.attackerId === effect.attackerId &&
        action.targetId === effect.targetId ? action : undefined;
      const attackName = effect.attackName ?? matchingAction?.attackName;
      if (actor && entry && isBowAttack(attackName)) {
        const target = effect.targetId && miniEntries.get(effect.targetId);
        const fromY = entry.group.position.y + (entry.animVisual?.userData.heroHeight || 1.38) * .84;
        const toY = target ? target.group.position.y + (target.animVisual?.userData.heroHeight || 1.38) * .62
          : getSurfaceYForCoord(state, effect.toX, effect.toZ) + .85;
        entry.targetRotY = Math.atan2(effect.toX - effect.fromX, effect.toZ - effect.fromZ);
        combatShot = {
          id: actor.id, weapon: equippedBow(actor) || 'bow_recurve', release: performance.now() + 480, fired: false,
          effect: combatArrow(effect, fromY, toY),
        };
        audioSynth.playBowDraw({ x: effect.fromX, y: fromY, z: effect.fromZ }, false);
        return;
      }
      if (entry && isAxeAttack(attackName)) entry.axeUntil = performance.now() + 1350;
      const rs = propsRef.current.roomState;
      const attackerData = effect.attackerId
        ? rs?.miniatures?.[effect.attackerId]
        : Object.values(rs?.miniatures || {}).find(
            (mini) =>
              !mini.isPropOnly &&
              Math.hypot(mini.x - effect.fromX, mini.z - effect.fromZ) <= 1
          );
      const victimData = effect.targetId
        ? rs?.miniatures?.[effect.targetId]
        : Object.values(rs?.miniatures || {}).find(
            (mini) =>
              !mini.isPropOnly &&
              mini.id !== attackerData?.id &&
              Math.hypot(mini.x - effect.toX, mini.z - effect.toZ) <= 1
          );
      const isDragonAttack = Boolean(
        attackerData &&
          (isQuaterniusDragonUrl(attackerData.remoteUrl || attackerData.assetId) ||
            /dragon|dragão/i.test(`${attackerData.name} ${attackerData.assetName || ''}`))
      );
      const attackDist = Math.hypot(effect.toX - effect.fromX, effect.toZ - effect.fromZ);
      const isMagicOrExplosiveAttack =
        isDragonAttack ||
        attackDist > 2.8 ||
        /bola de fogo|fireball|raio|relâmpago|relampago|magia|feitiço|feitico|arcano|sopro|chama|explos/i.test(
          attackName || ''
        );
      if (isMagicOrExplosiveAttack) {
        audioSynth.playAttackExplosion(
          { x: effect.fromX, y: 1.2, z: effect.fromZ },
          { x: effect.toX, y: 0.9, z: effect.toZ }
        );
      } else {
        const weaponId =
          attackerData?.modularEquipment?.rightHandWeapon &&
          attackerData.modularEquipment.rightHandWeapon !== 'none'
            ? attackerData.modularEquipment.rightHandWeapon
            : attackerData?.modularEquipment?.leftHandWeapon;
        const weaponStyle = resolveMeleeWeaponStyle(attackName, weaponId);
        const targetSurface: HitSurface =
          victimData && isTrainingDummy(victimData)
            ? 'wood'
            : victimData?.modularEquipment?.torso === 'ranger' ||
                Boolean(victimData?.modularEquipment?.regalia)
              ? 'armor'
              : 'flesh';
        audioSynth.playMeleeStrike(
          { x: effect.fromX, y: 1.2, z: effect.fromZ },
          { x: effect.toX, y: 1.0, z: effect.toZ },
          weaponStyle,
          targetSurface
        );
      }

      // Animacao dos personagens: quem ataca golpeia, quem leva o golpe reage.
      {
        const nowMs = performance.now();
        const findCharAt = (x: number, z: number) => {
          let best: MiniVisualEntry | undefined;
          let bestD = 0.9;
          miniEntries.forEach((e) => {
            if (!e.isCharacter) return;
            const d = Math.hypot(e.group.position.x - x, e.group.position.z - z);
            if (d < bestD) {
              bestD = d;
              best = e;
            }
          });
          return best;
        };
        const attacker =
          (effect.attackerId ? miniEntries.get(effect.attackerId) : undefined) ||
          findCharAt(effect.fromX, effect.fromZ);
        const victim =
          (effect.targetId ? miniEntries.get(effect.targetId) : undefined) ||
          findCharAt(effect.toX, effect.toZ);
        if (attacker?.animControl) {
          attacker.animControl.playAttack();
          attacker.alertUntil = nowMs + 8000;
        }
        if (victim && victim !== attacker && victim.animControl) {
          victim.alertUntil = nowMs + 8000;
          const hitTarget = victim;
          window.setTimeout(() => hitTarget.animControl?.playHit(), 450);
        }
      }
      const fromY =
        getSurfaceYForCoord(rs, Math.round(effect.fromX), Math.round(effect.fromZ)) +
        (isDragonAttack ? 1.65 : 0.85);
      const toY = getSurfaceYForCoord(rs, Math.round(effect.toX), Math.round(effect.toZ)) + 0.85;
      const start = new THREE.Vector3(effect.fromX, fromY, effect.fromZ);
      const end = new THREE.Vector3(effect.toX, toY, effect.toZ);
      const dir = new THREE.Vector3().subVectors(end, start);
      const dist = Math.max(0.1, dir.length());

      const group = new THREE.Group();
      const disposables: Array<{ dispose: () => void }> = [];

      // Sem linha/raio vermelho rígido: golpe limpo com impacto dourado estilo Clair Obscur
      const beamGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.01, 6);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xf5d07a,
        transparent: true,
        opacity: 0,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.visible = false;
      group.add(beam);
      disposables.push(beamGeo, beamMat);

      // Centelha/rastro dourado discreto apenas em ataques à distância (sem linha vermelha)
      const orbGeo = new THREE.SphereGeometry(dist > 2.6 ? 0.14 : 0.01, 12, 12);
      const orbMat = new THREE.MeshBasicMaterial({
        color: isDragonAttack ? 0xff923d : 0xfde68a,
        transparent: true,
        opacity: dist > 2.6 ? (isDragonAttack ? 1 : 0.92) : 0,
      });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.copy(start);
      orb.visible = dist > 2.6;
      orb.renderOrder = 10;
      group.add(orb);
      disposables.push(orbGeo, orbMat);

      // Golpe físico neutro; ataques do dragão reaproveitam estes volumes como sopro de fogo.
      const fbGeo = new THREE.SphereGeometry(0.01, 6, 6);
      const fireballMat = new THREE.MeshBasicMaterial({
        color: isDragonAttack ? 0xff5f28 : 0xf5c869,
        transparent: true,
        opacity: 0,
      });
      const fireball = new THREE.Mesh(fbGeo, fireballMat);
      fireball.visible = isDragonAttack;
      fireball.position.copy(end);
      fireball.renderOrder = 10;
      fireball.userData.isDragonFlame = isDragonAttack;
      group.add(fireball);
      disposables.push(fbGeo, fireballMat);

      const ringGeo = new THREE.RingGeometry(0.01, 0.02, 6);
      const ringMat = new THREE.MeshBasicMaterial({
        color: isDragonAttack ? 0xffb04f : 0xfef08a,
        transparent: true,
        opacity: 0,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.visible = isDragonAttack;
      ring.position.copy(end);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 10;
      group.add(ring);
      disposables.push(ringGeo, ringMat);

      const light = new THREE.PointLight(isDragonAttack ? 0xff6428 : 0xff7b00, 0, isDragonAttack ? 4.5 : 1);
      light.visible = isDragonAttack;
      light.position.copy(end);
      group.add(light);

      const sparks: Array<{ mesh: THREE.Mesh; vel: THREE.Vector3; mat: THREE.MeshBasicMaterial }> = [];
      if (isDragonAttack) {
        for (let i = 0; i < 9; i++) {
          const emberGeo = new THREE.SphereGeometry(0.018 + Math.random() * 0.018, 6, 5);
          const emberMat = new THREE.MeshBasicMaterial({
            color: i % 3 === 0 ? 0xffd276 : 0xff5a22,
            transparent: true,
            opacity: 0.95,
            toneMapped: false,
          });
          const ember = new THREE.Mesh(emberGeo, emberMat);
          ember.position.copy(end);
          ember.visible = false;
          ember.renderOrder = 10;
          group.add(ember);
          sparks.push({
            mesh: ember,
            vel: new THREE.Vector3(
              (Math.random() - 0.5) * 3.2,
              1.3 + Math.random() * 2.6,
              (Math.random() - 0.5) * 3.2
            ),
            mat: emberMat,
          });
          disposables.push(emberGeo, emberMat);
        }
      }

      attackEffectsRoot.add(group);
      activeAttacks.push({
        group,
        start,
        end,
        beamMat,
        orb,
        orbMat,
        fireball,
        fireballMat,
        ring,
        ringMat,
        light,
        sparks,
        age: 0,
        duration: 0.95,
        disposables,
      });
    };

    const applyCameraPreset = (preset: CameraPreset) => {
      const cx = (boardCols - 1) / 2;
      const cz = (boardRows - 1) / 2;
      const span = Math.max(12, Math.max(boardCols, boardRows));
      if (preset === 'top') {
        cameraTargetPos = new THREE.Vector3(cx, Math.max(18, span * 1.32), cz + 0.05);
        cameraTargetLook = new THREE.Vector3(cx, 0.5, cz);
      } else if (preset === 'dramatic') {
        cameraTargetPos = new THREE.Vector3(cx + span * 0.48, Math.max(6.5, span * 0.42), cz + span * 0.55);
        cameraTargetLook = new THREE.Vector3(cx, 1.0, cz);
      } else {
        cameraTargetPos = new THREE.Vector3(cx + span * 0.6, Math.max(12, span * 0.88), cz + span * 0.72);
        cameraTargetLook = new THREE.Vector3(cx, 0.5, cz);
      }
    };

    const updateLayerVisuals = (layer: 'all' | 'characters' | 'props') => {
      const rs = propsRef.current.roomState;
      if (!rs) return;
      const effectiveLayer: 'all' | 'characters' | 'props' =
        propsRef.current.role === 'gm' ? layer : 'all';
      if (effectiveLayer === 'all' && lastAppliedGmLayer === 'all') return;
      if (effectiveLayer === lastAppliedGmLayer && !layerVisualsDirty) return;
      lastAppliedGmLayer = effectiveLayer;
      layerVisualsDirty = false;
      if (effectiveLayer !== 'all') {
        propBatcher.clear();
      } else {
        propBatchesDirty = true;
      }

      for (const [id, entry] of miniEntries.entries()) {
        const mini = rs.miniatures[id];
        if (!mini) continue;
        const isProp = Boolean(mini.isPropOnly);
        const isDimmed =
          (effectiveLayer === 'props' && !isProp) ||
          (effectiveLayer === 'characters' && isProp);

        const targetOpacity = isDimmed ? 0.32 : 1.0;

        entry.group.traverse((child) => {
          if (
            (child as THREE.Mesh).isMesh &&
            !child.userData?.isSelectionRing &&
            !child.userData?.isHalo &&
            !child.userData?.isShadow
          ) {
            const mesh = child as THREE.Mesh;
            const updateMatOpacity = (mat: THREE.Material) => {
              if (mat.userData.__origTransparent === undefined) {
                mat.userData.__origTransparent = Boolean(mat.transparent);
                mat.userData.__origDepthWrite = mat.depthWrite !== false;
              }
              if (isDimmed) {
                mat.transparent = true;
                mat.opacity = 0.32;
                mat.depthWrite = false;
              } else {
                mat.opacity = 1.0;
                mat.transparent = Boolean(mat.userData.__origTransparent);
                mat.depthWrite = mat.userData.__origDepthWrite !== false;
              }
            };
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach(updateMatOpacity);
            } else if (mesh.material) {
              updateMatOpacity(mesh.material);
            }
          }
        });
      }
    };

    const capturePhoto = () => {
      try {
        const prevHoverVisible = hoverCursor.visible;
        hoverCursor.visible = false;
        renderer.render(scene, camera);
        const dataUrl = renderer.domElement.toDataURL('image/png');
        hoverCursor.visible = prevHoverVisible;
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `rpg-acao-foto-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // ignore screenshot failure
      }
    };

    sceneSyncRef.current = {
      syncTiles,
      syncCollisionOverlays,
      syncMinis,
      syncAnnotations,
      syncLocalRuler,
      syncRemoteRulers,
      syncDiceRolls,
      applyCameraPreset,
      triggerAttackVisual,
      showSpeech,
      syncBoardBounds,
      updateSelectionVisuals,
      updateLayerVisuals,
      syncEnvironment: (env) => {
        syncEnvironment(env);
        const state = propsRef.current.roomState;
        if (state) rebuildOuterWorld(state);
      },
      focusOnMini,
      focusOnAction,
      capturePhoto,
    };

    if (propsRef.current.roomState) {
      syncEnvironment(propsRef.current.roomState.environment);
      syncTiles(propsRef.current.roomState);
      syncMinis(propsRef.current.roomState);
      syncAnnotations(
        propsRef.current.roomState,
        propsRef.current.role,
        propsRef.current.selectedAnnotationId
      );
      syncRemoteRulers(propsRef.current.roomState.rulers);
      syncDiceRolls(propsRef.current.roomState.recentRolls || [], propsRef.current.roomState);
    }
    syncCollisionOverlays(propsRef.current.roomState, showCollisionAreas && role === 'gm');

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting & Pointer Interaction
    let pointerDownPos = { x: 0, y: 0 };
    let pointerDownOnCanvas = false;
    let rightDownPos = { x: 0, y: 0 };
    let isPainting = false;
    let hasPaintDragged = false;
    let isMeasuring = false;
    let isBoxSelecting = false;
    let boxStartCell: { x: number; z: number } | null = null;
    let boxEndCell: { x: number; z: number } | null = null;
    let draggingAnnId: string | null = null;
    let dragAnnMoved = false;
    let lastDraggedAnnKey = '';
    let measureStart: { x: number; z: number } | null = null;
    let lastMeasureEndKey = '';
    let lastPaintedKey = '';
    let lastHoverTime = 0;
    let lastActiveCell: { x: number; z: number } | null = null;

    const updateMouseFromEvent = (e: { clientX: number; clientY: number }) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const raycastGridCell = (floorOnly = false): { x: number; z: number; y: number } | null => {
      _raycaster.setFromCamera(_mouse, camera);
      const targets = floorOnly ? [raycastFloorPlane] : tileRaycastTargets;
      const hits = _raycaster.intersectObjects(targets, true);
      if (hits.length === 0) return null;

      if (!floorOnly) {
        const firstHit = hits[0];
        const instCoords = firstHit.object.userData?.instanceCoords as
          | Array<{ x: number; z: number }>
          | undefined;
        if (instCoords && typeof firstHit.instanceId === 'number' && instCoords[firstHit.instanceId]) {
          const { x: gx, z: gz } = instCoords[firstHit.instanceId];
          return {
            x: gx,
            z: gz,
            y: getSurfaceYForCoord(propsRef.current.roomState, gx, gz),
          };
        }
        if (typeof firstHit.object.userData?.gridX === 'number') {
          const gx = firstHit.object.userData.gridX;
          const gz = firstHit.object.userData.gridZ;
          return {
            x: gx,
            z: gz,
            y: getSurfaceYForCoord(propsRef.current.roomState, gx, gz),
          };
        }
      }
      // Floor plane intersection (clamped to current board dimensions)
      const floorHit = hits.find((h) => h.object === raycastFloorPlane);
      if (floorHit) {
        const gx = Math.max(0, Math.min(boardCols - 1, Math.round(floorHit.point.x)));
        const gz = Math.max(0, Math.min(boardRows - 1, Math.round(floorHit.point.z)));
        return {
          x: gx,
          z: gz,
          y: getSurfaceYForCoord(propsRef.current.roomState, gx, gz),
        };
      }
      return null;
    };

    const raycastMeasurePoint = (
      snapToGrid: boolean
    ): { x: number; z: number; y: number } | null => {
      _raycaster.setFromCamera(_mouse, camera);
      const hits = _raycaster.intersectObjects(tileRaycastTargets, true);
      if (hits.length === 0) return null;

      if (snapToGrid) {
        const cell = raycastGridCell();
        return cell;
      }

      // Exact/quarter-cell sub-grid precision
      const pt = hits[0].point;
      const sx = Math.max(0, Math.min(boardCols - 0.5, Math.round(pt.x * 4) / 4));
      const sz = Math.max(0, Math.min(boardRows - 0.5, Math.round(pt.z * 4) / 4));
      return {
        x: sx,
        z: sz,
        y: getSurfaceYForCoord(propsRef.current.roomState, sx, sz),
      };
    };

    const paintCellAt = (gx: number, gz: number) => {
      lastActiveCell = { x: gx, z: gz };
      const { sculptBrush: brush, onPaintTile: emitPaint } = propsRef.current;
      if (brush.collisionOnly) {
        const existing = propsRef.current.roomState?.tiles[tileKey(gx, gz)];
        if (brush.erase) {
          if (existing?.collision) emitPaint({ ...existing, collision: false });
        } else {
          emitPaint({
            ...(existing || {
              x: gx,
              z: gz,
              terrain: 'void',
              elevation: 0,
              prop: 'none',
              propRotation: 0,
            }),
            collision: true,
            ...(!existing || existing.terrain === 'void' ? { elevation: brush.elevation } : {}),
          });
        }
        audioSynth.playTilePlace();
        return;
      }

      const cell: TileCell = brush.erase
        ? { x: gx, z: gz, terrain: 'void', elevation: 0, prop: 'none', propRotation: 0 }
        : {
            x: gx,
            z: gz,
            terrain: brush.terrain,
            elevation: brush.elevation,
            prop: brush.prop,
            propRotation: brush.propRotation,
          };
      emitPaint(cell);
      audioSynth.playTilePlace();
    };

    const canUserControlMini = (mini: MiniatureData): boolean => {
      const { role: r, userName: u, gmLayer = 'all' } = propsRef.current;
      if (r === 'gm') {
        if (gmLayer === 'characters' && mini.isPropOnly) return false;
        if (gmLayer === 'props' && !mini.isPropOnly) return false;
        return true;
      }
      if (mini.isPropOnly || mini.ownerName === '__GM__' || mini.sheet?.isMonster) return false;
      if (mini.ownerName) {
        return mini.ownerName.toLowerCase() === u.toLowerCase();
      }
      return !mini.sheet?.isMonster && (mini.name.toLowerCase() === u.toLowerCase() || mini.ownerName === '');
    };

    let wasLT = false, wasRT = false;
    let suppressBowClick = false;
    let stickyAim = false;
    let casting = false, previousPadDirection = 0;
    let elementIndex = 0;
    const chosenElements = new Map<string, number>();
    const selectElement = (index: number) => {
      if (!casting || !bow.active) return;
      elementIndex = (index + ELEMENTS.length) % ELEMENTS.length;
      chosenElements.set(bow.active.id, elementIndex);
      propsRef.current.onSelectSpell?.(ELEMENTS[elementIndex]);
      const bar = spellBar.current;
      if (!bar) return;
      bar.querySelectorAll('[data-element]').forEach((node, i) => node.setAttribute('aria-current', String(i === elementIndex)));
    };
    const handleAimKey = (e: KeyboardEvent) => {
      if (bow.active && (e.key === 'Escape' || e.key === 'Enter')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopAim();
        return;
      }
      if (!casting || !bow.active || !/^[1-4]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      selectElement(Number(e.key) - 1);
    };
    const spellWheel = (e: WheelEvent) => {
      if (!casting || !bow.active || !e.deltaY || e.ctrlKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      selectElement(elementIndex + Math.sign(e.deltaY));
    };
    const shotsAvailable = (actor?: MiniatureData) => actor && usesMagic(actor) ? 1 : arrowCount(actor?.inventory);
    const bowActor = () => {
      const p = propsRef.current;
      if (!gameCameraFollowId || p.toolMode !== 'game' || p.isLobby || p.playerPhotoMode ||
          !p.onBowShot || hasBlockingGamepadUi(false)) return;
      const actor = p.roomState?.miniatures?.[gameCameraFollowId];
      const entry = miniEntries.get(gameCameraFollowId);
      if (!canAim(actor) || !canUserControlMini(actor) || !entry?.animVisual || entry.bedMotion ||
          entry.animControl?.isStandingUp?.() || entry.animControl?.isDancing?.()) return;
      const combat = p.roomState?.combat;
      if (combat?.active && (combat.turn?.miniId !== actor.id || combat.turn.attacks ||
          (combat.action && combat.action.stage !== 'done'))) return;
      if (bow.active && (casting !== usesMagic(actor) || bow.active.id !== actor.id || bow.active.scene !== (actor.sceneId || p.roomState?.activeSceneId || 'scene-default'))) return;
      return actor;
    };
    const aimPointer = createAimPointer(renderer.domElement, () => stopAim());
    const startAim = (pad: boolean, sticky = false) => {
      const actor = bowActor();
      if (!actor || bow.active || rolling || gameQuickTurnLeft > 0 ||
          gameMoveKeys.size > Number(gameMoveKeys.has('shift'))) return;
      propsRef.current.onGameManualMove?.();
      gameCameraYaw += gameFreeLookYaw;
      gameFreeLookYaw = 0;
      gameQuickTurnLeft = 0;
      stickyAim = !pad && sticky;
      if (!pad) aimPointer.request();
      bow.begin(actor.id, actor.sceneId || propsRef.current.roomState?.activeSceneId || 'scene-default', pad, performance.now());
      if (stickyAim) {
        isGameLooking = true;
        gameLookLastX = null;
        gameLookLastY = null;
        renderer.domElement.style.cursor = 'none';
      }
      gameHud.update(performance.now(), 'aiming');
      casting = usesMagic(actor);
      const aimEntry = miniEntries.get(actor.id);
      audioSynth.playBowNock(
        aimEntry
          ? { x: aimEntry.group.position.x, y: aimEntry.group.position.y + 1.35, z: aimEntry.group.position.z }
          : { x: actor.x, y: 1.35, z: actor.z },
        casting
      );
      if (aimHud.current) aimHud.current.dataset.pad = String(pad);
      if (aimSwitchHint.current) {
        aimSwitchHint.current.textContent = pad
          ? '← → para trocar'
          : stickyAim
            ? '1–4 ou roda · Esq. lançar · Esc / Dir. sair'
            : '1–4 ou roda do mouse';
      }
      if (spellBar.current) spellBar.current.hidden = !casting;
      if (casting) {
        const controlledSpell = propsRef.current.selectedSpell;
        const controlledIdx = controlledSpell ? ELEMENTS.indexOf(controlledSpell) : -1;
        selectElement(
          controlledIdx >= 0
            ? controlledIdx
            : (chosenElements.get(actor.id) ?? (actor.modularEquipment?.regalia === 'bone' ? 3 : 0))
        );
      }
    };
    const stopAim = () => {
      aimPointer.release();
      if (bow.active && !bow.active.pad) {
        isGameLooking = false;
        gameLookLastX = null;
        gameLookLastY = null;
        renderer.domElement.style.cursor = '';
      }
      stickyAim = false;
      bow.cancel();
      casting = false;
      if (spellBar.current) spellBar.current.hidden = true;
      magic.restore(true);
      archery.restore(true);
      if (aimHud.current) aimHud.current.hidden = true;
    };
    const aimWildlife = (actor: MiniatureData, charge: number, spell?: Spell) => {
      const state = propsRef.current.roomState;
      if (!state) return;
      const size = (actor.footprint || 1)*(actor.scaleMultiplier || 1);
      const fromY = getSurfaceYForCoord(state,actor.x,actor.z)+size*(actor.pose==='crouching' ? .81 : 1.16);
      return hunt.aim(camera.position,camera.getWorldDirection(bowDirection),actor,fromY,charge,spell);
    };
    const releaseArrow = () => {
      const actor = bowActor();
      if (!actor || !bow.active) return stopAim();
      const charge = bow.release(performance.now(), shotsAvailable(actor));
      if (charge === null) return;
      propsRef.current.onBowShot?.({
        attackerId: actor.id, sceneId: bow.active.scene, charge,
        spell: casting ? ELEMENTS[elementIndex] : undefined,
        wildlifeTarget: aimWildlife(actor,charge,casting ? ELEMENTS[elementIndex] : undefined),
        camera: camera.position.toArray(), direction: camera.getWorldDirection(bowDirection).toArray(),
      });
    };
    const magicControlApi = {
      startAim: () => {
        if (bow.active && stickyAim) {
          stopAim();
          return;
        }
        startAim(false, true);
      },
      castForward: (spellOverride?: Spell) => {
        const p = propsRef.current;
        const rs = p.roomState;
        if (!rs || !p.onBowShot || p.isLobby) return;
        const actorId = gameCameraFollowId || p.selectedMiniId;
        const actor = actorId ? rs.miniatures?.[actorId] : undefined;
        if (!actor || !canAim(actor) || !usesMagic(actor) || !canUserControlMini(actor)) return;
        const spell = spellOverride || p.selectedSpell || ELEMENTS[elementIndex] || 'fire';
        const idx = ELEMENTS.indexOf(spell);
        if (idx >= 0) {
          elementIndex = idx;
          chosenElements.set(actor.id, idx);
        }
        const useCamDir = p.toolMode === 'game';
        const camDir = camera.getWorldDirection(bowDirection).toArray() as [number, number, number];
        const camPos = camera.position.toArray() as [number, number, number];
        const payload = buildSpellShotPayload(rs, actor, spell, {
          direction: useCamDir ? camDir : undefined,
          camera: useCamDir ? camPos : undefined,
          charge: 0.85,
        });
        if (useCamDir) payload.wildlifeTarget = aimWildlife(actor,payload.charge,spell);
        p.onBowShot(payload);
      },
    };
    if (magicControlRef) {
      magicControlRef.current = magicControlApi;
    }
    // Pointer Events só sinalizam o primeiro botão pressionado e o último solto.
    const bowMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !bow.active || bow.active.pad) return;
      suppressBowClick = true;
      const actor = bowActor();
      const wasDrawing = bow.drawStart !== null;
      bow.pull(performance.now(), shotsAvailable(actor));
      if (!wasDrawing && bow.drawStart !== null && actor) {
        const entry = miniEntries.get(actor.id);
        const pos = entry
          ? { x: entry.group.position.x, y: entry.group.position.y + 1.35, z: entry.group.position.z }
          : { x: actor.x, y: 1.35, z: actor.z };
        audioSynth.playBowDraw(pos, casting);
      }
    };
    const bowMouseUp = (e: MouseEvent) => {
      if (bow.active && !bow.active.pad) {
        if (e.button === 2 || (!stickyAim && !(e.buttons & 2))) stopAim();
        else if (e.button === 0) releaseArrow();
      }
      if (e.button === 0) suppressBowClick = false;
    };
    // O mouseup pode acontecer fora da janela ou ser consumido por outro painel.
    const checkAimButtons = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (bow.active && !bow.active.pad && !stickyAim && !(e.buttons & 2)) stopAim();
      if (!(e.buttons & 1)) suppressBowClick = false;
    };
    const rotateGameCamera = (deltaX: number, deltaY: number) => {
      if (bow.active) gameCameraYaw -= deltaX * 0.0034;
      else gameFreeLookYaw -= deltaX * 0.0065;
      gameFreeLookPitch = THREE.MathUtils.clamp(
        gameFreeLookPitch + deltaY * (bow.active ? 0.0019 : 0.004),
        bow.active ? -0.82 : -0.42,
        bow.active ? 0.74 : 0.58
      );
    };
    const handleLockedLook = (e: MouseEvent) => {
      if (aimPointer.locked() && isGameLooking && bow.active && !bow.active.pad) {
        rotateGameCamera(e.movementX, e.movementY);
      }
    };
    const handlePointerMove = (e: PointerEvent) => {
      if (propsRef.current.isLobby) return;
      // Modo Game: segurar botão direito permite olhar livremente ao redor do personagem;
      // ao voltar a andar (W/A/S/D), a câmera retorna suavemente para trás do personagem.
      if (propsRef.current.toolMode === 'game' && !propsRef.current.playerPhotoMode) {
        if (isGameLooking && !aimPointer.locked()) {
          const deltaX = e.clientX - (gameLookLastX ?? e.clientX);
          const deltaY = e.clientY - (gameLookLastY ?? e.clientY);
          gameLookLastX = e.clientX;
          gameLookLastY = e.clientY;
          rotateGameCamera(deltaX, deltaY);
        }
        return;
      }
      if (isFpLooking && propsRef.current.followCameraMode === 'first-person') {
        const deltaX = e.clientX - fpLookLastX;
        const deltaY = e.clientY - fpLookLastY;
        fpLookLastX = e.clientX;
        fpLookLastY = e.clientY;
        fpYawOffset -= deltaX * 0.0055;
        fpPitch = THREE.MathUtils.clamp(fpPitch - deltaY * 0.0045, -Math.PI * 0.38, Math.PI * 0.38);
      }
      if (isBoxSelecting && boxStartCell) {
        updateMouseFromEvent(e);
        const cell = raycastGridCell();
        if (cell) {
          boxEndCell = { x: cell.x, z: cell.z };
          updateSelectionArea3D(boxStartCell, boxEndCell);
        }
        return;
      }
      const now = performance.now();
      if (now - lastHoverTime < (isMeasuring ? 16 : 28) && !isPainting) return;
      lastHoverTime = now;

      updateMouseFromEvent(e);

      if (isMeasuring && measureStart && propsRef.current.toolMode === 'measure') {
        const snap = propsRef.current.measureSnap && !e.shiftKey;
        const pt = raycastMeasurePoint(snap);
        if (pt) {
          hoverCursor.visible = true;
          hoverCursor.position.set(pt.x, pt.y + 0.025, pt.z);
          setYugiohFrameColor(hoverCursor, 0x22d3ee);

          const key = `${pt.x},${pt.z}`;
          if (key !== lastMeasureEndKey) {
            lastMeasureEndKey = key;
            const coords: RulerLineCoords = {
              startX: measureStart.x,
              startZ: measureStart.z,
              endX: pt.x,
              endZ: pt.z,
            };
            syncLocalRuler(
              coords,
              propsRef.current.measureRule,
              propsRef.current.userColor || '#22d3ee'
            );
            propsRef.current.onLocalRulerChange(coords, true);
          }
        }
        return;
      }

      const cell =
        propsRef.current.toolMode === 'measure'
          ? raycastMeasurePoint(propsRef.current.measureSnap && !e.shiftKey)
          : raycastGridCell(propsRef.current.toolMode === 'sculpt');
      if (!cell) {
        hoverCursor.visible = false;
        pathLine.visible = false;
        propsRef.current.onHoverInfo(null);
        return;
      }

      if (draggingAnnId && propsRef.current.role === 'gm' && propsRef.current.onUpdateAnnotation) {
        if (!dragAnnMoved && Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
          dragAnnMoved = true;
        }
        if (dragAnnMoved) {
          const k = tileKey(cell.x, cell.z);
          if (k !== lastDraggedAnnKey) {
            lastDraggedAnnKey = k;
            propsRef.current.onUpdateAnnotation(draggingAnnId, { x: cell.x, z: cell.z });
            audioSynth.playCursorMove();
          }
        }
      }

      if (isPainting && propsRef.current.toolMode === 'sculpt' && propsRef.current.role === 'gm') {
        if (!hasPaintDragged && Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) {
          hasPaintDragged = true;
        }
        if (hasPaintDragged) {
          const k = tileKey(cell.x, cell.z);
          if (k !== lastPaintedKey) {
            lastPaintedKey = k;
            paintCellAt(cell.x, cell.z);
          }
        }
      }

      const { toolMode: mode, selectedMiniId: selId, roomState: rs } = propsRef.current;
      hoverCursor.visible = true;
      hoverCursor.position.set(cell.x, cell.y + 0.025, cell.z);
      setYugiohFrameColor(
        hoverCursor,
        mode === 'sculpt'
          ? 0x10b981
          : mode === 'annotate'
          ? 0xa855f7
          : mode === 'measure'
          ? 0x22d3ee
          : mode === 'attack'
          ? 0xf43f5e
          : selId
          ? 0x38bdf8
          : 0xfbbf24
      );

      pathLine.visible = false;
      // Sem linha vermelha atravessando o mapa ao mirar ataque (usa apenas o anel no chão)
      attackAimLine.visible = false;
      propsRef.current.onHoverInfo({ x: cell.x, z: cell.z, distanceCells: null });
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (propsRef.current.isLobby) return;
      if (propsRef.current.playerPhotoMode) {
        controls.enabled = true;
        if (isSpacePanning && e.button === 0) {
          renderer.domElement.style.cursor = 'grabbing';
        }
        return;
      }
      if (isSpacePanning && e.button === 0) {
        controls.enabled = true;
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      if (e.button === 2) {
        rightDownPos = { x: e.clientX, y: e.clientY };
        if (propsRef.current.toolMode === 'game') {
          if (bow.active && stickyAim) {
            stopAim();
            return;
          }
          startAim(false, false);
          isGameLooking = true;
          gameLookLastX = e.clientX;
          gameLookLastY = e.clientY;
          renderer.domElement.style.cursor = bow.active ? 'none' : 'grabbing';
          return;
        }
        if (propsRef.current.followCameraMode === 'first-person') {
          isFpLooking = true;
          fpLookLastX = e.clientX;
          fpLookLastY = e.clientY;
        }
        return;
      }
      if (e.button === 0) {
        pointerDownOnCanvas = true;
        propsRef.current.onDismissContextMenu?.();
      }
      pointerDownPos = { x: e.clientX, y: e.clientY };

      if (
        e.button === 0 &&
        propsRef.current.followCameraMode === 'first-person' &&
        propsRef.current.toolMode === 'interact'
      ) {
        isFpLooking = true;
        fpLookLastX = e.clientX;
        fpLookLastY = e.clientY;
      }

      if (
        e.button === 0 &&
        propsRef.current.toolMode === 'select' &&
        propsRef.current.role === 'gm'
      ) {
        updateMouseFromEvent(e);
        const cell = raycastGridCell();
        if (cell) {
          boxStartCell = { x: cell.x, z: cell.z };
          boxEndCell = { x: cell.x, z: cell.z };
          isBoxSelecting = true;
          controls.enabled = false;
          updateSelectionArea3D(boxStartCell, boxEndCell);
        }
        return;
      }

      if (e.button === 0 && propsRef.current.toolMode === 'measure') {
        controls.enabled = false;
        isMeasuring = true;
        updateMouseFromEvent(e);
        const snap = propsRef.current.measureSnap && !e.shiftKey;
        const pt = raycastMeasurePoint(snap);
        if (pt) {
          measureStart = { x: pt.x, z: pt.z };
          lastMeasureEndKey = `${pt.x},${pt.z}`;
          const coords: RulerLineCoords = {
            startX: pt.x,
            startZ: pt.z,
            endX: pt.x,
            endZ: pt.z,
          };
          syncLocalRuler(
            coords,
            propsRef.current.measureRule,
            propsRef.current.userColor || '#22d3ee'
          );
          propsRef.current.onLocalRulerChange(coords, true);
          audioSynth.playMiniPickup();
        }
        return;
      }

      if (
        e.button === 0 &&
        propsRef.current.toolMode === 'sculpt' &&
        propsRef.current.role === 'gm'
      ) {
        controls.enabled = false;
        isPainting = true;
        hasPaintDragged = false;
        propsRef.current.onSculptStrokeStart?.();
        updateMouseFromEvent(e);
        const cell = raycastGridCell(true);
        if (cell) {
          lastPaintedKey = tileKey(cell.x, cell.z);
          paintCellAt(cell.x, cell.z);
        }
        return;
      }

      if (
        e.button === 0 &&
        propsRef.current.role === 'gm' &&
        (propsRef.current.toolMode === 'interact' || propsRef.current.toolMode === 'annotate') &&
        propsRef.current.onUpdateAnnotation
      ) {
        updateMouseFromEvent(e);
        _raycaster.setFromCamera(_mouse, camera);
        const annObjects = Array.from(annotationEntries.values()).map((v) => v.group);
        const annHits = _raycaster.intersectObjects(annObjects, true);
        if (annHits.length > 0) {
          let hitObj: THREE.Object3D | null = annHits[0].object;
          while (hitObj && !hitObj.userData?.annotationId) {
            hitObj = hitObj.parent;
          }
          const hitAnnId = hitObj?.userData?.annotationId as string | undefined;
          if (hitAnnId) {
            // No modo interagir, respeita miniaturas que estejam na frente
            let blockedByMini = false;
            if (propsRef.current.toolMode === 'interact') {
              const miniObjects = Array.from(miniEntries.values()).map((v) => v.group);
              const miniHits = _raycaster.intersectObjects(miniObjects, true).filter(
                (h) => !h.object.userData?.isShadow && !h.object.userData?.isSelectionRing
              );
              if (miniHits.length > 0 && miniHits[0].distance < annHits[0].distance) {
                blockedByMini = true;
              }
            }
            if (!blockedByMini) {
              isFpLooking = false;
              draggingAnnId = hitAnnId;
              dragAnnMoved = false;
              lastDraggedAnnKey = '';
              controls.enabled = false;
              return;
            }
          }
        }
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const startedOnCanvas = pointerDownOnCanvas;
      if (e.button === 0) pointerDownOnCanvas = false;
      if ((suppressBowClick || bow.active) && e.button === 0) return;
      if (e.button === 2 && bow.active && !bow.active.pad) {
        stopAim();
        return;
      }
      isFpLooking = false;
      if (isGameLooking) {
        isGameLooking = false;
        renderer.domElement.style.cursor = '';
        if (propsRef.current.toolMode !== 'game') controls.enabled = true;
        if (e.button === 2) return;
      }
      if (isBoxSelecting) {
        isBoxSelecting = false;
        controls.enabled = true;
        selectionAreaGroup.visible = false;
        const startC = boxStartCell;
        const endC = boxEndCell || boxStartCell;
        boxStartCell = null;
        boxEndCell = null;

        if (startC && endC) {
          const minX = Math.min(startC.x, endC.x) - 0.55;
          const maxX = Math.max(startC.x, endC.x) + 0.55;
          const minZ = Math.min(startC.z, endC.z) - 0.55;
          const maxZ = Math.max(startC.z, endC.z) + 0.55;
          const rs = propsRef.current.roomState;
          const gmLayer = propsRef.current.gmLayer || 'all';
          const matched: string[] = [];
          miniEntries.forEach((_entry, id) => {
            const m = rs?.miniatures?.[id];
            if (!m) return;
            if (gmLayer === 'characters' && m.isPropOnly) return;
            if (gmLayer === 'props' && !m.isPropOnly) return;
            if (m.x >= minX && m.x <= maxX && m.z >= minZ && m.z <= maxZ) {
              matched.push(id);
            }
          });
          const merged = e.shiftKey
            ? Array.from(new Set([...(propsRef.current.selectedMiniIds || []), ...matched]))
            : matched;
          propsRef.current.onSelectMinis?.(merged);
          propsRef.current.onSelectAnnotation(null);
          if (merged.length > 0) audioSynth.playMiniPickup();
          else audioSynth.playMiniDrop();
        }
        return;
      }

      if (draggingAnnId) {
        const finishedId = draggingAnnId;
        const moved = dragAnnMoved;
        draggingAnnId = null;
        dragAnnMoved = false;
        lastDraggedAnnKey = '';
        controls.enabled = true;
        if (moved) {
          propsRef.current.onSelectAnnotation(finishedId);
          propsRef.current.onSelectMini(null);
          audioSynth.playMiniDrop();
          return;
        }
      }

      if (isMeasuring) {
        isMeasuring = false;
        controls.enabled = true;
        if (measureStart) {
          updateMouseFromEvent(e);
          const snap = propsRef.current.measureSnap && !e.shiftKey;
          const pt = raycastMeasurePoint(snap);
          const endX = pt ? pt.x : measureStart.x;
          const endZ = pt ? pt.z : measureStart.z;
          const coords: RulerLineCoords = {
            startX: measureStart.x,
            startZ: measureStart.z,
            endX,
            endZ,
          };
          syncLocalRuler(
            coords,
            propsRef.current.measureRule,
            propsRef.current.userColor || '#22d3ee'
          );
          propsRef.current.onLocalRulerChange(coords, false);
          measureStart = null;
          lastMeasureEndKey = '';
        }
        return;
      }

      if (isPainting) {
        isPainting = false;
        hasPaintDragged = false;
        lastPaintedKey = '';
        controls.enabled = true;
        propsRef.current.onSculptStrokeEnd?.();
        return;
      }

      if (isSpacePanning) {
        renderer.domElement.style.cursor = 'grab';
      }
      if (propsRef.current.isLobby || propsRef.current.playerPhotoMode || e.button !== 0 || !startedOnCanvas) return;

      const movedDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (movedDist > 6) return; // Usuário estava apenas girando a órbita da câmera

      if (propsRef.current.toolMode === 'sculpt' && propsRef.current.role === 'gm') return;
      if (propsRef.current.toolMode === 'measure') return;

      // Modo de seleção visual da casa de chegada de um portal no mapa destino
      if (propsRef.current.portalPickMode && propsRef.current.onPickPortalCell) {
        updateMouseFromEvent(e);
        const pickedCell = raycastGridCell(true);
        if (pickedCell) {
          propsRef.current.onPickPortalCell(pickedCell.x, pickedCell.z);
          audioSynth.playPortalTeleport();
        }
        return;
      }

      updateMouseFromEvent(e);
      _raycaster.setFromCamera(_mouse, camera);

      // Modo JOGO: clique no chao anda ate la; clique em personagem age sobre ele.
      if (propsRef.current.toolMode === 'game' && propsRef.current.onGameClick && propsRef.current.roomState) {
        const rs = propsRef.current.roomState;
        const charEntries = Array.from(miniEntries.entries()).filter(([id]) => {
          const m = rs.miniatures[id];
          return Boolean(m && !m.isPropOnly);
        });
        const hits = _raycaster.intersectObjects(
          charEntries.map(([, v]) => v.group),
          true
        );
        let gameMiniId: string | undefined;
        for (const hit of hits) {
          if (hit.object.userData?.isShadow || hit.object.userData?.isSelectionRing) continue;
          let obj: THREE.Object3D | null = hit.object;
          while (obj && !obj.userData?.miniId) obj = obj.parent;
          if (obj?.userData?.miniId) {
            gameMiniId = obj.userData.miniId as string;
            break;
          }
        }
        const gameCell = raycastGridCell();
        if (!gameMiniId && gameCell) {
          const matched = Object.values(rs.miniatures).find((m) => {
            if (m.isPropOnly) return false;
            const half = (m.footprint || 1) / 2;
            return Math.abs(gameCell.x - m.x) <= half && Math.abs(gameCell.z - m.z) <= half;
          });
          if (matched) gameMiniId = matched.id;
        }
        if (gameMiniId) {
          const gm = rs.miniatures[gameMiniId];
          propsRef.current.onGameClick({ miniId: gameMiniId, x: gm.x, z: gm.z });
        } else if (gameCell) {
          propsRef.current.onGameClick({ x: gameCell.x, z: gameCell.z });
        }
        return;
      }

      // -1. Modo ATACAR: clicar em um inimigo dispara linha de ataque + explosão
      if (propsRef.current.toolMode === 'attack' && propsRef.current.onTriggerAttack && propsRef.current.roomState) {
        const rs = propsRef.current.roomState;
        const targetEntries = Array.from(miniEntries.entries()).filter(([id]) => {
          const m = rs.miniatures[id];
          return Boolean(m && !m.isPropOnly);
        });
        const hits = _raycaster.intersectObjects(
          targetEntries.map(([, v]) => v.group),
          true
        );
        let targetId: string | undefined;
        for (const hit of hits) {
          if (hit.object.userData?.isShadow || hit.object.userData?.isSelectionRing) continue;
          let obj: THREE.Object3D | null = hit.object;
          while (obj && !obj.userData?.miniId) obj = obj.parent;
          if (obj?.userData?.miniId) {
            targetId = obj.userData.miniId as string;
            break;
          }
        }
        const clickedCell = raycastGridCell();
        if (!targetId && clickedCell) {
          const matched = Object.values(rs.miniatures).find((m) => {
            if (m.isPropOnly) return false;
            const half = (m.footprint || 1) / 2;
            return Math.abs(clickedCell.x - m.x) <= half && Math.abs(clickedCell.z - m.z) <= half;
          });
          if (matched) targetId = matched.id;
        }
        if (targetId || clickedCell) {
          const curSel = propsRef.current.selectedMiniId;
          let attackerId =
            curSel && curSel !== targetId && rs.miniatures[curSel] && !rs.miniatures[curSel].isPropOnly
              ? curSel
              : null;
          if (!attackerId) {
            const curUser = propsRef.current.userName;
            const minis = Object.values(rs.miniatures);
            const owned = minis.find(
              (m) => m.id !== targetId && !m.isPropOnly && !m.sheet?.isMonster && m.ownerName === curUser
            );
            const fallback = minis.find(
              (m) => m.id !== targetId && !m.isPropOnly && !m.sheet?.isMonster
            );
            attackerId = owned?.id || fallback?.id || null;
          }
          if (attackerId) {
            attackAimLine.visible = false;
            const targetMini = targetId ? rs.miniatures[targetId] : undefined;
            propsRef.current.onTriggerAttack(attackerId, {
              targetId,
              x: targetMini ? targetMini.x : clickedCell!.x,
              z: targetMini ? targetMini.z : clickedCell!.z,
            });
          }
        }
        return;
      }

      // 0. Se GM está no modo 'annotate', verifica clique em marcador ou posiciona nova anotação
      if (propsRef.current.toolMode === 'annotate' && propsRef.current.role === 'gm') {
        const annObjects = Array.from(annotationEntries.values()).map((v) => v.group);
        const annHits = _raycaster.intersectObjects(annObjects, true);
        if (annHits.length > 0) {
          let hitObj: THREE.Object3D | null = annHits[0].object;
          while (hitObj && !hitObj.userData?.annotationId) {
            hitObj = hitObj.parent;
          }
          const clickedAnnId = hitObj?.userData?.annotationId as string | undefined;
          if (clickedAnnId) {
            propsRef.current.onSelectAnnotation(
              propsRef.current.selectedAnnotationId === clickedAnnId ? null : clickedAnnId
            );
            audioSynth.playMiniPickup();
            return;
          }
        }
        const cell = raycastGridCell();
        if (cell) {
          propsRef.current.onPlaceAnnotation(cell.x, cell.z);
          audioSynth.playTilePlace();
        }
        return;
      }

      // 1. Verifica se usuário clicou diretamente em uma miniatura (filtrado por camada de seleção do Mestre)
      const isGm = propsRef.current.role === 'gm';
      const gmLayer = propsRef.current.gmLayer || 'all';

      const candidateEntries = Array.from(miniEntries.entries()).filter(([id]) => {
        if (!isGm || gmLayer === 'all') return true;
        const m = propsRef.current.roomState?.miniatures[id];
        if (!m) return true;
        if (gmLayer === 'characters') return !m.isPropOnly;
        if (gmLayer === 'props') return !!m.isPropOnly;
        return true;
      });

      const miniObjects = candidateEntries.map(([, v]) => v.group);
      const miniHits = _raycaster.intersectObjects(miniObjects, true);

      let clickedId: string | undefined;

      if (miniHits.length > 0) {
        // Encontra o primeiro hit válido que NÃO seja sombra ou frame de seleção
        for (const hit of miniHits) {
          if (hit.object.userData?.isShadow || hit.object.userData?.isSelectionRing) {
            continue;
          }
          let hitObj: THREE.Object3D | null = hit.object;
          while (hitObj && !hitObj.userData?.miniId) {
            hitObj = hitObj.parent;
          }
          if (hitObj?.userData?.miniId) {
            clickedId = hitObj.userData.miniId as string;
            break;
          }
        }
      }

      // 1b. Se não pegou na malha direta da miniatura, verifica se o clique foi na célula onde está a miniatura
      if (!clickedId && propsRef.current.roomState) {
        const cell = raycastGridCell();
        if (cell) {
          const allMinis = Object.values(propsRef.current.roomState.miniatures);
          const matched = allMinis.find((m) => {
            if (isGm) {
              if (gmLayer === 'characters' && m.isPropOnly) return false;
              if (gmLayer === 'props' && !m.isPropOnly) return false;
            } else if (!canUserControlMini(m)) {
              return false;
            }
            const half = (m.footprint || 1) / 2;
            const diffX = Math.abs(cell.x - m.x);
            const diffZ = Math.abs(cell.z - m.z);
            return diffX <= half && diffZ <= half;
          });
          if (matched) {
            clickedId = matched.id;
          }
        }
      }

      if (clickedId) {
        if (
          propsRef.current.toolMode === 'interact' &&
          propsRef.current.role === 'player' &&
          propsRef.current.roomState
        ) {
          const rs = propsRef.current.roomState;
          const clickedMini = rs.miniatures[clickedId];
          const playerMini = Object.values(rs.miniatures).find(
            (mini) => !mini.isPropOnly && !mini.aiControlled && canUserControlMini(mini)
          );
          const clickedIsNpc = Boolean(
            clickedMini &&
              !clickedMini.isPropOnly &&
              (clickedMini.ownerName === '__GM__' ||
                clickedMini.sheet?.isMonster ||
                clickedMini.aiControlled)
          );
          if (clickedIsNpc && playerMini && playerMini.id !== clickedId) {
            const distance = Math.hypot(
              clickedMini.x - playerMini.x,
              clickedMini.z - playerMini.z
            );
            activeNpcInteraction =
              distance <= 4.5
                ? {
                    npcId: clickedId,
                    playerId: playerMini.id,
                    expiresAt: performance.now() + 9000,
                  }
                : null;
            if (activeNpcInteraction) {
              propsRef.current.onNpcInteract?.(clickedId, playerMini.id);
            }
          }
        }

        if (e.shiftKey && propsRef.current.role === 'gm' && propsRef.current.onSelectMinis) {
          const curr = propsRef.current.selectedMiniIds || [];
          const exists = curr.includes(clickedId);
          const nextIds = exists ? curr.filter((x) => x !== clickedId) : [...curr, clickedId];
          propsRef.current.onSelectMinis(nextIds);
          propsRef.current.onSelectAnnotation(null);
          audioSynth.playMiniPickup();
          return;
        }
        if (propsRef.current.selectedMiniId === clickedId && (propsRef.current.selectedMiniIds?.length || 0) <= 1) {
          propsRef.current.onSelectMini(null);
          audioSynth.playMiniDrop();
        } else {
          propsRef.current.onSelectMini(clickedId);
          propsRef.current.onSelectAnnotation(null);
          audioSynth.playMiniPickup();
          hoverCursor.scale.set(1.2, 1, 1.2);
          const m = propsRef.current.roomState?.miniatures[clickedId];
          if (m) {
            lastActiveCell = { x: Math.floor(m.x), z: Math.floor(m.z) };
          }
        }
        return;
      }

      // 1b. Se GM clica em anotação existente no modo interagir
      if (propsRef.current.role === 'gm') {
        const annObjects = Array.from(annotationEntries.values()).map((v) => v.group);
        const annHits = _raycaster.intersectObjects(annObjects, true);
        if (annHits.length > 0) {
          let hitObj: THREE.Object3D | null = annHits[0].object;
          while (hitObj && !hitObj.userData?.annotationId) {
            hitObj = hitObj.parent;
          }
          const clickedAnnId = hitObj?.userData?.annotationId as string | undefined;
          if (clickedAnnId) {
            propsRef.current.onSelectAnnotation(clickedAnnId);
            propsRef.current.onSelectMini(null);
            audioSynth.playMiniPickup();
            return;
          }
        }
      }

      // Clicar fora ou em célula vazia desseleciona a miniatura sem movê-la pelo mouse
      const selId = propsRef.current.selectedMiniId;
      if (selId) {
        propsRef.current.onSelectMini(null);
        audioSynth.playMiniDrop();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.isLobby) return;
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement ||
        document.activeElement instanceof HTMLSelectElement
      ) {
        return;
      }
      if (document.querySelector('[aria-modal="true"]')) {
        gameMoveKeys.clear();
        cameraPanKeys.clear();
        gameQuickTurnLeft = 0;
        return;
      }

      const gameKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      if (bow.active && ['i', 'f'].includes(gameKey)) stopAim();
      const isGameMoveKey =
        gameKey === 'w' ||
        gameKey === 'a' ||
        gameKey === 's' ||
        gameKey === 'd' ||
        gameKey === 'arrowup' ||
        gameKey === 'arrowdown' ||
        gameKey === 'arrowleft' ||
        gameKey === 'arrowright';
      if (propsRef.current.toolMode === 'game' && (isGameMoveKey || gameKey === 'shift')) {
        e.preventDefault();
        if (bow.active) {
          stopAim();
          if (isGameMoveKey) gameHud.update(performance.now(), 'moving');
        }
        // Giro rápido (RE5): trás + correr ao mesmo tempo vira 180° de uma vez.
        if (!e.repeat && gameQuickTurnLeft === 0) {
          const back = gameKey === 's' || gameKey === 'arrowdown';
          const backHeld = gameMoveKeys.has('s') || gameMoveKeys.has('arrowdown');
          if ((back && (e.shiftKey || gameMoveKeys.has('shift'))) || (gameKey === 'shift' && backHeld)) {
            gameQuickTurnLeft = Math.PI;
          }
        }
        gameMoveKeys.add(gameKey);
        if (isGameMoveKey) propsRef.current.onGameManualMove?.();
        return;
      }

      if (e.key === 'Escape') {
        if (propsRef.current.localRuler) {
          e.preventDefault();
          propsRef.current.onLocalRulerChange(null, false);
          return;
        }
        // No Modo Jogar, mantém o herói selecionado para que Esc abra o Menu do Jogo & Áudio
        if (propsRef.current.toolMode === 'game') {
          if (propsRef.current.selectedAnnotationId) {
            e.preventDefault();
            propsRef.current.onSelectAnnotation(null);
            audioSynth.playMiniDrop();
          }
          return;
        }
        let cleared = false;
        if (propsRef.current.selectedMiniId) {
          propsRef.current.onSelectMini(null);
          audioSynth.playMiniDrop();
          cleared = true;
        }
        if (propsRef.current.selectedAnnotationId) {
          propsRef.current.onSelectAnnotation(null);
          audioSynth.playMiniDrop();
          cleared = true;
        }
        if (cleared) {
          e.preventDefault();
        }
        return;
      }

      const selId = propsRef.current.selectedMiniId;
      const selAnnId = propsRef.current.selectedAnnotationId;
      const rs = propsRef.current.roomState;

      // Modo "Mãozinha" com Espaço: arrasta o mapa com o botão esquerdo (no Modo Game, Espaço pula!)
      if (e.code === 'Space') {
        if (propsRef.current.toolMode === 'game') return;
        e.preventDefault();
        setSpacePanMode(true);
        return;
      }

      // Tecla F: foca instantaneamente na miniatura selecionada ou no centro do tabuleiro
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (selId && rs?.miniatures[selId]) {
          focusOnMini(selId);
        } else {
          const cx = (boardCols - 1) / 2;
          const cz = (boardRows - 1) / 2;
          const offset = camera.position.clone().sub(controls.target);
          cameraTargetLook = new THREE.Vector3(cx, 0.5, cz);
          cameraTargetPos = cameraTargetLook.clone().add(offset);
        }
        return;
      }

      // Câmera livre suave (RTS): Shift + WASD/Setas a qualquer momento,
      // ou WASD/Setas quando nada está selecionado e não está esculpindo
      const panKey = typeof e.key === 'string' ? e.key.toLowerCase() : '';
      const isPanKey =
        panKey === 'w' ||
        panKey === 'a' ||
        panKey === 's' ||
        panKey === 'd' ||
        panKey === 'arrowup' ||
        panKey === 'arrowdown' ||
        panKey === 'arrowleft' ||
        panKey === 'arrowright';
      const noSelectionForCamPan =
        Boolean(propsRef.current.playerPhotoMode) ||
        (!selId &&
          !(propsRef.current.selectedMiniIds && propsRef.current.selectedMiniIds.length > 0) &&
          !selAnnId &&
          propsRef.current.toolMode !== 'sculpt');
      if (isPanKey && (e.shiftKey || noSelectionForCamPan)) {
        e.preventDefault();
        cameraPanKeys.add(panKey);
        cameraTargetPos = null;
        cameraTargetLook = null;
        return;
      }
      if (propsRef.current.playerPhotoMode) return;
      const maxCols = rs?.cols || 20;
      const maxRows = rs?.rows || 20;

      // ========================================================================
      // 🎮 MOVIMENTAÇÃO DE GRID ESTILO YU-GI-OH! FORBIDDEN MEMORIES
      // ADAPTADA RELATIVAMENTE À PERSPECTIVA DA CÂMERA (SCREEN-ALIGNED D-PAD)
      // ========================================================================
      let screenDx = 0;
      let screenDz = 0;

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        screenDz = -1; // Cima / Frente na tela
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        screenDz = 1;  // Baixo / Trás na tela
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        screenDx = -1; // Esquerda na tela
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        screenDx = 1;  // Direita na tela
      }

      let dx = 0;
      let dz = 0;

      if (screenDx !== 0 || screenDz !== 0) {
        const isEditing = propsRef.current.toolMode === 'sculpt';
        const step = getCameraRelativeGridStep(camera, screenDx, screenDz, isEditing);
        dx = step.dx;
        dz = step.dz;
      }

      // 1. MOVIMENTO DISCRETO COM SETAS DO TECLADO (PULO EXATO CASA A CASA)
      if (dx !== 0 || dz !== 0) {
        e.preventDefault();

        // CASO A: HÁ MÚLTIPLOS OBJETOS SELECIONADOS (MOVE TODOS JUNTOS)
        const stepScale = e.altKey && propsRef.current.role === 'gm' ? 0.5 : 1;
        const multiIds = propsRef.current.selectedMiniIds || [];
        if (multiIds.length > 1 && propsRef.current.role === 'gm' && rs) {
          let movedAny = false;
          for (const id of multiIds) {
            const mini = rs.miniatures[id];
            if (!mini || !canUserControlMini(mini)) continue;
            const isEven = mini.footprint % 2 === 0;
            const currentTileX = mini.isPropOnly
              ? Math.round(mini.x * 2) / 2
              : isEven
              ? Math.floor(mini.x) + 0.5
              : Math.round(mini.x);
            const currentTileZ = mini.isPropOnly
              ? Math.round(mini.z * 2) / 2
              : isEven
              ? Math.floor(mini.z) + 0.5
              : Math.round(mini.z);
            const minCoord = mini.isPropOnly ? -0.5 : isEven ? 0.5 : 0;
            const maxCoordX = mini.isPropOnly ? maxCols - 0.5 : isEven ? maxCols - 0.5 : maxCols - 1;
            const maxCoordZ = mini.isPropOnly ? maxRows - 0.5 : isEven ? maxRows - 0.5 : maxRows - 1;
            const targetX = Math.max(minCoord, Math.min(maxCoordX, currentTileX + dx * stepScale));
            const targetZ = Math.max(minCoord, Math.min(maxCoordZ, currentTileZ + dz * stepScale));
            if (targetX !== mini.x || targetZ !== mini.z) {
              propsRef.current.onMoveMini(mini.id, targetX, targetZ, mini.rotationY);
              movedAny = true;
            }
          }
          if (movedAny) {
            const movedChars = multiIds
              .map((id) => rs.miniatures[id])
              .filter((m): m is MiniatureData => Boolean(m && !m.isPropOnly));
            if (movedChars.length > 0) {
              const largest = movedChars.reduce((best, cur) =>
                cur.footprint * cur.scaleMultiplier > best.footprint * best.scaleMultiplier ? cur : best
              );
              audioSynth.playFootstep(largest.footprint, largest.scaleMultiplier, {
                position: { x: largest.x, z: largest.z },
                surface: getFootSurface(largest.x, largest.z),
                sourceId: largest.id,
              });
            } else {
              audioSynth.playCursorMove();
            }
          }
          return;
        }

        // CASO A: HÁ UM OBJETO DE CENÁRIO OU MINIATURA SELECIONADO NA MÃO
        if (selId && rs?.miniatures[selId]) {
          const mini = rs.miniatures[selId];
          if (canUserControlMini(mini)) {
            const isEven = mini.footprint % 2 === 0;
            const currentTileX = mini.isPropOnly
              ? Math.round(mini.x * 2) / 2
              : isEven
              ? Math.floor(mini.x) + 0.5
              : Math.round(mini.x);
            const currentTileZ = mini.isPropOnly
              ? Math.round(mini.z * 2) / 2
              : isEven
              ? Math.floor(mini.z) + 0.5
              : Math.round(mini.z);

            const minCoord = mini.isPropOnly ? -0.5 : isEven ? 0.5 : 0;
            const maxCoordX = mini.isPropOnly ? maxCols - 0.5 : isEven ? maxCols - 0.5 : maxCols - 1;
            const maxCoordZ = mini.isPropOnly ? maxRows - 0.5 : isEven ? maxRows - 0.5 : maxRows - 1;

            const targetX = Math.max(minCoord, Math.min(maxCoordX, currentTileX + dx * stepScale));
            const targetZ = Math.max(minCoord, Math.min(maxCoordZ, currentTileZ + dz * stepScale));

            if (targetX !== mini.x || targetZ !== mini.z) {
              // Personagens giram automaticamente para a direcao do passo (evita andar de lado)
              const nextRot = !mini.isPropOnly
                ? Math.atan2(targetX - mini.x, targetZ - mini.z)
                : mini.rotationY;
              propsRef.current.onMoveMini(mini.id, targetX, targetZ, nextRot);
              if (!mini.isPropOnly) {
                audioSynth.playFootstep(mini.footprint, mini.scaleMultiplier, {
                  position: { x: targetX, z: targetZ },
                  surface: getFootSurface(targetX, targetZ),
                  sourceId: mini.id,
                });
              } else {
                audioSynth.playCursorMove();
              }
              lastActiveCell = { x: Math.floor(targetX), z: Math.floor(targetZ) };

              const surfY = getSurfaceYForCoord(rs, lastActiveCell.x, lastActiveCell.z);
              hoverCursor.visible = true;
              hoverCursor.position.set(lastActiveCell.x, surfY + 0.015, lastActiveCell.z);
              hoverCursor.scale.set(1.15, 1, 1.15);
              propsRef.current.onHoverInfo({ x: lastActiveCell.x, z: lastActiveCell.z, distanceCells: null });
            }
            return;
          }
        }

        // CASO A2: HÁ UM MARCADOR / PORTAL SELECIONADO (MESTRE)
        if (
          selAnnId &&
          propsRef.current.role === 'gm' &&
          rs?.annotations?.[selAnnId] &&
          propsRef.current.onUpdateAnnotation
        ) {
          const ann = rs.annotations[selAnnId];
          const targetX = Math.max(0, Math.min(maxCols - 1, Math.round(ann.x) + dx));
          const targetZ = Math.max(0, Math.min(maxRows - 1, Math.round(ann.z) + dz));
          if (targetX !== ann.x || targetZ !== ann.z) {
            propsRef.current.onUpdateAnnotation(ann.id, { x: targetX, z: targetZ });
            audioSynth.playCursorMove();
            lastActiveCell = { x: targetX, z: targetZ };
            const surfY = getSurfaceYForCoord(rs, targetX, targetZ);
            hoverCursor.visible = true;
            hoverCursor.position.set(targetX, surfY + 0.015, targetZ);
            hoverCursor.scale.set(1.15, 1, 1.15);
            propsRef.current.onHoverInfo({ x: targetX, z: targetZ, distanceCells: null });
          }
          return;
        }

        // CASO B: NENHUM OBJETO SELECIONADO -> MOVE O CURSOR DO TABULEIRO (SNAP DISCRETO DE CASA EM CASA)
        if (!lastActiveCell) {
          lastActiveCell = { x: Math.floor(maxCols / 2), z: Math.floor(maxRows / 2) };
        }
        const nextX = Math.max(0, Math.min(maxCols - 1, lastActiveCell.x + dx));
        const nextZ = Math.max(0, Math.min(maxRows - 1, lastActiveCell.z + dz));

        if (nextX !== lastActiveCell.x || nextZ !== lastActiveCell.z) {
          lastActiveCell = { x: nextX, z: nextZ };
          const surfY = getSurfaceYForCoord(rs, nextX, nextZ);
          hoverCursor.visible = true;
          hoverCursor.position.set(nextX, surfY + 0.015, nextZ);
          hoverCursor.scale.set(1.15, 1, 1.15);
          audioSynth.playCursorMove();
          propsRef.current.onHoverInfo({ x: nextX, z: nextZ, distanceCells: null });
        }
        return;
      }

      // 2. ESPAÇO OU ENTER: PEGAR / SOLTAR (PICKUP & DROP ESTILO FORBIDDEN MEMORIES)
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();

        // Se tem objeto selecionado -> SOLTA / FIXA NO CHÃO
        if (selId && rs?.miniatures[selId]) {
          propsRef.current.onSelectMini(null);
          audioSynth.playMiniDrop();
          return;
        }
        if (selAnnId && rs?.annotations?.[selAnnId]) {
          propsRef.current.onSelectAnnotation(null);
          audioSynth.playMiniDrop();
          return;
        }

        // Se NÃO tem objeto selecionado -> PEGA O OBJETO NA CASA DO CURSOR
        if (lastActiveCell && rs) {
          const cellX = lastActiveCell.x;
          const cellZ = lastActiveCell.z;

          // Procura miniatura ou prop 3D na casa respeitando a camada ativa do Mestre
          const isGm = propsRef.current.role === 'gm';
          const gmLayer = propsRef.current.gmLayer || 'all';

          const foundMini = Object.values(rs.miniatures).find((m) => {
            const isEven = m.footprint % 2 === 0;
            const mx = isEven ? Math.floor(m.x) : Math.round(m.x);
            const mz = isEven ? Math.floor(m.z) : Math.round(m.z);
            if (mx !== cellX || mz !== cellZ) return false;
            if (isGm) {
              if (gmLayer === 'characters' && m.isPropOnly) return false;
              if (gmLayer === 'props' && !m.isPropOnly) return false;
            }
            return true;
          });

          if (foundMini && canUserControlMini(foundMini)) {
            propsRef.current.onSelectMini(foundMini.id);
            audioSynth.playMiniPickup();
            return;
          }

          if (isGm) {
            const foundAnn = Object.values(rs.annotations || {}).find(
              (a) => Math.round(a.x) === cellX && Math.round(a.z) === cellZ
            );
            if (foundAnn) {
              propsRef.current.onSelectAnnotation(foundAnn.id);
              audioSynth.playMiniPickup();
              return;
            }
          }
        }
        return;
      }

      // 3b. ROTAÇÃO OU EXCLUSÃO DE MARCADOR / PORTAL SELECIONADO
      if (selAnnId && propsRef.current.role === 'gm' && rs?.annotations?.[selAnnId]) {
        const ann = rs.annotations[selAnnId];
        if (
          (e.key === 'e' || e.key === 'E' || e.key === 'r' || e.key === 'R') &&
          propsRef.current.onUpdateAnnotation
        ) {
          e.preventDefault();
          const nextRot = Math.round((ann.rotationY - Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
          propsRef.current.onUpdateAnnotation(ann.id, { rotationY: nextRot });
          audioSynth.playCursorMove();
          return;
        } else if ((e.key === 'q' || e.key === 'Q') && propsRef.current.onUpdateAnnotation) {
          e.preventDefault();
          const nextRot = Math.round((ann.rotationY + Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
          propsRef.current.onUpdateAnnotation(ann.id, { rotationY: nextRot });
          audioSynth.playCursorMove();
          return;
        } else if (
          (e.key === 'Delete' || e.key === 'Backspace') &&
          propsRef.current.onDeleteAnnotation
        ) {
          e.preventDefault();
          propsRef.current.onDeleteAnnotation(ann.id);
          propsRef.current.onSelectAnnotation(null);
          audioSynth.playMiniDrop();
          return;
        }
      }

      // 3. ROTAÇÃO DE 90º EXATA COM R, E ou Q (GIRA O GRUPO INTEIRO EM TORNO DO CENTRO)
      const multiSel = propsRef.current.selectedMiniIds || [];
      if (multiSel.length > 1 && propsRef.current.role === 'gm' && rs) {
        const isRight = e.key === 'e' || e.key === 'E' || e.key === 'r' || e.key === 'R';
        const isLeft = e.key === 'q' || e.key === 'Q';
        if (isRight || isLeft) {
          e.preventDefault();
          const groupMinis = multiSel
            .map((id) => rs.miniatures[id])
            .filter((m): m is MiniatureData => Boolean(m));
          if (groupMinis.length > 0) {
            const cx =
              Math.round(
                ((Math.min(...groupMinis.map((m) => m.x)) +
                  Math.max(...groupMinis.map((m) => m.x))) /
                  2) *
                  2
              ) / 2;
            const cz =
              Math.round(
                ((Math.min(...groupMinis.map((m) => m.z)) +
                  Math.max(...groupMinis.map((m) => m.z))) /
                  2) *
                  2
              ) / 2;
            const delta = isLeft ? Math.PI / 2 : -Math.PI / 2;
            for (const m of groupMinis) {
              const relX = m.x - cx;
              const relZ = m.z - cz;
              const rawX = isLeft ? cx + relZ : cx - relZ;
              const rawZ = isLeft ? cz - relX : cz + relX;
              const isEven = (m.footprint || 1) % 2 === 0;
              const minC = isEven ? 0.5 : 0;
              const maxX = Math.max(minC, isEven ? maxCols - 0.5 : maxCols - 1);
              const maxZ = Math.max(minC, isEven ? maxRows - 0.5 : maxRows - 1);
              const snapX = isEven ? Math.floor(rawX) + 0.5 : Math.round(rawX);
              const snapZ = isEven ? Math.floor(rawZ) + 0.5 : Math.round(rawZ);
              const targetX = Math.max(minC, Math.min(maxX, snapX));
              const targetZ = Math.max(minC, Math.min(maxZ, snapZ));
              const nextRot = Math.round((m.rotationY + delta) / (Math.PI / 2)) * (Math.PI / 2);
              propsRef.current.onMoveMini(m.id, targetX, targetZ, nextRot);
            }
            audioSynth.playCursorMove();
          }
          return;
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (propsRef.current.onDeleteMini) {
            for (const id of multiSel) propsRef.current.onDeleteMini(id);
            propsRef.current.onSelectMinis?.([]);
            audioSynth.playMiniDrop();
          }
          return;
        }
      }

      if (selId && rs?.miniatures[selId]) {
        const mini = rs.miniatures[selId];
        if (canUserControlMini(mini)) {
          if (e.key === 'e' || e.key === 'E' || e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            const nextRot = Math.round((mini.rotationY - Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
            fpYawOffset = 0;
            propsRef.current.onMoveMini(mini.id, mini.x, mini.z, nextRot);
            if (propsRef.current.role === 'gm') audioSynth.playCursorMove();
            return;
          } else if (e.key === 'q' || e.key === 'Q') {
            e.preventDefault();
            const nextRot = Math.round((mini.rotationY + Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
            fpYawOffset = 0;
            propsRef.current.onMoveMini(mini.id, mini.x, mini.z, nextRot);
            if (propsRef.current.role === 'gm') audioSynth.playCursorMove();
            return;
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            if (propsRef.current.role === 'gm') {
              e.preventDefault();
              propsRef.current.onDeleteMini(mini.id);
              propsRef.current.onSelectMini(null);
              audioSynth.playMiniDrop();
              return;
            }
          }
        }
      }

      // 4. ROTAÇÃO OU EXCLUSÃO DE ADEREÇO DE TERRENO (SE NÃO FOR MINIATURA 3D)
      if (propsRef.current.role === 'gm' && lastActiveCell && rs) {
        const k = tileKey(lastActiveCell.x, lastActiveCell.z);
        const cell = rs.tiles[k];
        if (cell && cell.prop !== 'none') {
          if (e.key === 'r' || e.key === 'R') {
            e.preventDefault();
            const nextRot = ((cell.propRotation || 0) + 1) % 4;
            propsRef.current.onPaintTile({
              ...cell,
              propRotation: nextRot,
            });
            audioSynth.playCursorMove();
            return;
          }
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            propsRef.current.onPaintTile({
              ...cell,
              prop: 'none',
              propRotation: 0,
            });
            audioSynth.playMiniDrop();
            return;
          }
        }
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (propsRef.current.toolMode === 'game') return;
      if (propsRef.current.isLobby || propsRef.current.role !== 'gm') return;
      const movedDist = Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y);
      if (movedDist > 6) return; // User panned camera with right-click drag

      updateMouseFromEvent(e);
      _raycaster.setFromCamera(_mouse, camera);

      let miniId: string | null = null;
      const miniObjects = Array.from(miniEntries.values()).map((v) => v.group);
      const miniHits = _raycaster.intersectObjects(miniObjects, true);
      if (miniHits.length > 0) {
        let hitObj: THREE.Object3D | null = miniHits[0].object;
        while (hitObj && !hitObj.userData?.miniId) {
          hitObj = hitObj.parent;
        }
        miniId = (hitObj?.userData?.miniId as string | undefined) || null;
      }

      let annotationId: string | null = null;
      if (!miniId) {
        const annObjects = Array.from(annotationEntries.values()).map((v) => v.group);
        const annHits = _raycaster.intersectObjects(annObjects, true);
        if (annHits.length > 0) {
          let hitObj: THREE.Object3D | null = annHits[0].object;
          while (hitObj && !hitObj.userData?.annotationId) {
            hitObj = hitObj.parent;
          }
          annotationId = (hitObj?.userData?.annotationId as string | undefined) || null;
        }
      }

      const cell = raycastGridCell();
      if (!miniId && !annotationId && !cell) {
        propsRef.current.onDismissContextMenu?.();
        return;
      }

      propsRef.current.onOpenContextMenu?.({
        screenX: e.clientX,
        screenY: e.clientY,
        miniId,
        annotationId,
        gridX: cell ? cell.x : null,
        gridZ: cell ? cell.z : null,
      });
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePanMode(false);
      }
      if (typeof e.key === 'string') {
        const key = e.key.toLowerCase();
        cameraPanKeys.delete(key);
        gameMoveKeys.delete(key);
      }
    };

    const handleWindowBlur = () => {
      stopAim();
      suppressBowClick = false;
      pointerDownOnCanvas = false;
      setSpacePanMode(false);
      cameraPanKeys.clear();
      gameMoveKeys.clear();
      gameQuickTurnLeft = 0;
      gpSprintLatched = false;
      isGameLooking = false;
      renderer.domElement.style.cursor = '';
      gameLookLastX = null;
      gameLookLastY = null;
    };

    const handleVisibilityChange = () => {
      ambientSoundscape.setPaused(document.hidden);
      if (document.hidden) handleWindowBlur();
    };
    const handleWindowContextMenu = (e: MouseEvent) => {
      if (bow.active || isGameLooking) e.preventDefault();
    };
    const cancelPointer = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        stopAim();
        suppressBowClick = false;
        pointerDownOnCanvas = false;
        isGameLooking = false;
        renderer.domElement.style.cursor = '';
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('contextmenu', handleWindowContextMenu, true);
    window.addEventListener('pointercancel', cancelPointer, true);
    window.addEventListener('pointermove', checkAimButtons, true);
    renderer.domElement.addEventListener('mousemove', handleLockedLook);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleAimKey, true);
    renderer.domElement.addEventListener('wheel', spellWheel, { capture: true, passive: false });
    renderer.domElement.addEventListener('mousedown', bowMouseDown);
    window.addEventListener('mouseup', bowMouseUp, true);
    renderer.domElement.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // 120fps Animation & Damped Simulation Loop (acompanha telas 60/120/144 Hz nativamente)
    let frameId = 0;
    let disposed = false;
    const clock = new THREE.Clock();
    const maxFrameInterval = 1000 / 120;
    let lastRenderedAt = 0;
    let vsyncIntervalEst = 1000 / 120;
    let lastVsyncAt = 0;
    let vsyncCount = 0;
    // Tempo da simulação pelo carimbo do quadro (rAF), não pelo relógio na hora
    // em que o código roda: um render pesado do React logo antes atrasava o
    // tick, um quadro andava o dobro e o seguinte quase nada (tremor).
    let lastTickAt = 0;
    let fpsSampleStartedAt = 0;
    let fpsSampleFrames = 0;
    let currentMeasuredFps = 60;
    let lastQualityChangeAt = 0;
    let lowFpsStreak = 0;
    let highFpsStreak = 0;
    let lodCheckAccum = 0;
    let lastAmbientAudioAt = 0;
    let lastFishSplashAt = 0;
    const ambientBirdPositions: SoundPosition[] = [];
    const ambientNearestFire: AmbientFireSource = { x: 0, y: 0.6, z: 0, strength: 1, roasting: false };
    const ambientNearestWater: SoundPosition = { x: 0, y: 0.2, z: 0 };
    const ambientListenerPos: SoundPosition = { x: 0, y: 1.6, z: 0 };

    const applyImperativeMiniMove = (
      id: string,
      x: number,
      z: number,
      rotationY: number,
      drivenSpeed?: number
    ) => {
      const existing = miniEntries.get(id);
      if (!existing) return;
      const state = propsRef.current.roomState;
      const nowT = performance.now();
      // Se o viewport acabou de integrar esta mesma posição diretamente a 120 FPS,
      // evita recalcular altura/alvo no eco imediato de onMoveMini.
      if (
        (existing.drivenUntil ?? 0) > nowT &&
        Math.abs(existing.group.position.x - x) <= 0.05 &&
        Math.abs(existing.group.position.z - z) <= 0.05
      ) {
        existing.imperativeUntil = nowT + 650;
        return;
      }
      const moved =
        Math.abs(existing.targetX - x) > 0.005 || Math.abs(existing.targetZ - z) > 0.005;
      const stepDist = Math.hypot(x - existing.targetX, z - existing.targetZ);
      const isTeleport = moved && existing.isCharacter && stepDist > 3.2;
      let rotChange = rotationY - existing.targetRotY;
      while (rotChange > Math.PI) rotChange -= Math.PI * 2;
      while (rotChange < -Math.PI) rotChange += Math.PI * 2;
      if (Math.abs(rotChange) > 0.01) {
        existing.manualFacingOverride = true;
        existing.conversationPartnerId = undefined;
        existing.ambientFacingY = undefined;
      }
      if (moved && existing.isCharacter && !isTeleport) {
        const gap = nowT - (existing.lastTargetAt ?? 0);
        existing.lastTargetAt = nowT;
        if (typeof drivenSpeed === 'number' && drivenSpeed > 0 && stepDist <= 3.2) {
          existing.drivenSpeed = drivenSpeed;
          existing.drivenUntil = nowT + 600;
          existing.moveSpeed = drivenSpeed;
        } else if (existing.drivenSpeed && (existing.drivenUntil ?? 0) > nowT && stepDist <= 3.2) {
          existing.moveSpeed = existing.drivenSpeed;
        } else if (stepDist <= 2.4 && gap >= 40 && gap <= 1200) {
          const measured = Math.min(9, Math.max(1.5, (stepDist / gap) * 1000));
          existing.moveSpeed = existing.moveSpeed
            ? existing.moveSpeed * 0.4 + measured * 0.6
            : measured;
        } else if (stepDist > 3.2) {
          existing.moveSpeed = undefined;
        }
        existing.manualFacingOverride = false;
        existing.hopProgress = 0;
        existing.walkHoldTimer = 0.26;
      }
      const nextY = existing.isCharacter
        ? getCharacterGroundY(state, x, z)
        : getSurfaceYForCoord(state, x, z);
      existing.targetX = x;
      existing.targetZ = z;
      existing.targetY = nextY;
      existing.targetRotY = rotationY;
      if (isTeleport) {
        existing.group.position.set(x, nextY, z);
        existing.group.rotation.y = rotationY;
        existing.imperativeUntil = 0;
        existing.drivenUntil = 0;
        existing.drivenSpeed = undefined;
        existing.moveSpeed = undefined;
        existing.walkHoldTimer = 0;
        existing.walkBlend = 0;
        existing.hopProgress = 1;
        if (gameMoveDirtyId === id) {
          gameMoveDirty = false;
          gameMoveDirtyId = null;
        }
        if (gameCameraFollowId === id) {
          gameCameraYaw = rotationY;
        }
      } else {
        existing.imperativeUntil = nowT + 650;
      }
    };
    if (imperativeMoveRef) {
      imperativeMoveRef.current = applyImperativeMiniMove;
    }

    // Monitor leve de travadas (> 38 ms entre quadros ou > 20 ms no tick)
    const perfBootAt = performance.now();
    let perfLastLogAt = 0;
    let perfPrevRenderedAt = 0;
    let perfLongTaskMs = 0;
    let perfLongTaskCount = 0;
    let perfLongTaskObserver: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        perfLongTaskObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            perfLongTaskMs += entry.duration;
            perfLongTaskCount += 1;
          }
        });
        perfLongTaskObserver.observe({ entryTypes: ['longtask'] });
      } catch {
        perfLongTaskObserver = null;
      }
    }
    type PerfSpikeEntry = {
      t: number;
      gapMs: number;
      tickMs: number;
      rafDelayMs: number;
      outsideMs: number;
      longTaskMs: number;
      longTaskCount: number;
      vsyncDiv: number;
      renderMs: number;
      animMs: number;
      rayMs: number;
      syncMinisMs: number;
      syncMinisCount: number;
      lodSwaps: number;
      lodNames: string[];
      shadow: boolean;
      resized: boolean;
      moving: boolean;
      looking: boolean;
    };
    const perfSpikes: PerfSpikeEntry[] = [];
    const perfRecentGaps: number[] = [];
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__rpgPerf = {
        spikes: perfSpikes,
        clear: () => {
          perfSpikes.length = 0;
          perfRecentGaps.length = 0;
        },
        stats: () => ({
          fps: Number(currentMeasuredFps.toFixed(1)),
          vsyncEstMs: Number(vsyncIntervalEst.toFixed(2)),
          pixelRatio: Number(adaptivePixelRatio.toFixed(2)),
          canvasW: renderer.domElement.width,
          canvasH: renderer.domElement.height,
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          programs: renderer.info.programs?.length ?? 0,
          shadowEnabled: renderer.shadowMap.enabled,
          isSoftwareGl,
          cssFilter: renderer.domElement.style.filter,
          miniCount: miniEntries.size,
          characterCount: characterEntries.size,
          propCount: propEntries.size,
          movingProps: movingPropEntries.size,
          propBatches: propBatcher.getStats().batchCount,
          batchedProps: propBatcher.getStats().batchedPropCount,
          savedDrawCalls: propBatcher.getStats().savedDrawCalls,
          tileCount: lastBatchedTileCount,
          tileDrawBatches: tileBatchedMeshes.length,
          recentGapsMs: perfRecentGaps.slice(-24),
        }),
        summary: () => {
          const n = perfSpikes.length;
          if (!n) return 'Nenhuma travada registrada ainda (>38ms gap ou >20ms tick).';
          const avg = (fn: (s: PerfSpikeEntry) => number) =>
            Number((perfSpikes.reduce((acc, s) => acc + fn(s), 0) / n).toFixed(1));
          const max = (fn: (s: PerfSpikeEntry) => number) =>
            Number(Math.max(...perfSpikes.map(fn)).toFixed(1));
          return {
            fps: Math.round(currentMeasuredFps),
            count: n,
            maxGapMs: max((s) => s.gapMs),
            avgGapMs: avg((s) => s.gapMs),
            maxTickMs: max((s) => s.tickMs),
            maxRafDelayMs: max((s) => s.rafDelayMs),
            avgRafDelayMs: avg((s) => s.rafDelayMs),
            maxLongTaskMs: max((s) => s.longTaskMs),
            withLongTask: perfSpikes.filter((s) => s.longTaskCount > 0).length,
            maxRenderMs: max((s) => s.renderMs),
            maxOutsideMs: max((s) => s.outsideMs),
            maxAnimMs: max((s) => s.animMs),
            maxRayMs: max((s) => s.rayMs),
            maxSyncMinisMs: max((s) => s.syncMinisMs),
            withLodSwaps: perfSpikes.filter((s) => s.lodSwaps > 0).length,
            withResize: perfSpikes.filter((s) => s.resized).length,
            whileMoving: perfSpikes.filter((s) => s.moving).length,
            whileLooking: perfSpikes.filter((s) => s.looking).length,
          };
        },
      };
    }

    const scheduleNextFrame = (cb: FrameRequestCallback) => {
      frameId = requestAnimationFrame(cb);
    };

    const updateAdaptiveResolution = (now: number) => {
      if (fpsSampleStartedAt === 0) fpsSampleStartedAt = now;
      fpsSampleFrames += 1;
      const sampleDuration = now - fpsSampleStartedAt;
      if (sampleDuration < 2000) return;

      const measuredFps = (fpsSampleFrames * 1000) / sampleDuration;
      currentMeasuredFps = measuredFps;
      fpsSampleStartedAt = now;
      fpsSampleFrames = 0;

      if (measuredFps < 45) {
        lowFpsStreak += 1;
        highFpsStreak = 0;
      } else if (measuredFps > 62) {
        highFpsStreak += 1;
        lowFpsStreak = 0;
      } else {
        lowFpsStreak = 0;
        highFpsStreak = 0;
      }

      // Nunca realoca o buffer WebGL (setPixelRatio) enquanto o jogador corre/gira a câmera,
      // evitando qualquer flash/piscada momentânea do canvas em movimento.
      const gpSnapForQuality = readGamepadSnapshot();
      const isUserBusy =
        gameMoveKeys.size > 0 ||
        isGameLooking ||
        isFpLooking ||
        cameraPanKeys.size > 0 ||
        gpSnapForQuality.hasActivity;
      const canChangeQuality = now - lastQualityChangeAt >= 5000 && !isUserBusy;
      let nextPixelRatio = adaptivePixelRatio;

      if (canChangeQuality && lowFpsStreak >= 2 && adaptivePixelRatio > minPixelRatio) {
        const reduction = measuredFps < 30 ? 0.25 : 0.15;
        nextPixelRatio = Math.max(minPixelRatio, adaptivePixelRatio - reduction);
        lowFpsStreak = 0;
      } else if (
        canChangeQuality &&
        highFpsStreak >= 2 &&
        now - lastQualityChangeAt >= 10000 &&
        adaptivePixelRatio < maxPixelRatio
      ) {
        nextPixelRatio = Math.min(maxPixelRatio, adaptivePixelRatio + 0.15);
        highFpsStreak = 0;
      }

      if (Math.abs(nextPixelRatio - adaptivePixelRatio) > 0.001) {
        adaptivePixelRatio = nextPixelRatio;
        // setPixelRatio já redimensiona o buffer.
        renderer.setPixelRatio(adaptivePixelRatio);
        lastQualityChangeAt = now;
        perfResizedThisFrame = true;
      }
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          // Wait for the software renderer without imposing the old extra 80 ms
          // delay, which hard-limited this path to roughly 12 FPS.
          scheduleNextFrame(cb);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick(now = performance.now()) {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.hidden) {
        lastRenderedAt = 0;
        lastTickAt = 0;
        perfPrevRenderedAt = 0;
        fpsSampleStartedAt = 0;
        fpsSampleFrames = 0;
        clock.getDelta();
        scheduleNextFrame(tick);
        return;
      }

      // requestAnimationFrame segue a taxa nativa do monitor até 120 FPS
      // (60 Hz -> 60 FPS, 120/144 Hz -> 120/144 FPS, 240 Hz -> 120 FPS).
      if (lastVsyncAt > 0) {
        const gap = now - lastVsyncAt;
        if (gap > 2 && gap < 25) {
          vsyncIntervalEst += (gap - vsyncIntervalEst) * 0.05;
        }
      }
      lastVsyncAt = now;
      const vsyncDivisor = Math.max(1, Math.floor(maxFrameInterval / vsyncIntervalEst + 0.25));
      vsyncCount += 1;
      if (
        lastRenderedAt > 0 &&
        vsyncCount < vsyncDivisor &&
        now - lastRenderedAt < maxFrameInterval - 1.0
      ) {
        scheduleNextFrame(tick);
        return;
      }
      vsyncCount = 0;
      const tickStart = performance.now();
      const perfRafDelayMs = Math.max(0, tickStart - now);
      const perfGapMs = perfPrevRenderedAt > 0 ? tickStart - perfPrevRenderedAt : 0;
      perfPrevRenderedAt = tickStart;
      if (perfGapMs > 0 && perfGapMs < 1000) {
        perfRecentGaps.push(Number(perfGapMs.toFixed(1)));
        if (perfRecentGaps.length > 60) perfRecentGaps.shift();
      }
      let perfRayMs = 0;
      let perfAnimMs = 0;
      let perfShadowUpdated = false;
      perfResizedThisFrame = false;

      lastRenderedAt = now;
      updateAdaptiveResolution(now);
      clock.getDelta();
      const rawDt = lastTickAt > 0 ? Math.max(0, (now - lastTickAt) / 1000) : 1 / 120;
      lastTickAt = now;
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.elapsedTime;

      // Carregamento progressivo em fatias suaves por quadro para evitar engasgos no mapa
      // Enquanto o jogador está correndo/andando, reduz o orçamento de montagem em segundo plano.
      const isActivelyMovingInput = gameMoveKeys.size > Number(gameMoveKeys.has('shift'));
      if (pendingBuildQueue.length > 0) {
        pendingBuildQueue.sort((a, b) => a.priority - b.priority || a.distSq - b.distSq);
        const dispatchLimit = isActivelyMovingInput ? 1 : 3;
        for (let di = 0; di < dispatchLimit && pendingBuildQueue.length > 0; di += 1) {
          const item = pendingBuildQueue.shift()!;
          if (miniEntries.get(item.id)?.group === item.group) {
            void buildMiniGroup(item.mini, item.group, item.priority, item.distSq);
          }
        }
      }
      if (pendingMountQueue.length > 0) {
        pendingMountQueue.sort((a, b) => a.priority - b.priority || a.distSq - b.distSq);
        const mountStart = performance.now();
        const maxMounts = isActivelyMovingInput ? 1 : 2;
        const mountBudgetMs = isActivelyMovingInput ? 2.0 : 4.0;
        let mountedNow = 0;
        while (pendingMountQueue.length > 0 && mountedNow < maxMounts && (mountedNow === 0 || performance.now() - mountStart < mountBudgetMs)) {
          const job = pendingMountQueue.shift()!;
          const entry = miniEntries.get(job.id);
          if (entry && Number(entry.group.userData.buildToken) === job.buildToken) {
            job.run();
            mountedNow += 1;
          }
        }
      }
      grassUniforms.uTime.value = elapsed;
      // Retira a camada de pose anterior antes do mixer, mesmo nos modelos com trilhas incompletas.
      for (const tool of activityToolEntries.values()) tool.restorePose();
      const curEnv = propsRef.current.roomState?.environment || 'sunny';
      const isNightEnv = curEnv === 'starry' || curEnv === 'sinister';
      const isTwilightEnv = curEnv === 'sunset';
      const isDayOutdoor =
        curEnv === 'sunny' || curEnv === 'sunset' || curEnv === 'fog' || curEnv === 'snow';
      // The same bird follows the same path for spectators joining mid-flight.
      const wildlifeTime = Date.now()/1000;
      dayWildlifeGroup.visible = isDayOutdoor;
      nightFirefliesGroup.visible = isNightEnv || isTwilightEnv;

      // Coleta personagens vivos próximos para reação de fuga acelerada e física dos peixes/aves
      activeWildlifeState = propsRef.current.roomState;
      wildlifeThreats.length = 0;
      if (ambientFish.length > 0 || ambientBirds.length > 0) {
        const rsMinisW = activeWildlifeState?.miniatures;
        let tIdx = 0;
        characterEntries.forEach((cEntry, cId) => {
          if (!cEntry.group.visible) return;
          const cm = rsMinisW?.[cId];
          if (cm?.dead || (typeof cm?.hp === 'number' && cm.hp <= 0)) return;
          let slot = wildlifeThreatPool[tIdx];
          if (!slot) {
            slot = { x: 0, y: 0, z: 0, speed: 0, running: false, radius: 0.3 };
            wildlifeThreatPool[tIdx] = slot;
          }
          slot.x = cEntry.group.position.x;
          slot.y = cEntry.group.position.y;
          slot.z = cEntry.group.position.z;
          slot.speed = cEntry.speedSmooth ?? 0;
          slot.running = Boolean(cEntry.running);
          slot.radius = Math.max(0.28, Math.min(cm?.footprint || 1, 1.5) * 0.28);
          wildlifeThreats.push(slot);
          tIdx += 1;
        });
      }

      // De manhã/dia: borboletas pintadas perto das flores/árvores + pássaros esculpidos planando
      if (isDayOutdoor) {
        for (let i = 0; i < ambientButterflies.length; i++) {
          const bf = ambientButterflies[i];
          const t = elapsed * bf.speed + bf.phase;
          const nx = bf.cx + Math.sin(t) * bf.radiusX;
          const nz = bf.cz + Math.sin(t * 2) * bf.radiusZ * 0.65;
          const ny = bf.cy + Math.sin(t * 2.5 + bf.phase) * 0.28;
          const vx = Math.cos(t) * bf.radiusX * bf.speed;
          const vz = Math.cos(t * 2) * 2 * bf.radiusZ * 0.65 * bf.speed;
          const vy = Math.cos(t * 2.5 + bf.phase) * 0.28 * bf.speed * 2.5;
          bf.group.position.set(nx, ny, nz);
          bf.group.rotation.y = Math.atan2(vx, vz);
          bf.group.rotation.x = THREE.MathUtils.clamp(-vy * 0.35, -0.32, 0.32);
          const flap = Math.sin(elapsed * bf.flapSpeed + bf.phase) * 0.92 + 0.12;
          bf.wingL.rotation.z = -flap;
          bf.wingR.rotation.z = flap;
        }
        for (let i = 0; i < ambientBirds.length; i++) {
          const bd = ambientBirds[i];
          const t = (wildlifeTime * bd.speed + bd.phase) * bd.dir;
          const nx = bd.cx + Math.cos(t) * bd.radiusX;
          const nz = bd.cz + Math.sin(t) * bd.radiusZ;
          const terrainHere = activeWildlifeState ? getSurfaceYForCoord(activeWildlifeState, nx, nz) : 0;
          const baseNy = bd.cy + Math.sin(wildlifeTime * 0.8 + bd.phase) * 0.42;
          // Evita que aves planando raso atravessem muros/telhados em terrenos muito elevados
          const minFlightY = terrainHere + 5.6;
          const ny = Math.max(baseNy, minFlightY);
          const vx = -Math.sin(t) * bd.radiusX * bd.dir;
          const vz = Math.cos(t) * bd.radiusZ * bd.dir;
          const vy = Math.cos(wildlifeTime * 0.8 + bd.phase) * 0.42 * 0.8;
          bd.group.position.set(nx, ny, nz);
          bd.group.rotation.y = Math.atan2(vx, vz);
          bd.group.rotation.x = THREE.MathUtils.clamp(-vy * 0.35, -0.22, 0.22);
          bd.group.rotation.z = -0.24 * bd.dir;
          // Ciclo natural: bate asas por ~2s e plana suave com leve arco nas asas
          const glideCycle = Math.sin(elapsed * 1.15 + bd.phase);
          const wingAngle = i===6 ? Math.sin(elapsed*29)*.88 : glideCycle > 0.05
            ? Math.sin(elapsed * 10.3 + bd.phase) * 0.62
            : 0.14;
          bd.wingL.rotation.z = -wingAngle;
          bd.wingR.rotation.z = wingAngle;
        }
      }

      liveFishColliders.length = 0;
      let fColIdx = 0;
      for (let i = 0; i < ambientFish.length; i += 1) {
        const fish = ambientFish[i];
        const prevPanic = fish.phys?.panic ?? 0;
        swim(fish, wildlifeTime, oceanSurfaceY, dt, wildlifeThreats, fishWaterQuery, ambientFish);
        if (fish.group.visible && fish.phys) {
          if (prevPanic <= 0.25 && fish.phys.panic > 0.55 && now - lastFishSplashAt > 420) {
            lastFishSplashAt = now;
            audioSynth.playWaterSplash({ x: fish.phys.x, y: oceanSurfaceY, z: fish.phys.z }, 'small');
          }
          let fc = liveFishColliderPool[fColIdx];
          if (!fc) {
            fc = { x: 0, z: 0, radius: FISH_BODY_RADIUS };
            liveFishColliderPool[fColIdx] = fc;
          }
          fc.x = fish.phys.x;
          fc.z = fish.phys.z;
          fc.radius = fish.phys.radius;
          liveFishColliders.push(fc);
          fColIdx += 1;
        }
      }
      hunt.update(performance.now());

      // À noite / pôr do sol: vagalumes delicados piscando como pequenas lanternas douradas
      if (isNightEnv || isTwilightEnv) {
        const duskMul = isTwilightEnv ? 0.55 : 1.0;
        for (let i = 0; i < ambientFireflies.length; i++) {
          const ff = ambientFireflies[i];
          const t = elapsed * ff.speed + ff.phase;
          ff.sprite.position.set(
            ff.cx + Math.sin(t) * ff.rx,
            ff.cy + Math.sin(t * 1.45 + ff.phase) * 0.36,
            ff.cz + Math.cos(t * 0.82) * ff.rz
          );
          const pulse = Math.pow(0.5 + 0.5 * Math.sin(elapsed * ff.blinkSpeed + ff.phase), 3.0);
          ff.mat.opacity = (0.08 + pulse * 0.92) * duskMul;
          ff.sprite.scale.setScalar(ff.baseScale * (0.62 + pulse * 0.68));
        }
      }
      swimmerWater.value.z = 0;
      const isGameMode = propsRef.current.toolMode === 'game';
      if (isGameMode !== tileLookGame) {
        tileLookGame = isGameMode;
        tileEntries.forEach((entry) => applyTileLook(entry, isGameMode));
        // O marcador de edição só faz sentido no tabuleiro.
        miniEntries.forEach(entry => {
          for (const child of entry.group.children) {
            if (child.userData.isLoadingMarker) child.visible = !isGameMode;
          }
        });
        markShadowsDirty();
      }
      if (isGameMode && !wasGameMode) {
        boardCameraSnapshot = {
          position: camera.position.clone(),
          target: controls.target.clone(),
        };
        cameraTargetPos = null;
        cameraTargetLook = null;
      } else if (!isGameMode && wasGameMode && boardCameraSnapshot) {
        cameraTargetPos = null;
        cameraTargetLook = null;
        camera.position.copy(boardCameraSnapshot.position);
        controls.target.copy(boardCameraSnapshot.target);
        controls.update();
        boardCameraSnapshot = null;
      }
      wasGameMode = isGameMode;
      lodCheckAccum += dt;
      const shouldCheckLod = lodCheckAccum >= 0.5;
      if (shouldCheckLod) lodCheckAccum = 0;

      // Atravessou uma porta / teleportou: a câmera assume a direção de chegada
      // (de costas para a porta) em vez de virar o personagem de volta.
      if (isGameMode && gameCameraFollowId) {
        const followed = propsRef.current.roomState?.miniatures?.[gameCameraFollowId];
        if (followed) {
          const focus = followed.activityTarget;
          if (focus && cameraActivityId !== focus.stationId) {
            gameCameraYaw = Math.atan2(focus.x - focus.originX, focus.z - focus.originZ);
            gameFreeLookYaw = 0;
            gameFreeLookPitch = 0;
            gameQuickTurnLeft = 0;
          }
          cameraActivityId = focus?.stationId;
          const followedVis = miniEntries.get(gameCameraFollowId);
          const distFromLive = followedVis
            ? Math.hypot(followed.x - followedVis.group.position.x, followed.z - followedVis.group.position.z)
            : 0;
          const jumped =
            gameLastFollowPos !== null &&
            distFromLive > 2.2 &&
            Math.hypot(followed.x - gameLastFollowPos.x, followed.z - gameLastFollowPos.z) > 2.2;
          if (jumped || (gameLastFollowPos !== null && (followed.sceneId || '') !== gameLastFollowPos.sceneId)) {
            gameCameraYaw = followed.rotationY;
            gameQuickTurnLeft = 0;
            gameRotSendAccum = 0;
          }
          gameLastFollowPos = { x: followed.x, z: followed.z, sceneId: followed.sceneId || '' };
        }
      } else {
        gameLastFollowPos = null;
      }

      // Movimentação estilo Resident Evil 5 ("tanque" com câmera no ombro):
      // A/D e o mouse giram o personagem, W anda para onde ele olha, S recua
      // devagar sem virar, Shift corre e Shift+S dá o giro rápido de 180°.
      // O corpo integra continuamente a cada quadro (60/120 Hz) ANTES da câmera
      // para eliminar trepidação; o envio de rede continua leve em ~14 Hz.
      let directMovedId: string | null = null;
      let directMovedDist = 0;
      let boundaryBumpedThisFrame = false;
      const gpRaw = readGamepadSnapshot();
      const gpUiBlocking = (isGameMode || gpRaw.connected) && hasBlockingGamepadUi(Boolean(propsRef.current.isLobby));
      if (gpUiBlocking && (gameMoveKeys.size > 0 || cameraPanKeys.size > 0 || gameQuickTurnLeft > 0)) {
        gameMoveKeys.clear();
        cameraPanKeys.clear();
        gameQuickTurnLeft = 0;
      }
      const gp = gpUiBlocking ? EMPTY_GAMEPAD_SNAPSHOT : gpRaw;
      const gpStickMag = gp.connected ? Math.hypot(gp.lx, gp.ly) : 0;
      const gpHasLook = gp.connected && (Math.abs(gp.rx) > 0 || Math.abs(gp.ry) > 0);
      const isFpCameraNow = propsRef.current.followCameraMode === 'first-person';
      const lt = gp.connected && (gp.lt > 0.45 || !!gp.buttons[6]);
      const rt = gp.connected && (gp.rt > 0.45 || !!gp.buttons[7]);
      if (lt && !wasLT && !gpStickMag) startAim(true);
      if (bow.active && (gpStickMag > 0 || !bowActor() || (bow.active.pad && !lt) ||
          (!propsRef.current.roomState?.combat?.active && (gp.buttons[1] || gp.buttons[2])))) stopAim();
      const padDirection = gp.buttons[14] ? -1 : gp.buttons[15] ? 1 : 0;
      if (bow.active?.pad) {
        if (casting && padDirection && padDirection !== previousPadDirection) selectElement(elementIndex + padDirection);
        if (rt && !wasRT) {
          const actor = bowActor();
          const wasDrawing = bow.drawStart !== null;
          bow.pull(performance.now(), shotsAvailable(actor));
          if (!wasDrawing && bow.drawStart !== null && actor) {
            const entry = miniEntries.get(actor.id);
            const pos = entry
              ? { x: entry.group.position.x, y: entry.group.position.y + 1.35, z: entry.group.position.z }
              : { x: actor.x, y: 1.35, z: actor.z };
            audioSynth.playBowDraw(pos, casting);
          }
        }
        if (!rt && wasRT) releaseArrow();
      }
      previousPadDirection = padDirection;
      wasLT = lt;
      wasRT = rt;

      // Correr estilo Fortnite no controle: clicar L3 (analógico esquerdo) ativa/desativa corrida
      // e mantém correndo enquanto continuar andando; ao parar de andar, volta a andar normal.
      if (isGameMode && gp.connected) {
        const l3Now = Boolean(gp.buttons[10]);
        if (l3Now && !gpPrevL3) {
          gpSprintLatched = !gpSprintLatched;
          gpStopSprintAccum = 0;
        }
        gpPrevL3 = l3Now;
        if (gpStickMag > 0.08) {
          gpStopSprintAccum = 0;
        } else if (gpSprintLatched) {
          gpStopSprintAccum += dt;
          if (gpStopSprintAccum >= 0.16) {
            gpSprintLatched = false;
            gpStopSprintAccum = 0;
          }
        }
      } else {
        gpSprintLatched = false;
        gpPrevL3 = false;
        gpStopSprintAccum = 0;
      }

      // Analógico direito do controle gira câmera (360° no ombro ou olhar em 1ª pessoa)
      if (isGameMode && gpHasLook) {
        if (bow.active) {
          gameCameraYaw -= gp.rx * 1.65 * dt;
          gameFreeLookPitch = THREE.MathUtils.clamp(gameFreeLookPitch + gp.ry * 1.05 * dt, -0.82, 0.74);
        } else if (isFpCameraNow) {
          gameCameraYaw -= gp.rx * 2.75 * dt;
          gameFreeLookPitch = THREE.MathUtils.clamp(
            gameFreeLookPitch + gp.ry * 1.75 * dt,
            -0.58,
            0.58
          );
        } else {
          gameFreeLookYaw -= gp.rx * 2.75 * dt;
          while (gameFreeLookYaw > Math.PI) gameFreeLookYaw -= Math.PI * 2;
          while (gameFreeLookYaw < -Math.PI) gameFreeLookYaw += Math.PI * 2;
          gameFreeLookPitch = THREE.MathUtils.clamp(
            gameFreeLookPitch + gp.ry * 1.65 * dt,
            -0.48,
            0.55
          );
        }
      }

      const hasKeyboardGameMove = gameMoveKeys.size > 0 || gameQuickTurnLeft > 0;
      const hasGamepadGameMove = !hasKeyboardGameMove && isGameMode && gpStickMag > 0;
      if (hasGamepadGameMove && !gpWasAnalogMoving) {
        propsRef.current.onGameManualMove?.();
      }
      gpWasAnalogMoving = hasGamepadGameMove;

      // Modo Tabuleiro / Mapa: Analógico esquerdo move o personagem casa a casa (relativo à câmera)
      // como o WASD; segurando LB (ou sem personagem controlável / modo Câmera), arrasta a câmera do mapa.
      const gpBoardPanHeld = Boolean(gp.connected && (gp.buttons[4] || propsRef.current.playerPhotoMode));
      if (!isGameMode && !propsRef.current.isLobby && gp.connected && !gpBoardPanHeld) {
        if (gpBoardStepCooldown > 0) {
          gpBoardStepCooldown = Math.max(0, gpBoardStepCooldown - dt);
        }
        if (gpStickMag > 0.35 && gpBoardStepCooldown <= 0) {
          const rsBoard = propsRef.current.roomState;
          const selIdBoard = propsRef.current.selectedMiniId;
          const selMiniBoard = selIdBoard ? rsBoard?.miniatures?.[selIdBoard] : undefined;
          const boardActor =
            selMiniBoard && canUserControlMini(selMiniBoard)
              ? selMiniBoard
              : Object.values(rsBoard?.miniatures || {}).find(
                  (m) => !m.isPropOnly && canUserControlMini(m)
                );
          if (boardActor && rsBoard) {
            const screenDx = Math.abs(gp.lx) >= Math.abs(gp.ly) ? (gp.lx > 0 ? 1 : -1) : 0;
            const screenDz = Math.abs(gp.ly) > Math.abs(gp.lx) ? (gp.ly > 0 ? 1 : -1) : 0;
            const step = getCameraRelativeGridStep(
              camera,
              screenDx,
              screenDz,
              propsRef.current.toolMode === 'sculpt'
            );
            const maxColsB = rsBoard.cols || boardCols;
            const maxRowsB = rsBoard.rows || boardRows;
            const isEven = (boardActor.footprint || 1) % 2 === 0;
            const curTileX = boardActor.isPropOnly
              ? Math.round(boardActor.x * 2) / 2
              : isEven
                ? Math.floor(boardActor.x) + 0.5
                : Math.round(boardActor.x);
            const curTileZ = boardActor.isPropOnly
              ? Math.round(boardActor.z * 2) / 2
              : isEven
                ? Math.floor(boardActor.z) + 0.5
                : Math.round(boardActor.z);
            const minCoord = boardActor.isPropOnly ? -0.5 : isEven ? 0.5 : 0;
            const maxCoordX = boardActor.isPropOnly
              ? maxColsB - 0.5
              : isEven
                ? maxColsB - 0.5
                : maxColsB - 1;
            const maxCoordZ = boardActor.isPropOnly
              ? maxRowsB - 0.5
              : isEven
                ? maxRowsB - 0.5
                : maxRowsB - 1;
            const targetX = Math.max(minCoord, Math.min(maxCoordX, curTileX + step.dx));
            const targetZ = Math.max(minCoord, Math.min(maxCoordZ, curTileZ + step.dz));
            if (targetX !== boardActor.x || targetZ !== boardActor.z) {
              const pen = boardActor.isPropOnly
                ? 0
                : getContinuousCollisionPenetration(rsBoard, boardActor, targetX, targetZ);
              if (pen <= 0.15) {
                const nextRot = !boardActor.isPropOnly
                  ? Math.atan2(targetX - boardActor.x, targetZ - boardActor.z)
                  : boardActor.rotationY;
                propsRef.current.onMoveMini(boardActor.id, targetX, targetZ, nextRot);
                if (!boardActor.isPropOnly) {
                  audioSynth.playFootstep(boardActor.footprint, boardActor.scaleMultiplier, {
                    position: { x: targetX, z: targetZ },
                    surface: getFootSurface(targetX, targetZ),
                    sourceId: boardActor.id,
                  });
                } else {
                  audioSynth.playCursorMove();
                }
                lastActiveCell = { x: Math.floor(targetX), z: Math.floor(targetZ) };
                const surfY = getSurfaceYForCoord(rsBoard, lastActiveCell.x, lastActiveCell.z);
                hoverCursor.visible = true;
                hoverCursor.position.set(lastActiveCell.x, surfY + 0.015, lastActiveCell.z);
                hoverCursor.scale.set(1.15, 1, 1.15);
                propsRef.current.onHoverInfo({
                  x: lastActiveCell.x,
                  z: lastActiveCell.z,
                  distanceCells: null,
                });
              }
            }
            gpBoardStepCooldown = 0.22;
          }
        } else if (gpStickMag <= 0.15) {
          gpBoardStepCooldown = 0;
        }
      } else {
        gpBoardStepCooldown = 0;
      }

      if (!isGameMode || bow.active || propsRef.current.roomState?.combat?.active) {
        rolling = null;
        pendingRollId = null;
      }
      if (isGameMode && !bow.active && (hasKeyboardGameMove || hasGamepadGameMove || pendingRollId || rolling)) {
        const state = propsRef.current.roomState;
        const selectedId = propsRef.current.selectedMiniId;
        const selected = selectedId ? state?.miniatures?.[selectedId] : undefined;
        const actor =
          selected && !selected.isPropOnly && canUserControlMini(selected)
            ? selected
            : Object.values(state?.miniatures || {}).find(
                (mini) => !mini.isPropOnly && canUserControlMini(mini)
              );
        // Em combate por turnos, ninguém (nem Mestre nem Jogador) anda fora da vez do personagem.
        const combatTurnBlocked = Boolean(
          state && actor && (combatBlockReason(state, actor, 'move') !== null || (state.combat?.active && actor.aiControlled))
        );
        if (combatTurnBlocked) {
          rolling = null;
          pendingRollId = null;
          gameQuickTurnLeft = 0;
          gameFootstepAccum = 0;
        }
        let moveForward = 0;
        let turn = 0;
        let analogMoveDirX = 0;
        let analogMoveDirZ = 0;
        let analogSpeedRatio = 0;
        let sprinting = false;

        if (!combatTurnBlocked && hasKeyboardGameMove) {
          if (gameMoveKeys.has('w') || gameMoveKeys.has('arrowup')) moveForward += 1;
          if (gameMoveKeys.has('s') || gameMoveKeys.has('arrowdown')) moveForward -= 1;
          if (gameMoveKeys.has('d') || gameMoveKeys.has('arrowright')) turn -= 1;
          if (gameMoveKeys.has('a') || gameMoveKeys.has('arrowleft')) turn += 1;
          sprinting = gameMoveKeys.has('shift');

          if (gameQuickTurnLeft > 0) {
            // Giro rápido: ~0,35 s, sem andar enquanto vira.
            const step = Math.min(gameQuickTurnLeft, (Math.PI / 0.35) * dt);
            gameCameraYaw += step;
            gameQuickTurnLeft -= step;
            if (gameQuickTurnLeft <= 0.0001) gameQuickTurnLeft = 0;
            moveForward = 0;
            turn = 0;
          } else if (turn !== 0) {
            // Correndo gira um pouco mais aberto, como no RE5.
            gameCameraYaw += turn * (sprinting && moveForward > 0 ? 2.1 : 2.6) * dt;
          }

          // Ao tentar andar ou girar (W/A/S/D), retorna suavemente a câmera livre para trás do personagem
          if ((moveForward !== 0 || turn !== 0) && !isGameLooking) {
            while (gameFreeLookYaw > Math.PI) gameFreeLookYaw -= Math.PI * 2;
            while (gameFreeLookYaw < -Math.PI) gameFreeLookYaw += Math.PI * 2;
            gameFreeLookYaw = THREE.MathUtils.damp(gameFreeLookYaw, 0, 10, dt);
            gameFreeLookPitch = THREE.MathUtils.damp(gameFreeLookPitch, 0, 10, dt);
            if (Math.abs(gameFreeLookYaw) < 0.002) gameFreeLookYaw = 0;
            if (Math.abs(gameFreeLookPitch) < 0.002) gameFreeLookPitch = 0;
          }
        } else if (!combatTurnBlocked) {
          // Controle de videogame (analógico esquerdo): movimento 360° relativo à câmera
          // Corrida estilo Fortnite: L3 (clicar analógico esquerdo) ativa e mantém enquanto anda!
          sprinting = gpSprintLatched;
          const camYaw = gameCameraYaw + gameFreeLookYaw;
          const sinC = Math.sin(camYaw);
          const cosC = Math.cos(camYaw);
          const rawDirX = sinC * -gp.ly - cosC * gp.lx;
          const rawDirZ = cosC * -gp.ly + sinC * gp.lx;
          const rawLen = Math.hypot(rawDirX, rawDirZ);
          if (rawLen > 1e-4) {
            analogMoveDirX = rawDirX / rawLen;
            analogMoveDirZ = rawDirZ / rawLen;
            analogSpeedRatio = Math.min(1, gpStickMag);
            moveForward = 1;
            if (!isFpCameraNow) {
              // Gira o personagem suavemente para onde o analógico aponta mantendo a câmera estável
              const targetCharYaw = Math.atan2(analogMoveDirX, analogMoveDirZ);
              let dYaw = targetCharYaw - gameCameraYaw;
              while (dYaw > Math.PI) dYaw -= Math.PI * 2;
              while (dYaw < -Math.PI) dYaw += Math.PI * 2;
              const yawStep = dYaw * (1 - Math.exp(-14 * dt));
              gameCameraYaw += yawStep;
              gameFreeLookYaw -= yawStep;
              while (gameFreeLookYaw > Math.PI) gameFreeLookYaw -= Math.PI * 2;
              while (gameFreeLookYaw < -Math.PI) gameFreeLookYaw += Math.PI * 2;
            }
          }
        }
        const drivenEntry = actor ? miniEntries.get(actor.id) : undefined;
        const isRestingPose = Boolean(actor && (actor.pose === 'lying' || actor.pose === 'sitting'));
        const isStandingUpNow = Boolean(drivenEntry?.bedMotion || drivenEntry?.animControl?.isStandingUp?.());
        if (!actor || !drivenEntry || actor.dead || isRestingPose ||
            swimWeight(state,drivenEntry.group.position.x,drivenEntry.group.position.z,oceanSurfaceY)) {
          rolling = null;
          pendingRollId = null;
        } else {
          if (rolling && rolling.id !== actor.id) rolling = null;
          if (pendingRollId && pendingRollId !== actor.id) pendingRollId = null;
          if (pendingRollId && !isStandingUpNow && !drivenEntry.afterRest) {
            rolling = startRoll(actor.id, gameCameraYaw, moveForward, analogMoveDirX, analogMoveDirZ);
            pendingRollId = null;
            propsRef.current.onGameManualMove?.();
          }
        }
        if (!combatTurnBlocked && actor && drivenEntry && !isRestingPose) {
          // O corpo gira junto com a tecla/analógico a cada quadro; o pacote para a sala
          // só sai a cada ~70-100 ms (girar por ele dava giro em degraus).
          drivenEntry.drivenRotY = gameCameraYaw;
          drivenEntry.drivenRotUntil = performance.now() + 250;
        }

        gameMoveAccum += dt;
        gameRotSendAccum += dt;
        if (!combatTurnBlocked && moveForward !== 0) gameFootstepAccum += dt;

        if (
          !combatTurnBlocked &&
          state &&
          actor &&
          drivenEntry &&
          !isRestingPose &&
          !isStandingUpNow
        ) {
          // Integração direta por frame (120 FPS nativo, sem perseguir alvo de 70ms)
          const rotationY = gameCameraYaw;
          const feet = drivenEntry.jumpOffsetY ?? 0;
          clearance.feet = feet;
          const curX = drivenEntry.group.position.x;
          const curZ = drivenEntry.group.position.z;
          const swimming = feet ? 0 : swimWeight(state,curX,curZ,oceanSurfaceY);
          let nextX = curX;
          let nextZ = curZ;
          const speed =
            analogSpeedRatio > 0
              ? (sprinting ? 4.6 : 2.35) * analogSpeedRatio
              : moveForward > 0
                ? sprinting
                  ? 4.6
                  : 2.35
                : moveForward < 0
                  ? 1.35
                  : 0;

          if (rolling || (moveForward !== 0 && speed > 0)) {
            const distance = rolling
              ? advanceRoll(rolling, dt)
              : speed * THREE.MathUtils.lerp(1, sprinting ? .54 : .66, swimming) * dt * (analogSpeedRatio > 0 ? 1 : Math.sign(moveForward));
            const dirX = rolling?.x ?? (analogSpeedRatio > 0 ? analogMoveDirX : Math.sin(rotationY));
            const dirZ = rolling?.z ?? (analogSpeedRatio > 0 ? analogMoveDirZ : Math.cos(rotationY));
            const colsLim = state.cols || boardCols;
            const rowsLim = state.rows || boardRows;
            const minBoundX = -0.32;
            const maxBoundX = colsLim - 0.68;
            const minBoundZ = -0.32;
            const maxBoundZ = rowsLim - 0.68;

            const rawUnclampedX = curX + dirX * distance;
            const rawUnclampedZ = curZ + dirZ * distance;
            if (
              rawUnclampedX < minBoundX ||
              rawUnclampedX > maxBoundX ||
              rawUnclampedZ < minBoundZ ||
              rawUnclampedZ > maxBoundZ
            ) {
              boundaryBumpedThisFrame = true;
            }
            const rawX = THREE.MathUtils.clamp(rawUnclampedX, minBoundX, maxBoundX);
            const rawZ = THREE.MathUtils.clamp(rawUnclampedZ, minBoundZ, maxBoundZ);
            nextX = rawX;
            nextZ = rawZ;

            // Só inclui colisão física com peixes vivos quando o personagem está na faixa
            // vertical da água (evita bloquear quem anda em cima de pontes elevadas).
            const fishCollidersHere =
              !swimming && !feet && liveFishColliders.length > 0 && Math.abs(drivenEntry.group.position.y - oceanSurfaceY) < 0.78
                ? liveFishColliders
                : undefined;
            const curPen = getContinuousCollisionPenetration(state, actor, curX, curZ, liveActorPositions, fishCollidersHere, clearance);
            const rawPen = getContinuousCollisionPenetration(state, actor, rawX, rawZ, liveActorPositions, fishCollidersHere, clearance);
            const allowed = curPen <= 1e-4 ? rawPen <= 1e-4 : rawPen < curPen - 1e-4;
            if (!allowed) {
              const xPen = getContinuousCollisionPenetration(state, actor, rawX, curZ, liveActorPositions, fishCollidersHere, clearance);
              const zPen = getContinuousCollisionPenetration(state, actor, curX, rawZ, liveActorPositions, fishCollidersHere, clearance);
              const canX = curPen <= 1e-4 ? xPen <= 1e-4 : xPen < curPen - 1e-4;
              const canZ = curPen <= 1e-4 ? zPen <= 1e-4 : zPen < curPen - 1e-4;
              if (canX && (!canZ || xPen <= zPen)) nextZ = curZ;
              else if (canZ) nextX = curX;
              else if (curPen > 1e-4) {
                // Personagem ficou encavalado em um banco/móvel: desliza suavemente para fora
                const escape = computeDepenetrationStep(state, actor, curX, curZ, 0.22, liveActorPositions, fishCollidersHere);
                if (escape) {
                  nextX = escape.x;
                  nextZ = escape.z;
                } else {
                  nextX = curX;
                  nextZ = curZ;
                }
              } else {
                nextX = curX;
                nextZ = curZ;
              }
            }
            // Garantia absoluta: nunca atravessa paredes nem os limites do tabuleiro
            nextX = THREE.MathUtils.clamp(nextX, minBoundX, maxBoundX);
            nextZ = THREE.MathUtils.clamp(nextZ, minBoundZ, maxBoundZ);
            // Em combate por turnos, respeita o deslocamento máximo da vez sem "pular" e voltar
            if (state.combat?.active && combatBlockReason(state, actor, 'move', nextX, nextZ)) {
              nextX = curX;
              nextZ = curZ;
            }
          }

          const stepDist = Math.hypot(nextX - curX, nextZ - curZ);
          const nowT = performance.now();
          if (stepDist > 1e-6) {
            drivenEntry.group.position.x = nextX;
            drivenEntry.group.position.z = nextZ;
            const groundY = getCharacterGroundY(state, nextX, nextZ);
            const deltaY = groundY - drivenEntry.group.position.y;
            if (Math.abs(deltaY) <= 0.22) {
              drivenEntry.group.position.y = groundY;
            } else {
              drivenEntry.group.position.y = THREE.MathUtils.damp(
                drivenEntry.group.position.y,
                groundY,
                deltaY > 0 ? 28 : 18,
                dt
              );
            }
            drivenEntry.targetX = nextX;
            drivenEntry.targetZ = nextZ;
            drivenEntry.targetY = groundY;
            drivenEntry.targetRotY = rotationY;
            drivenEntry.imperativeUntil = nowT + 650;
            drivenEntry.moveSpeed = rolling ? stepDist / dt : speed;
            drivenEntry.drivenSpeed = drivenEntry.moveSpeed;
            drivenEntry.drivenUntil = nowT + 300;
            drivenEntry.manualFacingOverride = false;
            drivenEntry.walkHoldTimer = Math.max(drivenEntry.walkHoldTimer, 0.14);
            directMovedId = actor.id;
            directMovedDist = stepDist;
            gameMoveDirty = true;
            gameMoveDirtyId = actor.id;
          }

          if (rolling && rolling.elapsed >= ROLL_SECONDS) rolling = null;
          let rotDiff = rotationY - drivenEntry.targetRotY;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          const shouldSendMove = gameMoveDirty && gameMoveAccum >= 0.07;
          const shouldSendTurn = Math.abs(rotDiff) > 0.03 && gameRotSendAccum >= 0.1;

          if (shouldSendMove || shouldSendTurn) {
            if (shouldSendMove) {
              gameMoveAccum = 0;
              gameMoveDirty = false;
            }
            gameRotSendAccum = 0;
            drivenEntry.targetRotY = rotationY;
            drivenEntry.imperativeUntil = nowT + 650;
            propsRef.current.onMoveMini(
              actor.id,
              Number(drivenEntry.group.position.x.toFixed(3)),
              Number(drivenEntry.group.position.z.toFixed(3)),
              rotationY, false, feet ? {...clearance} : undefined
            );
          }
        } else if (!combatTurnBlocked && state && actor && gameMoveAccum >= 0.07) {
          // Fallback para levantar de cama/cadeira ou limites de movimento em combate por turnos
          const stepDt = Math.min(0.12, gameMoveAccum);
          gameMoveAccum = 0;
          const rotationY = gameCameraYaw;
          const curX = drivenEntry ? drivenEntry.targetX : actor.x;
          const curZ = drivenEntry ? drivenEntry.targetZ : actor.z;
          const curRotY = drivenEntry ? drivenEntry.targetRotY : actor.rotationY;
          let nextX = curX;
          let nextZ = curZ;

          if (moveForward !== 0) {
            const speed = moveForward > 0 ? (sprinting ? 4.6 : 2.35) : 1.35;
            const distance = speed * stepDt * Math.sign(moveForward);
            const dirX = Math.sin(rotationY);
            const dirZ = Math.cos(rotationY);
            const colsLim = state.cols || boardCols;
            const rowsLim = state.rows || boardRows;
            const minBoundX = -0.32;
            const maxBoundX = colsLim - 0.68;
            const minBoundZ = -0.32;
            const maxBoundZ = rowsLim - 0.68;
            const rawUnclampedX = curX + dirX * distance;
            const rawUnclampedZ = curZ + dirZ * distance;
            if (
              rawUnclampedX < minBoundX ||
              rawUnclampedX > maxBoundX ||
              rawUnclampedZ < minBoundZ ||
              rawUnclampedZ > maxBoundZ
            ) {
              boundaryBumpedThisFrame = true;
            }
            const rawX = THREE.MathUtils.clamp(rawUnclampedX, minBoundX, maxBoundX);
            const rawZ = THREE.MathUtils.clamp(rawUnclampedZ, minBoundZ, maxBoundZ);
            nextX = rawX;
            nextZ = rawZ;

            const actorYFallback = drivenEntry ? drivenEntry.group.position.y : getCharacterGroundY(state, curX, curZ);
            const fishCollidersFallback =
              liveFishColliders.length > 0 && Math.abs(actorYFallback - oceanSurfaceY) < 0.78
                ? liveFishColliders
                : undefined;
            const curPen = getContinuousCollisionPenetration(state, actor, curX, curZ, liveActorPositions, fishCollidersFallback);
            const rawPen = getContinuousCollisionPenetration(state, actor, rawX, rawZ, liveActorPositions, fishCollidersFallback);
            const allowed = curPen <= 1e-4 ? rawPen <= 1e-4 : rawPen < curPen - 1e-4;
            if (!allowed) {
              const xPen = getContinuousCollisionPenetration(state, actor, rawX, curZ, liveActorPositions, fishCollidersFallback);
              const zPen = getContinuousCollisionPenetration(state, actor, curX, rawZ, liveActorPositions, fishCollidersFallback);
              const canX = curPen <= 1e-4 ? xPen <= 1e-4 : xPen < curPen - 1e-4;
              const canZ = curPen <= 1e-4 ? zPen <= 1e-4 : zPen < curPen - 1e-4;
              if (canX && (!canZ || xPen <= zPen)) nextZ = curZ;
              else if (canZ) nextX = curX;
              else if (curPen > 1e-4) {
                const escape = computeDepenetrationStep(state, actor, curX, curZ, 0.22, liveActorPositions, fishCollidersFallback);
                if (escape) {
                  nextX = escape.x;
                  nextZ = escape.z;
                } else {
                  nextX = curX;
                  nextZ = curZ;
                }
              } else {
                nextX = curX;
                nextZ = curZ;
              }
            }
            nextX = THREE.MathUtils.clamp(nextX, minBoundX, maxBoundX);
            nextZ = THREE.MathUtils.clamp(nextZ, minBoundZ, maxBoundZ);
          }

          let rotDiff = rotationY - curRotY;
          while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
          while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
          const moved = nextX !== curX || nextZ !== curZ;
          const turned = !isRestingPose && Math.abs(rotDiff) > 0.03 && gameRotSendAccum >= 0.1;

          if (moved || turned) {
            gameRotSendAccum = 0;
            const finalX = moved ? Number(nextX.toFixed(3)) : curX;
            const finalZ = moved ? Number(nextZ.toFixed(3)) : curZ;
            const drivenSpd = moved ? Math.hypot(finalX - curX, finalZ - curZ) / stepDt : undefined;
            applyImperativeMiniMove(actor.id, finalX, finalZ, rotationY, drivenSpd);
            propsRef.current.onMoveMini(actor.id, finalX, finalZ, rotationY);
          }
        }
        if (moveForward === 0) gameFootstepAccum = 0;
      } else {
        // Ao soltar WASD após movimento contínuo, envia a posição exata final para a sala
        // (nunca envia se o personagem acabou de sentar ou deitar em um móvel!)
        if (gameMoveDirty && gameMoveDirtyId) {
          const stoppedEntry = miniEntries.get(gameMoveDirtyId);
          const stoppedMini = propsRef.current.roomState?.miniatures?.[gameMoveDirtyId];
          const isNowResting = stoppedMini?.pose === 'sitting' || stoppedMini?.pose === 'lying';
          gameMoveDirty = false;
          if (stoppedEntry && !isNowResting) {
            propsRef.current.onMoveMini(
              gameMoveDirtyId,
              Number(stoppedEntry.group.position.x.toFixed(3)),
              Number(stoppedEntry.group.position.z.toFixed(3)),
              gameCameraYaw,
              true
            );
          }
          gameMoveDirtyId = null;
        }
        gameMoveAccum = 0;
        gameFootstepAccum = 0;
        // Mouse parado e teclas soltas: envia a última rotação feita pelo mouse,
        // MAS nunca gira nem cancela a pose enquanto o personagem está deitado ou sentado!
        if (isGameMode && gameCameraFollowId) {
          const state = propsRef.current.roomState;
          const actor = state?.miniatures?.[gameCameraFollowId];
          const isRestingPose = actor?.pose === 'lying' || actor?.pose === 'sitting';
          gameRotSendAccum += dt;
          if (
            actor &&
            !actor.isPropOnly &&
            !isRestingPose &&
            !miniEntries.get(actor.id)?.bedMotion &&
            !actor.activityTarget &&
            canUserControlMini(actor) &&
            gameRotSendAccum >= 0.12
          ) {
            const followEntry = miniEntries.get(actor.id);
            const curRotY = followEntry ? followEntry.targetRotY : actor.rotationY;
            const curX = followEntry ? followEntry.targetX : actor.x;
            const curZ = followEntry ? followEntry.targetZ : actor.z;
            let rotDiff = gameCameraYaw - curRotY;
            while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
            while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
            const walkingByOrder =
              followEntry &&
              Math.hypot(
                followEntry.targetX - followEntry.group.position.x,
                followEntry.targetZ - followEntry.group.position.z
              ) > 0.05;
            if (walkingByOrder) {
              // Andando por clique: a câmera volta suave para trás do personagem.
              gameCameraYaw -= rotDiff * (1 - Math.exp(-6 * dt));
            } else if (followEntry && (followEntry.drivenRotUntil ?? 0) > performance.now()) {
              followEntry.drivenRotY = gameCameraYaw;
            }
            if (!walkingByOrder && Math.abs(rotDiff) > 0.03) {
              gameRotSendAccum = 0;
              applyImperativeMiniMove(actor.id, curX, curZ, gameCameraYaw);
              propsRef.current.onMoveMini(actor.id, curX, curZ, gameCameraYaw, true);
            }
          }
        }
        if (propsRef.current.toolMode !== 'game') {
          gameMoveKeys.clear();
          if (isGameLooking) {
            isGameLooking = false;
            renderer.domElement.style.cursor = '';
          }
          gameLookLastX = null;
          gameLookLastY = null;
          if (document.pointerLockElement === renderer.domElement) {
            document.exitPointerLock?.();
          }
        }
      }

      // Lobby scenic camera orbit
      if (propsRef.current.isLobby) {
        controls.autoRotate = !isSoftwareGl;
        controls.autoRotateSpeed = 0.85;
      } else {
        controls.autoRotate = false;
      }

      // Follow camera modes: Expedition 33 Cinematic Combat Camera, Over-the-shoulder & First-Person
      const followMode: FollowCameraMode = propsRef.current.followCameraMode || 'none';
      let isFirstPersonActive = false;
      let isShoulderFollowActive = false;
      let isCinematicCombatActive = false;
      const rsNow = propsRef.current.roomState;
      const combatNow = rsNow?.combat;
      const canUseCombatCam = Boolean(
        !bow.active &&
        !propsRef.current.isLobby &&
          !propsRef.current.playerPhotoMode &&
          propsRef.current.cinematicCombatCamera !== false &&
          combatNow?.active &&
          combatNow.phase === 'turns' &&
          Array.isArray(combatNow.entries) &&
          combatNow.entries.length > 0
      );

      if (canUseCombatCam && rsNow && combatNow) {
        const activeEntryData = combatNow.entries[combatNow.turnIndex];
        const activeMiniId = combatNow.turn?.miniId || activeEntryData?.miniId || activeEntryData?.id;
        const activeIsMonster = Boolean(
          activeEntryData?.isMonster ?? (activeMiniId ? rsNow.miniatures?.[activeMiniId]?.sheet?.isMonster : false)
        );

        // Sempre ancora a câmera pelo lado do HERÓI (nunca espelha 180° para trás do monstro!)
        let heroId: string | null = !activeIsMonster ? activeMiniId || null : null;
        let enemyId: string | null = activeIsMonster ? activeMiniId || null : null;

        if (!heroId) {
          // Turno de inimigo: usa o herói alvo da ação ou o primeiro herói vivo do grupo
          if (combatNow.action?.targetId && miniEntries.has(combatNow.action.targetId)) {
            heroId = combatNow.action.targetId;
          } else {
            const ally = combatNow.entries.find((ent) => {
              const cid = ent.miniId || ent.id;
              if (!cid || !miniEntries.has(cid)) return false;
              const cm = rsNow.miniatures?.[cid];
              const isMon = Boolean(ent.isMonster ?? cm?.sheet?.isMonster);
              if (isMon) return false;
              const hp = typeof cm?.hp === 'number' ? cm.hp : ent.hp;
              return typeof hp !== 'number' || hp > 0;
            });
            heroId = ally?.miniId || ally?.id || activeMiniId || null;
          }
        }

        const heroVisual = heroId ? miniEntries.get(heroId) : null;
        if (heroVisual && heroId) {
          isCinematicCombatActive = true;
          restoreHiddenFirstPersonMini();
          followCamKey = null;
          cameraTargetPos = null;
          cameraTargetLook = null;
          controls.enabled = false;
          wasGameShoulder = true;

          if (!enemyId) {
            if (
              combatNow.action?.targetId &&
              miniEntries.has(combatNow.action.targetId) &&
              combatNow.action.targetId !== heroId
            ) {
              enemyId = combatNow.action.targetId;
            } else if (
              propsRef.current.combatFocusTargetId &&
              miniEntries.has(propsRef.current.combatFocusTargetId) &&
              propsRef.current.combatFocusTargetId !== heroId
            ) {
              enemyId = propsRef.current.combatFocusTargetId;
            } else {
              let bestDistSq = Infinity;
              for (const ent of combatNow.entries) {
                const cid = ent.miniId || ent.id;
                if (!cid || cid === heroId || !miniEntries.has(cid)) continue;
                const cm = rsNow.miniatures?.[cid];
                const isMon = Boolean(ent.isMonster ?? cm?.sheet?.isMonster);
                if (!isMon) continue;
                const hp = typeof cm?.hp === 'number' ? cm.hp : ent.hp;
                if (typeof hp === 'number' && hp <= 0) continue;
                const ev = miniEntries.get(cid)!;
                const d2 = ev.group.position.distanceToSquared(heroVisual.group.position);
                if (d2 < bestDistSq) {
                  bestDistSq = d2;
                  enemyId = cid;
                }
              }
            }
          }

          const enemyVisual = enemyId ? miniEntries.get(enemyId) : null;
          const aPos = heroVisual.group.position;
          let dirX = Math.sin(heroVisual.group.rotation.y);
          let dirZ = Math.cos(heroVisual.group.rotation.y);
          let pairDist = 4.0;

          if (enemyVisual) {
            const tPos = enemyVisual.group.position;
            const rawDx = tPos.x - aPos.x;
            const rawDz = tPos.z - aPos.z;
            const rawLen = Math.hypot(rawDx, rawDz);
            if (rawLen > 0.15) {
              dirX = rawDx / rawLen;
              dirZ = rawDz / rawLen;
              pairDist = rawLen;
              if (heroVisual.walkBlend < 0.15) {
                const faceYaw = Math.atan2(dirX, dirZ);
                let diff = faceYaw - heroVisual.group.rotation.y;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                heroVisual.group.rotation.y += diff * Math.min(1, dt * 6.5);
              }
            }
          }

          // Vetor direita da câmera: (dir x up) = (-dirZ, 0, dirX)
          const rightX = -dirZ;
          const rightZ = dirX;
          const isResolving = Boolean(combatNow.action && combatNow.action.stage !== 'done');
          const swaySide = Math.sin(elapsed * 0.72) * 0.08;
          const swayUp = Math.cos(elapsed * 0.54) * 0.03;

          // Enquadramento Clair Obscur: herói em primeiro plano na esquerda, inimigo à frente, direita livre p/ cartas
          const backDist = isResolving ? 2.6 : 3.05;
          const sideOffset = (isResolving ? 1.18 : 1.12) + swaySide;
          const camHeight = (isResolving ? 1.52 : 1.66) + swayUp;
          const lookAdvance = Math.min(pairDist * 0.62, 5.2);
          const lookRight = isResolving ? 0.3 : 0.85;
          const targetY = enemyVisual ? enemyVisual.group.position.y : aPos.y;

          _shoulderDesired.set(
            aPos.x - dirX * backDist + rightX * sideOffset,
            Math.max(aPos.y, targetY) + camHeight,
            aPos.z - dirZ * backDist + rightZ * sideOffset
          );
          _shoulderLook.set(
            aPos.x + dirX * lookAdvance + rightX * lookRight,
            (aPos.y + targetY) * 0.5 + 1.08,
            aPos.z + dirZ * lookAdvance + rightZ * lookRight
          );

          const camK = 1 - Math.exp(-(isResolving ? 6.2 : 4.6) * dt);
          camera.position.lerp(_shoulderDesired, camK);
          controls.target.lerp(_shoulderLook, camK);
        }
      }

      if (!isCinematicCombatActive && !propsRef.current.isLobby && followMode !== 'none') {
        const rs = propsRef.current.roomState;
        const curSelId = propsRef.current.selectedMiniId;
        const curUser = propsRef.current.userName;
        let followId: string | null = null;
        if (curSelId && miniEntries.has(curSelId)) {
          const selMini = rs?.miniatures?.[curSelId];
          if (selMini && (propsRef.current.role === 'gm' || !selMini.isPropOnly)) {
            followId = curSelId;
          }
        }
        if (!followId && rs) {
          const minis = Object.values(rs.miniatures || {});
          const owned = minis.find(
            (m) => !m.isPropOnly && !m.sheet?.isMonster && m.ownerName === curUser && miniEntries.has(m.id)
          );
          const fallback = minis.find(
            (m) =>
              !m.isPropOnly &&
              !m.sheet?.isMonster &&
              (!m.ownerName || m.ownerName === curUser) &&
              miniEntries.has(m.id)
          );
          followId = owned?.id || fallback?.id || null;
        }
        const followEntry = followId ? miniEntries.get(followId) : null;
        const isGameCamera = propsRef.current.toolMode === 'game';
        if (followEntry && isGameCamera && gameCameraFollowId !== followId) {
          gameCameraFollowId = followId;
          gameCameraYaw = followEntry.group.rotation.y;
          gameCameraPitch = -0.12;
          shoulderCurrentDist = 3.5;
          shoulderTargetDist = 3.5;
        } else if (!isGameCamera) {
          gameCameraFollowId = null;
        }
        if (followEntry && followMode === 'first-person') {
          isFirstPersonActive = true;
          cameraTargetPos = null;
          cameraTargetLook = null;

          if (hiddenFirstPersonMiniId !== followId) {
            restoreHiddenFirstPersonMini();
            followEntry.group.visible = false;
            hiddenFirstPersonMiniId = followId;
          }
          if (lastFpFollowId !== followId) {
            lastFpFollowId = followId;
            fpYawOffset = 0;
            fpPitch = -0.06;
          }

          controls.enabled = false;
          wasFirstPerson = true;

          const followMini = followId ? rs?.miniatures?.[followId] : undefined;
          const scaleRef = Math.max(
            0.75,
            Math.min(3.5, (followMini?.scaleMultiplier || 1) * Math.max(1, (followMini?.footprint || 1) * 0.7))
          );
          const bedProgress = followEntry.bedMotion?.progress ?? 0;
          const eyeHeight =
            Math.max(0.72, Math.min(4.2, followEntry.animVisual?.userData.heroHeight
              ? followEntry.animVisual.userData.heroHeight * 0.94 : 1.32 * scaleRef)) +
            Math.sin(followEntry.walkPhase * 2) * 0.045 * followEntry.walkBlend -
            scaleRef * (0.2 * THREE.MathUtils.smoothstep(bedProgress, 0.04, 0.4) +
              0.39 * THREE.MathUtils.smoothstep(bedProgress, 0.55, 1));

          const pos = followEntry.group.position;
          const normalPitch = isGameCamera
            ? THREE.MathUtils.clamp((followMini?.activityTarget ? followMini.activityPose === 'mining' ? -0.58 : -0.36 : gameCameraPitch) - gameFreeLookPitch, -0.86, 0.75)
            : fpPitch;
          const activePitch = THREE.MathUtils.lerp(normalPitch, 1.1, THREE.MathUtils.smoothstep(bedProgress, 0.55, 1));
          const yaw = isGameCamera
            ? gameCameraYaw + gameFreeLookYaw
            : followEntry.group.rotation.y + fpYawOffset;
          const cosPitch = Math.cos(activePitch);
          const dirX = Math.sin(yaw) * cosPitch;
          const dirY = Math.sin(activePitch);
          const dirZ = Math.cos(yaw) * cosPitch;

          const pivot = updateFollowPivot(`fp:${followId}`, pos, dt, fpLookTarget);
          const aimHeight = THREE.MathUtils.lerp(eyeHeight, oceanSurfaceY-pos.y+.26,followEntry.swimBlend ?? 0)
            + (followEntry.jumpOffsetY ?? 0) - (bow.active && followMini?.pose === 'crouching' ? 0.35 : 0);
          _fpDesiredPos.set(0, pos.y - pivot.y + aimHeight, 0);
          _fpDesiredLook.set(dirX * 6, pos.y - pivot.y + aimHeight + dirY * 6, dirZ * 6);
          const posK = 1 - Math.exp(-12 * dt);
          const lookK = 1 - Math.exp(-18 * dt);
          _followRelPos.lerp(_fpDesiredPos, posK);
          _followRelLook.lerp(_fpDesiredLook, lookK);
          camera.position.addVectors(pivot, _followRelPos);
          fpLookTarget.addVectors(pivot, _followRelLook);
          controls.target.copy(fpLookTarget);
          camera.lookAt(fpLookTarget);
        } else if (followEntry && followMode === 'shoulder') {
          isShoulderFollowActive = true;
          restoreHiddenFirstPersonMini();
          if (wasFirstPerson) {
            controls.enabled = true;
            wasFirstPerson = false;
            lastFpFollowId = null;
          }
          cameraTargetPos = null;
          cameraTargetLook = null;
          const pos = followEntry.group.position;
          const bedBlend = THREE.MathUtils.smoothstep(followEntry.bedMotion?.progress ?? 0, 0, 0.52);
          const viewOffset = (followEntry.bedMotion?.bedsideYaw ?? gameCameraYaw) - gameCameraYaw;
          const yaw = isGameCamera
            ? gameCameraYaw + gameFreeLookYaw + Math.atan2(Math.sin(viewOffset), Math.cos(viewOffset)) * bedBlend
            : followEntry.group.rotation.y;
          const sinY = Math.sin(yaw);
          const cosY = Math.cos(yaw);
          controls.enabled = !isGameCamera;
          wasGameShoulder = isGameCamera;
          // Spring Arm (Colisão de Câmera em 3ª Pessoa igual jogos AAA):
          // otimizado para máquinas mais fracas: roda a ~20Hz e testa apenas objetos num raio de 7 casas
          const eyeOffset = THREE.MathUtils.clamp((followEntry.animVisual?.userData.heroHeight || 1.38) - 1.38, -0.65, 0.9);
          const cameraY = THREE.MathUtils.lerp(pos.y, oceanSurfaceY - 1.09 - eyeOffset,
            followEntry.swimBlend ?? 0) + (followEntry.jumpOffsetY ?? 0);
          _shoulderPivot.set(pos.x, cameraY + 1.35 + eyeOffset - 0.38 * bedBlend, pos.z);
          // Modo Game: câmera colada sobre o ombro direito (RE5), orbitando suavemente no botão direito.
          const pitchRad = isGameCamera ? gameFreeLookPitch : 0;
          const armBack = (bow.active ? 1.52 : isGameCamera ? 2.6 : 3.1) * Math.cos(pitchRad * 0.65);
          const followMini = followId ? rs?.miniatures?.[followId] : undefined;
          const working = followMini?.activityTarget;
          // Abre o ângulo do ombro direito para o corpo não cobrir a ferramenta.
          // The staff sits over the right shoulder. Cast over the free hand instead.
          const armSide = bow.active ? (casting ? -0.78 : 0.55) : working ? (followMini.activityPose === 'mining' ? 1.42 : 1.16) : isGameCamera ? 0.8 : 0.65;
          const aimHeight = (followMini?.pose === 'crouching' ? 1.1 : 1.45) + eyeOffset;
          const armUp = bow.active ? aimHeight + pitchRad * 1.4 :
            (working ? 2.4 : isGameCamera ? 2.0 : 2.35) + eyeOffset + pitchRad * 2.1 + 0.48 * bedBlend;
          const desiredCamY = isInteriorEnvironment(activeEnvironment)
            ? Math.min(cameraY + armUp, BASE_THICKNESS + 2.92)
            : cameraY + armUp;
          _shoulderDesired.set(
            pos.x - sinY * armBack - cosY * armSide,
            desiredCamY,
            pos.z - cosY * armBack + sinY * armSide
          );
          _shoulderRayDir.subVectors(_shoulderDesired, _shoulderPivot);
          const fullDist = _shoulderRayDir.length();

          if (fullDist > 0.01) {
            _shoulderRayDir.divideScalar(fullDist);
            shoulderRayAccum += dt;
            if (shoulderRayAccum >= 0.075) {
              shoulderRayAccum = 0;
              const rayStart = performance.now();
              let nextTargetDist = fullDist;
              _shoulderRaycaster.set(_shoulderPivot, _shoulderRayDir);
              _shoulderRaycaster.near = 0.2;
              _shoulderRaycaster.far = fullDist + 0.25;

              const rsMinis = rs?.miniatures;
              const maxRayDistSq = (fullDist + 0.25) * (fullDist + 0.25);
              let bestHitDistSq = maxRayDistSq;
              // Testa apenas props altos (shoulderColliderEntries) e usa limites locais analíticos
              // em O(1) — zero Box3.setFromObject(), zero updateWorldMatrix() e zero alocação de string!
              shoulderColliderEntries.forEach((mEntry, mId) => {
                if (mId === followId || mId === followEntry.bedMotion?.id || mId === followEntry.restingOnId ||
                    !mEntry.group.visible || mEntry.animVisual?.visible === false || mEntry.roofHidden) return;
                const mData = rsMinis?.[mId];
                if (!mData?.isPropOnly || mData.collision === false) return;
                const mx = mEntry.group.position.x;
                const my = mEntry.group.position.y;
                const mz = mEntry.group.position.z;
                const mdx = mx - pos.x;
                const mdz = mz - pos.z;
                const maxReach = 5.5 + (mData.footprint || 1) * (mData.scaleMultiplier || 1);
                if (mdx * mdx + mdz * mdz > maxReach * maxReach) return;

                const mRotY = mEntry.group.rotation.y;
                if (
                  !mEntry.shoulderBox ||
                  mEntry.shoulderBoxX !== mx ||
                  mEntry.shoulderBoxY !== my ||
                  mEntry.shoulderBoxZ !== mz ||
                  mEntry.shoulderBoxRotY !== mRotY
                ) {
                  const lb = mEntry.animVisual?.userData?.localBounds as LocalBounds | undefined;
                  if (lb) {
                    if (!mEntry.shoulderBox) mEntry.shoulderBox = new THREE.Box3();
                    computeWorldBoxFromLocalBounds(lb, mx, my, mz, mRotY, mEntry.shoulderBox);
                  } else {
                    const targetObj = mEntry.animVisual || mEntry.group;
                    targetObj.updateWorldMatrix(true, true);
                    mEntry.shoulderBox = new THREE.Box3().setFromObject(targetObj);
                  }
                  mEntry.shoulderBoxX = mx;
                  mEntry.shoulderBoxY = my;
                  mEntry.shoulderBoxZ = mz;
                  mEntry.shoulderBoxRotY = mRotY;
                }
                if (
                  !mEntry.shoulderBox.isEmpty() &&
                  mEntry.shoulderBox.max.y >= pos.y + 0.85 &&
                  _shoulderRaycaster.ray.intersectBox(mEntry.shoulderBox, _shoulderBoxHit)
                ) {
                  const dSq = _shoulderBoxHit.distanceToSquared(_shoulderPivot);
                  // Ignora dSq < 0.04 (quando o personagem está debaixo de uma copa de árvore ou arco
                  // cujo AABB engloba o pivô), evitando puxar a câmera para dentro do personagem.
                  if (dSq >= 0.04 && dSq < bestHitDistSq) {
                    bestHitDistSq = dSq;
                  }
                }
              });

              if (bestHitDistSq < fullDist * fullDist) {
                nextTargetDist = Math.max(0.85, Math.sqrt(bestHitDistSq) - 0.32);
              }
              shoulderTargetDist = nextTargetDist;
              perfRayMs += performance.now() - rayStart;
            }
          } else {
            shoulderTargetDist = fullDist;
          }

          const targetDist = Math.min(fullDist, shoulderTargetDist);
          // Encostou de verdade numa parede (com folga: fullDist é recalculado
          // por seno/cosseno a cada quadro e diferia do valor do raycast por
          // 1e-16, o que trocava a taxa da câmera de 8 para 18 em quadros
          // soltos = câmera aos trancos ao virar).
          const blockedByWall = targetDist < fullDist - 0.02;
          // Puxa rápido ao encostar na parede (sem clip) e volta suave ao sair
          const armDamp = targetDist < shoulderCurrentDist - 0.02 ? 20 : 7;
          shoulderCurrentDist = THREE.MathUtils.damp(shoulderCurrentDist, targetDist, armDamp, dt);
          _shoulderDesired.copy(_shoulderPivot).addScaledVector(_shoulderRayDir, shoulderCurrentDist);

          const advance = 2.2 - 2.05 * bedBlend;
          _shoulderLook.set(
            pos.x + sinY * advance - cosY * 0.2,
            cameraY + (working ? 0.67 : 1.15 + eyeOffset - 0.37 * bedBlend) + (isGameCamera ? Math.tan(gameCameraPitch) * advance - gameFreeLookPitch * 1.45 : 0),
            pos.z + cosY * advance + sinY * 0.2
          );
          if (bow.active) {
            _shoulderLook.set(pos.x + sinY * 7, cameraY + aimHeight - 0.68 - 7 * Math.tan(pitchRad), pos.z + cosY * 7);
          }
          const turningCam = isGameLooking || gpHasLook || !!bow.active;
          const posK = 1 - Math.exp(-(blockedByWall ? 18 : turningCam ? 15 : 9) * dt);
          const lookK = 1 - Math.exp(-(turningCam ? 17 : 10) * dt);
          const pivot = updateFollowPivot(`sh:${followId}`, pos, dt, controls.target);
          _followRelPos.lerp(_shoulderDesired.sub(pivot), posK);
          _followRelLook.lerp(_shoulderLook.sub(pivot), lookK);
          camera.position.addVectors(pivot, _followRelPos);
          controls.target.addVectors(pivot, _followRelLook);
        } else {
          followCamKey = null;
          restoreHiddenFirstPersonMini();
          if (wasGameShoulder) {
            controls.enabled = true;
            wasGameShoulder = false;
          }
          if (wasFirstPerson) {
            controls.enabled = true;
            wasFirstPerson = false;
            lastFpFollowId = null;
          }
        }
      } else if (!isCinematicCombatActive) {
        followCamKey = null;
        restoreHiddenFirstPersonMini();
        gameCameraFollowId = null;
        if (wasGameShoulder) {
          controls.enabled = true;
          wasGameShoulder = false;
        }
        if (wasFirstPerson) {
          controls.enabled = true;
          wasFirstPerson = false;
          lastFpFollowId = null;
        }
        if (cameraTargetPos && cameraTargetLook) {
          // Smooth camera preset damping
          const k = 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(cameraTargetPos, k);
          controls.target.lerp(cameraTargetLook, k);
          if (camera.position.distanceTo(cameraTargetPos) < 0.05) {
            cameraTargetPos = null;
            cameraTargetLook = null;
          }
        }
      }

      const targetFov = bow.active ? (isFirstPersonActive ? 49 : 40) : isFirstPersonActive
        ? 62
        : isCinematicCombatActive
          ? 46
          : propsRef.current.toolMode === 'game' && followMode === 'shoulder'
            ? 52
            : 42;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 10, dt);
        camera.updateProjectionMatrix();
      }

      if (!isFirstPersonActive && !isShoulderFollowActive && !isCinematicCombatActive) {
        // Câmera 100% livre para o Mestre ou Jogador em Modo Câmera (sem trava de ângulo, apenas trava de piso)
        const isGmFreeCam =
          propsRef.current.role === 'gm' || Boolean(propsRef.current.playerPhotoMode);
        controls.minDistance = isGmFreeCam ? 0.25 : 2.5;
        controls.maxDistance = isGmFreeCam ? 120 : Math.max(36, Math.max(boardCols, boardRows) * 1.9);
        controls.maxPolarAngle = isGmFreeCam ? Math.PI * 0.96 : Math.PI / 2.1;

        const rsBoardCheck = propsRef.current.roomState;
        const hasBoardActorForStick =
          !gpBoardPanHeld &&
          Boolean(
            (propsRef.current.selectedMiniId &&
              rsBoardCheck?.miniatures?.[propsRef.current.selectedMiniId] &&
              canUserControlMini(rsBoardCheck.miniatures[propsRef.current.selectedMiniId])) ||
              Object.values(rsBoardCheck?.miniatures || {}).some(
                (m) => !m.isPropOnly && canUserControlMini(m)
              )
          );
        const gpCanPanBoard = gp.connected && gpStickMag > 0 && !hasBoardActorForStick;

        if (cameraPanKeys.size > 0 || gpCanPanBoard || (gp.connected && (gpHasLook || gp.lt > 0 || gp.rt > 0))) {
          let moveForward = 0;
          let moveRight = 0;
          if (cameraPanKeys.has('w') || cameraPanKeys.has('arrowup')) moveForward += 1;
          if (cameraPanKeys.has('s') || cameraPanKeys.has('arrowdown')) moveForward -= 1;
          if (cameraPanKeys.has('d') || cameraPanKeys.has('arrowright')) moveRight += 1;
          if (cameraPanKeys.has('a') || cameraPanKeys.has('arrowleft')) moveRight -= 1;
          if (gpCanPanBoard) {
            moveForward += -gp.ly;
            moveRight += gp.lx;
          }

          if (Math.abs(moveForward) > 0.001 || Math.abs(moveRight) > 0.001) {
            camera.getWorldDirection(_camPanForward);
            _camPanForward.y = 0;
            if (_camPanForward.lengthSq() < 0.0001) {
              // Visão perfeitamente de topo: usa eixo "up" da câmera projetado no plano XZ
              _camPanForward.set(0, 1, 0).applyQuaternion(camera.quaternion);
              _camPanForward.y = 0;
            }
            if (_camPanForward.lengthSq() < 0.0001) {
              _camPanForward.set(0, 0, -1);
            } else {
              _camPanForward.normalize();
            }
            _camPanRight.crossVectors(_camPanForward, THREE.Object3D.DEFAULT_UP).normalize();
            const camDist = camera.position.distanceTo(controls.target);
            const panScale = Math.min(1, Math.hypot(moveForward, moveRight));
            const panStep = Math.max(9, camDist * 0.95) * panScale * dt;
            _camPanDelta
              .set(0, 0, 0)
              .addScaledVector(_camPanForward, moveForward)
              .addScaledVector(_camPanRight, moveRight);
            if (_camPanDelta.lengthSq() > 0) {
              _camPanDelta.normalize().multiplyScalar(panStep);
              camera.position.add(_camPanDelta);
              controls.target.add(_camPanDelta);
            }
          }

          // Analógico direito do controle orbita a câmera do mapa; LT/RT fazem zoom
          if (gp.connected && (gpStickMag > 0 || gpHasLook || gp.lt > 0 || gp.rt > 0)) {
            cameraTargetPos = null;
            cameraTargetLook = null;
          }
          if (gp.connected && gpHasLook) {
            _gpCamOffset.copy(camera.position).sub(controls.target);
            _gpCamSpherical.setFromVector3(_gpCamOffset);
            _gpCamSpherical.theta -= gp.rx * 2.35 * dt;
            _gpCamSpherical.phi = THREE.MathUtils.clamp(
              _gpCamSpherical.phi - gp.ry * 1.45 * dt,
              0.18,
              controls.maxPolarAngle
            );
            _gpCamOffset.setFromSpherical(_gpCamSpherical);
            camera.position.copy(controls.target).add(_gpCamOffset);
          }
          if (gp.connected && (gp.lt > 0 || gp.rt > 0)) {
            const zoomInput = gp.lt - gp.rt;
            if (Math.abs(zoomInput) > 0.01) {
              _gpCamOffset.copy(camera.position).sub(controls.target);
              const curDist = _gpCamOffset.length();
              const nextDist = THREE.MathUtils.clamp(
                curDist * Math.exp(zoomInput * 1.6 * dt),
                controls.minDistance,
                controls.maxDistance
              );
              _gpCamOffset.setLength(nextDist);
              camera.position.copy(controls.target).add(_gpCamOffset);
            }
          }
        }
        controls.update();
        // Trava mínima de piso para a câmera nunca varar para baixo do tabuleiro (mantendo livre olhar de baixo para cima)
        if (camera.position.y < 0.35) {
          camera.position.y = 0.35;
        }
        // Para jogadores, mantém o alvo da câmera ancorado na área do tabuleiro; para o Mestre, câmera 100% livre
        if (!isGmFreeCam) {
          const clampedX = THREE.MathUtils.clamp(controls.target.x, -2, boardCols + 1);
          const clampedZ = THREE.MathUtils.clamp(controls.target.z, -2, boardRows + 1);
          if (clampedX !== controls.target.x || clampedZ !== controls.target.z) {
            camera.position.x += clampedX - controls.target.x;
            camera.position.z += clampedZ - controls.target.z;
            controls.target.x = clampedX;
            controls.target.z = clampedZ;
          }
        }
      } else if (isShoulderFollowActive || isCinematicCombatActive) {
        // Evita chamar OrbitControls.update() durante câmera no ombro / combate:
        // OrbitControls aplicava minDistance/maxPolarAngle/damping brigando com a câmera a cada frame.
        if (camera.position.y < 0.35) {
          camera.position.y = 0.35;
        }
        camera.lookAt(controls.target);
      }

      // Ouvidos do jogador (áudio 3D): no modo Game ficam na cabeça do
      // personagem seguido, virados para onde a câmera olha; no Tabuleiro,
      // sobre o ponto que a câmera olha, mais alto quanto mais afastado o zoom
      // (de longe, tudo fica mais baixinho).
      {
        camera.getWorldDirection(_listenerForward);
        const followEntryForEars =
          isGameMode && gameCameraFollowId ? miniEntries.get(gameCameraFollowId) : undefined;
        if (isFirstPersonActive) {
          ambientListenerPos.x = camera.position.x;
          ambientListenerPos.y = camera.position.y;
          ambientListenerPos.z = camera.position.z;
          audioSynth.setListener(camera.position.x, camera.position.y, camera.position.z, _listenerForward.x, _listenerForward.z);
        } else if (followEntryForEars) {
          const p = followEntryForEars.group.position;
          ambientListenerPos.x = p.x;
          ambientListenerPos.y = p.y + 1.6;
          ambientListenerPos.z = p.z;
          audioSynth.setListener(p.x, p.y + 1.6, p.z, _listenerForward.x, _listenerForward.z);
        } else {
          const zoomLift = Math.min(10, camera.position.distanceTo(controls.target) * 0.35);
          ambientListenerPos.x = controls.target.x;
          ambientListenerPos.y = controls.target.y + 1.6 + zoomLift;
          ambientListenerPos.z = controls.target.z;
          audioSynth.setListener(
            controls.target.x,
            controls.target.y + 1.6 + zoomLift,
            controls.target.z,
            _listenerForward.x,
            _listenerForward.z
          );
        }

        // Atualiza paisagem sonora espacial (~3 Hz, custo desprezível):
        // fogueiras/brasas, água/rio, passarinhos, vento, grilos e chuva.
        if (now - lastAmbientAudioAt >= 320) {
          lastAmbientAudioAt = now;
          const rsAmb = propsRef.current.roomState;
          const isActiveWorld = Boolean(rsAmb && !propsRef.current.isLobby && !document.hidden);
          if (!isActiveWorld) {
            ambientSoundscape.setPaused(true);
          } else {
            ambientSoundscape.setPaused(false);
            const lx = ambientListenerPos.x;
            const lz = ambientListenerPos.z;

            // 1. Fogo ativo mais próximo (fogueira, lareira, braseiro ou tocha)
            let bestFireDistSq = 14.5 * 14.5;
            let hasFire = false;
            lightOrFlameEntries.forEach((mEntry, stationId) => {
              if (!mEntry.group.visible || !mEntry.flameMesh) return;
              const fx = mEntry.group.position.x;
              const fz = mEntry.group.position.z;
              const dSq = (fx - lx) * (fx - lx) + (fz - lz) * (fz - lz);
              if (dSq < bestFireDistSq) {
                bestFireDistSq = dSq;
                hasFire = true;
                const mdFire = rsAmb?.miniatures?.[stationId];
                const url = mdFire?.remoteUrl || '';
                const isBigFire =
                  mdFire?.adventureStation?.kind === 'campfire' ||
                  /proc:(campfire|fireplace)/.test(url);
                const isBrazier = /proc:brazier/.test(url);
                ambientNearestFire.x = fx;
                ambientNearestFire.y = mEntry.group.position.y + 0.55;
                ambientNearestFire.z = fz;
                ambientNearestFire.strength = isBigFire ? 1.0 : isBrazier ? 0.85 : 0.55;
                ambientNearestFire.roasting = roastsByStation.has(stationId);
              }
            });
            tileLightOrFlameEntries.forEach((t) => {
              if (!t.group.visible || !t.flameMesh) return;
              const fx = t.group.position.x;
              const fz = t.group.position.z;
              const dSq = (fx - lx) * (fx - lx) + (fz - lz) * (fz - lz);
              if (dSq < bestFireDistSq) {
                bestFireDistSq = dSq;
                hasFire = true;
                ambientNearestFire.x = fx;
                ambientNearestFire.y = t.group.position.y + 0.7;
                ambientNearestFire.z = fz;
                ambientNearestFire.strength = 0.65;
                ambientNearestFire.roasting = false;
              }
            });

            // 2. Célula de água mais próxima (busca em anéis crescentes até 12 casas)
            let bestWaterDistSq = Infinity;
            let hasWater = false;
            const tilesMap = rsAmb?.tiles;
            if (tilesMap) {
              const cx = Math.round(lx);
              const cz = Math.round(lz);
              for (let r = 0; r <= 12 && !hasWater; r += 1) {
                const step = r > 5 ? 2 : 1;
                for (let dx = -r; dx <= r; dx += step) {
                  for (let dz = -r; dz <= r; dz += step) {
                    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                    const tk = `${cx + dx},${cz + dz}`;
                    if (tilesMap[tk]?.terrain === 'water') {
                      const wx = cx + dx;
                      const wz = cz + dz;
                      const dSq = (wx - lx) * (wx - lx) + (wz - lz) * (wz - lz);
                      if (dSq < bestWaterDistSq) {
                        bestWaterDistSq = dSq;
                        hasWater = true;
                        ambientNearestWater.x = wx;
                        ambientNearestWater.y = oceanSurfaceY;
                        ambientNearestWater.z = wz;
                      }
                    }
                  }
                }
              }
            }

            // 3. Pássaros vivos voando no cenário para espacializar cantos
            ambientBirdPositions.length = 0;
            if (dayWildlifeGroup.visible) {
              for (let i = 0; i < ambientBirds.length; i += 1) {
                const bd = ambientBirds[i];
                if (!bd.group.visible) continue;
                ambientBirdPositions.push({
                  x: bd.group.position.x,
                  y: bd.group.position.y,
                  z: bd.group.position.z,
                });
              }
            }

            ambientSoundscape.update({
              environment: rsAmb?.environment || 'sunny',
              active: true,
              listener: ambientListenerPos,
              nearestFire: hasFire ? ambientNearestFire : null,
              nearestFireDist: hasFire ? Math.sqrt(bestFireDistSq) : Infinity,
              nearestWater: hasWater ? ambientNearestWater : null,
              nearestWaterDist: hasWater ? Math.sqrt(bestWaterDistSq) : Infinity,
              birds: ambientBirdPositions,
              hasFoliage: true,
            });
          }
        }
      }

      // Frustum + Distance Culling: não renderiza nem anima objetos fora da visão ou muito distantes
      camera.updateMatrixWorld();
      _cullProjScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _cullFrustum.setFromProjectionMatrix(_cullProjScreenMatrix);

      const camMovedForCull =
        tilesCullDirty ||
        _lastCamPos.distanceToSquared(camera.position) > 0.0004 ||
        1 - Math.abs(_lastCamQuat.dot(camera.quaternion)) > 0.00005;
      if (camMovedForCull) {
        _lastCamPos.copy(camera.position);
        _lastCamQuat.copy(camera.quaternion);
        tilesCullDirty = false;
      }

      const isPlayerRole = propsRef.current.role === 'player';
      const isThirdPersonActive = !isFirstPersonActive && propsRef.current.followCameraMode === 'shoulder';
      const camToTargetDist = isFirstPersonActive ? 0 : camera.position.distanceTo(controls.target);
      const baseCullDist = isFirstPersonActive
        ? 24
        : isThirdPersonActive
        ? 28
        : isPlayerRole
        ? Math.max(26, camToTargetDist * 1.85)
        : Math.max(38, camToTargetDist * 2.4);
      const tileCullDist = baseCullDist + 6;
      const roomMinisMap = propsRef.current.roomState?.miniatures;
      // O modo Tabuleiro conserva todos os auxiliares e a moldura de madeira.
      // O modo Game mostra o mundo contínuo estilo Oceanhorn/Zelda (sem bordas do tabuleiro).
      gridHelper.visible = !isGameMode;
      tableGroup.visible = !isGameMode;
      outerWorldGroup.visible = isGameMode && !curEnv.startsWith('interior-');
      if (oceanBedMesh) oceanBedMesh.visible = !outerWorldGroup.visible;
      hoverCursor.visible = isGameMode ? false : hoverCursor.visible;
      collisionOverlayRoot.visible = !isGameMode && propsRef.current.showCollisionAreas;

      if (shouldCheckLod) {
        const isNpcActor = (id: string) => {
          const mini = roomMinisMap?.[id];
          return Boolean(
            mini &&
              !mini.isPropOnly &&
              !isTrainingDummy(mini) &&
              (mini.sheet?.isMonster || mini.ownerName === '__GM__' || mini.aiControlled)
          );
        };
        // Conversa automatica por proximidade acontece so entre NPCs/monstros.
        // Personagens de jogador so giram e conversam ao clicar para interagir
        // (activeNpcInteraction abaixo).
        const nowEmoteCheck = performance.now();
        const availableActors: Array<[string, MiniVisualEntry]> = [];
        const previousPartners = new Map<string, string | undefined>();
        characterEntries.forEach((entry, id) => {
          const prevPartner = entry.conversationPartnerId;
          entry.conversationPartnerId = undefined;
          entry.ambientFacingY = undefined;
          entry.interactionFacingY = undefined;
          if (
            entry.pose === 'lying' ||
            entry.pose === 'sitting' ||
            entry.animControl?.isDancing?.() ||
            nowEmoteCheck - (entry.lastEmoteAt || 0) < 4200 ||
            !isNpcActor(id)
          ) {
            return;
          }
          const moveDistance = Math.hypot(
            entry.targetX - entry.group.position.x,
            entry.targetZ - entry.group.position.z
          );
          if (moveDistance < 0.08 && entry.walkHoldTimer <= 0) {
            availableActors.push([id, entry]);
            previousPartners.set(id, prevPartner);
          }
        });

        const interaction = activeNpcInteraction;
        if (interaction && performance.now() >= interaction.expiresAt) {
          activeNpcInteraction = null;
        } else if (interaction) {
          const npc = miniEntries.get(interaction.npcId);
          const player = miniEntries.get(interaction.playerId);
          const npcData = roomMinisMap?.[interaction.npcId];
          if (npc && player && npcData && !isTrainingDummy(npcData)) {
            const distance = Math.hypot(
              player.group.position.x - npc.group.position.x,
              player.group.position.z - npc.group.position.z
            );
            if (distance <= 4.5) {
              npc.interactionFacingY = Math.atan2(
                player.group.position.x - npc.group.position.x,
                player.group.position.z - npc.group.position.z
              );
              player.ambientFacingY = Math.atan2(
                npc.group.position.x - player.group.position.x,
                npc.group.position.z - player.group.position.z
              );
              npc.conversationPartnerId = interaction.playerId;
              player.conversationPartnerId = interaction.npcId;
            } else {
              activeNpcInteraction = null;
            }
          } else {
            activeNpcInteraction = null;
          }
        }

        // NPC e jogador em interacao explicita conversam entre si e nao entram
        // ao mesmo tempo em outra conversa automatica.
        const paired = new Set<string>(
          activeNpcInteraction
            ? [activeNpcInteraction.npcId, activeNpcInteraction.playerId]
            : []
        );
        for (const [id, entry] of availableActors) {
          if (paired.has(id)) continue;
          let nearest: [string, MiniVisualEntry] | null = null;
          let nearestDistance = 3.25;
          for (const candidate of availableActors) {
            const [otherId, other] = candidate;
            if (otherId === id || paired.has(otherId)) continue;
            const distance = Math.hypot(
              other.group.position.x - entry.group.position.x,
              other.group.position.z - entry.group.position.z
            );
            if (distance < nearestDistance) {
              nearestDistance = distance;
              nearest = candidate;
            }
          }
          if (!nearest) continue;

          const [otherId, other] = nearest;
          paired.add(id);
          paired.add(otherId);
          entry.conversationPartnerId = otherId;
          other.conversationPartnerId = id;
          entry.ambientFacingY = Math.atan2(
            other.group.position.x - entry.group.position.x,
            other.group.position.z - entry.group.position.z
          );
          other.ambientFacingY = Math.atan2(
            entry.group.position.x - other.group.position.x,
            entry.group.position.z - other.group.position.z
          );

          if (previousPartners.get(id) !== otherId) entry.idleElapsed = 1.4;
          if (previousPartners.get(otherId) !== id) other.idleElapsed = 1.4;
        }
      }

      // Smooth damped miniature movement + skeletal/procedural walking animation.
      // Mantemos os modelos da cena ativa residentes na memória (ocultando fora da visão
      // apenas via frustum culling `visible = false`), evitando destruição e recompilação
      // pesada de GLBs/personagens ao girar a câmera ou correr de volta pelo cenário.
      const animLoopStart = performance.now();
      archery.restore();
      magic.restore();
      if (combatShot) {
        const { effect, release, weapon, id } = combatShot;
        if (!roomMinisMap?.[id] || (effect.sceneId && effect.sceneId !== propsRef.current.roomState?.activeSceneId)) {
          combatShot = undefined;
        } else {
          if (!combatShot.fired && animLoopStart >= release) {
            combatShot.fired = true;
            archery.fire(effect, release, weapon);
            audioSynth.playBowRelease({ x: effect.fromX, y: effect.arrow!.fromY, z: effect.fromZ }, 1);
          }
          if (animLoopStart > release + 380) combatShot = undefined;
        }
      }
      const impact = (effect: AttackEffectEvent) => {
        const position = { x: effect.toX, y: effect.arrow!.toY, z: effect.toZ };
        const victim = effect.targetId && roomMinisMap?.[effect.targetId];
        const hitVictim = Boolean(
          victim &&
            Math.hypot(victim.x - effect.toX, victim.z - effect.toZ) <=
              0.4 * (victim.footprint || 1) * (victim.scaleMultiplier || 1)
        );
        if (effect.spell) {
          audioSynth.playSpell(position, effect.spell, true);
        } else {
          const tileAtImpact =
            propsRef.current.roomState?.tiles?.[`${Math.round(effect.toX)},${Math.round(effect.toZ)}`];
          const surface: HitSurface =
            hitVictim && victim
              ? isTrainingDummy(victim)
                ? 'wood'
                : victim.modularEquipment?.torso === 'ranger' || Boolean(victim.modularEquipment?.regalia)
                  ? 'armor'
                  : 'flesh'
              : effect.wildlifeHit
                ? effect.wildlifeHit.kind === 'fish'
                  ? 'water'
                  : 'flesh'
                : tileAtImpact?.terrain === 'water'
                  ? 'water'
                  : tileAtImpact?.terrain === 'wood'
                    ? 'wood'
                    : 'stone';
          audioSynth.playArrowHit(position, surface);
        }
        if (hitVictim && victim) {
          miniEntries.get(victim.id)?.animControl?.playHit();
        }
      };
      archery.step(animLoopStart, impact);
      magic.step(animLoopStart, impact);
      const propMoveFactor = 1 - Math.exp(-12 * dt);
      const charMoveFactor = 1 - Math.exp(-9.5 * dt);
      let anyPropMoved = false;
      let pendingLodSwap:
        | { miniData: MiniatureData; entry: MiniVisualEntry; desiredLod: ModelLodLevel; distSq: number }
        | null = null;
      const curSelMiniId = propsRef.current.selectedMiniId;
      const curSelMiniIds = propsRef.current.selectedMiniIds;
      const curSelMiniSet =
        !isGameMode && curSelMiniIds && curSelMiniIds.length > 0 ? new Set(curSelMiniIds) : null;

      // 1) Props em movimento/queda/fade (normalmente 0 durante corrida em cenário populoso!)
      if (movingPropEntries.size > 0) {
        const settledPropIds: string[] = [];
        movingPropEntries.forEach((entry, miniId) => {
          const miniModeData = roomMinisMap?.[miniId];
          const ring = entry.selectionRing;
          const selectedInTable =
            !isGameMode && (curSelMiniId === miniId || Boolean(curSelMiniSet?.has(miniId)));
          ring.visible = selectedInTable;
          if (ring.visible && !ring.children.length) {
            ring.add(createYugiohCornerFrame(ring.userData.size, ring.userData.color));
          }

          const dx = entry.targetX - entry.group.position.x;
          const dz = entry.targetZ - entry.group.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.015) anyPropMoved = true;

          const wDrop = entry.wildlifeDropVis;
          if (wDrop) {
            const age = Math.max(0, animLoopStart - wDrop.startedAt);
            const u = Math.min(1, age / Math.max(1, wDrop.fallMs));
            if (wDrop.kind === 'bird') {
              const restY = wDrop.inWater ? oceanSurfaceY + 0.04 : entry.targetY + 0.075;
              const bp = wDrop.birdPhys;
              if (bp) {
                const rsNowDrop = propsRef.current.roomState;
                stepBirdDropPhysics(
                  bp,
                  dt,
                  entry.targetX,
                  entry.targetZ,
                  restY,
                  wDrop.inWater,
                  (bx, bz, br) =>
                    rsNowDrop ? isPointBlockedByStaticWorld(rsNowDrop, bx, bz, br, miniId) : false
                );
                const bob = bp.landed && wDrop.inWater ? Math.sin(elapsed * 2.1 + entry.targetX) * 0.022 : 0;
                entry.group.position.set(bp.x, bp.y + bob, bp.z);
                wDrop.root.rotation.x = bp.rotX * wDrop.tiltSide;
                wDrop.root.rotation.z = bp.rotZ * wDrop.rollScale;
                if (!bp.landed) {
                  const limpFlap = Math.max(0, 1 - bp.bounces * 0.45) * Math.sin(elapsed * 22 + wDrop.startX) * 0.45;
                  if (wDrop.wingL) wDrop.wingL.rotation.z = -0.35 - limpFlap;
                  if (wDrop.wingR) wDrop.wingR.rotation.z = 0.35 + limpFlap;
                  propShadowsDirty = true;
                } else {
                  if (wDrop.wingL) wDrop.wingL.rotation.z = -0.45;
                  if (wDrop.wingR) wDrop.wingR.rotation.z = 0.55;
                }
              } else {
                const bob = wDrop.inWater ? Math.sin(elapsed * 2.1 + entry.targetX) * 0.022 : 0;
                entry.group.position.set(entry.targetX, restY + bob, entry.targetZ);
                wDrop.root.rotation.x = 0.22 * wDrop.tiltSide;
                wDrop.root.rotation.z = 1.42 * wDrop.rollScale;
              }
            } else {
              const surfaceY = oceanSurfaceY + 0.015;
              const rise = 1 - Math.pow(1 - u, 3);
              const waveBob = Math.sin(elapsed * 2.4 + entry.targetX * 1.3 + entry.targetZ) * 0.022;
              const waveRoll = Math.sin(elapsed * 1.85 + entry.targetZ * 1.7) * 0.14;
              entry.group.position.x = THREE.MathUtils.lerp(wDrop.startX, entry.targetX, rise);
              entry.group.position.z = THREE.MathUtils.lerp(wDrop.startZ, entry.targetZ, rise);
              entry.group.position.y =
                THREE.MathUtils.lerp(wDrop.startY, surfaceY, rise) + waveBob * rise;
              wDrop.root.rotation.x = 0.06 * rise;
              wDrop.root.rotation.z = rise * (1.42 * wDrop.rollScale + waveRoll);
              if (wDrop.tailPivot) {
                wDrop.tailPivot.rotation.y = Math.sin(elapsed * 1.5 + entry.targetX) * 0.06;
              }
              if (u < 1) propShadowsDirty = true;
            }
          } else {
            entry.group.position.x += dx * propMoveFactor;
            entry.group.position.z += dz * propMoveFactor;
            if (entry.hopProgress < 1) {
              entry.hopProgress = Math.min(1, entry.hopProgress + dt * 3.4);
            }
            const arc = Math.sin(entry.hopProgress * Math.PI) * 0.34 * Math.min(1, dist + 0.3);
            entry.group.position.y = THREE.MathUtils.damp(
              entry.group.position.y,
              entry.targetY + arc,
              14,
              dt
            );
            let diffRot = entry.targetRotY - entry.group.rotation.y;
            while (diffRot > Math.PI) diffRot -= Math.PI * 2;
            while (diffRot < -Math.PI) diffRot += Math.PI * 2;
            entry.group.rotation.y += diffRot * (1 - Math.exp(-14 * dt));
            propShadowsDirty = true;

            const dy = Math.abs(entry.targetY - entry.group.position.y);
            if (entry.hopProgress >= 1 && dist < 0.003 && dy < 0.003 && Math.abs(diffRot) < 0.003) {
              entry.group.position.set(entry.targetX, entry.targetY, entry.targetZ);
              entry.group.rotation.y = entry.targetRotY;
              settledPropIds.push(miniId);
            }
          }

          if (!entry.unloadedOutOfView) {
            const cullRadius = entry.cullRadius || 2.0;
            _cullSphere.center.set(
              entry.group.position.x,
              entry.group.position.y + cullRadius * 0.5,
              entry.group.position.z
            );
            _cullSphere.radius = cullRadius;
            const prevVis = entry.group.visible;
            const nextVis = _cullFrustum.intersectsSphere(_cullSphere);
            if (prevVis !== nextVis) {
              entry.group.visible = nextVis;
              if (entry.propShadowSize) propShadowsDirty = true;
            }
          } else {
            entry.group.visible = false;
          }

          // Atualiza o flag de seleção/fade se aplicável a props em combate
          if (miniModeData && miniModeData.dead && (entry.fadeOpacity ?? 1) > 0) {
            const nextOpacity = Math.max(0, (entry.fadeOpacity ?? 1) - dt * 0.42);
            entry.fadeOpacity = nextOpacity;
            applyFadeOpacity(entry.group, nextOpacity);
            propShadowsDirty = true;
          }
        });
        for (let i = 0; i < settledPropIds.length; i += 1) {
          const sid = settledPropIds[i];
          const sEntry = movingPropEntries.get(sid);
          movingPropEntries.delete(sid);
          if (
            sEntry &&
            sEntry.animVisual &&
            !lightOrFlameEntries.has(sid) &&
            !roofOrDoorEntries.has(sid) &&
            !miningRockEntries.has(sid)
          ) {
            setStaticSubtreeFrozen(sEntry.group, true);
            sEntry.isFrozenStatic = true;
          }
          propBatchesDirty = true;
          propShadowsDirty = true;
        }
      }

      // 2) Frustum culling e LOD para props estáticos apenas quando a câmera mudou ou no tick de LOD
      if (camMovedForCull || shouldCheckLod) {
        propEntries.forEach((entry, miniId) => {
          if (entry.unloadedOutOfView) {
            if (entry.group.visible) {
              entry.group.visible = false;
              if (entry.propShadowSize) propShadowsDirty = true;
            }
            return;
          }
          if (!isGameMode && (curSelMiniId === miniId || Boolean(curSelMiniSet?.has(miniId)))) {
            const ring = entry.selectionRing;
            ring.visible = true;
            if (!ring.children.length) {
              ring.add(createYugiohCornerFrame(ring.userData.size, ring.userData.color));
            }
          } else if (entry.selectionRing.visible) {
            entry.selectionRing.visible = false;
          }

          if (camMovedForCull && !entry.camHidden) {
            const cullRadius = entry.cullRadius || 2.0;
            _cullSphere.center.set(
              entry.group.position.x,
              entry.group.position.y + cullRadius * 0.5,
              entry.group.position.z
            );
            _cullSphere.radius = cullRadius;
            const nextVis = _cullFrustum.intersectsSphere(_cullSphere);
            if (entry.group.visible !== nextVis) {
              entry.group.visible = nextVis;
              if (entry.propShadowSize) propShadowsDirty = true;
            }
          }

          if (shouldCheckLod) {
            const miniData = roomMinisMap?.[miniId];
            if (miniData?.isPropOnly && miniData.format === 'glb' && !entry.lodSwapPending) {
              const desiredLod = getDesiredModelLod(miniData, entry.group, entry.lodLevel);
              if (desiredLod !== entry.lodLevel) {
                const distSq = camera.position.distanceToSquared(entry.group.position);
                if (!pendingLodSwap || distSq < pendingLodSwap.distSq) {
                  pendingLodSwap = { miniData, entry, desiredLod, distSq };
                }
              }
            }
          }
        });
      }

      // 3) Personagens, NPCs e monstros (lista enxuta: normalmente 1–20 atores vivos)
      characterEntries.forEach((entry, miniId) => {
        const miniModeData = roomMinisMap?.[miniId];
        const selectedInTable =
          !isGameMode && (curSelMiniId === miniId || Boolean(curSelMiniSet?.has(miniId)));
        const ring = entry.selectionRing;
        ring.visible = selectedInTable;
        if (ring.visible && !ring.children.length) {
          ring.add(createYugiohCornerFrame(ring.userData.size, ring.userData.color));
        }
        // Morte em combate: caído rolando salvaguarda fica meio apagado;
        // morto vai apagando até sumir (o servidor remove depois).
        {
          const md = miniModeData;
          const dyingNow = Boolean(
            md && typeof md.hp === 'number' && md.hp <= 0 && md.deathSaves && !md.deathSaves.stable
          );
          const canHarvest = md?.sheet?.isMonster && !md.carcassHarvested;
          const goal = md?.dead ? (canHarvest ? 1 : 0) : dyingNow ? 0.55 : 1;
          const cur = entry.fadeOpacity ?? 1;
          if (cur !== goal) {
            const step = dt * (md?.dead ? 0.42 : 1.5);
            const nextOpacity = cur > goal ? Math.max(goal, cur - step) : Math.min(goal, cur + step);
            entry.fadeOpacity = nextOpacity;
            applyFadeOpacity(entry.group, nextOpacity);
          }
        }
        const isDirectDriven = miniId === directMovedId && directMovedDist > 1e-6;
        const dx = entry.targetX - entry.group.position.x;
        const dz = entry.targetZ - entry.group.position.z;
        const dist = Math.hypot(dx, dz);

        // Modo Tabuleiro: personagens se movem como peças de jogo (desliza com
        // um pulinho de casa em casa, sem animação de caminhada). A caminhada
        // contínua fica para o modo Game.
        const movesLikePiece = !isGameMode;
        const wantsBed = entry.pose === 'lying' && !miniModeData?.dead;
        const bedId = wantsBed ? miniModeData?.restingOnId : entry.bedMotion?.id;
        const bed = bedId ? miniEntries.get(bedId) : undefined;
        const bedData = bedId ? roomMinisMap?.[bedId] : undefined;
        if (!bed || !bedData || !miniModeData || miniModeData.dead ||
            (!wantsBed && Math.hypot(entry.targetX - bedData.x, entry.targetZ - bedData.z) > 3)) {
          entry.bedMotion = undefined;
        } else {
          if (wantsBed && entry.bedMotion?.id !== bedId) {
            entry.bedMotion = createBedMotion(entry.group, bedData, miniModeData);
          }
          entry.bedMotion?.move(bed, miniModeData, wantsBed, dt);
          if (!wantsBed && entry.bedMotion?.progress === 0) entry.bedMotion = undefined;
        }
        const finishingRestPose = Boolean(entry.bedMotion || entry.animControl?.isStandingUp?.());
        const prevPosX = entry.group.position.x;
        const prevPosZ = entry.group.position.z;
        if (isDirectDriven) {
          // Posição já integrada diretamente neste frame (120 FPS) antes da câmera.
          entry.pieceAxisKey = undefined;
        } else if (finishingRestPose) {
          // Primeiro termina de sair da cama/cadeira; depois anda até o destino.
          entry.pieceAxisKey = undefined;
        } else if (entry.pose === 'sitting' || entry.pose === 'lying') {
          // Deslocamento contínuo em velocidade humana (sem teleporte) ao acomodar no assento ou colchão.
          entry.pieceAxisKey = undefined;
          const maxStep = (entry.pose === 'lying' ? 1.85 : 2.15) * dt;
          if (dist <= Math.max(0.008, maxStep)) {
            entry.group.position.x = entry.targetX;
            entry.group.position.z = entry.targetZ;
          } else {
            entry.group.position.x += (dx / dist) * maxStep;
            entry.group.position.z += (dz / dist) * maxStep;
          }
        } else if (miniModeData?.activityPhase === 'ready' && miniModeData.activityPose === 'mining' && dist > 0.0005) {
          const step = Math.min(1, 2 * dt / dist);
          entry.group.position.x += dx * step;
          entry.group.position.z += dz * step;
        } else if (!movesLikePiece && entry.moveSpeed && dist > 0.0005 && dist < 3.4) {
          // Folga de ~1 pacote atrás do alvo, medida pela distância FILTRADA
          // (a instantânea sobe e desce a cada pacote e fazia a velocidade
          // oscilar): se um pacote atrasa, desacelera suave em vez de parar.
          entry.lagDistF =
            entry.lagDistF === undefined ? dist : THREE.MathUtils.damp(entry.lagDistF, dist, 3, dt);
          entry.speedVis =
            entry.speedVis === undefined ? entry.moveSpeed : THREE.MathUtils.damp(entry.speedVis, entry.moveSpeed, 7, dt);
          const lagGoal = Math.max(0.08, entry.speedVis * 0.12);
          const catchUp = THREE.MathUtils.clamp(0.8 + 0.2 * (entry.lagDistF / lagGoal), 0.8, 1.35);
          const v = entry.speedVis * catchUp * (1 + 0.5 * Math.max(0, dist - 1));
          const stepLen = Math.min(dist, v * dt);
          entry.group.position.x += (dx / dist) * stepLen;
          entry.group.position.z += (dz / dist) * stepLen;
        } else if (movesLikePiece && Math.abs(dx) > 0.03 && Math.abs(dz) > 0.03) {
          // Modo Tabuleiro: peça anda só na horizontal ou na vertical (em L),
          // primeiro no eixo mais longo, com um pulinho em cada trecho.
          const key = `${entry.targetX},${entry.targetZ}`;
          if (entry.pieceAxisKey !== key) {
            entry.pieceAxisKey = key;
            entry.pieceAxis = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z';
          }
          if (entry.pieceAxis === 'x') entry.group.position.x += dx * propMoveFactor;
          else entry.group.position.z += dz * propMoveFactor;
        } else {
          if (movesLikePiece && entry.pieceAxisKey) {
            // Terminou o primeiro trecho do L: encaixa e pula de novo pro segundo.
            if (Math.abs(dx) <= 0.03 && Math.abs(dz) > 0.03) entry.group.position.x = entry.targetX;
            if (Math.abs(dz) <= 0.03 && Math.abs(dx) > 0.03) entry.group.position.z = entry.targetZ;
            if (dist > 0.03) entry.hopProgress = 0;
            entry.pieceAxisKey = undefined;
          }
          const factor = !movesLikePiece ? charMoveFactor : propMoveFactor;
          entry.group.position.x += (entry.targetX - entry.group.position.x) * factor;
          entry.group.position.z += (entry.targetZ - entry.group.position.z) * factor;
        }

        // Mantém a posição ao vivo do ator sincronizada para a colisão espacial em O(1)
        const liveSlot = liveActorPositions.get(miniId);
        if (liveSlot) {
          liveSlot.x = entry.group.position.x;
          liveSlot.z = entry.group.position.z;
        }

        // Resolve apoio e nado antes da animação, inclusive em primeira pessoa.
        const pos = entry.group.position;
        const board = propsRef.current.roomState;
        if (entry.jumpVelY || entry.jumpOffsetY) {
          landing.feet = entry.jumpOffsetY ?? 0;
          landing.support.height = 0;
          if (board && miniModeData && !movesLikePiece && entry.jumpOffsetY) {
            getContinuousCollisionPenetration(board,miniModeData,pos.x,pos.z,
              liveActorPositions,undefined,landing);
          }
          if (stepJump(entry,landing.support.height,dt)) {
            entry.animControl?.setAirborne?.(false);
            if (!movesLikePiece) {
              const landSurface = getFootSurface(pos.x, pos.z);
              audioSynth.playLand({ x: pos.x, y: pos.y + 0.05, z: pos.z }, landSurface);
            }
          }
        }
        const isAirborneNow = Boolean(entry.jumpVelY);
        const depthWeight = !movesLikePiece && !entry.jumpOffsetY && !miniModeData?.dead &&
          entry.pose !== 'sitting' && entry.pose !== 'lying' ? swimWeight(board,pos.x,pos.z,oceanSurfaceY) : 0;
        const inWater = depthWeight > 0;
        // Ao sair, a pose não pode continuar abaixo da rampa.
        const swimBlend = Math.min(depthWeight, THREE.MathUtils.damp(entry.swimBlend ?? 0,depthWeight,12,dt));
        entry.swimBlend = swimBlend < .002 ? 0 : swimBlend;
        if (miniId === gameCameraFollowId && inWater) {
          swimmerWater.value.set(pos.x,pos.z,swimBlend*(.2+.55*entry.walkBlend));
        }
        entry.swimRig?.restore();
        if (!movesLikePiece && !isAirborneNow && entry.pose !== 'lying' && entry.pose !== 'sitting') {
          const traveled =
            (isDirectDriven ? directMovedDist : 0) +
            Math.hypot(entry.group.position.x - prevPosX, entry.group.position.z - prevPosZ);
          const md = miniModeData;
          const sizeK = Math.max(0.6, Math.min(3, (md?.footprint || 1) * (md?.scaleMultiplier || 1)));
          const speedNow = dt > 0 ? traveled / dt : 0;
          const running = speedNow > 3.3;
          const stride = (running ? 1.15 : 0.78) * Math.sqrt(sizeK);
          if (traveled > 0.0004 && traveled < 0.6) {
            entry.stepDistAccum = (entry.stepDistAccum ?? stride * 0.6) + traveled;
            if (entry.stepDistAccum >= stride) {
              entry.stepDistAccum = 0;
              const p = entry.group.position;
              audioSynth.playFootstep(md?.footprint || 1, md?.scaleMultiplier || 1, {
                position: { x: p.x, y: p.y + 0.05, z: p.z },
                surface: getFootSurface(p.x, p.z),
                running,
                sourceId: miniId,
              });
            }
          } else if (traveled <= 0.0004) {
            // Parado: o primeiro passo ao voltar a andar sai logo.
            entry.stepDistAccum = stride * 0.6;
          }
        }

        let isVisible = true;
        if (entry.unloadedOutOfView) {
          isVisible = false;
        } else if (miniId === hiddenFirstPersonMiniId) {
          isVisible = false;
        } else if (miniId === gameCameraFollowId || miniId === directMovedId) {
          // Nunca oculta por frustum o personagem controlado/seguido pela câmera no ombro
          isVisible = true;
        } else {
          const cullRadius = entry.cullRadius || 2.0;
          _cullSphere.center.set(
            entry.group.position.x,
            entry.group.position.y + cullRadius * 0.5,
            entry.group.position.z
          );
          _cullSphere.radius = cullRadius;
          isVisible = _cullFrustum.intersectsSphere(_cullSphere);
        }
        entry.group.visible = isVisible;

        {
          let pieceArc = 0;
          if (movesLikePiece) {
            if (entry.hopProgress < 1) {
              entry.hopProgress = Math.min(1, entry.hopProgress + dt * 3.4);
            }
            pieceArc = Math.sin(entry.hopProgress * Math.PI) * 0.34 * Math.min(1, dist + 0.3);
          }
          // Keep character feet grounded smoothly along continuous slopes & elevations
          if (movesLikePiece) {
            entry.group.position.y = THREE.MathUtils.damp(
              entry.group.position.y,
              entry.targetY + pieceArc,
              14,
              dt
            );
          } else if (!isDirectDriven) {
            const groundY = getCharacterGroundY(
              propsRef.current.roomState,
              entry.group.position.x,
              entry.group.position.z
            );
            const deltaY = groundY - entry.group.position.y;
            if (Math.abs(deltaY) <= 0.22) {
              // Rampa contínua: segue a superfície exata sob os pés sem afundar no bloco
              entry.group.position.y = groundY;
            } else {
              // Degrau seco / teleporte: sobe rápido (sem atravessar) e desce suave
              entry.group.position.y = THREE.MathUtils.damp(
                entry.group.position.y,
                groundY,
                deltaY > 0 ? 28 : 18,
                dt
              );
            }
          }

          if (movesLikePiece || entry.bedMotion || entry.pose === 'sitting' || entry.pose === 'lying') {
            entry.walkHoldTimer = 0;
          } else if (dist > 0.045) {
            entry.walkHoldTimer = Math.max(entry.walkHoldTimer, 0.2);
          } else if (entry.walkHoldTimer > 0) {
            entry.walkHoldTimer = Math.max(0, entry.walkHoldTimer - dt);
          }

          if (isVisible || miniId === hiddenFirstPersonMiniId || entry.bedMotion) {
            const supportId = miniModeData?.restingOnId ?? entry.seat?.id;
            const supportData = supportId ? roomMinisMap?.[supportId] : undefined;
            const supportEntry = supportId ? miniEntries.get(supportId) : undefined;
            const hasValidSupport = Boolean(supportData && supportEntry);
            // Sentar e deitar exigem um móvel válido (cadeira/banco/cama); nunca no vazio!
            const isLying = Boolean(entry.bedMotion);
            const isSitting = entry.pose === 'sitting' && !!miniModeData?.restingOnId && hasValidSupport;
            if (isSitting && (entry.seat?.id !== supportId || entry.seat?.slot !== (miniModeData.restingSlot ?? 0))) {
              entry.seat = { id: supportId, slot: miniModeData.restingSlot ?? 0 };
            }
            const isCrouching = entry.pose === 'crouching';
            const isWalking =
              !isLying &&
              !isSitting &&
              !entry.animControl?.isStandingUp?.() &&
              !movesLikePiece &&
              (dist > 0.035 || entry.walkHoldTimer > 0);
            for (const child of entry.group.children) {
              if (child.userData.isMiniBase) child.visible = !isGameMode && !isLying;
              if (child.userData.isShadow) {
                child.visible = !isLying && !isSitting && !inWater;
                child.scale.setScalar(isGameMode ? 0.88 + Math.min(0.3, entry.jumpOffsetY ?? 0) : 1);
              }
            }
            entry.walkBlend = THREE.MathUtils.damp(entry.walkBlend, isWalking ? 1 : 0, 11, dt);
            if (entry.walkBlend > 0.005) {
              entry.walkPhase += dt * 11.5;
            }

            // Conversa em turnos: os dois do par alternam entre falar e
            // ouvir. A fase depende do par para conversas nao ficarem em sincronia.
            const partner = entry.conversationPartnerId
              ? miniEntries.get(entry.conversationPartnerId)
              : undefined;
            const isConversing = Boolean(partner) && !isWalking && !isLying;
            const TALK_TURN = 2.8;
            const pairTime =
              elapsed + (partner ? (entry.idleBreathOffset + partner.idleBreathOffset) * 1.7 : 0);
            const turnIndex = Math.floor(pairTime / TALK_TURN);
            const isSpeaker =
              isConversing &&
              (miniId < (entry.conversationPartnerId as string)) === (turnIndex % 2 === 0);

            // Reduz a frequência do esqueleto para NPCs distantes no Modo Game (30Hz >13m, 20Hz >22m),
            // mantendo o personagem do jogador, personagens próximos e combate em 60–120 FPS nativos.
            const camDistSq = camera.position.distanceToSquared(entry.group.position);
            const canThrottleNpcAnim =
              isGameMode &&
              !selectedInTable &&
              miniId !== gameCameraFollowId &&
              miniId !== directMovedId &&
              !entry.jumpOffsetY && !entry.swimBlend &&
              !entry.bedMotion &&
              !propsRef.current.roomState?.combat?.active &&
              (camDistSq > 169 ||
                (camDistSq > 100 &&
                  entry.animControl?.isIdle?.() &&
                  !isWalking &&
                  entry.walkBlend < 0.005 &&
                  !isSitting &&
                  !isLying &&
                  !isSpeaker &&
                  !miniModeData?.activityTarget &&
                  !miniModeData?.heldDrink));
            const targetAnimInterval = camDistSq > 484 ? 1 / 20 : 1 / 30;
            const animDt = dt + (entry.idleAnimElapsed ?? 0);
            const deferIdle =
              canThrottleNpcAnim &&
              entry.idleAnimElapsed !== undefined &&
              animDt < targetAnimInterval;
            entry.idleAnimElapsed = canThrottleNpcAnim ? (deferIdle ? animDt : 0) : undefined;
            if (entry.animControl && !deferIdle) {
              const ctl = entry.animControl;
              const nowMs = performance.now();
              const miniNow = roomMinisMap?.[miniId];

              // Velocidade real do personagem: quando pilotado diretamente a 120 FPS, usa a velocidade
              // exata integrada (sem ruído de deltaPos/dt que fazia a animação tremer ao correr).
              if (isDirectDriven && typeof entry.drivenSpeed === 'number') {
                entry.speedSmooth = THREE.MathUtils.damp(entry.speedSmooth ?? 0, entry.drivenSpeed, 10, dt);
              } else if (entry.lastPosX !== undefined && entry.lastPosZ !== undefined && dt > 0) {
                const speed =
                  Math.hypot(
                    entry.group.position.x - entry.lastPosX,
                    entry.group.position.z - entry.lastPosZ
                  ) / dt;
                entry.speedSmooth = THREE.MathUtils.damp(entry.speedSmooth ?? 0, Math.min(speed, 12), 6, dt);
              }
              entry.lastPosX = entry.group.position.x;
              entry.lastPosZ = entry.group.position.z;
              // Peça do tabuleiro não corre nem anda: só desliza/pula.
              const sp = movesLikePiece ? 0 : entry.speedSmooth ?? 0;
              entry.running = entry.running ? sp > 2.8 : sp > 3.5;

              const dead = Boolean(miniNow && typeof miniNow.hp === 'number' && miniNow.hp <= 0);
              const inCombat = Boolean(
                propsRef.current.roomState?.combat?.active && miniNow && !miniNow.isPropOnly
              );
              const isDancingNow = Boolean(ctl.isDancing?.());
              const isStandingUpNow = Boolean(ctl.isStandingUp?.());
              const activeDrinkUrl =
                !dead &&
                !inCombat &&
                !isLying &&
                !isDancingNow &&
                !isStandingUpNow &&
                !miniNow?.weaponsDrawn &&
                !miniNow?.activityTarget &&
                miniNow?.heldDrink?.modelUrl
                  ? miniNow.heldDrink.modelUrl
                  : null;
              const weaponsDrawn =
                !dead &&
                !isLying &&
                !isSitting &&
                !isDancingNow &&
                !isStandingUpNow &&
                !activeDrinkUrl &&
                !miniNow?.activityTarget &&
                (inCombat || nowMs < (entry.alertUntil ?? 0) || Boolean(miniNow?.weaponsDrawn));
              const shooting = !bow.active && combatShot?.id === miniId;
              const aiming = bow.active?.id === miniId || shooting;
              const shouldStowWeapons = Boolean((inWater && !aiming) || (aiming && !casting) || (!dead && (isSitting || isLying || miniNow?.activityTarget)));
              if (entry.animVisual) restoreRestPose(entry.animVisual);
              entry.weaponHolster?.restorePose();
              const alert = !aiming && !dead && weaponsDrawn;

              ctl.setDead(dead);
              ctl.setLying?.((ctl.setBedProgress ? isLying : wantsBed && hasValidSupport) && !dead);
              if (entry.bedMotion) ctl.setBedProgress?.(entry.bedMotion.progress);
              ctl.setSitting?.(isSitting && !isLying && !dead);
              if (dead || inCombat || miniNow?.activityTarget) entry.afterRest = undefined;
              if (entry.afterRest && !isLying && !isSitting && !ctl.isStandingUp?.()) {
                ctl.playEmote?.(entry.afterRest);
                entry.afterRest = undefined;
              }
              ctl.setCrouching?.(isCrouching && !dead && !isSitting && !isLying);
              ctl.setWalking(isWalking && !dead && !inWater);
              ctl.setRunning(entry.running && !isCrouching);
              ctl.setAlert(alert && !isSitting);
              ctl.setTalking(isSpeaker);
              ctl.setLocomotionSpeed(sp);
              ctl.setTurnRate?.(movesLikePiece || isLying || isSitting || dead ? 0 : entry.yawRateF ?? 0);
              if (ctl.stepMixer) {
                ctl.stepMixer(animDt);
              } else {
                ctl.mixer.update(animDt);
              }
              ctl.applyProceduralLayer?.(animDt);
              entry.weaponHolster?.step(
                animDt, entry.group.rotation.y, weaponsDrawn || (aiming && casting), shouldStowWeapons,
                !aiming && !dead && !isLying && !isDancingNow && !isStandingUpNow && !inCombat && !miniNow?.activityTarget,
                aiming ? null : activeDrinkUrl,
                nowMs < (entry.axeUntil ?? 0) ? 'axe' : inCombat ? 'ready' : undefined
              );
            }

            if (!isSitting && !entry.animControl?.isStandingUp?.()) entry.seat = undefined;
            if (entry.animVisual) {
              const visual = entry.animVisual;
              const b = entry.walkBlend;
              // Sem o pedestal no modo Game, o alvo vertical do personagem e exatamente -0.085.
              const baseGroundY =
                isGameMode && miniModeData?.showBase && miniModeData.format !== 'image'
                  ? -0.085
                  : 0;

              // Keep boot soles just above the lid through the idle weight shift.
              const jumpY = (entry.jumpOffsetY || 0) + (entry.jumpSupport ? .012 : 0);

              if (entry.bedMotion && bed) {
                entry.idleElapsed = 0;
                entry.idleGestureElapsed = 0;
                entry.bedMotion.align(visual, bed, baseGroundY, !!entry.animControl?.setBedProgress, !!entry.animControl?.hasLyingClip);
              } else if (entry.seat && supportEntry && supportData) {
                entry.idleElapsed = 0;
                entry.idleGestureElapsed = 0;
                // Mantém o mesmo apoio durante a saída, mesmo após a sala limpar restingOnId.
                const progress = isSitting
                  ? entry.animControl?.getSitEnterProgress?.() ?? 1
                  : 1 - (entry.animControl?.getSitExitProgress?.() ?? 1);
                alignSeat(entry.group, visual, supportEntry, supportData, entry.seat.slot, baseGroundY, progress);
              // Movimento sempre cancela o gesto ambiente imediatamente.
              } else if (entry.swimBlend && !jumpY) {
                const weight = entry.swimBlend;
                const h = visual.userData.heroHeight || visual.userData.normalizedHeight || 1.38;
                const stroking = bow.active?.id !== miniId && !miniModeData?.activityTarget;
                const motion = entry.swimMotion = THREE.MathUtils.damp(entry.swimMotion ?? 0,
                  stroking && isWalking ? 1 : 0, 5,dt);
                const phase = entry.swimPhase = ((entry.swimPhase ?? 0) + dt*(2.1+motion*(1.55+Math.min(2.5,entry.speedSmooth ?? 0)*.6))) % (2*Math.PI);
                floatBody(visual,pos.y,oceanSurfaceY,baseGroundY,h,phase,motion,weight);
                if (stroking && entry.animControl) {
                  if (entry.swimRig?.model !== visual) entry.swimRig = createSwimRig(visual);
                  entry.swimRig.pose(entry.group.rotation.y,phase,motion,weight);
                }
              } else if (isWalking || b > 0.08) {
                entry.idleElapsed = 0;
                entry.idleGestureElapsed = 0;
                visual.position.x = THREE.MathUtils.damp(visual.position.x, 0, 10, dt);
                visual.position.y = jumpY > 0 ? baseGroundY + jumpY : THREE.MathUtils.damp(visual.position.y, baseGroundY, 10, dt);
                visual.position.z = THREE.MathUtils.damp(visual.position.z, 0, 10, dt);
                // Procedural stride for characters without a skeletal Walk clip.
                if (!entry.animControl?.hasWalkClip && b > 0.003 && jumpY <= 0) {
                  visual.position.y = baseGroundY + Math.abs(Math.sin(entry.walkPhase)) * 0.11 * b;
                  visual.rotation.z = Math.sin(entry.walkPhase) * 0.085 * b;
                  visual.rotation.x = 0.075 * b;
                  visual.rotation.y = Math.cos(entry.walkPhase) * 0.055 * b;
                } else {
                  // Inclina o corpo para dentro da curva (com banda morta para não tremer em linha reta).
                  const rawYawRate = entry.yawRateF ?? 0;
                  const cleanYawRate = Math.abs(rawYawRate) < 0.18 ? 0 : rawYawRate;
                  const bank = isGameMode
                    ? THREE.MathUtils.clamp(-cleanYawRate * (entry.speedSmooth ?? 0) * 0.012, -0.14, 0.14)
                    : 0;
                  visual.rotation.x = THREE.MathUtils.damp(visual.rotation.x, 0, 10, dt);
                  visual.rotation.y = THREE.MathUtils.damp(visual.rotation.y, 0, 10, dt);
                  visual.rotation.z = THREE.MathUtils.damp(visual.rotation.z, bank, 12, dt);
                }
              } else {
                entry.idleElapsed += dt;
                entry.idleGestureElapsed = 0;

                const standUpDamp = entry.animControl?.isStandingUp?.() ? 4.5 : 8;
                visual.position.x = THREE.MathUtils.damp(visual.position.x, 0, 8, dt);
                visual.position.y = jumpY > 0 ? baseGroundY + jumpY : THREE.MathUtils.damp(visual.position.y, baseGroundY, standUpDamp, dt);
                visual.position.z = THREE.MathUtils.damp(visual.position.z, 0, 8, dt);
                visual.rotation.x = THREE.MathUtils.damp(
                  visual.rotation.x,
                  Math.sin(elapsed * 1.55 + entry.idleBreathOffset) * 0.006,
                  8,
                  dt
                );
                visual.rotation.y = THREE.MathUtils.damp(visual.rotation.y, 0, 10, dt);
                visual.rotation.z = THREE.MathUtils.damp(visual.rotation.z, 0, 10, dt);
              }
            }
          }
        }

        // A curva da cama já controla a direção do quadril na entrada e na saída.
        if (entry.bedMotion) return;
        // Shortest-angle rotation damping
        const activityTarget = miniModeData?.activityTarget;
        const automaticFacingY = activityTarget
          ? Math.atan2(activityTarget.x - activityTarget.originX, activityTarget.z - activityTarget.originZ)
          : entry.interactionFacingY ?? (!entry.manualFacingOverride ? entry.ambientFacingY : undefined);
        const desiredRotY =
          entry.isCharacter &&
          entry.pose !== 'sitting' &&
          entry.pose !== 'lying' &&
          dist <= 0.035 &&
          automaticFacingY !== undefined
            ? automaticFacingY
            : entry.targetRotY;
        let diffRot = desiredRotY - entry.group.rotation.y;
        while (diffRot > Math.PI) diffRot -= Math.PI * 2;
        while (diffRot < -Math.PI) diffRot += Math.PI * 2;
        const isAmbientTurn = desiredRotY !== entry.targetRotY;
        const rotBefore = entry.group.rotation.y;
        if (
          !activityTarget && entry.drivenRotY !== undefined &&
          (entry.drivenRotUntil ?? 0) > performance.now() &&
          isGameMode &&
          entry.pose !== 'lying' &&
          entry.pose !== 'sitting'
        ) {
          let dDriven = entry.drivenRotY - entry.group.rotation.y;
          while (dDriven > Math.PI) dDriven -= Math.PI * 2;
          while (dDriven < -Math.PI) dDriven += Math.PI * 2;
          entry.group.rotation.y += dDriven * (1 - Math.exp(-22 * dt));
        } else {
          entry.group.rotation.y += diffRot * (1 - Math.exp(-(isAmbientTurn ? 6.5 : 14) * dt));
        }
        if (entry.isCharacter && dt > 0) {
          entry.yawRateF = THREE.MathUtils.damp(
            entry.yawRateF ?? 0,
            THREE.MathUtils.clamp((entry.group.rotation.y - rotBefore) / dt, -8, 8),
            10,
            dt
          );
        }
      });
      fishingWater.value.set(-100, -100);
      if (combatShot && !bow.active) {
        const { id, effect, release, weapon, fired } = combatShot;
        const actor = roomMinisMap?.[id];
        const entry = miniEntries.get(id);
        if (actor && entry?.animVisual && !actor.dead) {
          const age = animLoopStart - release;
          const arrow = effect.arrow!;
          bowDirection.set(effect.toX - effect.fromX, arrow.toY - arrow.fromY + arrow.arc,
            effect.toZ - effect.fromZ).normalize();
          archery.pose(entry.animVisual, entry.group.position, bowDirection, weapon,
            actor.pose === 'crouching', (actor.footprint || 1) * (actor.scaleMultiplier || 1),
            THREE.MathUtils.smoothstep(age, -480, -280), fired ? 0 : THREE.MathUtils.smoothstep(age, -360, -40),
            fired ? age / 1000 : 1, !fired);
        }
      }
      if (bow.active) {
        const actor = roomMinisMap?.[bow.active.id];
        const entry = miniEntries.get(bow.active.id);
        const weapon = equippedBow(actor);
        if (!entry?.animVisual || !actor || (!weapon && !casting) || gameCameraFollowId !== actor.id) {
          stopAim();
        } else {
          const count = shotsAvailable(actor);
          const spell = casting ? ELEMENTS[elementIndex] : undefined;
          const charge = bow.charge(animLoopStart);
          const lift = THREE.MathUtils.smoothstep(animLoopStart - bow.active.started, 0, 240);
          const releaseAge = (animLoopStart - bow.lastShot) / 1000;
          camera.getWorldDirection(bowDirection);
          const scale = (actor.footprint || 1) * (actor.scaleMultiplier || 1);
          if (spell) {
            magic.pose(actor.id, entry.animVisual, entry.group.position, bowDirection, spell,
              actor.pose === 'crouching', scale, lift, charge, releaseAge, animLoopStart);
          } else if (weapon) {
            archery.pose(entry.animVisual, entry.group.position, bowDirection, weapon,
              actor.pose === 'crouching', scale, lift, charge, releaseAge, count > 0);
          }
          if (aimHud.current && aimReadout.current) {
            const hud = aimHud.current;
            hud.hidden = false;
            hud.style.setProperty('--draw', String(charge));
            const button = bow.active.pad ? 'RT / R2' : 'botão esquerdo';
            const status = releaseAge < 0.7 ? 'Recarregando…' : bow.drawStart === null
              ? 'Segure o ' + button : (spell ? 'Solte para lançar' : 'Solte para atirar') + ' · ' + Math.round(charge * 100) + '%';
            const animal = aimWildlife(actor,charge,spell);
            const distant = !animal && charge < 1 && (count || spell) ? aimWildlife(actor,1,spell) : undefined;
            if (animal?.kind === 'fish') fishingWater.value.set(animal.x,animal.z);
            const locked = Boolean(animal && (spell || count));
            hud.style.color = locked ? '#76ffba' : spell ? SPELLS[spell].color : !count ? '#ff947b' : charge === 1 ? '#ffd16a' : 'white';
            const label = distant ? distant.name + ' · Carregue mais para alcançar' :
              animal && locked ? animal.name + ' · ' + status :
              spell ? SPELLS[spell].hint + ' · ' + status :
              count ? `${count} ${count === 1 ? 'flecha' : 'flechas'} · ${status}` : 'Sem flechas · Fabrique na mochila';
            if (aimReadout.current.textContent !== label) aimReadout.current.textContent = label;
          }
        }
      }
      // Também cobre ordens de caminhada por clique, sem renderizar o React a cada quadro.
      const followedEntry = gameCameraFollowId ? miniEntries.get(gameCameraFollowId) : undefined;
      const movingToOrder = followedEntry && Math.hypot(
        followedEntry.targetX - followedEntry.group.position.x,
        followedEntry.targetZ - followedEntry.group.position.z
      ) > 0.05;
      const moving = gameMoveKeys.size > Number(gameMoveKeys.has('shift')) ||
        hasGamepadGameMove || directMovedDist > 0 || rolling || movingToOrder;
      gameHud.update(animLoopStart, !isGameMode ? 'ready' :
        gpUiBlocking || propsRef.current.playerPhotoMode ? 'busy' :
          bow.active ? 'aiming' : moving ? 'moving' : 'ready');
      if (pendingLodSwap) {
        const chosenLod = pendingLodSwap as {
          miniData: MiniatureData;
          entry: MiniVisualEntry;
          desiredLod: ModelLodLevel;
          distSq: number;
        };
        void swapMiniLod(chosenLod.miniData, chosenLod.entry, chosenLod.desiredLod);
      }
      perfAnimMs = performance.now() - animLoopStart;

      // Atualiza o mapa de sombras apenas quando estruturas/props/iluminação realmente mudam.
      // Personagens móveis usam sombra de contato 120 FPS + receiveShadow = true (sem projetar
      // auto-sombra congelada), zerando piscadas e shadow passes durante caminhada e corrida!
      if (!isSoftwareGl && renderer.shadowMap.enabled) {
        const mapSpan = Math.max(boardCols, boardRows);
        const coverWholeMap = mapSpan <= 36;
        const desiredHalf = coverWholeMap ? Math.max(12, Math.ceil(mapSpan * 0.65)) : 18;
        let forceShadowUpdateNow = false;
        if (keyLight.shadow.camera.right !== desiredHalf) {
          keyLight.shadow.camera.left = -desiredHalf;
          keyLight.shadow.camera.right = desiredHalf;
          keyLight.shadow.camera.top = desiredHalf;
          keyLight.shadow.camera.bottom = -desiredHalf;
          keyLight.shadow.camera.updateProjectionMatrix();
          shadowsDirty = true;
          forceShadowUpdateNow = true;
        }
        if (coverWholeMap) {
          const mapCenterX = (boardCols - 1) / 2;
          const mapCenterZ = (boardRows - 1) / 2;
          const recenterX = mapCenterX - keyLight.target.position.x;
          const recenterZ = mapCenterZ - keyLight.target.position.z;
          if (Math.abs(recenterX) > 0.25 || Math.abs(recenterZ) > 0.25) {
            keyLight.position.x += recenterX;
            keyLight.position.z += recenterZ;
            keyLight.target.position.x = mapCenterX;
            keyLight.target.position.z = mapCenterZ;
            keyLight.target.updateMatrixWorld();
            shadowsDirty = true;
            forceShadowUpdateNow = true;
          }
        } else if (isGameMode && followedEntry) {
          const snapStep = 2;
          const goalTx = Math.round(followedEntry.group.position.x / snapStep) * snapStep;
          const goalTz = Math.round(followedEntry.group.position.z / snapStep) * snapStep;
          const shiftX = goalTx - keyLight.target.position.x;
          const shiftZ = goalTz - keyLight.target.position.z;
          if (Math.abs(shiftX) >= 8 || Math.abs(shiftZ) >= 8) {
            keyLight.position.x += shiftX;
            keyLight.position.z += shiftZ;
            keyLight.target.position.x = goalTx;
            keyLight.target.position.z = goalTz;
            keyLight.target.updateMatrixWorld();
            shadowsDirty = true;
            // Sempre re-renderiza no MESMO quadro em que a câmera de sombra moveu para
            // nunca dessincronizar a matriz de sombra com o shadow map (evita piscar).
            forceShadowUpdateNow = true;
          }
        }

        if (anyPropMoved) {
          shadowRefreshAccum += dt;
          if (shadowRefreshAccum >= 0.16) {
            shadowRefreshAccum = 0;
            shadowsDirty = true;
          }
        } else if (wasAnyMiniMoved) {
          shadowRefreshAccum = 0;
          shadowsDirty = true;
        }
        wasAnyMiniMoved = anyPropMoved;
        if (shadowsDirty) {
          const streaming = isStreamingModels();
          if (forceShadowUpdateNow || !streaming || now >= shadowStreamThrottleUntil) {
            renderer.shadowMap.needsUpdate = true;
            shadowsDirty = false;
            perfShadowUpdated = true;
            if (streaming && !forceShadowUpdateNow) {
              shadowStreamThrottleUntil = now + 280;
            }
          }
        }
      }

      // Subtle brazier flame flicker & tile frustum/distance culling + pool estável de PointLights
      let idx = 0;
      const tileCullDistSq = tileCullDist * tileCullDist;
      activeTileLightCandidates.length = 0;
      updateStylizedFlameTime(elapsed);
      if (camMovedForCull && tileEntries.size > 0) {
        tileEntries.forEach((t) => {
          _cullSphere.center.set(t.group.position.x, t.group.position.y + 0.6, t.group.position.z);
          _cullSphere.radius = 1.65;
          const distToCamSq = camera.position.distanceToSquared(_cullSphere.center);
          t.group.visible =
            distToCamSq <= tileCullDistSq && _cullFrustum.intersectsSphere(_cullSphere);
        });
      }
      tileLightOrFlameEntries.forEach((t) => {
        idx++;
        if (t.group.visible && t.flameMesh) {
          const wave = Math.sin(elapsed * 9.5 + idx * 1.7) * 0.06 + Math.cos(elapsed * 14 + idx) * 0.04;
          t.flameMesh.scale.set(1 + wave * 0.3, 1 + wave * 0.6, 1 + wave * 0.3);
        }
        if (t.group.visible && t.tileLightSource && tileLightPool.length > 0) {
          const ls = t.tileLightSource;
          const ldx = ls.x - camera.position.x;
          const ldy = ls.y - camera.position.y;
          const ldz = ls.z - camera.position.z;
          const distSq = ldx * ldx + ldy * ldy + ldz * ldz;
          if (distSq <= 18 * 18) {
            activeTileLightCandidates.push({ ls, distSq, idx });
          }
        }
      });
      if (lightOrFlameEntries.size > 0) {
        roastsByStation.clear();
        const roastTime = Date.now();
        characterEntries.forEach((_, actorId) => {
          const roast = roomMinisMap?.[actorId]?.roast;
          if (roast && (!roastsByStation.has(roast.stationId) || actorId === propsRef.current.selectedMiniId)) {
            roastsByStation.set(roast.stationId, roast);
          }
        });
        lightOrFlameEntries.forEach((mEntry, stationId) => {
          idx++;
          if (mEntry.group.visible && mEntry.flameMesh) {
            const wave =
              Math.sin(elapsed * 9.5 + idx * 1.7) * 0.06 +
              Math.cos(elapsed * 14 + idx) * 0.04;
            mEntry.spit?.update(roastsByStation.get(stationId), roastTime);
            mEntry.flameMesh.scale.set(1 + wave * 0.3, 1 + wave * 0.6, 1 + wave * 0.3);
          }
          if (tileLightPool.length === 0) return;
          const cls = mEntry.ceilingLightSource;
          if (!cls) return;
          const liveX = mEntry.group.position.x;
          const liveZ = mEntry.group.position.z;
          const liveY = mEntry.group.position.y + Math.max(0.5, cls.y - BASE_THICKNESS);
          const ldx = liveX - camera.position.x;
          const ldy = liveY - camera.position.y;
          const ldz = liveZ - camera.position.z;
          const distSq = ldx * ldx + ldy * ldy + ldz * ldz;
          if (distSq <= 22 * 22) {
            let liveLs = mEntry.liveCeilingLight;
            if (!liveLs) {
              liveLs = { ...cls, x: liveX, y: liveY, z: liveZ, hasFlame: true };
              mEntry.liveCeilingLight = liveLs;
            } else {
              liveLs.x = liveX;
              liveLs.y = liveY;
              liveLs.z = liveZ;
            }
            activeTileLightCandidates.push({
              ls: liveLs,
              distSq,
              idx,
            });
          }
        });
      }
      if (tileLightPool.length > 0) {
        if (activeTileLightCandidates.length > tileLightPool.length) {
          activeTileLightCandidates.sort((a, b) => a.distSq - b.distSq);
        }
        const activeCount = Math.min(tileLightPool.length, activeTileLightCandidates.length);
        for (let i = 0; i < activeCount; i++) {
          const cand = activeTileLightCandidates[i];
          const ls = cand.ls;
          const light = tileLightPool[i];
          light.position.set(ls.x, ls.y, ls.z);
          light.color.setHex(ls.color);
          light.distance = ls.distance;
          light.decay = ls.decay;
          if (ls.hasFlame) {
            const wave =
              Math.sin(elapsed * 9.5 + cand.idx * 1.7) * 0.12 +
              Math.cos(elapsed * 14 + cand.idx) * 0.08;
            light.intensity = (ls.baseIntensity || 3.1) + wave * 1.1;
          } else {
            light.intensity = ls.baseIntensity;
          }
        }
        for (let i = activeCount; i < tileLightPool.length; i++) {
          tileLightPool[i].intensity = 0;
        }
      }

      let annIdx = 0;
      annotationEntries.forEach((a) => {
        annIdx++;
        if (camMovedForCull) {
          _cullSphere.center.set(a.group.position.x, a.group.position.y + 0.6, a.group.position.z);
          _cullSphere.radius = 3.5;
          const distToCamSq = camera.position.distanceToSquared(_cullSphere.center);
          a.group.visible =
            distToCamSq <= tileCullDistSq && _cullFrustum.intersectsSphere(_cullSphere);
        }
        const annVisible = a.group.visible;
        if (annVisible && a.crystalMesh) {
          const baseY = typeof a.crystalMesh.userData.baseY === 'number' ? a.crystalMesh.userData.baseY : 0.82;
          a.crystalMesh.position.y = baseY + Math.sin(elapsed * 2.4 + annIdx) * 0.065;
          a.crystalMesh.rotation.y = elapsed * 1.1 + annIdx;
        }
        if (annVisible && a.portalBeamMesh) {
          if (a.ringMesh) a.ringMesh.rotation.y = elapsed * 0.55 + annIdx;
          const beamPulse = 0.27 + Math.sin(elapsed * 2.6 + annIdx) * 0.08;
          (a.portalBeamMesh.material as THREE.MeshBasicMaterial).opacity = beamPulse;
          a.portalBeamMesh.rotation.y = -elapsed * 0.32 + annIdx;
        }
        if (annVisible && a.portalWispsGroup) {
          a.portalWispsGroup.rotation.y = elapsed * 1.15 + annIdx;
          a.portalWispsGroup.position.y = Math.sin(elapsed * 2.1 + annIdx) * 0.12;
        }
      });

      // Animação de ataques (linha + projétil + explosão no alvo)
      // Baloes de fala: entram com um "pop" e somem suavemente.
      if (activeSpeeches.length > 0) {
        const nowMs = performance.now();
        for (let i = activeSpeeches.length - 1; i >= 0; i -= 1) {
          const sp = activeSpeeches[i];
          const age = nowMs - sp.born;
          const left = sp.until - nowMs;
          if (left <= 0) {
            removeSpeechAt(i);
            continue;
          }
          const pop = Math.min(1, age / 180);
          const s = 0.7 + 0.3 * (1 - Math.pow(1 - pop, 3));
          sp.sprite.scale.set(sp.baseW * s, sp.baseH * s, 1);
          sp.mat.opacity = left < 450 ? left / 450 : Math.min(1, age / 140);
        }
      }

      for (let i = activeAttacks.length - 1; i >= 0; i -= 1) {
        const atk = activeAttacks[i];
        atk.age += dt;
        const travelDur = 0.14;
        if (atk.age <= travelDur) {
          const t = Math.min(1, atk.age / travelDur);
          atk.orb.position.lerpVectors(atk.start, atk.end, t);
          atk.beamMat.opacity = 0.95;
        } else {
          atk.orbMat.opacity = 0;
          const impT = Math.min(1, (atk.age - travelDur) / (atk.duration - travelDur));
          atk.beamMat.opacity = Math.max(0, 0.9 * (1 - impT * 1.4));
          const burstScale = atk.fireball.userData.isDragonFlame ? 1.8 : 3.1;
          atk.fireball.scale.setScalar(0.3 + impT * burstScale);
          atk.fireballMat.opacity = Math.max(0, (1 - impT) * 0.85);
          atk.ring.scale.setScalar(0.4 + impT * 4.2);
          atk.ringMat.opacity = Math.max(0, (1 - impT) * 0.9);
          atk.light.intensity = Math.max(0, (1 - impT * 1.6) * 14);
          for (const sp of atk.sparks) {
            sp.mesh.visible = true;
            sp.mesh.position.addScaledVector(sp.vel, dt);
            sp.vel.y -= 7.5 * dt;
            sp.mat.opacity = Math.max(0, 1 - impT);
          }
        }
        if (atk.age >= atk.duration) {
          attackEffectsRoot.remove(atk.group);
          atk.disposables.forEach((d) => d.dispose());
          activeAttacks.splice(i, 1);
        }
      }

      // Physical 3D Dice Bounce & Settling Simulation
      const rsForDice = propsRef.current.roomState;
      for (let i = activeDice.length - 1; i >= 0; i--) {
        const d = activeDice[i];
        d.age += dt;
        if (d.age >= d.maxAge) {
          diceRoot.remove(d.visual.group);
          d.visual.dispose();
          activeDice.splice(i, 1);
          continue;
        }

        const surfY = getSurfaceYForCoord(rsForDice, d.x, d.z);
        const restY = surfY + d.visual.restingOffsetY;

        if (!d.settled) {
          d.vy -= 24 * dt;
          d.x = Math.max(0.8, Math.min(14.2, d.x + d.vx * dt));
          d.z = Math.max(0.8, Math.min(14.2, d.z + d.vz * dt));
          const horizDrag = Math.exp(-3.2 * dt);
          d.vx *= horizDrag;
          d.vz *= horizDrag;
          d.y += d.vy * dt;

          const curSurf = getSurfaceYForCoord(rsForDice, d.x, d.z);
          const curRest = curSurf + d.visual.restingOffsetY;

          if (d.y <= curRest) {
            d.y = curRest;
            if (Math.abs(d.vy) > 1.35 && d.bounces < 3) {
              d.vy = -d.vy * 0.44;
              d.bounces += 1;
              d.spinSpeed *= 0.55;
            } else {
              d.vy = 0;
              d.vx = 0;
              d.vz = 0;
              d.settled = true;
            }
          }

          if (d.bounces === 0) {
            _diceSpinQuat.setFromAxisAngle(d.spinAxis, d.spinSpeed * dt);
            d.visual.dieMesh.quaternion.premultiply(_diceSpinQuat);
          } else if (!d.settled) {
            _diceSpinQuat.setFromAxisAngle(_diceSpinAxis, d.spinSpeed * dt * 0.45);
            d.visual.dieMesh.quaternion.premultiply(_diceSpinQuat);
            d.visual.dieMesh.quaternion.slerp(d.visual.targetQuat, 1 - Math.exp(-8 * dt));
          } else {
            d.visual.dieMesh.quaternion.slerp(d.visual.targetQuat, 1 - Math.exp(-16 * dt));
          }

          d.visual.group.position.set(d.x, 0, d.z);
          d.visual.dieMesh.position.y = d.y;
          d.visual.shadowMesh.position.y = curSurf + 0.015;
          const heightRatio = Math.max(0, Math.min(1, (d.y - curRest) / 2.8));
          const shadowScale = 1 - heightRatio * 0.42;
          d.visual.shadowMesh.scale.set(shadowScale, 1, shadowScale);
          (d.visual.shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.72 * (1 - heightRatio * 0.55);
          d.visual.badgeSprite.position.y = curRest + 0.62;
        } else {
          d.visual.dieMesh.quaternion.slerp(d.visual.targetQuat, 1 - Math.exp(-16 * dt));
          d.visual.dieMesh.position.y = THREE.MathUtils.damp(d.visual.dieMesh.position.y, restY, 18, dt);
          d.visual.shadowMesh.position.y = surfY + 0.015;
          d.visual.shadowMesh.scale.set(1, 1, 1);

          const spriteMat = d.visual.badgeSprite.material as THREE.SpriteMaterial;
          const fadeOutStart = d.maxAge - 0.65;
          if (d.age > fadeOutStart) {
            const rem = Math.max(0, (d.maxAge - d.age) / 0.65);
            spriteMat.opacity = rem;
            d.visual.dieMesh.scale.setScalar(0.3 + 0.7 * rem);
            (d.visual.shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.72 * rem;
          } else {
            spriteMat.opacity = Math.min(1, spriteMat.opacity + dt * 5.5);
          }
          d.visual.badgeSprite.position.y =
            restY + 0.62 + Math.sin(elapsed * 2.5 + i) * 0.025;
        }
      }

      const lavaPulse = 1.35 + Math.sin(elapsed * 2.2) * 0.25;
      terrainMaterials.lava.emissiveIntensity = lavaPulse;
      gameTerrainMaterials.lava.emissiveIntensity = lavaPulse;
      textures.waterMap.offset.x = (elapsed * 0.022) % 1;
      textures.waterMap.offset.y = (elapsed * 0.014) % 1;
      textures.waterBump.offset.x = (elapsed * 0.022) % 1;
      textures.waterBump.offset.y = (elapsed * 0.014) % 1;

      // Only the transparent cloud layer moves; stars, horizon and celestial
      // background remain fixed, avoiding a rotating-sky illusion.
      if (cloudDomeMesh.visible) {
        const cloudSpeed =
          activeEnvironment === 'hurricane'
            ? 0.42
            : activeEnvironment === 'volcano'
            ? 0.022
            : 0.018;
        cloudDomeMesh.rotation.y += dt * cloudSpeed;
      }
      if (starsPoints.visible) {
        starsMat.uniforms.uTime.value = elapsed;
      }
      if (activeEnvironment === 'sinister') {
        keyLight.intensity = 1.1 + Math.sin(elapsed * 3.1) * 0.12 + Math.sin(elapsed * 7.3) * 0.05;
      } else if (activeEnvironment === 'volcano') {
        keyLight.intensity = 2.0 + Math.sin(elapsed * 3.4) * 0.22 + Math.sin(elapsed * 7.9) * 0.1;
        const glowScale = 18 + Math.sin(elapsed * 3.8) * 2.4;
        volcanoGlowSprite.scale.set(glowScale, glowScale, 1);
        volcanoGlowMat.opacity = 0.3 + Math.sin(elapsed * 5.2) * 0.1;

        // Ballistic erupting lava fountain & arcing molten bombs from the crater
        const ejPosAttr = lavaEjectaGeo.attributes.position as THREE.BufferAttribute;
        const ejPosArr = ejPosAttr.array as Float32Array;
        const ejHeatAttr = lavaEjectaGeo.attributes.aHeat as THREE.BufferAttribute;
        const ejHeatArr = ejHeatAttr.array as Float32Array;
        for (let i = 0; i < ejectaCount; i++) {
          const st = ejectaState[i];
          st.age += dt;
          if (st.age >= st.life) {
            st.age %= st.life;
            const spreadAng = Math.random() * Math.PI * 2;
            const spreadSpd = 1.2 + Math.random() * 7.8;
            st.vx = Math.cos(spreadAng) * spreadSpd;
            st.vy = 10.5 + Math.random() * 13.5;
            st.vz = Math.sin(spreadAng) * spreadSpd;
          }
          const t = st.age;
          const off = i * 3;
          ejPosArr[off] = craterPos[0] + st.vx * t;
          ejPosArr[off + 1] = craterPos[1] + st.vy * t - 7.0 * t * t;
          ejPosArr[off + 2] = craterPos[2] + st.vz * t;
          ejHeatArr[i] = Math.max(0, Math.min(1, 1 - (t / st.life) * 0.88));
        }
        ejPosAttr.needsUpdate = true;
        ejHeatAttr.needsUpdate = true;

        // Animated downward-flowing lava streams along the volcano flanks
        const flPosAttr = lavaFlowGeo.attributes.position as THREE.BufferAttribute;
        const flPosArr = flPosAttr.array as Float32Array;
        const flHeatAttr = lavaFlowGeo.attributes.aHeat as THREE.BufferAttribute;
        const flHeatArr = flHeatAttr.array as Float32Array;
        for (let i = 0; i < flowCount; i++) {
          const fl = flowState[i];
          fl.t = (fl.t + dt * fl.speed) % 1;
          const path = lavaStreamPaths[fl.pathIdx];
          const segFloat = fl.t * (path.length - 1);
          const segIdx = Math.min(path.length - 2, Math.floor(segFloat));
          const segT = segFloat - segIdx;
          const p0 = path[segIdx];
          const p1 = path[segIdx + 1];
          const uPos = p0[0] + (p1[0] - p0[0]) * segT + Math.sin(elapsed * 2.2 + fl.phase) * 0.0016;
          const vPos = p0[1] + (p1[1] - p0[1]) * segT;
          skyUvToOffset(uPos, vPos, 84, scratchFlowCoord);
          const off = i * 3;
          flPosArr[off] = scratchFlowCoord[0];
          flPosArr[off + 1] = scratchFlowCoord[1];
          flPosArr[off + 2] = scratchFlowCoord[2];
          flHeatArr[i] = 0.35 + (1 - fl.t) * 0.65 * (0.75 + 0.25 * Math.sin(elapsed * 4.0 + fl.phase));
        }
        flPosAttr.needsUpdate = true;
        flHeatAttr.needsUpdate = true;
      } else if (activeEnvironment === 'hurricane') {
        hurricaneInnerWall.rotation.y += dt * 1.25;
        hurricaneOuterWall.rotation.y += dt * 0.78;
        const windPosAttr = windLineGeo.attributes.position as THREE.BufferAttribute;
        const windArr = windPosAttr.array as Float32Array;
        for (let i = 0; i < windStreakCount; i++) {
          const st = windStreaks[i];
          st.angle += dt * st.angularSpeed;
          const r = hurricaneRadiusBase * st.radiusFactor;
          const yBase = st.baseY + Math.sin(elapsed * 1.8 + st.yPhase) * 0.7;
          const a0 = st.angle;
          const a1 = st.angle + st.arcLen;
          const off = i * 6;
          windArr[off] = Math.cos(a0) * r;
          windArr[off + 1] = yBase;
          windArr[off + 2] = Math.sin(a0) * r;
          windArr[off + 3] = Math.cos(a1) * r;
          windArr[off + 4] = yBase + st.tilt;
          windArr[off + 5] = Math.sin(a1) * r;
        }
        windPosAttr.needsUpdate = true;
        const flash = Math.pow(
          Math.max(0, Math.sin(elapsed * 0.75) * Math.sin(elapsed * 2.1) * Math.sin(elapsed * 4.7)),
          14
        );
        rimLight.intensity = 0.8 + flash * 3.4;
        hemiLight.intensity = 0.88 + flash * 0.9;
      }
      if (weatherPoints.visible || snowPoints.visible || emberPoints.visible) {
        // Camera-local weather volume: climate follows the player's view instead
        // of filling and updating the entire board.
        weatherAnchor.position.x = camera.position.x;
        weatherAnchor.position.z = camera.position.z;
        weatherAnchor.position.y = snowPoints.visible || emberPoints.visible ? camera.position.y : 0;
      }
      if ((weatherPoints.visible || snowPoints.visible || emberPoints.visible) && ++weatherFrame % 2 === 0) {
        const wPos = weatherGeo.attributes.position as THREE.BufferAttribute;
        const wArray = wPos.array as Float32Array;
        const weatherDt = Math.min(0.05, dt * 2);
        const activeWeatherCount =
          activeEnvironment === 'fog'
            ? 380
            : activeEnvironment === 'volcano'
            ? 420
            : activeEnvironment === 'hurricane'
            ? 560
            : weatherCount;
        for (let i = 0; i < activeWeatherCount; i++) {
          const offset = i * 3;
          let wx = wArray[offset];
          let wy = wArray[offset + 1];
          let wz = wArray[offset + 2];
          const seed = weatherSeeds[i];
          if (activeEnvironment === 'snow') {
            const gust = 1.15 + Math.sin(elapsed * 0.48) * 0.48 + Math.sin(elapsed * 1.37) * 0.2;
            wy -= weatherDt * (3.8 + (seed % 2.6));
            wx += weatherDt * (0.85 * gust + Math.sin(elapsed * 1.1 + seed) * 0.5);
            wz += weatherDt * (0.35 * gust + Math.cos(elapsed * 0.9 + seed) * 0.42);
            if (wy < -8) {
              wy = 13 + Math.random() * 12;
              wx = (Math.random() - 0.5) * 44;
              wz = (Math.random() - 0.5) * 44;
            }
          } else if (activeEnvironment === 'fog') {
            wx += weatherDt * (0.45 + (seed % 0.35));
            wy = 0.7 + ((seed * 3.7) % 4.5) + Math.sin(elapsed * 0.5 + seed) * 0.25;
            if (wx > 22) wx = -22;
          } else if (activeEnvironment === 'volcano') {
            wy += weatherDt * (1.1 + (seed % 1.4));
            wx += Math.sin(elapsed * 1.4 + seed) * weatherDt * 0.85 + weatherDt * 0.35;
            wz += Math.cos(elapsed * 1.1 + seed) * weatherDt * 0.65;
            if (wy > 16) {
              wy = -6;
              wx = (Math.random() - 0.5) * 44;
              wz = (Math.random() - 0.5) * 44;
            }
          } else if (activeEnvironment === 'hurricane') {
            const r = Math.max(4, Math.hypot(wx, wz));
            const ang = Math.atan2(wz, wx) + weatherDt * (2.6 + (seed % 1.8));
            wx = Math.cos(ang) * r;
            wz = Math.sin(ang) * r;
            wy -= weatherDt * (2.8 + (seed % 2.0));
            if (wy < -2) {
              wy = 12 + Math.random() * 8;
              const newAng = Math.random() * Math.PI * 2;
              const newRad = 5 + Math.random() * 17;
              wx = Math.cos(newAng) * newRad;
              wz = Math.sin(newAng) * newRad;
            }
          } else if (activeEnvironment === 'sinister') {
            wy += weatherDt * (0.55 + (seed % 0.5));
            wx += Math.sin(elapsed * 0.8 + seed) * weatherDt * 0.45;
            if (wy > 14) {
              wy = 0.2;
              wx = (Math.random() - 0.5) * 38;
              wz = (Math.random() - 0.5) * 38;
            }
          }
          wArray[offset] = wx;
          wArray[offset + 1] = wy;
          wArray[offset + 2] = wz;
        }
        wPos.needsUpdate = true;
      }

      // Iluminação dinâmica (pulsante) sobre o item ou marcador selecionado / em movimento (apenas para o Mestre)
      const isGmGlow = propsRef.current.role === 'gm' && !isGameMode;
      const activeMiniId = isGmGlow ? propsRef.current.selectedMiniId : null;
      const activeAnnIdForGlow = isGmGlow ? draggingAnnId || propsRef.current.selectedAnnotationId : null;
      const glowMiniEntry = activeMiniId ? miniEntries.get(activeMiniId) : undefined;
      const glowAnnEntry = activeAnnIdForGlow ? annotationEntries.get(activeAnnIdForGlow) : undefined;
      if (glowMiniEntry) {
        const isProp = Boolean(propsRef.current.roomState?.miniatures?.[activeMiniId!]?.isPropOnly);
        selectionGlowLight.color.setHex(isProp ? 0x34d399 : 0xfbbf24);
        selectionGlowLight.position.set(
          glowMiniEntry.group.position.x,
          glowMiniEntry.group.position.y + 1.9,
          glowMiniEntry.group.position.z
        );
        selectionGlowLight.intensity = 2.8 + Math.sin(elapsed * 5.2) * 0.85;
      } else if (glowAnnEntry) {
        selectionGlowLight.color.setHex(0xfbbf24);
        selectionGlowLight.position.set(
          glowAnnEntry.group.position.x,
          glowAnnEntry.group.position.y + 1.7,
          glowAnnEntry.group.position.z
        );
        selectionGlowLight.intensity = 3.1 + Math.sin(elapsed * 5.2) * 0.85;
      } else {
        selectionGlowLight.intensity = 0;
      }

      if (motePoints.visible) {
        const moteAttr = moteGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < moteCount; i++) {
          const phase = moteSeeds[i * 2];
          const speed = moteSeeds[i * 2 + 1];
          let py = moteAttr.getY(i) + dt * speed;
          if (py > 3.8) py = 0.35;
          moteAttr.setY(i, py);
          moteAttr.setX(i, moteAttr.getX(i) + Math.sin(elapsed * 0.8 + phase) * dt * 0.08);
        }
        moteAttr.needsUpdate = true;
      }

      // 🌟 Atualizar Holofote, Feixe de Luz e Halo da Vez de Iniciativa
      const combat = propsRef.current.roomState?.combat;
      if (
        combat &&
        combat.active &&
        combat.phase !== 'initiative' &&
        Array.isArray(combat.entries) &&
        combat.entries.length > 0
      ) {
        const activeEntry = combat.entries[combat.turnIndex];
        const activeMiniId = activeEntry?.miniId || activeEntry?.id;
        const visualMini = activeMiniId ? miniEntries.get(activeMiniId) : null;
        if (visualMini && activeMiniId) {
          turnHighlightGroup.visible = true;
          // Segue com perfeição a posição e elevação da miniatura
          turnHighlightGroup.position.set(
            visualMini.group.position.x,
            visualMini.group.position.y,
            visualMini.group.position.z
          );
          turnLightTarget.position.set(0, 0, 0);

          // Animações suaves em tempo real
          turnHaloMesh.rotation.y += dt * 1.5;
          turnInnerHaloMesh.rotation.y -= dt * 2.2;
          drawTurnLabel(`Vez de ${propsRef.current.roomState?.miniatures[activeMiniId]?.name || 'alguém'}`);
          const labelScale = Math.max(1, propsRef.current.roomState?.miniatures[activeMiniId]?.scaleMultiplier || 1);
          turnLabelSprite.position.y = 1.75 * labelScale;

          const pulse = 1.0 + Math.sin(elapsed * 3.6) * 0.16;
          const beamPulse = 0.26 + Math.sin(elapsed * 3.0) * 0.09;
          beamMat.opacity = beamPulse;
          turnSpotLight.intensity = 5.5 * pulse;
          turnPointLight.intensity = 2.2 * pulse;

          const miniData = propsRef.current.roomState?.miniatures[activeMiniId];
          const fp = miniData?.footprint || 1;
          const ringScale = fp * 0.95;
          turnHaloMesh.scale.set(ringScale, 1, ringScale);
          turnInnerHaloMesh.scale.set(ringScale, 1, ringScale);
          turnBeamMesh.scale.set(ringScale, 1, ringScale);
        } else {
          turnHighlightGroup.visible = false;
        }
      } else {
        turnHighlightGroup.visible = false;
      }

      // 🧭 Limite de Caminhada 3D no Turno do Jogador (área dourada até onde pode andar)
      const moveRs = propsRef.current.roomState;
      const moveSummary = moveRs ? combatMovementSummary(moveRs) : null;
      const moveActor = moveSummary ? moveRs?.miniatures?.[moveSummary.miniId] : undefined;
      const showMoveBound = Boolean(
        moveSummary &&
          moveSummary.moveMax > 0 &&
          moveActor &&
          !moveActor.aiControlled &&
          controlsCombatant(moveActor, propsRef.current.role, propsRef.current.userName)
      );
      if (showMoveBound && moveSummary && moveRs) {
        turnMoveBoundGroup.visible = true;
        const extent = moveSummary.moveMax + 0.48;
        const boundKey = `${moveSummary.miniId}:${moveSummary.originX}:${moveSummary.originZ}:${moveSummary.moveMax}:${moveRs.activeSceneId || ''}`;
        if (boundKey !== lastTurnMoveBoundKey) {
          lastTurnMoveBoundKey = boundKey;
          const perSide = TURN_MOVE_SEGMENTS / 4;
          const ox = moveSummary.originX;
          const oz = moveSummary.originZ;
          const posAttr = turnMoveLineGeo.getAttribute('position') as THREE.BufferAttribute;
          let idx = 0;
          for (let side = 0; side < 4; side++) {
            for (let s = 0; s < perSide; s++) {
              const frac = s / perSide;
              let px = ox;
              let pz = oz;
              if (side === 0) {
                px = ox - extent + frac * extent * 2;
                pz = oz - extent;
              } else if (side === 1) {
                px = ox + extent;
                pz = oz - extent + frac * extent * 2;
              } else if (side === 2) {
                px = ox + extent - frac * extent * 2;
                pz = oz + extent;
              } else {
                px = ox - extent;
                pz = oz + extent - frac * extent * 2;
              }
              const py = getSurfaceYForCoord(moveRs, Math.round(px), Math.round(pz)) + 0.08;
              posAttr.setXYZ(idx++, px, py, pz);
            }
          }
          posAttr.needsUpdate = true;
          turnMoveLineGeo.computeBoundingSphere();

          const originY = getSurfaceYForCoord(moveRs, ox, oz);
          turnMoveFillMesh.position.set(ox, originY + 0.032, oz);
          turnMoveFillMesh.scale.set(extent * 2, 1, extent * 2);
          turnOriginRingMesh.position.set(ox, originY + 0.042, oz);
        }
        const boundPulse = 0.5 + 0.5 * Math.sin(elapsed * 3.4);
        if (moveSummary.exhausted) {
          turnMoveLineMat.color.setHex(0xf97316);
          turnMoveLineMat.opacity = 0.78 + boundPulse * 0.22;
          turnMoveFillMat.color.setHex(0xf97316);
          turnMoveFillMat.opacity = 0.08 + boundPulse * 0.03;
          turnOriginRingMat.color.setHex(0xfdba74);
        } else {
          turnMoveLineMat.color.setHex(0xf3d487);
          turnMoveLineMat.opacity = 0.68 + boundPulse * 0.24;
          turnMoveFillMat.color.setHex(0xe7c678);
          turnMoveFillMat.opacity = 0.055 + boundPulse * 0.025;
          turnOriginRingMat.color.setHex(0xf5dfa6);
        }
        turnOriginRingMesh.rotation.y -= dt * 1.1;
      } else {
        turnMoveBoundGroup.visible = false;
      }

      // 🎙️ Atualizar Aura Sonora de Fala em Tempo Real (quando alguém fala pelo personagem)
      const roomUsersList = propsRef.current.roomState?.users || [];
      const speakingUser = roomUsersList.find((u) => u.speaking && u.characterId);
      if (speakingUser && speakingUser.characterId) {
        const charMiniVisual = miniEntries.get(speakingUser.characterId);
        if (charMiniVisual) {
          voiceAuraGroup.visible = true;
          voiceAuraGroup.position.set(
            charMiniVisual.group.position.x,
            charMiniVisual.group.position.y,
            charMiniVisual.group.position.z
          );

          const miniData = propsRef.current.roomState?.miniatures[speakingUser.characterId];
          const fp = miniData?.footprint || 1;

          // Efeito de onda sonora expansiva contínua
          const cycle = (elapsed * 3.2) % 1.0;
          const currentScale = fp * (0.85 + cycle * 0.7);
          voiceRingMesh.scale.set(currentScale, 1, currentScale);
          voiceRingMat.opacity = Math.max(0, 0.85 * (1 - cycle));

          const ecoCycle = (elapsed * 3.2 + 0.5) % 1.0;
          const ecoScale = fp * (0.85 + ecoCycle * 0.7);
          voiceEcoMesh.scale.set(ecoScale, 1, ecoScale);
          voiceEcoMat.opacity = Math.max(0, 0.6 * (1 - ecoCycle));

          voiceRingMesh.rotation.y += dt * 2.0;
          voiceEcoMesh.rotation.y -= dt * 1.5;

          const voicePulse = 1.0 + Math.sin(elapsed * 8.0) * 0.25;
          voiceLight.intensity = 2.4 * voicePulse;
        } else {
          voiceAuraGroup.visible = false;
        }
      } else {
        voiceAuraGroup.visible = false;
      }

      // Animação de bounce suave do cursor de seleção Yu-Gi-Oh
      hoverCursor.scale.lerp(_unitVec3, Math.min(1, dt * 14));

      // 🏠 Transparência automática de casas/estruturas que ficam na frente da câmera (somente durante batalha)
      const combatActiveNow = Boolean(propsRef.current.roomState?.combat?.active);
      const shouldFadeOccluding = combatActiveNow;
      if (shouldFadeOccluding || anyCamFadedActive) {
        const _occCamPos = camera.position;
        _occFocus.copy(controls.target);
        if (combatActiveNow && propsRef.current.roomState?.combat) {
          const cbt = propsRef.current.roomState.combat;
          const activeCombatEntry = cbt.entries?.[cbt.turnIndex];
          const activeMiniEntry = activeCombatEntry ? miniEntries.get(activeCombatEntry.miniId) : null;
          if (activeMiniEntry) {
            _occFocus.set(
              activeMiniEntry.group.position.x,
              activeMiniEntry.group.position.y + 1.15,
              activeMiniEntry.group.position.z
            );
          }
        } else if (isGameMode) {
          const selId = propsRef.current.selectedMiniId;
          const selEntry = selId ? miniEntries.get(selId) : null;
          if (selEntry && selEntry.isCharacter) {
            _occFocus.set(
              selEntry.group.position.x,
              selEntry.group.position.y + 1.15,
              selEntry.group.position.z
            );
          }
        }
        _occDir.copy(_occFocus).sub(_occCamPos);
        const _occDist = _occDir.length();
        if (_occDist > 0.001) _occDir.divideScalar(_occDist);
        _occRay.set(_occCamPos, _occDir);

        let stillFaded = false;
        const followed = gameCameraFollowId ? miniEntries.get(gameCameraFollowId) : undefined;
        const support = followed?.bedMotion?.id ?? followed?.restingOnId;
        shoulderColliderEntries.forEach((entry, id) => {
          // Se foi ocultado pelo culling de distância (não pela câmera), ignora
          if (!entry.group.visible && !entry.camHidden) return;

          let occluded = false;
          if (id !== support && shouldFadeOccluding && _occDist > 0.3) {
            const ex = entry.group.position.x;
            const ey = entry.group.position.y;
            const ez = entry.group.position.z;
            const chLen = entry.group.children.length;
            if (
              !entry.camOccBox ||
              entry.camOccBoxX !== ex ||
              entry.camOccBoxY !== ey ||
              entry.camOccBoxZ !== ez ||
              entry.camOccBoxChildren !== chLen
            ) {
              const lb = entry.animVisual?.userData?.localBounds as LocalBounds | undefined;
              if (lb) {
                if (!entry.camOccBox) entry.camOccBox = new THREE.Box3();
                computeWorldBoxFromLocalBounds(lb, ex, ey, ez, entry.group.rotation.y, entry.camOccBox);
              } else {
                const wasVis = entry.group.visible;
                entry.group.visible = true;
                entry.group.updateMatrixWorld(true);
                entry.camOccBox = new THREE.Box3().setFromObject(entry.animVisual ?? entry.group);
                entry.group.visible = wasVis;
              }
              entry.camOccBoxX = ex;
              entry.camOccBoxY = ey;
              entry.camOccBoxZ = ez;
              entry.camOccBoxChildren = chLen;
            }
            const box = entry.camOccBox;
            if (!box.isEmpty()) {
              box.getSize(_occSize);
              // Apenas estruturas/casas/paredes/árvores altas (>= 1.15m) que realmente tampam a câmera
              if (_occSize.y >= 1.15) {
                _occExpanded.copy(box).expandByVector(_occPadVec);
                if (_occExpanded.containsPoint(_occCamPos)) {
                  occluded = true;
                } else if (_occRay.intersectBox(box, _occHit)) {
                  const hitDist = _occCamPos.distanceTo(_occHit);
                  if (hitDist < _occDist - 0.35) {
                    occluded = true;
                  }
                }
              }
            }
          }

          const curFade = entry.camFade ?? 1;
          const targetFade = occluded ? 0 : 1;
          if (!occluded && curFade >= 0.995 && !entry.camFadedActive) return;

          if (propBatcher.isPropBatched(id)) {
            propBatcher.clear();
            propBatchesDirty = true;
          }
          propShadowsDirty = true;

          const nextFade = THREE.MathUtils.damp(curFade, targetFade, occluded ? 18 : 10, dt);
          entry.camFade = nextFade;

          if (nextFade <= 0.03) {
            entry.group.visible = false;
            entry.camHidden = true;
            entry.camFadedActive = true;
            stillFaded = true;
            return;
          }

          if (entry.camHidden) {
            entry.group.visible = true;
            entry.camHidden = false;
          }

          if (nextFade >= 0.995) {
            entry.camFade = 1;
            if (entry.camFadedActive) {
              entry.group.traverse((child) => {
                if (!(child instanceof THREE.Mesh) || !child.material) return;
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                for (const mat of mats) {
                  if (mat.userData && mat.userData._camOccOrig !== undefined) {
                    const orig = mat.userData._camOccOrig as { opacity: number; transparent: boolean; depthWrite: boolean };
                    mat.opacity = orig.opacity;
                    mat.transparent = orig.transparent;
                    mat.depthWrite = orig.depthWrite;
                    mat.needsUpdate = true;
                  }
                }
              });
              entry.camFadedActive = false;
              propBatchesDirty = true;
            }
          } else {
            entry.camFadedActive = true;
            stillFaded = true;
            entry.group.traverse((child) => {
              if (!(child instanceof THREE.Mesh) || !child.material) return;
              const applyFade = (mat: THREE.Material, idx: number, list: THREE.Material[] | null) => {
                let m = mat;
                if (!m.userData?._camOccCloned) {
                  m = m.clone();
                  m.userData = {
                    ...m.userData,
                    _camOccCloned: true,
                    _camOccOrig: {
                      opacity: m.opacity,
                      transparent: m.transparent,
                      depthWrite: m.depthWrite,
                    },
                  };
                  if (list) list[idx] = m;
                  else child.material = m;
                }
                const orig = m.userData._camOccOrig as { opacity: number; transparent: boolean; depthWrite: boolean };
                m.transparent = true;
                m.depthWrite = false;
                m.opacity = orig.opacity * nextFade;
              };
              if (Array.isArray(child.material)) {
                for (let mi = 0; mi < child.material.length; mi++) {
                  applyFade(child.material[mi], mi, child.material);
                }
              } else {
                applyFade(child.material, 0, null);
              }
            });
          }
        });
        anyCamFadedActive = stillFaded;
      }

      // 🛡️ Parede invisível no limite do tabuleiro: aparece suavemente quando o jogador
      // se aproxima ou encosta em qualquer uma das 4 bordas no Modo Game.
      {
        let boundaryPlayerEntry: MiniVisualEntry | undefined;
        if (isGameMode && !propsRef.current.isLobby) {
          const rsNowBound = propsRef.current.roomState;
          const followCandidateId =
            gameCameraFollowId ||
            (propsRef.current.selectedMiniId &&
            !rsNowBound?.miniatures?.[propsRef.current.selectedMiniId]?.isPropOnly
              ? propsRef.current.selectedMiniId
              : null);
          if (followCandidateId) {
            boundaryPlayerEntry = miniEntries.get(followCandidateId);
          }
          if (!boundaryPlayerEntry && rsNowBound) {
            for (const [mId, mData] of Object.entries(rsNowBound.miniatures || {})) {
              if (!mData.isPropOnly && canUserControlMini(mData)) {
                boundaryPlayerEntry = miniEntries.get(mId);
                if (boundaryPlayerEntry) break;
              }
            }
          }
        }
        if (boundaryPlayerEntry) {
          const activeCols = propsRef.current.roomState?.cols || boardCols;
          const activeRows = propsRef.current.roomState?.rows || boardRows;
          if (
            boundaryWallEast.position.x !== activeCols - 0.5 ||
            boundaryWallSouth.position.z !== activeRows - 0.5
          ) {
            syncBoundaryWalls(activeCols, activeRows);
          }
          const bp = boundaryPlayerEntry.group.position;
          const dWest = Math.abs(bp.x - -0.5);
          const dEast = Math.abs(activeCols - 0.5 - bp.x);
          const dNorth = Math.abs(bp.z - -0.5);
          const dSouth = Math.abs(activeRows - 0.5 - bp.z);
          const minBorderDist = Math.min(dWest, dEast, dNorth, dSouth);
          const revealDist = 4.2;
          if (minBorderDist < revealDist) {
            boundaryWallsGroup.visible = true;
            boundaryWallWest.visible = dWest < revealDist;
            boundaryWallEast.visible = dEast < revealDist;
            boundaryWallNorth.visible = dNorth < revealDist;
            boundaryWallSouth.visible = dSouth < revealDist;
            const targetTouch = boundaryBumpedThisFrame || minBorderDist < 1.05 ? 1.0 : 0.0;
            if (boundaryBumpedThisFrame) {
              boundaryTouchBoost = 1.0;
            } else {
              boundaryTouchBoost = THREE.MathUtils.damp(
                boundaryTouchBoost,
                targetTouch,
                targetTouch > boundaryTouchBoost ? 14 : 6,
                dt
              );
            }
            boundaryWallMat.uniforms.uPlayerPos.value.set(bp.x, bp.y + 1.05, bp.z);
            boundaryWallMat.uniforms.uTime.value = elapsed;
            boundaryWallMat.uniforms.uNearDist.value = minBorderDist;
            boundaryWallMat.uniforms.uTouchBoost.value = boundaryTouchBoost;
          } else {
            boundaryWallsGroup.visible = false;
            boundaryTouchBoost = 0;
          }
        } else {
          boundaryWallsGroup.visible = false;
          boundaryTouchBoost = 0;
        }
        // Olhar para baixo no ombro ou em primeira pessoa mantém a cobertura visível.
        camera.getWorldDirection(_camPanForward);
        const isTopDownView = _camPanForward.y < -0.58;
        const hideRoof = isTopDownView && !isShoulderFollowActive && !isFirstPersonActive;
        const isInteriorNow = isInteriorEnvironment(activeEnvironment);
        const showInteriorCeiling = isInteriorNow && !hideRoof;
        interiorCeilingGroup.visible = showInteriorCeiling;
        if (isInteriorNow) {
          interiorRoomMesh.visible = showInteriorCeiling;
          if (Array.isArray(interiorRoomMesh.material)) {
            const ceilingMat = interiorRoomMesh.material[2];
            if (ceilingMat) ceilingMat.visible = showInteriorCeiling;
          }
        }
        const activeCharEntry =
          boundaryPlayerEntry ||
          (propsRef.current.selectedMiniId ? miniEntries.get(propsRef.current.selectedMiniId) : undefined);
        const activeCharPos =
          activeCharEntry && activeCharEntry.isCharacter ? activeCharEntry.group.position : null;
        const rsHouses = propsRef.current.roomState?.miniatures;
        let roofVisibilityChanged = false;
        if (roofOrDoorEntries.size > 0) {
          roofOrDoorEntries.forEach((mEntry, mId) => {
            if (mEntry.isCeilingMounted && isInteriorNow) {
              if (mEntry.group.visible !== showInteriorCeiling) {
                mEntry.group.visible = showInteriorCeiling;
                if (mEntry.propShadowSize) propShadowsDirty = true;
              }
            }
            if (!mEntry.roofObjects && !mEntry.doorObjects) return;
            if (mEntry.roofObjects && Boolean(mEntry.roofHidden) !== hideRoof) {
              mEntry.roofHidden = hideRoof;
              for (const ro of mEntry.roofObjects) {
                ro.visible = !hideRoof;
              }
              roofVisibilityChanged = true;
            }
            const mData = rsHouses?.[mId];
            if (mEntry.doorObjects && mData?.collision === false) {
              const halfSpan = Math.max(
                1.8,
                (mData.footprint || 3) * (mData.scaleMultiplier || 1) * 0.56
              );
              const distToDoor = activeCharPos
                ? Math.hypot(
                    activeCharPos.x - mEntry.group.position.x,
                    activeCharPos.z - mEntry.group.position.z
                  )
                : Infinity;
              const shouldOpenDoor = isTopDownView || distToDoor <= halfSpan + 1.4;
              if (Boolean(mEntry.doorHidden) !== shouldOpenDoor) {
                mEntry.doorHidden = shouldOpenDoor;
                for (const doorObj of mEntry.doorObjects) {
                  doorObj.visible = !shouldOpenDoor;
                }
              }
            }
          });
        }
        if (roofVisibilityChanged) {
          markShadowsDirty();
        }
      }

      for (const [id, tool] of activityToolEntries) {
        const actor = roomMinisMap?.[id];
        if (actor?.activityPose && actor.activityTarget && miniEntries.has(id)) continue;
        tool.dispose();
        activityToolEntries.delete(id);
      }
      if (miningRockEntries.size > 0) {
        miningRockEntries.forEach((entry, id) => {
          const mini = roomMinisMap?.[id];
          if (mini?.adventureStation?.kind === 'mining' && entry.animVisual) {
            if (
              syncMiningRock(
                entry.animVisual,
                mini.adventureStation,
                activityCrackMat,
                rockDebris,
                (hit) => {
                  audioSynth.playMiningHit(
                    { x: hit.x, y: hit.y, z: hit.z },
                    hit.stage,
                    hit.broken
                  );
                }
              )
            ) {
              propShadowsDirty = true;
              entry.shoulderBox = undefined;
              entry.shoulderBoxX = undefined;
              entry.camOccBox = undefined;
              entry.camOccBoxX = undefined;
              markShadowsDirty();
            }
          }
        });
      }
      rockDebris.step(dt, (x, z) => getSurfaceYForCoord(propsRef.current.roomState, x, z));
      characterEntries.forEach((entry, id) => {
        const mini = roomMinisMap?.[id];
        const target = mini?.activityTarget;
        if (!mini || !mini.activityPose || !target) return;
        let tool = activityToolEntries.get(id);
        if (!tool) {
          tool = createGatheringVisual(createFish);
          activityToolsRoot.add(tool.group);
          activityToolEntries.set(id, tool);
        }
        if (mini.activityPose === 'fishing' && (gameCameraFollowId === id || !gameCameraFollowId)) {
          fishingWater.value.set(target.x, target.z);
        }
        tool.update({
          actor: mini, body: entry.group, model: entry.animVisual,
          rock: miniEntries.get(target.stationId)?.animVisual,
          waterY: oceanSurfaceY, time: elapsed,
          camera: isFirstPersonActive && id === hiddenFirstPersonMiniId ? camera : undefined,
        });
      });

      rebuildPropBatchesIfDirty();
      syncPropShadows();
      if (compassTelemetryRef?.current) {
        camera.getWorldDirection(_camPanForward);
        const anchorPos = followedEntry?.group.position ?? camera.position;
        compassTelemetryRef.current.x = anchorPos.x;
        compassTelemetryRef.current.z = anchorPos.z;
        compassTelemetryRef.current.lookYaw = Math.atan2(_camPanForward.x, _camPanForward.z);
      }
      const renderStart = performance.now();
      renderer.render(scene, camera);
      const perfRenderMs = performance.now() - renderStart;
      const perfTickMs = performance.now() - tickStart;

      // Registra apenas picos reais após aquecimento inicial (zero custo nos quadros normais)
      if (tickStart - perfBootAt > 3500 && (perfGapMs >= 38 || perfTickMs >= 20)) {
        const outsideMs = Math.max(0, perfGapMs - perfTickMs);
        const spike: PerfSpikeEntry = {
          t: Math.round(tickStart - perfBootAt),
          gapMs: Number(perfGapMs.toFixed(1)),
          tickMs: Number(perfTickMs.toFixed(1)),
          rafDelayMs: Number(perfRafDelayMs.toFixed(1)),
          outsideMs: Number(outsideMs.toFixed(1)),
          longTaskMs: Number(perfLongTaskMs.toFixed(1)),
          longTaskCount: perfLongTaskCount,
          vsyncDiv: vsyncDivisor,
          renderMs: Number(perfRenderMs.toFixed(1)),
          animMs: Number(perfAnimMs.toFixed(1)),
          rayMs: Number(perfRayMs.toFixed(1)),
          syncMinisMs: Number(perfSyncMinisMs.toFixed(1)),
          syncMinisCount: perfSyncMinisCount,
          lodSwaps: perfLodSwapsCount,
          lodNames: perfLodSwapNames.length > 0 ? [...perfLodSwapNames] : [],
          shadow: perfShadowUpdated,
          resized: perfResizedThisFrame,
          moving: gameMoveKeys.size > 0,
          looking: isGameLooking || isFpLooking,
        };
        perfSpikes.push(spike);
        if (perfSpikes.length > 80) perfSpikes.shift();

        if (tickStart - perfLastLogAt >= 350) {
          perfLastLogAt = tickStart;
          const tags: string[] = [];
          if (spike.moving) tags.push('correndo');
          if (spike.looking) tags.push('camera');
          if (spike.lodSwaps > 0) tags.push(`LOD(${spike.lodNames.join(',')})`);
          if (spike.resized) tags.push('resize');
          if (spike.shadow) tags.push('shadow');
          if (spike.syncMinisCount > 0) tags.push(`syncMinis=${spike.syncMinisMs}ms(x${spike.syncMinisCount})`);
          if (spike.longTaskCount > 0) tags.push(`longTask=${spike.longTaskMs}ms(x${spike.longTaskCount})`);
          console.warn(
            `[PerfSpike] gap=${spike.gapMs}ms tick=${spike.tickMs}ms rafDelay=${spike.rafDelayMs}ms div=${spike.vsyncDiv} (render=${spike.renderMs}ms anim=${spike.animMs}ms ray=${spike.rayMs}ms foraTick=${spike.outsideMs}ms) ${tags.join(' ')}`
          );
        }
      }
      perfSyncMinisCount = 0;
      perfSyncMinisMs = 0;
      perfLodSwapsCount = 0;
      perfLodSwapNames.length = 0;
      perfLongTaskMs = 0;
      perfLongTaskCount = 0;

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        scheduleNextFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      perfLongTaskObserver?.disconnect();
      if (imperativeMoveRef && imperativeMoveRef.current === applyImperativeMiniMove) {
        imperativeMoveRef.current = null;
      }
      if (magicControlRef && magicControlRef.current === magicControlApi) {
        magicControlRef.current = null;
      }
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('contextmenu', handleWindowContextMenu, true);
      window.removeEventListener('pointercancel', cancelPointer, true);
      window.removeEventListener('pointermove', checkAimButtons, true);
      renderer.domElement.removeEventListener('mousemove', handleLockedLook);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleAimKey, true);
      renderer.domElement.removeEventListener('wheel', spellWheel, true);
      renderer.domElement.removeEventListener('mousedown', bowMouseDown);
      window.removeEventListener('mouseup', bowMouseUp, true);
      stopAim();
      aimPointer.dispose();
      gameHud.update(Infinity, 'ready');
      magic.dispose();
      archery.dispose();
      turnMoveLineGeo.dispose();
      turnMoveLineMat.dispose();
      turnMoveFillGeo.dispose();
      turnMoveFillMat.dispose();
      turnOriginRingGeo.dispose();
      turnOriginRingMat.dispose();
      renderer.domElement.removeEventListener('contextmenu', handleContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      restoreHiddenFirstPersonMini();
      skyDomeGeo.dispose();
      skyDomeMat.dispose();
      cloudDomeGeo.dispose();
      cloudDomeMat.dispose();
      interiorBoxGeo.dispose();
      interiorBackdropMat.dispose();
      while (interiorCeilingDisposables.length > 0) {
        interiorCeilingDisposables.pop()?.dispose();
      }
      controls.dispose();
      terrainMask.dispose();
      textures.dispose();
      envTex.dispose();
      localRulerVisual.dispose();
      remoteRulerVisuals.forEach((h) => h.dispose());
      remoteRulerVisuals.clear();
      while (activeDice.length > 0) {
        const d = activeDice.shift()!;
        diceRoot.remove(d.visual.group);
        d.visual.dispose();
      }
      disposeSharedDiceResources();
      Object.values(terrainMaterials).forEach((m) => m.dispose());
      Object.values(gameTerrainMaterials).forEach((m) => m.dispose());
      activityToolEntries.forEach(tool => tool.dispose());
      activityToolEntries.clear();
      pendingBuildQueue.length = 0;
      pendingMountQueue.length = 0;
      miniEntries.forEach((entry) => {
        entry.animControl?.mixer?.stopAllAction?.();
        entry.animControl?.mixer?.uncacheRoot?.(entry.group);
        disposeMiningRock(entry.animVisual);
        disposeMiniSubtree(entry.group, true);
      });
      miniEntries.clear();
      activityToolsRoot.clear();
      rockDebris.dispose();
      activityCrackMat.dispose();
      cliffSideMat.dispose();
      collisionOverlayGeometry.dispose();
      collisionOverlayMaterial.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      starsGeo.dispose();
      starsMat.dispose();
      celestialMat.dispose();
      sunBodyTex.dispose();
      moonBodyTex.dispose();
      haloTex.dispose();
      haloMat.dispose();
      weatherGeo.dispose();
      weatherMat.dispose();
      snowMat.dispose();
      emberMat.dispose();
      volcanoGlowMat.dispose();
      lavaEjectaGeo.dispose();
      lavaEjectaMat.dispose();
      lavaFlowGeo.dispose();
      lavaFlowMat.dispose();
      hurricaneWallGeo.dispose();
      hurricaneInnerWallMat.dispose();
      hurricaneOuterWallMat.dispose();
      windLineGeo.dispose();
      windLineMat.dispose();
      weatherTexture.dispose();
      tileEntries.forEach(entry => disposeTerrainProp(entry.group));
      disposeTileBatches();
      if (flowerField) {
        tilesRoot.remove(flowerField);
        flowerField.dispose();
        flowerField = null;
      }
      if (grassFieldMesh) {
        tilesRoot.remove(grassFieldMesh);
        grassFieldMesh.dispose();
        grassFieldMesh = null;
      }
      if (sandDetailsMesh) {
        tilesRoot.remove(sandDetailsMesh);
        sandDetailsMesh.dispose();
        sandDetailsMesh = null;
      }
      if (oceanSurfaceMesh) {
        tilesRoot.remove(oceanSurfaceMesh);
        oceanSurfaceMesh.geometry.dispose();
        oceanSurfaceMesh = null;
      }
      if (oceanBedMesh) {
        tilesRoot.remove(oceanBedMesh);
        oceanBedMesh.geometry.dispose();
        oceanBedMesh = null;
      }
      terrainSlopesRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      terrainSlopesRoot.clear();
      ambientSoundscape.setPaused(true);
      outerWorldBuildGen++;
      clearOuterWorld();
      groveGeos.forEach(geo => geo.dispose());
      groveMat.dispose();
      bluffMat.dispose();
      rootShadowGeo.dispose();
      rootShadowMat.dispose();
      propBatcher.dispose();
      sharedHitboxGeo.dispose();
      sharedHitboxMat.dispose();
      propShadows?.dispose();
      propShadowMat.dispose();
      outerMountainGeo.dispose();
      outerMountainMat.dispose();
      nightFirefliesGroup.traverse((obj) => {
        if (obj instanceof THREE.Sprite && obj.material !== fireflyBaseMat) {
          (obj.material as THREE.SpriteMaterial).dispose();
        }
      });
      ambientWildlifeRoot.clear();
      flowerGeo.dispose();
      grassTuftGeo.dispose();
      grassMaterial.dispose();
      sandPebbleGeo.dispose();
      sandPebbleMaterial.dispose();
      oceanWaterMaterial.dispose();
      waterHitMaterial.dispose();
      oceanBedMaterial.dispose();
      unitBoxGeo.dispose();
      topCapGeo.dispose();
      flatCapGeo.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      turnHaloGeo.dispose();
      turnHaloMat.dispose();
      turnInnerHaloGeo.dispose();
      turnInnerHaloMat.dispose();
      gemGeo.dispose();
      gemMat.dispose();
      turnLabelTex.dispose();
      turnLabelMat.dispose();
      const tableGeometries = new Set<THREE.BufferGeometry>();
      tableGroup.traverse((object) => {
        if (object instanceof THREE.Mesh) tableGeometries.add(object.geometry);
      });
      tableGeometries.forEach((geometry) => geometry.dispose());
      while (wildlifeDisposables.length > 0) {
        wildlifeDisposables.pop()?.dispose();
      }
      frameMat.dispose();
      brassFrameMat.dispose();
      innerBedMat.dispose();
      boundaryWallGeo.dispose();
      boundaryWallMat.dispose();
      sharedMiniMaterialCache.forEach((mat) => mat.dispose());
      sharedMiniMaterialCache.clear();
      if (sharedWindowAssets) {
        sharedWindowAssets.woodFrameMat.dispose();
        sharedWindowAssets.glassMat.dispose();
        sharedWindowAssets.glassGeo.dispose();
        sharedWindowAssets.frameGeo.dispose();
        sharedWindowAssets = null;
      }
      if (sharedDoorGlassAssets) {
        sharedDoorGlassAssets.geo.dispose();
        sharedDoorGlassAssets.mat.dispose();
        sharedDoorGlassAssets = null;
      }
      renderer.dispose();
      gridHelper.geometry.dispose();
      (gridHelper.material as THREE.Material).dispose();
      raycastFloorPlane.geometry.dispose();
      (raycastFloorPlane.material as THREE.Material).dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [renderKey]);

  // Sincronização granular (evita reprocessar todos os tiles/ambiente/anotações a cada passo de caminhada)
  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncTiles(roomState);
  }, [roomState?.tiles, roomState?.cols, roomState?.rows]);

  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncMinis(roomState);
    sceneSyncRef.current.updateLayerVisuals(role === 'gm' ? gmLayer : 'all');
  }, [roomState?.miniatures, roomState?.tiles, roomState?.activeSceneId, gmLayer, role]);

  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncAnnotations(roomState, role, selectedAnnotationId);
  }, [roomState?.annotations, roomState?.tiles, role, selectedAnnotationId, toolMode]);

  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncRemoteRulers(roomState.rulers);
  }, [roomState?.rulers]);

  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncDiceRolls(roomState.recentRolls || [], roomState);
  }, [roomState?.recentRolls]);

  useEffect(() => {
    if (!roomState || !sceneSyncRef.current) return;
    sceneSyncRef.current.syncEnvironment(roomState.environment);
  }, [roomState?.environment, roomState?.activeSceneId, roomState?.cols, roomState?.rows]);

  useEffect(() => {
    sceneSyncRef.current?.syncCollisionOverlays(
      roomState,
      (showCollisionAreas || sculptBrush.collisionOnly) && role === 'gm'
    );
  }, [roomState?.tiles, roomState?.miniatures, role, showCollisionAreas, sculptBrush.collisionOnly]);

  useEffect(() => {
    sceneSyncRef.current?.updateLayerVisuals(role === 'gm' ? gmLayer : 'all');
  }, [gmLayer, role]);

  useEffect(() => {
    sceneSyncRef.current?.syncBoardBounds(roomState?.cols || 16, roomState?.rows || 16);
  }, [roomState?.cols, roomState?.rows]);

  useEffect(() => {
    sceneSyncRef.current?.syncLocalRuler(localRuler, measureRule, userColor || '#22d3ee');
  }, [localRuler, measureRule, userColor, roomState?.tiles]);

  useEffect(() => {
    sceneSyncRef.current?.updateSelectionVisuals(selectedMiniId, selectedMiniIds);
  }, [selectedMiniId, selectedMiniIds, role, toolMode]);

  // Foco suave de câmera quando o turno de iniciativa avança
  const lastCombatTurnMiniRef = useRef<string | null>(null);
  useEffect(() => {
    const combat = roomState?.combat;
    if (
      combat &&
      combat.active &&
      combat.phase !== 'initiative' &&
      Array.isArray(combat.entries) &&
      combat.entries.length > 0
    ) {
      const active = combat.entries[combat.turnIndex];
      const targetId = active?.miniId || active?.id;
      if (targetId && targetId !== lastCombatTurnMiniRef.current) {
        lastCombatTurnMiniRef.current = targetId;
        sceneSyncRef.current?.focusOnMini(targetId);
      }
    } else {
      lastCombatTurnMiniRef.current = null;
    }
  }, [roomState?.combat?.turnIndex, roomState?.combat?.active, roomState?.combat?.phase, roomState?.combat?.turnKey]);

  useEffect(() => {
    if (cameraCommand) {
      sceneSyncRef.current?.applyCameraPreset(cameraCommand.preset);
    }
  }, [cameraCommand]);

  useEffect(() => {
    if (photoCommand) {
      sceneSyncRef.current?.capturePhoto();
    }
  }, [photoCommand]);

  // Combate: camera acompanha o ataque e mostra o resultado em cima do alvo.
  const combatActionSeenRef = useRef<string>('');
  const combatAction = roomState?.combat?.active ? roomState.combat.action : null;
  useEffect(() => {
    const a = combatAction;
    if (!a) return;
    const key = `${a.id}:${a.stage}`;
    if (combatActionSeenRef.current === key) return;
    const firstSight = !combatActionSeenRef.current.startsWith(`${a.id}:`);
    combatActionSeenRef.current = key;
    if (firstSight || a.stage === 'hit') {
      sceneSyncRef.current?.focusOnAction(a.attackerId, a.targetId);
    }
    // Resultado de acerto/dano já é exibido no banner escuro do CombatOverlay (sem balão branco flutuante)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combatAction?.id, combatAction?.stage]);

  // Mostra cada fala nova de NPC uma unica vez.
  const shownSpeechIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!npcSpeeches || npcSpeeches.length === 0) return;
    const shown = shownSpeechIdsRef.current;
    for (const speech of npcSpeeches) {
      if (shown.has(speech.id)) continue;
      shown.add(speech.id);
      sceneSyncRef.current?.showSpeech(speech);
    }
    if (shown.size > 200) {
      shownSpeechIdsRef.current = new Set(npcSpeeches.map((sp) => sp.id));
    }
  }, [npcSpeeches]);

  const lastAttackIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (attackEffect && attackEffect.id !== lastAttackIdRef.current) {
      lastAttackIdRef.current = attackEffect.id;
      sceneSyncRef.current?.triggerAttackVisual(attackEffect);
    }
  }, [attackEffect]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={mountRef}
        className={`w-full h-full ${
          toolMode === 'measure' || toolMode === 'attack' || toolMode === 'game' || ((toolMode === 'select' || toolMode === 'sculpt' || toolMode === 'annotate') && role === 'gm')
            ? 'cursor-crosshair'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      <div ref={aimHud} data-game-aim hidden className="absolute inset-0 pointer-events-none z-[55]">
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_0_3px_rgba(0,0,0,0.95)]">
          <svg width="64" height="64" viewBox="-32 -32 64 64" fill="none" stroke="currentColor" strokeWidth="1.9">
            <circle r="3.4" fill="rgba(0,0,0,0.65)" stroke="none" />
            <circle r="2" fill="currentColor" stroke="none" />
            <path d="M-16 -6 L-10 0 L-16 6 M16 -6 L10 0 L16 6 M0 -10 V-16"
              stroke="rgba(0,0,0,0.75)" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: 'scale(calc(1.45 - var(--draw) * 0.7))' }} />
            <path d="M-16 -6 L-10 0 L-16 6 M16 -6 L10 0 L16 6 M0 -10 V-16"
              strokeLinecap="round" strokeLinejoin="round"
              style={{ transform: 'scale(calc(1.45 - var(--draw) * 0.7))' }} />
            <circle r="26" stroke="rgba(0,0,0,0.45)" strokeWidth="3.2" />
            <circle r="26" opacity="0.3" />
            <circle r="26" pathLength="1" strokeDasharray="1" strokeLinecap="round"
              transform="rotate(-90)" style={{ strokeDashoffset: 'calc(1 - var(--draw))' }} />
          </svg>
        </div>
        <div className="game-action-slot game-aim-panel absolute rounded-xl border px-2 py-1.5 text-center shadow-lg">
          <div hidden data-spell-bar ref={spellBar} className="mb-1 border-b border-amber-200/15 pb-1">
            <div className="grid grid-cols-4 gap-1">
              {ELEMENTS.map((spell, i) => (
                <span key={spell} data-element={spell} style={{ color: SPELLS[spell].color }}
                  className="flex items-center justify-center gap-1 rounded-md border border-transparent px-1 py-1 opacity-75 transition-opacity aria-[current=true]:border-current aria-[current=true]:bg-white/10 aria-[current=true]:opacity-100">
                  <span className="game-spell-key font-mono text-[10px] opacity-70">{i + 1}</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                    <path d={SPELLS[spell].icon} />
                  </svg>
                  <span className="text-xs font-semibold">{SPELLS[spell].name}</span>
                </span>
              ))}
            </div>
            <span ref={aimSwitchHint} className="game-aim-switch block mt-1 text-[11px] text-[#cbbda0]" />
          </div>
          <span ref={aimReadout} className="block text-xs font-semibold leading-5 tabular-nums" />
        </div>
      </div>
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0d1015]/95 z-50">
          <div className="max-w-md p-6 border border-stone-700/60 bg-[#141820] rounded-xl text-center shadow-2xl">
            <h2 className="font-display text-lg text-amber-400 mb-2">Contexto WebGL em pausa</h2>
            <p className="text-sm text-stone-300 mb-4">
              O navegador suspendeu a aceleração 3D temporariamente. O cache e recursos foram otimizados.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setContextLost(false);
                  setRenderKey((k) => k + 1);
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-stone-950 font-semibold text-sm rounded-lg shadow-lg cursor-pointer transition-colors"
              >
                Restaurar 3D Agora
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3 py-2 bg-stone-700 hover:bg-stone-600 text-stone-200 text-sm rounded-lg cursor-pointer transition-colors"
              >
                Recarregar Página
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
