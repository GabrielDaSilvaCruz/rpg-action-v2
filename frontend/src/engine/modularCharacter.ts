import { finishGarment } from './garmentFinish';
import { applySkylight, shadeProp } from './surfaceFinish';
import { capeOf } from './capeCatalog';
import { finishRelicPart } from './relicArmor';
import * as THREE from 'three';
import { clone as cloneSkinnedObject } from 'three/addons/utils/SkeletonUtils.js';
import type { ModularEquipmentConfig, QuaterniusRaceId } from '../types/vtt';
import { makeBedClip } from './bedPose';
import { FANTASY_HEROES, LINEAGES, isRelic, lineageOf } from './heroLineages';
import { fitHair, fitHead, finishElfBrows, finishOrcEyes, fitRangerCollar, fitShortPieces, softenPortrait, smoothBodice, tuckCalves } from './heroFinish';
import { attachRegalia } from './regalia';
import { attachOrnaments } from './heroOrnaments';
import { fitPhysique } from './heroPhysique';
import { applySlotState, createEquipmentMotion, type WeaponAttachmentSlot } from './equipmentMotion';

export const QUATERNIUS_BASE_PATH = '/models/quaternius';
export const QUATERNIUS_ANIM_URLS = [
  `${QUATERNIUS_BASE_PATH}/animations/ual1_standard.glb`,
  `${QUATERNIUS_BASE_PATH}/animations/ual2_standard.glb`,
] as const;

export interface QuaterniusRaceOption {
  id: QuaterniusRaceId;
  label: string;
  gender: 'male' | 'female';
  url: string;
  supportsSkinTone?: boolean;
  hasHorns?: boolean;
}

export const QUATERNIUS_RACES: QuaterniusRaceOption[] = LINEAGES.flatMap(lineage =>
  (['male', 'female'] as const).map((gender, i): QuaterniusRaceOption => ({
    id: `${lineage.id}_${gender}`,
    label: `${lineage.names[i]} (${i ? 'Fem.' : 'Masc.'})`,
    gender,
    url: `${QUATERNIUS_BASE_PATH}/characters/${lineage.base}_${gender}.glb`,
    supportsSkinTone: lineage.base === 'human' && !lineage.skin,
    hasHorns: lineage.id === 'elf' || lineage.id === 'tiefling',
  }))
);

export interface QuaterniusHairOption {
  id: string;
  label: string;
  url?: string;
}

export const QUATERNIUS_HAIRS: QuaterniusHairOption[] = [
  { id: 'none', label: 'Padrão / Sem extra' },
  { id: 'hair_parted', label: 'Curto Lateral', url: `${QUATERNIUS_BASE_PATH}/hair/hair_parted.glb` },
  { id: 'hair_braid', label: 'Trança lateral', url: `${QUATERNIUS_BASE_PATH}/hair/hair_long.glb` },
  { id: 'hair_long', label: 'Longo', url: `${QUATERNIUS_BASE_PATH}/hair/hair_long.glb` },
  { id: 'hair_buns', label: 'Coques', url: `${QUATERNIUS_BASE_PATH}/hair/hair_buns.glb` },
  { id: 'hair_buzzed', label: 'Raspado (Masc.)', url: `${QUATERNIUS_BASE_PATH}/hair/hair_buzzed.glb` },
  { id: 'hair_buzzed_female', label: 'Raspado (Fem.)', url: `${QUATERNIUS_BASE_PATH}/hair/hair_buzzed_female.glb` },
];

export type WeaponKind = 'sword' | 'axe' | 'dagger' | 'hammer' | 'spear' | 'staff' | 'bow' | 'shield' | 'torch';

export interface QuaterniusWeaponOption {
  id: string;
  label: string;
  category: string;
  kind: WeaponKind;
  url: string;
  icon?: string;
  /** Permite equipar na mao esquerda (escudos, adagas, espadas curtas, tocha, arcos) */
  allowLeft?: boolean;
  /** Permite equipar na mao direita */
  allowRight?: boolean;
  /** Escala fina opcional */
  scale?: number;
}

function relicWeapon(id: string, label: string, kind: 'sword' | 'shield' | 'bow'): QuaterniusWeaponOption {
  return {
    id, label, kind,
    category: { sword: 'Espadas', shield: 'Escudos', bow: 'Arcos' }[kind],
    url: `${QUATERNIUS_BASE_PATH}/weapons/${id}.glb`,
    icon: `/ui/relics/${id}.webp`,
    allowLeft: true,
    allowRight: kind !== 'shield',
  };
}

export const RELIC_WEAPONS: QuaterniusWeaponOption[] = [
  relicWeapon('sword_sun', 'Fio do Sol', 'sword'),
  relicWeapon('sword_skull', 'Presa da Cripta', 'sword'),
  relicWeapon('sword_frost', 'Lâmina Boreal', 'sword'),
  relicWeapon('shield_sun', 'Escudo Solar', 'shield'),
  relicWeapon('shield_skull', 'Escudo da Cripta', 'shield'),
  relicWeapon('shield_frost', 'Escudo Boreal', 'shield'),
  relicWeapon('bow_skull', 'Arco da Cripta', 'bow'),
];

function standardWeapon(
  id: string,
  label: string,
  category: string,
  kind: WeaponKind,
  hands: { allowRight?: boolean; allowLeft?: boolean }
): QuaterniusWeaponOption {
  return {
    id,
    label,
    category,
    kind,
    url: `${QUATERNIUS_BASE_PATH}/weapons/${id}.glb`,
    icon: `/ui/weapons/${id}.webp`,
    ...hands,
  };
}

export const QUATERNIUS_WEAPONS: QuaterniusWeaponOption[] = [
  ...RELIC_WEAPONS,
  standardWeapon('staff_astral', 'Cajado do Astrolábio', 'Cajados', 'staff', { allowRight: true }),
  standardWeapon('staff_ruby', 'Cajado de Rubi', 'Cajados', 'staff', { allowRight: true }),
  // Espadas
  standardWeapon('sword_iron', 'Espada Longa', 'Espadas', 'sword', { allowRight: true, allowLeft: true }),
  standardWeapon('sword_broad', 'Espada Larga', 'Espadas', 'sword', { allowRight: true, allowLeft: true }),
  standardWeapon('sword_great', 'Espada Grande', 'Espadas', 'sword', { allowRight: true }),
  standardWeapon('claymore', 'Claymore', 'Espadas', 'sword', { allowRight: true }),
  standardWeapon('sword_golden', 'Espada Dourada', 'Espadas', 'sword', { allowRight: true, allowLeft: true }),
  standardWeapon('sword_bronze', 'Espada de Bronze', 'Espadas', 'sword', { allowRight: true, allowLeft: true }),
  // Adagas
  standardWeapon('dagger', 'Adaga', 'Adagas', 'dagger', { allowRight: true, allowLeft: true }),
  standardWeapon('dagger_curved', 'Adaga Curva', 'Adagas', 'dagger', { allowRight: true, allowLeft: true }),
  // Machados
  standardWeapon('axe_battle', 'Machado de Batalha', 'Machados', 'axe', { allowRight: true, allowLeft: true }),
  standardWeapon('axe_double', 'Machado Duplo', 'Machados', 'axe', { allowRight: true }),
  standardWeapon('axe_hand', 'Machadinha', 'Machados', 'axe', { allowRight: true, allowLeft: true }),
  standardWeapon('axe_bronze', 'Machado de Bronze', 'Machados', 'axe', { allowRight: true, allowLeft: true }),
  // Martelos & Lanças
  standardWeapon('hammer_war', 'Martelo de Guerra', 'Martelos & Lanças', 'hammer', { allowRight: true }),
  standardWeapon('hammer_short', 'Martelo Curto', 'Martelos & Lanças', 'hammer', { allowRight: true, allowLeft: true }),
  standardWeapon('spear', 'Lança', 'Martelos & Lanças', 'spear', { allowRight: true }),
  standardWeapon('scythe', 'Foice', 'Martelos & Lanças', 'spear', { allowRight: true }),
  standardWeapon('pickaxe_bronze', 'Picareta', 'Martelos & Lanças', 'axe', { allowRight: true }),
  // Arcos
  standardWeapon('bow_wooden', 'Arco de Madeira', 'Arcos', 'bow', { allowRight: true, allowLeft: true }),
  standardWeapon('bow_recurve', 'Arco Recurvo', 'Arcos', 'bow', { allowRight: true, allowLeft: true }),
  standardWeapon('bow_golden', 'Arco Dourado', 'Arcos', 'bow', { allowRight: true, allowLeft: true }),
  standardWeapon('bow_dark', 'Arco Sombrio', 'Arcos', 'bow', { allowRight: true, allowLeft: true }),
  // Escudos
  standardWeapon('shield_heater', 'Escudo Heráldico', 'Escudos', 'shield', { allowLeft: true }),
  standardWeapon('shield_heater_2', 'Escudo Heráldico II', 'Escudos', 'shield', { allowLeft: true }),
  standardWeapon('shield_round', 'Escudo Redondo', 'Escudos', 'shield', { allowLeft: true }),
  standardWeapon('shield_round_2', 'Escudo Redondo II', 'Escudos', 'shield', { allowLeft: true }),
  standardWeapon('shield_celtic', 'Escudo Celta Dourado', 'Escudos', 'shield', { allowLeft: true }),
  standardWeapon('shield_wooden', 'Escudo de Madeira', 'Escudos', 'shield', { allowLeft: true }),
  // Utilitário
  standardWeapon('torch', 'Tocha', 'Utilitário', 'torch', { allowRight: true, allowLeft: true }),
];

