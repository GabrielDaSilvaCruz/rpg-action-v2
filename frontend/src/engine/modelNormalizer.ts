import { prewarmWorldModel, worldAssetPath, worldTextures } from './worldAssets';
import { ROLL_SECONDS } from '../utils/rollMotion';
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinnedObject } from 'three/addons/utils/SkeletonUtils.js';
import { createAutoRig, detectHumanoidForwardYaw } from './autoRig';
import { createNativeSkeletonAnimator } from './nativeSkeletonAnimator';
import {
  FootprintSize,
  MiniFinish,
  ModelDimensionsInfo,
  ModelFormat,
  RigConfig,
  TILE_SIZE,
} from '../types/vtt';
import { apiUrl } from '../utils/backendUrl';
import { withCatalogVersion } from '../utils/catalogVersion';

const BASE_PEDESTAL_HEIGHT = 0.085;

const rawAssetCache = new Map<string, ArrayBuffer>();
const inFlightAssetFetches = new Map<string, Promise<ArrayBuffer>>();
const parsedModelCache = new Map<string, THREE.Object3D>();
const inFlightModelParses = new Map<string, Promise<THREE.Object3D>>();
const inFlightModelLoads = new Map<string, Promise<THREE.Object3D>>();
const sharedTextureCache = new Map<
  string,
  { texture: THREE.Texture; canonicalAssetKeys: Set<string> }
>();
const MAX_MODEL_TEXTURE_DIM = 512;
const MAX_INACTIVE_MODEL_CACHE = 16;
const MAX_CONCURRENT_MODEL_LOADS = 4;
const MODEL_DISK_CACHE_NAME = 'rpg-vtt-glb-bytes-v1';
let activeModelLoads = 0;
const pendingModelLoadSlots: Array<{ key: string; priority: number; start: () => void }> = [];
let activeSceneAssetKeys = new Set<string>();
let activeSceneCanonicalKeys = new Set<string>();
const stlLoader = new STLLoader();

export type ModelLodLevel = 'high' | 'medium' | 'low';

export interface ModelAssetSource {
  assetId?: string;
  remoteUrl?: string;
  level: ModelLodLevel;
}

/**
 * Resolve as versoes LOD pre-processadas do catalogo. Uploads e URLs externas
 * continuam usando o original, pois nao ha garantia de uma variante equivalente.
 */
export function resolveModelLodSource(
  assetId: string | undefined,
  remoteUrl: string | undefined,
  level: ModelLodLevel
): ModelAssetSource {
  if (level === 'high') return { assetId, remoteUrl, level: 'high' };

  const catalogPrefix = '/catalog-assets/';
  const source = remoteUrl || assetId || '';
  const isCatalogGlb = source.startsWith(catalogPrefix) && /\.glb(?:[?#].*)?$/i.test(source);
  if (!isCatalogGlb) return { assetId, remoteUrl, level: 'high' };

  const variant = source.replace(catalogPrefix, `${catalogPrefix}lod/${level}/`);
  return remoteUrl
    ? { assetId, remoteUrl: variant, level }
    : { assetId: variant, remoteUrl, level };
}

async function acquireModelLoadSlot(key: string, priority: number): Promise<void> {
  if (activeModelLoads < MAX_CONCURRENT_MODEL_LOADS) {
    activeModelLoads += 1;
    return;
  }

  // The active count includes slots reserved for queued callers. release keeps
  // the count unchanged when handing a slot directly to the next waiter.
  await new Promise<void>((start) => pendingModelLoadSlots.push({ key, priority, start }));
}

function releaseModelLoadSlot() {
  if (pendingModelLoadSlots.length) {
    let bestIdx = 0;
    for (let i = 1; i < pendingModelLoadSlots.length; i += 1) {
      if (pendingModelLoadSlots[i].priority < pendingModelLoadSlots[bestIdx].priority) {
        bestIdx = i;
      }
    }
    const [next] = pendingModelLoadSlots.splice(bestIdx, 1);
    next.start();
  } else {
    activeModelLoads = Math.max(0, activeModelLoads - 1);
  }
}

const MATERIAL_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'bumpMap',
  'alphaMap',
] as const;

function canonicalModelCacheKey(key: string): string {
  return key
    .replace('/catalog-assets/lod/medium/', '/catalog-assets/')
    .replace('/catalog-assets/lod/low/', '/catalog-assets/');
}

function closeTextureImage(texture: THREE.Texture) {
  const img = texture.image as { close?: () => void } | undefined;
  if (img && typeof img.close === 'function') {
    try {
      img.close();
    } catch {
      // ignore
    }
  }
}

function disposeMaterialWithTextures(mat: THREE.Material) {
  const anyMat = mat as unknown as Record<string, unknown>;
  for (const key of MATERIAL_TEXTURE_KEYS) {
    const tex = anyMat[key];
    if (tex instanceof THREE.Texture) {
      const sharedKey = tex.userData?.__sharedTextureKey as string | undefined;
      if (sharedKey && sharedTextureCache.get(sharedKey)?.texture === tex) {
        continue;
      }
      closeTextureImage(tex);
      tex.dispose();
    }
  }
  mat.dispose();
}

/**
 * Reduz texturas gigantes (2K/4K, muito comuns em GLBs gerados por IA) para no máximo 512px,
 * economizando até 75-90% de RAM/VRAM sem perda visual perceptível na mesa 3D.
 */
function downscaleOversizedTextures(root: THREE.Object3D, maxDim = MAX_MODEL_TEXTURE_DIM) {
  if (typeof document === 'undefined') return;
  const processed = new Set<THREE.Texture>();

  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      const anyMat = mat as unknown as Record<string, unknown>;
      for (const key of MATERIAL_TEXTURE_KEYS) {
        const tex = anyMat[key];
        if (!(tex instanceof THREE.Texture) || processed.has(tex)) continue;
        processed.add(tex);

        const img = tex.image as
          | (CanvasImageSource & { width?: number; height?: number; close?: () => void })
          | undefined;
        const w = img?.width || 0;
        const h = img?.height || 0;
        if (!img || w <= maxDim && h <= maxDim) continue;

        try {
          const scale = maxDim / Math.max(w, h);
          const targetW = Math.max(64, Math.round(w * scale));
          const targetH = Math.max(64, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(img, 0, 0, targetW, targetH);
          if (typeof img.close === 'function') {
            img.close();
          }
          tex.image = canvas;
          tex.needsUpdate = true;
        } catch {
          // keep original if canvas draw fails
        }
      }
    }
  });
}

let texHashCanvas: HTMLCanvasElement | null = null;
let texHashCtx: CanvasRenderingContext2D | null = null;

function computeTextureFingerprint(texture: THREE.Texture, prepared: boolean): string | null {
  // The build already hashed the original pixels. Avoid a synchronous
  // GPU readback and millions of JS operations for each furniture texture.
  if (prepared && /^atlas-[a-f0-9]{24}$/.test(texture.name)) {
    return [texture.name, texture.colorSpace, texture.flipY, texture.wrapS, texture.wrapT,
      texture.minFilter, texture.magFilter, texture.channel, texture.rotation,
      texture.repeat.x, texture.repeat.y, texture.offset.x, texture.offset.y].join(':');
  }
  if (typeof document === 'undefined') return null;
  const img = texture.image as
    | (CanvasImageSource & { width?: number; height?: number })
    | undefined;
  const w = img?.width || 0;
  const h = img?.height || 0;
  if (!img || w <= 0 || h <= 0) return null;

  try {
    if (!texHashCanvas) {
      texHashCanvas = document.createElement('canvas');
      texHashCtx = texHashCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!texHashCanvas || !texHashCtx) return null;
    if (texHashCanvas.width !== w) texHashCanvas.width = w;
    if (texHashCanvas.height !== h) texHashCanvas.height = h;
    texHashCtx.clearRect(0, 0, w, h);
    texHashCtx.drawImage(img, 0, 0, w, h);
    const data = texHashCtx.getImageData(0, 0, w, h).data;
    let h1 = 0x811c9dc5;
    let h2 = 5381;
    for (let i = 0; i < data.length; i += 1) {
      const b = data[i];
      h1 ^= b;
      h1 = Math.imul(h1, 0x01000193);
      h2 = ((h2 << 5) + h2 + b) | 0;
    }
    return [
      'tex',
      w,
      h,
      texture.colorSpace,
      texture.flipY ? 1 : 0,
      texture.wrapS,
      texture.wrapT,
      texture.magFilter,
      texture.minFilter,
      Number(texture.repeat.x.toFixed(4)),
      Number(texture.repeat.y.toFixed(4)),
      Number(texture.offset.x.toFixed(4)),
      Number(texture.offset.y.toFixed(4)),
      (h1 >>> 0).toString(36),
      (h2 >>> 0).toString(36),
    ].join(':');
  } catch {
    return null;
  }
}

function isCanonicalKeyReferenced(canonicalKey: string): boolean {
  if (activeSceneCanonicalKeys.has(canonicalKey)) return true;
  for (const cachedKey of parsedModelCache.keys()) {
    if (canonicalModelCacheKey(cachedKey) === canonicalKey) return true;
  }
  return false;
}

