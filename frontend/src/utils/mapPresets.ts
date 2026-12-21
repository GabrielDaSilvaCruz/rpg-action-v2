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
    label: '🌍 Reino Perdido — Mundo Oceanhorn 2 (4 Cenários Interligados)',
    description:
      'Carrega os 4 biomas de Oceanhorn 2 juntos (Cidade Branca, Vila de Arne, Floresta de Pirta e Subméria) com grama 3D ao vento e passagens invisíveis!',
  },
  {
    id: 'oceanhorn_citadel',
    label: '🏝️ Cidade Branca de Arcádia (Oceanhorn 2)',
    description:
      'Cidadela costeira ensolarada em terraços com baía azul-turquesa, aqueduto de pedra, píer, terraço com cerveja/vinho, treino no boneco e prado com monstros.',
  },
  {
    id: 'oceanhorn_pirta',
    label: '🌿 Grande Floresta de Pirta (Clareira & Ruínas)',
    description:
      'Clareira ensolarada cercada por colinas verdes, escada de madeira para ruínas antigas, árvores frondosas, grama 3D ao vento e inimigos no campo.',
  },
  {
    id: 'oceanhorn_arne',
    label: '🏡 Vila de Arne & Taverna Costeira',
    description:
      'Vila litorânea acolhedora com chalés, farol no penhasco, taverna com cadeiras espaçadas, barris de cerveja, prateleira de vinhos e cama de descanso.',
  },
  {
    id: 'oceanhorn_submeria',
    label: '🌊 Subméria — Lagoa Turquesa & Ruínas',
    description:
      'Arquipélago tropical com lagoa azul-turquesa, ilhas ligadas por pontes de madeira e arcos antigos, tesouros lendários e guardiões.',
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

function makeGridBuilder(cols: number, rows: number, baseTerrain: TerrainKind, baseElevation = 0) {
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
        elevation: baseElevation,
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
    for (let x = Math.max(0, x1); x <= Math.min(cols - 1, x2); x++) {
      for (let z = Math.max(0, z1); z <= Math.min(rows - 1, z2); z++) {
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
    const hp = opts.hp ?? (item.isPropOnly ? 0 : isMonster ? 30 : 30);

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

/**
 * 1. CIDADE BRANCA DE ARCÁDIA (The White City — Oceanhorn 2)
 * Terraços elevados de pedra branca, baía azul-turquesa, aqueduto, píer, taverna ao ar livre e prado de aventura.
 */
function buildOceanhornCitadel(): BuiltMapPreset {
  const cols = 28;
  const rows = 28;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass', 1);

  // Baía azul-turquesa costeira ao sul e leste
  fill(17, 15, 27, 27, 'water', 0);
  fill(20, 8, 27, 15, 'water', 0);
  fill(12, 22, 17, 27, 'water', 0);

  // Faixa de areia dourada beirando a baía
  fill(15, 15, 16, 22, 'sand', 1);
  fill(11, 21, 16, 21, 'sand', 1);
  fill(19, 8, 19, 15, 'sand', 1);

  // Cidadela Branca em terraços elevados (elevação 2 -> 3)
  fill(10, 3, 19, 13, 'cobble', 2);
  fill(12, 4, 17, 9, 'cobble', 3);
  fill(12, 14, 14, 14, 'cobble', 1);
  fill(12, 13, 14, 13, 'cobble', 2);
  fill(13, 10, 15, 10, 'cobble', 2);
  fill(13, 9, 15, 9, 'cobble', 3);

  // Colina panorâmica verde a noroeste (mirante)
  fill(1, 2, 7, 9, 'grass', 2);
  fill(1, 2, 4, 6, 'grass', 3);
  fill(1, 2, 2, 4, 'stone', 4);

  // Trilhas douradas cruzando o prado
  fill(4, 7, 5, 16, 'sand', 1);
  fill(5, 14, 12, 15, 'cobble', 1);
  fill(6, 16, 11, 20, 'sand', 1);

  // Grande Aqueduto & Ponte de Pedra sobre a baía azul + Píer de madeira
  fill(16, 17, 25, 18, 'cobble', 1);
  fill(22, 12, 24, 17, 'wood', 1);
  place('q-home-arch', 18, 17, { rotDeg: 0 });
  place('q-home-arch', 21, 17, { rotDeg: 0 });
  place('q-home-arch', 24, 17, { rotDeg: 0 });
  place('q-dungeon-column', 17, 19);
  place('q-dungeon-column', 20, 19);
  place('q-dungeon-column', 23, 19);
  place('q-home-fence-iron', 17, 16);
  place('q-home-fence-iron', 19, 16);
  place('q-home-fence-iron', 21, 16);

  // Construções da Cidade Branca
  place('q-house-tower', 14, 5, { rotDeg: 0, name: 'Torre Real da Cidade Branca' });
  place('q-house-tavern', 11, 7, { rotDeg: 90, name: 'Salão dos Cavaleiros' });
  place('q-house-cottage', 18, 7, { rotDeg: -90, name: 'Observatório Costeiro' });
  place('q-house-blacksmith', 10, 12, { rotDeg: 0, name: 'Oficina de Arcádia' });
  place('q-house-cottage', 3, 12, { rotDeg: 90, name: 'Posto Avançado' });

  // Arcos e estandartes
  place('q-home-arch', 13, 13, { rotDeg: 0 });
  place('q-tavern-banner', 11, 13);
  place('q-tavern-banner', 15, 13);
  place('q-tavern-banner', 13, 9);
  place('q-tavern-banner', 16, 9);
  place('q-home-fence-iron', 10, 13);
  place('q-home-fence-iron', 16, 13);

  // Terraço de bebidas ao ar livre (cadeiras bem espaçadas + cerveja + vinho)
  place('q-tavern-table', 16, 11);
  place('q-tavern-bench', 16, 12, { rotDeg: 180 });
  place('q-tavern-chair', 14, 11, { rotDeg: 90 });
  place('q-tavern-chair', 18, 11, { rotDeg: -90 });
  place('q-tavern-barrel', 18, 10);
  place('q-tavern-shelf-bottles', 18, 9, { rotDeg: -90 });
  place('q-item-beer-mug', 16, 10);
  place('q-item-wine-chalice', 17, 10);

  // Pátio de Treino dos Cavaleiros (Boneco de Treino exclusivo!)
  place('q-home-dummy', 8, 14, { rotDeg: -90, name: 'Boneco de Treino', aiControlled: false, hp: 500 });
  place('q-home-weapon-stand', 9, 13, { rotDeg: 0 });
  place('q-home-anvil', 9, 12);

  // Mercado e píer
  place('q-tavern-stall', 13, 16, { rotDeg: 180 });
  place('q-home-wagon', 10, 17, { rotDeg: 45 });
  place('q-tavern-crate-wood', 23, 14);
  place('q-tavern-barrel', 23, 15);

  // Vegetação exuberante
  const trees: Array<[string, number, number]> = [
    ['q-nature-tree-1', 2, 8],
    ['q-nature-tree-2', 6, 4],
    ['q-nature-pine-1', 8, 3],
    ['q-nature-tree-1', 2, 16],
    ['q-nature-tree-2', 3, 21],
    ['q-nature-pine-2', 7, 24],
    ['q-nature-tree-1', 10, 24],
    ['q-nature-tree-2', 20, 4],
    ['q-nature-pine-1', 23, 5],
    ['q-nature-tree-1', 1, 24],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 41 + tz * 29) % 4) * 90 });
  }
  place('q-nature-bush-flowers', 5, 9);
  place('q-nature-bush-flowers', 7, 11);
  place('q-nature-bush-flowers', 4, 18);
  place('q-nature-bush-flowers', 12, 19);
  place('q-nature-bush', 8, 21);
  place('q-nature-flowers', 6, 17);
  place('q-nature-flowers', 9, 19);
  place('q-nature-flowers', 14, 18);
  place('q-nature-rock-1', 2, 5);
  place('q-nature-rock-2', 19, 14);
  place('q-nature-rock-1', 25, 22);
  place('q-nature-fern', 6, 8);
  place('q-nature-fern', 4, 20);

  // Inimigos no prado ensolarado + Cavaleiros
  place('q-monster-slime', 6, 20, { name: 'Scarabara Slime', hp: 22, aiControlled: true });
  place('q-monster-slime', 8, 22, { name: 'Scarabara Slime', hp: 22, aiControlled: true });
  place('q-monster-puglin', 5, 22, { name: 'Batedor das Ruínas', hp: 28, aiControlled: true });
  place('quaternius-knight', 13, 12, { name: 'Cavaleiro de Arcádia', rotDeg: 180, aiControlled: true });
  place('quaternius-elf-adventurer', 15, 16, { name: 'Exploradora da Baía', rotDeg: -90, aiControlled: true });

  // Loot inicial pegável
  place('q-item-sword-iron', 7, 14);
  place('q-item-shield-celtic', 7, 15);
  place('q-item-potion-hp', 6, 15);
  place('q-item-coins-50', 23, 13);
  place('q-dungeon-chest-gold', 3, 4);

  // Passagens invisíveis para os outros 3 biomas de Oceanhorn 2
  addPortal(11, 10, '🏡 Ir para Vila de Arne', 'oceanhorn_arne', 'Vila de Arne & Costa Dourada', 11, 19, '#f59e0b', 1.4);
  addPortal(2, 19, '🌿 Ir para Floresta de Pirta', 'oceanhorn_pirta', 'Grande Floresta de Pirta', 12, 20, '#10b981', 1.4);
  addPortal(24, 17, '🌊 Navegar até Subméria', 'oceanhorn_submeria', 'Subméria — Lagoa Turquesa', 4, 12, '#38bdf8', 1.4);

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 5, z: 10 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 2. GRANDE FLORESTA DE PIRTA (Great Forest of Pirta — Oceanhorn 2)
 * Clareira ensolarada de terra dourada cercada por colinas verdes, escada de madeira para ruínas antigas,
 * árvores frondosas, samambaias e Scarabaras (inspirado diretamente na referência do usuário!).
 */
function buildOceanhornPirta(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass', 1);

  // Colinas arborizadas nas bordas norte, oeste e leste (elevação 2 -> 3)
  fill(0, 0, 23, 6, 'grass', 2);
  fill(0, 0, 6, 10, 'grass', 2);
  fill(17, 0, 23, 12, 'grass', 2);
  fill(0, 0, 5, 4, 'stone', 3);
  fill(19, 0, 23, 5, 'stone', 3);

  // Plataforma de ruínas antigas a noroeste com escada de madeira larga descendo para a clareira!
  fill(5, 5, 10, 8, 'cobble', 2);
  fill(6, 9, 8, 10, 'wood', 1);
  place('q-home-stairs-ext', 7, 9, { rotDeg: 0 });
  place('q-dungeon-arch', 7, 6, { rotDeg: 0 });
  place('q-dungeon-column', 5, 8);
  place('q-dungeon-column', 10, 8);
  place('q-dungeon-pedestal', 8, 6);

  // Grande clareira ensolarada de chão dourado/areia no centro (igual ao print do Oceanhorn 2!)
  fill(6, 11, 16, 18, 'sand', 1);
  fill(9, 18, 14, 21, 'sand', 1);
  // Riacho cristalino serpenteando a sudeste
  fill(17, 16, 22, 22, 'water', 0);
  fill(16, 17, 16, 20, 'sand', 1);
  fill(16, 18, 19, 19, 'wood', 1); // Pontezinha de madeira

  // Árvores grandes em volta da clareira criando sombra e moldura verde
  const trees: Array<[string, number, number]> = [
    ['q-nature-tree-1', 2, 6],
    ['q-nature-tree-2', 4, 11],
    ['q-nature-tree-1', 3, 15],
    ['q-nature-tree-2', 4, 19],
    ['q-nature-pine-1', 12, 3],
    ['q-nature-tree-2', 15, 5],
    ['q-nature-tree-1', 18, 8],
    ['q-nature-tree-2', 19, 12],
    ['q-nature-tree-1', 21, 15],
    ['q-nature-pine-2', 10, 2],
    ['q-nature-tree-2', 7, 21],
    ['q-nature-tree-1', 15, 22],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 37 + tz * 53) % 4) * 90 });
  }

  // Arbustos, samambaias, flores brancas e pedras espalhadas na beira da clareira
  const foliage: Array<[string, number, number]> = [
    ['q-nature-bush', 6, 10],
    ['q-nature-bush-flowers', 9, 10],
    ['q-nature-bush', 14, 10],
    ['q-nature-bush-flowers', 16, 12],
    ['q-nature-fern', 15, 14],
    ['q-nature-fern', 16, 15],
    ['q-nature-fern', 5, 13],
    ['q-nature-flowers', 15, 16],
    ['q-nature-flowers', 7, 17],
    ['q-nature-flowers', 11, 11],
    ['q-nature-rock-1', 6, 12],
    ['q-nature-rock-2', 15, 11],
    ['q-nature-rock-1', 18, 14],
    ['q-nature-mushroom', 4, 13],
    ['q-nature-bush-flowers', 8, 19],
  ];
  for (const [cid, fx, fz] of foliage) {
    place(cid, fx, fz, { rotDeg: ((fx * 23 + fz * 17) % 4) * 90 });
  }

  // Inimigos na clareira (estilo Scarabara da imagem!)
  place('q-monster-slime', 12, 13, { name: 'Scarabara', hp: 24, aiControlled: true });
  place('q-monster-slime', 14, 15, { name: 'Scarabara', hp: 24, aiControlled: true });
  place('q-monster-puglin', 10, 14, { name: 'Guardião de Pirta', hp: 32, aiControlled: true });

  // Tesouros escondidos nas ruínas e clareira
  place('q-dungeon-chest-gold', 8, 5);
  place('q-item-armor-ranger', 9, 7);
  place('q-item-bow-recurve', 10, 12);
  place('q-item-potion-hp', 14, 17);
  place('q-item-coins-50', 7, 6);

  // Passagens invisíveis
  addPortal(12, 21, '🏝️ Voltar para Cidade Branca', 'oceanhorn_citadel', 'Cidade Branca de Arcádia', 4, 19, '#38bdf8', 1.5);
  addPortal(20, 18, '🌊 Ir para Subméria', 'oceanhorn_submeria', 'Subméria — Lagoa Turquesa', 4, 12, '#06b6d4', 1.4);

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 11, z: 18 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 3. VILA DE ARNE & TAVERNA COSTEIRA (Arne Village — Oceanhorn 2)
 * Vila pesqueira ensolarada com chalés, farol no penhasco, taverna com mesas espaçadas,
 * cerveja nos barris, prateleira de vinhos, cama de descanso e Boneco de Treino.
 */
