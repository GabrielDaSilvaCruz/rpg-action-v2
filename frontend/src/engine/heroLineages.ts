import type { HeroLineage, ModularEquipmentConfig, QuaterniusRaceId, RelicStyle } from '../types/vtt';
import type { QuaterniusPreset } from './modularCharacter';

type Lineage = {
  id: HeroLineage;
  names: [string, string];
  base: 'human' | 'elf' | 'orc';
  height: number;
  width: number;
  skin?: string;
  hair?: string;
  eyes?: string;
};

export const LINEAGES: Lineage[] = [
  { id: 'human', names: ['Humano', 'Humana'], base: 'human', height: 1, width: 1 },
  { id: 'elf', names: ['Elfo', 'Elfa'], base: 'elf', height: 1.02, width: 0.96 },
  { id: 'orc', names: ['Orc', 'Orc'], base: 'orc', height: 1.05, width: 1.12 },
  { id: 'dwarf', names: ['Anão', 'Anã'], base: 'human', height: 0.78, width: 1.02, hair: '#a84724' },
  { id: 'halfling', names: ['Halfling', 'Halfling'], base: 'human', height: 0.67, width: 0.72, hair: '#6a341f' },
  { id: 'drow', names: ['Drow', 'Drow'], base: 'elf', height: 0.97, width: 0.91, skin: '#776492', hair: '#efe7ff', eyes: '#f85395' },
  { id: 'tiefling', names: ['Tiefling', 'Tiefling'], base: 'human', height: 1.01, width: 1, skin: '#c44a55', hair: '#372138', eyes: '#ffb443' },
  { id: 'aasimar', names: ['Aasimar', 'Aasimar'], base: 'human', height: 1.04, width: 1, hair: '#ffdb85', eyes: '#7fefff' },
  { id: 'goblin', names: ['Goblin', 'Goblin'], base: 'elf', height: 0.73, width: 0.8, skin: '#88af55', hair: '#32362a', eyes: '#f6b442' },
];

export function lineageOf(race?: QuaterniusRaceId) {
  return LINEAGES.find(l => l.id === race?.split('_')[0]) || LINEAGES[0];
}

export const HERO_DYES = [
  ['Original', ''], ['Carvão', '#292534'], ['Castanho', '#613423'], ['Cobre', '#b54a22'],
  ['Mel', '#e8a55e'], ['Prata', '#e2dbea'], ['Açafrão', '#ffd338'], ['Musgo', '#526f35'],
  ['Petróleo', '#127d7b'], ['Safira', '#3053a5'], ['Ametista', '#764396'], ['Vinho', '#a32442'],
] as const;

function hero(id: string, name: string, description: string, race: QuaterniusRaceId,
  color: string, options: ModularEquipmentConfig): QuaterniusPreset {
  return {
    id: 'quaternius-' + id, name, color, description,
    config: {
      race, skinTone: 'light', hair: 'hair_parted', hideHorns: race !== 'tiefling_female' && race !== 'tiefling_male',
      torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger', belts: true,
      rangerVariant: 2, peasantVariant: 1, rightHandWeapon: 'none', leftHandWeapon: 'none',
      physique: 'heroic',
      tunicTint: color, ...options,
    },
  };
}

function armorSet(id: RelicStyle, name: string, helm: string, tunicTint: string, armorTint: string) {
  const patch: ModularEquipmentConfig = {
    torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger', rangerVariant: 2,
    regalia: id, adornment: id, hood: false, scarfTint: '', pauldrons: false,
    belts: true, bracers: true, kneepads: true, metallicArmor: true, armorTint, legTint: '#302b26', tunicTint,
  };
  return { id, name, helm, patch };
}

export const RELIC_ARMOR = {
  sun: armorSet('sun', 'Placas da Guarda', 'Grande elmo', '#952f25', '#a2a6a8'),
  skull: armorSet('skull', 'Arnês de campanha', 'Bacinete de bico', '#493932', '#717980'),
  frost: armorSet('frost', 'Placas góticas', 'Salada com babeira', '#35485c', '#aab4bd'),
  eclipse: armorSet('eclipse', 'Placas brunidas', 'Armet', '#362b25', '#535b60'),
  obsidian: armorSet('obsidian', 'Brigantina', 'Bacinete redondo', '#722d26', '#868b90'),
};

export function isRelic(value?: string): value is RelicStyle {
  return !!value && Object.hasOwn(RELIC_ARMOR, value);
}

export function closedHelm(value?: string): value is RelicStyle | 'bone' {
  return value === 'bone' || isRelic(value);
}

