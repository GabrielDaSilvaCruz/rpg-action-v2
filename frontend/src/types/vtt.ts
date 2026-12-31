export type Role = 'gm' | 'player';

export type GmSelectionLayer = 'all' | 'characters' | 'props';

export type TerrainKind =
  | 'void'
  | 'stone'
  | 'grass'
  | 'wood'
  | 'cobble'
  | 'water'
  | 'lava'
  | 'snow'
  | 'sand';

export type PropKind =
  | 'none'
  | 'wall'
  | 'wall_torch'
  | 'pillar'
  | 'brazier'
  | 'chest'
  | 'tree'
  | 'stairs'
  | 'arch'
  | 'table'
  | 'bookshelf'
  | 'barrel'
  | 'altar'
  | 'throne'
  | 'bed'
  | 'fireplace'
  | 'crystal'
  | 'grave'
  | 'bridge'
  | 'fountain'
  | 'fishing_rod'
  | 'fish_basket'
  | 'fishing_net'
  | 'reeds';

export interface TileCell {
  x: number;
  z: number;
  terrain: TerrainKind;
  elevation: number; // 0 to 4
  prop: PropKind;
  propRotation: number; // 0, 1, 2, 3 (90 deg steps)
  collision?: boolean;
}

export type FootprintSize = 0.5 | 1 | 2 | 3 | 4;

export type BaseStyle = 'rune' | 'cobble' | 'moss' | 'magma' | 'royal';

export type BuiltinMiniKind =
  | 'paladin'
  | 'mage'
  | 'rogue'
  | 'barbarian'
  | 'cleric'
  | 'bard'
  | 'ranger'
  | 'goblin'
  | 'skeleton'
  | 'orc'
  | 'beholder'
  | 'mimic'
  | 'dragon'
  | 'golem';

export type ModelFormat = 'builtin' | 'stl' | 'obj' | 'glb' | 'gltf' | 'image';

export type MiniFinish =
  | 'resin'
  | 'bronze'
  | 'stone'
  | 'gold'
  | 'arcane'
  | 'original';

export interface SheetAttack {
  name: string;
  bonus: string;
  damage: string;
  /** false = não rola acerto (acerta sozinho, só rola dano). Padrão: rola d20 + bônus contra a CA. */
  needsHit?: boolean;
  /** Alcance em casas. Vazio = corpo a corpo (1), ou 12 se o nome parece de distância. */
  range?: number;
}

export interface CharacterSheet {
  isMonster: boolean;
  hiddenFromPlayers: boolean;
  raceOrType: string;
  classOrRole: string;
  levelOrCr: string;
  ac: number;
  speed: string;
  initiativeBonus: number;
  stats: {
    str: number;
    dex: number;
    con: number;
    int: number;
    wis: number;
    cha: number;
  };
  attacks: SheetAttack[];
  abilities: string;
  equipment: string;
  notes: string;
  /** Contexto para a IA: história, o que sabe, segredos e objetivos. Só o próprio personagem "lê". */
  aiContext?: string;
}

export interface RigPoint {
  /** Posicao lateral normalizada pela altura do modelo (+esquerda, -direita). */
  x: number;
  /** Altura normalizada [0..1] (0 = pes, 1 = topo da cabeca). */
  y: number;
  /** Profundidade normalizada pela altura do modelo (+frente, -costas). */
  z: number;
}

export interface RigAccessoryLine {
  enabled: boolean;
  base: RigPoint;
  tip: RigPoint;
  /** Raio de captura normalizado pela altura do modelo (ex.: 0.08..0.25). */
  radius?: number;
}

export interface RigConfig {
  enabled: boolean;
  chin: RigPoint;
  chest: RigPoint;
  groin: RigPoint;
  shoulderL: RigPoint;
  elbowL: RigPoint;
  wristL: RigPoint;
  /** Centro da palma esquerda. Opcional para manter rigs antigos compativeis. */
  handL?: RigPoint;
  /** Ponta dos dedos da mao esquerda. */
  fingerL?: RigPoint;
  shoulderR: RigPoint;
  elbowR: RigPoint;
  wristR: RigPoint;
  /** Centro da palma direita. Opcional para manter rigs antigos compativeis. */
  handR?: RigPoint;
  /** Ponta dos dedos da mao direita. */
  fingerR?: RigPoint;
  kneeL: RigPoint;
  ankleL: RigPoint;
  toeL?: RigPoint;
  kneeR: RigPoint;
  ankleR: RigPoint;
  toeR?: RigPoint;
  /** Arma, espada ou cajado rigido na mao direita. */
  weaponR?: RigAccessoryLine;
  /** Escudo, arma ou cajado rigido na mao esquerda. */
  weaponL?: RigAccessoryLine;
  /** Capa ou manto nas costas (com osso proprio que esvoaca ao andar/correr). */
  cape?: RigAccessoryLine;
}