export const QUATERNIUS_ARMOR_TINTS = [
  { id: '', label: 'Original', swatch: 'linear-gradient(135deg,#6b7280,#d1d5db)' },
  { id: '#2d333f', label: 'Aço Negro', swatch: '#2d333f' },
  { id: '#cbd5e1', label: 'Prata Real', swatch: '#cbd5e1' },
  { id: '#d4a24c', label: 'Ouro Paladino', swatch: '#d4a24c' },
  { id: '#8b2e2e', label: 'Rubi Sangue', swatch: '#8b2e2e' },
  { id: '#2e6f4f', label: 'Floresta', swatch: '#2e6f4f' },
  { id: '#2e4f82', label: 'Safira Real', swatch: '#2e4f82' },
  { id: '#5b3a70', label: 'Arcano', swatch: '#5b3a70' },
];

export interface QuaterniusPreset {
  id: string;
  name: string;
  description: string;
  color: string;
  config: ModularEquipmentConfig;
}

export const QUATERNIUS_PRESETS: QuaterniusPreset[] = [
  {
    id: 'quaternius-adventurer',
    name: 'Aventureiro (Sem Armas)',
    description: 'Personagem inicial desarmado com roupa simples — ideal para personalizar do zero e pegar espadas, escudos e armaduras no chão.',
    color: '#10b981',
    config: {
      physique: 'heroic', tunicTint: '#177363', legTint: '#58392c', hairTint: '#713426', scarfTint: '#ca8d39',
      race: 'human_male',
      skinTone: 'light',
      hair: 'hair_parted',
      beard: false,
      torso: 'peasant',
      arms: 'peasant',
      legs: 'peasant',
      boots: 'peasant',
      hood: false,
      pauldrons: false,
      belts: false,
      bracers: false,
      kneepads: false,
      peasantVariant: 1,
      rangerVariant: 1,
      metallicArmor: false,
      armorTint: '',
      rightHandWeapon: 'none',
      leftHandWeapon: 'none',
    },
  },
  {
    id: 'quaternius-knight',
    name: 'Cavaleiro Real',
    description: 'Armadura metálica modular, espada longa e escudo heráldico destacáveis com animações nativas.',
    color: '#3b82f6',
    config: {
      physique: 'bold', armFit: 1, tunicTint: '#354f85', legTint: '#2d3348', capeStyle: 'astral',
      race: 'human_male',
      skinTone: 'light',
      hair: 'hair_parted',
      beard: false,
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: false,
      regalia: 'sun', pauldrons: false,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 3,
      metallicArmor: true,
      armorTint: '#cbd5e1',
      rightHandWeapon: 'sword_iron',
      leftHandWeapon: 'shield_heater',
    },
  },
  {
    id: 'quaternius-dark-paladin',
    name: 'Paladino Sombrio',
    description: 'Armadura de aço negro com capuz, ombreiras e Claymore destacável.',
    color: '#6366f1',
    config: {
      physique: 'bold', armFit: 1, chestFit: 1, tunicTint: '#422943', legTint: '#282536', capeStyle: 'skull',
      race: 'human_male',
      skinTone: 'light',
      hair: 'none',
      beard: true,
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: true,
      regalia: 'eclipse', pauldrons: false,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 2,
      metallicArmor: true,
      armorTint: '#2d333f',
      rightHandWeapon: 'claymore',
      leftHandWeapon: 'shield_heater_2',
    },
  },
  {
    id: 'quaternius-elf-ranger',
    name: 'Patrulheiro Elfo',
    description: 'Elfo com traje modular da floresta, capuz opcional, arco e adaga.',
    color: '#10b981',
    config: {
      physique: 'heroic', armFit: 1, tunicTint: '#355732', legTint: '#462f26', capeStyle: 'bone',
      race: 'elf_male',
      hideHorns: true,
      hair: 'none',
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: true,
      pauldrons: true,
      belts: true,
      bracers: true,
      kneepads: false,
      rangerVariant: 1,
      metallicArmor: false,
      armorTint: '',
      rightHandWeapon: 'dagger_curved',
      leftHandWeapon: 'bow_recurve',
    },
  },
  {
    id: 'quaternius-elf-archer',
    name: 'Aventureira Elfa',
    description: 'Elfa modular com armadura leve, cabelo longo, arco dourado e espada.',
    color: '#ec4899',
    config: {
      physique: 'bold', chestFit: 1, hipFit: 1, tunicTint: '#356543', legTint: '#393046', hairTint: '#edba78',
      race: 'elf_female',
      hideHorns: true,
      hair: 'hair_braid',
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: false,
      pauldrons: true,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 1,
      metallicArmor: false,
      armorTint: '',
      rightHandWeapon: 'sword_golden',
      leftHandWeapon: 'bow_golden',
    },
  },
  {
    id: 'quaternius-orc-barbarian',
    name: 'Bárbaro Orc',
    description: 'Orc musculoso com ombreiras, braçadeiras, botas e machado duplo destacável.',
    color: '#ef4444',
    config: {
      physique: 'bold', armFit: 1, chestFit: 1, legTint: '#4a2731', scarfTint: '#892635',
      race: 'orc_male',
      hair: 'none',
      torso: 'none',
      arms: 'none',
      legs: 'ranger',
      boots: 'ranger',
      hood: false,
      pauldrons: true,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 2,
      metallicArmor: false,
      armorTint: '',
      rightHandWeapon: 'axe_double',
      leftHandWeapon: 'none',
    },
  },
  {
    id: 'quaternius-valkyrie',
    name: 'Guerreira Humana',
    description: 'Guerreira com armadura gótica de aço, espada e escudo celta destacáveis.',
    color: '#f59e0b',
    config: {
      physique: 'bold', chestFit: 1, hipFit: 1, tunicTint: '#862345', legTint: '#302442', capeStyle: 'crimson',
      race: 'human_female',
      skinTone: 'light',
      hair: 'hair_long',
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: false,
      regalia: 'frost', pauldrons: false,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 3,
      metallicArmor: true,
      armorTint: '#d4a24c',
      rightHandWeapon: 'sword_broad',
      leftHandWeapon: 'shield_celtic',
    },
  },
  ...FANTASY_HEROES,
];

export function isQuaterniusModularUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.includes('/models/quaternius/characters/');
}

