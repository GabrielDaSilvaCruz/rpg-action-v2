import {
  MapAnnotation,
  MapPresetId,
  MiniatureData,
  SceneEnvironment,
  TerrainKind,
  TileCell,
  tileKey,
} from '../types/vtt';
import { CATALOG_BY_ID } from './assetCatalog';
import { HERO_SHEET_TEMPLATES, MONSTER_SHEET_TEMPLATES, cloneSheet } from './sheetTemplates';

export const BOARD_COLS = 16;
export const BOARD_ROWS = 16;

export interface MapPresetOption {
  id: MapPresetId;
  label: string;
  description: string;
}

export const MAP_PRESET_OPTIONS: MapPresetOption[] = [
  {
    id: 'demo_world',
    label: '🌍 Mundo Completo (5 Cenários + Portas Interligadas)',
    description: 'Carrega todos os 5 cenários juntos (Vila, Taverna, Floresta, Masmorra e Dragão) já conectados por portas e portais!',
  },
  {
    id: 'village_forest',
    label: '🏘️ Vila da Floresta (Casas, Rio & Mercado)',
    description: 'Vila medieval 24×24 com taverna, chalés, forja, torre, rio com ponte, floresta e itens pegáveis.',
  },
  {
    id: 'enchanted_forest',
    label: '🌲 Floresta Encantada & Clareira',
    description: 'Floresta densa ao pôr do sol com trilha, riacho, cabana, altar místico, monstros e loot escondido.',
  },
  {
    id: 'medieval_tavern',
    label: '🍺 Praça da Taverna & Pousada',
    description: 'Pátio medieval sob céu estrelado com taverna, mesas, barris, camas, forja e poções.',
  },
  {
    id: 'catacomb_dungeon',
    label: '💀 Masmorra das Catacumbas',
    description: 'Dungeon de pedra com arcos, grades, armadilhas, esqueletos, diabretes e tesouro real.',
  },
  {
    id: 'dragon_citadel',
    label: '🐉 Fortaleza do Dragão',
    description: 'Cidadela cercada por lava com torres, ponte de pedra, Dragão chefe e armas lendárias.',
  },
  {
    id: 'blank',
    label: 'Mapa vazio',
    description: 'Tabuleiro 16×16 limpo para construir do zero.',
  },
];

export interface BuiltMapPreset {
  cols: number;
  rows: number;
  environment: SceneEnvironment;
  spawnPoint: { x: number; z: number };
  tiles: Record<string, TileCell>;
  miniatures: Record<string, MiniatureData>;
  annotations: Record<string, MapAnnotation>;
}

