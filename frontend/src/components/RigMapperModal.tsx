import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clone as cloneSkinnedObject } from 'three/addons/utils/SkeletonUtils.js';
import {
  Bone,
  Bot,
  Camera,
  Check,
  Eye,
  FlipHorizontal2,
  Loader2,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import { MiniatureData, RigAccessoryLine, RigConfig, RigPoint } from '../types/vtt';
import {
  AiProviderId,
  AiProviderSettings,
  askAiAssistant,
  getAiProviderSettings,
} from '../services/aiAssistant';
import {
  analyzeModelForRig,
  localToRigPoint,
  ModelBodyFrame,
  RIG_LANDMARK_KEYS,
  RIG_MIRROR_PAIRS,
  RigLandmarkKey,
  rigPointToLocal,
} from '../engine/autoRig';
import {
  loadAndParseAsset,
  MiniAnimationControl,
  normalizeAndDimensionModel,
} from '../engine/modelNormalizer';
import { resolveCatalogItemForMini } from '../utils/assetCatalog';
import { createBuiltinMiniature } from '../engine/proceduralModels';
import { shouldUseHumanoidRig } from '../utils/humanoidRig';

interface RigMapperModalProps {
  mini: MiniatureData;
  onSave: (patch: Partial<MiniatureData>) => void;
  onClose: () => void;
}

interface RigModelSettings {
  scaleMultiplier: number;
  fixZUp: boolean;
  modelRotX: number;
  modelRotY: number;
  modelRotZ: number;
}

type PreviewAnimId =
  | 'idle'
  | 'walk'
  | 'run'
  | 'alert'
  | 'attack'
  | 'hit'
  | 'death'
  | 'talk';

type AccessoryKey = 'weaponR' | 'weaponL' | 'cape';
type AccessoryHandleKey =
  | 'weaponRBase'
  | 'weaponRTip'
  | 'weaponLBase'
  | 'weaponLTip'
  | 'capeBase'
  | 'capeTip';
type AnyMarkerKey = RigLandmarkKey | AccessoryHandleKey;

const ACCESSORY_HANDLES: Array<{
  key: AccessoryHandleKey;
  acc: AccessoryKey;
  end: 'base' | 'tip';
  label: string;
  color: string;
  hex: number;
}> = [
  { key: 'weaponRBase', acc: 'weaponR', end: 'base', label: 'Base / Cabo Arma Dir.', color: '#fbbf24', hex: 0xfbbf24 },
  { key: 'weaponRTip', acc: 'weaponR', end: 'tip', label: 'Ponta Arma / Cajado Dir.', color: '#f59e0b', hex: 0xf59e0b },
  { key: 'weaponLBase', acc: 'weaponL', end: 'base', label: 'Base Escudo / Arma Esq.', color: '#2dd4bf', hex: 0x2dd4bf },
  { key: 'weaponLTip', acc: 'weaponL', end: 'tip', label: 'Ponta Escudo / Arma Esq.', color: '#14b8a6', hex: 0x14b8a6 },
  { key: 'capeBase', acc: 'cape', end: 'base', label: 'Topo da Capa (Costas)', color: '#fb7185', hex: 0xfb7185 },
  { key: 'capeTip', acc: 'cape', end: 'tip', label: 'Barra da Capa (Fundo)', color: '#e11d48', hex: 0xe11d48 },
];

const LANDMARK_META: Record<
  AnyMarkerKey,
  { label: string; color: string; hex: number }
> = {
  chin: { label: 'Queixo / Pescoço', color: '#22d3ee', hex: 0x22d3ee },
  chest: { label: 'Peito / Tronco', color: '#facc15', hex: 0xfacc15 },
  groin: { label: 'Quadril / Virilha', color: '#f97316', hex: 0xf97316 },
  shoulderL: { label: 'Ombro Esquerdo', color: '#4ade80', hex: 0x4ade80 },
  elbowL: { label: 'Cotovelo Esquerdo', color: '#38bdf8', hex: 0x38bdf8 },
  wristL: { label: 'Punho / Mão Esq.', color: '#c084fc', hex: 0xc084fc },
  handL: { label: 'Palma Esquerda', color: '#a78bfa', hex: 0xa78bfa },
  fingerL: { label: 'Ponta dos Dedos Esq.', color: '#818cf8', hex: 0x818cf8 },
  shoulderR: { label: 'Ombro Direito', color: '#4ade80', hex: 0x4ade80 },
  elbowR: { label: 'Cotovelo Direito', color: '#38bdf8', hex: 0x38bdf8 },
  wristR: { label: 'Punho / Mão Dir.', color: '#c084fc', hex: 0xc084fc },
  handR: { label: 'Palma Direita', color: '#a78bfa', hex: 0xa78bfa },
  fingerR: { label: 'Ponta dos Dedos Dir.', color: '#818cf8', hex: 0x818cf8 },
  kneeL: { label: 'Joelho Esquerdo', color: '#fb923c', hex: 0xfb923c },
  ankleL: { label: 'Tornozelo Esq.', color: '#f472b6', hex: 0xf472b6 },
  toeL: { label: 'Ponta do Pé Esq.', color: '#fda4af', hex: 0xfda4af },
  kneeR: { label: 'Joelho Direito', color: '#fb923c', hex: 0xfb923c },
  ankleR: { label: 'Tornozelo Dir.', color: '#f472b6', hex: 0xf472b6 },
  toeR: { label: 'Ponta do Pé Dir.', color: '#fda4af', hex: 0xfda4af },
  weaponRBase: { label: 'Base / Cabo Arma Dir.', color: '#fbbf24', hex: 0xfbbf24 },
  weaponRTip: { label: 'Ponta Arma / Cajado Dir.', color: '#f59e0b', hex: 0xf59e0b },
  weaponLBase: { label: 'Base Escudo / Arma Esq.', color: '#2dd4bf', hex: 0x2dd4bf },
  weaponLTip: { label: 'Ponta Escudo / Arma Esq.', color: '#14b8a6', hex: 0x14b8a6 },
  capeBase: { label: 'Topo da Capa (Costas)', color: '#fb7185', hex: 0xfb7185 },
  capeTip: { label: 'Barra da Capa (Fundo)', color: '#e11d48', hex: 0xe11d48 },
};

const BONE_LINKS: Array<[RigLandmarkKey, RigLandmarkKey]> = [
  ['chin', 'chest'],
  ['chest', 'groin'],
  ['chest', 'shoulderL'],
  ['shoulderL', 'elbowL'],
  ['elbowL', 'wristL'],
  ['wristL', 'handL'],
  ['handL', 'fingerL'],
  ['chest', 'shoulderR'],
  ['shoulderR', 'elbowR'],
  ['elbowR', 'wristR'],
  ['wristR', 'handR'],
  ['handR', 'fingerR'],
  ['groin', 'kneeL'],
  ['kneeL', 'ankleL'],
  ['ankleL', 'toeL'],
  ['groin', 'kneeR'],
  ['kneeR', 'ankleR'],
  ['ankleR', 'toeR'],
];

const PREVIEW_ANIMS: Array<{ id: PreviewAnimId; label: string; desc: string }> = [
  { id: 'idle', label: 'Parado (Idle)', desc: 'Respiração natural e olhar' },
  { id: 'walk', label: 'Andando', desc: 'Caminhada humana com braços e pernas' },
  { id: 'run', label: 'Correndo', desc: 'Corrida inclinada estilo RPG' },
  { id: 'alert', label: 'Alerta / Combate', desc: 'Guarda erguida e joelhos flexionados' },
  { id: 'attack', label: 'Atacar (Golpe)', desc: 'Impulso e golpe com o braço direito' },
  { id: 'hit', label: 'Levar Dano', desc: 'Recuo ao ser atingido' },
  { id: 'death', label: 'Morrer / Cair', desc: 'Queda ao chão com PV 0' },
  { id: 'talk', label: 'Conversar', desc: 'Gesticulação de diálogo' },
];

const AI_SESSION_TOKEN_KEY = 'rpg-ai-session-token';

function readAiToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.localStorage.getItem(AI_SESSION_TOKEN_KEY) ||
    window.sessionStorage.getItem(AI_SESSION_TOKEN_KEY) ||
    null
  );
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Number(Math.min(max, Math.max(min, n)).toFixed(4));
}

function normalizeDegrees(value: number): number {
  const normalized = Math.round(value) % 360;
  return normalized < 0 ? normalized + 360 : normalized;
}

function parseRigPoint(raw: unknown, fallback: RigPoint): RigPoint {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  return {
    x: clampNum(obj.x, -0.65, 0.65, fallback.x),
    y: clampNum(obj.y, 0.01, 0.99, fallback.y),
    z: clampNum(obj.z, -0.5, 0.5, fallback.z),
  };
}