export function hasEquippedModularGear(
  url?: string | null,
  modularEquipment?: ModularEquipmentConfig | null
): boolean {
  if (!isQuaterniusModularUrl(url)) return false;
  const cfg = {
    ...getDefaultModularConfig(inferRaceFromUrl(url || undefined)),
    ...(modularEquipment || {}),
  };
  return Boolean(
    (cfg.rightHandWeapon && cfg.rightHandWeapon !== 'none') ||
      (cfg.leftHandWeapon && cfg.leftHandWeapon !== 'none')
  );
}

export function inferRaceFromUrl(url?: string | null): QuaterniusRaceId {
  if (url) {
    for (const r of QUATERNIUS_RACES) {
      if (url.includes(`/${r.id}.glb`)) return r.id;
    }
  }
  return 'human_male';
}

export function getRaceUrl(race?: QuaterniusRaceId): string {
  const found = QUATERNIUS_RACES.find((r) => r.id === race);
  return found ? found.url : QUATERNIUS_RACES[0].url;
}

export function getDefaultModularConfig(race: QuaterniusRaceId = 'human_male'): ModularEquipmentConfig {
  return {
    race,
    physique: 'heroic',
    skinTone: 'light',
    hair: lineageOf(race).base === 'human'
      ? (race.endsWith('_female') ? 'hair_long' : 'hair_parted') : 'none',
    beard: false,
    hideHorns: lineageOf(race).id !== 'tiefling',
    torso: 'peasant',
    arms: 'peasant',
    legs: 'peasant',
    boots: 'peasant',
    hood: false,
    pauldrons: false,
    belts: false,
    bracers: false,
    kneepads: false,
    rangerVariant: 1,
    peasantVariant: 1,
    armorTint: '',
    metallicArmor: false,
    rightHandWeapon: 'none',
    leftHandWeapon: 'none',
  };
}

// ---------- Cached Texture & Animation Loader (Estilo Painterly PBR RuneScape: Dragonwilds) ----------

const textureLoader = new THREE.TextureLoader();
const modularTextureCache = new Map<string, Promise<THREE.Texture>>();

let cachedClothBumpTex: THREE.CanvasTexture | null = null;
let cachedMetalBumpTex: THREE.CanvasTexture | null = null;

/** Micro-relevo procedural suave e isotrópico de linho/couro (sem listras direcionais) */
function getDragonwildsClothBump(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedClothBumpTex) return cachedClothBumpTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ty = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * twoPi;
      // Trama cruzada fina e contínua (tileable) + grão isotrópico sutil, sem faixas/ondas direcionais
      const fineWeave = Math.sin(tx * 48) * Math.sin(ty * 48) * 5;
      const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const grain = (hash - Math.floor(hash) - 0.5) * 16;
      const v = Math.max(0, Math.min(255, Math.round(128 + fineWeave + grain)));
      const idx = (y * size + x) * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  cachedClothBumpTex = tex;
  return tex;
}

/** Micro-relevo sutil de aço forjado para armaduras metálicas (isotrópico, sem listras) */
function getDragonwildsMetalBump(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedMetalBumpTex) return cachedMetalBumpTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ty = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const tx = (x / size) * twoPi;
      const hammered =
        Math.sin(tx * 6 + ty * 4) * Math.cos(ty * 6 - tx * 3) * 7 +
        Math.sin(tx * 13 - ty * 11) * 4;
      const hash = Math.sin(x * 39.346 + y * 11.135) * 43758.5453;
      const grain = (hash - Math.floor(hash) - 0.5) * 10;
      const v = Math.max(0, Math.min(255, Math.round(128 + hammered + grain)));
      const idx = (y * size + x) * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  cachedMetalBumpTex = tex;
  return tex;
}

/**
 * Realça contraste e saturação quente nas texturas de roupa/pele
 * (dá nitidez e profundidade estilo RuneScape: Dragonwilds sem criar listras).
 */
function enhanceDragonwildsTexture(srcTex: THREE.Texture): THREE.Texture {
  if (typeof document === 'undefined') return srcTex;
  const image = srcTex.image as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!image || !image.width || !image.height) return srcTex;
  try {
    const w = Math.min(2048, image.width);
    const h = Math.min(2048, image.height);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return srcTex;
    ctx.filter = 'contrast(1.06) saturate(1.09) brightness(1.035)';
    ctx.drawImage(image, 0, 0, w, h);
    ctx.filter = 'none';
    const out = new THREE.CanvasTexture(canvas);
    out.colorSpace = THREE.SRGBColorSpace;
    out.flipY = false;
    out.anisotropy = 8;
    out.needsUpdate = true;
    srcTex.dispose();
    return out;
  } catch {
    return srcTex;
  }
}

function loadModularTexture(url: string): Promise<THREE.Texture> {
  const existing = modularTextureCache.get(url);
  if (existing) return existing;
  const p = new Promise<THREE.Texture>((resolve, reject) => {
    textureLoader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        resolve(enhanceDragonwildsTexture(tex));
      },
      undefined,
      (err) => {
        modularTextureCache.delete(url);
        reject(err);
      }
    );
  });
  modularTextureCache.set(url, p);
  return p;
}

interface UalBundle {
  clips: THREE.AnimationClip[];
  pelvisRestLen: number;
  retargeted: Map<string, THREE.AnimationClip[]>;
}

let cachedUalBundlePromise: Promise<UalBundle | null> | null = null;

async function loadUalBundle(
  loadAssetFn: (url: string) => Promise<THREE.Object3D>
): Promise<UalBundle | null> {
  if (!cachedUalBundlePromise) {
    cachedUalBundlePromise = (async () => {
      try {
        const scenes = await Promise.all(QUATERNIUS_ANIM_URLS.map((url) => loadAssetFn(url)));
        const clips = scenes.flatMap(
          (scene) => (scene.userData?.animations as THREE.AnimationClip[] | undefined) || []
        );
        let pelvisRestLen = 0.918;
        scenes[0]?.traverse((obj) => {
          if ((obj as THREE.Bone).isBone && obj.name === 'pelvis') {
            const len = obj.position.length();
            if (len > 0.2) pelvisRestLen = len;
          }
        });
        return { clips, pelvisRestLen, retargeted: new Map() };
      } catch (err) {
        console.warn('[ModularCharacter] Falha ao carregar UAL animations:', err);
        cachedUalBundlePromise = null;
        return null;
      }
    })();
  }
  return cachedUalBundlePromise;
}

/**
 * Retargeta os clipes da Universal Animation Library (65 ossos) para qualquer personagem
 * Quaternius (Humano, Elfo, Orc, Masc/Fem):
 * - Mantem 100% das rotacoes (.quaternion) de todos os ossos.
 * - Escala pelvis.position pela altura do quadril do personagem alvo (pes no chao sem flutuar!).
 * - Remove .scale e .position de outros ossos para nunca deformar proporcoes da raca.
 */