function makeGridBuilder(cols: number, rows: number, baseTerrain: TerrainKind) {
  const tiles: Record<string, TileCell> = {};
  const miniatures: Record<string, MiniatureData> = {};
  const annotations: Record<string, MapAnnotation> = {};
  let seq = 1;

  for (let x = 0; x < cols; x++) {
    for (let z = 0; z < rows; z++) {
      tiles[tileKey(x, z)] = {
        x,
        z,
        terrain: baseTerrain,
        elevation: 0,
        prop: 'none',
        propRotation: 0,
      };
    }
  }

  const fill = (
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    terrain: TerrainKind,
    elevation = 0
  ) => {
    const minX = Math.max(0, Math.min(x1, x2));
    const maxX = Math.min(cols - 1, Math.max(x1, x2));
    const minZ = Math.max(0, Math.min(z1, z2));
    const maxZ = Math.min(rows - 1, Math.max(z1, z2));
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        tiles[tileKey(x, z)] = {
          x,
          z,
          terrain,
          elevation,
          prop: 'none',
          propRotation: 0,
        };
      }
    }
  };

  const place = (
    catalogId: string,
    x: number,
    z: number,
    opts: {
      rotDeg?: number;
      scale?: number;
      name?: string;
      aiControlled?: boolean;
      hp?: number;
    } = {}
  ) => {
    const item = CATALOG_BY_ID[catalogId];
    if (!item) return;
    const id = `preset-${seq++}-${catalogId.slice(0, 14)}`;
    const isMonster = !item.isPropOnly && item.category === 'monster';
    const isChar = !item.isPropOnly && item.category === 'character';
    const sheet = isMonster
      ? cloneSheet(MONSTER_SHEET_TEMPLATES[0].sheet)
      : isChar
        ? cloneSheet(HERO_SHEET_TEMPLATES[0].sheet)
        : undefined;
    const hp = opts.hp ?? (item.isPropOnly ? 0 : isMonster ? 35 : 30);

    miniatures[id] = {
      id,
      name: opts.name || item.name,
      format: item.format,
      assetId: `cat:${item.id}`,
      assetName: item.name,
      remoteUrl: item.url,
      x,
      z,
      rotationY: ((opts.rotDeg || 0) * Math.PI) / 180,
      footprint: item.footprint,
      scaleMultiplier: item.scaleMultiplier * (opts.scale ?? 1),
      fixZUp: item.fixZUp,
      modelRotX: item.modelRotX || 0,
      modelRotY: item.modelRotY || 0,
      modelRotZ: item.modelRotZ || 0,
      showBase: item.isPropOnly ? false : item.showBase,
      baseStyle: item.baseStyle,
      color: item.color,
      finish: item.finish,
      hp,
      maxHp: hp,
      ownerName: item.isPropOnly || isMonster || opts.aiControlled ? '__GM__' : '',
      isPropOnly: item.isPropOnly,
      aiDescription: item.description,
      collision: item.collision,
      collisionWidth: item.collisionWidth,
      collisionDepth: item.collisionDepth,
      autoRig: item.autoRig,
      rigConfig: item.rigConfig ?? undefined,
      modularEquipment: item.modularEquipment ? { ...item.modularEquipment } : undefined,
      pickupItem: item.pickupItem ? { ...item.pickupItem } : undefined,
      aiControlled: opts.aiControlled ?? isMonster,
      sheet,
    };
  };

  const addPortal = (
    x: number,
    z: number,
    label: string,
    targetMap: MapPresetId,
    targetMapName: string,
    targetX: number,
    targetZ: number,
    color = '#38bdf8',
    radius = 1.4
  ) => {
    const id = `portal-${seq++}-${targetMap}`;
    annotations[id] = {
      id,
      kind: 'portal',
      x,
      z,
      radius,
      rotationY: 0,
      color,
      label,
      gmOnly: false,
      createdBy: 'Sistema',
      targetMap,
      targetMapName,
      targetX,
      targetZ,
      autoTeleport: false,
    };
  };

  return { tiles, miniatures, annotations, fill, place, addPortal };
}

