import type {
  BaseStyle,
  FootprintSize,
  InventoryItem,
  MiniFinish,
  ModelFormat,
  ModularEquipmentConfig,
  PickupItemData,
  RigConfig,
} from '../types/vtt';
import { summerOutfits } from '../engine/outfits';
import { capes, capeStyles } from '../engine/capeCatalog';
import { RELIC_ARMOR } from '../engine/heroLineages';
import { ARROW } from './archery';
import {
  getRaceUrl,
  QUATERNIUS_BASE_PATH,
  QUATERNIUS_PRESETS,
  QUATERNIUS_WEAPONS,
  RELIC_WEAPONS,
} from '../engine/modularCharacter';

export type CatalogCategory =
  | 'home'
  | 'dungeon'
  | 'tavern'
  | 'nature'
  | 'item'
  | 'character'
  | 'monster';

export interface CuratedAssetItem {
  id: string;
  name: string;
  title: string;
  description: string;
  category: CatalogCategory;
  format: ModelFormat;
  url: string;
  previewUrl?: string;
  footprint: FootprintSize;
  scaleMultiplier: number;
  fixZUp: boolean;
  modelRotX?: number;
  modelRotY?: number;
  modelRotZ?: number;
  showBase: boolean;
  baseStyle: BaseStyle;
  color: string;
  finish: MiniFinish;
  isPropOnly: boolean;
  collision: boolean;
  collisionWidth: number;
  collisionDepth: number;
  autoRig?: boolean;
  nativeNormalized?: boolean;
  rigConfig?: RigConfig | null;
  modularEquipment?: ModularEquipmentConfig | null;
  pickupItem?: PickupItemData | null;
  sourceLabel: string;
}

export type CatalogHomologationOverride = Partial<
  Pick<
    CuratedAssetItem,
    | 'name'
    | 'title'
    | 'description'
    | 'footprint'
    | 'scaleMultiplier'
    | 'fixZUp'
    | 'modelRotX'
    | 'modelRotY'
    | 'modelRotZ'
    | 'showBase'
    | 'baseStyle'
    | 'finish'
    | 'collision'
    | 'collisionWidth'
    | 'collisionDepth'
    | 'autoRig'
    | 'rigConfig'
  >
>;

export const CATALOG_OVERRIDES_STORAGE_KEY = 'rpg_vtt_catalog_homologation_v1';

function makePropItem(
  id: string,
  name: string,
  category: Exclude<CatalogCategory, 'character' | 'monster'>,
  relPath: string,
  opts: {
    description?: string;
    footprint?: FootprintSize;
    scaleMultiplier?: number;
    collision?: boolean;
    collisionWidth?: number;
    collisionDepth?: number;
    color?: string;
    modelRotX?: number;
    pickupItem?: PickupItemData;
  } = {}
): CuratedAssetItem {
  const fp = opts.footprint ?? 1;
  const catColors: Record<typeof category, string> = {
    tavern: '#d97706',
    home: '#f59e0b',
    dungeon: '#64748b',
    nature: '#10b981',
    item: '#eab308',
  };
  return {
    id,
    name,
    title: name,
    description: opts.description || `${name} — objeto 3D estilizado Quaternius (CC0).`,
    category,
    format: 'glb',
    url: `${QUATERNIUS_BASE_PATH}/${relPath}`,
    footprint: fp,
    scaleMultiplier: opts.scaleMultiplier ?? 1,
    fixZUp: false,
    modelRotX: opts.modelRotX ?? 0,
    modelRotY: 0,
    modelRotZ: 0,
    showBase: false,
    baseStyle: 'cobble',
    color: opts.color || catColors[category],
    finish: 'original',
    isPropOnly: true,
    collision: opts.collision ?? true,
    collisionWidth: opts.collisionWidth ?? fp,
    collisionDepth: opts.collisionDepth ?? fp,
    autoRig: false,
    nativeNormalized: !opts.modelRotX,
    rigConfig: null,
    pickupItem: opts.pickupItem ?? null,
    sourceLabel: 'Quaternius (CC0)',
  };
}

function makePickupItem(
  id: string,
  name: string,
  relPath: string,
  pickup: Omit<PickupItemData, 'modelUrl'>,
  opts: { color?: string; scaleMultiplier?: number; modelRotX?: number } = {}
): CuratedAssetItem {
  const url = `${QUATERNIUS_BASE_PATH}/${relPath}`;
  return makePropItem(id, name, 'item', relPath, {
    footprint: 0.5,
    scaleMultiplier: opts.scaleMultiplier ?? 0.9,
    collision: false,
    color: opts.color || '#f59e0b',
    modelRotX: opts.modelRotX ?? (pickup.kind === 'weapon' || pickup.kind === 'shield' ? 90 : 0),
    description:
      pickup.description ||
      `${name} — item pegável no chão! Aproxime seu personagem e aperte Enter para pegar.`,
    pickupItem: {
      ...pickup,
      modelUrl: url,
    },
  });
}

function makeMonsterItem(
  id: string,
  name: string,
  relPath: string,
  opts: {
    description: string;
    footprint?: FootprintSize;
    scaleMultiplier?: number;
    color?: string;
    modularEquipment?: ModularEquipmentConfig;
  }
): CuratedAssetItem {
  const fp = opts.footprint ?? 1;
  return {
    id,
    name,
    title: `${name} (Monstro)`,
    description: opts.description,
    category: 'monster',
    format: 'glb',
    url: `${QUATERNIUS_BASE_PATH}/${relPath}`,
    footprint: fp,
    scaleMultiplier: opts.scaleMultiplier ?? 1,
    fixZUp: false,
    modelRotX: 0,
    modelRotY: 0,
    modelRotZ: 0,
    showBase: true,
    baseStyle: 'magma',
    color: opts.color || '#ef4444',
    finish: 'original',
    isPropOnly: false,
    collision: true,
    collisionWidth: fp,
    collisionDepth: fp,
    autoRig: false,
    nativeNormalized: true,
    rigConfig: null,
    modularEquipment: opts.modularEquipment ?? null,
    sourceLabel: 'Quaternius Bestiary (CC0)',
  };
}

