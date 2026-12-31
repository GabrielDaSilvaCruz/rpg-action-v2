import {
  type AdventureStationData,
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
    id: 'vale_completo',
    label: '🌟 Grande Vale Completo — Tudo do Jogo (32×32)',
    description:
      'Mapa vitrine 32×32 realista com TUDO em um só lugar: Vila, Taverna, Chalé e Cabana de Caça (todas com interior fechado por portas), Mercador & Ferreiro estilo RE4, 7 NPCs, Mineração (4 veios), Pomar, Floresta de Caça, Píer de Pesca, Ruínas Antigas e Dragão Ancião!',
  },
  {
    id: 'demo_world',
    label: '🌍 Mundo Completo — 6 Cenários Interligados (Vale Completo, Interiores & Costa)',
    description:
      'Carrega o Grande Vale Completo (32×32) já interligado por portas e portais com todos os interiores reais (Taverna, Cabana de Caça, Chalé da Vila), a Baía Dourada e a Vila de Arne.',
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
    id: 'interior_cabana',
    label: '🏹 Cabana de Caça (Interior Completo)',
    description:
      'Interior rústico com paredes fechadas, lareira de pedra, quarto com cama de madeira, estante, suporte de arcos, bancada de caça e armadura de patrulheiro.',
  },
  {
    id: 'interior_chale',
    label: '🏡 Chalé da Vila (Interior Completo)',
    description:
      'Casa medieval fechada com sala de jantar, lareira acesa, despensa de barris e quarto privativo com cama e baú.',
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
      adventureStation?: AdventureStationData;
      aiDescription?: string;
      aiContext?: string;
      modularEquipment?: Partial<NonNullable<MiniatureData['modularEquipment']>>;
      sheetPatch?: Partial<NonNullable<MiniatureData['sheet']>>;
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
    if (sheet && opts.sheetPatch) {
      Object.assign(sheet, opts.sheetPatch);
    }
    if (sheet && opts.aiContext) {
      sheet.aiContext = opts.aiContext;
    }
    const hp = opts.hp ?? (item.isPropOnly ? 0 : isMonster ? 30 : 30);
    const mergedModular =
      item.modularEquipment || opts.modularEquipment
        ? ({
            ...(item.modularEquipment || {}),
            ...(opts.modularEquipment || {}),
          } as NonNullable<MiniatureData['modularEquipment']>)
        : undefined;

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
      aiDescription: opts.aiDescription || item.description,
      collision: opts.collision ?? item.collision,
      collisionWidth: item.collisionWidth,
      collisionDepth: item.collisionDepth,
      autoRig: item.autoRig,
      modularEquipment: mergedModular,
      pickupItem: item.pickupItem ? { ...item.pickupItem } : undefined,
      adventureStation: opts.adventureStation ? { ...opts.adventureStation } : undefined,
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
 * 0. GRANDE VALE COMPLETO — MAPA VITRINE 32×32 REALISTA COM TUDO DO JOGO
 * Todas as construções têm piso sólido, portas voltadas para ruas/trilhas e interiores fechados próprios;
 * zero móveis internos (camas, estantes ou prateleiras) soltos ao relento:
 * - Vila & Praça Central: Taverna, Chalé da Vila e Cabana de Caça (todas com porta e interior real!),
 *   terraço com mesas e barril de cerveja, Mercado (Mercador Misterioso RE4) e Forja (Mestre Ferreiro RE4);
 * - Pedreira de Mineração (Leste): 4 veios de minério de ferro em piso de pedra, Torre de Vigia com escadaria e Minerador Orc;
 * - Pomar Silvestre: 3 arbustos colhíveis com borboletas e flores;
 * - Fogueira & Floresta de Caça (Oeste): Cabana de Caça fechada (com cama dentro do interior!), fogueira em pedra, Caçadora Élfica e 4 criaturas caçáveis;
 * - Baía Turquesa & Píer de Pesca (Sul): píer de madeira cercado de água aberta, varas/cesto/rede e Velho Pescador;
 * - Ilha das Ruínas Antigas & Covil do Dragão (Sudeste): ponte sobre a água, tesouro, cratera vulcânica murada em pedra e Dragão Ancião.
 */
function buildValeCompleto(): BuiltMapPreset {
  const cols = 32;
  const rows = 32;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'grass',
    1
  );

  // 1) Relevo natural: colina arborizada ao norte, platô rochoso natural e escadaria de pedra da Torre de Vigia
  fill(0, 0, 8, 2, 'grass', 2);
  fill(23, 0, 31, 6, 'grass', 2);
  fill(29, 0, 31, 3, 'stone', 3); // Penhasco rochoso de montanha (sem neve solta fora de época)
  fill(25, 2, 29, 5, 'cobble', 3);
  fill(26, 6, 28, 6, 'cobble', 2); // Patamar da porta da Torre
  fill(25, 7, 28, 7, 'cobble', 1); // Degrau de acesso para a estrada/pedreira

  // 2) Pedreira de mineração a leste (piso plano de pedra + parede rochosa ao fundo)
  fill(23, 8, 30, 15, 'stone', 1);
  fill(30, 7, 31, 16, 'stone', 2);

  // 3) Pisos sólidos sob TODAS as construções do mapa (zero grama atravessando casas!)
  fill(9, 2, 13, 6, 'wood', 1); // Taverna & Casa do Aventureiro (11, 4)
  fill(18, 3, 20, 5, 'wood', 1); // Chalé da Vila (19, 4)
  fill(2, 8, 4, 10, 'cobble', 1); // Forja de Arne (3, 9)
  fill(3, 14, 5, 16, 'wood', 1); // Cabana de Caça (4, 15)

  // 4) Praça central de pedra, acesso do Chalé, pátio da forja, estradas e fogueira em pedra
  fill(6, 7, 20, 14, 'cobble', 1);
  fill(18, 6, 20, 7, 'cobble', 1); // Calçada direta até a porta do Chalé da Vila
  fill(5, 7, 9, 13, 'cobble', 1);
  fill(11, 14, 13, 21, 'cobble', 1); // Avenida sul alinhada ao Arco e ao Píer de Pesca
  fill(20, 10, 23, 13, 'sand', 1); // Estrada leste para a Pedreira
  fill(21, 6, 25, 9, 'sand', 1); // Caminho subindo para a Torre de Vigia
  fill(5, 16, 10, 17, 'sand', 1); // Trilha oeste da Praça até a Cabana de Caça
  fill(3, 17, 5, 17, 'cobble', 1); // Soleira da porta da Cabana de Caça
  fill(7, 17, 8, 18, 'stone', 1); // Anel de pedra seguro sob a fogueira do acampamento

  // 5) Baía turquesa ao sul, praia dourada, ilhota oeste e canal separando a Ilha das Ruínas
  fill(7, 23, 21, 31, 'water', 0);
  fill(0, 27, 6, 31, 'water', 0);
  fill(19, 19, 31, 20, 'water', 0);
  fill(19, 20, 21, 31, 'water', 0);

  // Ilhota rochosa decorativa a sudoeste
  fill(1, 28, 3, 30, 'sand', 1);
  fill(2, 29, 2, 29, 'grass', 1);

  // Praia dourada nas margens norte/oeste da baía
  fill(6, 21, 18, 22, 'sand', 1);
  fill(6, 22, 6, 26, 'sand', 1);
  fill(17, 21, 18, 23, 'sand', 1);

  // Píer de Pesca centralizado no eixo da estrada (cercado de água livre por 3 lados)
  fill(11, 22, 13, 27, 'wood', 1);

  // Ponte de madeira atravessando o canal até a Ilha das Ruínas
  fill(19, 22, 22, 23, 'wood', 1);

  // 6) Ilha das Ruínas Antigas & Bastilha Vulcânica do Dragão Ancião (Sudeste)
  fill(22, 21, 31, 31, 'sand', 1);
  fill(23, 21, 29, 29, 'cobble', 1);
  fill(26, 24, 31, 31, 'stone', 2); // Muralha natural de pedra separando o mar da cratera
  fill(28, 28, 30, 30, 'lava', 0); // Cratera de magma cercada por rocha elevada em todos os lados!

  // === CONSTRUÇÕES DA VILA (paredes sólidas, portas alinhadas e acesso para interior) ===
  place('q-house-tavern', 11, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Taverna & Casa do Aventureiro',
  });
  place('q-tavern-banner', 10.05, 6.35, { rotDeg: -90 });
  place('q-tavern-banner', 11.95, 6.35, { rotDeg: -90 });

  place('q-house-cottage', 19, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Chalé da Vila',
  });

  place('q-house-blacksmith', 3, 9, {
    rotDeg: 90,
    collision: true,
    name: 'Forja de Arne',
  });

  place('q-house-tower', 27, 4, {
    rotDeg: 0,
    collision: true,
    name: 'Torre de Vigia do Vale',
  });
  place('q-tavern-banner', 27.0, 5.5, { rotDeg: -90 });
  place('proc-brazier', 25.5, 6.2);
  place('proc-brazier', 28.5, 6.2);

  // === TERRAÇO EXTERNO DA TAVERNA (somente mobília externa de cerveja, sem prateleiras de parede soltas) ===
  place('q-home-fence-wood', 14.9, 5.5, { rotDeg: 0 });
  place('q-home-fence-wood', 16.2, 5.5, { rotDeg: 0 });
  place('q-tavern-barrel', 13.8, 6.5);
  place('q-tavern-table', 15.6, 8.2);
  place('q-tavern-bench', 15.6, 9.3, { rotDeg: 180 });
  place('q-tavern-chair', 13.9, 8.2, { rotDeg: 90 });
  place('q-tavern-chair', 17.3, 8.2, { rotDeg: -90 });
  place('q-item-beer-mug', 15.1, 8.2);
  place('q-item-wine-chalice', 16.1, 8.2);
  place('proc-campfire', 13.0, 7.2, {
    name: 'Fogueira da Praça',
    adventureStation: { kind: 'campfire' },
  });
  place('quaternius-adventurer', 15.5, 6.9, {
    name: 'Taverneiro de Arne',
    rotDeg: 0,
    aiControlled: true,
    sheetPatch: { raceOrType: 'Humano', classOrRole: 'Taverneiro' },
    aiDescription:
      'Estalajadeiro alegre que atende os viajantes no terraço da Taverna e cuida do salão interno.',
    aiContext:
      'Você é o Taverneiro de Arne. Convida os aventureiros para pegar cerveja no barril, sentar às mesas, cozinhar na fogueira ou entrar pela porta da Taverna para ver o salão completo e o quarto de descanso.',
  });

  // === FORJA, MESTRE FERREIRO (RE4), BONECO DE TREINO & BANCADA DA FERRARIA ===
  place('q-home-anvil', 6, 8.5, {
    name: 'Bigorna da Forja',
    adventureStation: { kind: 'blacksmith' },
  });
  place('q-home-cauldron', 5.2, 7.2);
  place('q-home-weapon-stand', 6, 10.5, { rotDeg: 90 });
  place('q-home-workbench', 5.2, 12.2, { rotDeg: 0 });
  place('q-item-sword-iron', 4.8, 12.2);
  place('q-item-shield-heater', 5.6, 12.2);
  place('q-item-armor-royal', 3.4, 12.2); // Baú da armadura real encostado no pátio da forja (não no meio da rua)
  place('q-home-dummy', 9, 11.5, {
    rotDeg: -90,
    name: 'Boneco de Treino',
    aiControlled: false,
    hp: 500,
  });
  place('quaternius-knight', 7.2, 9.2, {
    name: 'Mestre Ferreiro',
    rotDeg: 90,
    aiControlled: true,
    adventureStation: { kind: 'blacksmith' },
    modularEquipment: {
      rightHandWeapon: 'hammer_war',
      leftHandWeapon: 'none',
    },
    sheetPatch: { raceOrType: 'Humano', classOrRole: 'Mestre Ferreiro' },
    aiDescription:
      'Mestre ferreiro carismático no estilo mercador clássico. Bate ferro e prata na bigorna, curte couro de caça e adora negociar bons acordos com aventureiros.',
    aiContext:
      'Você é o Mestre Ferreiro do Grande Vale. Fala com energia e humor no estilo Mercador de Resident Evil 4, chama clientes de "estranho", curte Couro Cru, forja armaduras de couro/ferro/prata e aceita negociar preços.',
  });

  // === MERCADO & MERCADOR MISTERIOSO (RE4) ===
  place('q-tavern-stall', 19, 11.5, {
    rotDeg: -90,
    name: 'Barraca do Mercador',
    adventureStation: { kind: 'merchant' },
  });
  place('q-item-potion-hp', 19.0, 11.5);
  place('q-tavern-barrel-apples', 19, 13.5);
  place('q-tavern-crate-wood', 20.2, 12.5);
  place('q-item-coins-50', 18.0, 13.5);
  place('q-home-wagon', 16.5, 14.5, { rotDeg: -25 });
  place('quaternius-dark-paladin', 17.4, 11.5, {
    name: 'Mercador Misterioso',
    rotDeg: -90,
    aiControlled: true,
    adventureStation: { kind: 'merchant' },
    modularEquipment: {
      hood: true,
      armorTint: '#2b2434',
      metallicArmor: false,
      rightHandWeapon: 'torch',
      leftHandWeapon: 'none',
    },
    sheetPatch: { raceOrType: 'Humano', classOrRole: 'Mercador Misterioso' },
    aiDescription:
      'Mercador encapuzado de voz rouca e olhar astuto no estilo do Mercador de Resident Evil 4. Vende poções, ferramentas e mantimentos e paga bem por tesouros.',
    aiContext:
      'Você é o Mercador Misterioso do Grande Vale, inspirado no Mercador de Resident Evil 4. Usa risadas baixas ("Heh heh heh..."), chama clientes de "estranho", pergunta "O que está comprando?" e "O que está vendendo?", e adora negociar.',
  });

  // Guarda da Praça Central
  place('quaternius-valkyrie', 12, 14.5, {
    name: 'Capitã da Guarda',
    rotDeg: 0,
    aiControlled: true,
    sheetPatch: { raceOrType: 'Humana', classOrRole: 'Capitã da Guarda' },
    aiDescription:
      'Capitã experiente que mantém a ordem na praça e orienta viajantes sobre a mina, a floresta de caça, o píer e as ruínas do Dragão.',
    aiContext:
      'Você é a Capitã da Guarda do Grande Vale. Recomenda testar golpes no Boneco de Treino antes de caçar a oeste ou cruzar a ponte para o covil do Dragão Ancião a sudeste.',
  });

  // === PEDREIRA DE MINERAÇÃO (Leste: 4 veios mineráveis + Minerador Orc + caixote de ferramentas) ===
  place('q-nature-rock-2', 25.5, 9, {
    name: 'Veio de Ferro Norte',
    adventureStation: { kind: 'mining', remaining: 8 },
  });
  place('q-nature-rock-1', 28.5, 10, {
    name: 'Veio de Ferro Leste',
    adventureStation: { kind: 'mining', remaining: 8 },
  });
  place('q-nature-rock-2', 27.5, 13.5, {
    name: 'Veio de Ferro Profundo',
    adventureStation: { kind: 'mining', remaining: 8 },
  });
  place('q-nature-rock-1', 24, 14, {
    name: 'Veio de Ferro da Encosta',
    adventureStation: { kind: 'mining', remaining: 8 },
  });
  place('q-home-wagon', 22.2, 9.2, { rotDeg: 15 });
  place('q-tavern-crate-metal', 23.0, 11.0);
  place('proc-brazier', 23.2, 12.5);
  place('q-item-hammer-war', 23.0, 11.0); // Em cima do caixote de suprimentos da pedreira
  place('quaternius-orc-barbarian', 25.5, 11.5, {
    name: 'Minerador Orc',
    rotDeg: -90,
    aiControlled: true,
    sheetPatch: { raceOrType: 'Orc', classOrRole: 'Minerador' },
    aiDescription:
      'Orc forte e bem-humorado especialista em extrair minério de ferro das rochas da encosta.',
    aiContext:
      'Você é o Minerador Orc da pedreira. Incentiva os aventureiros a pegar uma picareta no Mercador, bater nos veios de ferro aqui perto e levar o minério ao Mestre Ferreiro.',
  });

  // === POMAR SILVESTRE (Colheita de frutas + fauna ambiente) ===
  place('q-nature-bush', 21, 16.5, {
    name: 'Pomar de Amoras',
    adventureStation: { kind: 'fruit', remaining: 6 },
  });
  place('q-nature-bush', 23.5, 17.5, {
    name: 'Pomar de Maçãs',
    adventureStation: { kind: 'fruit', remaining: 6 },
  });
  place('q-nature-bush', 26, 16.5, {
    name: 'Arbusto Silvestre',
    adventureStation: { kind: 'fruit', remaining: 6 },
  });
  place('ambient-butterflies', 22.5, 17);
  place('q-nature-bush-flowers', 19.5, 17.5);
  place('q-nature-flowers', 24.8, 18.2);
  place('q-nature-mushroom', 26.8, 18.2);

  // === CABANA DE CAÇA, FOGUEIRA EM PEDRA & FLORESTA DE CAÇA (Oeste: sem cama no meio do nada!) ===
  place('q-house-cottage', 4, 15, {
    rotDeg: 0,
    collision: true,
    name: 'Cabana de Caça',
  });
  place('q-home-fence-wood', 2, 16.5, { rotDeg: 90 });
  place('q-tavern-barrel', 2.0, 15.2);
  place('q-tavern-crate-wood', 6.1, 15.5);
  place('proc-campfire', 7.5, 17.5, {
    name: 'Fogueira do Caçador',
    adventureStation: { kind: 'campfire' },
  });
  place('q-item-potion-hp', 6.1, 15.5); // Poção apoiada no caixote ao lado da cabana
  place('quaternius-elf-archer', 6.3, 17.3, {
    name: 'Caçadora Élfica',
    rotDeg: 135,
    aiControlled: true,
    sheetPatch: { raceOrType: 'Elfa', classOrRole: 'Caçadora' },
    aiDescription:
      'Rastreadora élfica dona da Cabana de Caça. Ensina a abater criaturas na floresta, recolher Couro Cru e Carne Crua e descansar dentro da cabana.',
    aiContext:
      'Você é a Caçadora Élfica da Cabana de Caça. Convida o jogador a entrar na cabana pela porta se quiser descansar ou pegar equipamento de patrulheiro, e caçar as criaturas na mata mais ao sul.',
  });
  place('ambient-birds', 3, 19);

  // Criaturas caçáveis na mata profunda ao sudoeste (fora do alcance de patrulha da vila e cabana)
  place('q-monster-slime', 3, 21.5, { name: 'Scarabara da Mata', hp: 20, aiControlled: true });
  place('q-monster-puglin', 5, 23.0, { name: 'Goblin Caçador', hp: 24, aiControlled: true });
  place('q-monster-bat', 2, 24.0, { name: 'Morcego da Floresta', hp: 20, aiControlled: true });
  place('q-monster-imp', 4, 25.5, { name: 'Diabrete Selvagem', hp: 26, aiControlled: true });

  // === PORTÃO DA PRAIA & PÍER DE PESCA (Sul alinhado à avenida central!) ===
  place('q-home-wall-arch', 12, 19.5, { rotDeg: 0 });
  place('proc-brazier', 10, 19.5);
  place('proc-brazier', 14, 19.5);
  place('q-home-fence-wood', 8, 19.5, { rotDeg: 0 });
  place('q-home-fence-wood', 9, 19.5, { rotDeg: 0 });
  place('q-home-fence-wood', 15, 19.5, { rotDeg: 0 });
  place('q-home-fence-wood', 16, 19.5, { rotDeg: 0 });

  place('q-tavern-barrel', 11.1, 22.8);
  place('q-tavern-crate-wood', 13.0, 22.8);
  place('proc-fishing-rod', 11.2, 24.3, {
    collision: false,
    name: 'Varas de Pesca do Píer',
    adventureStation: { kind: 'fishing' },
  });
  place('proc-fish-basket', 13.05, 25.0, { collision: false });
  place('proc-fishing-net', 13.0, 26.5, { collision: false });
  place('proc-brazier', 13.1, 27.2);
  place('quaternius-elf-ranger', 12, 25.8, {
    name: 'Velho Pescador',
    rotDeg: 0,
    aiControlled: true,
    adventureStation: { kind: 'fishing' },
    sheetPatch: { raceOrType: 'Elfo', classOrRole: 'Pescador' },
    aiDescription:
      'Pescador paciente da Baía Turquesa. Conhece os melhores pontos para lançar a linha e fisgar peixes frescos.',
    aiContext:
      'Você é o Velho Pescador do píer. Convida o jogador a lançar a linha nas águas cristalinas ao redor do píer e assar o peixe na fogueira ou vender para o Mercador.',
  });
  place('proc-reeds', 7.5, 22.6, { collision: false });
  place('proc-reeds', 14.4, 22.6, { collision: false, rotDeg: 90 });
  place('proc-reeds', 17.6, 22.6, { collision: false });
  place('proc-reeds', 3.6, 28.6, { collision: false, rotDeg: 90 });

  // === ILHA DAS RUÍNAS ANTIGAS & COVIL DO DRAGÃO ANCIÃO (Sudeste) ===
  place('q-dungeon-arch', 23, 22.5, { rotDeg: 90, collision: false });
  place('q-dungeon-column', 23.8, 21.2);
  place('q-dungeon-column', 23.5, 29);
  place('q-dungeon-column', 29.5, 23.5);
  place('q-dungeon-statue', 29.0, 21.8, { rotDeg: -135 });
  place('q-dungeon-spikes', 25.2, 23.2, { collision: false });
  place('q-dungeon-cage', 23, 27.5);
  place('q-dungeon-skull', 24.5, 25.8, { collision: false });
  place('q-dungeon-cobweb', 23.6, 21.6, { collision: false });
  place('proc-brazier', 24.9, 21.3);
  place('proc-brazier', 23.8, 23.8);

  // Tesouro Lendário das Ruínas (organizado em torno do pedestal antigo)
  place('q-dungeon-pedestal', 26.2, 21.3);
  place('q-item-coins-50', 26.2, 21.3);
  place('q-dungeon-chest-gold', 27.5, 21.3);
  place('q-item-shield-celtic', 25.0, 22.2);
  place('q-item-sword-golden', 26.2, 22.2);
  place('q-item-bow-golden', 27.4, 22.2);
  place('q-item-potion-hp-big', 23.0, 21.4);
  place('q-item-armor-dark', 23.5, 28.5);

  // Bestiário Épico das Ruínas & Dragão Ancião sobre o platô de basalto
  place('q-monster-dragon', 27.5, 25.8, {
    rotDeg: -135,
    name: 'Dragão Ancião do Vale',
    hp: 120,
    aiControlled: true,
  });
  place('q-monster-skeleton', 24.3, 24.8, { name: 'Guardião Esqueleto', hp: 34, aiControlled: true });
  place('q-monster-orc-raider', 24.3, 27.2, { name: 'Orc Saqueador', hp: 38, aiControlled: true });
  place('q-monster-dark-knight', 27.4, 23.2, { name: 'Cavaleiro Renegado', hp: 42, aiControlled: true });

  // === VEGETAÇÃO, ÁRVORES & DETALHES NATURAIS ===
  const trees: Array<[string, number, number]> = [
    ['q-nature-pine-1', 2, 1],
    ['q-nature-tree-1', 5, 1],
    ['q-nature-tree-2', 1, 5],
    ['q-nature-pine-2', 24, 1],
    ['q-nature-pine-1', 30, 1],
    ['q-nature-tree-1', 22, 5],
    ['q-nature-tree-2', 1, 13],
    ['q-nature-tree-1', 1, 18],
    ['q-nature-twisted', 1, 21],
    ['q-nature-pine-1', 1, 25],
    ['q-nature-tree-2', 2, 29],
    ['q-nature-pine-2', 30, 17],
    ['q-nature-tree-1', 28, 17.5],
  ];
  for (const [cid, tx, tz] of trees) {
    place(cid, tx, tz, { rotDeg: ((tx * 37 + tz * 29) % 4) * 90 });
  }
  place('q-nature-bush-flowers', 7, 5);
  place('q-nature-bush-flowers', 16, 4);
  place('q-nature-bush-flowers', 22, 3);
  place('q-nature-flowers', 10, 16);
  place('q-nature-flowers', 15, 17);
  place('q-nature-fern', 6, 19);
  place('q-nature-fern', 6, 25);
  place('q-nature-mushroom', 2, 22);
  place('q-nature-rock-1', 30, 7);
  place('q-nature-rock-1', 30, 15);

  // === PORTAS REAIS PARA OS INTERIORES + PORTAL DE VIAGEM COSTEIRA ===
  addPortal(
    11,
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
    19,
    6.4,
    'Entrar no Chalé da Vila',
    'interior_chale',
    'Chalé da Vila (Interior)',
    6.5,
    9.2,
    '#f59e0b',
    1.15
  );
  addPortal(
    4,
    17,
    'Entrar na Cabana de Caça',
    'interior_cabana',
    'Cabana de Caça (Interior)',
    6.5,
    7.2,
    '#10b981',
    1.15
  );
  addPortal(
    16.5,
    21.5,
    'Viagem · Baía Dourada & Farol',
    'area_costeira',
    'Área Costeira — Baía Dourada',
    11,
    3,
    '#06b6d4',
    1.2
  );

  return {
    cols,
    rows,
    environment: 'sunny',
    spawnPoint: { x: 12, z: 11 },
    tiles,
    miniatures,
    annotations,
  };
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

  // Entrada da Taverna & Casa (estandartes parafusados direto na parede da fachada + barril + fogueira)
  place('q-tavern-banner', 8.05, 6.35, { rotDeg: -90 });
  place('q-tavern-banner', 9.95, 6.35, { rotDeg: -90 });
  place('q-tavern-banner', 19.0, 5.5, { rotDeg: -90 });
  place('q-tavern-barrel', 11, 6);
  place('proc-campfire', 12, 7, { adventureStation: { kind: 'campfire' } });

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
  place('q-nature-rock-2', 20, 10, {
    name: 'Veio de Ferro da Colina',
    adventureStation: { kind: 'mining', remaining: 8 },
  });
  place('q-nature-bush', 18, 17, {
    name: 'Pomar de Amoras',
    adventureStation: { kind: 'fruit', remaining: 6 },
  });
  place('q-nature-bush-flowers', 5, 7);
  place('q-nature-bush-flowers', 16, 8);
  place('q-nature-bush-flowers', 17, 14);
  place('q-nature-bush-flowers', 6, 19);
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
    adventureStation: { kind: 'merchant' },
    aiDescription:
      'Mercadora esperta e misteriosa no estilo do Mercador de Resident Evil 4. Chama os clientes de "estranho" ou "viajante", adora negociar, comprar relíquias e vender suprimentos.',
    aiContext:
      'Você é a Mercadora da Praça de Arne, com jeito carismático e malicioso inspirado no Mercador de Resident Evil 4. Usa risadas curtas ("Heh heh..."), chama clientes de "estranho" ou "viajante", pergunta "O que está comprando?" e "O que está vendendo?", e adora negociar bons acordos.',
  });
  place('quaternius-knight', 7, 12, {
    name: 'Mestre Ferreiro',
    rotDeg: 90,
    aiControlled: true,
    adventureStation: { kind: 'blacksmith' },
    aiDescription:
      'Mestre ferreiro entusiasmado e orgulhoso da sua forja. Fala com frases marcantes sobre aço, armaduras e materiais e adora negociar com aventureiros.',
    aiContext:
      'Você é o Mestre Ferreiro de Arne. Fala com energia e humor no estilo mercador clássico de RPG/RE4, chama clientes de "estranho" ou "viajante", elogia bom aço, compra minérios/couro e forja armaduras resistentes.',
  });

  // Portais bem posicionados e coerentes:
  // 1) Porta da frente da Taverna & Casa -> abre o interior completo!
  // 2) Porta do Chalé da Vila -> abre o interior do Chalé!
  // 3) No portão sul da estrada -> leva à Área Costeira!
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
    15,
    7.0,
    'Entrar no Chalé da Vila',
    'interior_chale',
    'Chalé da Vila (Interior)',
    6.5,
    9.2,
    '#f59e0b',
    1.1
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
  place('proc-fireplace', 9.5, 0.34, { rotDeg: 0, adventureStation: { kind: 'campfire' } });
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
 * 2B. CABANA DE CAÇA — INTERIOR COMPLETO
 * Interior rústico 12×10 fechado com paredes sólidas em todo o perímetro: lareira de pedra,
 * canto de descanso com cama (dentro de casa!), armário, bancada de caça com arcos e traje de patrulheiro.
 */