function buildVillageForest(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass');

  // Rio serpenteando no leste com margens de areia
  for (let z = 0; z < rows; z++) {
    const cx = z < 8 ? 19 : z < 16 ? 18 : 19;
    fill(cx - 1, z, cx + 2, z, 'sand', 0);
    fill(cx, z, cx + 1, z, 'water', 0);
  }

  // Estrada principal de pedras (norte-sul + praça central + acesso à ponte)
  fill(10, 0, 12, 23, 'cobble', 0);
  fill(6, 9, 16, 14, 'cobble', 0); // Praça do mercado
  fill(13, 11, 23, 12, 'cobble', 0); // Estrada até o rio
  fill(18, 11, 19, 12, 'wood', 0); // Ponte de madeira sobre o rio

  // Casas Medievais Completas (com telhado, porta, janelas e chaminé!)
  place('q-house-tavern', 5, 5, { rotDeg: 0, name: 'Taverna do Javali Dourado' });
  place('q-house-cottage', 15, 4, { rotDeg: 0, name: 'Chalé do Norte' });
  place('q-house-blacksmith', 5, 16, { rotDeg: 90, name: 'Forja do Ferreiro' });
  place('q-house-cottage', 15, 18, { rotDeg: -90, name: 'Casa do Caçador' });
  place('q-house-tower', 15, 10, { rotDeg: -90, name: 'Torre da Guarda' });

  // Praça central: mercado, carroça, mesas, barris, cercas
  place('q-tavern-stall', 8, 9, { rotDeg: 0 });
  place('q-tavern-stall', 8, 13, { rotDeg: 180 });
  place('q-home-wagon', 11, 16, { rotDeg: 90 });
  place('q-tavern-table', 8, 6, { rotDeg: 0 });
  place('q-tavern-bench', 8, 7, { rotDeg: 0 });
  place('q-tavern-barrel', 7, 5);
  place('q-tavern-barrel-apples', 9, 9);
  place('q-tavern-crate-wood', 7, 13);
  place('q-tavern-banner', 9, 11, { rotDeg: 90 });
  place('q-tavern-banner', 13, 11, { rotDeg: -90 });

  // Área da Forja (frente da casa do ferreiro)
  place('q-home-anvil', 8, 16);
  place('q-home-weapon-stand', 8, 15, { rotDeg: 90 });
  place('q-home-dummy', 8, 18, { rotDeg: 45 });
  place('q-home-fence-wood', 4, 19);
  place('q-home-fence-wood', 5, 19);
  place('q-home-fence-wood', 6, 19);

  // Floresta densa em volta da vila + margem leste do rio
  const trees: Array<[string, number, number, number?]> = [
    ['q-nature-tree-1', 1, 1],
    ['q-nature-pine-1', 2, 4],
    ['q-nature-tree-2', 1, 8],
    ['q-nature-pine-2', 2, 12],
    ['q-nature-tree-1', 1, 16],
    ['q-nature-pine-1', 2, 20],
    ['q-nature-tree-2', 5, 22],
    ['q-nature-pine-2', 8, 22],
    ['q-nature-tree-1', 14, 22],
    ['q-nature-pine-1', 17, 22],
    ['q-nature-tree-2', 8, 1],
    ['q-nature-pine-1', 14, 1],
    ['q-nature-tree-1', 22, 2],
    ['q-nature-pine-2', 21, 5],
    ['q-nature-tree-2', 22, 8],
    ['q-nature-pine-1', 22, 15],
    ['q-nature-tree-1', 21, 18],
    ['q-nature-pine-2', 22, 21],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 53 + tz * 37) % 4) * 90 });
  }

  // Detalhes naturais: arbustos, rochas, flores, cogumelos
  place('q-nature-bush-flowers', 3, 7);
  place('q-nature-bush', 13, 6);
  place('q-nature-bush-flowers', 17, 13);
  place('q-nature-bush', 21, 10);
  place('q-nature-rock-1', 17, 7);
  place('q-nature-rock-2', 21, 13);
  place('q-nature-flowers', 16, 8);
  place('q-nature-flowers', 20, 14);
  place('q-nature-mushroom', 3, 19);
  place('q-nature-fern', 21, 7);

  // Itens coletáveis no chão (aperte Enter perto para pegar!)
  place('q-item-sword-iron', 9, 16);
  place('q-item-shield-heater', 9, 15);
  place('q-item-potion-hp', 9, 6);
  place('q-item-coins-50', 9, 13);
  place('q-item-armor-royal', 13, 10);

  // NPCs da Vila
  place('quaternius-knight', 13, 9, { name: 'Guarda da Vila', rotDeg: -90, aiControlled: true });
  place('quaternius-elf-ranger', 11, 8, { name: 'Batedor Elfo', rotDeg: 180, aiControlled: true });

  // Portas e Portais interligados para demonstrar transferência entre cenários!
  addPortal(5, 8, '🚪 Entrar na Taverna', 'medieval_tavern', 'Praça da Taverna & Pousada', 9, 15, '#f59e0b', 1.5);
  addPortal(21, 11, '🌲 Ir para Floresta Encantada', 'enchanted_forest', 'Floresta Encantada & Clareira', 4, 17, '#10b981', 1.5);
  addPortal(13, 10, '💀 Descer às Catacumbas', 'catacomb_dungeon', 'Masmorra das Catacumbas', 10, 16, '#a855f7', 1.4);

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 11, z: 21 },
    tiles,
    miniatures,
    annotations,
  };
}