export type HeroLineage = 'human' | 'elf' | 'orc' | 'dwarf' | 'halfling' | 'drow' | 'tiefling' | 'aasimar' | 'goblin';
export type QuaterniusRaceId = `${HeroLineage}_${'male' | 'female'}`;
export type RelicStyle = 'sun' | 'skull' | 'frost' | 'eclipse' | 'obsidian';
export type HeroAdornment = RelicStyle | 'none' | 'diadem' | 'antlers' | 'goggles' | 'astral' | 'crimson' | 'bone';
export type Regalia = RelicStyle | 'astral' | 'crimson' | 'bone';

export type QuaterniusOutfitStyle = 'none' | 'ranger' | 'peasant';

export interface ModularEquipmentConfig {
  /** Corpo base / raca do personagem modular Quaternius */
  race?: QuaterniusRaceId;
  physique?: 'original' | 'heroic' | 'bold' | 'athletic';
  hairTint?: string;
  tunicTint?: string;
  legTint?: string;
  scarfTint?: string;
  adornment?: HeroAdornment;
  regalia?: Regalia;
  capeStyle?: Regalia | 'none';
  bodice?: 'lace' | 'wrap' | 'vest';
  skirt?: Regalia | 'none';
  chestFit?: -1 | 0 | 1;
  hipFit?: -1 | 0 | 1;
  armFit?: -1 | 0 | 1;
  /** Tom de pele para humanos ('light' | 'dark') */
  skinTone?: 'light' | 'dark';
  /** Penteado acoplado na cabeca ('none' | 'hair_long' | 'hair_braid' | 'hair_parted' | 'hair_buns' | 'hair_buzzed' | 'hair_buzzed_female') */
  hair?: string;
  /** Barba acoplada na cabeca */
  beard?: boolean;
  /** Esconder chifres do Elfo */
  hideHorns?: boolean;
  /** Estilo do peitoral / armadura superior */
  torso?: QuaterniusOutfitStyle | 'short';
  /** Estilo das mangas / bracos */
  arms?: QuaterniusOutfitStyle;
  /** Estilo das calcas */
  legs?: QuaterniusOutfitStyle | 'short';
  /** Estilo das botas */
  boots?: QuaterniusOutfitStyle;
  /** Capuz modular */
  hood?: boolean;
  /** Ombreiras modulares */
  pauldrons?: boolean;
  /** Cintos e bolsas modulares */
  belts?: boolean;
  /** Bracadeiras modulares */
  bracers?: boolean;
  /** Joelheiras modulares */
  kneepads?: boolean;
  /** Paleta de textura do kit Ranger (1 = Floresta, 2 = Sombrio, 3 = Guarda) */
  rangerVariant?: 1 | 2 | 3;
  /** Paleta de textura do kit Campones/Tunica (1..3) */
  peasantVariant?: 1 | 2 | 3;
  /** Cor opcional aplicada sobre a armadura ('' = textura original) */
  armorTint?: string;
  /** Acabamento metalico de placas na armadura */
  metallicArmor?: boolean;
  /** Arma destacavel equipada na mao direita ('none' ou ID do catalogo de armas) */
  rightHandWeapon?: string;
  /** Escudo ou arma secundaria na mao esquerda ('none' ou ID do catalogo de armas/escudos) */
  leftHandWeapon?: string;
}

export type PickupItemKind =
  | 'weapon'
  | 'shield'
  | 'armor'
  | 'potion_hp'
  | 'potion_mp'
  | 'coins'
  | 'misc';