function evictUnreferencedSharedTextures(): void {
  for (const [texKey, entry] of sharedTextureCache.entries()) {
    let stillInUse = false;
    for (const ck of entry.canonicalAssetKeys) {
      if (isCanonicalKeyReferenced(ck) || isProtectedCoreKey(ck)) {
        stillInUse = true;
        break;
      }
    }
    if (!stillInUse) {
      closeTextureImage(entry.texture);
      entry.texture.dispose();
      sharedTextureCache.delete(texKey);
    }
  }
}

/**
 * Reutiliza a mesma instancia de THREE.Texture entre LODs e entre modelos
 * diferentes que carregam o mesmo atlas/textura (arvores, paredes, props, armas),
 * evitando uploads repetidos na GPU.
 */
function shareTexturesAcrossModelLods(root: THREE.Object3D, cacheKey: string, prepared: boolean) {
  const canonicalAssetKey = canonicalModelCacheKey(cacheKey);
  const textureOrdinals = new Map<THREE.Texture, number>();
  const bindings: Array<{
    material: Record<string, unknown>;
    slot: (typeof MATERIAL_TEXTURE_KEYS)[number];
    texture: THREE.Texture;
  }> = [];

  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (!material) continue;
      const anyMaterial = material as unknown as Record<string, unknown>;
      for (const slot of MATERIAL_TEXTURE_KEYS) {
        const texture = anyMaterial[slot];
        if (!(texture instanceof THREE.Texture)) continue;
        if (!textureOrdinals.has(texture)) {
          textureOrdinals.set(texture, textureOrdinals.size);
        }
        bindings.push({ material: anyMaterial, slot, texture });
      }
    }
  });

  const replacements = new Map<THREE.Texture, THREE.Texture>();
  for (const [texture, ordinal] of textureOrdinals) {
    const fingerprint = computeTextureFingerprint(texture, prepared);
    const sharedKey = fingerprint || `${canonicalAssetKey}::texture:${ordinal}`;
    const existing = sharedTextureCache.get(sharedKey);
    if (existing) {
      existing.canonicalAssetKeys.add(canonicalAssetKey);
      if (texture !== existing.texture) replacements.set(texture, existing.texture);
    } else {
      texture.userData.__sharedTextureKey = sharedKey;
      sharedTextureCache.set(sharedKey, {
        texture,
        canonicalAssetKeys: new Set([canonicalAssetKey]),
      });
    }
  }

  for (const binding of bindings) {
    const replacement = replacements.get(binding.texture);
    if (replacement) binding.material[binding.slot] = replacement;
  }

  // As referencias dos materiais ja foram trocadas; libera imediatamente as
  // imagens duplicadas decodificadas em excesso na memoria.
  for (const duplicate of replacements.keys()) {
    closeTextureImage(duplicate);
    duplicate.dispose();
  }
}
const objLoader = new OBJLoader();
const gltfLoader = new GLTFLoader().register(worldTextures);
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

function collectMiniCacheKeys(
  placedMiniatures?: Record<
    string,
    {
      assetId?: string;
      remoteUrl?: string;
      modularEquipment?: {
        race?: string;
        torso?: string;
        arms?: string;
        legs?: string;
        boots?: string;
        hair?: string;
        beard?: boolean;
        rightHandWeapon?: string;
        leftHandWeapon?: string;
      } | null;
    }
  >
): { keys: Set<string>; canonicalKeys: Set<string> } {
  const keys = new Set<string>();
  const canonicalKeys = new Set<string>();
  const addUrl = (url: string) => {
    keys.add(url);
    canonicalKeys.add(canonicalModelCacheKey(url));
  };

  if (placedMiniatures) {
    for (const mini of Object.values(placedMiniatures)) {
      if (mini.assetId) {
        keys.add(mini.assetId);
        keys.add(`cat:${mini.assetId}`);
        if (mini.assetId.startsWith('cat:')) {
          keys.add(mini.assetId.replace('cat:', ''));
        }
        canonicalKeys.add(canonicalModelCacheKey(mini.assetId.replace(/^cat:/, '')));
      }
      if (mini.remoteUrl) {
        addUrl(mini.remoteUrl);
      }
      const sig = `${mini.assetId || ''} ${mini.remoteUrl || ''}`;
      if (sig.includes('dragon.glb') || sig.includes('q-monster-dragon')) {
        addUrl('/models/quaternius/monsters/bat.glb');
      }
      if (sig.includes('wall_plaster_door.glb') || sig.includes('q-home-wall-door')) {
        addUrl('/models/quaternius/village/door_round.glb');
      }
      const eq = mini.modularEquipment;
      if (eq) {
        const race = eq.race || '';
        const gender = race.endsWith('_female') ? 'female' : 'male';
        if (race) addUrl(`/models/quaternius/characters/${race}.glb`);
        if (eq.torso === 'ranger' || eq.arms === 'ranger' || eq.legs === 'ranger' || eq.boots === 'ranger') {
          addUrl(`/models/quaternius/outfits/${gender}_ranger.glb`);
        }
        if (eq.torso === 'peasant' || eq.arms === 'peasant' || eq.legs === 'peasant' || eq.boots === 'peasant') {
          addUrl(`/models/quaternius/outfits/${gender}_peasant.glb`);
        }
        if (eq.hair && eq.hair !== 'none') {
          addUrl(`/models/quaternius/hair/${eq.hair}.glb`);
        }
        if (eq.beard) {
          addUrl('/models/quaternius/hair/hair_beard.glb');
        }
        if (eq.rightHandWeapon && eq.rightHandWeapon !== 'none') {
          addUrl(`/models/quaternius/weapons/${eq.rightHandWeapon}.glb`);
        }
        if (eq.leftHandWeapon && eq.leftHandWeapon !== 'none') {
          addUrl(`/models/quaternius/weapons/${eq.leftHandWeapon}.glb`);
        }
      }
    }
  }
  return { keys, canonicalKeys };
}

function isProtectedCoreKey(k: string): boolean {
  return k.includes('/models/quaternius/animations/');
}

function isCacheKeyProtected(key: string): boolean {
  return (
    activeSceneAssetKeys.has(key) ||
    activeSceneCanonicalKeys.has(canonicalModelCacheKey(key)) ||
    isProtectedCoreKey(key)
  );
}

/**
 * Informa ao cache quais modelos estão visíveis no cenário atual para nunca serem
 * descartados por LRU enquanto ainda estão renderizados no tabuleiro.
 */
export function setActiveSceneModelKeys(
  placedMiniatures?: Parameters<typeof collectMiniCacheKeys>[0]
): void {
  const { keys, canonicalKeys } = collectMiniCacheKeys(placedMiniatures);
  activeSceneAssetKeys = keys;
  activeSceneCanonicalKeys = canonicalKeys;
}

/**
 * Limpa do cache em memória (RAM/VRAM) todos os modelos 3D e buffers que NÃO estão
 * atualmente visíveis no cenário atual, liberando imediatamente cenários antigos.
 */
export function clearUnusedModelCache(
  placedMiniatures?: Parameters<typeof collectMiniCacheKeys>[0]
): {
  clearedModels: number;
  clearedBuffers: number;
} {
  if (placedMiniatures) {
    setActiveSceneModelKeys(placedMiniatures);
  }

  let clearedModels = 0;
  for (const [key, obj] of parsedModelCache.entries()) {
    if (!isCacheKeyProtected(key)) {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.geometry?.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((m) => disposeMaterialWithTextures(m));
          } else if (mesh.material) {
            disposeMaterialWithTextures(mesh.material);
          }
        }
      });
      parsedModelCache.delete(key);
      clearedModels++;
    }
  }

  let clearedBuffers = 0;
  for (const key of Array.from(rawAssetCache.keys())) {
    if (!isCacheKeyProtected(key)) {
      rawAssetCache.delete(key);
      clearedBuffers++;
    }
  }

  evictUnreferencedSharedTextures();

  return { clearedModels, clearedBuffers };
}

export function createFinishMaterial(
  finish: MiniFinish,
  colorHex: string,
  resinBump?: THREE.Texture,
  stoneMap?: THREE.Texture,
  stoneBump?: THREE.Texture
): THREE.MeshStandardMaterial {
  const tint = new THREE.Color(colorHex || '#a8a29e');
  switch (finish) {
    case 'bronze':
      return new THREE.MeshStandardMaterial({
        color: tint.clone().lerp(new THREE.Color('#c28b4e'), 0.65),
        metalness: 0.85,
        roughness: 0.28,
        bumpMap: resinBump || null,
        bumpScale: 0.004,
      });
    case 'gold':
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color('#e5b94c'),
        metalness: 0.92,
        roughness: 0.2,
      });
    case 'stone':
      // Neutral honed gray chess-piece stone (Staunton granite/marble feel; team color remains on the pedestal rim)
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#a4a9b1'),
        map: stoneMap || null,
        metalness: 0.05,
        roughness: 0.56,
        clearcoat: 0.14,
        clearcoatRoughness: 0.52,
        bumpMap: stoneBump || resinBump || null,
        bumpScale: 0.006,
      });
    case 'arcane':
      return new THREE.MeshStandardMaterial({
        color: tint.clone().lerp(new THREE.Color('#1d2738'), 0.45),
        emissive: tint,
        emissiveIntensity: 0.24,
        metalness: 0.4,
        roughness: 0.35,
      });
    case 'resin':
    default:
      return new THREE.MeshStandardMaterial({
        color: tint.clone().lerp(new THREE.Color('#b6b2ac'), 0.45),
        metalness: 0.08,
        roughness: 0.44,
        bumpMap: resinBump || null,
        bumpScale: 0.005,
      });
  }
}