function buildEnchantedForest(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass');

  // Lago central encantado + riacho
  fill(9, 9, 14, 13, 'sand', 0);
  fill(10, 10, 13, 12, 'water', 0);
  fill(11, 13, 12, 23, 'water', 0);
  fill(11, 16, 12, 17, 'wood', 0); // Ponte sobre o riacho

  // Trilha de terra/pedra cortando a floresta
  fill(2, 16, 10, 17, 'sand', 0);
  fill(13, 16, 21, 17, 'sand', 0);
  fill(5, 5, 6, 16, 'sand', 0);
  fill(17, 6, 18, 16, 'sand', 0);

  // Cabana do caçador no bosque oeste + altar místico no norte
  place('q-house-cottage', 4, 6, { rotDeg: 90, name: 'Cabana do Patrulheiro' });
  place('q-home-cauldron', 7, 7);
  place('q-tavern-barrel', 6, 5);
  place('q-nature-twisted', 12, 4, { scale: 1.25 });
  place('q-dungeon-pedestal', 12, 6);
  place('q-dungeon-column', 9, 5);
  place('q-dungeon-column', 15, 5);

  // Floresta fechada
  const forestTrees: Array<[string, number, number]> = [
    ['q-nature-pine-1', 1, 2],
    ['q-nature-tree-1', 4, 2],
    ['q-nature-pine-2', 8, 2],
    ['q-nature-tree-2', 16, 2],
    ['q-nature-pine-1', 20, 2],
    ['q-nature-tree-1', 22, 5],
    ['q-nature-pine-2', 21, 9],
    ['q-nature-tree-2', 22, 13],
    ['q-nature-pine-1', 20, 20],
    ['q-nature-tree-1', 16, 21],
    ['q-nature-pine-2', 8, 21],
    ['q-nature-tree-2', 3, 21],
    ['q-nature-pine-1', 1, 18],
    ['q-nature-tree-1', 2, 13],
    ['q-nature-pine-2', 2, 9],
    ['q-nature-dead', 18, 9],
    ['q-nature-twisted', 19, 13],
  ];
  for (const [cid, tx, tz] of forestTrees) {
    place(cid, tx, tz, { rotDeg: ((tx * 31 + tz * 47) % 4) * 90 });
  }

  place('q-nature-rock-2', 8, 11);
  place('q-nature-rock-1', 15, 11);
  place('q-nature-bush-flowers', 9, 8);
  place('q-nature-bush-flowers', 14, 14);
  place('q-nature-mushroom', 10, 6);
  place('q-nature-mushroom', 14, 6);
  place('q-nature-fern', 8, 14);
  place('q-nature-flowers', 7, 10);

  // Monstros da floresta
  place('q-monster-puglin', 17, 11, { name: 'Goblin Batedor', aiControlled: true });
  place('q-monster-orc-raider', 19, 7, { name: 'Orc Saqueador', aiControlled: true });
  place('q-monster-slime', 15, 19, { name: 'Slime da Floresta', aiControlled: true });

  // Loot escondido pegável com Enter
  place('q-item-bow-recurve', 7, 8);
  place('q-item-dagger-curved', 12, 7);
  place('q-item-armor-ranger', 7, 5);
  place('q-item-potion-hp', 14, 15);
  place('q-item-coins-50', 18, 6);

  // Portais conectados
  addPortal(3, 17, '🏘️ Voltar para a Vila da Floresta', 'village_forest', 'Vila da Floresta', 20, 11, '#38bdf8', 1.5);
  addPortal(12, 7, '💀 Portal das Catacumbas', 'catacomb_dungeon', 'Masmorra das Catacumbas', 10, 16, '#a855f7', 1.4);

  return {
    cols,
    rows,
    environment: 'sunset',
    spawnPoint: { x: 4, z: 17 },
    tiles,
    miniatures,
    annotations,
  };
}