export interface PickupItemData {
  kind: PickupItemKind;
  /** ID da arma ou escudo no catalogo modular Quaternius (ex.: 'sword_iron', 'shield_heater') */
  weaponId?: string;
  /** Patch de armadura aplicado ao vestir o item */
  armorPatch?: Partial<ModularEquipmentConfig>;
  /** Pontos de vida restaurados ao consumir (ex.: 15 para Pocao de Vida) */
  healHp?: number;
  /** Pontos de fome restaurados ao comer. */
  foodValue?: number;
  /** Hidratação restaurada ao consumir. */
  waterValue?: number;
  /** Quantidade de moedas ao pegar */
  coins?: number;
  /** URL do modelo 3D usada ao largar o item de volta no chao */
  modelUrl?: string;
  /** Descricao curta do item */
  description?: string;
  /** Recompensa autoritativa ao recolher ave abatida ou peixe boiando na água. */
  wildlifeLoot?: {
    kind: 'bird' | 'fish';
    name: string;
    huntingXp: number;
    fishingXp?: number;
    lootSummary: string;
    items: Array<{
      name: string;
      kind: PickupItemKind;
      quantity: number;
      foodValue?: number;
      waterValue?: number;
      description?: string;
    }>;
  };
}

export interface InventoryItem {
  id: string;
  name: string;
  kind: PickupItemKind;
  quantity: number;
  weaponId?: string;
  armorPatch?: Partial<ModularEquipmentConfig>;
  healHp?: number;
  foodValue?: number;
  waterValue?: number;
  coins?: number;
  modelUrl?: string;
  description?: string;
}

export type AdventureStationKind = 'merchant' | 'blacksmith' | 'fishing' | 'mining' | 'fruit' | 'campfire';

export interface SurvivalStats {
  /** 0 = faminto, 100 = saciado. */
  hunger: number;
  /** 0 = exausto, 100 = descansado. */
  energy: number;
  /** 0 = com sede, 100 = hidratado. Opcional em personagens antigos. */
  hydration?: number;
  /** Timestamp usado para a queda gradual dos medidores. */
  lastUpdated: number;
}

export interface Roast {
  stationId: string;
  ingredient: string;
  startedAt: number;
}

export interface AdventureStationData {
  kind: AdventureStationKind;
  remaining?: number;
  respawnsAt?: number;
  /** Um estágio por impacto, de inteira (0) até quebrada (5). */
  damageStage?: 0 | 1 | 2 | 3 | 4 | 5;
  /** Direção de cada golpe para reconstruir as faces quebradas ao entrar na sala. */
  miningAngles?: number[];
}

export interface GatheringTarget {
  fishIndex?: number;
  stationId: string;
  /** Centro da célula de água ou da rocha, no espaço do cenário. */
  x: number;
  z: number;
  originX: number;
  originZ: number;
}

export interface AdventureProgress {
  fishingXp?: number;
  miningXp?: number;
  foragingXp?: number;
  craftingXp?: number;
  huntingXp?: number;
  persuasionXp?: number;
  starterQuest?: {
    fished?: boolean;
    sold?: boolean;
    mined?: boolean;
    crafted?: boolean;
    rewarded?: boolean;
  };
}

export type NpcAttitude =
  | 'hostil'
  | 'desconfiado'
  | 'indiferente'
  | 'amigavel'
  | 'aliado'
  | 'devoto';

export interface NpcRelationship {
  trust: number;
  respect: number;
  fear: number;
  attitude: NpcAttitude;
  lastReason?: string;
  updatedAt: number;
}