function buildRetargetedClips(
  bundle: UalBundle,
  targetRoot: THREE.Object3D,
  config: ModularEquipmentConfig
): THREE.AnimationClip[] {
  const validBoneNames = new Set<string>();
  let targetPelvisLen = bundle.pelvisRestLen;
  targetRoot.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      validBoneNames.add(obj.name);
      if (obj.name === 'pelvis') {
        const len = obj.position.length();
        if (len > 0.2) targetPelvisLen = len;
      }
    }
  });

  const pelvisRatio = targetPelvisLen / Math.max(0.1, bundle.pelvisRestLen);

  const hasMeleeRight = Boolean(
    config.rightHandWeapon &&
      config.rightHandWeapon !== 'none' &&
      !config.rightHandWeapon.startsWith('bow_') &&
      config.rightHandWeapon !== 'torch'
  );
  const hasBow = [config.leftHandWeapon, config.rightHandWeapon].some(id => id?.startsWith('bow_'));
  const hasShieldLeft = Boolean(config.leftHandWeapon && config.leftHandWeapon.startsWith('shield_'));
  const hasTorch = config.rightHandWeapon === 'torch' || config.leftHandWeapon === 'torch';

  // As trilhas são imutáveis. Cada ator tem seu próprio mixer e seus
  // próprios pesos, mas não precisa copiar os mesmos milhares de keyframes.
  const cacheKey = [pelvisRatio, hasMeleeRight, hasBow, hasShieldLeft, hasTorch, ...validBoneNames].join('|');
  const cached = bundle.retargeted.get(cacheKey);
  if (cached) return cached;

  // Escolhe os clipes ideais com nomes semanticos para o mixer do modelNormalizer.ts
  const clipByName = new Map<string, THREE.AnimationClip>();
  for (const c of bundle.clips) {
    clipByName.set(c.name, c);
  }

  const wantedEntries: Array<{ src: string; outName: string }> = [
    { src: hasTorch ? 'Idle_Torch_Loop' : 'Idle_Loop', outName: 'Idle' },
    { src: 'Walk_Loop', outName: 'Walk' },
    { src: 'Jog_Fwd_Loop', outName: 'Running' },
    { src: 'Sprint_Loop', outName: 'Sprint' },
    { src: 'Idle_Talking_Loop', outName: 'Talk' },
    { src: hasShieldLeft ? 'Idle_Shield_Loop' : hasMeleeRight ? 'Sword_Idle' : hasBow ? 'Idle_Loop' : 'Idle_FoldArms_Loop', outName: 'Alert_Combat_Idle' },
    { src: 'Sword_Block', outName: 'Block_Guard' },
    { src: 'Sitting_Idle_Loop', outName: 'Sit_Idle' },
    { src: 'Sitting_Talking_Loop', outName: 'Sit_Talk' },
    { src: 'Sitting_Enter', outName: 'Sit_Enter' },
    { src: 'Sitting_Exit', outName: 'Sit_Exit' },
    { src: 'IdleToLay', outName: 'Lay_Down' },
    { src: 'LayToIdle', outName: 'Lay_To_Idle' },
    { src: 'Crouch_Idle_Loop', outName: 'Crouch_Idle' },
    { src: 'Crouch_Fwd_Loop', outName: 'Crouch_Walk' },
    { src: 'PickUp_Table', outName: 'Pickup_Item' },
    { src: 'Interact', outName: 'Interact_Action' },
    { src: 'Consume', outName: 'Consume_Potion' },
    { src: 'Consume', outName: 'Consume_Seated' },
    { src: 'Roll', outName: 'Roll_Action' },
    { src: 'Jump_Start', outName: 'Jump_Start' },
    { src: 'Jump_Loop', outName: 'Jump_Loop' },
    { src: 'Jump_Land', outName: 'Jump_Land' },
    { src: 'Dance_Loop', outName: 'Dance_Emote' },
    { src: 'Hit_Chest', outName: 'Hit_React' },
    { src: 'Death01', outName: 'Death' },
  ];

  if (hasMeleeRight) {
    wantedEntries.push(
      { src: 'Sword_Regular_A', outName: 'Attack_Sword_1' },
      { src: 'Sword_Regular_B', outName: 'Attack_Sword_2' },
      { src: 'Sword_Regular_C', outName: 'Attack_Sword_3' },
      { src: 'Sword_Heavy_Combo', outName: 'Attack_Sword_Heavy' }
    );
  } else {
    wantedEntries.push(
      { src: 'Punch_Jab', outName: 'Attack_Punch_1' },
      { src: 'Punch_Cross', outName: 'Attack_Punch_2' },
      { src: 'Spell_Simple_Shoot', outName: 'Attack_Cast' }
    );
  }

  const result: THREE.AnimationClip[] = [];

  const upperBodyBoneRe = /^(spine|neck|head|clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/i;

  for (const entry of wantedEntries) {
    const srcClip = clipByName.get(entry.src);
    if (!srcClip) continue;
    const isUpperOnly = entry.outName === 'Consume_Seated';
    const newTracks: THREE.KeyframeTrack[] = [];

    for (const track of srcClip.tracks) {
      const dotIdx = track.name.lastIndexOf('.');
      if (dotIdx <= 0) continue;
      const boneName = track.name.slice(0, dotIdx);
      const prop = track.name.slice(dotIdx + 1);

      if (!validBoneNames.has(boneName)) continue;
      if (isUpperOnly && !upperBodyBoneRe.test(boneName)) continue;

      if (prop === 'quaternion') {
        newTracks.push(track.clone());
      } else if (!isUpperOnly && prop === 'position' && boneName === 'pelvis') {
        const cloned = track.clone();
        const vals = cloned.values;
        for (let i = 0; i < vals.length; i += 3) {
          // Mantem oscilacao natural do quadril ajustada a altura do personagem
          vals[i] = vals[i] * pelvisRatio;
          vals[i + 1] = vals[i + 1] * pelvisRatio;
          vals[i + 2] = vals[i + 2] * pelvisRatio;
        }
        newTracks.push(cloned);
      }
      // Ignora .scale e .position de outros ossos para preservar 100% das proporcoes da raca
    }

    if (newTracks.length > 0) {
      const clip = new THREE.AnimationClip(entry.outName, srcClip.duration, newTracks);
      if (isUpperOnly) {
        const seatedPose = result.find((candidate) => candidate.name === 'Sit_Idle');
        if (seatedPose) {
          THREE.AnimationUtils.makeClipAdditive(clip, 0, seatedPose);
          clip.blendMode = THREE.AdditiveAnimationBlendMode;
        }
      }
      result.push(clip);
    }
  }

  const sit = result.find(clip => clip.name === 'Sit_Enter');
  const rest = result.find(clip => clip.name === 'Lay_To_Idle');
  if (sit && rest) result.push(makeBedClip(sit, rest));
  bundle.retargeted.set(cacheKey, result);
  return result;
}

/**
 * Re-vincula um SkinnedMesh (ex.: armadura modular ou cabelo) aos ossos vivos do personagem base.
 */
function rebindSkinnedMeshToTarget(
  skinned: THREE.SkinnedMesh,
  targetBoneByName: Map<string, THREE.Bone>,
  targetParent: THREE.Object3D,
  body: THREE.Skeleton | undefined
) {
  const srcSkeleton = skinned.skeleton;
  if (!srcSkeleton) return;

  // As peças modulares estão nas mesmas coordenadas de repouso do corpo.
  // Usar as inversas do kit com ossos do corpo deslocava a roupa já na pose inicial.
  if (body && body.bones.length === srcSkeleton.bones.length &&
      body.bones.every((bone, i) => bone.name === srcSkeleton.bones[i].name)) {
    targetParent.add(skinned);
    skinned.bind(body, skinned.bindMatrix);
    skinned.frustumCulled = false;
    return;
  }

  const newBones: THREE.Bone[] = [];
  const newInverses: THREE.Matrix4[] = [];

  for (let i = 0; i < srcSkeleton.bones.length; i++) {
    const origBone = srcSkeleton.bones[i];
    const matched = targetBoneByName.get(origBone.name);
    newBones.push(matched || origBone);
    newInverses.push(srcSkeleton.boneInverses[i].clone());
  }

  const nextSkeleton = new THREE.Skeleton(newBones, newInverses);
  targetParent.add(skinned);
  skinned.bind(nextSkeleton, skinned.bindMatrix.clone());
  skinned.frustumCulled = false;
}