function buildOceanhornArne(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'grass', 1);

  // Costa azul-turquesa ao sul + praia de areia dourada
  fill(0, 20, 23, 23, 'water', 0);
  fill(0, 18, 23, 19, 'sand', 1);
  fill(17, 17, 23, 23, 'water', 0);
  fill(16, 15, 16, 19, 'sand', 1);

  // Penhasco do Farol a nordeste (elevação 2 -> 3)
  fill(16, 2, 22, 9, 'grass', 2);
  fill(18, 3, 21, 6, 'cobble', 3);
  place('q-house-tower', 19, 4, { rotDeg: 180, name: 'Farol de Arne' });

  // Pátio da Taverna e praça central (madeira + pedra)
  fill(4, 7, 14, 15, 'wood', 1);
  fill(9, 15, 12, 19, 'cobble', 1);
  fill(11, 19, 13, 22, 'wood', 1); // Píer dos pescadores

  // Construções rústicas de Arne
  place('q-house-tavern', 7, 4, { rotDeg: 0, name: 'Taverna da Brisa' });
  place('q-house-cottage', 13, 4, { rotDeg: 0, name: 'Pousada de Arne' });
  place('q-house-blacksmith', 3, 13, { rotDeg: 90, name: 'Forja da Vila' });

  // Mesas e cadeiras da taverna BEM espaçadas (zero colisão com a mesa!)
  place('q-tavern-table', 6, 9);
  place('q-tavern-bench', 6, 10, { rotDeg: 180 });
  place('q-tavern-chair', 4, 9, { rotDeg: 90 });
  place('q-tavern-chair', 8, 9, { rotDeg: -90 });

  place('q-tavern-table', 12, 9);
  place('q-tavern-bench', 12, 10, { rotDeg: 180 });
  place('q-tavern-chair', 10, 9, { rotDeg: 90 });

  place('q-tavern-table', 6, 13);
  place('q-tavern-bench', 6, 14, { rotDeg: 180 });
  place('q-tavern-chair', 4, 13, { rotDeg: 90 });
  place('q-tavern-chair', 8, 13, { rotDeg: -90 });

  // Barris de cerveja, prateleira de vinhos e cama de descanso
  place('q-tavern-shelf-bottles', 14, 7, { rotDeg: -90 });
  place('q-tavern-barrel-holder', 14, 9, { rotDeg: -90 });
  place('q-tavern-barrel', 14, 11);
  place('q-home-bed', 14, 13);
  place('q-tavern-banner', 4, 7);
  place('q-tavern-banner', 14, 6);

  // Canecas de cerveja, hidromel e vinho nas mesas
  place('q-item-beer-mug', 6, 8);
  place('q-item-ale-mug', 7, 8);
  place('q-item-wine-chalice', 12, 8);
  place('q-item-beer-mug', 6, 12);
  place('q-item-potion-hp', 13, 8);

  // Boneco de Treino em frente à Forja
  place('q-home-dummy', 4, 16, { rotDeg: 90, name: 'Boneco de Treino', aiControlled: false, hp: 500 });
  place('q-home-anvil', 5, 15);

  // Árvores e flores costeiras
  place('q-nature-tree-1', 1, 3);
  place('q-nature-tree-2', 2, 8);
  place('q-nature-tree-1', 1, 16);
  place('q-nature-tree-2', 17, 11);
  place('q-nature-tree-1', 21, 11);
  place('q-nature-bush-flowers', 3, 17);
  place('q-nature-bush-flowers', 15, 15);
  place('q-nature-flowers', 8, 17);
  place('q-nature-rock-1', 17, 14);

  // NPCs da Vila de Arne
  place('quaternius-valkyrie', 10, 12, { name: 'Capitã da Guarda', rotDeg: 180, aiControlled: true });
  place('quaternius-elf-ranger', 12, 16, { name: 'Pescador de Arne', rotDeg: 0, aiControlled: true });

  // Passagem invisível de volta para a Cidade Branca
  addPortal(11, 21, '🏝️ Voltar para Cidade Branca', 'oceanhorn_citadel', 'Cidade Branca de Arcádia', 11, 11, '#38bdf8', 1.5);

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 11, z: 18 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 4. SUBMÉRIA — LAGOA TURQUESA & RUÍNAS (Submeria — Oceanhorn 2)
 * Arquipélago tropical com água turquesa, ilhas ligadas por pontes de madeira e arcos antigos,
 * tesouro lendário e guardiões das ruínas.
 */