function parseAccessory(
  raw: unknown,
  fallback?: RigAccessoryLine
): RigAccessoryLine | undefined {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const defPt: RigPoint = { x: 0, y: 0.5, z: 0 };
  return {
    enabled,
    base: parseRigPoint(obj.base, fallback?.base || defPt),
    tip: parseRigPoint(obj.tip, fallback?.tip || defPt),
    radius: clampNum(obj.radius, 0.025, 0.35, fallback?.radius ?? 0.08),
  };
}

function parseAiRigResponse(text: string, fallback: RigConfig): RigConfig | null {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = (fence ? fence[1] : text).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const result: RigConfig = {
    enabled: true,
    chin: parseRigPoint(parsed.chin, fallback.chin),
    chest: parseRigPoint(parsed.chest, fallback.chest),
    groin: parseRigPoint(parsed.groin, fallback.groin),
    shoulderL: parseRigPoint(parsed.shoulderL, fallback.shoulderL),
    elbowL: parseRigPoint(parsed.elbowL, fallback.elbowL),
    wristL: parseRigPoint(parsed.wristL, fallback.wristL),
    handL: parseRigPoint(parsed.handL, fallback.handL || fallback.wristL),
    fingerL: parseRigPoint(parsed.fingerL, fallback.fingerL || fallback.handL || fallback.wristL),
    shoulderR: parseRigPoint(parsed.shoulderR, fallback.shoulderR),
    elbowR: parseRigPoint(parsed.elbowR, fallback.elbowR),
    wristR: parseRigPoint(parsed.wristR, fallback.wristR),
    handR: parseRigPoint(parsed.handR, fallback.handR || fallback.wristR),
    fingerR: parseRigPoint(parsed.fingerR, fallback.fingerR || fallback.handR || fallback.wristR),
    kneeL: parseRigPoint(parsed.kneeL, fallback.kneeL),
    ankleL: parseRigPoint(parsed.ankleL, fallback.ankleL),
    toeL: parseRigPoint(parsed.toeL, fallback.toeL || fallback.ankleL),
    kneeR: parseRigPoint(parsed.kneeR, fallback.kneeR),
    ankleR: parseRigPoint(parsed.ankleR, fallback.ankleR),
    toeR: parseRigPoint(parsed.toeR, fallback.toeR || fallback.ankleR),
    weaponR: parseAccessory(parsed.weaponR, fallback.weaponR),
    weaponL: parseAccessory(parsed.weaponL, fallback.weaponL),
    cape: parseAccessory(parsed.cape, fallback.cape),
  };
  return result;
}