export interface MiniatureData {
  id: string;
  name: string;
  format: ModelFormat;
  builtinKind?: BuiltinMiniKind;
  assetId?: string;
  assetName?: string;
  remoteUrl?: string;
  x: number;
  z: number;
  rotationY: number;
  footprint: FootprintSize;
  scaleMultiplier: number;
  fixZUp: boolean;
  modelRotX?: number; // Rotacao extra em graus no eixo X (0, 90, 180, 270)
  modelRotY?: number; // Rotacao extra em graus no eixo Y / horizontal (0, 90, 180, 270)
  modelRotZ?: number; // Rotacao extra em graus no eixo Z (0, 90, 180, 270)
  showBase: boolean;
  baseStyle?: BaseStyle;
  color: string;
  finish: MiniFinish;
  hp: number;
  maxHp: number;
  ownerName: string; // '' = any player, '__GM__' = GM locked, or specific player name
  ownerUid?: string;
  isPropOnly?: boolean;
  aiDescription?: string; // Descrição livre para ajudar a IA a identificar este personagem ou objeto de cenário
  collision?: boolean | null;
  collisionWidth?: number | null;
  collisionDepth?: number | null;
  sheet?: CharacterSheet;
  sceneId?: string; // ID do mapa/cenário em que esta miniatura se encontra
  /** Histórico sincronizado de entradas por portal para voltar à mesma posição de origem. */
  portalReturnStack?: Array<{
    sceneId: string;
    x: number;
    z: number;
    sceneName: string;
    entryRotY: number;
  }>;
  /** Ação contínua visível no mundo 3D enquanto pesca ou minera. */
  activityPose?: 'fishing' | 'mining' | null;
  activityTarget?: GatheringTarget | null;
  /** Fase atual do gesto para posicionar ferramentas e linha no mundo 3D. */
  activityPhase?: 'bait' | 'cast' | 'waiting' | 'bite' | 'reel' | 'ready' | 'swing' | null;
  activityPhaseStartedAt?: number | null;
  aiControlled?: boolean;
  /** 0 PV em combate: salvaguardas contra a morte (D&D 5e). */
  deathSaves?: { successes: number; failures: number; stable: boolean; dead?: boolean } | null;
  /** Morreu em combate: vai apagando na tela até o servidor remover. */
  dead?: boolean; // Personagem anda sozinho pelo mapa (IA roda no servidor: backend/src/modules/rooms/npc-ai)
  autoRig?: boolean; // Mapeia um esqueleto humanoide no modelo 3D (sem animacao) para andar com pernas e bracos
  rigConfig?: RigConfig | null; // Pontos de juntas mapeados manualmente (estilo Mixamo/Meshy)
  aiUsePortals?: boolean; // Com IA ativa: entra em portais, visita o outro mapa e volta para onde estava
  recruitedByUserId?: string; // Conta que recrutou este personagem pelo diálogo
  recruitedByName?: string; // Nome exibido do recrutador / grupo
  recruitedPlayerMiniId?: string; // Personagem que o recrutado segue continuamente
  pose?: 'standing' | 'sitting' | 'lying' | 'crouching'; // Postura sincronizada (em pé, sentado, deitado, agachado)
  /** Ação animada pontual sincronizada (pegar item, beber poção, interagir, rolar, dançar, guardar armas, pular). */
  actionAnim?: { kind: 'pickup' | 'consume' | 'interact' | 'roll' | 'dance' | 'sheath' | 'jump' | 'fishCast' | 'fishReel' | 'hunt' | 'skin' | 'mine' | 'forage' | 'craft' | 'persuade'; seq: number; drinkUrl?: string } | null;
  restingOnId?: string | null; // Objeto de cenário usado para descansar
  restingSlot?: number | null; // Vaga lateral em camas com mais de um lugar
  restingSide?: number | null; // Lateral de acesso ao colchão no eixo X do móvel
  walkClipName?: string; // Nome exato do clip de animação de caminhada embutido no GLB
  runClipName?: string; // Nome exato do clip de animação de corrida embutido no GLB
  modularEquipment?: ModularEquipmentConfig | null; // Configuracao modular de armadura, cabelo e armas destacaveis (Quaternius)
  /** Quando true, mantem armas sacadas nas maos mesmo fora de batalha (tecla R). Quando falso/indefinido, ficam nas costas fora de combate. */
  weaponsDrawn?: boolean;
  /** Copo/caneca pessoal carregado na mão direita (servido no barril/mesa — pode levar andando e beber sentado!). */
  heldDrink?: {
    kind: 'beer' | 'wine' | 'potion';
    name: string;
    modelUrl: string;
    healHp?: number;
    sipsLeft?: number;
  } | null;
  /** Quando preenchido num prop no chao, permite ao personagem pegar o item apertando Enter. */
  pickupItem?: PickupItemData | null;
  /** Metadados visuais de queda (ave abatida) ou boia na superfície (peixe atingido). */
  embeddedArrow?: { y: number; pitch: number; ornate: boolean };
  wildlifeDrop?: {
    arrow?: { ornate: boolean; yaw: number; pitch: number };
    kind: 'bird' | 'fish';
    slot: number;
    startX: number;
    startY: number;
    startZ: number;
    droppedAt: number;
    fallMs: number;
  } | null;
  /** Mochila / inventario de itens coletados pelo personagem. */
  inventory?: InventoryItem[];
  /** Moedas de ouro coletadas pelo personagem. */
  gold?: number;
  /** Estação ou recurso do mundo usado pelo modo aventura. */
  adventureStation?: AdventureStationData;
  /** Experiência das atividades de exploração, coleta e fabricação. */
  adventureProgress?: AdventureProgress;
  roast?: Roast | null;
  /** Necessidades do modo sobrevivência. */
  survival?: SurvivalStats;
  /** Impede coletar a mesma criatura derrotada mais de uma vez. */
  carcassHarvested?: boolean;
  /** Relação/confiança deste NPC com outros personagens (miniId -> status). */
  relationships?: Record<string, NpcRelationship>;
}