// Dye in linear space, keeping the original highlights, seams and folds.
// A uniform lets every color of one fabric share the same shader program.
function applyDye(mat: THREE.MeshStandardMaterial, hex: string | undefined, layer: 'hair' | 'skin' | 'fabric') {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return;
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.uniforms.heroDye = { value: new THREE.Color(hex) };
    shader.fragmentShader = 'uniform vec3 heroDye;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       float value = dot(diffuseColor.rgb, vec3(0.27, 0.61, 0.12));
       ${layer === 'skin'
         ? 'diffuseColor.rgb = mix(diffuseColor.rgb, heroDye * (0.09 + value * 2.18), 0.95);'
         : layer === 'hair'
           ? 'diffuseColor.rgb = heroDye * (0.075 + sqrt(value) * 1.48) / (1.0 + 0.58 * heroDye);'
           : 'diffuseColor.rgb = mix(diffuseColor.rgb, heroDye * (0.12 + sqrt(value) * 1.53), 0.9);'}`
    );
  };
  mat.customProgramCacheKey = () => key + '-' + layer;
}

// Mantém apenas a pele que sai das aberturas da luva, incluindo uma
// margem na primeira falange para fechar a emenda quando a mão dobra.
function exposeFingertips(mesh: THREE.SkinnedMesh) {
  const { index, attributes: { skinIndex } } = mesh.geometry;
  if (!index) return;
  const finger = mesh.skeleton.bones.map(b => /^(index|middle|ring|pinky|thumb)_0[234]/.test(b.name));
  const exposed = (i: number) => finger[skinIndex.getX(index.getX(i))];
  const faces: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    if (exposed(i) || exposed(i+1) || exposed(i+2)) faces.push(index.getX(i), index.getX(i+1), index.getX(i+2));
  }
  mesh.geometry = mesh.geometry.clone().setIndex(faces);
}

// Ajusta a luva ao repouso dos dedos do personagem antes de compartilhar
// o esqueleto. A mudança se dissipa até o cotovelo da manga.
function fitGloves(mesh: THREE.SkinnedMesh, body: THREE.Skeleton) {
  const kit = mesh.skeleton;
  const wrist = kit.bones.findIndex(b => b.name === 'hand_l');
  const targetWrist = body.bones.findIndex(b => b.name === 'hand_l');
  if (wrist < 0 || targetWrist < 0 || kit.boneInverses[wrist].equals(body.boneInverses[targetWrist])) return;
  const offsets = kit.bones.map((bone, i) => {
    if (!/^(hand|thumb|index|middle|ring|pinky|lowerarm)_/.test(bone.name)) return;
    const j = body.bones.findIndex(b => b.name === bone.name);
    if (j < 0) return;
    return body.boneInverses[j].clone().invert().multiply(kit.boneInverses[i]);
  });
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const geometry = mesh.geometry.clone();
  const point = new THREE.Vector3(), delta = new THREE.Vector3(), fitted = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    fitted.copy(point);
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j);
      const transform = offsets[skinIndex.getComponent(i, j)];
      if (weight && transform) {
        delta.copy(point).applyMatrix4(transform).sub(point);
        fitted.addScaledVector(delta, weight);
      }
    }
    geometry.attributes.position.setXYZ(i, fitted.x, fitted.y, fitted.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  mesh.geometry = geometry;
}

// A mistura linear dos ossos encurta o raio do cotovelo quando o braço
// dobra. Recupere o raio no espaço local, sem mover o punho ou a arma.
function preserveElbows(mesh: THREE.SkinnedMesh) {
  const center = (side: string) => {
    const i = mesh.skeleton.bones.findIndex(b => b.name === 'lowerarm_' + side);
    if (i < 0) return;
    return new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert())
      .applyMatrix4(mesh.bindMatrix.clone().invert());
  };
  const left = center('l'), right = center('r');
  if (!left || !right) return;
  for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
    const previous = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.onBeforeCompile = (shader, renderer) => {
      previous.call(mat, shader, renderer);
      shader.uniforms.leftElbow = { value: left };
      shader.uniforms.rightElbow = { value: right };
      shader.vertexShader = 'uniform vec3 leftElbow, rightElbow;\n' + shader.vertexShader.replace(
        '#include <skinning_vertex>', `
        #include <skinning_vertex>
        #ifdef USE_SKINNING
          vec3 joint = position.x > 0.0 ? leftElbow : rightElbow;
          vec3 offset = position - joint;
          float influence = 1.0 - smoothstep(0.035, 0.105, abs(offset.x));
          if (influence > 0.0) {
            mat4 blend = boneMatX * skinWeight.x + boneMatY * skinWeight.y
                       + boneMatZ * skinWeight.z + boneMatW * skinWeight.w;
            vec3 bent = mat3(bindMatrixInverse) * mat3(blend) * mat3(bindMatrix) * offset;
            float restore = length(offset) / max(0.0001, length(bent));
            transformed += bent * influence * clamp(restore - 1.0, 0.0, 0.48);
          }
        #endif`
      );
    };
    mat.customProgramCacheKey = () => key + '-elbows';
  }
}