function buildInteriorCabana(): BuiltMapPreset {
  const cols = 12;
  const rows = 10;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'wood',
    0
  );

  // Lareira de pedra ao nordeste + soleira da porta ao sul
  fill(7, 0, 9, 2, 'cobble', 0);
  fill(5, 8, 7, 9, 'cobble', 0);

  // Paredes perimetrais 100% fechadas (módulos de largura 2.005 em passo de 2.0 cobrindo [-0.5..11.5] x [-0.5..9.5])
  const northWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-plaster', 6.5],
    ['q-home-wall-brick', 8.5],
    ['q-home-wall-plaster', 10.5],
  ];
  for (const [cid, wx] of northWalls) {
    place(cid, wx, -0.3, { rotDeg: 0, collision: true });
  }

  const southWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-window', 8.5],
    ['q-home-wall-plaster', 10.5],
  ];
  for (const [cid, wx] of southWalls) {
    place(cid, wx, 9.3, { rotDeg: 180, collision: true });
  }
  place('q-home-wall-door', 6.5, 9.3, { rotDeg: 180, collision: false });

  const sideZs = [0.5, 2.5, 4.5, 6.5, 8.5];
  for (const wz of sideZs) {
    place(wz === 2.5 || wz === 6.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', -0.3, wz, {
      rotDeg: 90,
      collision: true,
    });
    place(wz === 2.5 || wz === 6.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', 11.3, wz, {
      rotDeg: -90,
      collision: true,
    });
  }

  // Quarto & descanso aconchegante no canto noroeste (cama encostada nas paredes internas!)
  place('q-home-bed', 1.1, 0.72, { rotDeg: 90 });
  place('q-home-bookcase', 3.8, 0.07, { rotDeg: 0 });
  place('q-home-cabinet', 0.1, 3.8, { rotDeg: 90 });
  place('q-item-potion-hp-big', 0.12, 3.8);

  // Lareira acesa para cozinhar carne da caça + mesa da cabana
  place('proc-fireplace', 8.5, 0.34, { rotDeg: 0, adventureStation: { kind: 'campfire' } });
  place('q-tavern-table', 4.4, 4.8);
  place('q-tavern-chair', 2.7, 4.8, { rotDeg: 90 });
  place('q-tavern-bench', 4.4, 5.9, { rotDeg: 180 });
  place('q-tavern-candlestick', 4.4, 4.8);
  place('q-item-ale-mug', 5.05, 4.85);

  // Arsenal & bancada da caçadora encostados na parede leste + despensa ao fundo
  place('q-home-weapon-stand', 10.66, 2.4, { rotDeg: -90 });
  place('q-home-workbench', 9.5, 5.4, { rotDeg: 0 });
  place('q-item-bow-recurve', 9.1, 5.4);
  place('q-item-dagger', 9.9, 5.4);
  place('q-dungeon-chest-wood', 10.3, 8.5, { rotDeg: 180 });
  place('q-item-armor-ranger', 1.6, 8.2);
  place('q-tavern-barrel', 0.3, 7.2);
  place('q-tavern-crate-wood', 3.2, 8.6);

  // Lustres & estandartes presos no alto
  place('q-tavern-chandelier', 3.5, 3.5);
  place('q-tavern-chandelier', 8.5, 4.5);
  place('q-tavern-banner', 6.5, 0.24, { rotDeg: -90 });
  place('q-tavern-banner', 10.76, 4.2, { rotDeg: 180 });

  addPortal(
    6.5,
    8.3,
    'Sair para o Grande Vale',
    'vale_completo',
    'Grande Vale Completo',
    4,
    17.8,
    '#10b981',
    1.15
  );

  return {
    cols,
    rows,
    environment: 'interior-wood',
    spawnPoint: { x: 6.5, z: 7.2 },
    tiles,
    miniatures,
    annotations,
  };
}