const HERO_ITEMS: CuratedAssetItem[] = QUATERNIUS_PRESETS.map((preset) => ({
  id: preset.id,
  name: preset.name,
  title: `${preset.name} (Modular)`,
  description: preset.description,
  category: 'character',
  format: 'glb',
  url: getRaceUrl(preset.config.race),
  footprint: 1,
  scaleMultiplier: 1,
  fixZUp: false,
  modelRotX: 0,
  modelRotY: 0,
  modelRotZ: 0,
  showBase: true,
  baseStyle: 'rune',
  color: preset.color,
  finish: 'original',
  isPropOnly: false,
  collision: true,
  collisionWidth: 1,
  collisionDepth: 1,
  autoRig: false,
  nativeNormalized: true,
  rigConfig: null,
  modularEquipment: { ...preset.config },
  sourceLabel: 'Quaternius Modular (CC0)',
}));

const MONSTER_ITEMS: CuratedAssetItem[] = [
  makeMonsterItem('q-monster-imp', 'Diabrete (Imp)', 'monsters/imp.glb', {
    description: 'Diabrete de masmorra com animações nativas de corrida, ataque e morte.',
    color: '#dc2626',
  }),
  makeMonsterItem('q-monster-puglin', 'Goblin (Puglin)', 'monsters/puglin.glb', {
    description: 'Criatura goblin de caverna com animações nativas Quaternius.',
    color: '#65a30d',
  }),
  makeMonsterItem('q-monster-skeleton', 'Esqueleto Guerreiro', 'monsters/skeleton.glb', {
    description: 'Esqueleto morto-vivo com animações nativas de caminhada e ataque.',
    color: '#cbd5e1',
  }),
  makeMonsterItem('q-monster-dragon', 'Dragão Ancião', 'monsters/dragon.glb', {
    description: 'Dragão colossal de escamas escuras, asas amplas verde-douradas, cauda articulada e sopro incandescente.',
    footprint: 4,
    scaleMultiplier: 1.1,
    color: '#394334',
  }),
  makeMonsterItem('q-monster-slime', 'Slime', 'monsters/slime.glb', {
    description: 'Geleia / Slime de masmorra animado.',
    color: '#22c55e',
  }),
  makeMonsterItem('q-monster-bat', 'Morcego Gigante', 'monsters/bat.glb', {
    description: 'Morcego gigante de caverna com animação de voo e ataque.',
    color: '#7c3aed',
  }),
  makeMonsterItem('q-monster-orc-raider', 'Orc Saqueador (Modular)', 'characters/orc_male.glb', {
    description: 'Orc inimigo modular com machado e escudo — equipamento pode ser trocado.',
    color: '#991b1b',
    modularEquipment: {
      race: 'orc_male',
      torso: 'ranger',
      arms: 'none',
      legs: 'ranger',
      boots: 'ranger',
      pauldrons: true,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 2,
      armorTint: '#8b2e2e',
      rightHandWeapon: 'axe_battle',
      leftHandWeapon: 'shield_round_2',
    },
  }),
  makeMonsterItem('q-monster-dark-knight', 'Cavaleiro Renegado (Modular)', 'characters/human_male.glb', {
    description: 'Inimigo em armadura negra com capuz e foice sombria — totalmente modular.',
    color: '#4c1d95',
    modularEquipment: {
      race: 'human_male',
      torso: 'ranger',
      arms: 'ranger',
      legs: 'ranger',
      boots: 'ranger',
      hood: true,
      pauldrons: true,
      belts: true,
      bracers: true,
      kneepads: true,
      rangerVariant: 2,
      metallicArmor: true,
      armorTint: '#2d333f',
      rightHandWeapon: 'scythe',
      leftHandWeapon: 'none',
    },
  }),
];