function resolveAssetEndpoint(assetId?: string, remoteUrl?: string): string {
  if (remoteUrl) {
    if (remoteUrl.startsWith('/models/')) {
      return remoteUrl;
    }
    if (
      remoteUrl.startsWith('/uploads/') ||
      remoteUrl.startsWith('/api/') ||
      remoteUrl.startsWith('/catalog-assets/')
    ) {
      return apiUrl(withCatalogVersion(remoteUrl));
    }
    if (/^https?:\/\//i.test(remoteUrl)) {
      return apiUrl(`/api/assets/proxy?url=${encodeURIComponent(remoteUrl)}`);
    }
    return apiUrl(`/api/assets/${encodeURIComponent(remoteUrl)}`);
  }
  if (assetId) {
    if (assetId.startsWith('/models/')) {
      return assetId;
    }
    if (
      assetId.startsWith('/uploads/') ||
      assetId.startsWith('/api/') ||
      assetId.startsWith('/catalog-assets/')
    ) {
      return apiUrl(withCatalogVersion(assetId));
    }
    return apiUrl(`/api/assets/${encodeURIComponent(assetId)}`);
  }
  throw new Error('Asset sem identificador ou URL.');
}

const MAX_DISK_CACHE_ENTRY_BYTES = 48 * 1024 * 1024;

function resolveDiskCacheEndpoint(endpoint: string): string | null {
  if (typeof window === 'undefined' || !('caches' in window) || !endpoint) {
    return null;
  }
  try {
    const parsed = new URL(endpoint, window.location.origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const p = parsed.pathname;
    const isModelOrCatalog =
      p.startsWith('/models/') ||
      p.startsWith('/catalog-assets/') ||
      p.startsWith('/uploads/');
    const isAssetGet =
      p.startsWith('/api/assets/') &&
      !p.startsWith('/api/assets/chunk') &&
      !p.startsWith('/api/assets/from-url') &&
      !p.startsWith('/api/assets/drive-folder');
    if (!isModelOrCatalog && !isAssetGet) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function readFromDiskCache(endpoint: string): Promise<ArrayBuffer | null> {
  const cacheKey = resolveDiskCacheEndpoint(endpoint);
  if (!cacheKey) {
    return null;
  }
  try {
    const cache = await window.caches.open(MODEL_DISK_CACHE_NAME);
    const match = await cache.match(cacheKey);
    if (!match) return null;
    return await match.arrayBuffer();
  } catch {
    return null;
  }
}

async function writeToDiskCache(endpoint: string, res: Response): Promise<void> {
  const cacheKey = resolveDiskCacheEndpoint(endpoint);
  if (!cacheKey || !res.ok || res.type === 'opaque') {
    return;
  }
  const lenHeader = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(lenHeader) && lenHeader > MAX_DISK_CACHE_ENTRY_BYTES) {
    return;
  }
  try {
    const cache = await window.caches.open(MODEL_DISK_CACHE_NAME);
    await cache.put(cacheKey, res);
  } catch {
    // ignore quota / cache errors
  }
}

/**
 * Pré-aquece os bytes .glb no disco (CacheStorage) sem alocar RAM JS nem WebGL/VRAM,
 * garantindo reabertura instantânea de cenários ao se aproximar de uma porta/portal.
 */
export async function prewarmAssetBytes(
  assets: Array<{ assetId?: string; remoteUrl?: string }>
): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  let cache: Cache;
  try {
    cache = await window.caches.open(MODEL_DISK_CACHE_NAME);
  } catch {
    return;
  }
  const endpoints: string[] = [];
  const seen = new Set<string>();
  for (const item of assets) {
    try {
      const key = item.remoteUrl || item.assetId || '';
      if (key && (parsedModelCache.has(key) || rawAssetCache.has(key) || inFlightAssetFetches.has(key))) {
        continue;
      }
      const ep = resolveAssetEndpoint(item.assetId, item.remoteUrl);
      const cacheKey = worldAssetPath(ep) ?? resolveDiskCacheEndpoint(ep);
      if (cacheKey && !seen.has(cacheKey)) {
        seen.add(cacheKey);
        endpoints.push(cacheKey);
      }
    } catch {
      // ignore invalid
    }
  }
  let cursor = 0;
  const worker = async () => {
    while (cursor < endpoints.length) {
      const ep = endpoints[cursor++];
      try {
        if (ep.startsWith('/world/')) {
          await prewarmWorldModel(ep);
          continue;
        }
        const already = await cache.match(ep);
        if (already) continue;
        const res = await fetch(ep);
        if (res.ok) await writeToDiskCache(ep, res);
      } catch {
        // ignore network hiccup on background prewarm
      }
    }
  };
  await Promise.all([worker(), worker()]);
}

export async function fetchAssetBuffer(
  assetId?: string,
  remoteUrl?: string
): Promise<ArrayBuffer> {
  const cacheKey = remoteUrl || assetId || '';
  if (!cacheKey) {
    throw new Error('Asset sem identificador ou URL.');
  }

  const cached = rawAssetCache.get(cacheKey);
  if (cached) return cached.slice(0);

  const existingFlight = inFlightAssetFetches.get(cacheKey);
  if (existingFlight) {
    const buf = await existingFlight;
    return buf.slice(0);
  }

  const endpoint = resolveAssetEndpoint(assetId, remoteUrl);

  const promise = (async () => {
    const diskBuf = await readFromDiskCache(endpoint);
    if (diskBuf) {
      rawAssetCache.set(cacheKey, diskBuf);
      return diskBuf;
    }
    let res = await fetch(endpoint).catch(() => null);
    if ((!res || !res.ok) && remoteUrl && /^https:\/\/raw\.githubusercontent\.com\//i.test(remoteUrl)) {
      res = await fetch(remoteUrl);
    }
    if (!res || !res.ok) {
      throw new Error(`Erro ao baixar modelo 3D (${res ? res.status : 'rede'})`);
    }
    void writeToDiskCache(endpoint, res.clone());
    const buf = await res.arrayBuffer();
    rawAssetCache.set(cacheKey, buf);
    return buf;
  })();

  inFlightAssetFetches.set(cacheKey, promise);
  try {
    const buf = await promise;
    return buf.slice(0);
  } finally {
    inFlightAssetFetches.delete(cacheKey);
  }
}

function ensureProjectedUVs(geometry: THREE.BufferGeometry) {
  if (!geometry || geometry.attributes.uv || !geometry.attributes.position) return;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const span = box ? Math.max(0.001, box.getSize(new THREE.Vector3()).length()) : 40;
  const uvScale = 2.4 / span;
  const pos = geometry.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    uvs[i * 2] = (vx * 0.72 + vz * 0.69) * uvScale;
    uvs[i * 2 + 1] = (vy * 0.85 + vz * 0.35) * uvScale;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export async function parseRawModel(
  format: ModelFormat,
  buffer: ArrayBuffer,
  cacheKey?: string,
  resourcePath?: string
): Promise<THREE.Object3D> {
  if (cacheKey && parsedModelCache.has(cacheKey)) {
    const hit = parsedModelCache.get(cacheKey)!;
    parsedModelCache.delete(cacheKey);
    parsedModelCache.set(cacheKey, hit);
    return hit;
  }
  if (cacheKey && inFlightModelParses.has(cacheKey)) {
    return inFlightModelParses.get(cacheKey)!;
  }

  const parseTask = (async () => {
    let parsed: THREE.Object3D;

    // Auto-detecta o formato real pelos bytes iniciais caso o arquivo tenha extensão/format trocado
    let effectiveFormat: ModelFormat = format;
    if (buffer.byteLength >= 4 && ['stl', 'obj', 'glb', 'gltf'].includes(format)) {
      const headerBytes = new Uint8Array(buffer, 0, Math.min(256, buffer.byteLength));
      const isGlbMagic =
        headerBytes[0] === 0x67 &&
        headerBytes[1] === 0x6c &&
        headerBytes[2] === 0x54 &&
        headerBytes[3] === 0x46; // "glTF"
      const headerText = new TextDecoder('utf-8', { fatal: false }).decode(headerBytes).trimStart();
      const isGltfJson = headerText.startsWith('{');

      if (isGlbMagic) {
        effectiveFormat = 'glb';
      } else if (isGltfJson && (format === 'glb' || format === 'gltf')) {
        effectiveFormat = 'gltf';
      } else if (format === 'glb' || format === 'gltf') {
        const looksLikeObj = /^(#|mtllib|usemtl|o |g |v |vn |vt |f )/m.test(headerText);
        effectiveFormat = looksLikeObj ? 'obj' : 'stl';
      }
    }

    if (effectiveFormat === 'stl') {
      const geometry = stlLoader.parse(buffer);
      if (!geometry.attributes.normal) {
        geometry.computeVertexNormals();
      }
      ensureProjectedUVs(geometry);
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: 0xa4a9b1, roughness: 0.56, metalness: 0.05 })
      );
      const group = new THREE.Group();
      group.add(mesh);
      parsed = group;
    } else if (effectiveFormat === 'obj') {
      const text = new TextDecoder().decode(buffer);
      const obj = objLoader.parse(text);
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (mesh.geometry && !mesh.geometry.attributes.normal) {
            mesh.geometry.computeVertexNormals();
          }
          if (mesh.geometry) {
            ensureProjectedUVs(mesh.geometry);
          }
        }
      });
      parsed = obj;
    } else if (effectiveFormat === 'glb' || effectiveFormat === 'gltf') {
      parsed = await new Promise<THREE.Object3D>((resolve, reject) => {
        gltfLoader.parse(
          buffer,
          resourcePath || '',
          (gltf) => {
            if (gltf.animations && gltf.animations.length > 0) {
              gltf.scene.userData.animations = gltf.animations;
            }
            resolve(gltf.scene);
          },
          (err) => reject(err)
        );
      });
      downscaleOversizedTextures(parsed);
      if (cacheKey) shareTexturesAcrossModelLods(parsed, cacheKey, resourcePath === '/world/');
    } else {
      throw new Error(`Formato nao suportado: ${format}`);
    }

    if (cacheKey) {
      if (parsedModelCache.has(cacheKey)) {
        parsedModelCache.delete(cacheKey);
      }
      parsedModelCache.set(cacheKey, parsed);
      // Nunca descarta modelos ativos no cenário visível (evita texturas pretas/corrompidas);
      // mantém um limite enxuto apenas para modelos inativos de prévia/catálogo.
      const inactiveKeys: string[] = [];
      for (const k of parsedModelCache.keys()) {
        if (k !== cacheKey && !isCacheKeyProtected(k)) {
          inactiveKeys.push(k);
        }
      }
      let excess = inactiveKeys.length - MAX_INACTIVE_MODEL_CACHE;
      let evIdx = 0;
      while (excess > 0 && evIdx < inactiveKeys.length) {
        const oldestKey = inactiveKeys[evIdx++];
        const oldestObj = parsedModelCache.get(oldestKey);
        if (oldestObj) {
          oldestObj.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.geometry?.dispose();
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              mats.forEach((m) => m && disposeMaterialWithTextures(m));
            }
          });
        }
        parsedModelCache.delete(oldestKey);
        excess -= 1;
      }
      if (evIdx > 0) {
        evictUnreferencedSharedTextures();
      }
      // Libera o ArrayBuffer bruto da RAM assim que o modelo 3D já está em cache
      rawAssetCache.delete(cacheKey);
    }
    return parsed;
  })();

  if (cacheKey) {
    inFlightModelParses.set(cacheKey, parseTask);
  }
  try {
    return await parseTask;
  } finally {
    if (cacheKey) {
      inFlightModelParses.delete(cacheKey);
    }
  }
}