export const RigMapperModal: React.FC<RigMapperModalProps> = ({
  mini,
  onSave,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [step, setStep] = useState<'map' | 'preview'>('map');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasNativeSkeleton, setHasNativeSkeleton] = useState(false);
  const [availableClipNames, setAvailableClipNames] = useState<string[]>([]);
  const [walkClipName, setWalkClipName] = useState<string>(mini.walkClipName ?? '');
  const [runClipName, setRunClipName] = useState<string>(mini.runClipName ?? '');

  const catalogDefault = resolveCatalogItemForMini(mini.assetId, mini.remoteUrl);
  const [rigConfig, setRigConfig] = useState<RigConfig | null>(
    mini.rigConfig ?? catalogDefault?.rigConfig ?? null
  );
  const [selectedJoint, setSelectedJoint] = useState<AnyMarkerKey>('groin');
  const [mirrorSymmetry, setMirrorSymmetry] = useState(false);
  const [xrayMesh, setXrayMesh] = useState(true);
  const [showBones, setShowBones] = useState(true);
  const [previewAnim, setPreviewAnim] = useState<PreviewAnimId>('walk');
  const [sideFilter, setSideFilter] = useState<'all' | 'left' | 'right'>('all');
  const sideFilterRef = useRef<'all' | 'left' | 'right'>('all');
  sideFilterRef.current = sideFilter;
  const [markerScale, setMarkerScale] = useState(0.75);
  const markerScaleRef = useRef(0.75);
  markerScaleRef.current = markerScale;
  const [modelSettings, setModelSettings] = useState<RigModelSettings>(() => ({
    scaleMultiplier:
      Number.isFinite(mini.scaleMultiplier) && mini.scaleMultiplier > 0
        ? mini.scaleMultiplier
        : catalogDefault?.scaleMultiplier || 1,
    fixZUp: Boolean(mini.fixZUp),
    modelRotX: normalizeDegrees(mini.modelRotX || catalogDefault?.modelRotX || 0),
    modelRotY: normalizeDegrees(mini.modelRotY || catalogDefault?.modelRotY || 0),
    modelRotZ: normalizeDegrees(mini.modelRotZ || catalogDefault?.modelRotZ || 0),
  }));
  const [renderSettings, setRenderSettings] = useState<RigModelSettings>(modelSettings);
  const modelSettingsRef = useRef(modelSettings);
  modelSettingsRef.current = modelSettings;

  // Evita reconstruir o modelo a cada pixel do slider, mas mantém a prévia responsiva.
  useEffect(() => {
    const timer = window.setTimeout(() => setRenderSettings(modelSettings), 140);
    return () => window.clearTimeout(timer);
  }, [modelSettings]);

  // Estado para mapeamento assistido por IA (4 fotos ortograficas)
  const [aiProviders, setAiProviders] = useState<AiProviderSettings[]>([]);
  const [selectedAiProvider, setSelectedAiProvider] = useState<AiProviderId | ''>('');
  const [aiMapping, setAiMapping] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);

  // Refs para o loop Three.js
  const rawObjRef = useRef<THREE.Object3D | null>(null);
  const bodyFrameRef = useRef<ModelBodyFrame | null>(null);
  const innerGroupRef = useRef<THREE.Object3D | null>(null);
  const rigConfigRef = useRef<RigConfig | null>(rigConfig);
  rigConfigRef.current = rigConfig;
  const stepRef = useRef(step);
  stepRef.current = step;
  const mirrorRef = useRef(mirrorSymmetry);
  mirrorRef.current = mirrorSymmetry;
  const selectedJointRef = useRef(selectedJoint);
  selectedJointRef.current = selectedJoint;
  const xrayRef = useRef(xrayMesh);
  xrayRef.current = xrayMesh;
  const showBonesRef = useRef(showBones);
  showBonesRef.current = showBones;
  const previewAnimRef = useRef(previewAnim);
  previewAnimRef.current = previewAnim;

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animControlRef = useRef<MiniAnimationControl | null>(null);
  const skeletonHelperRef = useRef<THREE.SkeletonHelper | null>(null);
  const previewGroupRef = useRef<THREE.Group | null>(null);
  const mapGroupRef = useRef<THREE.Group | null>(null);
  const markersRef = useRef<Map<AnyMarkerKey, THREE.Mesh>>(new Map());
  const boneLinesRef = useRef<THREE.LineSegments | null>(null);
  const accessoryLinesRef = useRef<Record<AccessoryKey, THREE.Line | null>>({
    weaponR: null,
    weaponL: null,
    cape: null,
  });
  const sceneRef = useRef<THREE.Scene | null>(null);

  const setCameraPreset = useCallback((view: 'front' | 'left' | 'right' | 'back' | 'iso') => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const target = ctrl.target;
    const dist = 2.6;
    if (view === 'front') {
      cam.position.set(target.x, target.y + 0.15, target.z + dist);
      setSideFilter('all');
    } else if (view === 'left') {
      cam.position.set(target.x + dist, target.y + 0.15, target.z);
      setSideFilter('left');
    } else if (view === 'right') {
      cam.position.set(target.x - dist, target.y + 0.15, target.z);
      setSideFilter('right');
    } else if (view === 'back') {
      cam.position.set(target.x, target.y + 0.15, target.z - dist);
      setSideFilter('all');
    } else {
      cam.position.set(target.x + dist * 0.65, target.y + 0.55, target.z + dist * 0.78);
      setSideFilter('all');
    }
    ctrl.update();
  }, []);

  const syncMarkersFromRig = useCallback((cfg: RigConfig | null) => {
    const frame = bodyFrameRef.current;
    const inner = innerGroupRef.current;
    if (!cfg || !frame || !inner) return;
    inner.updateMatrixWorld(true);
    const markers = markersRef.current;
    const worldPts = new Map<AnyMarkerKey, THREE.Vector3>();

    const filter = sideFilterRef.current;
    const isLeftKey = (k: AnyMarkerKey) =>
      k.endsWith('L') || k === 'weaponLBase' || k === 'weaponLTip';
    const isRightKey = (k: AnyMarkerKey) =>
      k.endsWith('R') || k === 'weaponRBase' || k === 'weaponRTip';
    const allowedByFilter = (k: AnyMarkerKey) =>
      filter === 'all' || (filter === 'left' ? !isRightKey(k) : !isLeftKey(k));

    const baseScale = markerScaleRef.current;
    for (const key of RIG_LANDMARK_KEYS) {
      const rp = cfg[key];
      if (!rp) continue;
      const localPt = rigPointToLocal(frame, rp);
      const worldPt = localPt.clone().applyMatrix4(inner.matrixWorld);
      worldPts.set(key, worldPt);
      const mesh = markers.get(key);
      if (mesh) {
        mesh.visible = allowedByFilter(key);
        mesh.position.copy(worldPt);
        const isSel = key === selectedJointRef.current;
        mesh.scale.setScalar(baseScale * (isSel ? 1.4 : 1.0));
      }
    }

    // Marcadores e linhas de acessorios opcionais (espada/cajado, escudo, capa)
    for (const h of ACCESSORY_HANDLES) {
      const accCfg = cfg[h.acc];
      const mesh = markers.get(h.key);
      if (!mesh) continue;
      if (!accCfg?.enabled || !allowedByFilter(h.key)) {
        mesh.visible = false;
        continue;
      }
      const localPt = rigPointToLocal(frame, accCfg[h.end]);
      const worldPt = localPt.clone().applyMatrix4(inner.matrixWorld);
      worldPts.set(h.key, worldPt);
      mesh.visible = true;
      mesh.position.copy(worldPt);
      mesh.scale.setScalar(baseScale * (h.key === selectedJointRef.current ? 1.4 : 1.0));
    }

    const accPairs: Array<[AccessoryKey, AccessoryHandleKey, AccessoryHandleKey]> = [
      ['weaponR', 'weaponRBase', 'weaponRTip'],
      ['weaponL', 'weaponLBase', 'weaponLTip'],
      ['cape', 'capeBase', 'capeTip'],
    ];
    for (const [accKey, baseK, tipK] of accPairs) {
      const line = accessoryLinesRef.current[accKey];
      if (!line) continue;
      const pa = worldPts.get(baseK);
      const pb = worldPts.get(tipK);
      if (cfg[accKey]?.enabled && pa && pb) {
        const attr = line.geometry.attributes.position as THREE.BufferAttribute;
        attr.setXYZ(0, pa.x, pa.y, pa.z);
        attr.setXYZ(1, pb.x, pb.y, pb.z);
        attr.needsUpdate = true;
        line.visible = true;
      } else {
        line.visible = false;
      }
    }

    const lines = boneLinesRef.current;
    if (lines) {
      const posAttr = lines.geometry.attributes.position as THREE.BufferAttribute;
      let idx = 0;
      for (const [a, b] of BONE_LINKS) {
        const pa = worldPts.get(a);
        const pb = worldPts.get(b);
        const show = pa && pb && allowedByFilter(a) && allowedByFilter(b);
        if (show) {
          posAttr.setXYZ(idx++, pa.x, pa.y, pa.z);
          posAttr.setXYZ(idx++, pb.x, pb.y, pb.z);
        } else {
          posAttr.setXYZ(idx++, 0, -999, 0);
          posAttr.setXYZ(idx++, 0, -999, 0);
        }
      }
      posAttr.needsUpdate = true;
    }
  }, []);

  const updateJointPoint = useCallback(
    (key: AnyMarkerKey, nextPt: RigPoint) => {
      setRigConfig((prev) => {
        if (!prev) return prev;
        let updated: RigConfig;
        const accHandle = ACCESSORY_HANDLES.find((h) => h.key === key);
        if (accHandle) {
          const curAcc = prev[accHandle.acc];
          if (!curAcc) return prev;
          updated = {
            ...prev,
            [accHandle.acc]: { ...curAcc, [accHandle.end]: nextPt },
          };
        } else {
          const bodyKey = key as RigLandmarkKey;
          updated = { ...prev, [bodyKey]: nextPt };
          if (mirrorRef.current) {
            const mirrorKey = RIG_MIRROR_PAIRS[bodyKey];
            if (mirrorKey) {
              updated[mirrorKey] = { x: -nextPt.x, y: nextPt.y, z: nextPt.z };
            }
          }
        }
        rigConfigRef.current = updated;
        syncMarkersFromRig(updated);
        return updated;
      });
    },
    [syncMarkersFromRig]
  );

  const toggleAccessory = useCallback(
    (acc: AccessoryKey) => {
      setRigConfig((prev) => {
        if (!prev) return prev;
        const existing = prev[acc];
        let nextAcc: RigAccessoryLine;
        if (existing?.enabled) {
          nextAcc = { ...existing, enabled: false };
        } else if (existing) {
          nextAcc = { ...existing, enabled: true };
        } else if (acc === 'weaponR') {
          const hand = prev.handR || prev.wristR;
          nextAcc = {
            enabled: true,
            base: { ...hand },
            tip: { x: hand.x, y: Math.min(0.95, hand.y + 0.35), z: hand.z },
            radius: 0.075,
          };
        } else if (acc === 'weaponL') {
          const hand = prev.handL || prev.wristL;
          nextAcc = {
            enabled: true,
            base: { ...hand },
            tip: { x: hand.x, y: Math.min(0.95, hand.y + 0.32), z: hand.z },
            radius: 0.085,
          };
        } else {
          nextAcc = {
            enabled: true,
            base: { x: 0, y: prev.chest.y, z: prev.chest.z - 0.11 },
            tip: { x: 0, y: 0.12, z: prev.groin.z - 0.18 },
            radius: 0.15,
          };
        }
        const updated: RigConfig = { ...prev, [acc]: nextAcc };
        rigConfigRef.current = updated;
        syncMarkersFromRig(updated);
        if (nextAcc.enabled) {
          setSelectedJoint(acc === 'weaponR' ? 'weaponRTip' : acc === 'weaponL' ? 'weaponLTip' : 'capeTip');
        }
        return updated;
      });
    },
    [syncMarkersFromRig]
  );

  const updateAccessoryRadius = useCallback((acc: AccessoryKey, radius: number) => {
    setRigConfig((prev) => {
      if (!prev || !prev[acc]) return prev;
      const updated: RigConfig = { ...prev, [acc]: { ...prev[acc]!, radius } };
      rigConfigRef.current = updated;
      return updated;
    });
  }, []);

  const handleAutoDetect = useCallback(() => {
    const raw = rawObjRef.current;
    if (!raw) return;
    const settings = modelSettingsRef.current;
    const rotXRad =
      (settings.modelRotX * Math.PI) / 180 + (settings.fixZUp ? -Math.PI / 2 : 0);
    const rotYRad = (settings.modelRotY * Math.PI) / 180;
    const rotZRad = (settings.modelRotZ * Math.PI) / 180;
    const invRot = new THREE.Quaternion()
      .setFromEuler(new THREE.Euler(rotXRad, rotYRad, rotZRad, 'XYZ'))
      .invert();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(invRot);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot);
    const probe = cloneSkinnedObject(raw);
    const analyzed = analyzeModelForRig(probe, up, forward);
    if (analyzed) {
      setRigConfig(analyzed.config);
      rigConfigRef.current = analyzed.config;
      syncMarkersFromRig(analyzed.config);
    }
  }, [syncMarkersFromRig]);

  // Carrega provedores de IA configurados na conta do usuario (se logado)
  useEffect(() => {
    const token = readAiToken();
    if (!token) return;
    let cancelled = false;
    getAiProviderSettings(token)
      .then((list) => {
        if (cancelled) return;
        // Para 4 fotos (visao), prioriza provedores com visao (Gemini -> OpenAI -> Anthropic -> OpenRouter)
        const visionFirst = [...list].sort((a, b) => {
          const rank = (p: AiProviderId) =>
            p === 'gemini' ? 0 : p === 'openai' ? 1 : p === 'anthropic' ? 2 : p === 'openrouter' ? 3 : 9;
          return rank(a.provider) - rank(b.provider);
        });
        setAiProviders(visionFirst);
        if (visionFirst.length > 0) {
          setSelectedAiProvider(visionFirst[0].provider);
        }
      })
      .catch(() => {
        // Sem conta ou backend offline: botao de IA fica oculto/desabilitado
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Tira 4 fotos ortograficas (Frente, Lado Dir, Costas, Lado Esq) com grade
   * de coordenadas (X, Y, Z) e envia para o provedor de IA mapear juntas e acessorios.
   */
  const handleMapWithAi = useCallback(async () => {
    const token = readAiToken();
    if (!token || !selectedAiProvider) {
      setAiStatus({
        ok: false,
        text: 'Configure um provedor de IA com visão (ex.: Gemini ou OpenAI) no Assistente de IA primeiro.',
      });
      return;
    }
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const inner = innerGroupRef.current;
    const frame = bodyFrameRef.current;
    const currentRig = rigConfigRef.current;
    if (!renderer || !scene || !inner || !frame || !currentRig) return;

    setAiMapping(true);
    setAiStatus({ ok: true, text: 'Tirando 4 fotos (Frente, Lado Dir., Costas, Lado Esq.)...' });

    try {
      inner.updateMatrixWorld(true);
      const wOrigin = rigPointToLocal(frame, { x: 0, y: 0, z: 0 }).applyMatrix4(inner.matrixWorld);
      const wTop = rigPointToLocal(frame, { x: 0, y: 1, z: 0 }).applyMatrix4(inner.matrixWorld);
      const wLeft = rigPointToLocal(frame, { x: 1, y: 0, z: 0 }).applyMatrix4(inner.matrixWorld);
      const wFront = rigPointToLocal(frame, { x: 0, y: 0, z: 1 }).applyMatrix4(inner.matrixWorld);

      const worldH = Math.max(0.1, wOrigin.distanceTo(wTop));
      const wCenter = wOrigin.clone().lerp(wTop, 0.5);
      const wU = wTop.clone().sub(wOrigin).normalize();
      const wL = wLeft.clone().sub(wOrigin).normalize();
      const wF = wFront.clone().sub(wOrigin).normalize();

      // Esconde marcadores/linhas e deixa o modelo 100% opaco para fotos nitidas
      const savedVis = new Map<THREE.Object3D, boolean>();
      const hideObj = (o: THREE.Object3D | null) => {
        if (!o) return;
        savedVis.set(o, o.visible);
        o.visible = false;
      };
      markersRef.current.forEach((m) => hideObj(m));
      hideObj(boneLinesRef.current);
      hideObj(accessoryLinesRef.current.weaponR);
      hideObj(accessoryLinesRef.current.weaponL);
      hideObj(accessoryLinesRef.current.cape);
      scene.traverse((o) => {
        if (o instanceof THREE.GridHelper) hideObj(o);
      });

      const savedOpacity: Array<{ mat: THREE.Material; transparent: boolean; opacity: number }> = [];
      inner.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mats = Array.isArray((obj as THREE.Mesh).material)
            ? ((obj as THREE.Mesh).material as THREE.Material[])
            : [(obj as THREE.Mesh).material as THREE.Material];
          for (const m of mats) {
            if (!m) continue;
            savedOpacity.push({ mat: m, transparent: m.transparent, opacity: m.opacity });
            m.transparent = false;
            m.opacity = 1;
          }
        }
      });

      const oldSize = renderer.getSize(new THREE.Vector2());
      const oldPixelRatio = renderer.getPixelRatio();
      const quad = 512;
      renderer.setPixelRatio(1);
      renderer.setSize(quad, quad, false);

      const halfSpan = worldH * 0.6;
      const ortho = new THREE.OrthographicCamera(-halfSpan, halfSpan, halfSpan, -halfSpan, 0.05, 30);
      ortho.up.copy(wU);

      const sheet = document.createElement('canvas');
      sheet.width = quad * 2;
      sheet.height = quad * 2;
      const ctx = sheet.getContext('2d')!;
      ctx.fillStyle = '#111622';
      ctx.fillRect(0, 0, sheet.width, sheet.height);

      const views = [
        {
          title: 'FRENTE (X vs Y)',
          pos: wCenter.clone().addScaledVector(wF, worldH * 3.5),
          ox: 0,
          oy: 0,
          hAxis: 'X',
          hSign: 1, // esquerda->direita = -0.5 -> +0.5
        },
        {
          title: 'LADO DIREITO (Z vs Y)',
          pos: wCenter.clone().addScaledVector(wL, -worldH * 3.5),
          ox: quad,
          oy: 0,
          hAxis: 'Z',
          hSign: 1, // esquerda->direita = -0.5 -> +0.5
        },
        {
          title: 'COSTAS (X vs Y)',
          pos: wCenter.clone().addScaledVector(wF, -worldH * 3.5),
          ox: 0,
          oy: quad,
          hAxis: 'X',
          hSign: -1, // esquerda->direita = +0.5 -> -0.5
        },
        {
          title: 'LADO ESQUERDO (Z vs Y)',
          pos: wCenter.clone().addScaledVector(wL, worldH * 3.5),
          ox: quad,
          oy: quad,
          hAxis: 'Z',
          hSign: -1, // esquerda->direita = +0.5 -> -0.5
        },
      ];

      for (const vw of views) {
        ortho.position.copy(vw.pos);
        ortho.lookAt(wCenter);
        ortho.updateProjectionMatrix();
        renderer.render(scene, ortho);
        ctx.drawImage(renderer.domElement, vw.ox, vw.oy, quad, quad);

        // Desenha grade de coordenadas exata sobre a foto para a IA ler X, Y e Z
        ctx.save();
        ctx.translate(vw.ox, vw.oy);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1;
        ctx.font = 'bold 11px monospace';
        ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';

        // Linhas horizontais de altura Y (0.0, 0.25, 0.5, 0.75, 1.0)
        for (const yVal of [0, 0.25, 0.5, 0.75, 1.0]) {
          const py = (1 - (yVal + 0.1) / 1.2) * quad;
          ctx.beginPath();
          ctx.moveTo(0, py);
          ctx.lineTo(quad, py);
          ctx.stroke();
          ctx.fillText(`Y=${yVal.toFixed(2)}`, 6, py - 3);
        }
        // Linhas verticais de X ou Z (-0.4, -0.2, 0.0, +0.2, +0.4)
        for (const uVal of [-0.4, -0.2, 0, 0.2, 0.4]) {
          const px = ((uVal * vw.hSign + 0.6) / 1.2) * quad;
          ctx.beginPath();
          ctx.moveTo(px, 0);
          ctx.lineTo(px, quad);
          ctx.stroke();
          const label = `${vw.hAxis}=${uVal >= 0 ? '+' : ''}${uVal.toFixed(1)}`;
          ctx.fillText(label, px - 18, quad - 8);
        }

        // Titulo da vista
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(0, 0, 195, 24);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText(vw.title, 8, 16);
        ctx.restore();
      }

      // Restaura visibilidade, opacidade e tamanho original do viewport
      renderer.setPixelRatio(oldPixelRatio);
      renderer.setSize(oldSize.x, oldSize.y, false);
      savedVis.forEach((v, o) => {
        o.visible = v;
      });
      for (const s of savedOpacity) {
        s.mat.transparent = s.transparent;
        s.mat.opacity = s.opacity;
      }

      const imageDataUrl = sheet.toDataURL('image/jpeg', 0.86);
      setAiStatus({ ok: true, text: 'Enviando 4 vistas para a IA analisar juntas e acessórios...' });

      const res = await askAiAssistant(token, {
        provider: selectedAiProvider,
        task: 'rig-map',
        messages: [
          {
            role: 'user',
            content: `Mapeie o esqueleto 3D (${RIG_LANDMARK_KEYS.length} juntas, incluindo palmas e pontas dos dedos, + acessórios visíveis: espada/machado/cajado/escudo/capa) do personagem "${mini.name}" usando a grade (X, Y, Z) das 4 fotos ortográficas anexadas. Devolva apenas o JSON.`,
            imageDataUrl,
          },
        ],
        context: { characterName: mini.name },
      });

      const mapped = parseAiRigResponse(res.content, currentRig);
      if (!mapped) {
        throw new Error('A IA respondeu fora do formato JSON esperado. Tente novamente ou troque o modelo.');
      }

      setRigConfig(mapped);
      rigConfigRef.current = mapped;
      syncMarkersFromRig(mapped);

      const extras: string[] = [];
      if (mapped.weaponR?.enabled) extras.push('Arma/Cajado (Dir.)');
      if (mapped.weaponL?.enabled) extras.push('Escudo/Arma (Esq.)');
      if (mapped.cape?.enabled) extras.push('Capa');
      setAiStatus({
        ok: true,
        text: `IA mapeou ${RIG_LANDMARK_KEYS.length} juntas${extras.length ? ` + ${extras.join(', ')}` : ''}! Confira no 3D ou clique em Testar Animações.`,
      });
    } catch (err) {
      setAiStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Falha ao mapear com IA.',
      });
    } finally {
      setAiMapping(false);
    }
  }, [mini.name, selectedAiProvider, syncMarkersFromRig]);

  // Aplica a animacao selecionada no modo Preview
  const applyPreviewAnim = useCallback((anim: PreviewAnimId) => {
    const ctl = animControlRef.current;
    if (!ctl) return;
    ctl.setDead(anim === 'death');
    ctl.setWalking(anim === 'walk' || anim === 'run');
    ctl.setRunning(anim === 'run');
    ctl.setLocomotionSpeed(anim === 'run' ? 4.6 : 2.4);
    ctl.setAlert(anim === 'alert');
    ctl.setTalking(anim === 'talk');
    if (anim === 'attack') ctl.playAttack();
    if (anim === 'hit') ctl.playHit();
  }, []);

  // Reconstroi o preview animado sempre que entra em "Testar Animações"
  const rebuildAnimatedPreview = useCallback(() => {
    const scene = sceneRef.current;
    const raw = rawObjRef.current;
    const cfg = rigConfigRef.current;
    if (!scene || !raw) return;

    if (previewGroupRef.current) {
      scene.remove(previewGroupRef.current);
      previewGroupRef.current = null;
    }
    if (skeletonHelperRef.current) {
      scene.remove(skeletonHelperRef.current);
      skeletonHelperRef.current = null;
    }
    animControlRef.current = null;

    const { normalizedRoot } = normalizeAndDimensionModel(raw, {
      footprint: mini.footprint,
      scaleMultiplier: renderSettings.scaleMultiplier,
      fixZUp: renderSettings.fixZUp,
      modelRotX: renderSettings.modelRotX,
      modelRotY: renderSettings.modelRotY,
      modelRotZ: renderSettings.modelRotZ,
      showBase: false,
      finish: mini.finish,
      color: mini.color,
      isPropOnly: false,
      enableWalkAnimation: true,
      autoRig: true,
      rigConfig: cfg ? { ...cfg, enabled: true } : undefined,
    });

    scene.add(normalizedRoot);
    previewGroupRef.current = normalizedRoot;
    const ctl = normalizedRoot.userData?.animControl as MiniAnimationControl | undefined;
    animControlRef.current = ctl ?? null;

    // Encontra o osso raiz para exibir SkeletonHelper (Raio-X dos ossos)
    let rootBone: THREE.Object3D | null = null;
    normalizedRoot.traverse((obj) => {
      if (!rootBone && obj.userData?.autoRigRootBone) {
        rootBone = obj.userData.autoRigRootBone as THREE.Object3D;
      } else if (!rootBone && (obj as THREE.Bone).isBone) {
        rootBone = obj;
      }
    });
    if (rootBone) {
      const helper = new THREE.SkeletonHelper(rootBone);
      helper.visible = showBonesRef.current;
      scene.add(helper);
      skeletonHelperRef.current = helper;
    }

    if (ctl) {
      applyPreviewAnim(previewAnimRef.current);
    }
  }, [mini, renderSettings, applyPreviewAnim]);

  // Alterna visibilidade entre Passo 1 (Mapear) e Passo 2 (Testar)
  useEffect(() => {
    if (mapGroupRef.current) {
      mapGroupRef.current.visible = step === 'map';
    }
    if (step === 'preview') {
      rebuildAnimatedPreview();
    } else {
      const scene = sceneRef.current;
      if (scene && previewGroupRef.current) {
        scene.remove(previewGroupRef.current);
        previewGroupRef.current = null;
      }
      if (scene && skeletonHelperRef.current) {
        scene.remove(skeletonHelperRef.current);
        skeletonHelperRef.current = null;
      }
      animControlRef.current = null;
      syncMarkersFromRig(rigConfigRef.current);
    }
  }, [step, rebuildAnimatedPreview, syncMarkersFromRig]);

  // Atualiza transparencia da malha no Passo 1
  useEffect(() => {
    const inner = innerGroupRef.current;
    if (!inner) return;
    inner.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          m.transparent = xrayMesh;
          m.opacity = xrayMesh ? 0.72 : 1.0;
          m.needsUpdate = true;
        }
      }
    });
  }, [xrayMesh]);

  useEffect(() => {
    if (skeletonHelperRef.current) {
      skeletonHelperRef.current.visible = showBones;
    }
  }, [showBones]);

  useEffect(() => {
    syncMarkersFromRig(rigConfig);
  }, [selectedJoint, rigConfig, sideFilter, markerScale, syncMarkersFromRig]);

  useEffect(() => {
    if (step === 'preview') {
      applyPreviewAnim(previewAnim);
    }
  }, [previewAnim, step, applyPreviewAnim]);

  // Inicializacao da cena Three.js e carregamento do modelo
  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;
    let disposed = false;

    const width = host.clientWidth || 640;
    const height = host.clientHeight || 520;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f131b');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.05, 100);
    camera.position.set(0, 0.9, 2.7);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    rendererRef.current = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.68, 0);
    controls.minDistance = 1.0;
    controls.maxDistance = 6.5;
    controls.update();
    controlsRef.current = controls;

    // Iluminacao de estudio
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(2.5, 4.0, 3.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.75);
    rimLight.position.set(-2.5, 2.5, -2.5);
    scene.add(rimLight);

    // Grade de chao de referencia
    const grid = new THREE.GridHelper(4, 16, 0x334155, 0x1e293b);
    scene.add(grid);

    // Grupo do Passo 1 (modelo estatico + marcadores + linhas de osso)
    const mapGroup = new THREE.Group();
    scene.add(mapGroup);
    mapGroupRef.current = mapGroup;

    // Referência fixa da frente usada pelo jogo (+Z). O usuário gira o modelo
    // até o rosto apontar para a seta; depois a rotação da miniatura gira ambos.
    const frontArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0.035, 0),
      0.78,
      0x34d399,
      0.2,
      0.11
    );
    frontArrow.userData.isRigFacingGuide = true;
    mapGroup.add(frontArrow);

    // Marcadores 3D arrastaveis (corpo + acessorios opcionais)
    const markerGeo = new THREE.SphereGeometry(0.044, 18, 18);
    const markers = new Map<AnyMarkerKey, THREE.Mesh>();
    const allKeys: AnyMarkerKey[] = [
      ...RIG_LANDMARK_KEYS,
      ...ACCESSORY_HANDLES.map((h) => h.key),
    ];
    for (const key of allKeys) {
      const meta = LANDMARK_META[key];
      const mat = new THREE.MeshBasicMaterial({
        color: meta.hex,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const sphere = new THREE.Mesh(markerGeo, mat);
      sphere.renderOrder = 999;
      sphere.userData.rigKey = key;
      if (ACCESSORY_HANDLES.some((h) => h.key === key)) {
        sphere.visible = false;
      }
      mapGroup.add(sphere);
      markers.set(key, sphere);
    }
    markersRef.current = markers;

    // Linhas coloridas para acessorios opcionais (espada/cajado, escudo, capa)
    const makeAccLine = (hex: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const m = new THREE.LineBasicMaterial({
        color: hex,
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      });
      const l = new THREE.Line(g, m);
      l.renderOrder = 998;
      l.visible = false;
      mapGroup.add(l);
      return l;
    };
    const accLineWeaponR = makeAccLine(0xfbbf24);
    const accLineWeaponL = makeAccLine(0x2dd4bf);
    const accLineCape = makeAccLine(0xfb7185);
    accessoryLinesRef.current = {
      weaponR: accLineWeaponR,
      weaponL: accLineWeaponL,
      cape: accLineCape,
    };

    // Linhas dos ossos conectando as juntas
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(BONE_LINKS.length * 2 * 3), 3)
    );
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xe2e8f0,
      depthTest: false,
      transparent: true,
      opacity: 0.85,
    });
    const boneLines = new THREE.LineSegments(lineGeo, lineMat);
    boneLines.renderOrder = 998;
    mapGroup.add(boneLines);
    boneLinesRef.current = boneLines;

    // Drag 3D das juntas com raycast no plano voltado para a camera
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const dragPlane = new THREE.Plane();
    const dragHit = new THREE.Vector3();
    let draggingKey: AnyMarkerKey | null = null;

    const setMouse = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const getVisibleMarkers = () =>
      Array.from(markers.values()).filter((m) => m.visible);

    const onPointerDown = (e: PointerEvent) => {
      if (stepRef.current !== 'map' || e.button !== 0) return;
      setMouse(e);
      raycaster.setFromCamera(mouse, camera);
      const hits = raycaster.intersectObjects(getVisibleMarkers(), false);
      if (hits.length > 0) {
        const key = hits[0].object.userData.rigKey as AnyMarkerKey | undefined;
        if (key) {
          e.stopPropagation();
          e.preventDefault();
          draggingKey = key;
          setSelectedJoint(key);
          controls.enabled = false;
          const camDir = new THREE.Vector3();
          camera.getWorldDirection(camDir);
          dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), hits[0].object.position);
          renderer.domElement.style.cursor = 'grabbing';
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (stepRef.current !== 'map') return;
      setMouse(e);
      raycaster.setFromCamera(mouse, camera);
      if (draggingKey) {
        const inner = innerGroupRef.current;
        const frame = bodyFrameRef.current;
        if (inner && frame && raycaster.ray.intersectPlane(dragPlane, dragHit)) {
          const invInner = inner.matrixWorld.clone().invert();
          const localPt = dragHit.clone().applyMatrix4(invInner);
          const rp = localToRigPoint(frame, localPt);
          updateJointPoint(draggingKey, rp);
        }
        return;
      }
      const hits = raycaster.intersectObjects(getVisibleMarkers(), false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'grab' : '';
    };

    const onPointerUp = () => {
      if (draggingKey) {
        draggingKey = null;
        controls.enabled = true;
        renderer.domElement.style.cursor = '';
      }
    };

    // Capture=true garante que o arraste do marcador intercepte ANTES do OrbitControls!
    renderer.domElement.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!host) return;
      const w = host.clientWidth || 640;
      const h = host.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(host);

    // Carregar o modelo 3D do personagem
    (async () => {
      try {
        setLoading(true);
        setError(null);
        let rawObj: THREE.Object3D;
        if (mini.format === 'builtin') {
          rawObj = createBuiltinMiniature(
            mini.builtinKind || 'paladin',
            mini.finish,
            mini.color,
            mini.footprint
          );
        } else {
          rawObj = await loadAndParseAsset(mini.format, mini.assetId, mini.remoteUrl);
        }
        if (disposed) return;
        rawObjRef.current = rawObj;

        const clips = rawObj.userData?.animations as THREE.AnimationClip[] | undefined;
        let hasSkinned = false;
        rawObj.traverse((o) => {
          if ((o as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
        });
        setHasNativeSkeleton(Boolean(hasSkinned && clips && clips.length > 0));
        setAvailableClipNames(clips ? clips.map((c) => c.name) : []);

        const { normalizedRoot } = normalizeAndDimensionModel(rawObj, {
          footprint: mini.footprint,
          scaleMultiplier: renderSettings.scaleMultiplier,
          fixZUp: renderSettings.fixZUp,
          modelRotX: renderSettings.modelRotX,
          modelRotY: renderSettings.modelRotY,
          modelRotZ: renderSettings.modelRotZ,
          showBase: false,
          finish: mini.finish,
          color: mini.color,
          isPropOnly: false,
          enableWalkAnimation: false,
          autoRig: false,
        });

        // Clona materiais para permitir transparencia Raio-X sem alterar cache global
        normalizedRoot.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            if (Array.isArray(m.material)) {
              m.material = m.material.map((mat) => {
                const c = mat.clone();
                c.transparent = xrayRef.current;
                c.opacity = xrayRef.current ? 0.72 : 1.0;
                return c;
              });
            } else if (m.material) {
              const c = m.material.clone();
              c.transparent = xrayRef.current;
              c.opacity = xrayRef.current ? 0.72 : 1.0;
              m.material = c;
            }
          }
        });

        mapGroup.add(normalizedRoot);
        mapGroup.updateMatrixWorld(true);
        const inner = normalizedRoot.children[0] || normalizedRoot;
        innerGroupRef.current = inner;

        const box = new THREE.Box3().setFromObject(normalizedRoot);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        controls.target.set(center.x, center.y, center.z);
        camera.position.set(center.x, center.y + size.y * 0.1, center.z + Math.max(2.1, size.y * 2.1));
        controls.update();

        const rotXRad =
          (renderSettings.modelRotX * Math.PI) / 180 +
          (renderSettings.fixZUp ? -Math.PI / 2 : 0);
        const rotYRad = (renderSettings.modelRotY * Math.PI) / 180;
        const rotZRad = (renderSettings.modelRotZ * Math.PI) / 180;
        const invRot = new THREE.Quaternion()
          .setFromEuler(new THREE.Euler(rotXRad, rotYRad, rotZRad, 'XYZ'))
          .invert();
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(invRot);
        const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot);

        const analyzed = analyzeModelForRig(inner, up, forward);
        if (analyzed) {
          bodyFrameRef.current = analyzed.frame;
          const savedRig = rigConfigRef.current;
          const initialRig: RigConfig = savedRig
            ? {
                ...analyzed.config,
                ...savedRig,
                toeL: savedRig.toeL || analyzed.config.toeL,
                toeR: savedRig.toeR || analyzed.config.toeR,
              }
            : analyzed.config;
          setRigConfig(initialRig);
          rigConfigRef.current = initialRig;
          syncMarkersFromRig(initialRig);
        }
        setLoading(false);
      } catch (err) {
        if (!disposed) {
          setError(err instanceof Error ? err.message : 'Falha ao carregar modelo 3D.');
          setLoading(false);
        }
      }
    })();

    const clock = new THREE.Clock();
    let rafId = 0;
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      controls.update();
      if (stepRef.current === 'preview' && animControlRef.current) {
        const ctl = animControlRef.current;
        if (ctl.stepMixer) ctl.stepMixer(dt);
        else ctl.mixer.update(dt);
      }
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      markerGeo.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      accLineWeaponR.geometry.dispose();
      (accLineWeaponR.material as THREE.Material).dispose();
      accLineWeaponL.geometry.dispose();
      (accLineWeaponL.material as THREE.Material).dispose();
      accLineCape.geometry.dispose();
      (accLineCape.material as THREE.Material).dispose();
      (frontArrow.line.geometry as THREE.BufferGeometry).dispose();
      (frontArrow.line.material as THREE.Material).dispose();
      (frontArrow.cone.geometry as THREE.BufferGeometry).dispose();
      (frontArrow.cone.material as THREE.Material).dispose();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [mini, renderSettings, syncMarkersFromRig, updateJointPoint]);

  const activeAccHandle = ACCESSORY_HANDLES.find((h) => h.key === selectedJoint);
  const activePoint: RigPoint | null = rigConfig
    ? activeAccHandle
      ? rigConfig[activeAccHandle.acc]?.enabled
        ? rigConfig[activeAccHandle.acc]![activeAccHandle.end]
        : null
      : rigConfig[selectedJoint as RigLandmarkKey] ?? null
    : null;

  return (
    <div className="dw-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-3">
      <div className="dw-modal w-full max-w-5xl h-[min(92dvh,760px)] max-h-[92dvh] flex flex-col overflow-hidden text-stone-100">
        {/* Header */}
        <div className="dw-modal-header shrink-0 flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded border border-[#d9be83]/40 bg-[#d9be83]/12 text-[#f4dfac]">
              <Bone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.09em] text-[#f6e6be] truncate">
                Esqueleto 3D — {mini.name}
              </h2>
              <p className="text-[11px] text-[#b8ad97] truncate">
                Posicione as juntas sobre o modelo e teste as animações
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <div className="flex items-center gap-1 bg-[#0d1118] p-1 rounded-lg border border-stone-800">
              <button
                type="button"
                onClick={() => setStep('map')}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  step === 'map'
                    ? 'bg-sky-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                1. Posicionar Juntas
              </button>
              <button
                type="button"
                disabled={!rigConfig || loading}
                onClick={() => setStep('preview')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                  step === 'preview'
                    ? 'bg-emerald-500 text-stone-950 font-semibold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Play className="w-3.5 h-3.5" />
                2. Testar Animações
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer shrink-0"
              aria-label="Fechar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          {/* 3D Viewport */}
          <div className="relative shrink-0 md:shrink md:flex-1 h-[42dvh] min-h-[260px] md:h-auto md:min-h-0 bg-[#0f131b]">
            <div ref={mountRef} className="w-full h-full" />

            {/* Camera View Presets + Filtro de Lado */}
            <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap items-center gap-1.5">
              <div className="flex flex-wrap items-center gap-1 bg-[#12161f]/90 border border-stone-700/70 rounded-lg p-1 backdrop-blur">
                {(
                  [
                    ['front', 'Frente'],
                    ['left', 'Lado Esq.'],
                    ['right', 'Lado Dir.'],
                    ['back', 'Costas'],
                    ['iso', '3/4'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCameraPreset(id)}
                    className="px-2 py-1 text-[11px] rounded text-stone-300 hover:text-white hover:bg-stone-800 cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
              {step === 'map' && (
                <>
                  <div className="flex items-center gap-1 bg-[#12161f]/90 border border-stone-700/70 rounded-lg p-1 backdrop-blur">
                    {(
                      [
                        ['all', 'Todos'],
                        ['left', 'Só Esq.'],
                        ['right', 'Só Dir.'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSideFilter(id)}
                        className={`px-2 py-1 text-[11px] rounded cursor-pointer ${
                          sideFilter === id
                            ? 'bg-sky-500 text-stone-950 font-semibold'
                            : 'text-stone-300 hover:text-white hover:bg-stone-800'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex items-center gap-1.5 bg-[#12161f]/90 border border-stone-700/70 rounded-lg px-2 py-1 backdrop-blur"
                    title="Tamanho das bolinhas das juntas"
                  >
                    <button
                      type="button"
                      onClick={() => setMarkerScale((s) => Math.max(0.3, Number((s - 0.15).toFixed(2))))}
                      className="px-1 text-xs font-bold text-stone-300 hover:text-white cursor-pointer"
                      aria-label="Diminuir bolinhas"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={0.3}
                      max={1.8}
                      step={0.05}
                      value={markerScale}
                      onChange={(e) => setMarkerScale(Number(e.target.value))}
                      className="w-16 accent-sky-400 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => setMarkerScale((s) => Math.min(1.8, Number((s + 0.15).toFixed(2))))}
                      className="px-1 text-xs font-bold text-stone-300 hover:text-white cursor-pointer"
                      aria-label="Aumentar bolinhas"
                    >
                      +
                    </button>
                  </div>
                </>
              )}
            </div>

            {step === 'map' && !loading && !error && (
              <div className="absolute bottom-3 left-3 right-3 pointer-events-none flex justify-center">
                <div className="px-3 py-1.5 rounded-lg bg-[#12161f]/90 border border-stone-700/70 text-[11px] text-stone-300">
                  Arraste as bolinhas coloridas direto no 3D • Gire a câmera clicando fora das bolinhas • Use <strong>Lado</strong> para ajustar profundidade
                </div>
              </div>
            )}

            {loading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0f131b]/85 gap-2">
                <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
                <span className="text-xs text-stone-300">Carregando modelo 3D e detectando juntas...</span>
              </div>
            )}

            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#0f131b]/90 p-6 text-center">
                <p className="text-sm text-rose-300 max-w-sm">{error}</p>
              </div>
            )}
          </div>

          {/* Right Controls Panel */}
          <div className="w-full md:w-72 lg:w-80 shrink-0 border-t md:border-t-0 md:border-l border-stone-800 bg-[#141923] flex flex-col md:overflow-y-auto p-3 sm:p-3.5 gap-3">
            {hasNativeSkeleton && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200 leading-relaxed space-y-2.5">
                <p>Este GLB já possui esqueleto e animações próprias embutidas. O rig manual só é usado para modelos estáticos (sem animações no arquivo).</p>
                {availableClipNames.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                      Clips de Movimento
                    </div>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-stone-400">Caminhada</span>
                      <select
                        value={walkClipName}
                        onChange={(e) => setWalkClipName(e.target.value)}
                        className="w-full rounded border border-stone-700 bg-[#181d27] px-2 py-1 text-[11px] text-stone-200 cursor-pointer"
                      >
                        <option value="">(auto-detectar)</option>
                        {availableClipNames.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] text-stone-400">Corrida</span>
                      <select
                        value={runClipName}
                        onChange={(e) => setRunClipName(e.target.value)}
                        className="w-full rounded border border-stone-700 bg-[#181d27] px-2 py-1 text-[11px] text-stone-200 cursor-pointer"
                      >
                        <option value="">(auto-detectar)</option>
                        {availableClipNames.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {step === 'map' ? (
              <>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
                        Escala e Frente do Personagem
                      </div>
                      <div className="text-[10px] text-stone-400">
                        Individual para {mini.name} • padrão 1.00x
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setModelSettings((prev) => ({
                          ...prev,
                          scaleMultiplier: 1,
                          fixZUp: false,
                          modelRotX: 0,
                          modelRotY: 0,
                          modelRotZ: 0,
                        }))
                      }
                      className="rounded border border-stone-700 bg-[#181d27] px-2 py-1 text-[10px] text-stone-300 hover:text-white cursor-pointer"
                    >
                      Restaurar padrão
                    </button>
                  </div>

                  <label className="block text-[11px] text-stone-300">
                    <div className="flex items-center justify-between mb-1">
                      <span>Escala visual</span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {modelSettings.scaleMultiplier.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={2.5}
                      step={0.05}
                      value={modelSettings.scaleMultiplier}
                      onChange={(e) =>
                        setModelSettings((prev) => ({
                          ...prev,
                          scaleMultiplier: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-emerald-400"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-stone-300">
                      <span>Frente do rig (eixo Y)</span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {modelSettings.modelRotY}°
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[0, 90, 180, 270].map((degrees) => (
                        <button
                          key={degrees}
                          type="button"
                          onClick={() =>
                            setModelSettings((prev) => ({ ...prev, modelRotY: degrees }))
                          }
                          className={`rounded border px-1.5 py-1 text-[10px] cursor-pointer ${
                            modelSettings.modelRotY === degrees
                              ? 'bg-emerald-700 border-emerald-400 text-white'
                              : 'bg-[#181d27] border-stone-700 text-stone-300'
                          }`}
                        >
                          {degrees}°
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setModelSettings((prev) => ({
                            ...prev,
                            modelRotY: normalizeDegrees(prev.modelRotY - 45),
                          }))
                        }
                        className="rounded border border-stone-700 bg-[#181d27] px-2 py-1 text-[10px] text-stone-300 cursor-pointer"
                      >
                        Girar frente −45°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setModelSettings((prev) => ({
                            ...prev,
                            modelRotY: normalizeDegrees(prev.modelRotY + 45),
                          }))
                        }
                        className="rounded border border-stone-700 bg-[#181d27] px-2 py-1 text-[10px] text-stone-300 cursor-pointer"
                      >
                        Girar frente +45°
                      </button>
                    </div>
                    <p className="text-[10px] leading-snug text-stone-400">
                      Alinhe o rosto com a seta verde. No mapa, a rotação do personagem passa a girar a frente e o rig juntos.
                    </p>
                  </div>

                  {mini.format !== 'builtin' && mini.format !== 'image' && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setModelSettings((prev) => ({ ...prev, fixZUp: !prev.fixZUp }))
                        }
                        className={`rounded border px-1.5 py-1 text-[10px] cursor-pointer ${
                          modelSettings.fixZUp
                            ? 'bg-sky-900/60 border-sky-500 text-sky-200'
                            : 'bg-[#181d27] border-stone-700 text-stone-300'
                        }`}
                      >
                        {modelSettings.fixZUp ? 'Eixo Z-Up' : 'Eixo Y-Up'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setModelSettings((prev) => ({
                            ...prev,
                            modelRotX: normalizeDegrees(prev.modelRotX + 90),
                          }))
                        }
                        className="rounded border border-stone-700 bg-[#181d27] px-1.5 py-1 text-[10px] text-stone-300 cursor-pointer"
                      >
                        Inclinar X {modelSettings.modelRotX}°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setModelSettings((prev) => ({
                            ...prev,
                            modelRotZ: normalizeDegrees(prev.modelRotZ + 90),
                          }))
                        }
                        className="rounded border border-stone-700 bg-[#181d27] px-1.5 py-1 text-[10px] text-stone-300 cursor-pointer"
                      >
                        Inclinar Z {modelSettings.modelRotZ}°
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMirrorSymmetry((v) => !v)}
                    className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer ${
                      mirrorSymmetry
                        ? 'bg-sky-900/50 border-sky-500 text-sky-200'
                        : 'bg-[#1a202e] border-stone-700 text-stone-400'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Simetria E/D
                  </button>
                  <button
                    type="button"
                    onClick={() => setXrayMesh((v) => !v)}
                    className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer ${
                      xrayMesh
                        ? 'bg-violet-900/50 border-violet-500 text-violet-200'
                        : 'bg-[#1a202e] border-stone-700 text-stone-400'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Raio-X
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleAutoDetect}
                  disabled={loading || aiMapping}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-[#1b2231] hover:bg-[#232c40] border border-stone-700 text-amber-300 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Auto-Detectar Juntas
                </button>

                {/* Mapeamento assistido por IA com 4 fotos ortograficas */}
                <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-200">
                      <Bot className="w-3.5 h-3.5 text-sky-400" />
                      Mapear com IA (4 Fotos)
                    </span>
                    {aiProviders.length > 1 && (
                      <select
                        value={selectedAiProvider}
                        onChange={(e) => setSelectedAiProvider(e.target.value as AiProviderId)}
                        className="rounded border border-stone-700 bg-[#0d1118] px-1.5 py-0.5 text-[10px] text-stone-200"
                      >
                        {aiProviders.map((p) => (
                          <option key={p.provider} value={p.provider}>
                            {p.provider} ({p.model.slice(0, 18)})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleMapWithAi}
                    disabled={loading || aiMapping || !selectedAiProvider}
                    title={
                      selectedAiProvider
                        ? 'Tira 4 fotos ortográficas (Frente, Lado Dir., Costas, Lado Esq.) com grade e pede para a IA posicionar juntas, espada/cajado, escudo e capa'
                        : 'Entre na conta e configure um provedor de IA com visão (ex.: Gemini ou OpenAI) no Assistente de IA'
                    }
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-45 cursor-pointer"
                  >
                    {aiMapping ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Analisando 4 lados com IA...
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        Tirar 4 Fotos e Mapear com IA
                      </>
                    )}
                  </button>
                  {!selectedAiProvider && (
                    <p className="text-[10px] text-stone-400 leading-snug">
                      Configure um provedor de IA com visão (ex.: Google Gemini ou OpenAI) no botão <strong>IA</strong> da mesa para usar o mapeamento automático por foto.
                    </p>
                  )}
                  {aiStatus && (
                    <p
                      className={`text-[10px] leading-snug ${
                        aiStatus.ok ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {aiStatus.text}
                    </p>
                  )}
                </div>

                {/* Ajuste fino da junta selecionada */}
                {activePoint && (
                  <div className="rounded-xl border border-stone-700/80 bg-[#10141d] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: LANDMARK_META[selectedJoint].color }}
                        />
                        {LANDMARK_META[selectedJoint].label}
                      </span>
                    </div>
                    {(
                      [
                        ['x', 'Lateral (X)', -0.6, 0.6],
                        ['y', 'Altura (Y)', 0.02, 0.98],
                        ['z', 'Profund. (Z)', -0.4, 0.4],
                      ] as const
                    ).map(([axis, lbl, min, max]) => (
                      <label key={axis} className="block text-[11px] text-stone-400">
                        <div className="flex justify-between mb-0.5">
                          <span>{lbl}</span>
                          <span className="font-mono text-stone-300">
                            {activePoint[axis].toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          step={0.01}
                          value={activePoint[axis]}
                          onChange={(e) =>
                            updateJointPoint(selectedJoint, {
                              ...activePoint,
                              [axis]: Number(e.target.value),
                            })
                          }
                          className="w-full accent-sky-400"
                        />
                      </label>
                    ))}
                  </div>
                )}

                {/* Acessorios opcionais (Espada, Cajado, Escudo, Capa) */}
                {rigConfig && (
                  <div className="space-y-1.5 rounded-xl border border-stone-800 bg-[#10141d] p-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                      Acessórios (Espada, Cajado, Escudo, Capa)
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {(
                        [
                          {
                            acc: 'weaponR' as const,
                            label: 'Espada / Cajado (Mão Dir.)',
                            icon: Swords,
                            baseK: 'weaponRBase' as const,
                            tipK: 'weaponRTip' as const,
                            activeCls: 'bg-amber-950/50 border-amber-500/70 text-amber-200',
                            defaultR: 0.11,
                          },
                          {
                            acc: 'weaponL' as const,
                            label: 'Escudo / Arma (Mão Esq.)',
                            icon: Shield,
                            baseK: 'weaponLBase' as const,
                            tipK: 'weaponLTip' as const,
                            activeCls: 'bg-teal-950/50 border-teal-500/70 text-teal-200',
                            defaultR: 0.13,
                          },
                          {
                            acc: 'cape' as const,
                            label: 'Capa / Manto (Costas)',
                            icon: Wind,
                            baseK: 'capeBase' as const,
                            tipK: 'capeTip' as const,
                            activeCls: 'bg-rose-950/50 border-rose-500/70 text-rose-200',
                            defaultR: 0.22,
                          },
                        ] as const
                      ).map((item) => {
                        const Icon = item.icon;
                        const cfgAcc = rigConfig[item.acc];
                        const enabled = Boolean(cfgAcc?.enabled);
                        return (
                          <div key={item.acc} className="space-y-1">
                            <button
                              type="button"
                              onClick={() => toggleAccessory(item.acc)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                                enabled
                                  ? item.activeCls
                                  : 'bg-[#181d27] border-stone-800 text-stone-300 hover:border-stone-600'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{item.label}</span>
                              </span>
                              <span className="text-[10px] font-semibold">
                                {enabled ? 'ON' : 'OFF'}
                              </span>
                            </button>
                            {enabled && cfgAcc && (
                              <div className="pl-2 pr-1 pb-1 space-y-1">
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedJoint(item.baseK)}
                                    className={`flex-1 px-2 py-1 rounded text-[10px] border cursor-pointer ${
                                      selectedJoint === item.baseK
                                        ? 'bg-sky-950/70 border-sky-400 text-white'
                                        : 'bg-[#181d27] border-stone-800 text-stone-300'
                                    }`}
                                  >
                                    {item.acc === 'cape' ? 'Topo' : 'Base / Cabo'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedJoint(item.tipK)}
                                    className={`flex-1 px-2 py-1 rounded text-[10px] border cursor-pointer ${
                                      selectedJoint === item.tipK
                                        ? 'bg-sky-950/70 border-sky-400 text-white'
                                        : 'bg-[#181d27] border-stone-800 text-stone-300'
                                    }`}
                                  >
                                    {item.acc === 'cape' ? 'Barra' : 'Ponta'}
                                  </button>
                                </div>
                                <label className="block text-[10px] text-stone-400">
                                  <div className="flex justify-between">
                                    <span>Espessura / Raio</span>
                                    <span className="font-mono text-stone-300">
                                      {(cfgAcc.radius ?? item.defaultR).toFixed(2)}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0.04}
                                    max={0.35}
                                    step={0.01}
                                    value={cfgAcc.radius ?? item.defaultR}
                                    onChange={(e) =>
                                      updateAccessoryRadius(item.acc, Number(e.target.value))
                                    }
                                    className="w-full accent-amber-400"
                                  />
                                </label>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Lista de juntas */}
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                    Juntas do Esqueleto ({RIG_LANDMARK_KEYS.length})
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {RIG_LANDMARK_KEYS.map((key) => {
                      const meta = LANDMARK_META[key];
                      const active = key === selectedJoint;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedJoint(key)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-950/60 border-sky-500 text-white'
                              : 'bg-[#181d27] border-stone-800 text-stone-300 hover:border-stone-600'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: meta.color }}
                          />
                          <span className="truncate">{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-stone-200">
                    Movimentos Predefinidos
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowBones((v) => !v)}
                    className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border cursor-pointer ${
                      showBones
                        ? 'bg-sky-900/50 border-sky-500 text-sky-200'
                        : 'bg-[#1a202e] border-stone-700 text-stone-400'
                    }`}
                  >
                    <Bone className="w-3 h-3" />
                    Ossos
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {PREVIEW_ANIMS.map((item) => {
                    const active = previewAnim === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setPreviewAnim(item.id);
                          applyPreviewAnim(item.id);
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-950/60 border-emerald-500 text-emerald-100'
                            : 'bg-[#181d27] border-stone-800 text-stone-300 hover:border-stone-600'
                        }`}
                      >
                        <div className="text-xs font-semibold">{item.label}</div>
                        <div className="text-[10px] text-stone-400 mt-0.5 leading-snug">
                          {item.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setStep('map')}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs bg-[#1b2231] hover:bg-[#232c40] border border-stone-700 text-sky-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Voltar e Ajustar Juntas
                </button>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-t border-stone-800 bg-[#161b26]">
          <div className="flex flex-wrap items-center gap-2">
            {hasNativeSkeleton && availableClipNames.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onSave({
                    ...(walkClipName ? { walkClipName } : { walkClipName: undefined }),
                    ...(runClipName ? { runClipName } : { runClipName: undefined }),
                  });
                  onClose();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-600 text-white cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar Clips de Movimento
              </button>
            )}
            {shouldUseHumanoidRig(mini) && (
              <button
                type="button"
                onClick={() => {
                  onSave({ rigConfig: null, autoRig: false });
                  onClose();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-rose-500/40 text-rose-300 hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remover Rig
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs border border-stone-700 text-stone-300 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!rigConfig || loading}
              onClick={() => {
                if (!rigConfig) return;
                onSave({
                  rigConfig: { ...rigConfig, enabled: true },
                  autoRig: true,
                  scaleMultiplier: modelSettings.scaleMultiplier,
                  fixZUp: modelSettings.fixZUp,
                  modelRotX: modelSettings.modelRotX,
                  modelRotY: modelSettings.modelRotY,
                  modelRotZ: modelSettings.modelRotZ,
                  ...(walkClipName ? { walkClipName } : { walkClipName: undefined }),
                  ...(runClipName ? { runClipName } : { runClipName: undefined }),
                });
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Salvar Rig no Personagem
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