export interface RoomUser {
  id: string;
  name: string;
  role: Role;
  color: string;
  characterId?: string;
  currentSceneId?: string; // ID do mapa que o jogador está visualizando
  micMuted?: boolean;
  videoOff?: boolean;
  speaking?: boolean;
}

export interface DiceRollEvent {
  id: string;
  userName: string;
  color?: string;
  count?: number;
  die: number;
  rolls?: number[];
  result: number;
  modifier: number;
  total: number;
  label?: string;
  timestamp: number;
}

/** Fala de um personagem da IA (balao em cima dele). Vem do servidor como npc:say. */
export interface NpcSpeechEvent {
  id: string;
  miniId: string;
  text: string;
  sceneId: string;
  shout: boolean;
  /** Pasta de vozes em /sfx/voices (goblin, undead, monster, human). */
  voice?: 'goblin' | 'undead' | 'monster' | 'human';
  /** Resposta direta ao jogador: pode usar a pequena cota do Gemini TTS. */
  talk?: boolean;
}

export interface BlockedMovementLogEntry {
  id: string;
  timestamp: number;
  characterName: string;
  targetX: number;
  targetZ: number;
}

export interface WildlifeTarget {
  id: string;
  kind: 'bird' | 'fish';
  name: string;
  x: number;
  y: number;
  z: number;
}

export type Spell = 'fire' | 'water' | 'wind' | 'poison';

export interface BowShot {
  spell?: Spell;
  attackerId: string;
  sceneId: string;
  camera: number[];
  direction: number[];
  charge: number;
  wildlifeTarget?: WildlifeTarget;
}

export interface AttackEffectEvent {
  attackName?: string;
  hit?: boolean;
  spell?: Spell;
  arrow?: { fromY: number; toY: number; arc: number; flightMs: number; charge: number; contact: boolean;
    orbit?: { x: number; z: number; size: number };
  };
  wildlifeHit?: { id: string; kind: 'bird' | 'fish'; name: string };
  id: string;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  color?: string;
  attackerName?: string;
  attackerId?: string;
  targetName?: string;
  targetId?: string;
  sceneId?: string;
  timestamp: number;
}

export type MapPresetId = 'blank' | (string & {});

export type AnnotationKind = 'marker' | 'circle' | 'square' | 'cone' | 'line' | 'portal';

export interface MapAnnotation {
  id: string;
  kind: AnnotationKind;
  x: number;
  z: number;
  radius: number; // grid cells (1..6)
  rotationY: number;
  color: string;
  label: string;
  gmOnly: boolean;
  createdBy: string;
  // Área de Transferência / Portal para outro Mapa
  targetMap?: string;     // ID do cenário salvo ou do mapa vazio
  targetMapName?: string; // Nome legível do mapa de destino
  targetX?: number;       // Coordenada X de chegada no novo mapa
  targetZ?: number;       // Coordenada Z de chegada no novo mapa
  autoTeleport?: boolean; // Se true, teletransporta ao pisar; se false, pede confirmação
}

export interface SavedScenario {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  cols?: number;
  rows?: number;
  tiles: Record<string, TileCell>;
  miniatures: Record<string, MiniatureData>;
  annotations: Record<string, MapAnnotation>;
  music?: MusicState | null;
}

export interface SavedActorTemplate {
  id: string;
  name: string;
  type: 'hero' | 'monster' | 'npc';
  format: ModelFormat;
  assetId?: string;
  assetName?: string;
  remoteUrl?: string;
  footprint: FootprintSize;
  scaleMultiplier: number;
  fixZUp: boolean;
  modelRotX?: number; // Rotacao extra em graus no eixo X (0, 90, 180, 270)
  modelRotY?: number; // Rotacao extra em graus no eixo Y / horizontal (0, 90, 180, 270)
  modelRotZ?: number; // Rotacao extra em graus no eixo Z (0, 90, 180, 270)
  showBase: boolean;
  baseStyle?: BaseStyle;
  color: string;
  finish: MiniFinish;
  hp: number;
  maxHp: number;
  ownerName?: string;
  sheet: CharacterSheet;
  savedAt: number;
}