/**
 * Baixa e faz parse de um asset 3D com deduplicação total por cacheKey:
 * se 6 casas usam o mesmo GLB de 76 MB, faz apenas 1 download e 1 parse,
 * reduz texturas >1024px e libera o ArrayBuffer bruto da RAM imediatamente.
 */
export async function loadAndParseAsset(
  format: ModelFormat,
  assetId?: string,
  remoteUrl?: string,
  priority: boolean | number = false
): Promise<THREE.Object3D> {
  const cacheKey = remoteUrl || assetId || '';
  if (!cacheKey) {
    throw new Error('Asset sem identificador ou URL.');
  }

  const numericPriority =
    typeof priority === 'number' ? priority : priority ? 0 : 2;

  const cached = parsedModelCache.get(cacheKey);
  if (cached) {
    parsedModelCache.delete(cacheKey);
    parsedModelCache.set(cacheKey, cached);
    return cached;
  }

  const existingLoad = inFlightModelLoads.get(cacheKey);
  if (existingLoad) {
    const pending = pendingModelLoadSlots.find(item => item.key === cacheKey);
    if (pending && numericPriority < pending.priority) pending.priority = numericPriority;
    return existingLoad;
  }

  const task = (async () => {
    await acquireModelLoadSlot(cacheKey, numericPriority);
    try {
      // Re-check after waiting: another request may have completed this asset
      // while this call was queued behind two larger models.
      const cachedAfterWait = parsedModelCache.get(cacheKey);
      if (cachedAfterWait) return cachedAfterWait;

      const endpoint = resolveAssetEndpoint(assetId, remoteUrl);
      const prepared = worldAssetPath(endpoint);
      if (prepared) {
        try {
          const response = await fetch(prepared);
          if (!response.ok) throw new Error(prepared);
          return await parseRawModel('gltf', await response.arrayBuffer(), cacheKey, '/world/');
        } catch (error) {
          console.warn('Usando o modelo original de', endpoint, error);
        }
      }
      const buf = await fetchAssetBuffer(assetId, remoteUrl);
      const slashIdx = endpoint.lastIndexOf('/');
      const resourcePath = slashIdx >= 0 ? endpoint.slice(0, slashIdx + 1) : '';
      return await parseRawModel(format, buf, cacheKey, resourcePath);
    } finally {
      // parseRawModel removes the raw ArrayBuffer from its cache before this
      // slot is handed to the next model. Delete again so failed/corrupt parses
      // cannot retain their download in RAM indefinitely.
      rawAssetCache.delete(cacheKey);
      releaseModelLoadSlot();
    }
  })();

  inFlightModelLoads.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightModelLoads.delete(cacheKey);
  }
}

/**
 * Normalizes any imported STL, OBJ, or GLB/GLTF mesh into TaleSpire-style tabletop scale:
 * - Fixes Z-up 3D printer coordinates when fixZUp=true
 * - Poses rigged character GLBs in an Idle stance if available
 * - Centers X/Z on (0,0) and places min.y flush at y=0 (or above RPG base pedestal)
 * - Auto-scales millimeter/meter/inch models cleanly into the target RPG grid footprint
 */
export interface MiniAnimationControl {
  mixer: THREE.AnimationMixer;
  hasWalkClip: boolean;
  hasRunClip: boolean;
  hasTalkClip: boolean;
  hasAlertClip: boolean;
  hasAttackClip: boolean;
  hasHitClip: boolean;
  hasDeathClip: boolean;
  hasLyingClip?: boolean;
  hasJumpClip?: boolean;
  isStandingUp?: () => boolean;
  isSittingDown?: () => boolean;
  getSitEnterProgress?: () => number;
  getSitExitProgress?: () => number;
  isDancing?: () => boolean;
  isIdle?: () => boolean;
  isWalking: boolean;
  isTalking: boolean;
  setWalking: (walking: boolean) => void;
  /** Com andar ativo, troca para o clip de corrida (se houver). */
  setRunning: (running: boolean) => void;
  /** Casas/s reais: ajusta a velocidade do clip para os pes nao escorregarem. */
  setLocomotionSpeed: (cellsPerSec: number) => void;
  /** Postura de combate/alerta enquanto parado (se houver clip). */
  setAlert: (alert: boolean) => void;
  /** Toca um clip de ataque aleatorio uma vez. Devolve false se nao ha clip. */
  playAttack: () => boolean;
  /** Toca o clip de dano uma vez. */
  playHit: () => boolean;
  /** Cai e fica no chao (clip de morte); false levanta de novo. */
  setDead: (dead: boolean) => void;
  /** Usa o clip de conversa do GLB (se houver) enquanto parado. */
  setTalking: (talking: boolean) => void;
  /** Postura sentada (cadeira, banco ou chao). */
  setSitting?: (sitting: boolean) => void;
  /** Postura deitada com transicao fluida (LayToIdle reverso para deitar, normal para levantar). */
  setLying?: (lying: boolean) => void;
  setBedProgress?: (progress: number) => void;
  /** Postura agachada (furtiva, parado ou andando). */
  setCrouching?: (crouching: boolean) => void;
  /** Estado no ar durante pulo (toca Jump_Start -> Jump_Loop e ao cair toca Jump_Land). */
  setAirborne?: (airborne: boolean) => void;
  /** Toca animacao de pegar item no chao/mesa uma vez. */
  playPickup?: () => boolean;
  /** Toca animacao de beber pocao / consumir item uma vez. */
  playConsume?: () => boolean;
  /** Toca emote ou acao pontual (rolar, dancar, interagir). */
  playEmote?: (kind: 'roll' | 'dance' | 'interact') => boolean;
  /** Ações de sobrevivência e coleta, com clipe nativo do modelo quando existe. */
  playActivity?: (kind: 'fishCast' | 'fishReel' | 'hunt' | 'skin' | 'mine' | 'forage' | 'craft' | 'persuade') => boolean;
  /** Jeito de andar: 0 = masculino (quadril travado), 1 = feminino (mais rebolado). */
  setGaitStyle?: (femininity: number) => void;
  /** Velocidade de giro do corpo (rad/s, + = esquerda): passinhos ao virar parado, olhar na curva. */
  setTurnRate?: (radPerSec: number) => void;
  /** Camada procedural (olhar na curva + inclinação de corrida) aplicada após o mixer. */
  applyProceduralLayer?: (dt: number) => void;
  /** Avança o mixer respeitando o hitstop dos golpes. */
  stepMixer?: (dt: number) => void;
}