function buildOceanhornSubmeria(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(cols, rows, 'water', 0);

  // Ilha Oeste (chegada / píer)
  fill(2, 9, 7, 15, 'sand', 1);
  fill(3, 10, 6, 14, 'grass', 1);

  // Ilha Central (Santuário Antigo de Subméria)
  fill(9, 7, 16, 16, 'sand', 1);
  fill(10, 8, 15, 15, 'grass', 1);
  fill(11, 9, 14, 14, 'cobble', 2);

  // Ilha Nordeste (Altar do Tesouro)
  fill(18, 3, 22, 9, 'sand', 1);
  fill(19, 4, 21, 8, 'cobble', 2);

  // Ilha Sul (Oásis)
  fill(10, 18, 15, 22, 'sand', 1);
  fill(11, 19, 14, 21, 'grass', 1);

  // Pontes de madeira interligando as ilhas
  fill(7, 11, 9, 12, 'wood', 1);
  fill(16, 8, 18, 9, 'wood', 1);
  fill(12, 16, 13, 18, 'wood', 1);

  // Arquitetura antiga de Subméria
  place('q-dungeon-arch', 11, 11, { rotDeg: 90 });
  place('q-dungeon-arch', 14, 11, { rotDeg: 90 });
  place('q-dungeon-column', 10, 9);
  place('q-dungeon-column', 15, 9);
  place('q-dungeon-column', 10, 14);
  place('q-dungeon-column', 15, 14);
  place('q-dungeon-pedestal', 12, 11);
  place('q-dungeon-statue', 20, 5, { rotDeg: 180 });
  place('q-house-cottage', 4, 11, { rotDeg: 90, name: 'Cabana do Faroleiro' });

  // Vegetação tropical
  place('q-nature-tree-1', 3, 13);
  place('q-nature-tree-2', 11, 20);
  place('q-nature-tree-1', 14, 20);
  place('q-nature-tree-2', 19, 7);
  place('q-nature-bush-flowers', 5, 13);
  place('q-nature-bush-flowers', 12, 19);
  place('q-nature-rock-1', 17, 14);
  place('q-nature-rock-2', 8, 7);
  place('q-nature-flowers', 13, 20);

  // Guardiões das Ruínas de Subméria
  place('q-monster-skeleton', 12, 10, { name: 'Guardião Submerso', hp: 36, aiControlled: true });
  place('q-monster-imp', 14, 13, { name: 'Sentinela de Coral', hp: 28, aiControlled: true });
  place('q-monster-slime', 12, 19, { name: 'Scarabara da Lagoa', hp: 24, aiControlled: true });

  // Tesouros lendários
  place('q-dungeon-chest-gold', 20, 6);
  place('q-item-claymore', 19, 6);
  place('q-item-armor-royal', 21, 6);
  place('q-item-wine-chalice', 5, 12);
  place('q-item-potion-hp-big', 12, 12);
  place('q-item-coins-50', 13, 19);

  // Passagens invisíveis
  addPortal(3, 12, '🏝️ Navegar para Cidade Branca', 'oceanhorn_citadel', 'Cidade Branca de Arcádia', 23, 17, '#38bdf8', 1.5);
  addPortal(13, 21, '🌿 Ir para Floresta de Pirta', 'oceanhorn_pirta', 'Grande Floresta de Pirta', 18, 18, '#10b981', 1.4);

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 4, z: 12 },
    tiles,
    miniatures,
    annotations,
  };
}