export type MeasureRule = 'dnd5e' | 'dnd5e_alt' | 'euclidean';

export interface RulerMeasurement {
  userId: string;
  userName: string;
  color: string;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  rule: MeasureRule;
  active: boolean;
}

export interface MusicState {
  videoId: string;
  title: string;
  isPlaying: boolean;
  loop: boolean;
  positionSec: number;
  updatedAt: number;
  updatedBy: string;
}

export interface InitiativeEntry {
  id: string; // miniature id
  miniId: string;
  name: string;
  isMonster: boolean;
  initiative: number;
  bonus: number;
  roll: number;
  hasRolled: boolean;
  color?: string;
  hp?: number;
  maxHp?: number;
  ownerName?: string;
}

export interface CombatState {
  active: boolean;
  round: number;
  turnIndex: number;
  entries: InitiativeEntry[];
  lastUpdated?: number;
  /** Mapa onde o combate acontece (só os personagens dele entram). */
  sceneId?: string;
  /** 'initiative' enquanto rolam a iniciativa; 'turns' quando os turnos começaram. */
  phase?: 'initiative' | 'turns';
  /** Vez atual: onde começou, quanto pode andar e quantos ataques já fez. */
  turn?: {
    miniId: string;
    x: number;
    z: number;
    moveMax: number;
    attacks: number;
    startedAt: number;
    approaching?: boolean;
    deathSaveRolled?: boolean;
  } | null;
  turnKey?: string;
  /** Como o combate começou ("Guarda partiu para cima de Eldrin!"). */
  reason?: string;
  /** Ataque da vez: escolhido -> rola acerto -> rola dano. */
  action?: CombatAction | null;
  /** Última salvaguarda contra a morte / morte (para a faixa de resultado). */
  deathEvent?: {
    id: string;
    miniId: string;
    name: string;
    kind: 'success' | 'failure' | 'stable' | 'dead' | 'revived';
    roll?: number;
    successes?: number;
    failures?: number;
    at: number;
  } | null;
}

export interface CombatAction {
  id: string;
  attackerId: string;
  attackerName: string;
  targetId: string;
  targetName: string;
  attackIndex: number;
  attackName: string;
  bonus: number;
  damage: string;
  needsHit: boolean;
  targetAc: number;
  stage: 'hit' | 'damage' | 'done';
  at: number;
  hitRoll?: number;
  hitTotal?: number;
  hit?: boolean;
  crit?: boolean;
  fumble?: boolean;
  damageRolls?: number[];
  damageTotal?: number;
  targetHp?: number;
  targetMaxHp?: number;
  downed?: boolean;
  deathOutcome?: 'dying' | 'dead';
  /** Golpe em quem já estava caído: tira salvaguarda(s). */
  hitWhileDown?: boolean;
  deathFailsAdded?: number;
  deathFailures?: number;
}

export type SceneEnvironment =
  | 'starry'
  | 'sunny'
  | 'sunset'
  | 'sinister'
  | 'fog'
  | 'snow'
  | 'volcano'
  | 'hurricane'
  | 'interior-wood'
  | 'interior-mansion'
  | 'interior-castle';

export interface RoomScene {
  id: string;
  name: string;
  presetName?: MapPresetId;
  cols: number;
  rows: number;
  tiles: Record<string, TileCell>;
  annotations: Record<string, MapAnnotation>;
  music?: MusicState | null;
  environment?: SceneEnvironment;
}

export interface RoomState {
  roomId: string;
  presetName: MapPresetId;
  cols: number;
  rows: number;
  tiles: Record<string, TileCell>;
  miniatures: Record<string, MiniatureData>;
  annotations: Record<string, MapAnnotation>;
  scenes?: Record<string, RoomScene>;
  activeSceneId?: string;
  rulers?: Record<string, RulerMeasurement>;
  music?: MusicState | null;
  environment?: SceneEnvironment;
  combat?: CombatState | null;
  users: RoomUser[];
  recentRolls: DiceRollEvent[];
}

export interface ModelDimensionsInfo {
  rawWidth: number;
  rawHeight: number;
  rawDepth: number;
  appliedScale: number;
  finalHeight: number;
  unitHint: string;
}

export const TILE_SIZE = 1.0;
export const ELEVATION_STEP = 0.45;
export const BASE_THICKNESS = 0.14;