// Rest-space coordinates follow the skin through all animation clips.
function trimCoveredSkin(mat: THREE.MeshStandardMaterial, part: 'arms' | 'legs') {
  const previous = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    previous.call(mat, shader, renderer);
    shader.vertexShader = 'varying float exposedSkin;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
       exposedSkin = ${part === 'arms' ? 'abs(position.x) - 0.48' : '0.47 - position.y'};`
    );
    shader.fragmentShader = 'varying float exposedSkin;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (exposedSkin < 0.0) discard;'
    );
  };
  mat.customProgramCacheKey = () => key + '-' + part;
}

function applyMaterialVariant(
  root: THREE.Object3D,
  tex: THREE.Texture | null,
  tintHex?: string,
  metallicArmor?: boolean
) {
  const tintColor = tintHex ? new THREE.Color(tintHex) : null;
  const clothBump = getDragonwildsClothBump();
  const metalBump = getDragonwildsMetalBump();
  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedMats = mats.map((m) => {
      if (!m) return m;
      const c = m.clone() as THREE.MeshStandardMaterial;
      c.userData.__clonedMaterial = true;
      if (tex && 'map' in c) {
        c.map = tex;
      }
      if (tintColor && 'color' in c) {
        c.color = tintColor.clone();
      }
      if (metallicArmor && 'metalness' in c) {
        c.metalness = 0.49;
        c.roughness = 0.44;
        c.envMapIntensity = 0.86;
        if ('roughnessMap' in c) c.roughnessMap = null;
        if ('metalnessMap' in c) c.metalnessMap = null;
        if (metalBump) {
          c.bumpMap = metalBump;
          c.bumpScale = 0.008;
        }
        applySkylight(c, 0.34);
      } else {
        // Tecido / couro aveludado estilo RuneScape: Dragonwilds (sem brilho plástico)
        c.metalness = 0.04;
        c.roughness = 0.84;
        c.envMapIntensity = 0.52;
        if (clothBump) {
          c.bumpMap = clothBump;
          c.bumpScale = 0.008;
        }
        applySkylight(c, 0.28);
      }
      c.needsUpdate = true;
      return c;
    });
    mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
  });
}

export interface WeaponHolsterControl {
  restorePose: () => void;
  playSip: (url: string) => void;
  step: (dt: number, yaw: number, drawn: boolean, stowed: boolean, animate: boolean, drinkUrl: string | null, combatWeapon?: 'ready' | 'axe') => void;
}

function createWeaponSlot(
  weaponObj: THREE.Object3D,
  option: QuaterniusWeaponOption,
  hand: 'right' | 'left',
  handBone: THREE.Bone,
  backBone: THREE.Bone | null,
  config: ModularEquipmentConfig
): WeaponAttachmentSlot {
  const pivot = new THREE.Group();
  pivot.name = hand === 'right' ? '__modular_weapon_r' : '__modular_weapon_l';
  pivot.userData.__modularWeapon = true;

  const model = cloneSkinnedObject(weaponObj);
  model.traverse((ch) => {
    if ((ch as THREE.Mesh).isMesh) {
      const m = ch as THREE.Mesh;
      m.castShadow = false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.userData.__modularWeapon = true;
      const finish = (source: THREE.Material) => {
        if (!(source instanceof THREE.MeshStandardMaterial)) return source;
        const mat = source.clone();
        mat.userData.__clonedMaterial = true;
        shadeProp(mat);
        return mat;
      };
      m.material = Array.isArray(m.material) ? m.material.map(finish) : finish(m.material);
    }
  });

  if (option.scale && option.scale !== 1) {
    model.scale.multiplyScalar(option.scale);
  }

  let handPos: THREE.Vector3;
  let handRot: THREE.Euler;
  let backPos: THREE.Vector3;
  let backRot: THREE.Euler;

  // Coordenadas locais dos ossos hand_r / hand_l e spine_03 no rig universal Quaternius (glTF Y-up):
  // hand_r: +Y = dedos, +Z = frente/polegar, +X = dorso da mao (cima)
  // hand_l: +Y = dedos, +Z = frente/polegar, -X = dorso da mao (fora do corpo)
  // spine_03: +X = esquerda do corpo, +Y = cima, +Z = frente (peito), -Z = costas!
  if (option.kind === 'shield') {
    model.scale.multiplyScalar(RELIC_WEAPONS.includes(option) ? 0.63 : 0.74);
    if (hand === 'left') {
      // Acoplado no antebraco esquerdo (lowerarm_l): face frontal (+Z) para fora/frente (-X do osso),
      // topo do escudo (+Y) apontando para cima (+Z do osso em Idle_Shield_Loop), alcas coladas ao braco!
      handPos = new THREE.Vector3(-0.08, 0.19, 0.0);
      handRot = new THREE.Euler(Math.PI / 2, -Math.PI / 2, 0);
    } else {
      handPos = new THREE.Vector3(0.08, 0.19, 0.0);
      handRot = new THREE.Euler(Math.PI / 2, Math.PI / 2, 0);
    }
    // Nas costas: plano paralelo 13cm atrás da espada (z = -0.275 vs espada -0.145) -> ZERO clipping da lâmina no escudo!
    backPos = new THREE.Vector3(0.0, 0.04, -0.275);
    backRot = new THREE.Euler(0.0, Math.PI, 0);
  } else if (option.kind === 'staff') {
    handPos = new THREE.Vector3(0, 0.085, 0.015);
    handRot = new THREE.Euler(Math.PI / 2, 0, 0);
    backPos = new THREE.Vector3(-0.08, -0.21, -0.235);
    backRot = new THREE.Euler(0, 0, 0.49);
  } else if (option.kind === 'bow') {
    handPos = new THREE.Vector3(0, 0.085, 0.015);
    handRot = hand === 'left' ? new THREE.Euler(Math.PI / 2, 0, Math.PI) : new THREE.Euler(Math.PI / 2, 0, 0);
    // Arco deitado plano na diagonal das costas (plano X-Y paralelo às costas, nunca atravessando o tronco/pernas)
    if (hand === 'left') {
      backPos = new THREE.Vector3(-0.04, 0.06, -0.215);
      backRot = new THREE.Euler(0, 0, -0.48);
    } else {
      backPos = new THREE.Vector3(0.04, 0.06, -0.215);
      backRot = new THREE.Euler(0, Math.PI, -0.48);
    }
  } else {
    handPos = new THREE.Vector3(0, 0.085, 0.015);
    handRot = new THREE.Euler(Math.PI / 2, 0, 0);
    if (hand === 'right') {
      backPos = new THREE.Vector3(-0.245, 0.235, -0.16);
      backRot = new THREE.Euler(0.0, 0, Math.PI + 0.52);
    } else {
      // Arma secundária: cabo acima do ombro esquerdo (+X, +Y), lâmina paralela às costas
      backPos = new THREE.Vector3(0.245, 0.235, -0.16);
      backRot = new THREE.Euler(0.0, 0, Math.PI - 0.52);
    }
  }

  // Leave room between the cape, the sheathed blade and the outer shield.
  if (capeOf(config) !== 'none') {
    const shield = option.kind === 'shield';
    backPos.z = shield ? -0.4 : -0.268;
    backRot.x = shield ? 0.12 : 0.205;
  } else if ((config.regalia || config.legs === 'short') && option.kind === 'sword') {
    backPos.z = -0.225;
    backRot.x = 0.19;
  }

  pivot.add(model);
  return { pivot, handBone, backBone, handPos, handRot, backPos, backRot,
    side: hand === 'right' ? -1 : 1, shield: option.kind === 'shield', bow: option.kind === 'bow' };
}

/**
 * Monta um personagem modular Quaternius completo:
 * 1) Corpo base (com partes cobertas ocultadas automaticamente -> zero clipping)
 * 2) Pecas modulares de armadura/roupa vinculadas ao mesmo esqueleto de 65 ossos
 * 3) Cabelo / Barba opcionais vinculados ao esqueleto
 * 4) Armas e escudos destacaveis acoplados diretamente nos ossos hand_r / hand_l
 * 5) 28 animacoes nativas da Universal Animation Library retargetadas para o personagem
 */
export async function assembleQuaterniusCharacter(
  baseRawObj: THREE.Object3D,
  rawConfig: ModularEquipmentConfig | null | undefined,
  sourceUrl: string | undefined,
  loadAssetFn: (url: string) => Promise<THREE.Object3D>,
  initialDrawn = false,
  sheetAxe = false
): Promise<THREE.Object3D> {
  const race = rawConfig?.race || inferRaceFromUrl(sourceUrl);
  const config: ModularEquipmentConfig = {
    ...getDefaultModularConfig(race),
    ...(rawConfig || {}),
    race,
  };

  const raceMeta = QUATERNIUS_RACES.find((r) => r.id === race) || QUATERNIUS_RACES[0];
  if (raceMeta.gender==='male') {
    if (config.torso==='short') config.torso='ranger';
    if (config.legs==='short') config.legs='ranger';
  }
  const genderPrefix = raceMeta.gender;
  const lineage = lineageOf(race);
  // As luvas ranger deixam as pontas expostas. Só a manga peasant feminina inclui os dedos inteiros.
  const includesHands = genderPrefix === 'female' && config.arms === 'peasant';
  const shortSleeves = config.arms === 'peasant' && genderPrefix === 'male';

  const charRoot = cloneSkinnedObject(baseRawObj);
  charRoot.userData.__isQuaterniusModular = true;
  const athletic = config.physique === 'athletic';
  charRoot.userData.heroFrame = { width: lineage.width * (athletic ? 0.94 : 1), height: lineage.height * (athletic ? 1.035 : 1) };
  charRoot.userData.__alreadyCloned = true;

  // Mapeia os 65 ossos vivos e o container onde ficam os SkinnedMeshes do personagem
  const targetBoneByName = new Map<string, THREE.Bone>();
  const torso = charRoot.getObjectByName('Base_Torso');
  const body = torso instanceof THREE.SkinnedMesh ? torso.skeleton : undefined;
  let meshContainer: THREE.Object3D = charRoot;
  charRoot.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      targetBoneByName.set(obj.name, obj as THREE.Bone);
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      // SkeletonUtils cria uma cópia por malha mesmo quando o GLB usa um único rig.
      if (body && obj instanceof THREE.SkinnedMesh &&
          obj.skeleton.bones.length === body.bones.length &&
          obj.skeleton.bones.every((bone, i) => bone === body.bones[i] &&
            obj.skeleton.boneInverses[i].equals(body.boneInverses[i]))) obj.skeleton = body;
      // Evita que o corpo base do personagem pisque/suma ao correr ou girar a câmera perto do ombro
      obj.frustumCulled = false;
      if (obj.parent) {
        meshContainer = obj.parent;
      }
    }
  });

  // 1. Tom de pele humano (light / dark)
  if (raceMeta.supportsSkinTone && config.skinTone) {
    const texUrl = `${QUATERNIUS_BASE_PATH}/textures/skin_${genderPrefix}_${config.skinTone}.jpg`;
    try {
      const skinTex = await loadModularTexture(texUrl);
      charRoot.traverse((ch) => {
        if (!(ch as THREE.Mesh).isMesh) return;
        const n = ch.name;
        if (!n.startsWith('Base_')) return;
        const mesh = ch as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const next = mats.map((m) => {
          if (!m) return m;
          const c = m.clone() as THREE.MeshStandardMaterial;
          c.userData.__clonedMaterial = true;
          c.map = skinTex;
          c.roughness = 0.68;
          c.metalness = 0.02;
          c.needsUpdate = true;
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? next : next[0];
      });
    } catch {
      // mantem textura embutida
    }
  }

  // 2. Oculta partes do corpo cobertas pela armadura (zero skin clipping!)
  const hasTorso = config.torso && config.torso !== 'none' && config.torso !== 'short';
  const hasArms = config.arms && config.arms !== 'none';
  const hasLegs = config.legs && config.legs !== 'none' && config.legs !== 'short';
  const hasBoots = config.boots && config.boots !== 'none';
  const hasCustomHair = Boolean(config.hair && config.hair !== 'none');

  charRoot.traverse((ch) => {
    if (!(ch as THREE.Mesh).isMesh) return;
    const n = ch.name;
    if (n === 'Base_Head' && ch instanceof THREE.SkinnedMesh) fitHead(ch, !!hasTorso);
    if (n === 'Base_Torso' && hasTorso) ch.visible = false;
    if (n === 'Base_Arms' && hasArms && !shortSleeves) ch.visible = false;
    if (n === 'Base_Hands' && config.arms === 'ranger' && ch instanceof THREE.SkinnedMesh) exposeFingertips(ch);
    if (n === 'Base_Hands' && includesHands) ch.visible = false;
    if (n === 'Base_Legs' && hasLegs && hasBoots) ch.visible = false;
    if (n === 'Base_Feet' && hasBoots) ch.visible = false;
    // Esconde cabelo embutido do elfo/orc quando usa capuz ou cabelo modular
    if (/hair/i.test(n) && (config.hood || hasCustomHair)) ch.visible = false;
    // Esconde chifres do elfo quando pedido ou sob capuz
    if (/horn/i.test(n) && (lineage.id !== 'elf' || config.hideHorns || config.hood || config.adornment === 'antlers')) ch.visible = false;
  });

  // 3. Determina quais pecas precisam ser carregadas de Ranger e Peasant
  const wantedRangerParts = new Set<string>();
  const wantedPeasantParts = new Set<string>();

  if (config.torso === 'ranger') wantedRangerParts.add('Part_Body');
  if (config.torso === 'peasant') wantedPeasantParts.add('Part_Body');
  if (config.arms === 'ranger') wantedRangerParts.add('Part_Arms');
  if (config.arms === 'peasant') wantedPeasantParts.add('Part_Arms');
  if (config.legs === 'ranger') wantedRangerParts.add('Part_Legs');
  if (config.legs === 'peasant') wantedPeasantParts.add('Part_Legs');
  if (config.boots === 'ranger') wantedRangerParts.add('Part_Boots');
  if (config.boots === 'peasant') wantedPeasantParts.add('Part_Boots');

  if (config.hood) wantedRangerParts.add('Part_Hood');
  if (config.pauldrons) wantedRangerParts.add('Part_Pauldrons');
  if (config.belts) wantedRangerParts.add('Part_Belts');
  const limbPlates = isRelic(config.regalia) && config.regalia !== 'obsidian';
  if (config.bracers && (!limbPlates || config.torso === 'short')) wantedRangerParts.add('Part_Bracer');
  if (config.kneepads && (!limbPlates || config.legs === 'short')) wantedRangerParts.add('Part_Kneepads');

  const attachOutfitKit = async (
    kitStyle: 'ranger' | 'peasant',
    partNames: Set<string>,
    variant: 1 | 2 | 3
  ) => {
    if (partNames.size === 0) return;
    const kitUrl = `${QUATERNIUS_BASE_PATH}/outfits/${genderPrefix}_${kitStyle}.glb`;
    const texUrl = `${QUATERNIUS_BASE_PATH}/textures/${kitStyle}_${variant}.jpg`;
    const [kitRaw, variantTex] = await Promise.all([
      loadAssetFn(kitUrl),
      loadModularTexture(texUrl).catch(() => null),
    ]);
    // As peças serão vinculadas ao corpo. Evite clonar todos os ossos e
    // acessórios descartados a cada montagem ou troca de equipamento.
    kitRaw.traverse((ch) => {
      if (!(ch instanceof THREE.SkinnedMesh) || !partNames.has(ch.name)) return;
      const partMesh = ch.clone(false);
      const dye = partMesh.name === 'Part_Body' || partMesh.name === 'Part_Arms'
        ? config.tunicTint : partMesh.name === 'Part_Legs' ? config.legTint : undefined;
      applyMaterialVariant(partMesh, variantTex, dye ? undefined : config.armorTint, config.metallicArmor);
      if (dye) {
        const materials = Array.isArray(partMesh.material) ? partMesh.material : [partMesh.material];
        for (const material of materials) {
          if (material instanceof THREE.MeshStandardMaterial) applyDye(material, dye, 'fabric');
        }
      }
      if (isRelic(config.regalia)) finishRelicPart(partMesh, config.regalia);
      else finishGarment(partMesh, kitStyle, genderPrefix === 'female', !!config.metallicArmor);
      if (genderPrefix === 'male' && kitStyle === 'ranger' && partMesh.name === 'Part_Body') fitRangerCollar(partMesh);
      if (body && (kitStyle === 'ranger' || includesHands) && partMesh.name === 'Part_Arms') fitGloves(partMesh, body);
      rebindSkinnedMeshToTarget(partMesh, targetBoneByName, meshContainer, body);
    });
  };

  // 4. Carrega em paralelo: kits de armadura, cabelo, barba, armas e biblioteca UAL
  const tasks: Promise<unknown>[] = [
    attachOutfitKit('ranger', wantedRangerParts, config.rangerVariant || 1),
    attachOutfitKit('peasant', wantedPeasantParts, config.peasantVariant || 1),
  ];

  const attachHair = (raw: THREE.Object3D) => {
    raw.traverse((ch) => {
      if (ch instanceof THREE.SkinnedMesh) {
        const hair = ch.clone(false);
        const face = charRoot.getObjectByName('Base_Head');
        if (face instanceof THREE.SkinnedMesh) fitHair(hair, face);
        rebindSkinnedMeshToTarget(hair, targetBoneByName, meshContainer, body);
      }
    });
  };
  if (hasCustomHair && !config.hood) {
    const hairOpt = QUATERNIUS_HAIRS.find((h) => h.id === config.hair);
    if (hairOpt?.url) tasks.push(loadAssetFn(hairOpt.url).then(attachHair).catch(() => {}));
  }
  if (config.beard) {
    tasks.push(loadAssetFn(`${QUATERNIUS_BASE_PATH}/hair/hair_beard.glb`).then(attachHair).catch(() => {}));
  }

  const weaponSlots: WeaponAttachmentSlot[] = [];
  const backBone = targetBoneByName.get('spine_03') || targetBoneByName.get('spine_02') || null;

  // Arma da mao direita (vai para hand_r em combate ou spine_03 nas costas fora de combate)
  if (config.rightHandWeapon && config.rightHandWeapon !== 'none') {
    const wOpt = QUATERNIUS_WEAPONS.find((w) => w.id === config.rightHandWeapon);
    const handR =
      wOpt?.kind === 'shield'
        ? targetBoneByName.get('lowerarm_r') || targetBoneByName.get('hand_r')
        : targetBoneByName.get('hand_r');
    if (wOpt && handR) {
      tasks.push(
        loadAssetFn(wOpt.url)
          .then((wRaw) => {
            const slot = createWeaponSlot(wRaw, wOpt, 'right', handR, backBone, config);
            applySlotState(slot, initialDrawn);
            weaponSlots.push(slot);
          })
          .catch(() => {})
      );
    }
  }

  // Escudo (no antebraco lowerarm_l) ou arma secundaria (hand_l) em combate / costas fora de combate
  if (config.leftHandWeapon && config.leftHandWeapon !== 'none') {
    const wOpt = QUATERNIUS_WEAPONS.find((w) => w.id === config.leftHandWeapon);
    const handL =
      wOpt?.kind === 'shield'
        ? targetBoneByName.get('lowerarm_l') || targetBoneByName.get('hand_l')
        : targetBoneByName.get('hand_l');
    if (wOpt && handL) {
      tasks.push(
        loadAssetFn(wOpt.url)
          .then((wRaw) => {
            const slot = createWeaponSlot(wRaw, wOpt, 'left', handL, backBone, config);
            applySlotState(slot, initialDrawn);
            weaponSlots.push(slot);
          })
          .catch(() => {})
      );
    }
  }

  // A ficha e a aparência são independentes. O machado da ficha só aparece
  // durante o golpe e não substitui a arma salva no equipamento.
  let axe: WeaponAttachmentSlot | undefined;
  const rightHand = targetBoneByName.get('hand_r');
  if (sheetAxe && rightHand && !config.rightHandWeapon?.startsWith('axe_')) {
    const option = QUATERNIUS_WEAPONS.find(w => w.id === 'axe_double')!;
    tasks.push(loadAssetFn(option.url).then(raw => {
      axe = createWeaponSlot(raw, option, 'right', rightHand, backBone, config);
      axe.pivot.name = '__sheet_axe';
      axe.pivot.visible = false;
      applySlotState(axe, true);
    }).catch(() => {}));
  }

  // Animacoes UAL1 + UAL2
  let ualBundle: UalBundle | null = null;
  tasks.push(
    loadUalBundle(loadAssetFn).then((b) => {
      ualBundle = b;
    })
  );

  await Promise.all(tasks);

  // O tecido fica comprimido sob a placa rígida. A peça externa recebe
  // o volume completo em attachRegalia.
  const underPlate = isRelic(config.regalia) && config.torso === 'ranger';
  fitPhysique(charRoot, genderPrefix, config.physique, lineage.base, config, underPlate);
  if (genderPrefix === 'female' && config.torso === 'ranger') smoothBodice(charRoot, false, 'Part_Body');
  if (config.torso==='short') smoothBodice(charRoot, !!hasLegs);

  const drinkPivot = new THREE.Group();
  drinkPivot.name = '__modular_held_drink';
  drinkPivot.userData.__modularWeapon = true;
  charRoot.add(drinkPivot);
  const motion = createEquipmentMotion(charRoot, weaponSlots, drinkPivot, initialDrawn);
  let currentDrinkUrl: string | null = null;
  let drinkLoadSeq = 0;
  const setDrink = (url: string | null) => {
    if (url === currentDrinkUrl) return;
    currentDrinkUrl = url;
    const seq = ++drinkLoadSeq;
    drinkPivot.clear();
    if (!url) return;
    void loadAssetFn(url).then(rawCup => {
      if (seq !== drinkLoadSeq) return;
      const cup = cloneSkinnedObject(rawCup);
      cup.traverse(child => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = false;
          child.receiveShadow = true;
          child.frustumCulled = false;
        }
      });
      drinkPivot.add(cup);
    }).catch(() => {
      if (seq === drinkLoadSeq) console.warn('Não foi possível carregar a bebida', url);
    });
  };
  let bowsOnBack = false;
  const weaponHolster: WeaponHolsterControl = {
    restorePose: motion.restore,
    playSip: motion.sip,
    step(dt, yaw, drawn, stowed, animate, drinkUrl, combatWeapon) {
      motion.update(dt, yaw, drawn, animate, drinkUrl, setDrink);
      const showAxe = !!axe && combatWeapon === 'axe' && drawn && !stowed;
      if (axe) axe.pivot.visible = showAxe;
      for (const slot of weaponSlots) {
        const holsterBow = slot.bow && combatWeapon !== undefined;
        slot.pivot.visible = !stowed && !(showAxe && slot.side === -1 && !slot.bow)
          && !(holsterBow && !slot.backBone);
        if (slot.bow && drawn && (holsterBow !== bowsOnBack || (holsterBow && slot.pivot.parent !== slot.backBone))) {
          applySlotState(slot, !holsterBow);
        }
      }
      bowsOnBack = combatWeapon !== undefined;
    },
  };
  charRoot.userData.weaponHolster = weaponHolster;

  if (ualBundle) {
    const retargeted = buildRetargetedClips(ualBundle, charRoot, axe ? { ...config, rightHandWeapon: 'axe_double' } : config);
    if (retargeted.length > 0) {
      charRoot.userData.animations = retargeted;
    }
  }

  // Acabamento final estilo RuneScape: Dragonwilds em cabelos, barbas e peles (elfo/orc)
  charRoot.traverse((ch) => {
    if (!(ch as THREE.Mesh).isMesh || ch.userData?.__modularWeapon) return;
    const mesh = ch as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const nextMats = mats.map((m) => {
      if (!m || !(m instanceof THREE.MeshStandardMaterial)) return m;
      if (m.userData?.__dragonwildsRim) return m;
      const c = m.clone();
      c.userData.__clonedMaterial = true;
      c.roughness = Math.max(0.62, c.roughness || 0.72);
      c.metalness = Math.min(0.12, c.metalness || 0.04);
      if (c.map) c.map.anisotropy = 8;
      const hair = /hair|beard|brow/i.test(mesh.name);
      const eyes = /eyes/i.test(mesh.name);
      const skin = mesh.name.startsWith('Base_');
      if (eyes) {
        c.roughness = 0.27;
        if (lineage.base === 'orc') finishOrcEyes(c, genderPrefix === 'female');
        if (lineage.eyes) c.emissive.set(lineage.eyes).multiplyScalar(0.18);
      }
      applySkylight(c, hair ? 0.32 : 0.21);
      if (hair) applyDye(c, config.hairTint || lineage.hair, 'hair');
      if (skin) {
        c.roughnessMap = null;
        c.metalnessMap = null;
        c.roughness = 0.73;
        c.normalScale.setScalar(0.47);
        applyDye(c, lineage.skin, 'skin');
        if (mesh.name === 'Base_Head' && lineage.base === 'elf') {
          finishElfBrows(c, genderPrefix === 'female', config.hairTint || lineage.hair);
        }
        fitShortPieces(c, mesh.name, config);
      }
      if (skin || hair || eyes) softenPortrait(c, eyes ? 'eye' : hair ? 'hair' : 'skin');
      if (mesh.name === 'Base_Legs' && hasBoots && !hasLegs) tuckCalves(mesh);
      if (mesh.name === 'Base_Arms' && shortSleeves) trimCoveredSkin(c, 'arms');
      if (mesh.name === 'Base_Legs' && hasLegs && !hasBoots) trimCoveredSkin(c, 'legs');
      c.needsUpdate = true;
      return c;
    });
    mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
  });

  charRoot.traverse(part => {
    if (part instanceof THREE.SkinnedMesh && part.visible && /^(Base|Part)_Arms$/.test(part.name)) {
      preserveElbows(part);
    }
  });
  attachOrnaments(charRoot, targetBoneByName, config);
  attachRegalia(charRoot, targetBoneByName, config);
  charRoot.traverse(part => {
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial &&
        part.material.userData.__heroOrnament) applySkylight(part.material, .18);
  });
  return charRoot;
}

export function isQuaterniusUalMonsterUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    url.includes('/models/quaternius/monsters/imp.glb') ||
    url.includes('/models/quaternius/monsters/puglin.glb')
  );
}

/**
 * Aplica as 28 animacoes da Universal Animation Library em monstros Quaternius
 * do Bestiary (Imp, Puglin) que usam o mesmo rig humanoide universal.
 */
export async function attachUalAnimationsToMonster(
  baseRawObj: THREE.Object3D,
  loadAssetFn: (url: string) => Promise<THREE.Object3D>
): Promise<THREE.Object3D> {
  const monsterRoot = cloneSkinnedObject(baseRawObj);
  monsterRoot.userData.__isQuaterniusModular = true;
  monsterRoot.userData.__alreadyCloned = true;
  const ualBundle = await loadUalBundle(loadAssetFn);
  if (ualBundle) {
    const retargeted = buildRetargetedClips(ualBundle, monsterRoot, {});
    if (retargeted.length > 0) {
      monsterRoot.userData.animations = retargeted;
    }
  }
  return monsterRoot;
}