function knight(id: RelicStyle, name: string, description: string, race: QuaterniusRaceId) {
  const { patch } = RELIC_ARMOR[id];
  return hero(id, name, description, race, patch.tunicTint!, {
    ...patch, physique: id === 'frost' ? 'heroic' : 'bold', hair: 'none',
    ...(id === 'frost' ? { hipFit: 1, chestFit: 1 } : { armFit: 1, chestFit: 1 }),
    rightHandWeapon: id === 'skull' ? 'axe_battle' : 'sword_iron',
    leftHandWeapon: id === 'sun' ? 'shield_heater' : id === 'frost' ? 'shield_heater_2' : 'none',
    ...(id === 'skull' ? { capeStyle: 'none' } : {}),
  });
}

export const FANTASY_HEROES: QuaterniusPreset[] = [
  hero('briar', 'Lâmina de Amora', 'Duelista élfica de trança dourada, couro vinho e capa de obsidiana.', 'elf_female', '#922442',
    { physique: 'bold', chestFit: 1, hipFit: 1, hair: 'hair_braid', hairTint: '#eaba78', adornment: 'diadem',
      torso: 'short', arms: 'none', belts: false, bracers: true, legTint: '#382239', armorTint: '#be8749',
      capeStyle: 'obsidian', rightHandWeapon: 'sword_golden' }),
  hero('ironwood', 'Guardião do Bosque', 'Guerreiro de machado duplo, couro verde e capa carmesim.', 'human_male', '#246055',
    { physique: 'bold', chestFit: 1, armFit: 1, hair: 'hair_buzzed', beard: true, hairTint: '#542f24',
      arms: 'none', pauldrons: true, bracers: true, kneepads: true, legTint: '#31262f', armorTint: '#ba8747',
      capeStyle: 'crimson', rightHandWeapon: 'axe_double' }),
  knight('sun', 'Sentinela do Sol', 'Grande elmo com cruz de latão, couraça de aço e escudo heráldico.', 'human_male'),
  knight('skull', 'Carrasco da Cripta', 'Bacinete de bico, malha de ferro, placas de campanha e machado.', 'human_male'),
  knight('frost', 'Valquíria Boreal', 'Salada com babeira, placas de aço canelado, espada longa e escudo.', 'human_female'),
  hero('wraith', 'Arqueira da Cripta', 'Drow de trança prateada com arco de caveira. Usa flechas de caça.', 'drow_female', '#532649',
    { physique: 'bold', bodice: 'vest', hipFit: 1,
      regalia:'skull', hair:'hair_braid', torso:'short', arms:'none',legs:'short', belts:false, bracers:true, armorTint:'#ab9274', legTint:'#211731', leftHandWeapon:'bow_skull' }),
  hero('jade', 'Duelista de Jade', 'Espadachim de trança acobreada, top de jade e short de couro bordado.', 'human_female', '#117463',
    { physique: 'bold', chestFit: 1, hipFit: 1, adornment: 'diadem',
      torso: 'short', arms: 'none', legs: 'short', belts: false, hair: 'hair_braid', hairTint: '#bf671f', legTint: '#663529', bracers: true, rightHandWeapon: 'sword_golden' }),
  hero('astral', 'Mago do Astrolábio', 'Manto azul bordado a ouro, chapéu de aba larga e cajado de cristal.', 'human_male', '#284a86',
    { chestFit: 1, capeStyle: 'astral', armorTint: '#a17f45',
      regalia: 'astral', adornment: 'astral', hairTint: '#dfd8cd', beard: true, bracers: true, legTint: '#182338', rightHandWeapon: 'staff_astral' }),
  hero('bone', 'Necromante do Véu', 'Coroa de osso, máscara funerária e foice sobre um manto de jade escuro.', 'drow_male', '#163f40',
    { physique: 'athletic', capeStyle: 'bone', legTint: '#172832',
      regalia: 'bone', adornment: 'bone', hair: 'none', bracers: true, armorTint: '#454356', rightHandWeapon: 'scythe' }),
  hero('crimson', 'Bruxa Carmesim', 'Corpete escarlate, saia curta, chapéu de ponta dobrada e cajado de rubi.', 'human_female', '#9d1634',
    { physique: 'bold', bodice: 'wrap', chestFit: 1, hipFit: 1,
      torso: 'short', legs: 'short', arms: 'none', belts: false, regalia: 'crimson', adornment: 'crimson', hair: 'hair_long', hairTint: '#391b27', legTint: '#341c30', rightHandWeapon: 'staff_ruby' }),
  hero('obsidian', 'Guardiã de Obsidiana', 'Drow de cabelos prateados com brigantina de rebites e espada larga.', 'drow_female', '#722d26',
    { ...RELIC_ARMOR.obsidian.patch, physique: 'bold', hipFit: 1, capeStyle: 'none',
      adornment: 'none', hair: 'hair_long', rightHandWeapon: 'sword_broad' }),
  hero('eclipse', 'Cavaleiro do Eclipse', 'Armet de viseira fechada, couraça de aço brunido e espada de duas mãos.', 'human_male', '#343344',
    { ...RELIC_ARMOR.eclipse.patch, armFit: 1, chestFit: 1, capeStyle: 'eclipse',
      hair: 'none', physique: 'bold', rightHandWeapon: 'sword_great' }),
  hero('river-scout', 'Exploradora da Ribeira', 'Humana de cabelos acobreados, túnica solar e calças de musgo.', 'human_female', '#ffd338',
    { physique: 'athletic', hipFit: 1, bracers: true, hairTint: '#ad4928', scarfTint: '#385b3c',
      hair: 'hair_buns', torso: 'peasant', arms: 'peasant', legs: 'peasant', boots: 'peasant', legTint: '#526f35', belts: false }),
  hero('ember-mage', 'Feiticeira das Brasas', 'Tiefling de chifres anelados, olhos de âmbar e gola de vinho.', 'tiefling_female', '#764396',
    { physique: 'bold', chestFit: 1, capeStyle: 'crimson', legTint: '#30233d', armorTint: '#d29055',
      hair: 'hair_long', scarfTint: '#a32442', bracers: true, rightHandWeapon: 'staff_ruby' }),
  hero('stoneguard', 'Guardião das Forjas', 'Anão de barba de cobre com óculos de oficina e machado duplo.', 'dwarf_male', '#3053a5',
    { physique: 'bold', armFit: 1, chestFit: 1, armorTint: '#b46a3e', bracers: true,
      beard: true, pauldrons: true, metallicArmor: true, adornment: 'goggles', rightHandWeapon: 'axe_double', legTint: '#613423' }),
  hero('night-blade', 'Lâmina da Penumbra', 'Drow de cabelos prateados com diadema de safira e duas adagas.', 'drow_female', '#292534',
    { physique: 'bold', hipFit: 1, bracers: true, capeStyle: 'frost', armorTint: '#8696bb',
      hair: 'hair_long', adornment: 'diadem', legTint: '#764396', rightHandWeapon: 'dagger', leftHandWeapon: 'dagger_curved' }),
  hero('dawn-oath', 'Paladino da Aurora', 'Aasimar com auréola dourada, espada e escudo celta.', 'aasimar_male', '#e2dbea',
    { physique: 'bold', armFit: 1, capeStyle: 'sun', armorTint: '#eeb352', legTint: '#2a3754',
      metallicArmor: true, pauldrons: true, kneepads: true, scarfTint: '#3053a5', rightHandWeapon: 'sword_golden', leftHandWeapon: 'shield_celtic' }),
  hero('moss-foot', 'Barda dos Pomares', 'Halfling de coques, lenço dourado e traje de viagem.', 'halfling_female', '#127d7b',
    { physique: 'athletic', hairTint: '#74332b', armorTint: '#b07638', bracers: true,
      hair: 'hair_buns', scarfTint: '#ffd338', torso: 'peasant', arms: 'peasant', boots: 'peasant', legTint: '#613423', rightHandWeapon: 'dagger' }),
  hero('spark', 'Inventor do Brejo', 'Goblin de óculos, brincos de ouro e martelo curto.', 'goblin_male', '#b54a22',
    { armFit: 1, legTint: '#3c3547', armorTint: '#cb914c', scarfTint: '#325451',
      hair: 'hair_buzzed', adornment: 'goggles', bracers: true, rightHandWeapon: 'hammer_short', }),
  hero('grove-keeper', 'Druida da Mata Alta', 'Elfo com galhada de madeira, folhas e manto verde.', 'elf_male', '#526f35',
    { armFit: 1, capeStyle: 'bone', armorTint: '#b39147', legTint: '#45312b',
      hair: 'none', adornment: 'antlers', scarfTint: '#127d7b', rightHandWeapon: 'spear' }),
  hero('storm-axe', 'Bárbara da Tempestade', 'Orc de cabelos negros com ombreira de aço e machado de guerra.', 'orc_female', '#a32442',
    { physique: 'bold', hipFit: 1, chestFit: 1, capeStyle: 'eclipse', armorTint: '#ad7842', legTint: '#362431',
      hair: 'none', hairTint: '#292534', pauldrons: true, bracers: true, rightHandWeapon: 'axe_battle' }),
];