export function buildMapPreset(preset: MapPresetId): BuiltMapPreset {
  switch (preset) {
    case 'demo_world':
    case 'oceanhorn_citadel':
    case 'village_forest':
      return buildOceanhornCitadel();
    case 'oceanhorn_pirta':
    case 'enchanted_forest':
      return buildOceanhornPirta();
    case 'oceanhorn_arne':
    case 'medieval_tavern':
      return buildOceanhornArne();
    case 'oceanhorn_submeria':
    case 'catacomb_dungeon':
    case 'dragon_citadel':
      return buildOceanhornSubmeria();
    case 'blank':
    default:
      return {
        cols: BOARD_COLS,
        rows: BOARD_ROWS,
        environment: 'sunny',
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
 * Monta o mundo completo de Oceanhorn 2 (4 biomas interligados por passagens invisíveis).
 */
export function buildConnectedDemoWorld(): ConnectedDemoWorld {
  const defs: Array<{ id: string; preset: MapPresetId; name: string }> = [
    { id: 'scene-oceanhorn', preset: 'oceanhorn_citadel', name: 'Cidade Branca de Arcádia' },
    { id: 'scene-pirta', preset: 'oceanhorn_pirta', name: 'Grande Floresta de Pirta' },
    { id: 'scene-arne', preset: 'oceanhorn_arne', name: 'Vila de Arne & Taverna' },
    { id: 'scene-submeria', preset: 'oceanhorn_submeria', name: 'Subméria — Lagoa Turquesa' },
  ];

  const presetToSceneId: Record<string, string> = Object.fromEntries(
    defs.map((d) => [d.preset, d.id])
  );

  const scenes: Record<string, import('../types/vtt').RoomScene> = {};
  const miniatures: Record<string, MiniatureData> = {};
  let spawnPoint = { x: 5, z: 10 };

  for (const def of defs) {
    const built = buildMapPreset(def.preset);
    if (def.id === 'scene-oceanhorn') {
      spawnPoint = built.spawnPoint;
    }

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
    activeSceneId: 'scene-oceanhorn',
    scenes,
    miniatures,
    spawnPoint,
  };
}