export function normalizeAndDimensionModel(
  rawObject: THREE.Object3D,
  options: {
    footprint: FootprintSize;
    scaleMultiplier: number;
    fixZUp: boolean;
    modelRotX?: number;
    modelRotY?: number;
    modelRotZ?: number;
    showBase: boolean;
    finish: MiniFinish;
    color: string;
    isPropOnly?: boolean;
    enableWalkAnimation?: boolean;
    /** Cria um esqueleto humanoide automatico (pernas/bracos andando) para modelos sem animacao. */
    autoRig?: boolean;
    /** Pontos de juntas mapeados manualmente pelo usuario (estilo Mixamo/Meshy). */
    rigConfig?: RigConfig | null;
    /** Nome exato do clip de caminhada (substitui o matching por regex). */
    walkClipName?: string;
    /** Nome exato do clip de corrida (substitui o matching por regex). */
    runClipName?: string;
    /** Elevação vertical para props fixados no alto da parede (ex.: estandartes). */
    wallMountOffsetY?: number;
    resinBump?: THREE.Texture;
    stoneMap?: THREE.Texture;
    stoneBump?: THREE.Texture;
  }
): { normalizedRoot: THREE.Group; info: ModelDimensionsInfo } {
  const wrapper = new THREE.Group();
  const inner = rawObject.userData?.__alreadyCloned ? rawObject : cloneSkinnedObject(rawObject);

  // Se o GLB tem animacoes de esqueleto (Meshy, Mixamo, KayKit...), monta um mixer com
  // idle, andar, correr, alerta, conversa, ataque, dano e morte, achando os clipes pelo nome.
  const clips = rawObject.userData?.animations as THREE.AnimationClip[] | undefined;
  let animControl: MiniAnimationControl | undefined;
  if (clips && clips.length > 0) {
    const used = new Set<THREE.AnimationClip>();
    const pick = (...patterns: RegExp[]): THREE.AnimationClip | null => {
      for (const re of patterns) {
        const found = clips.find((c) => !used.has(c) && re.test(c.name));
        if (found) {
          used.add(found);
          return found;
        }
      }
      return null;
    };
    const pickAll = (re: RegExp): THREE.AnimationClip[] => {
      const found = clips.filter((c) => !used.has(c) && re.test(c.name));
      found.forEach((c) => used.add(c));
      return found;
    };

    // Ordem importa: o que e especifico sai antes do que e generico.
    const deathClip = pick(/death|die|dead|dying|collapse|knock.?down|morre|morte|morto|cair|queda/i);
    const hitClip = pick(/hit.?react|get.?hit|take.?hit|hurt|damage|flinch|stagger|impact|dano|atingid/i);
    const sitClip = pick(/^sit_idle$/i, /sitting.?idle|sit.?loop|sentar|sentado/i);
    const sitTalkClip = pick(/^sit_talk$/i, /sitting.?talk/i);
    const sitEnterClip = pick(/^sit_enter$/i, /sitting.?enter/i);
    const sitExitClip = pick(/^sit_exit$/i, /sitting.?exit/i);
    const directLieDownClip = pick(/^lay_down$/i, /idle.?to.?lay/i);
    const bedClip = pick(/^bed_rest$/i);
    const layToIdleClip = pick(/^lay_to_idle$/i, /lay.?to.?idle/i);
    const crouchWalkClip = pick(/^crouch_walk$/i, /crouch.?fwd|crouch.?walk/i);
    const crouchIdleClip = pick(/^crouch_idle$/i, /crouch.?idle|agach/i);
    const pickupClip = pick(/^pickup_item$/i, /pickup|pick_?up|pegar/i);
    const consumeSeatedClip = pick(/^consume_seated$/i);
    const consumeClip = pick(/^consume_potion$/i, /consume|drink|beber/i);
    const interactClip = pick(/^interact_action$/i, /^interact$/i);
    const fishCastClip = pick(/^fish_cast$/i, /fish.*(cast|throw)|cast.*(line|rod)|pesca.*lan[cç]/i);
    const fishReelClip = pick(/^fish_reel$/i, /fish.*(reel|pull)|reel.*fish|pull.*line/i);
    const skinClip = pick(/^skin_animal$/i, /skin|harvest|carve|butcher/i);
    const mineClip = pick(/^mine_action$/i, /^(mine|mining)(?:$|[_ .-])|pickaxe|chop.*rock/i);
    const forageClip = pick(/^forage_action$/i, /forage|gather|collect.*fruit/i);
    const craftClip = pick(/^craft_action$/i, /craft|smith|hammer|forge/i);
    const persuadeClip = pick(/^persuade_action$/i, /persuad|convince|social.*gesture/i);
    const rollClip = pick(/^roll_action$/i, /^roll$/i);
    const jumpStartClip = pick(/^jump_start$/i, /jump.?start/i);
    const jumpLoopClip = pick(/^jump_loop$/i, /jump.?loop/i);
    const jumpLandClip = pick(/^jump_land$/i, /jump.?land/i);
    const danceClip = pick(/^dance_emote$/i, /dance/i);
    const blockClip = pick(/^block_guard$/i, /sword.?block/i);
    const attackClips = pickAll(/attack|slash|strike|punch|kick|swing|combo|stab|shoot|cast|atac|golpe|soco|chute/i);
    const talkClip = pick(/talk|convers|chat|speak|discuss|explain|gestur|fal(a|ar)/i);
    const alertClip = pick(/alert|combat.?idle|battle.?idle|fight.?idle|fighting|stance|guard|ready|alerta|guarda/i);
    const pickByName = (name: string): THREE.AnimationClip | null => {
      const found = clips.find((c) => !used.has(c) && c.name === name);
      if (found) used.add(found);
      return found ?? null;
    };
    const sprintClip = pick(/^sprint$/i, /sprint/i);
    // Monstros voadores ficam em voo contínuo: o clipe de bater asas serve tanto
    // como idle quanto como locomoção, evitando o passo procedural humanoide.
    const flightClip = clips.find((c) => /fly|flight|flying/i.test(c.name)) || null;
    const runClip = options.runClipName
      ? pickByName(options.runClipName)
      : pick(/^running/i, /run|jog|corr(er|e|endo)/i);
    const walkClip = options.walkClipName
      ? pickByName(options.walkClipName)
      : pick(/^walking_a$/i) ||
        pick(/walk|andando|caminh/i) ||
        pick(/stride|march|move/i) ||
        pick(/fly|flight|flying/i);
    const idleClip =
      pick(/^idle$/i) ||
      pick(/^idle/i) ||
      pick(/idle|breath|stand|respir|parado/i) ||
      flightClip ||
      clips.find((c) => !used.has(c)) ||
      clips[0];

    if (idleClip || walkClip) {
      const mixer = new THREE.AnimationMixer(inner);
      const actionOf = (clip: THREE.AnimationClip | null) => (clip ? mixer.clipAction(clip) : null);
      const idleAction = actionOf(idleClip);
      const walkAction = actionOf(walkClip);
      const runAction = actionOf(runClip);
      const sprintAction = actionOf(sprintClip);
      const alertAction = actionOf(alertClip);
      const blockAction = actionOf(blockClip);
      const talkAction = actionOf(talkClip);
      const hitAction = actionOf(hitClip);
      const deathAction = actionOf(deathClip);
      const sitAction = actionOf(sitClip);
      const sitTalkAction = actionOf(sitTalkClip);
      const sitEnterAction = actionOf(sitEnterClip);
      const sitExitAction = actionOf(sitExitClip);
      const bedAction = actionOf(bedClip);
      // Prefere o clipe original IdleToLay se a versão do catálogo o trouxer.
      // A edição Standard instalada tem apenas LayToIdle, então o fallback é
      // uma cópia reversa independente do clipe de levantar.
      const reverseLieDown = !directLieDownClip && Boolean(layToIdleClip);
      const lieClip = directLieDownClip || (layToIdleClip ? layToIdleClip.clone() : null);
      if (lieClip) lieClip.name = reverseLieDown ? 'Lay_Down_Reverse' : 'Lay_Down';
      const lieDownAction = lieClip ? mixer.clipAction(lieClip) : null;
      const standUpAction = layToIdleClip ? mixer.clipAction(layToIdleClip) : null;
      const crouchIdleAction = actionOf(crouchIdleClip);
      const crouchWalkAction = actionOf(crouchWalkClip);
      const pickupAction = actionOf(pickupClip);
      const consumeSeatedAction = actionOf(consumeSeatedClip);
      const consumeAction = actionOf(consumeClip);
      const interactAction = actionOf(interactClip);
      const fishCastAction = actionOf(fishCastClip);
      const fishReelAction = actionOf(fishReelClip);
      const skinAction = actionOf(skinClip);
      const mineAction = actionOf(mineClip);
      const forageAction = actionOf(forageClip);
      const craftAction = actionOf(craftClip);
      const persuadeAction = actionOf(persuadeClip);
      const rollAction = actionOf(rollClip);
      const jumpStartAction = actionOf(jumpStartClip);
      const jumpLoopAction = actionOf(jumpLoopClip);
      const jumpLandAction = actionOf(jumpLandClip);
      const danceAction = actionOf(danceClip);
      const attackActions = attackClips.map((c) => mixer.clipAction(c));

      for (const a of [
        hitAction,
        deathAction,
        sitEnterAction,
        sitExitAction,
        bedAction,
        lieDownAction,
        standUpAction,
        pickupAction,
        consumeAction,
        interactAction,
        fishCastAction,
        fishReelAction,
        skinAction,
        mineAction,
        forageAction,
        craftAction,
        persuadeAction,
        rollAction,
        jumpStartAction,
        jumpLandAction,
        ...attackActions,
      ]) {
        if (!a) continue;
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      if (consumeSeatedAction) {
        consumeSeatedAction.setLoop(THREE.LoopOnce, 1);
        consumeSeatedAction.clampWhenFinished = false;
      }
      if (danceAction) {
        danceAction.setLoop(THREE.LoopRepeat, 3);
        danceAction.clampWhenFinished = false;
      }

      if (idleAction) {
        idleAction.play();
        mixer.update(0.25);
      } else if (walkAction) {
        walkAction.play();
        mixer.update(0.05);
        walkAction.stop();
      }

      if (options.isPropOnly || options.enableWalkAnimation === false) {
        mixer.stopAllAction();
      } else {
        let walkingState = false;
        let runningState = false;
        let sprintingState = false;
        let alertState = false;
        let talkingState = false;
        let sittingState = false;
        let lyingState = false;
        let crouchingState = false;
        let airborneState = false;
        let deadState = false;
        let oneShot: THREE.AnimationAction | null = null;
        let currentAction: THREE.AnimationAction | null = idleAction;
        let comboIndex = 0;
        let lastAttackAt = 0;
        let hitstopTimer = 0;
        let turnRateSmooth = 0;
        let targetTurnRate = 0;
        let lean = 0;

        // Ossos para olhar na curva e inclinação de corrida (só no rig Quaternius, cujos clipes animam esses ossos a cada frame)
        let headBone: THREE.Bone | null = null;
        let neckBone: THREE.Bone | null = null;
        let spineBone: THREE.Bone | null = null;
        if (rawObject.userData?.__isQuaterniusModular) {
          inner.traverse((obj) => {
            if (!(obj as THREE.Bone).isBone) return;
            const n = obj.name.toLowerCase();
            const bone = obj as THREE.Bone;
            if (!headBone && n === 'head') headBone = bone;
            if (!neckBone && n === 'neck_01') neckBone = bone;
            if (!spineBone && n === 'spine_02') spineBone = bone;
          });
        }
        // O mixer não reescreve trilhas constantes. Remova a camada do
        // quadro anterior antes de aplicar outra inclinação ou rotação.
        const procBones: { bone: THREE.Bone; pose: THREE.Quaternion }[] = [];
        for (const bone of [spineBone, neckBone, headBone]) {
          if (bone) procBones.push({ bone, pose: new THREE.Quaternion() });
        }
        let hasProceduralPose = false;
        const procQ = new THREE.Quaternion();
        const procEuler = new THREE.Euler(0, 0, 0, 'YXZ');
        let walkScale = 1;
        let runScale = 1;
        let sprintScale = 1;
        const speedOf = (a: THREE.AnimationAction | null) =>
          a && a === rollAction ? a.getClip().duration / ROLL_SECONDS :
          a === walkAction || a === crouchWalkAction
            ? 1.25 * walkScale
            : a === sprintAction
              ? sprintScale
              : a === runAction
                ? 1.05 * runScale
                : a === lieDownAction
                  ? reverseLieDown
                    ? -1.15
                    : 1.15
                  : a === standUpAction
                    ? 1.05
                    : a === sitEnterAction || a === sitExitAction
                      ? 1.2
                      : a === jumpStartAction
                        ? 1.35
                        : a === jumpLandAction
                          ? 1.95
                          : a === danceAction
                            ? 0.78
                            : 1;
        const resolveAction = (): THREE.AnimationAction | null => {
          if (deadState && deathAction) return deathAction;
          if (lyingState && bedAction) return bedAction;
          if (lyingState && lieDownAction) return lieDownAction;
          if (oneShot) return oneShot;
          if (airborneState && (jumpLoopAction || jumpStartAction)) {
            return jumpLoopAction || jumpStartAction;
          }
          if (sittingState && sitAction) {
            if (talkingState && sitTalkAction) return sitTalkAction;
            return sitAction;
          }
          if (walkingState) {
            if (crouchingState && crouchWalkAction) return crouchWalkAction;
            if (sprintingState && sprintAction) return sprintAction;
            if (runningState && runAction) return runAction;
            if (walkAction) return walkAction;
            if (runAction) return runAction;
          }
          if (crouchingState && crouchIdleAction) return crouchIdleAction;
          if (alertState && (alertAction || blockAction)) return alertAction || blockAction;
          if (talkingState && talkAction) return talkAction;
          return idleAction;
        };
        const isLocomotion = (a: THREE.AnimationAction | null) =>
          a === walkAction || a === runAction || a === sprintAction || a === crouchWalkAction;
        // A aceleração pode passar por andar, trotar e correr antes do fim
        // de uma única transição. Preserve a mistura em vez de reiniciar cada
        // clipe com peso 1, o que dava um tranco na cabeça e nos acessórios.
        const gaitActions = new Set([idleAction, walkAction, runAction, sprintAction, crouchWalkAction]);
        const gaitFrom = new Map<THREE.AnimationAction, number>();
        let gaitElapsed = 0;
        let gaitDuration = 0;
        const transition = (duration: number) => {
          const next = resolveAction();
          if (next === currentAction) return;
          if (rawObject.userData.__isQuaterniusModular && currentAction && next &&
              gaitActions.has(currentAction) && gaitActions.has(next)) {
            gaitFrom.clear();
            for (const action of gaitActions) {
              if (action?.isRunning()) gaitFrom.set(action, action.getEffectiveWeight());
            }
            if (!gaitFrom.has(next)) {
              next.reset().setEffectiveWeight(0).play();
              if (isLocomotion(currentAction) && isLocomotion(next)) {
                next.time = currentAction.time / currentAction.getClip().duration * next.getClip().duration;
              }
              gaitFrom.set(next, 0);
            }
            next.setEffectiveTimeScale(speedOf(next));
            gaitElapsed = 0;
            gaitDuration = duration;
          } else if (next) {
            const ts = speedOf(next);
            const warp = isLocomotion(currentAction) && isLocomotion(next);
            next.reset().setEffectiveTimeScale(ts).setEffectiveWeight(1);
            if (ts < 0) next.time = next.getClip().duration;
            next.play();
            if (gaitFrom.size) {
              for (const action of gaitFrom.keys()) action.fadeOut(duration);
              gaitFrom.clear();
              next.fadeIn(duration);
            } else if (currentAction) currentAction.crossFadeTo(next, duration, warp);
          } else if (currentAction) {
            currentAction.fadeOut(duration);
          }
          currentAction = next;
        };
        mixer.addEventListener('finished', (e) => {
          const finished = (e as unknown as { action: THREE.AnimationAction }).action;
          if (finished === consumeSeatedAction) {
            consumeSeatedAction.fadeOut(0.18);
            return;
          }
          if (finished === oneShot) {
            oneShot = null;
            transition(0.2);
          }
        });
        const playOnce = (action: THREE.AnimationAction | null, fade: number) => {
          if (!action || deadState) return false;
          oneShot = action;
          if (currentAction === action) {
            action.reset().setEffectiveTimeScale(speedOf(action)).setEffectiveWeight(1).play();
          }
          transition(fade);
          return true;
        };

        animControl = {
          mixer,
          hasWalkClip: Boolean(walkAction),
          hasRunClip: Boolean(runAction),
          hasTalkClip: Boolean(talkAction),
          hasAlertClip: Boolean(alertAction),
          hasAttackClip: attackActions.length > 0,
          hasHitClip: Boolean(hitAction),
          hasDeathClip: Boolean(deathAction),
          hasLyingClip: Boolean(lieDownAction && standUpAction),
          hasJumpClip: Boolean(jumpStartAction || jumpLoopAction),
          isStandingUp: () => !!oneShot && (oneShot === standUpAction || oneShot === sitExitAction),
          isSittingDown: () => !!oneShot && oneShot === sitEnterAction,
          getSitEnterProgress: () => {
            if (!sittingState) return 0;
            if (oneShot === sitEnterAction && sitEnterAction) {
              const dur = sitEnterAction.getClip().duration || 1;
              return THREE.MathUtils.clamp(sitEnterAction.time / dur, 0, 1);
            }
            return 1;
          },
          getSitExitProgress: () => {
            if (oneShot === sitExitAction && sitExitAction) {
              const dur = sitExitAction.getClip().duration || 1;
              return THREE.MathUtils.clamp(sitExitAction.time / dur, 0, 1);
            }
            return 1;
          },
          isDancing: () => !!danceAction && oneShot === danceAction,
          isIdle: () => !!idleAction && currentAction === idleAction && !oneShot && !gaitFrom.size,
          get isWalking() {
            return walkingState;
          },
          get isTalking() {
            return talkingState;
          },
          setWalking(walking: boolean) {
            if (walking === walkingState) return;
            walkingState = walking;
            // Se comecar a andar durante emote/levantar/pouso, interrompe o oneShot para responder imediato
            if (
              walking &&
              (oneShot === danceAction ||
                oneShot === consumeAction ||
                oneShot === pickupAction ||
                oneShot === interactAction ||
                oneShot === jumpLandAction)
            ) {
              oneShot = null;
            }
            transition(walking ? 0.22 : 0.26);
          },
          setRunning(running: boolean) {
            if (running === runningState) return;
            runningState = running;
            if (!running) sprintingState = false;
            if (walkingState) transition(0.28);
          },
          setLocomotionSpeed(cellsPerSec: number) {
            if (!(cellsPerSec > 0.2)) return;
            walkScale = Math.min(1.5, Math.max(0.65, cellsPerSec / 2.2));
            runScale = Math.min(1.35, Math.max(0.75, cellsPerSec / 3.4));
            sprintScale = Math.min(1.3, Math.max(0.8, cellsPerSec / 4.5));
            // Histerese larga (4.1 para entrar, 3.4 para sair) evita tremer alternando Jog ↔ Sprint
            const nextSprint =
              runningState &&
              Boolean(sprintAction) &&
              (sprintingState ? cellsPerSec > 3.4 : cellsPerSec > 4.1);
            if (nextSprint !== sprintingState) {
              sprintingState = nextSprint;
              if (walkingState) transition(0.24);
            }
            if (currentAction === walkAction || currentAction === runAction || currentAction === sprintAction) {
              currentAction?.setEffectiveTimeScale(speedOf(currentAction));
            }
          },
          setTurnRate(radPerSec: number) {
            targetTurnRate = Math.max(-4.5, Math.min(4.5, radPerSec || 0));
          },
          stepMixer(dt: number) {
            if (hasProceduralPose) {
              for (const { bone, pose } of procBones) bone.quaternion.copy(pose);
              hasProceduralPose = false;
            }
            if (gaitFrom.size) {
              gaitElapsed += dt;
              const t = THREE.MathUtils.smoothstep(gaitElapsed, 0, gaitDuration);
              for (const [action, from] of gaitFrom) {
                action.setEffectiveWeight(THREE.MathUtils.lerp(from, action === currentAction ? 1 : 0, t));
                if (t === 1 && action !== currentAction) action.stop();
              }
              if (t === 1) gaitFrom.clear();
            }
            if (hitstopTimer > 0) {
              hitstopTimer = Math.max(0, hitstopTimer - dt);
              mixer.update(dt * 0.12);
            } else {
              mixer.update(dt);
            }
          },
          applyProceduralLayer(dt: number) {
            if (deadState) return;
            if (lyingState || sittingState) {
              turnRateSmooth = 0;
              return;
            }
            if (!spineBone) return;
            turnRateSmooth += (targetTurnRate - turnRateSmooth) * (1 - Math.exp(-9 * dt));
            const cleanTurnRate = Math.sign(turnRateSmooth) * Math.max(0, Math.abs(turnRateSmooth) - 0.12);
            const yawLook = THREE.MathUtils.clamp(cleanTurnRate * 0.14, -0.34, 0.34);
            const targetLean = (sprintAction?.isRunning() ? sprintAction.getEffectiveWeight() * 0.11 : 0)
              + (runAction?.isRunning() ? runAction.getEffectiveWeight() * 0.055 : 0);
            lean = THREE.MathUtils.damp(lean, targetLean, 14, dt);
            const bank = walkingState ? THREE.MathUtils.clamp(-cleanTurnRate * 0.045, -0.11, 0.11) : 0;
            if (lean < 0.0001 && !yawLook) return;
            for (const { bone, pose } of procBones) pose.copy(bone.quaternion);
            hasProceduralPose = true;
            procEuler.set(lean, yawLook * 0.25, bank);
            spineBone.quaternion.multiply(procQ.setFromEuler(procEuler));
            if (neckBone) {
              procEuler.set(0, yawLook * 0.38, 0);
              (neckBone as THREE.Bone).quaternion.multiply(procQ.setFromEuler(procEuler));
            }
            if (headBone) {
              procEuler.set(0, yawLook * 0.62, 0);
              (headBone as THREE.Bone).quaternion.multiply(procQ.setFromEuler(procEuler));
            }
          },
          setAlert(alert: boolean) {
            if (alert === alertState) return;
            alertState = alert;
            transition(0.25);
          },
          setTalking(talking: boolean) {
            if (talking === talkingState) return;
            talkingState = talking;
            transition(0.3);
          },
          setSitting(sitting: boolean) {
            if (sitting === sittingState) return;
            sittingState = sitting;
            if (sitting) {
              if (sitEnterAction && !deadState) {
                playOnce(sitEnterAction, 0.18);
              } else {
                oneShot = null;
                transition(0.22);
              }
            } else {
              if (sitExitAction && !walkingState && !deadState) {
                playOnce(sitExitAction, 0.16);
              } else {
                oneShot = null;
                transition(0.2);
              }
            }
          },
          setBedProgress: bedAction ? (progress: number) => {
            bedAction.paused = true;
            bedAction.time = Math.min(0.99999, progress);
          } : undefined,
          setLying(lying: boolean) {
            if (lying === lyingState) return;
            lyingState = lying;
            if (lying) {
              oneShot = null;
              transition(0.25);
            } else {
              if (!bedAction && standUpAction && !walkingState && !deadState) {
                playOnce(standUpAction, 0.18);
              } else {
                oneShot = null;
                transition(0.25);
              }
            }
          },
          setCrouching(crouching: boolean) {
            if (crouching === crouchingState) return;
            crouchingState = crouching;
            transition(0.2);
          },
          setAirborne(airborne: boolean) {
            if (airborne === airborneState) return;
            airborneState = airborne;
            if (airborne) {
              if (jumpStartAction && !deadState) {
                playOnce(jumpStartAction, 0.06);
              } else {
                oneShot = null;
                transition(0.08);
              }
            } else {
              if (oneShot === jumpStartAction) {
                oneShot = null;
              }
              if (jumpLandAction && !walkingState && !deadState) {
                playOnce(jumpLandAction, 0.08);
              } else {
                transition(0.14);
              }
            }
          },
          playPickup() {
            return playOnce(pickupAction || interactAction, 0.1);
          },
          playConsume() {
            // Se estiver sentado, toca a máscara de tronco/braço sobre Sitting_Idle_Loop
            // para beber sentado sem levantar atravessando a cadeira!
            if (sittingState && consumeSeatedAction && !deadState) {
              consumeSeatedAction.reset().setEffectiveTimeScale(0.95).setEffectiveWeight(1).fadeIn(0.14).play();
              return true;
            }
            return playOnce(consumeAction || interactAction, 0.12);
          },
          playEmote(kind: 'roll' | 'dance' | 'interact') {
            const act =
              kind === 'roll'
                ? rollAction
                : kind === 'dance'
                  ? danceAction
                  : interactAction;
            return playOnce(act, 0.12);
          },
          playActivity(kind: 'fishCast' | 'fishReel' | 'hunt' | 'skin' | 'mine' | 'forage' | 'craft' | 'persuade') {
            const act = kind === 'fishCast'
              ? fishCastAction
              : kind === 'fishReel'
                ? fishReelAction
                : kind === 'hunt'
                  ? attackActions[0] || interactAction
                  : kind === 'skin'
                    ? skinAction || pickupAction || interactAction
                    : kind === 'mine'
                      ? mineAction
                      : kind === 'forage'
                        ? forageAction || pickupAction || interactAction
                        : kind === 'craft'
                          ? craftAction || interactAction
                          : persuadeAction || talkAction || interactAction;
            return playOnce(act, 0.12);
          },
          playAttack() {
            if (attackActions.length === 0) return false;
            const now = performance.now();
            // Combo sequencial A -> B -> C -> Pesado
            if (now - lastAttackAt > 2600) comboIndex = 0;
            lastAttackAt = now;
            const action = attackActions[comboIndex % attackActions.length];
            comboIndex = (comboIndex + 1) % attackActions.length;
            hitstopTimer = 0.06;
            return playOnce(action, 0.09);
          },
          playHit() {
            // Nao interrompe um ataque em andamento.
            if (oneShot && attackActions.includes(oneShot)) return false;
            hitstopTimer = 0.055;
            return playOnce(hitAction, 0.08);
          },
          setDead(dead: boolean) {
            if (dead === deadState) return;
            deadState = dead;
            if (dead) oneShot = null;
            transition(dead ? 0.15 : 0.3);
          },
        };
      }
    }
  }

  const rotXRad =
    (((options.modelRotX || 0) * Math.PI) / 180) + (options.fixZUp ? -Math.PI / 2 : 0);
  let rotYRad = ((options.modelRotY || 0) * Math.PI) / 180;
  const rotZRad = ((options.modelRotZ || 0) * Math.PI) / 180;

  const hasManualRig = Boolean(options.rigConfig?.enabled);
  const wantRig = Boolean(options.autoRig || hasManualRig);
  // Se o modelo humanoide veio exportado de lado (+/-90°) ou de costas (180°) e o
  // usuario nao definiu rotacao manual, alinha automaticamente para frente (+Z).
  if (
    !options.isPropOnly &&
    !rawObject.userData?.__isQuaterniusModular &&
    (options.modelRotY || 0) === 0 &&
    !hasManualRig &&
    options.enableWalkAnimation !== false
  ) {
    try {
      const autoYaw = detectHumanoidForwardYaw(inner, rotXRad, rotZRad);
      if (autoYaw !== 0) {
        rotYRad += autoYaw;
      }
    } catch {
      // ignora erro de analise
    }
  }

  if (rotXRad !== 0) {
    inner.rotation.x = rotXRad;
  }
  if (rotYRad !== 0) {
    inner.rotation.y = rotYRad;
  }
  if (rotZRad !== 0) {
    inner.rotation.z = rotZRad;
  }

  // 1. Se o GLB ja tem esqueleto nativo + pesos de skinning (UniRig, AccuRIG, Mixamo, UE5)
  // mas nao trouxe clipes de animacao, anima diretamente os ossos nativos sem sobrescrever os pesos!
  if (!animControl && !options.isPropOnly && options.enableWalkAnimation !== false) {
    try {
      const invRot = new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(rotXRad, rotYRad, rotZRad, 'XYZ'))
        .invert();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(invRot);
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot);
      const nativeRigged = createNativeSkeletonAnimator(inner, up, forward);
      if (nativeRigged) animControl = nativeRigged;
    } catch (err) {
      console.warn('[NativeSkeleton] falhou ao animar esqueleto nativo:', err);
    }
  }

  // 2. Modelo estatico (sem esqueleto nativo nem clipes): aplica o auto-rig humanoide de 24 ossos.
  if (
    !animControl &&
    wantRig &&
    !options.isPropOnly &&
    options.enableWalkAnimation !== false
  ) {
    try {
      const invRot = new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(rotXRad, rotYRad, rotZRad, 'XYZ'))
        .invert();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(invRot);
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot);
      const rigged = createAutoRig(inner, up, forward, options.rigConfig ?? undefined);
      if (rigged) animControl = rigged;
    } catch (err) {
      console.warn('[autoRig] falhou, usando movimento procedural simples:', err);
    }
  }

  // Apply finish material if requested or if mesh lacks textured PBR material
  const overrideMat =
    options.finish !== 'original'
      ? createFinishMaterial(
          options.finish,
          options.color,
          options.resinBump,
          options.stoneMap,
          options.stoneBump
        )
      : null;
  if (overrideMat) {
    overrideMat.userData.__clonedMaterial = true;
    overrideMat.userData.__finishCacheKey = [
      options.finish,
      options.color,
      options.stoneMap?.uuid || '',
      options.stoneBump?.uuid || '',
      options.resinBump?.uuid || '',
    ].join(':');
  }

  // Para cenários densos com muitos objetos e corrida sem piscar:
  // - Apenas estruturas e props maiores/altos projetam sombra direcional estática no shadow map.
  // - Personagens/atores móveis recebem sombras do cenário (receiveShadow = true) e usam a
  //   sombra de contato 120 FPS sob os pés (evitando auto-sombreamento congelado/piscando ao
  //   correr e eliminando shadow passes durante a locomoção).
  // - Props miúdos (flores, arbustos, canecas, pratos, caixotes, barris, cadeiras) usam a
  //   sombra de contato instanciada em 1 draw call.
  const propShouldCastShadow = (() => {
    if (!options.isPropOnly) return false;
    const effSize = (options.footprint || 1) * (options.scaleMultiplier || 1);
    if (effSize <= 0.82) return false;
    return true;
  })();

  inner.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = propShouldCastShadow;
      mesh.receiveShadow = true;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh || !options.isPropOnly) {
        mesh.frustumCulled = false;
      }
      if (mesh.geometry && !mesh.geometry.attributes.uv) {
        ensureProjectedUVs(mesh.geometry);
      }
      if (overrideMat) {
        mesh.material = overrideMat;
      } else if (!mesh.material) {
        mesh.material = createFinishMaterial(
          'stone',
          options.color,
          options.resinBump,
          options.stoneMap,
          options.stoneBump
        );
      } else {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!m) continue;
          if (!m.transparent && m.opacity >= 0.99) {
            m.depthWrite = true;
          }
        }
      }
    }
  });

  const isQuaterniusModular = Boolean(rawObject.userData?.__isQuaterniusModular);
  // Box3.setFromObject inclui os filhos invisíveis. Use só as partes do
  // corpo para que lanças, galhadas e asas não alterem o pivô nem a altura.
  const measureBody = () => {
    inner.updateMatrixWorld(true);
    const box = new THREE.Box3();
    if (isQuaterniusModular) {
      inner.traverse(node => {
        if ((node as THREE.Mesh).isMesh && /^Base_/.test(node.name)) box.expandByObject(node);
      });
    }
    return box.isEmpty() ? box.setFromObject(inner) : box;
  };
  const rawBox = measureBody();
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const safeW = Math.max(0.0001, rawSize.x);
  const safeH = Math.max(0.0001, rawSize.y);
  const safeD = Math.max(0.0001, rawSize.z);

  // Target dimensions on RPG tabletop grid (1 tile = 1.0 unit = 25mm / 1.5m)
  const footprintUnits = options.footprint * TILE_SIZE;
  let baseScale: number;

  if (options.isPropOnly) {
    const maxHorizontalTarget = footprintUnits * 0.94;
    const targetHeight = footprintUnits * 1.15;
    const horizScale = maxHorizontalTarget / Math.max(safeW, safeD);
    const heightScale = targetHeight / safeH;
    baseScale = Math.min(horizScale * 1.18, Math.max(horizScale * 0.72, heightScale));
  } else if (isQuaterniusModular) {
    // Personagens modulares Quaternius tem altura padrao ~1.8m; escala uniforme pela altura
    // garante que trocar ombreiras/capuz nunca mude a estatura do heroi.
    baseScale = (footprintUnits * 1.38) / safeH;
  } else {
    // Strictly dimension character/monster miniatures like carved chess pieces on their pedestal:
    // never overflow horizontal tile boundaries (0.84x) and keep balanced tabletop height (~1.34x)
    const horizCap = (footprintUnits * 0.84) / Math.max(safeW, safeD);
    const targetHeight = footprintUnits * 1.34;
    const minHeightScale = (footprintUnits * 0.82) / safeH;
    const maxHeightScale = (footprintUnits * 1.52) / safeH;
    const desiredHeightScale = Math.min(
      maxHeightScale,
      Math.max(minHeightScale, targetHeight / safeH)
    );
    baseScale = Math.min(horizCap, desiredHeightScale);
  }

  const finalScale = baseScale * (options.scaleMultiplier || 1);

  inner.scale.multiplyScalar(finalScale);
  const frame = isQuaterniusModular && rawObject.userData.heroFrame;
  if (frame) inner.scale.multiply(new THREE.Vector3(frame.width, frame.height, frame.width));
  const scaledBox = measureBody();
  const scaledCenter = new THREE.Vector3();
  const scaledSize = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  scaledBox.getSize(scaledSize);

  const baseOffsetY = options.showBase && !options.isPropOnly ? BASE_PEDESTAL_HEIGHT : 0;
  const wallMountOffsetY = options.wallMountOffsetY || 0;
  inner.position.x -= scaledCenter.x;
  inner.position.z -= scaledCenter.z;
  inner.position.y += baseOffsetY - scaledBox.min.y + wallMountOffsetY;

  // Props baixos (< 1.15m de altura e footprint <= 1) já têm sombra de contato instanciada;
  // pular o shadow pass direcional neles reduz drasticamente picos de GPU ao correr.
  if (options.isPropOnly && propShouldCastShadow && scaledSize.y < 1.15 && (options.footprint || 1) <= 1.05) {
    inner.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).castShadow = false;
      }
    });
  }

  wrapper.add(inner);
  // Usado por posturas que giram o modelo em torno do pivô dos pés. Ao
  // deitar, metade desta altura compensa o corpo para mantê-lo centralizado.
  wrapper.userData.normalizedHeight = scaledSize.y;
  // Limites locais já alinhados ao pivô do wrapper (evita Box3.setFromObject durante o jogo)
  wrapper.userData.localBounds = {
    minX: scaledBox.min.x - scaledCenter.x,
    minY: baseOffsetY + wallMountOffsetY,
    minZ: scaledBox.min.z - scaledCenter.z,
    maxX: scaledBox.max.x - scaledCenter.x,
    maxY: baseOffsetY + wallMountOffsetY + scaledSize.y,
    maxZ: scaledBox.max.z - scaledCenter.z,
  };
  if (frame) wrapper.userData.heroHeight = scaledSize.y;
  if (animControl) {
    wrapper.userData.animControl = animControl;
  }
  if (rawObject.userData?.weaponHolster) {
    wrapper.userData.weaponHolster = rawObject.userData.weaponHolster;
  }

  const maxRaw = Math.max(rawSize.x, rawSize.y, rawSize.z);
  const unitHint =
    maxRaw > 15
      ? 'Escala detectada: milimetros (Impressao 3D)'
      : maxRaw < 0.2
      ? 'Escala detectada: mini/metros reduzidos'
      : 'Escala detectada: metros / unidades padrao';

  return {
    normalizedRoot: wrapper,
    info: {
      rawWidth: Number(rawSize.x.toFixed(2)),
      rawHeight: Number(rawSize.y.toFixed(2)),
      rawDepth: Number(rawSize.z.toFixed(2)),
      appliedScale: Number(finalScale.toFixed(4)),
      finalHeight: Number(scaledSize.y.toFixed(2)),
      unitHint,
    },
  };
}