function buildMedievalTavern(): BuiltMapPreset {
  const cols = 20;
  const rows = 20;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass');

  // Pátio de pedra + deck de madeira da taverna
  fill(2, 2, 17, 17, 'cobble', 0);
  fill(4, 7, 13, 14, 'wood', 0);

  // Construções ao redor do pátio
  place('q-house-tavern', 6, 4, { rotDeg: 0, name: 'Taverna da Lua Cheia' });
  place('q-house-cottage', 15, 4, { rotDeg: 0, name: 'Pousada Anexo' });
  place('q-house-blacksmith', 16, 14, { rotDeg: -90, name: 'Forja Noturna' });

  // Salão / pátio de taverna montado
  place('q-tavern-table', 6, 9);
  place('q-tavern-bench', 6, 10);
  place('q-tavern-chair', 5, 9, { rotDeg: 90 });
  place('q-tavern-table', 11, 9);
  place('q-tavern-bench', 11, 10);
  place('q-tavern-table', 6, 13);
  place('q-tavern-chair', 7, 13, { rotDeg: -90 });
  place('q-tavern-shelf-bottles', 13, 7, { rotDeg: -90 });
  place('q-tavern-barrel-holder', 13, 9, { rotDeg: -90 });
  place('q-tavern-barrel', 13, 11);
  place('q-tavern-candlestick', 6, 8);
  place('q-tavern-candlestick', 11, 8);
  place('q-home-bed', 15, 9);
  place('q-home-bookcase', 16, 8, { rotDeg: -90 });
  place('q-home-wagon', 3, 16, { rotDeg: 0 });
  place('q-home-anvil', 14, 15);
  place('q-tavern-banner', 4, 7);
  place('q-tavern-banner', 13, 7);

  // Árvores nas bordas
  place('q-nature-pine-1', 1, 2);
  place('q-nature-tree-1', 1, 9);
  place('q-nature-pine-2', 1, 17);
  place('q-nature-tree-2', 18, 2);
  place('q-nature-pine-1', 18, 9);
  place('q-nature-bush-flowers', 2, 12);

  // Itens pegáveis nas mesas e pátio
  place('q-item-potion-hp', 7, 9);
  place('q-item-potion-mp', 12, 9);
  place('q-item-sword-bronze', 14, 14);
  place('q-item-shield-wooden', 14, 16);
  place('q-item-coins-50', 7, 13);

  place('quaternius-valkyrie', 9, 11, { name: 'Capitã da Guarda', rotDeg: 180, aiControlled: true });

  // Porta de saída de volta para a Vila da Floresta
  addPortal(9, 17, '🚪 Sair para a Vila da Floresta', 'village_forest', 'Vila da Floresta', 6, 9, '#f59e0b', 1.5);

  return {
    cols,
    rows,
    environment: 'starry',
    spawnPoint: { x: 9, z: 17 },
    tiles,
    miniatures,
    annotations,
  };
}