/**
 * 2C. CHALÉ DA VILA — INTERIOR COMPLETO
 * Casa residencial 14×12 cercada por paredes sólidas: sala de estar com lareira e mesa,
 * despensa de maçãs/barris e quarto privativo separado por parede e arco com cama real dentro de casa.
 */
function buildInteriorChale(): BuiltMapPreset {
  const cols = 14;
  const rows = 12;
  const { tiles, miniatures, annotations, fill, place, addPortal } = makeGridBuilder(
    cols,
    rows,
    'wood',
    0
  );

  fill(7, 0, 10, 2, 'cobble', 0);
  fill(5, 10, 7, 11, 'cobble', 0);

  // Perímetro 100% fechado cobrindo [-0.5..13.5] x [-0.5..11.5]
  const northWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-brick', 6.5],
    ['q-home-wall-brick', 8.5],
    ['q-home-wall-window', 10.5],
    ['q-home-wall-plaster', 12.5],
  ];
  for (const [cid, wx] of northWalls) {
    place(cid, wx, -0.3, { rotDeg: 0, collision: true });
  }

  const southWalls: Array<[string, number]> = [
    ['q-home-wall-plaster', 0.5],
    ['q-home-wall-window', 2.5],
    ['q-home-wall-plaster', 4.5],
    ['q-home-wall-plaster', 8.5],
    ['q-home-wall-window', 10.5],
    ['q-home-wall-plaster', 12.5],
  ];
  for (const [cid, wx] of southWalls) {
    place(cid, wx, 11.3, { rotDeg: 180, collision: true });
  }
  place('q-home-wall-door', 6.5, 11.3, { rotDeg: 180, collision: false });

  const sideZs = [0.5, 2.5, 4.5, 6.5, 8.5, 10.5];
  for (const wz of sideZs) {
    place(wz === 2.5 || wz === 8.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', -0.3, wz, {
      rotDeg: 90,
      collision: true,
    });
    place(wz === 2.5 || wz === 8.5 ? 'q-home-wall-window' : 'q-home-wall-plaster', 13.3, wz, {
      rotDeg: -90,
      collision: true,
    });
  }

  // Divisória do quarto (x = 5.5, z = 0..7.5) com arco aberto de passagem
  place('q-home-wall-plaster', 5.5, 0.5, { rotDeg: 90, collision: true });
  place('q-home-wall-plaster', 5.5, 2.5, { rotDeg: 90, collision: true });
  place('q-home-wall-arch', 5.5, 4.5, { rotDeg: 90, collision: false });
  place('q-home-wall-plaster', 5.5, 6.5, { rotDeg: 90, collision: true });
  place('q-home-wall-plaster', 0.5, 7.5, { rotDeg: 180, collision: true });
  place('q-home-wall-plaster', 2.5, 7.5, { rotDeg: 180, collision: true });
  place('q-home-wall-plaster', 4.5, 7.5, { rotDeg: 180, collision: true });

  // Quarto Privativo (Oeste)
  place('q-home-bed', 0.95, 0.72, { rotDeg: 90 });
  place('q-home-bookcase', 3.6, 0.07, { rotDeg: 0 });
  place('q-home-cabinet', 0.1, 4.2, { rotDeg: 90 });
  place('q-dungeon-chest-wood', 4.4, 6.9, { rotDeg: 180 });
  place('q-item-potion-hp-big', 0.12, 4.2);

  // Sala de Jantar, Lareira & Despensa (Leste/Sul)
  place('proc-fireplace', 8.5, 0.34, { rotDeg: 0, adventureStation: { kind: 'campfire' } });
  place('q-home-cauldron', 6.8, 1.2);
  place('q-tavern-table', 9.3, 5.2);
  place('q-tavern-bench', 9.3, 6.3, { rotDeg: 180 });
  place('q-tavern-chair', 7.6, 5.2, { rotDeg: 90 });
  place('q-tavern-chair', 11.0, 5.2, { rotDeg: -90 });
  place('q-tavern-candlestick', 9.3, 5.2);
  place('q-item-wine-chalice', 9.95, 5.25);
  place('q-tavern-barrel-apples', 12.6, 1.5);
  place('q-tavern-barrel', 12.6, 3.0);
  place('q-tavern-crate-wood', 12.6, 4.4);
  place('q-home-bookcase', 12.93, 8.2, { rotDeg: -90 });
  place('q-tavern-barrel', 0.3, 9.2);
  place('q-tavern-crate-wood', 1.6, 10.6);

  place('q-tavern-chandelier', 2.8, 3.8);
  place('q-tavern-chandelier', 9.3, 5.2);
  place('q-tavern-banner', 6.5, 0.24, { rotDeg: -90 });
  place('q-tavern-banner', 0.24, 9.8, { rotDeg: 0 });

  addPortal(
    6.5,
    10.3,
    'Sair para o Grande Vale',
    'vale_completo',
    'Grande Vale Completo',
    19,
    7.0,
    '#f59e0b',
    1.15
  );

  return {
    cols,
    rows,
    environment: 'interior-wood',
    spawnPoint: { x: 6.5, z: 9.2 },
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

  // Área de pesca legível: equipamento, captura exposta e rede no próprio píer.
  place('q-home-fence-wood', 2, 8, { rotDeg: 0 });
  place('q-home-fence-wood', 7, 7, { rotDeg: 90 });
  place('q-tavern-barrel', 6, 8);
  place('q-tavern-crate-wood', 7, 8);
  place('q-tavern-crate-metal', 5, 13);
  place('q-tavern-barrel', 5, 14);
  place('proc-fishing-rod', 5.25, 12.25, {
    collision: false,
    name: 'Vara de Pesca do Píer',
    adventureStation: { kind: 'fishing' },
  });
  place('proc-fish-basket', 7.05, 13.35, { collision: false });
  place('proc-fishing-net', 7.0, 15.05, { collision: false });
  place('q-home-wagon', 8, 6, { rotDeg: 25 });
  place('proc-brazier', 7, 16);

  // NPC Pescador no píer
  place('quaternius-elf-ranger', 6, 15, {
    name: 'Pescador de Arne',
    rotDeg: 0,
    aiControlled: true,
    adventureStation: { kind: 'fishing' },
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
  place('proc-reeds', 8.15, 19.8, { collision: false });
  place('proc-reeds', 17.85, 20.5, { collision: false, rotDeg: 90 });

  // Portal na Cabana do Pescador -> entra no interior acolhedor + Portal de volta para a Vila de Arne
  addPortal(
    4,
    7,
    'Entrar na Cabana do Pescador',
    'interior_cabana',
    'Cabana do Pescador (Interior)',
    6.5,
    7.2,
    '#10b981',
    1.1
  );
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
    case 'vale_completo':
      return buildValeCompleto();
    case 'vila_arne':
    case 'oceanhorn_arne':
    case 'oceanhorn_citadel':
    case 'village_forest':
      return buildVilaArne();
    case 'interior_casa':
    case 'oceanhorn_tavern_interior':
    case 'medieval_tavern':
      return buildInteriorCasa();
    case 'interior_cabana':
      return buildInteriorCabana();
    case 'interior_chale':
      return buildInteriorChale();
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
 * Monta o mundo narrativo completo com 6 cenários interligados começando no Grande Vale Completo (32×32):
 * 1) Grande Vale Completo (Tudo em 1) <-> interiores reais (Taverna, Cabana de Caça, Chalé da Vila)
 * <-> Área Costeira (Baía & Ruínas) + Vila de Arne (Clássica).
 */
export function buildConnectedDemoWorld(): ConnectedDemoWorld {
  const defs: Array<{ id: string; preset: MapPresetId; name: string }> = [
    { id: 'scene-vale', preset: 'vale_completo', name: '🌟 Grande Vale Completo (Tudo em 1)' },
    { id: 'scene-interior', preset: 'interior_casa', name: 'Casa & Taverna (Interior)' },
    { id: 'scene-cabana', preset: 'interior_cabana', name: 'Cabana de Caça (Interior)' },
    { id: 'scene-chale', preset: 'interior_chale', name: 'Chalé da Vila (Interior)' },
    { id: 'scene-costa', preset: 'area_costeira', name: 'Área Costeira — Baía Dourada' },
    { id: 'scene-vila', preset: 'vila_arne', name: 'Vila de Arne (Clássica)' },
  ];

  const presetToSceneId: Record<string, string> = Object.fromEntries(
    defs.map((d) => [d.preset, d.id])
  );

  const scenes: Record<string, import('../types/vtt').RoomScene> = {};
  const miniatures: Record<string, MiniatureData> = {};
  let spawnPoint = { x: 12, z: 11 };

  for (const def of defs) {
    const built = buildMapPreset(def.preset);
    if (def.id === 'scene-vale') {
      spawnPoint = built.spawnPoint;
    }

    const linkedAnnotations: Record<string, MapAnnotation> = {};
    for (const [aid, ann] of Object.entries(built.annotations)) {
      const uniqueAid = `${def.id}-${aid}`;
      let mappedTarget =
        ann.targetMap && presetToSceneId[ann.targetMap]
          ? presetToSceneId[ann.targetMap]
          : ann.targetMap;
      let targetX = ann.targetX;
      let targetZ = ann.targetZ;
      let label = ann.label;
      let targetMapName = ann.targetMapName;

      // Todos os portais de saída dos interiores voltam diretamente para a porta certa no Grande Vale!
      if (def.id === 'scene-interior' && ann.targetMap === 'vila_arne') {
        mappedTarget = 'scene-vale';
        targetX = 11;
        targetZ = 8;
        label = 'Sair para o Grande Vale';
        targetMapName = '🌟 Grande Vale Completo (Tudo em 1)';
      } else if (def.id === 'scene-cabana' && ann.targetMap === 'vale_completo') {
        mappedTarget = 'scene-vale';
        targetX = 4;
        targetZ = 17.8;
        label = 'Sair para o Grande Vale';
        targetMapName = '🌟 Grande Vale Completo (Tudo em 1)';
      } else if (def.id === 'scene-chale' && ann.targetMap === 'vale_completo') {
        mappedTarget = 'scene-vale';
        targetX = 19;
        targetZ = 7.0;
        label = 'Sair para o Grande Vale';
        targetMapName = '🌟 Grande Vale Completo (Tudo em 1)';
      } else if (def.id === 'scene-costa' && ann.targetMap === 'vila_arne') {
        mappedTarget = 'scene-vale';
        targetX = 15.0;
        targetZ = 21.5;
        label = 'Estrada · Grande Vale Completo';
        targetMapName = '🌟 Grande Vale Completo (Tudo em 1)';
      }

      linkedAnnotations[uniqueAid] = {
        ...ann,
        id: uniqueAid,
        label,
        targetMap: mappedTarget,
        targetMapName,
        targetX,
        targetZ,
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
    activeSceneId: 'scene-vale',
    scenes,
    miniatures,
    spawnPoint,
  };
}
