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
    label: '🌍 Mundo Completo — 3 Cenários Interligados (Vila, Interior & Costa)',
    description:
      'Carrega os 3 cenários narrativos completos e interligados por portas e portais: Vila de Arne, Interior da Casa & Taverna e Área Costeira.',
  },
  {
    id: 'vila_arne',
    label: '🏡 Vila de Arne (Praça, Forja & Mercado)',
    description:
      'Vila medieval coerente com casas de paredes sólidas, praça de pedra, mercado, carroça, forja com pátio de treino, torre de vigia e entrada para a Taverna & Casa.',
  },
  {
    id: 'interior_casa',
    label: '🍺 Casa & Taverna de Arne (Interior Completo)',
    description:
      'Interior aconchegante cercado por paredes sólidas com salão da taverna, lareira, balcão de bebidas, escada e quarto do aventureiro com cama, baús e kits de armadura.',
  },
  {
    id: 'area_costeira',
    label: '🌊 Área Costeira — Baía Dourada & Ruínas',
    description:
      'Praia dourada com rampa suave para o mar turquesa, píer dos pescadores, cabana costeira, farol no penhasco e ponte para a ilha das ruínas antigas com tesouros.',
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

  const setTileProp = (
    x: number,
    z: number,
    prop: TileCell['prop'],
    propRotation = 0
  ) => {
    const k = tileKey(x, z);
    const existing = tiles[k];
    if (!existing) return;
    tiles[k] = {
      ...existing,
      prop,
      propRotation,
    };
  };

  const setTileCollision = (x: number, z: number, collision = true) => {
    const k = tileKey(x, z);
    const existing = tiles[k];
    if (!existing) return;
    tiles[k] = {
      ...existing,
      collision,
    };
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
      collision?: boolean;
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
      collision: opts.collision ?? item.collision,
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
    radius = 1.25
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

  return { tiles, miniatures, annotations, fill, setTileProp, setTileCollision, place, addPortal };
}

/**
 * 1. VILA DE ARNE — Praça Medieval, Forja, Mercado & Entrada da Casa/Taverna
 * Narrativa: vilarejo medieval vivo e organizado. Zero móveis de quarto/salão na rua;
 * todas as construções têm colisão sólida nas paredes e portas viradas para a praça.
 */
function buildVilaArne(): BuiltMapPreset {
  const cols = 24;
  const rows = 24;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'grass',
    1
  );

  // Colina verde arborizada ao norte (sem invadir o piso das casas!) e morro da Torre de Vigia a nordeste
  fill(0, 0, 23, 1, 'grass', 2);
  fill(0, 0, 6, 3, 'grass', 2);
  fill(18, 1, 23, 7, 'grass', 2);
  fill(18, 2, 21, 6, 'cobble', 3);

  // Piso interno de madeira/pedra sob TODAS as casas da vila (zero grama dentro das construções!)
  fill(8, 2, 10, 6, 'wood', 1); // Taverna & Casa do Aventureiro (9, 4)
  fill(14, 4, 16, 6, 'wood', 1); // Chalé da Vila (15, 5)
  fill(2, 11, 4, 13, 'cobble', 1); // Forja de Arne (3, 12)

  // Praça central de pedra + rua para a Forja + estrada sul até o Portão da Costa
  fill(7, 7, 16, 16, 'cobble', 1);
  fill(5, 10, 7, 14, 'cobble', 1);
  fill(9, 19, 13, 22, 'sand', 1);
  fill(10, 16, 12, 22, 'cobble', 1);

  // Caminho de terra para o quintal do chalé e subida da torre
  fill(16, 7, 17, 9, 'sand', 1);

  // Construções principais — TODAS com colisão sólida nas paredes e portas voltadas para a praça!
  place('q-house-tavern', 9, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Taverna & Casa do Aventureiro',
  });
  place('q-house-cottage', 15, 5, {
    rotDeg: 0,
    collision: true,
    name: 'Chalé da Vila',
  });
  place('q-house-blacksmith', 3, 12, {
    rotDeg: 90,
    collision: true,
    name: 'Forja de Arne',
  });
  place('q-house-tower', 19, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Torre de Vigia de Arne',
  });

  // Entrada da Taverna & Casa (estandartes parafusados direto na parede da fachada + barril + braseiro)
  place('q-tavern-banner', 8.05, 6.35, { rotDeg: -90 });
  place('q-tavern-banner', 9.95, 6.35, { rotDeg: -90 });
  place('q-tavern-banner', 19.0, 5.5, { rotDeg: -90 });
  place('q-tavern-barrel', 11, 6);
  place('proc-brazier', 12, 7);

  // Pátio externo da Forja (somente itens de ferraria e treino!)
  place('q-home-anvil', 6, 11);
  place('q-home-weapon-stand', 6, 13, { rotDeg: 90 });
  place('q-home-workbench', 5, 15, { rotDeg: 0 });
  place('q-home-dummy', 8, 15, {
    rotDeg: -90,
    name: 'Boneco de Treino',
    aiControlled: false,
    hp: 500,
  });
  place('q-item-sword-iron', 5.0, 15.0); // Em cima da bancada da forja!
  place('q-item-shield-wooden', 7, 15);

  // Feira & Comércio na praça (poção exposta em cima do balcão da barraca!)
  place('q-tavern-stall', 15, 11, { rotDeg: -90 });
  place('q-tavern-barrel-apples', 15, 13);
  place('q-tavern-crate-wood', 16, 12);
  place('q-item-potion-hp', 15.0, 11.0);

  // Carroça de suprimentos estacionada na lateral da estrada
  place('q-home-wagon', 15, 16, { rotDeg: -35 });

  // Banco simples na praça sob o jardim
  place('q-tavern-bench', 12, 13, { rotDeg: 180 });

  // Cercas organizadas delimitando o quintal do chalé e a entrada sul
  place('q-home-fence-wood', 17, 7, { rotDeg: 90 });
  place('q-home-fence-wood', 17, 9, { rotDeg: 90 });
  place('q-home-fence-wood', 7, 20, { rotDeg: 0 });
  place('q-home-fence-wood', 8, 20, { rotDeg: 0 });
  place('q-home-fence-wood', 14, 20, { rotDeg: 0 });
  place('q-home-fence-wood', 15, 20, { rotDeg: 0 });

  // Portão Sul de Pedra levando à Área Costeira (braseiros selecionáveis emoldurando o arco)
  place('q-home-wall-arch', 11, 20, { rotDeg: 0 });
  place('proc-brazier', 9, 19);
  place('proc-brazier', 13, 19);

  // Vegetação natural nas colinas e bordas (sem árvores no meio das ruas ou portas)
  const trees: Array<[string, number, number]> = [
    ['q-nature-tree-1', 2, 4],
    ['q-nature-pine-1', 5, 2],
    ['q-nature-tree-2', 2, 7],
    ['q-nature-tree-1', 2, 17],
    ['q-nature-tree-2', 4, 21],
    ['q-nature-pine-2', 19, 11],
    ['q-nature-tree-1', 21, 14],
    ['q-nature-tree-2', 20, 19],
    ['q-nature-tree-1', 17, 21],
    ['q-nature-pine-1', 22, 7],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 37 + tz * 29) % 4) * 90 });
  }
  place('q-nature-bush-flowers', 5, 7);
  place('q-nature-bush-flowers', 16, 8);
  place('q-nature-bush-flowers', 17, 14);
  place('q-nature-bush-flowers', 6, 19);
  place('q-nature-bush', 18, 17);
  place('q-nature-flowers', 13, 8);
  place('q-nature-flowers', 8, 18);
  place('q-nature-flowers', 14, 18);
  place('q-nature-rock-1', 18, 9);
  place('q-nature-rock-2', 3, 18);
  place('q-nature-rock-1', 21, 17);

  // NPCs com papéis coerentes na vila
  place('quaternius-valkyrie', 10, 18, {
    name: 'Capitã da Guarda',
    rotDeg: 0,
    aiControlled: true,
  });
  place('quaternius-elf-archer', 14, 12, {
    name: 'Mercadora da Praça',
    rotDeg: -90,
    aiControlled: true,
  });
  place('quaternius-knight', 7, 12, {
    name: 'Mestre Ferreiro',
    rotDeg: 90,
    aiControlled: true,
  });

  // Portais bem posicionados e coerentes:
  // 1) Bem na porta da frente da Taverna & Casa -> abre o interior completo!
  // 2) No portão sul da estrada -> leva à Área Costeira!
  addPortal(
    9,
    7,
    'Entrar na Casa & Taverna',
    'interior_casa',
    'Casa & Taverna de Arne (Interior)',
    8.5,
    11,
    '#38bdf8',
    1.15
  );
  addPortal(
    11,
    22,
    'Estrada · Área Costeira',
    'area_costeira',
    'Área Costeira — Baía Dourada',
    11,
    3,
    '#06b6d4',
    1.25
  );

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 11, z: 14 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 2. CASA & TAVERNA DE ARNE — INTERIOR COMPLETO
 * Narrativa: interior real cercado por paredes sólidas (com colisão!), teto invisível na visão de cima,
 * dividido em Quarto/Arsenal do Aventureiro (cama + armário + baús e kits de armadura) e Salão da Taverna
 * (lareira acesa, balcão de bebidas, barris, mesas espaçosas e escada).
 */