export function tileKey(x: number, z: number): string {
  return `${x},${z}`;
}

export function getTileSurfaceY(tile?: TileCell): number {
  if (!tile || tile.terrain === 'void') return 0;
  if (tile.prop === 'bridge') {
    return tile.elevation * ELEVATION_STEP + BASE_THICKNESS + 0.14;
  }
  if (tile.terrain === 'water' || tile.terrain === 'lava') {
    return tile.elevation * ELEVATION_STEP + 0.06;
  }
  return tile.elevation * ELEVATION_STEP + BASE_THICKNESS;
}

// Client -> Server WebSocket events
export type ClientMessage =
  | {
      type: 'user:join';
      payload: {
        id?: string;
        name: string;
        role: Role;
        color: string;
        characterId?: string;
        micMuted?: boolean;
        videoOff?: boolean;
      };
    }
  | {
      type: 'webrtc:signal';
      payload: {
        targetUserId: string;
        signal: any;
      };
    }
  | {
      type: 'webrtc:state';
      payload: {
        micMuted?: boolean;
        videoOff?: boolean;
        speaking?: boolean;
        characterId?: string;
      };
    }
  | { type: 'tile:set'; payload: { cell: TileCell; sceneId?: string } }
  | { type: 'tile:batch'; payload: { cells: TileCell[]; sceneId?: string } }
  | { type: 'map:preset'; payload: { preset: MapPresetId } }
  | {
      type: 'map:restore';
      payload: {
        presetName?: MapPresetId;
        cols?: number;
        rows?: number;
        environment?: SceneEnvironment;
        tiles: Record<string, TileCell>;
        miniatures: Record<string, MiniatureData>;
        annotations: Record<string, MapAnnotation>;
        sceneId?: string;
        activeSceneId?: string;
        scenes?: Record<string, RoomScene>;
      };
    }
  | { type: 'mini:create'; payload: { mini: MiniatureData } }
  | { type: 'mini:update'; payload: { id: string; patch: Partial<MiniatureData> } }
  | {
      type: 'mini:sheet';
      payload: {
        id: string;
        name?: string;
        hp: number;
        maxHp: number;
        sheet: CharacterSheet;
        ownerName?: string;
      };
    }
  | { type: 'mini:move'; payload: { id: string; x: number; z: number; rotationY?: number; sceneId?: string } }
  | { type: 'mini:delete'; payload: { id: string } }
  | { type: 'scene:create'; payload: { scene: RoomScene } }
  | { type: 'scene:update'; payload: { sceneId: string; patch: Partial<RoomScene> } }
  | { type: 'scene:delete'; payload: { sceneId: string } }
  | { type: 'scene:switch'; payload: { sceneId: string; userId?: string } }
  | { type: 'annotation:create'; payload: { annotation: MapAnnotation; sceneId?: string } }
  | { type: 'annotation:update'; payload: { id: string; patch: Partial<MapAnnotation>; sceneId?: string } }
  | { type: 'annotation:delete'; payload: { id: string; sceneId?: string } }
  | { type: 'bow:shoot'; payload: BowShot }
  | { type: 'attack:trigger'; payload: { effect: AttackEffectEvent; sceneId?: string } }
  /** Conta logada (token do assistente de IA): o servidor usa o provedor de IA dela nas falas dos NPCs. */
  | { type: 'ai:auth'; payload: { token: string | null } }
  /** Jogador puxou conversa com um NPC (clique no modo interagir). */
  | { type: 'npc:interact'; payload: { npcId: string; playerMiniId: string } }
  /** Jogador disse algo para o NPC; ele responde com a IA do jogador. */
  | { type: 'npc:talk'; payload: { npcId: string; playerMiniId: string; text: string } }
  /** Personagem pegou um item coletavel no chao (remove do tabuleiro para todos). */
  | { type: 'item:pickup'; payload: { itemMiniId: string; actorMiniId: string } }
  /** Personagem largou um item da mochila no chao (cria o objeto 3D coletavel no tabuleiro). */
  | { type: 'item:drop'; payload: { mini: MiniatureData } }
  | {
      type: 'ruler:update';
      payload: {
        startX: number;
        startZ: number;
        endX: number;
        endZ: number;
        rule: MeasureRule;
        active: boolean;
      };
    }
  | {
      type: 'music:control';
      payload: {
        action: 'set_and_play' | 'play' | 'pause' | 'seek' | 'toggle_loop' | 'stop';
        videoId?: string;
        title?: string;
        positionSec?: number;
      };
    }
  | { type: 'dice:roll'; payload: { die: number; modifier?: number; count?: number; label?: string } }
  | { type: 'combat:start'; payload?: { sceneId?: string; participantIds?: string[] } }
  | { type: 'combat:add_participant'; payload: { miniId: string; enemyOfId?: string } }
  | { type: 'combat:remove_participant'; payload: { miniId: string } }
  | { type: 'combat:start_training'; payload?: { sceneId?: string; dummyId?: string } }
  | { type: 'combat:roll'; payload: { miniId: string } }
  | { type: 'combat:roll_monsters' }
  | { type: 'combat:roll_all' }
  | { type: 'combat:next_turn' }
  | { type: 'combat:prev_turn' }
  | { type: 'combat:set_turn'; payload: { turnIndex: number } }
  | { type: 'combat:end'; payload?: { flee?: boolean } }
  | {
      type: 'combat:declare_attack';
      payload: { attackerId: string; targetId: string; attackIndex?: number; attackName?: string };
    }
  | { type: 'combat:roll_hit' }
  | { type: 'combat:roll_damage' }
  | { type: 'combat:cancel_attack' }
  | { type: 'combat:death_save' };