const TAVERN_ITEMS: CuratedAssetItem[] = [
  makePropItem('q-tavern-table', 'Mesa Grande de Taverna', 'tavern', 'props/table_large.glb', { footprint: 2, collisionWidth: 2, collisionDepth: 1, description: 'Mesa rústica de madeira para taverna ou salão.' }),
  makePropItem('q-tavern-chair', 'Cadeira de Madeira', 'tavern', 'props/chair.glb', { footprint: 1, scaleMultiplier: 0.72, collision: true, collisionWidth: 0.56, collisionDepth: 0.56 }),
  makePropItem('q-tavern-bench', 'Banco de Taverna', 'tavern', 'props/bench.glb', { footprint: 1, scaleMultiplier: 0.9, collision: true, collisionWidth: 1.12, collisionDepth: 0.4 }),
  makePropItem('q-tavern-stool', 'Banqueta', 'tavern', 'props/stool.glb', { footprint: 0.5, scaleMultiplier: 0.9, collision: true, collisionWidth: 0.42, collisionDepth: 0.42 }),
  makePropItem('q-tavern-barrel', 'Barril de Madeira', 'tavern', 'props/barrel.glb', { footprint: 1, scaleMultiplier: 0.78 }),
  makePropItem('q-tavern-barrel-apples', 'Barril de Maçãs', 'tavern', 'props/barrel_apples.glb', { footprint: 1, scaleMultiplier: 0.8 }),
  makePropItem('q-tavern-barrel-holder', 'Suporte de Barril', 'tavern', 'props/barrel_holder.glb', { footprint: 1, scaleMultiplier: 0.85 }),
  makePropItem('q-tavern-crate-wood', 'Caixote de Madeira', 'tavern', 'props/crate_wooden.glb', { footprint: 1, scaleMultiplier: 0.78 }),
  makePropItem('q-tavern-crate-metal', 'Caixote Reforçado', 'tavern', 'props/crate_metal.glb', { footprint: 1, scaleMultiplier: 0.78 }),
  makePropItem('q-tavern-shelf-bottles', 'Prateleira de Bebidas', 'tavern', 'props/shelf_bottles.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  makePropItem('q-tavern-candlestick', 'Candelabro Triplo', 'tavern', 'props/candlestick.glb', { footprint: 0.5, scaleMultiplier: 0.85, collision: true, collisionWidth: 0.5, collisionDepth: 0.5 }),
  makePropItem('q-tavern-chandelier', 'Lustre Medieval', 'tavern', 'props/chandelier.glb', { footprint: 1, collision: false }),
  makePropItem('q-tavern-lantern', 'Lanterna de Parede', 'tavern', 'props/lantern_wall.glb', { footprint: 0.5, collision: false }),
  makePropItem('q-tavern-mug', 'Caneca de Hidromel', 'tavern', 'props/mug.glb', {
    footprint: 0.5,
    scaleMultiplier: 0.6,
    collision: false,
    color: '#d97706',
    pickupItem: {
      kind: 'potion_hp',
      healHp: 12,
      modelUrl: `${QUATERNIUS_BASE_PATH}/props/mug.glb`,
      description: 'Hidromel gelado da taverna. Recupera +12 PV ao beber!',
    },
  }),
  makePropItem('q-tavern-chalice', 'Cálice de Vinho Élfico', 'tavern', 'props/chalice.glb', {
    footprint: 0.5,
    scaleMultiplier: 0.6,
    collision: false,
    color: '#a855f7',
    pickupItem: {
      kind: 'potion_mp',
      healHp: 18,
      modelUrl: `${QUATERNIUS_BASE_PATH}/props/chalice.glb`,
      description: 'Vinho nobre envelhecido. Recupera +18 PV e renova o vigor!',
    },
  }),
  makePropItem('q-tavern-potion-red', 'Poção de Vida', 'tavern', 'props/potion_red.glb', {
    footprint: 0.5,
    scaleMultiplier: 0.55,
    collision: false,
    color: '#ef4444',
    pickupItem: { kind: 'potion_hp', healHp: 15, modelUrl: `${QUATERNIUS_BASE_PATH}/props/potion_red.glb`, description: 'Restaura +15 PV ao beber.' },
  }),
  makePropItem('q-tavern-potion-blue', 'Poção de Mana', 'tavern', 'props/potion_blue.glb', {
    footprint: 0.5,
    scaleMultiplier: 0.55,
    collision: false,
    color: '#3b82f6',
    pickupItem: { kind: 'potion_mp', healHp: 5, modelUrl: `${QUATERNIUS_BASE_PATH}/props/potion_blue.glb`, description: 'Elixir arcano restaurador (+5 PV / energia).' },
  }),
  makePropItem('q-tavern-coins', 'Pilha de Moedas', 'tavern', 'props/coin_pile.glb', {
    footprint: 0.5,
    scaleMultiplier: 0.65,
    collision: false,
    color: '#eab308',
    pickupItem: { kind: 'coins', coins: 50, modelUrl: `${QUATERNIUS_BASE_PATH}/props/coin_pile.glb`, description: '50 moedas de ouro.' },
  }),
  makePropItem('q-tavern-banner', 'Estandarte Medieval', 'tavern', 'props/banner.glb', { footprint: 1, scaleMultiplier: 1.15, collision: false }),
  makePropItem('q-tavern-stall', 'Barraca de Mercado', 'tavern', 'props/market_stall.glb', { footprint: 2, collisionWidth: 2, collisionDepth: 1, description: 'Barraca de feira/comerciante medieval.' }),
  {
    ...makePropItem('proc-campfire', 'Fogueira com Espeto', 'tavern', 'props/candlestick.glb', {
      footprint: 1, collision: true, collisionWidth: 1.3, collisionDepth: 1.3, color: '#f97316',
      description: 'Fogueira de pedras e lenha com espeto giratório para assar carne, aves e peixes.',
    }),
    format: 'builtin',
    url: 'proc:campfire',
    sourceLabel: 'Procedural 3D',
  },
  {
    ...makePropItem('proc-brazier', 'Braseiro de Ferro Aceso', 'tavern', 'props/candlestick.glb', {
      footprint: 1,
      scaleMultiplier: 1.0,
      collision: true,
      collisionWidth: 0.7,
      collisionDepth: 0.7,
      color: '#f97316',
      description: 'Braseiro medieval aceso com chama animada e luz quente (selecionável e movível).',
    }),
    format: 'builtin',
    url: 'proc:brazier',
    sourceLabel: 'Procedural 3D',
  },
];

const HOME_ITEMS: CuratedAssetItem[] = [
  makePropItem('q-house-cottage', 'Casa Medieval (Chalé Completo)', 'home', 'village/house_cottage.glb', {
    footprint: 3,
    scaleMultiplier: 1.45,
    collisionWidth: 3,
    collisionDepth: 3,
    description: 'Chalé medieval completo com telhado de telhas, porta, janelas e chaminé.',
  }),
  makePropItem('q-house-tavern', 'Taverna Medieval (2 Andares)', 'home', 'village/house_tavern.glb', {
    footprint: 4,
    scaleMultiplier: 1.38,
    collisionWidth: 3,
    collisionDepth: 4,
    description: 'Taverna/pousada medieval completa de 2 andares com base de pedra e telhado.',
  }),
  makePropItem('q-house-blacksmith', 'Forja do Ferreiro (Completa)', 'home', 'village/house_blacksmith.glb', {
    footprint: 3,
    scaleMultiplier: 1.45,
    collisionWidth: 3,
    collisionDepth: 3,
    description: 'Casa/forja medieval de pedra com arco aberto na frente e chaminé.',
  }),
  makePropItem('q-house-tower', 'Torre de Vigia (Pedra 2 Andares)', 'home', 'village/house_tower.glb', {
    footprint: 3,
    scaleMultiplier: 1.55,
    collisionWidth: 3,
    collisionDepth: 3,
    description: 'Torre de vigia medieval de pedra com 2 andares e telhado.',
  }),
  makePropItem('q-home-wall-plaster', 'Parede Medieval (Reboco)', 'home', 'village/wall_plaster.glb', { footprint: 2, scaleMultiplier: 1.36, collisionWidth: 2, collisionDepth: 0.5 }),
  makePropItem('q-home-wall-door', 'Parede com Porta', 'home', 'village/wall_plaster_door.glb', { footprint: 2, scaleMultiplier: 1.36, collision: false }),
  makePropItem('q-home-wall-window', 'Parede com Janela', 'home', 'village/wall_plaster_window.glb', { footprint: 2, scaleMultiplier: 1.36, collisionWidth: 2, collisionDepth: 0.5 }),
  makePropItem('q-home-wall-brick', 'Parede de Tijolos', 'home', 'village/wall_brick.glb', { footprint: 2, scaleMultiplier: 1.36, collisionWidth: 2, collisionDepth: 0.5 }),
  makePropItem('q-home-wall-arch', 'Arco de Pedra da Vila', 'home', 'village/wall_arch.glb', { footprint: 2, scaleMultiplier: 1.31, collision: false }),
  makePropItem('q-home-door-round', 'Porta de Madeira', 'home', 'village/door_round.glb', { footprint: 1, scaleMultiplier: 1.66, collision: false }),
  makePropItem('q-home-stairs-ext', 'Escada Externa', 'home', 'village/stairs_exterior.glb', { footprint: 2, collision: false }),
  makePropItem('q-home-stairs-int', 'Escada Interna com Corrimão', 'home', 'village/stairs_interior.glb', { footprint: 2, collision: false }),
  makePropItem('q-home-wagon', 'Carroça Medieval', 'home', 'village/wagon.glb', { footprint: 2, collisionWidth: 2, collisionDepth: 1 }),
  makePropItem('q-home-fence-wood', 'Cerca de Madeira', 'home', 'village/fence_wood.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  makePropItem('q-home-fence-iron', 'Grade Ornamental de Ferro', 'home', 'village/fence_iron.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  makePropItem('q-home-chimney', 'Chaminé de Pedra', 'home', 'village/chimney.glb', { footprint: 1, scaleMultiplier: 1.25 }),
  {
    ...makePropItem('proc-fireplace', 'Lareira de Pedra Acesa', 'home', 'village/chimney.glb', {
      footprint: 1,
      scaleMultiplier: 1.35,
      collision: true,
      collisionWidth: 1.3,
      collisionDepth: 0.8,
      color: '#ea580c',
      description: 'Lareira medieval de pedra com fogo animado, luz quente e encaixe automático na parede.',
    }),
    format: 'builtin',
    url: 'proc:fireplace',
    sourceLabel: 'Procedural 3D',
  },
  makePropItem('q-home-balcony', 'Sacada de Madeira', 'home', 'village/balcony.glb', { footprint: 2, collision: false }),
  makePropItem('q-home-floor-brick', 'Piso de Pedra da Vila', 'home', 'village/floor_brick.glb', { footprint: 2, collision: false }),
  makePropItem('q-home-floor-wood', 'Piso de Madeira Escura', 'home', 'village/floor_wood.glb', { footprint: 2, collision: false }),
  makePropItem('q-home-bed', 'Cama de Madeira', 'home', 'props/bed.glb', { footprint: 2, scaleMultiplier: 0.9, collisionWidth: 1, collisionDepth: 2, description: 'Cama medieval para descanso em pousadas e casas.' }),
  makePropItem('q-home-cabinet', 'Armário / Guarda-Roupa', 'home', 'props/cabinet.glb', { footprint: 1, scaleMultiplier: 1.1 }),
  makePropItem('q-home-bookcase', 'Estante de Livros', 'home', 'props/bookcase.glb', { footprint: 1, scaleMultiplier: 1.15 }),
  makePropItem('q-home-workbench', 'Bancada de Trabalho', 'home', 'props/workbench.glb', { footprint: 2, scaleMultiplier: 0.9, collisionWidth: 2, collisionDepth: 1 }),
  makePropItem('q-home-anvil', 'Bigorna de Ferreiro', 'home', 'props/anvil.glb', { footprint: 1, scaleMultiplier: 0.8 }),
  makePropItem('q-home-cauldron', 'Caldeirão', 'home', 'props/cauldron.glb', { footprint: 1, scaleMultiplier: 0.8 }),
  makePropItem('q-home-weapon-stand', 'Suporte de Armas', 'home', 'props/weapon_stand.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  {
    id: 'q-home-dummy',
    name: 'Boneco de Treino',
    title: 'Boneco de Treino (Combate)',
    category: 'monster',
    description: 'Boneco de treino alvo de combate (500 PV, CA 10) para treinar ataques, habilidades e postura.',
    format: 'glb',
    url: `${QUATERNIUS_BASE_PATH}/props/training_dummy.glb`,
    footprint: 1,
    scaleMultiplier: 1.05,
    fixZUp: false,
    showBase: false,
    baseStyle: 'cobble',
    color: '#d97706',
    finish: 'original',
    isPropOnly: false,
    collision: true,
    collisionWidth: 1,
    collisionDepth: 1,
    nativeNormalized: true,
    sourceLabel: 'Quaternius CC0',
  },
];

const DUNGEON_ITEMS: CuratedAssetItem[] = [
  makePropItem('q-dungeon-arch', 'Arco de Masmorra', 'dungeon', 'dungeon/arch.glb', { footprint: 2, scaleMultiplier: 1.1, collision: false }),
  makePropItem('q-dungeon-arch-door', 'Porta de Masmorra', 'dungeon', 'dungeon/arch_door.glb', { footprint: 2, scaleMultiplier: 1.1 }),
  makePropItem('q-dungeon-arch-bars', 'Grade de Prisão', 'dungeon', 'dungeon/arch_bars.glb', { footprint: 2, scaleMultiplier: 1.1 }),
  makePropItem('q-dungeon-column', 'Coluna de Pedra', 'dungeon', 'dungeon/column.glb', { footprint: 1, scaleMultiplier: 1.25 }),
  makePropItem('q-dungeon-wall', 'Parede de Masmorra', 'dungeon', 'dungeon/wall_decorative.glb', { footprint: 2, scaleMultiplier: 1.1, collisionWidth: 2, collisionDepth: 0.5 }),
  makePropItem('q-dungeon-stairs', 'Escada de Pedra', 'dungeon', 'dungeon/stairs_stone.glb', { footprint: 2, collision: false }),
  makePropItem('q-dungeon-trapdoor', 'Alçapão Secreto', 'dungeon', 'dungeon/trapdoor.glb', { footprint: 1, scaleMultiplier: 0.9, collision: false }),
  makePropItem('q-dungeon-spikes', 'Armadilha de Espinhos', 'dungeon', 'dungeon/trap_spikes.glb', { footprint: 1, scaleMultiplier: 0.9, collision: false, color: '#dc2626' }),
  makePropItem('q-dungeon-pedestal', 'Pedestal / Altar', 'dungeon', 'dungeon/pedestal.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  makePropItem('q-dungeon-statue', 'Estátua Antiga', 'dungeon', 'dungeon/statue_horse.glb', { footprint: 2, scaleMultiplier: 1.15 }),
  makePropItem('q-dungeon-chest-wood', 'Baú de Madeira', 'dungeon', 'props/chest_wood.glb', { footprint: 1, scaleMultiplier: 0.85, color: '#d97706' }),
  makePropItem('q-dungeon-chest-gold', 'Baú do Tesouro', 'dungeon', 'dungeon/chest_gold.glb', { footprint: 1, scaleMultiplier: 0.85, color: '#eab308' }),
  makePropItem('q-dungeon-cage', 'Gaiola de Ferro', 'dungeon', 'props/cage.glb', { footprint: 1, scaleMultiplier: 0.95 }),
  makePropItem('q-dungeon-skull', 'Crânio', 'dungeon', 'dungeon/skull.glb', { footprint: 0.5, scaleMultiplier: 0.65, collision: false }),
  makePropItem('q-dungeon-cobweb', 'Teia de Aranha', 'dungeon', 'dungeon/cobweb.glb', { footprint: 1, collision: false }),
  makePropItem('q-dungeon-swords', 'Espadas na Parede', 'dungeon', 'dungeon/sword_mount.glb', { footprint: 1, collision: false }),
];

const NATURE_ITEMS: CuratedAssetItem[] = [
  makePropItem('q-nature-tree-1', 'Árvore Frondosa I', 'nature', 'nature/tree_1.glb', { footprint: 2, scaleMultiplier: 1.35, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-tree-2', 'Árvore Frondosa II', 'nature', 'nature/tree_2.glb', { footprint: 2, scaleMultiplier: 1.35, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-pine-1', 'Pinheiro I', 'nature', 'nature/pine_1.glb', { footprint: 2, scaleMultiplier: 1.4, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-pine-2', 'Pinheiro II', 'nature', 'nature/pine_2.glb', { footprint: 2, scaleMultiplier: 1.4, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-twisted', 'Árvore Retorcida (Sombria)', 'nature', 'nature/twisted_tree.glb', { footprint: 2, scaleMultiplier: 1.35, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-dead', 'Árvore Seca', 'nature', 'nature/dead_tree.glb', { footprint: 2, scaleMultiplier: 1.3, collisionWidth: 1, collisionDepth: 1 }),
  makePropItem('q-nature-bush', 'Arbusto', 'nature', 'nature/bush.glb', { footprint: 1, scaleMultiplier: 0.9, collision: true, collisionWidth: 0.8, collisionDepth: 0.8 }),
  makePropItem('q-nature-bush-flowers', 'Arbusto com Flores', 'nature', 'nature/bush_flowers.glb', { footprint: 1, scaleMultiplier: 0.9, collision: true, collisionWidth: 0.8, collisionDepth: 0.8 }),
  makePropItem('q-nature-rock-1', 'Rocha Grande I', 'nature', 'nature/rock_1.glb', { footprint: 1, scaleMultiplier: 1.0 }),
  makePropItem('q-nature-rock-2', 'Rocha Grande II', 'nature', 'nature/rock_2.glb', { footprint: 2, scaleMultiplier: 1.05 }),
  makePropItem('q-nature-mushroom', 'Cogumelos da Floresta', 'nature', 'nature/mushroom.glb', { footprint: 0.5, scaleMultiplier: 0.75, collision: false }),
  makePropItem('q-nature-fern', 'Samambaia', 'nature', 'nature/fern.glb', { footprint: 1, scaleMultiplier: 0.85, collision: false }),
  makePropItem('q-nature-flowers', 'Grupo de Flores', 'nature', 'nature/flowers.glb', { footprint: 1, scaleMultiplier: 0.85, collision: false }),
  makePropItem('q-nature-rock-path', 'Caminho de Pedras', 'nature', 'nature/rock_path.glb', { footprint: 1, scaleMultiplier: 1.0, collision: false }),
  {
    ...makePropItem('proc-fishing-rod', 'Suporte com Varas de Pesca', 'nature', 'props/fishing_rod.glb', {
      footprint: 1, scaleMultiplier: 1.0, collision: false,
      description: 'Suporte de madeira com duas varas, linhas, molinetes e boias coloridas.',
    }),
    format: 'builtin', url: 'proc:fishing_rod', sourceLabel: 'Procedural 3D',
  },
  {
    ...makePropItem('proc-fish-basket', 'Cesto de Peixes Frescos', 'nature', 'props/fish_basket.glb', {
      footprint: 1, scaleMultiplier: 1.0, collision: false,
      description: 'Cesto de madeira trançada com peixes recém-pescados à mostra.',
    }),
    format: 'builtin', url: 'proc:fish_basket', sourceLabel: 'Procedural 3D',
  },
  {
    ...makePropItem('proc-fishing-net', 'Rede de Pesca no Suporte', 'nature', 'props/fishing_net.glb', {
      footprint: 1, scaleMultiplier: 1.0, collision: false,
      description: 'Rede de corda montada em uma armação de madeira no píer.',
    }),
    format: 'builtin', url: 'proc:fishing_net', sourceLabel: 'Procedural 3D',
  },
  {
    ...makePropItem('proc-reeds', 'Juncos da Margem', 'nature', 'nature/reeds.glb', {
      footprint: 1, scaleMultiplier: 1.0, collision: false,
      description: 'Touceira de juncos e taboas para decorar lagoas e margens de rios.',
    }),
    format: 'builtin', url: 'proc:reeds', sourceLabel: 'Procedural 3D',
  },
  makePropItem('ambient-butterflies', '🦋 Borboletas Voando', 'nature', 'nature/flowers.glb', { footprint: 1, scaleMultiplier: 0.55, collision: false, color: '#f0cf82' }),
  makePropItem('ambient-birds', '🐦 Pássaros Pequenos Voando', 'nature', 'nature/bush_flowers.glb', { footprint: 1, scaleMultiplier: 0.55, collision: false, color: '#7dd3fc' }),
];

const LOOT_ITEMS: CuratedAssetItem[] = [
  // Poções & Tesouro
  makePickupItem('q-item-potion-hp', 'Poção de Vida (+15 PV)', 'props/potion_red.glb', { kind: 'potion_hp', healHp: 15, description: 'Beber na mochila restaura 15 PV.' }, { color: '#ef4444', scaleMultiplier: 0.6 }),
  makePickupItem('q-item-potion-hp-big', 'Poção de Vida Maior (+30 PV)', 'props/potion_red.glb', { kind: 'potion_hp', healHp: 30, description: 'Poção potente que restaura 30 PV.' }, { color: '#dc2626', scaleMultiplier: 0.78 }),
  makePickupItem('q-item-potion-mp', 'Poção de Mana', 'props/potion_blue.glb', { kind: 'potion_mp', healHp: 5, description: 'Elixir mágico restaurador.' }, { color: '#3b82f6', scaleMultiplier: 0.6 }),
  makePickupItem('q-item-coins-50', 'Tesouro: 50 Moedas de Ouro', 'props/coin_pile.glb', { kind: 'coins', coins: 50, description: 'Adiciona 50 PO ao personagem.' }, { color: '#eab308', scaleMultiplier: 0.7 }),
  {
    ...makePickupItem('q-item-arrow-skull', ARROW.name, 'weapons/arrow_skull.glb', {
      kind: ARROW.kind,
      description: 'Munição para qualquer arco. O Arco da Cripta adiciona uma caveira à ponta.',
    }, { scaleMultiplier: 0.75, modelRotX: 90 }),
    title: 'Flecha de Caça · Cripta',
    sourceLabel: 'Forja de relíquias',
  },
  makePickupItem('q-item-staff-astral', 'Cajado do Astrolábio', 'weapons/staff_astral.glb', {
    kind: 'weapon', weaponId: 'staff_astral', description: 'Conjura fogo, água, vento e veneno.',
  }),
  makePickupItem('q-item-staff-ruby', 'Cajado de Rubi', 'weapons/staff_ruby.glb', {
    kind: 'weapon', weaponId: 'staff_ruby', description: 'Conjura fogo, água, vento e veneno.',
  }),
  ...RELIC_WEAPONS.map(weapon => ({
    ...makePickupItem('q-item-' + weapon.id, weapon.label, 'weapons/' + weapon.id + '.glb', {
      kind: weapon.kind === 'shield' ? 'shield' : 'weapon',
      weaponId: weapon.id,
      description: weapon.kind === 'bow'
        ? 'Dispara flechas de caça com pontas de caveira.'
        : weapon.label + ' — equipamento modular.',
    }),
    sourceLabel: 'Forja de relíquias',
  })),
  // Armas pegáveis no chão
  makePickupItem('q-item-sword-iron', 'Espada Longa (Item)', 'weapons/sword_iron.glb', { kind: 'weapon', weaponId: 'sword_iron', description: 'Espada longa de aço — equipa na mão ao pegar.' }, { color: '#94a3b8', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-sword-broad', 'Espada Larga (Item)', 'weapons/sword_broad.glb', { kind: 'weapon', weaponId: 'sword_broad', description: 'Espada larga de combate.' }, { color: '#cbd5e1', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-claymore', 'Claymore (Item)', 'weapons/claymore.glb', { kind: 'weapon', weaponId: 'claymore', description: 'Espada pesada de duas mãos.' }, { color: '#64748b', scaleMultiplier: 1.15 }),
  makePickupItem('q-item-sword-golden', 'Espada Dourada (Item)', 'weapons/sword_golden.glb', { kind: 'weapon', weaponId: 'sword_golden', description: 'Espada lendária dourada.' }, { color: '#f59e0b', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-sword-bronze', 'Espada de Bronze (Item)', 'weapons/sword_bronze.glb', { kind: 'weapon', weaponId: 'sword_bronze', description: 'Espada rústica de bronze.' }, { color: '#b45309', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-dagger', 'Adaga (Item)', 'weapons/dagger.glb', { kind: 'weapon', weaponId: 'dagger', description: 'Adaga leve para mão direita ou esquerda.' }, { color: '#94a3b8', scaleMultiplier: 0.75 }),
  makePickupItem('q-item-dagger-curved', 'Adaga Curva (Item)', 'weapons/dagger_curved.glb', { kind: 'weapon', weaponId: 'dagger_curved', description: 'Adaga curva de assassino.' }, { color: '#6366f1', scaleMultiplier: 0.75 }),
  makePickupItem('q-item-axe-battle', 'Machado de Batalha (Item)', 'weapons/axe_battle.glb', { kind: 'weapon', weaponId: 'axe_battle', description: 'Machado de batalha.' }, { color: '#b91c1c', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-axe-double', 'Machado Duplo (Item)', 'weapons/axe_double.glb', { kind: 'weapon', weaponId: 'axe_double', description: 'Machado bárbaro de lâmina dupla.' }, { color: '#991b1b', scaleMultiplier: 1.15 }),
  makePickupItem('q-item-hammer-war', 'Martelo de Guerra (Item)', 'weapons/hammer_war.glb', { kind: 'weapon', weaponId: 'hammer_war', description: 'Martelo pesado de guerra.' }, { color: '#78716c', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-spear', 'Lança (Item)', 'weapons/spear.glb', { kind: 'weapon', weaponId: 'spear', description: 'Lança longa de alcance.' }, { color: '#a16207', scaleMultiplier: 1.25 }),
  makePickupItem('q-item-scythe', 'Foice Sombria (Item)', 'weapons/scythe.glb', { kind: 'weapon', weaponId: 'scythe', description: 'Foice de guerra.' }, { color: '#6b21a8', scaleMultiplier: 1.15 }),
  makePickupItem('q-item-bow-wooden', 'Arco de Madeira (Item)', 'weapons/bow_wooden.glb', { kind: 'weapon', weaponId: 'bow_wooden', description: 'Arco clássico de caçador.' }, { color: '#a16207', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-bow-recurve', 'Arco Recurvo (Item)', 'weapons/bow_recurve.glb', { kind: 'weapon', weaponId: 'bow_recurve', description: 'Arco recurvo de precisão.' }, { color: '#15803d', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-bow-golden', 'Arco Dourado (Item)', 'weapons/bow_golden.glb', { kind: 'weapon', weaponId: 'bow_golden', description: 'Arco élfico dourado.' }, { color: '#eab308', scaleMultiplier: 1.05 }),
  makePickupItem('q-item-beer-mug', 'Caneca de Cerveja', 'props/mug.glb', { kind: 'potion_hp', healHp: 12, description: 'Cerveja artesanal gelada da taverna — recupera +12 PV ao beber!' }, { color: '#f59e0b', scaleMultiplier: 0.65, modelRotX: 0 }),
  makePickupItem('q-item-ale-mug', 'Caneca de Hidromel', 'props/mug.glb', { kind: 'potion_hp', healHp: 14, description: 'Hidromel dourado da taverna — recupera +14 PV ao beber!' }, { color: '#d97706', scaleMultiplier: 0.65, modelRotX: 0 }),
  makePickupItem('q-item-wine-chalice', 'Cálice de Vinho Élfico', 'props/chalice.glb', { kind: 'potion_mp', healHp: 18, description: 'Vinho nobre da taverna — recupera +18 PV e anima o grupo!' }, { color: '#a855f7', scaleMultiplier: 0.65, modelRotX: 0 }),
  makePickupItem('q-item-torch', 'Tocha (Item)', 'weapons/torch.glb', { kind: 'weapon', weaponId: 'torch', description: 'Tocha portátil para explorar masmorras.' }, { color: '#f97316', scaleMultiplier: 0.85 }),
  // Escudos pegáveis no chão
  makePickupItem('q-item-shield-heater', 'Escudo Heráldico (Item)', 'weapons/shield_heater.glb', { kind: 'shield', weaponId: 'shield_heater', description: 'Escudo real — equipa na mão esquerda.' }, { color: '#3b82f6', scaleMultiplier: 0.9 }),
  makePickupItem('q-item-shield-round', 'Escudo Redondo (Item)', 'weapons/shield_round.glb', { kind: 'shield', weaponId: 'shield_round', description: 'Escudo redondo resistente.' }, { color: '#d97706', scaleMultiplier: 0.9 }),
  makePickupItem('q-item-shield-celtic', 'Escudo Celta Dourado (Item)', 'weapons/shield_celtic.glb', { kind: 'shield', weaponId: 'shield_celtic', description: 'Escudo dourado ornamentado.' }, { color: '#eab308', scaleMultiplier: 0.9 }),
  makePickupItem('q-item-shield-wooden', 'Escudo de Madeira (Item)', 'weapons/shield_wooden.glb', { kind: 'shield', weaponId: 'shield_wooden', description: 'Escudo rústico de madeira.' }, { color: '#92400e', scaleMultiplier: 0.9 }),
  // Pacotes de Armadura pegáveis no chão
  ...Object.values(RELIC_ARMOR).map(({ id, name, patch }) => ({
    ...makePickupItem('q-item-armor-' + id, 'Kit: ' + name, 'dungeon/chest_gold.glb', {
      kind: 'armor',
      description: name + ' com elmo, ombreiras e botas. Mantém as armas e a capa equipadas.',
      armorPatch: patch,
    }, { color: patch.tunicTint, scaleMultiplier: 0.95 }),
    sourceLabel: 'Armaduras medievais', previewUrl: '/ui/armor/' + id + '.webp',
  })),
  makePickupItem('q-item-armor-royal', 'Kit: Armadura de Placas Real', 'dungeon/chest_gold.glb', {
    kind: 'armor',
    description: 'Veste armadura metálica prateada completa no personagem!',
    armorPatch: { torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger', regalia: 'sun', pauldrons: false, adornment: 'none', scarfTint: '', belts: true, bracers: true, kneepads: true, hood: false, rangerVariant: 3, metallicArmor: true, armorTint: '#cbd5e1' },
  }, { color: '#93c5fd', scaleMultiplier: 0.95, modelRotX: 0 }),
  makePickupItem('q-item-armor-dark', 'Kit: Armadura de Aço Negro', 'props/chest_wood.glb', {
    kind: 'armor',
    description: 'Veste armadura metálica de aço negro com capuz!',
    armorPatch: { torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger', regalia: 'eclipse', pauldrons: false, adornment: 'none', scarfTint: '', belts: true, bracers: true, kneepads: true, hood: true, rangerVariant: 2, metallicArmor: true, armorTint: '#2d333f' },
  }, { color: '#6366f1', scaleMultiplier: 0.95, modelRotX: 0 }),
  {
    ...makePickupItem('q-item-armor-ranger', 'Kit: Traje de Patrulheiro', 'props/chest_wood.glb', {
      kind: 'armor',
      description: 'Veste armadura leve da floresta com capuz e cintos!',
      armorPatch: { torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger', pauldrons: true, belts: true, bracers: true, kneepads: false, hood: true, rangerVariant: 1, metallicArmor: false, armorTint: '' },
    }, { color: '#10b981', scaleMultiplier: 0.95, modelRotX: 0 }),
    previewUrl: '/ui/catalog/q-item-armor-ranger.webp',
  },
  ...summerOutfits.map(({ id, name, detail, patch }) => ({
    ...makePickupItem('q-item-outfit-' + id, 'Traje ' + name, 'props/chest_wood.glb', {
      kind: 'armor', armorPatch: patch,
      description: detail + ' para personagens femininas de todas as linhagens.',
    }, { color: patch.tunicTint, scaleMultiplier: .7 }),
    sourceLabel: 'Roupas',
    previewUrl: '/ui/outfits/' + id + '.webp',
  })),
  ...capeStyles.map(style => ({
    ...makePickupItem('q-item-cape-' + style, 'Capa ' + capes[style].name, 'props/chest_wood.glb', {
      kind: 'armor', armorPatch: { capeStyle: style },
      description: 'Capa bordada. Pode ser usada com qualquer armadura.',
    }, { color: '#' + capes[style].cloth.toString(16).padStart(6, '0'), scaleMultiplier: .7 }),
    sourceLabel: 'Capas',
    previewUrl: '/ui/capes/' + style + '.webp',
  })),
];

/**
 * Catálogo completo Quaternius (CC0):
 * Heróis modulares + Monstros animados + Itens/Loot pegáveis + Taverna + Construções + Masmorra + Natureza.
 */
export const CURATED_3D_CATALOG: CuratedAssetItem[] = [
  ...HERO_ITEMS,
  ...MONSTER_ITEMS,
  ...LOOT_ITEMS,
  ...TAVERN_ITEMS,
  ...HOME_ITEMS,
  ...DUNGEON_ITEMS,
  ...NATURE_ITEMS,
];

export const CATALOG_BY_ID: Record<string, CuratedAssetItem> = Object.fromEntries(
  CURATED_3D_CATALOG.map((item) => [item.id, item])
);

const WEAPON_ICON_BY_ID: Record<string, string> = Object.fromEntries(
  [...QUATERNIUS_WEAPONS, ...RELIC_WEAPONS].map((weapon) => [weapon.id, weapon.icon])
);

/**
 * Retorna a URL da imagem `.webp` de preview para qualquer item do catálogo.
 * Mantém intactos os previews dos heróis (`/ui/heroes/`), armaduras, roupas, capas e armas/relíquias,
 * e usa `/ui/catalog/<id>.webp` para os demais itens, monstros, cenários e props.
 */
export function getCatalogPreviewUrl(item: CuratedAssetItem): string {
  if (item.previewUrl) return item.previewUrl;
  if (item.category === 'character' && item.modularEquipment) {
    return `/ui/heroes/${item.id}.webp`;
  }
  if (item.pickupItem?.armorPatch?.regalia) {
    return `/ui/heroes/quaternius-${item.pickupItem.armorPatch.regalia}.webp`;
  }
  if (item.pickupItem?.weaponId && WEAPON_ICON_BY_ID[item.pickupItem.weaponId]) {
    return WEAPON_ICON_BY_ID[item.pickupItem.weaponId];
  }
  if (item.id === 'q-item-arrow-skull') {
    return '/ui/relics/arrow_skull.webp';
  }
  return `/ui/catalog/${item.id}.webp`;
}

/**
 * Resolve uma imagem `.webp` de preview para itens do inventário, hotbar e loja/forja.
 */
export function getInventoryItemPreviewUrl(
  item: Pick<InventoryItem, 'name' | 'kind' | 'weaponId' | 'armorPatch' | 'modelUrl'>
): string | undefined {
  if (item.weaponId && WEAPON_ICON_BY_ID[item.weaponId]) {
    return WEAPON_ICON_BY_ID[item.weaponId];
  }
  const patch = item.armorPatch;
  if (patch) {
    if (patch.capeStyle && patch.capeStyle !== 'none') {
      return `/ui/capes/${patch.capeStyle}.webp`;
    }
    if (patch.regalia && ['sun', 'skull', 'frost', 'obsidian', 'eclipse'].includes(patch.regalia)) {
      return `/ui/armor/${patch.regalia}.webp`;
    }
    if (patch.torso === 'short' && patch.tunicTint) {
      const outfitMatch = summerOutfits.find((o) => o.patch.tunicTint === patch.tunicTint);
      if (outfitMatch) return `/ui/outfits/${outfitMatch.id}.webp`;
    }
    if (patch.torso === 'ranger') {
      return '/ui/catalog/q-item-armor-ranger.webp';
    }
  }
  if (item.modelUrl) {
    if (item.modelUrl.includes('arrow_skull')) return '/ui/relics/arrow_skull.webp';
    if (item.modelUrl.includes('pickaxe_bronze')) return '/ui/weapons/pickaxe_bronze.webp';
    const byUrl = CURATED_3D_CATALOG.find((c) => c.url === item.modelUrl);
    if (byUrl) return getCatalogPreviewUrl(byUrl);
  }
  const lower = (item.name || '').toLowerCase();
  if (/flecha/.test(lower)) return '/ui/relics/arrow_skull.webp';
  if (/picareta/.test(lower)) return '/ui/weapons/pickaxe_bronze.webp';
  if (/poção de vida|pocao de vida|elixir de vida/.test(lower)) return '/ui/catalog/q-item-potion-hp.webp';
  if (/poção de mana|pocao de mana|elixir/.test(lower)) return '/ui/catalog/q-item-potion-mp.webp';
  if (/moeda|ouro/.test(lower)) return '/ui/catalog/q-item-coins-50.webp';
  if (/cerveja|hidromel|caneca/.test(lower)) return '/ui/catalog/q-item-beer-mug.webp';
  if (/vinho|cálice|calice/.test(lower)) return '/ui/catalog/q-item-wine-chalice.webp';
  if (/peixe|salmão|salmao|truta|carpa|betta/.test(lower)) return '/ui/catalog/proc-fish-basket.webp';
  if (/ave|pena|pássaro|passaro/.test(lower)) return '/ui/catalog/ambient-birds.webp';
  if (/minério|minerio|ferro|pedra/.test(lower)) return '/ui/catalog/q-nature-rock-1.webp';
  if (/madeira|tábua|tabua|lenha/.test(lower)) return '/ui/catalog/q-tavern-crate-wood.webp';
  if (/fruta|amora|maçã|maca/.test(lower)) return '/ui/catalog/q-tavern-barrel-apples.webp';
  if (/isca|minhoca|vara/.test(lower)) return '/ui/catalog/proc-fishing-rod.webp';
  if (item.kind === 'potion_hp') return '/ui/catalog/q-item-potion-hp.webp';
  if (item.kind === 'potion_mp') return '/ui/catalog/q-item-potion-mp.webp';
  if (item.kind === 'coins') return '/ui/catalog/q-item-coins-50.webp';
  return undefined;
}

export function loadCatalogOverrides(): Record<string, CatalogHomologationOverride> {
  return {};
}

export function saveCatalogOverride(
  _id: string,
  _override: CatalogHomologationOverride
): Record<string, CatalogHomologationOverride> {
  return {};
}

export function resetCatalogOverride(
  _id: string
): Record<string, CatalogHomologationOverride> {
  return {};
}

export function getEffectiveCatalogItem(id: string): CuratedAssetItem | undefined {
  return CATALOG_BY_ID[id];
}

export function resolveCatalogItemForMini(
  assetId?: string,
  remoteUrl?: string
): CuratedAssetItem | undefined {
  if (assetId?.startsWith('cat:')) {
    const found = CATALOG_BY_ID[assetId.slice(4)];
    if (found) return found;
  }
  if (remoteUrl) {
    return CURATED_3D_CATALOG.find((c) => c.url === remoteUrl);
  }
  return undefined;
}

export function getEffectiveCatalog(): CuratedAssetItem[] {
  return CURATED_3D_CATALOG;
}

export function exportCatalogOverridesTs(_id?: string): string {
  return '[]';
}