function buildInteriorCasa(): BuiltMapPreset {
  const cols = 18;
  const rows = 14;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'wood',
    0
  );

  // Piso de pedra na lareira, sob o balcão de bebidas e no tapete da porta principal
  fill(8, 0, 10, 2, 'cobble', 0);
  fill(11, 0, 17, 4, 'cobble', 0);
  fill(7, 11, 10, 13, 'cobble', 0);

  // Paredes perimetrais 100% FECHADAS (módulos de largura 2.005 em passo exato de 2.0 tiles,
  // encostados na borda do piso [-0.5..17.5] x [-0.5..13.5] sem frestas nem cantos abertos!)
  const northWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-plaster', 6.5],
    ['q-home-wall-brick', 8.5],
    ['q-home-wall-brick', 10.5],
    ['q-home-wall-plaster', 12.5],
    ['q-home-wall-window', 14.5],
    ['q-home-wall-plaster', 16.5],
  ];
  for (const [cid, wx] of northWalls) {
    place(cid, wx, -0.3, { rotDeg: 0, collision: true });
  }

  const southWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-plaster', 6.5],
    ['q-home-wall-plaster', 10.5],
    ['q-home-wall-plaster', 12.5],
    ['q-home-wall-window', 14.5],
    ['q-home-wall-plaster', 16.5],
  ];
  for (const [cid, wx] of southWalls) {
    place(cid, wx, 13.3, { rotDeg: 180, collision: true });
  }
  // Porta de entrada/saída ao sul exatamente alinhada entre x=6.5 e x=10.5 (passagem livre!)
  place('q-home-wall-door', 8.5, 13.3, { rotDeg: 180, collision: false });

  const sideWallZs = [0.5, 2.5, 4.5, 6.5, 8.5, 10.5, 12.5];
  for (const wz of sideWallZs) {
    place(wz === 2.5 || wz === 6.5 || wz === 10.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', -0.3, wz, {
      rotDeg: 90,
      collision: true,
    });
    place(wz === 4.5 || wz === 10.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', 17.3, wz, {
      rotDeg: -90,
      collision: true,
    });
  }

  // Divisória interna fechando o Quarto & Arsenal (x = 0..5.5, z = 0..9.3) com arco aberto de passagem!
  place('q-home-wall-plaster', 5.5, 0.5, { rotDeg: 90, collision: true });
  place('q-home-wall-plaster', 5.5, 2.5, { rotDeg: 90, collision: true });
  place('q-home-wall-arch', 5.5, 4.5, { rotDeg: 90, collision: false });
  place('q-home-wall-plaster', 5.5, 6.5, { rotDeg: 90, collision: true });
  place('q-home-wall-plaster', 5.5, 8.5, { rotDeg: 90, collision: true });

  place('q-home-wall-plaster', 0.5, 9.3, { rotDeg: 180, collision: true });
  place('q-home-wall-plaster', 2.5, 9.3, { rotDeg: 180, collision: true });
  place('q-home-wall-plaster', 4.5, 9.3, { rotDeg: 180, collision: true });

  // === ÁREA A: QUARTO & ARSENAL DO AVENTUREIRO (Oeste, x = 0..5, z = 0..9) ===
  // Móveis todos encostados rente às paredes sem atravessar (cama no canto, estante, armário, suporte, baú e armaduras)
  place('q-home-bed', 0.95, 0.72, { rotDeg: 90 });
  place('q-home-bookcase', 3.8, 0.07, { rotDeg: 0 });
  place('q-home-cabinet', 0.1, 4.5, { rotDeg: 90 });
  place('q-home-weapon-stand', 0.34, 7.2, { rotDeg: 90 });

  // Baú encostado na divisória sul do quarto + Kits de Armadura do quarto/arsenal
  place('q-dungeon-chest-gold', 4.5, 8.72, { rotDeg: 180 });
  place('q-item-armor-royal', 2, 7.8);
  place('q-item-armor-dark', 3.2, 7.8);
  place('q-item-armor-ranger', 4.1, 2.1);
  place('q-item-sword-golden', 2.4, 6.4);
  place('q-item-shield-heater', 3.6, 6.4);
  place('q-item-potion-hp-big', 0.12, 4.5); // Em cima do armário do quarto!

  // === ÁREA B: LAREIRA & BALCÃO DA TAVERNA (Norte/Nordeste, x = 7..17, z = 0..5) ===
  // Lareira e braseiro agora são objetos 3D selecionáveis, encostados rente às paredes!
  place('proc-fireplace', 9.5, 0.34, { rotDeg: 0 });
  place('proc-brazier', 16.4, 12.4);

  place('q-tavern-shelf-bottles', 12.5, 0.08, { rotDeg: 0 });
  place('q-tavern-shelf-bottles', 14.5, 0.08, { rotDeg: 0 });
  place('q-tavern-barrel-holder', 16.75, 2, { rotDeg: -90 });
  place('q-tavern-barrel', 16.7, 4);
  place('q-tavern-table', 13.5, 3);
  place('q-tavern-stool', 12.5, 4.1);
  place('q-tavern-stool', 14.5, 4.1);
  // Canecas e cálice apoiados em cima do balcão de bebidas!
  place('q-item-beer-mug', 12.8, 3.0);
  place('q-item-ale-mug', 13.5, 3.0);
  place('q-item-wine-chalice', 14.2, 3.0);

  // Taverneiro atrás do balcão
  place('quaternius-adventurer', 13.5, 1.8, {
    name: 'Taverneiro de Arne',
    rotDeg: 0,
    aiControlled: true,
  });

  // === ÁREA C: SALÃO DE MESAS & ADEGA (Centro/Sudeste) ===
  place('q-tavern-table', 9.5, 6.2);
  place('q-tavern-bench', 9.5, 7.3, { rotDeg: 180 });
  place('q-tavern-chair', 7.8, 6.2, { rotDeg: 90 });
  place('q-tavern-chair', 11.2, 6.2, { rotDeg: -90 });
  // Candelabro e caneca apoiados em cima da Mesa 1!
  place('q-tavern-candlestick', 9.5, 6.2);
  place('q-item-beer-mug', 10.15, 6.25);

  place('q-tavern-table', 12.5, 10.2);
  place('q-tavern-bench', 12.5, 11.3, { rotDeg: 180 });
  place('q-tavern-chair', 10.8, 10.2, { rotDeg: 90 });
  place('q-tavern-chair', 14.2, 10.2, { rotDeg: -90 });
  // Candelabro e cálice apoiados em cima da Mesa 2!
  place('q-tavern-candlestick', 12.5, 10.2);
  place('q-item-wine-chalice', 11.85, 10.25);

  // Lustres medievais pendurados nas vigas do teto (luz quente aconchegante estilo Zelda!)
  place('q-tavern-chandelier', 9.5, 6.2);
  place('q-tavern-chandelier', 12.5, 10.2);
  place('q-tavern-chandelier', 2.8, 4.5);

  // Adega/estante encostadas rente à parede leste + despensa rente à parede oeste/sul + estandartes presos no alto
  place('q-tavern-barrel-holder', 16.75, 7.6, { rotDeg: -90 });
  place('q-home-bookcase', 16.93, 9.6, { rotDeg: -90 });
  place('q-tavern-barrel', 0.3, 10.8);
  place('q-tavern-barrel-apples', 0.3, 12.1);
  place('q-tavern-crate-wood', 1.6, 12.64);
  place('q-tavern-banner', 7.0, 0.24, { rotDeg: -90 });
  place('q-tavern-banner', 16.76, 6.2, { rotDeg: 180 });
  place('q-tavern-banner', 0.24, 11.4, { rotDeg: 0 });

  // Portal de saída bem na porta sul de volta para a Vila de Arne
  addPortal(
    8.5,
    12.2,
    'Sair para Vila de Arne',
    'vila_arne',
    'Vila de Arne (Praça & Forja)',
    9,
    8,
    '#38bdf8',
    1.15
  );

  return {
    cols,
    rows,
    environment: 'interior-wood',
    spawnPoint: { x: 8.5, z: 11 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 3. ÁREA COSTEIRA — BAÍA DOURADA, PÍER & RUÍNAS DO FAROL
 * Narrativa: continuação natural ao sul do portão da Vila de Arne. Praia dourada com rampas suaves,
 * cabana do pescador e farol com paredes sólidas, píer de madeira e ponte até a ilha das ruínas antigas.
 */
function buildAreaCosteira(): BuiltMapPreset {
  const cols = 26;
  const rows = 26;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'water',
    0
  );

  // Costa norte com encosta gramada, praia de areia dourada e penhasco do Farol
  fill(0, 0, 25, 8, 'grass', 1);
  fill(0, 8, 25, 11, 'sand', 1);
  fill(17, 1, 24, 9, 'grass', 2);
  fill(19, 2, 23, 7, 'cobble', 3);

  // Piso interno de madeira sob a Cabana do Pescador (4, 5) + entrada de areia até a praia (zero grama dentro!)
  fill(3, 4, 5, 6, 'wood', 1);
  fill(3, 7, 5, 7, 'sand', 1);

  // Estrada de chegada vindo da Vila de Arne (Norte -> Praia -> Ponte das Ruínas)
  fill(10, 0, 12, 11, 'cobble', 1);

  // Píer dos pescadores (Oeste, entrando no mar azul-turquesa)
  fill(5, 11, 7, 16, 'wood', 1);

  // Ponte de madeira atravessando a baía até a Ilha das Ruínas Antigas
  fill(11, 11, 13, 16, 'wood', 1);

  // Ilha das Ruínas Antigas (Sul)
  fill(8, 16, 18, 23, 'sand', 1);
  fill(9, 17, 17, 22, 'grass', 1);
  fill(11, 18, 16, 22, 'cobble', 2);

  // Ilhota rochosa decorativa a oeste
  fill(1, 19, 4, 22, 'sand', 1);
  fill(2, 20, 3, 21, 'grass', 1);

  // Chegada da estrada norte (arco de pedra + braseiros selecionáveis) e estandarte parafusado no alto do Farol
  place('q-home-wall-arch', 11, 3, { rotDeg: 0 });
  place('proc-brazier', 9, 3);
  place('proc-brazier', 13, 3);
  place('q-tavern-banner', 21.0, 5.5, { rotDeg: -90 });

  // Construções costeiras — com COLISÃO SÓLIDA nas paredes e fachadas voltadas para a praia/mar!
  place('q-house-cottage', 4, 5, {
    rotDeg: 0,
    collision: true,
    name: 'Cabana do Pescador',
  });
  place('q-house-tower', 21, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Farol da Baía Dourada',
  });

  // Área do Pescador e Píer (objetos portuários coerentes: barris, caixotes, carroça de peixe)
  place('q-home-fence-wood', 2, 8, { rotDeg: 0 });
  place('q-home-fence-wood', 7, 7, { rotDeg: 90 });
  place('q-tavern-barrel', 6, 8);
  place('q-tavern-crate-wood', 7, 8);
  place('q-tavern-crate-metal', 5, 13);
  place('q-tavern-barrel', 5, 14);
  place('q-home-wagon', 8, 6, { rotDeg: 25 });
  place('proc-brazier', 7, 16);

  // NPC Pescador no píer
  place('quaternius-elf-ranger', 6, 15, {
    name: 'Pescador de Arne',
    rotDeg: 0,
    aiControlled: true,
  });

  // Ruínas Antigas na Ilha Sul (arcos, colunas, estátua, pedestal e tesouro lendário!)
  place('q-dungeon-arch', 12, 17, { rotDeg: 0 });
  place('q-dungeon-column', 10, 18);
  place('q-dungeon-column', 17, 18);
  place('q-dungeon-column', 10, 22);
  place('q-dungeon-column', 17, 22);
  place('q-dungeon-pedestal', 13, 20);
  place('q-dungeon-statue', 14, 22, { rotDeg: 180 });
  place('proc-brazier', 11, 18);
  place('proc-brazier', 16, 18);

  // Guardiões das Ruínas (combate na ilha, longe da cabana segura!)
  place('q-monster-skeleton', 13, 19, { name: 'Guardião Submerso', hp: 36, aiControlled: true });
  place('q-monster-puglin', 15, 19, { name: 'Batedor das Ruínas', hp: 28, aiControlled: true });
  place('q-monster-slime', 10, 20, { name: 'Scarabara da Praia', hp: 24, aiControlled: true });
  place('q-monster-slime', 16, 21, { name: 'Scarabara da Lagoa', hp: 24, aiControlled: true });

  // Tesouros das Ruínas (moedas em cima do pedestal antigo!) + Suprimentos no Píer
  place('q-dungeon-chest-gold', 14, 21);
  place('q-item-claymore', 13, 21);
  place('q-item-bow-golden', 15, 21);
  place('q-item-coins-50', 13.0, 20.0);
  place('q-item-potion-hp-big', 8, 10);

  // Vegetação costeira natural
  const trees: Array<[string, number, number]> = [
    ['q-nature-tree-1', 1, 3],
    ['q-nature-tree-2', 8, 2],
    ['q-nature-pine-1', 15, 2],
    ['q-nature-tree-2', 16, 6],
    ['q-nature-pine-2', 24, 6],
    ['q-nature-tree-1', 2, 20],
    ['q-nature-tree-2', 9, 21],
    ['q-nature-tree-1', 17, 20],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 43 + tz * 19) % 4) * 90 });
  }
  place('q-nature-bush-flowers', 2, 7);
  place('q-nature-bush-flowers', 15, 8);
  place('q-nature-bush-flowers', 9, 18);
  place('q-nature-flowers', 14, 9);
  place('q-nature-flowers', 16, 17);
  place('q-nature-rock-1', 18, 10);
  place('q-nature-rock-2', 3, 21);
  place('q-nature-rock-1', 19, 17);
  place('q-nature-fern', 15, 7);

  // Portal de volta para o Portão Sul da Vila de Arne
  addPortal(
    11,
    1,
    'Estrada · Vila de Arne',
    'vila_arne',
    'Vila de Arne (Praça & Forja)',
    11,
    21,
    '#38bdf8',
    1.25
  );

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 11, z: 4 },
    tiles,
    miniatures,
    annotations,
  };
}