function buildCatacombDungeon(): BuiltMapPreset {
  const cols = 20;
  const rows = 20;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'stone');

  // Fosso sombrio nas laterais + câmara central
  fill(0, 0, 19, 1, 'void', 0);
  fill(0, 18, 19, 19, 'void', 0);
  fill(2, 6, 4, 13, 'water', 0);
  fill(15, 6, 17, 13, 'lava', 0);
  fill(7, 3, 12, 16, 'cobble', 0);

  // Arquitetura da masmorra
  place('q-dungeon-arch', 10, 16, { rotDeg: 0 });
  place('q-dungeon-arch-door', 10, 11, { rotDeg: 0 });
  place('q-dungeon-arch-bars', 6, 9, { rotDeg: 90 });
  place('q-dungeon-arch-bars', 14, 9, { rotDeg: -90 });
  place('q-dungeon-column', 7, 14);
  place('q-dungeon-column', 13, 14);
  place('q-dungeon-column', 7, 6);
  place('q-dungeon-column', 13, 6);
  place('q-dungeon-wall', 6, 3);
  place('q-dungeon-wall', 10, 3);
  place('q-dungeon-wall', 14, 3);
  place('q-dungeon-statue', 10, 5, { rotDeg: 0 });
  place('q-dungeon-pedestal', 10, 7);
  place('q-dungeon-spikes', 9, 13);
  place('q-dungeon-spikes', 11, 13);
  place('q-dungeon-trapdoor', 8, 10);
  place('q-dungeon-cage', 6, 12);
  place('q-dungeon-skull', 8, 15);
  place('q-dungeon-skull', 12, 15);
  place('q-dungeon-cobweb', 7, 4);
  place('q-dungeon-chest-gold', 12, 5);

  // Monstros guardiões
  place('q-monster-skeleton', 8, 9, { name: 'Esqueleto Guardião', aiControlled: true });
  place('q-monster-skeleton', 12, 9, { name: 'Esqueleto Arqueiro', aiControlled: true });
  place('q-monster-imp', 10, 8, { name: 'Diabrete das Sombras', aiControlled: true });
  place('q-monster-dark-knight', 10, 6, { name: 'Cavaleiro Renegado', hp: 55, aiControlled: true });

  // Tesouro pegável
  place('q-item-armor-royal', 13, 5);
  place('q-item-sword-golden', 10, 7);
  place('q-item-shield-celtic', 7, 5);
  place('q-item-potion-hp-big', 8, 14);
  place('q-item-torch', 12, 16);

  // Portas/Portais: saída para a Vila + entrada para a Fortaleza do Dragão
  addPortal(10, 17, '🏘️ Saída para a Vila da Floresta', 'village_forest', 'Vila da Floresta', 13, 12, '#38bdf8', 1.5);
  addPortal(10, 5, '🐉 Portal: Fortaleza do Dragão', 'dragon_citadel', 'Fortaleza do Dragão', 11, 21, '#ef4444', 1.5);

  return {
    cols,
    rows,
    environment: 'sinister',
    spawnPoint: { x: 10, z: 17 },
    tiles,
    miniatures,
    annotations,
  };
}

function buildDragonCitadel(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'stone');

  // Rio de lava cercando a cidadela central
  fill(0, 0, 23, 23, 'lava', 0);
  fill(4, 3, 19, 14, 'stone', 1); // Plataforma elevada do dragão
  fill(10, 15, 13, 22, 'cobble', 1); // Ponte de pedra sobre a lava
  fill(7, 19, 16, 23, 'stone', 1); // Área de chegada dos heróis

  // Torres, arcos e ruínas sombrias
  place('q-house-tower', 6, 13, { rotDeg: 0, name: 'Torre Oeste' });
  place('q-house-tower', 17, 13, { rotDeg: 0, name: 'Torre Leste' });
  place('q-dungeon-arch', 11, 14, { rotDeg: 0 });
  place('q-dungeon-column', 8, 6);
  place('q-dungeon-column', 15, 6);
  place('q-dungeon-column', 8, 10);
  place('q-dungeon-column', 15, 10);
  place('q-tavern-banner', 9, 14);
  place('q-tavern-banner', 14, 14);
  place('q-nature-dead', 5, 5);
  place('q-nature-twisted', 18, 5);
  place('q-nature-rock-2', 6, 8);
  place('q-nature-rock-2', 17, 8);
  place('q-dungeon-chest-gold', 11, 4);
  place('q-dungeon-chest-gold', 12, 4);

  // Chefe Dragão + lacaios
  place('q-monster-dragon', 11, 7, { name: 'Dragão Ancião', hp: 120, aiControlled: true });
  place('q-monster-imp', 8, 11, { name: 'Diabrete Flamejante', aiControlled: true });
  place('q-monster-imp', 15, 11, { name: 'Diabrete Flamejante', aiControlled: true });
  place('q-monster-bat', 11, 12, { name: 'Morcego das Cinzas', aiControlled: true });

  // Loot lendário pegável
  place('q-item-claymore', 9, 20);
  place('q-item-armor-dark', 14, 20);
  place('q-item-potion-hp-big', 10, 21);
  place('q-item-coins-50', 11, 5);
  place('q-item-coins-50', 13, 5);

  // Portais de retorno
  addPortal(10, 22, '💀 Voltar às Catacumbas', 'catacomb_dungeon', 'Masmorra das Catacumbas', 10, 8, '#a855f7', 1.4);
  addPortal(13, 22, '🏘️ Portal de Retorno à Vila', 'village_forest', 'Vila da Floresta', 11, 20, '#38bdf8', 1.4);

  return {
    cols,
    rows,
    environment: 'volcano',
    spawnPoint: { x: 11, z: 22 },
    tiles,
    miniatures,
    annotations,
  };
}