// Server -> Client WebSocket events
export type ServerMessage =
  | { type: 'room:state'; payload: RoomState }
  | { type: 'user:self'; payload: { user: RoomUser } }
  | { type: 'user:list'; payload: { users: RoomUser[] } }
  | {
      type: 'webrtc:signal';
      payload: {
        senderUserId: string;
        senderName: string;
        signal: any;
      };
    }
  | {
      type: 'webrtc:state_updated';
      payload: {
        userId: string;
        micMuted?: boolean;
        videoOff?: boolean;
        speaking?: boolean;
        characterId?: string;
      };
    }
  | { type: 'tile:updated'; payload: { cells: TileCell[]; cell?: TileCell; sceneId?: string } }
  | { type: 'mini:created'; payload: { mini: MiniatureData } }
  | { type: 'mini:updated'; payload: { mini: MiniatureData } }
  | { type: 'mini:moved'; payload: { id: string; x: number; z: number; rotationY: number; sceneId?: string } }
  | { type: 'mini:deleted'; payload: { id: string } }
  | { type: 'scene:created'; payload: { scene: RoomScene; scenes?: Record<string, RoomScene> } }
  | { type: 'scene:updated'; payload: { sceneId: string; patch: Partial<RoomScene>; scene: RoomScene; scenes?: Record<string, RoomScene> } }
  | { type: 'scene:deleted'; payload: { sceneId: string; scenes: Record<string, RoomScene>; miniatures?: Record<string, MiniatureData>; users?: RoomUser[] } }
  | { type: 'annotation:created'; payload: { annotation: MapAnnotation; sceneId?: string } }
  | { type: 'annotation:updated'; payload: { annotation: MapAnnotation; sceneId?: string } }
  | { type: 'annotation:deleted'; payload: { id: string; sceneId?: string } }
  | {
      type: 'bow:impact';
      payload: {
        spell?: Spell;
        healed?: number;
        sceneId: string;
        targetName: string;
        damage: number;
        surprise: boolean;
        wildlifeKind?: 'bird' | 'fish';
        lootSummary?: string;
        notice?: string;
      };
    }
  | { type: 'attack:triggered'; payload: { effect: AttackEffectEvent; sceneId?: string } }
  | { type: 'npc:say'; payload: NpcSpeechEvent }
  | { type: 'ruler:updated'; payload: { ruler: RulerMeasurement } }
  | { type: 'map:restored'; payload: any }
  | { type: 'room:preset_applied'; payload: any }
  | { type: 'tile:batch_updated'; payload: { cells: TileCell[]; sceneId?: string } }
  | { type: 'mini:added'; payload: { mini?: MiniatureData; miniature?: MiniatureData } }
  | { type: 'music:updated'; payload: { music: MusicState | null } }
  | { type: 'music:state'; payload: any }
  | { type: 'combat:updated'; payload: { combat: CombatState | null } }
  | { type: 'combat:finished'; payload: { text: string } }
  | { type: 'dice:rolled'; payload: { roll: DiceRollEvent } }
  | { type: 'error'; payload: { message: string } };