export function buildMapPreset(preset: MapPresetId): BuiltMapPreset {
  switch (preset) {
    case 'demo_world':
    case 'vila_arne':
    case 'oceanhorn_arne':
    case 'oceanhorn_citadel':
    case 'village_forest':
      return buildVilaArne();
    case 'interior_casa':
    case 'oceanhorn_tavern_interior':
    case 'medieval_tavern':
      return buildInteriorCasa();
    case 'area_costeira':
    case 'oceanhorn_submeria':
    case 'oceanhorn_pirta':
    case 'enchanted_forest':
    case 'catacomb_dungeon':
    case 'dragon_citadel':
      return buildAreaCosteira();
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
 * Monta o mundo narrativo completo com exatamente 3 cenários interligados:
 * 1) Vila de Arne -> 2) Casa & Taverna (Interior) -> 3) Área Costeira (Baía & Ruínas).
 */
export function buildConnectedDemoWorld(): ConnectedDemoWorld {
  const defs: Array<{ id: string; preset: MapPresetId; name: string }> = [
    { id: 'scene-vila', preset: 'vila_arne', name: 'Vila de Arne' },
    { id: 'scene-interior', preset: 'interior_casa', name: 'Casa & Taverna (Interior)' },
    { id: 'scene-costa', preset: 'area_costeira', name: 'Área Costeira — Baía Dourada' },
  ];

  const presetToSceneId: Record<string, string> = Object.fromEntries(
    defs.map((d) => [d.preset, d.id])
  );

  const scenes: Record<string, import('../types/vtt').RoomScene> = {};
  const miniatures: Record<string, MiniatureData> = {};
  let spawnPoint = { x: 11, z: 14 };

  for (const def of defs) {
    const built = buildMapPreset(def.preset);
    if (def.id === 'scene-vila') {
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
    activeSceneId: 'scene-vila',
    scenes,
    miniatures,
    spawnPoint,
  };
}