export function buildMapPreset(preset: MapPresetId): BuiltMapPreset {
  switch (preset) {
    case 'demo_world':
    case 'village_forest':
      return buildVillageForest();
    case 'enchanted_forest':
      return buildEnchantedForest();
    case 'medieval_tavern':
      return buildMedievalTavern();
    case 'catacomb_dungeon':
      return buildCatacombDungeon();
    case 'dragon_citadel':
      return buildDragonCitadel();
    case 'blank':
    default:
      return {
        cols: BOARD_COLS,
        rows: BOARD_ROWS,
        environment: 'starry',
        spawnPoint: { x: 7, z: 7 },
        tiles: {},
        miniatures: {},
        annotations: {},
      };
  }
}

export interface ConnectedDemoWorld {
  activeSceneId: string;
  scenes: Record<string, import('../types/vtt').RoomScene>;
  miniatures: Record<string, MiniatureData>;
  spawnPoint: { x: number; z: number };
}

/**
 * Monta um mundo completo com 5 cenários prontos já criados na sala e
 * interligados por portas e portais reais apontando para o scene.id de destino.
 */
export function buildConnectedDemoWorld(): ConnectedDemoWorld {
  const defs: Array<{ id: string; preset: MapPresetId; name: string }> = [
    { id: 'scene-village', preset: 'village_forest', name: 'Vila da Floresta' },
    { id: 'scene-tavern', preset: 'medieval_tavern', name: 'Taverna & Pousada' },
    { id: 'scene-forest', preset: 'enchanted_forest', name: 'Floresta Encantada' },
    { id: 'scene-dungeon', preset: 'catacomb_dungeon', name: 'Masmorra das Catacumbas' },
    { id: 'scene-dragon', preset: 'dragon_citadel', name: 'Fortaleza do Dragão' },
  ];

  const presetToSceneId: Record<string, string> = Object.fromEntries(
    defs.map((d) => [d.preset, d.id])
  );

  const scenes: Record<string, import('../types/vtt').RoomScene> = {};
  const miniatures: Record<string, MiniatureData> = {};
  let spawnPoint = { x: 11, z: 21 };

  for (const def of defs) {
    const built = buildMapPreset(def.preset);
    if (def.id === 'scene-village') {
      spawnPoint = built.spawnPoint;
    }

    // Reaponta cada portal para o ID real da cena já criada na sala
    const linkedAnnotations: Record<string, MapAnnotation> = {};
    for (const [aid, ann] of Object.entries(built.annotations)) {
      const mappedTarget =
        ann.targetMap && presetToSceneId[ann.targetMap]
          ? presetToSceneId[ann.targetMap]
          : ann.targetMap;
      linkedAnnotations[aid] = {
        ...ann,
        id: `${def.id}-${aid}`,
        targetMap: mappedTarget,
      };
    }

    scenes[def.id] = {
      id: def.id,
      name: def.name,
      presetName: def.preset,
      cols: built.cols,
      rows: built.rows,
      environment: built.environment,
      tiles: built.tiles,
      annotations: linkedAnnotations,
    };

    for (const [mid, mini] of Object.entries(built.miniatures)) {
      const uniqueId = `${def.id}-${mid}`;
      miniatures[uniqueId] = {
        ...mini,
        id: uniqueId,
        sceneId: def.id,
      };
    }
  }

  return {
    activeSceneId: 'scene-village',
    scenes,
    miniatures,
    spawnPoint,
  };
}
