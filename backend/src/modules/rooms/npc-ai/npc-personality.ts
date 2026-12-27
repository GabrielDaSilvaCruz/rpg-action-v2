import type { MiniatureData, NpcAttitude, NpcRelationship } from './npc-ai.types';

/**
 * Personalidade de cada personagem da IA, deduzida do nome e do modelo 3D.
 * Para ajustar o "jeito" de um tipo de criatura, mexa aqui.
 */
export interface NpcProfile {
  /** Goblins, kobolds...: fogem cedo e riem a toa. */
  cowardly: boolean;
  /** Esqueletos, zumbis...: nunca fogem e perseguem por mais tempo. */
  undead: boolean;
  /** Magos, xamas, arqueiros...: atacam de longe e recuam se encostarem. */
  ranged: boolean;
  /** Fracao de PV em que larga a briga e foge (0 = nunca foge). */
  fleeAt: number;
  /** Quanto tempo persegue quem atacou (ms). */
  pursueMs: [number, number];
  /** Distancia maxima do ataque. */
  attackRange: number;
}

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));

const normPlain = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export function stableNpcHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const identityText = (mini: MiniatureData) => {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  return [
    mini.name,
    mini.assetId,
    mini.assetName,
    mini.aiDescription,
    sheet.raceOrType,
    sheet.classOrRole,
    sheet.equipment,
    sheet.notes,
    sheet.aiContext,
  ]
    .map((value) => String(value || '').toLowerCase())
    .join(' ');
};

export type NpcTemperament =
  | 'bard'
  | 'festive'
  | 'social'
  | 'drinker'
  | 'loner'
  | 'grumpy'
  | 'noble'
  | 'stoic';

export interface NpcClan {
  id: string;
  label: string;
  rivals: string[];
}

export interface NpcSocialProfile {
  feminine: boolean;
  jealous: boolean;
  temperament: NpcTemperament;
  clan: NpcClan;
  traits: string[];
}

const TEMPERAMENT_LABEL: Record<NpcTemperament, string> = {
  bard: 'bardo e cantor animado que adora animar o salão com música',
  festive: 'festivo, expansivo e adora dançar, rir e juntar gente',
  social: 'sociável, curioso e gosta de puxar papo em roda',
  drinker: 'boêmio e bom de copo, sempre atrás de uma caneca e um brinde',
  loner: 'solitário e reservado, prefere um canto isolado observando em silêncio',
  grumpy: 'rabugento e desconfiado, de poucas palavras e pavio curto',
  noble: 'refinado e altivo, prefere bom vinho e boa postura',
  stoic: 'vigilante e disciplinado, observa tudo com calma',
};

/**
 * Deduz o temperamento individual de cada NPC (inclusive quando o Mestre cria
 * personagens do zero sem preencher descrição), garantindo variedade real.
 */
export function temperamentOf(mini: MiniatureData): NpcTemperament {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const plain = normPlain(
    [
      mini.name,
      mini.assetName,
      mini.aiDescription,
      sheet.classOrRole,
      sheet.raceOrType,
      sheet.notes,
      sheet.aiContext,
    ].join(' ')
  );

  if (
    /\b(?:bardo|barda|cantor\w*|menestrel\w*|trovador\w*|music[oa]s?|artista|alaude|lira|flauta|cantando)\b/.test(
      plain
    )
  ) {
    return 'bard';
  }
  if (
    /\b(?:solitari[oa]|isolad[oa]|reclus[oa]|lobo solitario|sozinh[oa]|introspectiv\w*|sombri[oa]|observa no canto|prefere ficar so|nao gosta de multidao)\b/.test(
      plain
    )
  ) {
    return 'loner';
  }
  if (
    /\b(?:rabugent\w*|ranzinza|mal[- ]?humorad\w*|gross[oa]|hostil|irritad\w*|asper[oa]|carrancud\w*)\b/.test(
      plain
    )
  ) {
    return 'grumpy';
  }
  if (
    /\b(?:festiv\w*|dancarin\w*|animad[oa]|alegre|brincalh\w*|boemi\w*|festeir\w*|extrovert\w*|expansiv\w*)\b/.test(
      plain
    )
  ) {
    return 'festive';
  }
  if (
    /\b(?:beberr\w*|bebad\w*|cachaceir\w*|taverneir\w*|estalajadeir\w*|pirata\w*|marinheir\w*|anao|ana|dwarf|barbar\w*)\b/.test(
      plain
    )
  ) {
    return 'drinker';
  }
  if (
    /\b(?:nobre\w*|duquesa|duque|conde|condessa|rainha|rei|princesa|principe|baronesa|dama|lorde|lord)\b/.test(
      plain
    )
  ) {
    return 'noble';
  }
  if (/\b(?:guarda\w*|paladin\w*|sentinela\w*|vigia\w*|monge\w*|cavaleir\w*|patrulh\w*)\b/.test(plain)) {
    return 'stoic';
  }
  if (chattinessOf(mini) === 'quiet') return 'loner';
  if (chattinessOf(mini) === 'talkative') return 'festive';

  // Personagem colocado do zero sem descrição: gera diversidade estável por ID
  // para que cada NPC do salão tenha um jeito humano distinto.
  const h = stableNpcHash(`${mini.id}:${mini.name || ''}`) % 100;
  if (h < 22) return 'festive';
  if (h < 44) return 'social';
  if (h < 62) return 'drinker';
  if (h < 80) return 'loner';
  if (h < 90) return 'grumpy';
  return 'stoic';
}

const GENERIC_CREWS: readonly NpcClan[] = [
  { id: 'clan:lobo_norte', label: 'Clã Lobo do Norte', rivals: ['clan:taca_dourada', 'clan:drow'] },
  { id: 'clan:taca_dourada', label: 'Companhia da Taça Dourada', rivals: ['clan:lobo_norte', 'clan:outlaws'] },
  { id: 'clan:estradeiros', label: 'Irmandade da Estrada', rivals: ['clan:orcs'] },
];

/**
 * Identifica o clã/facção de cada NPC a partir de marcações explícitas do Mestre,
 * linhagem/raça/função ou grupo automático estável (quando colocados do zero).
 */
export function clanOf(mini: MiniatureData): NpcClan {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const rawBio = [mini.name, mini.aiDescription, sheet.raceOrType, sheet.classOrRole, sheet.notes, sheet.aiContext]
    .map((v) => String(v || ''))
    .join(' ');
  const explicitMatch = rawBio.match(
    /\b(?:cl[ãa]|casa|guilda|ordem|gangue|irmandade|fac[çc][ãa]o|tribo)\s+(?:dos?|das?|de|da|do)?\s*([A-Za-zÀ-ÿ0-9'-]{3,24}(?:\s+[A-Za-zÀ-ÿ0-9'-]{2,18})?)/i
  );
  if (explicitMatch && explicitMatch[1]) {
    const cleanLabel = explicitMatch[0].trim();
    const key = normPlain(explicitMatch[1]).replace(/[^a-z0-9]+/g, '_');
    return { id: `custom:${key}`, label: cleanLabel, rivals: [] };
  }

  const blob = normPlain(
    [
      mini.name,
      mini.assetId,
      mini.assetName,
      mini.aiDescription,
      sheet.raceOrType,
      sheet.classOrRole,
    ].join(' ')
  );

  if (/\b(?:drow|elfa negra|elfo negro|dark elf|penumbra)\b/.test(blob)) {
    return { id: 'clan:drow', label: 'Casa das Sombras (Drow)', rivals: ['clan:elves', 'clan:crown', 'clan:dwarves'] };
  }
  if (/\b(?:guarda\w*|paladin\w*|cavaleir\w*|soldad\w*|sentinela\w*|nobre\w*|duquesa|rainha|rei|conde)\b/.test(blob)) {
    return { id: 'clan:crown', label: 'Ordem da Coroa', rivals: ['clan:outlaws', 'clan:orcs', 'clan:drow'] };
  }
  if (/\b(?:anao|ana|dwarf|dwarven|forja|ferreir\w*)\b/.test(blob)) {
    return { id: 'clan:dwarves', label: 'Clã da Bigorna (Anões)', rivals: ['clan:elves', 'clan:orcs', 'clan:drow'] };
  }
  if (/\b(?:elfo|elfa|elf|elfic\w*|floresta|druida\w*|silvestre)\b/.test(blob)) {
    return { id: 'clan:elves', label: 'Casa das Folhas (Elfos)', rivals: ['clan:dwarves', 'clan:orcs', 'clan:drow'] };
  }
  if (/\b(?:orc\w*|goblin\w*|barbar\w*|saqueador\w*|troll\w*)\b/.test(blob)) {
    return { id: 'clan:orcs', label: 'Clã Sangue-Forte', rivals: ['clan:crown', 'clan:elves', 'clan:dwarves'] };
  }
  if (/\b(?:ladin\w*|ladrao|ladra|assassin\w*|rogue|bandid\w*|pirata\w*|mercenari\w*|contraband\w*|espia\w*)\b/.test(blob)) {
    return { id: 'clan:outlaws', label: 'Irmandade da Adaga', rivals: ['clan:crown', 'clan:taca_dourada'] };
  }
  if (/\b(?:mago|maga|feitic\w*|brux\w*|necroman\w*|cleric\w*|sacerdot\w*|arcan\w*|tiefling|aasimar)\b/.test(blob)) {
    return { id: 'clan:arcane', label: 'Círculo Arcano', rivals: ['clan:orcs', 'clan:outlaws'] };
  }
  if (/\b(?:esquelet\w*|zumbi\w*|vampir\w*|morto-vivo|undead|lich|cripta)\b/.test(blob)) {
    return { id: 'clan:undead', label: 'Legião da Cripta', rivals: ['clan:crown', 'clan:dwarves', 'clan:elves'] };
  }

  // NPCs humanos/genéricos colocados do zero pelo Mestre se dividem naturalmente
  // em 3 grupos/clãs locais distintos com afinidades e rivalidades leves.
  const idx = stableNpcHash(`clan:${mini.id}:${mini.name || ''}`) % GENERIC_CREWS.length;
  return GENERIC_CREWS[idx];
}

export function clanRelation(a: MiniatureData, b: MiniatureData): 'same' | 'rival' | 'neutral' {
  const ca = clanOf(a);
  const cb = clanOf(b);
  if (ca.id === cb.id) return 'same';
  if (ca.rivals.includes(cb.id) || cb.rivals.includes(ca.id)) return 'rival';
  // Clãs customizados diferentes mantêm uma rivalidade/desconfiança leve de taverna.
  if (ca.id.startsWith('custom:') && cb.id.startsWith('custom:')) return 'rival';
  return 'neutral';
}

export function socialSummaryOf(mini: MiniatureData): string {
  const temp = temperamentOf(mini);
  const clan = clanOf(mini);
  return `${TEMPERAMENT_LABEL[temp]}; pertence ao grupo/clã ${clan.label}`;
}

const SHOP_VENDOR_RE =
  /(?:^|[^a-z])(mercador\w*|comerciant\w*|vendedor\w*|lojist\w*|mascat\w*|feirant\w*|merchant|shopkeep\w*|vendor|ferreir\w*|blacksmith|runesmith|armeir\w*|boticar\w*|joalheir\w*)(?:$|[^a-z])/;

/**
 * Identifica NPCs de loja/ferraria (seja por `adventureStation` ou pelo nome/função
 * colocados pelo Mestre). Esses personagens nunca abandonam a loja/forja.
 */
export function isShopVendorMini(mini: MiniatureData | undefined): boolean {
  if (!mini || mini.isPropOnly || mini.sheet?.isMonster) return false;
  if (mini.adventureStation?.kind === 'merchant' || mini.adventureStation?.kind === 'blacksmith') {
    return true;
  }
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const blob = `${mini.name || ''} ${sheet.classOrRole || ''} ${mini.aiDescription || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return SHOP_VENDOR_RE.test(blob);
}

/**
 * Escolhe um único NPC da cena para puxar a cantoria (bardo explícito primeiro;
 * se o Mestre não marcou nenhum bardo, um NPC festivo/sociável assume o papel).
 */
export function isEligibleSinger(mini: MiniatureData, sceneNpcs: MiniatureData[]): boolean {
  if (mini.isPropOnly || mini.sheet?.isMonster || profileOf(mini).undead) return false;
  if (isShopVendorMini(mini)) return false;
  const temp = temperamentOf(mini);
  if (temp === 'bard') return true;
  if (sceneNpcs.some((other) => !other.isPropOnly && !other.sheet?.isMonster && temperamentOf(other) === 'bard')) {
    return false;
  }
  const candidates = sceneNpcs
    .filter((other) => {
      if (other.isPropOnly || other.sheet?.isMonster || profileOf(other).undead) return false;
      if (isShopVendorMini(other)) return false;
      const t = temperamentOf(other);
      return t === 'festive' || t === 'social' || t === 'drinker';
    })
    .sort((a, b) => stableNpcHash(`singer:${a.id}`) - stableNpcHash(`singer:${b.id}`));
  if (candidates.length === 0) return false;
  // Permite até 2 cantores alternados em salões bem cheios (>= 6 NPCs), senão 1.
  const limit = sceneNpcs.length >= 6 ? 2 : 1;
  return candidates.slice(0, limit).some((c) => c.id === mini.id);
}

/**
 * Quanto o personagem gosta de conversar, lido SÓ do que o Mestre escreveu
 * (resumo, contexto e notas da ficha). Sem nada escrito, fica "normal".
 */
export function chattinessOf(mini: MiniatureData): 'talkative' | 'quiet' | 'normal' {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const text = [mini.aiDescription, sheet.aiContext, sheet.notes]
    .map((value) => String(value || ''))
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  // Negações primeiro: "não gosta de conversar" não pode virar tagarela.
  if (
    /\b(?:nao|nunca|odeia|detesta|evita)\s+(?:gosta\s+de\s+)?(?:conversa|falar|papo|bate-papo)|\bfala\s+pouco\b|\b(?:calad|quiet|silencios|reservad|timid|introvert|de poucas palavras|lacoic|fechad)/.test(text)
  ) {
    return 'quiet';
  }
  if (
    /\bgosta\s+(?:muito\s+)?de\s+(?:conversar|falar|papo|contar)|\badora\s+(?:conversar|falar|papo|contar)|\b(?:tagarel|falador|faladeir|conversador|comunicativ|sociavel|extrovert|expansiv|fofoqueir|falante|puxa (?:assunto|papo|conversa))/.test(text)
  ) {
    return 'talkative';
  }
  return 'normal';
}

/** Personalidade social deduzida do resumo, ficha, nome e modelo. */
export function socialProfileOf(mini: MiniatureData): NpcSocialProfile {
  const text = identityText(mini);
  const feminine = has(text, [
    'female', 'feminina', 'mulher', 'elfa', 'bruxa', 'rainha', 'duquesa', 'princesa',
    'dama', 'garota', 'moça', 'moca', 'baronesa', 'condessa', 'countess', 'feiticeira',
  ]);
  // Ciúme só quando a ficha/resumo diz: nada de traço automático por gênero.
  const notJealous = has(text, ['sem ciúme', 'sem ciume', 'não sente ciúme', 'nao sente ciume', 'desapegad']);
  const explicitlyJealous = !notJealous && has(text, ['ciument', 'possessiv']);
  const traits: string[] = [];
  if (feminine) traits.push('feminina');
  if (explicitlyJealous) traits.push('ciumenta quando recebe interesse romântico');
  if (has(text, ['romântic', 'romantic', 'sedutor', 'sedutora', 'apaixonad'])) traits.push('romântica');
  if (has(text, ['tímid', 'timid', 'reservad', 'quieta', 'quieto'])) traits.push('tímida e reservada');
  if (has(text, ['leal', 'protetor', 'protetora', 'guarda-costas'])) traits.push('leal e protetora');
  if (has(text, ['curios', 'fofoqueir', 'investigador'])) traits.push('curiosa');
  if (has(text, ['agressiv', 'hostil', 'cruel', 'impaciente'])) traits.push('agressiva');
  if (has(text, ['gentil', 'amigável', 'amigavel', 'pacifista', 'calma', 'calmo'])) traits.push('gentil');
  const temperament = temperamentOf(mini);
  const clan = clanOf(mini);
  traits.push(TEMPERAMENT_LABEL[temperament]);
  return { feminine, jealous: explicitlyJealous, temperament, clan, traits };
}

export function profileOf(mini: MiniatureData): NpcProfile {
  // O resumo configurado pelo Mestre também governa o comportamento. Assim,
  // "arqueira covarde", "morto-vivo" etc. funcionam mesmo com um modelo 3D
  // ou nome genérico.
  const text = identityText(mini);
  const cowardly = has(text, ['goblin', 'kobold', 'gnoll', 'rato', 'rat ']);
  const undead = has(text, [
    'esquelet', 'skeleton', 'zumbi', 'zombie', 'morto', 'undead', 'draugr', 'lich', 'cursed', 'fantasma', 'ghost',
  ]);
  const ranged = has(text, [
    'mago', 'mage', 'xam', 'shaman', 'necro', 'feitic', 'bruxa', 'witch', 'wizard', 'sorc', 'arquei', 'archer',
    'cleri', 'druid', 'spellblade',
  ]);
  return {
    cowardly,
    undead,
    ranged,
    fleeAt: undead ? 0 : cowardly ? 0.5 : 0.25,
    pursueMs: undead ? [90000, 140000] : cowardly ? [35000, 55000] : [45000, 75000],
    attackRange: ranged ? 4.5 : 1.5,
  };
}

export type SpeechSituation =
  | 'attacked'
  | 'callHelp'
  | 'recruited'
  | 'spotted'
  | 'searching'
  | 'attack'
  | 'giveUp'
  | 'flee'
  | 'greet'
  | 'growl'
  | 'chatter'
  | 'trip'
  | 'missing'
  | 'reunion'
  | 'command'
  | 'report'
  | 'obey'
  | 'arrest'
  | 'arrested'
  | 'halt'
  | 'jailed'
  | 'inspect'
  | 'cleared'
  | 'sing'
  | 'cheer'
  | 'toast'
  | 'dance'
  | 'loner'
  | 'clanBond'
  | 'clanRival'
  | 'gather'
  | 'bystanderIgnore'
  | 'joinFight'
  | 'fish'
  | 'mine'
  | 'rest'
  | 'coopActivity';

type Lines = Partial<Record<SpeechSituation, string[]>>;

const DEFAULT: Lines = {
  attacked: ['Ai! Você vai pagar por isso!', 'Como ousa?!', 'Ataque! Estamos sendo atacados!'],
  callHelp: ['Preciso de reforços!', 'Vou chamar os outros...', 'Socorro, venham!'],
  recruited: ['Temos um intruso! Venha comigo!', 'Pegue suas armas, rápido!'],
  spotted: ['Achei você!', 'Lá está ele!', 'Não vai escapar!'],
  searching: ['Onde ele se meteu?', 'Apareça, covarde!', 'Sei que está por aqui...', 'Procurem em todo canto!'],
  attack: ['Toma isso!', 'Morra!', 'Sinta minha fúria!'],
  giveUp: ['Hmpf... escapou desta vez.', 'Da próxima vez não escapa.', 'Perdi o rastro...'],
  flee: ['Recuar! Recuar!', 'Socorro!', 'Não me mate!'],
  greet: ['Saudações, viajante.', 'Hm? Posso ajudar?', 'Cuidado por estas bandas...', 'Bons ventos, aventureiro.'],
  growl: ['Grrr...', 'Intruso!', 'Saia daqui!'],
  chatter: [
    'Ouviu os boatos da masmorra?',
    'Dizem que tem tesouro no porão...',
    'Essa cerveja está aguada.',
    'Viu aquele aventureiro esquisito?',
    'O inverno vai ser longo este ano.',
    'Ontem ouvi barulhos lá embaixo...',
  ],
  trip: ['Vou dar uma volta...', 'Já volto.', 'Hora de patrulhar.'],
  missing: ['Faz tempo que não vejo... vou procurar.', 'Onde será que foi parar?', 'Sinto falta de alguém por aqui.'],
  reunion: ['Aí está você! Estava te procurando.', 'Finalmente te encontrei!', 'Que bom te ver de novo!'],
  command: ['Guardas! Revistem cada canto! Há um intruso por aqui!', 'Espalhem-se e procurem em todo lugar!', 'Ninguém descansa até acharmos o ladrão!'],
  report: ['Nada por aqui, chefe.', 'Revistei tudo, nenhum sinal dele.', 'Meu setor está limpo, senhor.'],
  obey: ['Sim, senhor!', 'Às ordens, chefe!', 'Agora mesmo!'],
  arrest: ['Você está preso!', 'Parado! Em nome da lei, está preso!', 'Mãos para cima! Vem com a gente.'],
  arrested: ['Me soltem! Sou inocente!', 'Tá bom, tá bom... eu vou.', 'Vocês vão se arrepender disso!'],
  halt: ['Parado!', 'Não se mexa!', 'Nem pense em fugir!'],
  jailed: ['Preso entregue na cela, chefe.', 'Está trancado, senhor.', 'Ele não sai daqui tão cedo.'],
  inspect: ['Você aí! Parado. Revista da guarda.', 'Alto lá! Quem é você e o que faz aqui?', 'Parado! Estamos procurando um ladrão.'],
  cleared: ['Pode seguir.', 'Está limpo. Circulando!', 'Tudo certo, pode ir.'],
  sing: [
    '♪ Ergam as canecas, bravos da estrada, que a noite é longa e a lua dourada! ♪',
    '♪ Na velha taverna o fogo não morre, enquanto o hidromel na mesa escorre! ♪',
    '♪ Pelas montanhas e vales sem fim, quem bebe comigo canta assim! ♪',
    '♪ O dragão dorme lá no cume gelado, mas hoje aqui ninguém fica calado! ♪',
  ],
  cheer: [
    'Bravo! Toca mais uma dessa!',
    'Hahaha, essa música levanta até defunto!',
    'Aí sim! Bardo de primeira!',
    'Mais alto! O salão inteiro tá ouvindo!',
    'Boa! Merece uma caneca por conta da casa!',
  ],
  toast: [
    'Saúde! Que o barril nunca seque!',
    'Um brinde aos velhos amigos e às boas batalhas!',
    'Ah... nada como um gole gelado depois da estrada.',
    'Mais uma rodada! Hoje a noite é nossa!',
    'À glória do nosso povo! Saúde!',
  ],
  dance: [
    'Vem pro meio do salão! Solta esse peso e dança!',
    'Hahaha! Assim que se aproveita a noite!',
    'Quem ficar parado nessa música tá devendo uma rodada!',
    'Bate palma no ritmo, pessoal!',
  ],
  loner: [
    'Barulho demais nesse lugar...',
    'Só quero beber minha caneca em paz no meu canto.',
    'Gente demais falando bobagem hoje.',
    'Fiquem do lado de lá... prefiro observar de longe.',
    'Hmpf. Toda noite a mesma algazarra.',
  ],
  clanBond: [
    'Bom ver gente do nosso lado por aqui. Senta comigo!',
    'Com o pessoal reunido, ninguém mexe com a gente.',
    'Puxa uma cadeira, irmão! Vamos beber juntos.',
    'Nada melhor do que fechar a noite com os nossos.',
  ],
  clanRival: [
    'Hmpf... olha só quem resolveu aparecer por aqui.',
    'Fiquem na mesa de vocês e ninguém arruma encrenca.',
    'O ar até pesou depois que gente do seu clã entrou.',
    'Não misturo minha bebida com o seu tipo.',
    'Mantém distância e a mão longe da lâmina.',
  ],
  gather: [
    'Ei, chega mais! Vamos reunir o pessoal aqui!',
    'Puxa um banco, a conversa tá boa demais!',
    'Vem pra cá, já peguei bebida pra roda!',
    'Junta todo mundo aqui perto, tenho uma história boa!',
  ],
  bystanderIgnore: [
    'Não tenho nada a ver com isso!',
    'Briga de vocês — eu tô fora dessa.',
    'Nem olha pra mim, só quero ficar na minha.',
    'Se resolvam sozinhos, não vou me meter nessa confusão.',
    'Hmpf... problema de vocês, não meu.',
  ],
  joinFight: [
    'Ninguém mexe com quem tá do meu lado!',
    'Chega! Agora você vai ter que lidar comigo também!',
    'Não vou ficar parado olhando isso — estou nessa briga!',
    'Você pediu por isso! Vou defender os meus!',
  ],
};

/** Baladas completas cantadas verso a verso por um NPC bardo/cantor no salão. */
export const TAVERN_BALLADS: readonly (readonly string[])[] = [
  [
    '♪ Ergam as canecas, bravos da estrada, que a noite chegou! ♪',
    '♪ Deixem o escudo encostado na porta, o perigo passou! ♪',
    '♪ O fogo estala, o vinho reluz e o salão vai tremer! ♪',
    '♪ Quem tem bom amigo e caneca cheia não teme viver! ♪',
  ],
  [
    '♪ Lá na montanha o ferro cantou no martelo do anão... ♪',
    '♪ Do outro lado da mata fechada um elfo jurou proteção! ♪',
    '♪ Brigam de dia por ouro e por glória sob o mesmo sol... ♪',
    '♪ Mas quando cai a noite na taverna, dançam ao mesmo arrebol! ♪',
  ],
  [
    '♪ Oh, marinheiro de terra distante, conta o que viu no mar! ♪',
    '♪ Vi um dragão de escamas de brasa no céu a brilhar! ♪',
    '♪ Pague mais uma ao velho taverneiro antes de partir! ♪',
    '♪ Pois quem sobrevive a tantas histórias nasceu pra sorrir! ♪',
  ],
  [
    '♪ Bate a bota no chão de madeira, gira no meio do bar! ♪',
    '♪ A lua cheia espiando a janela querendo entrar! ♪',
    '♪ Quem está triste encostado no canto venha brindar! ♪',
    '♪ Que a vida é curta e a canção da noite não vai acabar! ♪',
  ],
];

const GOBLIN: Lines = {
  attacked: ['AIII! Malvado!', 'Goblins! GOBLINS! Ataque!', 'Hehe... erro seu!'],
  callHelp: ['Chamar os irmãos! Rápido!', 'Sozinho não! Sozinho não!'],
  recruited: ['Irmão! Briga! Vem!', 'Hehehe, carne fresca!'],
  spotted: ['Achei! Achei!', 'Hehehe, aí está!'],
  searching: ['Cheira... cheira...', 'Onde, onde, onde?', 'Hehe... sai daí...'],
  attack: ['Hehehe!', 'Morde! Morde!', 'Brilhante é meu!'],
  giveUp: ['Fugiu... chato.', 'Hmpf. Nem queria mesmo.'],
  flee: ['AAAH! Corre, corre!', 'Não bate! Não bate!', 'Fujaaa!'],
  growl: ['Hehehe...', 'Brilhante? Tem brilhante?', 'Intruso!'],
  greet: ['Hehe... que quer?', 'Tem brilhante pra trocar?', 'Não roubei nada! Juro!'],
  chatter: ['Hehe, roubei um queijo.', 'Brilhante é bom.', 'Chefe é chato.', 'Hehehe...'],
  missing: ['Cadê? Cadê? Vou achar!', 'Sumiu... hehe, vou caçar!'],
  reunion: ['Achei! Hehe!', 'Hehehe, voltou!'],
  command: ['Irmãos! Procurem! Procurem tudo!', 'Cheirem cada buraco! Rápido!'],
  report: ['Nada, chefe... nada mesmo.', 'Hehe... não achei.'],
  obey: ['Sim chefe! Sim!', 'Hehe, vai!'],
  arrest: ['Pegamos! Hehe!', 'Amarra! Amarra!'],
  arrested: ['Solta! Solta goblin!', 'Não roubei! Juro!'],
  halt: ['Para! Para!', 'Hehe, não foge!'],
  jailed: ['Trancado, chefe! Hehe!'],
  toast: ['Glug-glug! Bebida boa, hehe!', 'Mais cerveja! Mais cerveja!'],
  dance: ['Hehehe! Pula, pula, gira!', 'Dança do goblin! Olha só!'],
  cheer: ['Hehe! Canta mais! Canta mais!', 'Barulho bom! Hehehe!'],
  clanRival: ['Hsss! Longe do meu brilhante!', 'Cheira mal esse aí... hehe!'],
};

const UNDEAD: Lines = {
  attacked: ['...vivos...', 'A morte... não... dói...', 'Hrrrrr...'],
  callHelp: ['Irmãos... da cripta...', 'Levantem...'],
  recruited: ['...carne...', 'Hrrr... vivos...'],
  spotted: ['...te... vejo...', 'Hrrrr!'],
  searching: ['...calor... de vivo...', '...onde...'],
  attack: ['Junte-se... a nós...', 'HRAAA!'],
  giveUp: ['...a cripta... espera...', '...voltará...'],
  growl: ['...vivos...', 'Hrrrr...', '...sangue quente...'],
  greet: ['...você... respira...', 'Hrrr... saia...'],
  chatter: ['...frio...', '...silêncio...', 'Hrrr...'],
  missing: ['...onde... está...', '...falta... alguém...'],
  reunion: ['...você... voltou...', '...achei...'],
  command: ['...levantem... procurem... o vivo...', '...encontrem... o intruso...'],
  report: ['...nada... mestre...', '...vazio...'],
  obey: ['...sim... mestre...'],
  arrest: ['...você... vem... conosco...'],
  arrested: ['...hrrr... solte...'],
  halt: ['...parado...'],
  jailed: ['...preso... na cripta...'],
};

export function pickLine(mini: MiniatureData, situation: SpeechSituation): string | undefined {
  const p = profileOf(mini);
  const table = p.undead ? UNDEAD : p.cowardly ? GOBLIN : DEFAULT;
  const lines = table[situation] || DEFAULT[situation];
  if (!lines || lines.length === 0) return undefined;
  return lines[Math.floor(Math.random() * lines.length)];
}

/** Falas sociais/de taverna que têm ritmo próprio e funcionam mesmo sem LLM. */
export const EXPRESSIVE_TAVERN_SITUATIONS = new Set<SpeechSituation>([
  'sing',
  'cheer',
  'toast',
  'dance',
  'loner',
  'clanBond',
  'clanRival',
  'gather',
  'bystanderIgnore',
  'joinFight',
]);

export function attitudeFromTrust(trust: number): NpcAttitude {
  if (trust <= -40) return 'hostil';
  if (trust <= -12) return 'desconfiado';
  if (trust < 15) return 'indiferente';
  if (trust < 45) return 'amigavel';
  if (trust < 75) return 'aliado';
  return 'devoto';
}

export function clampNum(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Calcula ou lê o status de relação (confiança, respeito, medo) de um NPC em
 * relação a outro personagem. Quando ainda não houve histórico salvo, parte
 * da afinidade natural de clã, recrutamento e temperamento.
 */
export function getNpcRelationship(
  npc: MiniatureData,
  target: MiniatureData
): NpcRelationship {
  const stored = npc.relationships?.[target.id];
  if (stored && typeof stored.trust === 'number') {
    const trust = clampNum(stored.trust, -100, 100);
    return {
      trust,
      respect: clampNum(stored.respect ?? 0, -50, 100),
      fear: clampNum(stored.fear ?? 0, 0, 100),
      attitude: attitudeFromTrust(trust),
      lastReason: stored.lastReason,
      updatedAt: stored.updatedAt || Date.now(),
    };
  }

  let trust = 0;
  let respect = 0;
  const fear = 0;
  let lastReason: string | undefined;

  if (npc.recruitedPlayerMiniId && npc.recruitedPlayerMiniId === target.id) {
    trust = 65;
    respect = 35;
    lastReason = 'Faz parte do seu grupo';
  } else if (npc.sheet?.isMonster && !target.sheet?.isMonster) {
    trust = -48;
    lastReason = 'Instinto hostil contra invasores';
  } else if (!npc.sheet?.isMonster && target.sheet?.isMonster) {
    trust = -45;
    lastReason = 'Vê como ameaça';
  } else {
    const rel = clanRelation(npc, target);
    const temp = temperamentOf(npc);
    if (rel === 'same') {
      trust = 24;
      respect = 10;
      lastReason = `Mesmo clã (${clanOf(npc).label})`;
    } else if (rel === 'rival') {
      trust = -22;
      respect = -6;
      lastReason = 'Clãs rivais';
    } else if (temp === 'loner' || temp === 'grumpy') {
      trust = -8;
    } else if (temp === 'festive' || temp === 'social') {
      trust = 6;
    }
  }

  return {
    trust,
    respect,
    fear,
    attitude: attitudeFromTrust(trust),
    lastReason,
    updatedAt: 0,
  };
}

/**
 * Verifica se este NPC confia o suficiente em outro personagem (NPC ou jogador)
 * para acompanhar e compartilhar atividades cotidianas (pescar, minerar, descansar).
 */
export function trustsForCoop(
  npc: MiniatureData,
  other: MiniatureData,
  minTrust = 15
): boolean {
  if (!npc || !other || npc.id === other.id) return false;
  if (npc.isPropOnly || other.isPropOnly) return false;
  if (npc.sheet?.isMonster || other.sheet?.isMonster) return false;
  if (npc.recruitedPlayerMiniId && npc.recruitedPlayerMiniId === other.id) return true;
  const rel = getNpcRelationship(npc, other);
  if (rel.fear >= 60) return false;
  if (rel.trust >= minTrust) return true;
  return clanRelation(npc, other) === 'same' && rel.trust >= 0;
}

/**
 * Avalia como uma fala do jogador afeta a confiança, respeito e medo do NPC.
 */
export function evaluateConversationSentiment(
  text: string,
  movementCommand?: string
): { dTrust: number; dRespect: number; dFear: number; reason: string } {
  const plain = normPlain(text);
  if (movementCommand === 'recruit') {
    return { dTrust: 18, dRespect: 10, dFear: 0, reason: 'Convidou para o grupo' };
  }
  if (movementCommand === 'expel') {
    return { dTrust: -22, dRespect: -8, dFear: 18, reason: 'Expulsou ou intimidou' };
  }
  if (
    /\b(?:vou te matar|te mato|acabo com voce|morra|vai morrer|corta sua garganta|quebro sua cara|te destruo|ameac|cuidado comigo|cala a boca|some daqui|sai daqui|fora daqui)\b/.test(
      plain
    )
  ) {
    return { dTrust: -24, dRespect: -10, dFear: 18, reason: 'Ameaçou durante a conversa' };
  }
  if (
    /\b(?:idiota|burro|burra|lixo|inutil|desgracad|covarde|verme|otario|otaria|ridicul|nojent|maldit|escoria|imprestavel|foda-se|merda|palhaco)\b/.test(
      plain
    )
  ) {
    return { dTrust: -16, dRespect: -10, dFear: 4, reason: 'Insultou durante a conversa' };
  }
  if (
    /\b(?:obrigad\w*|valeu|agradec\w*|por favor|desculp\w*|perdao|amigo|amiga|companheir\w*|aliad\w*|saude|brinde|pago uma rodada|te ajudo|posso ajudar|conte comigo|proteger|parabens|incrivel|admir\w*|gentil|bonit\w*|lind\w*|gostei de voce|confio em voce)\b/.test(
      plain
    )
  ) {
    return { dTrust: 10, dRespect: 5, dFear: -6, reason: 'Tratou com gentileza e respeito' };
  }
  if (
    /\b(?:oi|ola|bom dia|boa tarde|boa noite|saudacoes|tudo bem|como vai|prazer|tchau|ate logo|ate breve|cuide-se)\b/.test(
      plain
    )
  ) {
    return { dTrust: 4, dRespect: 1, dFear: -2, reason: 'Cumprimentou educadamente' };
  }
  return { dTrust: 2, dRespect: 0, dFear: -1, reason: 'Conversou no salão' };
}

export interface CombatJoinDecision {
  join: boolean;
  allyOf?: 'attacker' | 'target';
  reason: string;
}

/**
 * Decide autonomamente (quando não há Mestre online) se um NPC observador
 * entra na batalha ou ignora ("não tenho nada a ver com isso"), usando o
 * status de confiança/medo/clã que ele tem sobre atacante e alvo.
 */
export function decideNpcCombatJoin(
  npc: MiniatureData,
  attacker: MiniatureData,
  target: MiniatureData,
  distanceToFight: number
): CombatJoinDecision {
  // Fora do alcance visual/auditivo da confusão -> ignora.
  if (distanceToFight > 12) {
    return { join: false, reason: 'Longe demais para perceber a briga' };
  }
  // Muito ferido -> prefere não se meter.
  if (isHurt(npc)) {
    return { join: false, reason: 'Ferido demais para entrar na briga' };
  }
  // Mercadores e ferreiros de loja nunca abandonam o balcão/forja para entrar em brigas alheias.
  if (isShopVendorMini(npc)) {
    return { join: false, reason: 'Ficou protegendo o próprio balcão' };
  }

  const relAtt = getNpcRelationship(npc, attacker);
  const relTgt = getNpcRelationship(npc, target);
  const clanAtt = clanRelation(npc, attacker);
  const clanTgt = clanRelation(npc, target);
  const temp = temperamentOf(npc);
  const npcClan = clanOf(npc);

  // Recrutado sempre apoia quem o recrutou!
  if (npc.recruitedPlayerMiniId === attacker.id) {
    return { join: true, allyOf: 'attacker', reason: 'Aliado recrutado do atacante' };
  }
  if (npc.recruitedPlayerMiniId === target.id) {
    return { join: true, allyOf: 'target', reason: 'Aliado recrutado da vítima' };
  }

  // Medo extremo do atacante faz recuar e não se meter (exceto se for aliado devoto da vítima).
  if (relAtt.fear >= 65 && relTgt.trust < 70) {
    return { join: false, reason: 'Com medo demais para interferir' };
  }

  // Monstro próximo ajuda outro monstro igual/aliado contra não-monstros.
  if (npc.sheet?.isMonster) {
    if (attacker.sheet?.isMonster && !target.sheet?.isMonster && distanceToFight <= 8) {
      return { join: true, allyOf: 'attacker', reason: 'Criatura ajudando o bando' };
    }
    if (target.sheet?.isMonster && !attacker.sheet?.isMonster && distanceToFight <= 8) {
      return { join: true, allyOf: 'target', reason: 'Criatura defendendo o bando' };
    }
    return { join: false, reason: 'Sem interesse nesta briga' };
  }

  // 1) Defende a vítima se tem forte confiança/laço, ou se é do mesmo clã (exceto solitário que odeia a vítima).
  if (relTgt.trust >= 42 && relAtt.trust < 35) {
    return { join: true, allyOf: 'target', reason: `Alta confiança em ${target.name} (${relTgt.trust})` };
  }
  if (clanTgt === 'same' && temp !== 'loner' && relAtt.trust < 25 && distanceToFight <= 9) {
    return { join: true, allyOf: 'target', reason: `Defendendo membro do ${npcClan.label}` };
  }

  // 2) Apoia o atacante se tem forte confiança/laço com ele (ou odeia muito a vítima).
  if (relAtt.trust >= 42 && relTgt.trust < 35) {
    return { join: true, allyOf: 'attacker', reason: `Alta confiança em ${attacker.name} (${relAtt.trust})` };
  }
  if (relTgt.trust <= -45 && relAtt.trust >= 5 && temp !== 'loner' && distanceToFight <= 9) {
    return { join: true, allyOf: 'attacker', reason: `Hostil a ${target.name} (${relTgt.trust})` };
  }

  // 3) Hostilidade forte contra o atacante leva a intervir a favor da vítima (salvo solitários/covardes).
  if (relAtt.trust <= -45 && relTgt.trust >= -5 && temp !== 'loner' && !profileOf(npc).cowardly && distanceToFight <= 9) {
    return { join: true, allyOf: 'target', reason: `Hostil a ${attacker.name} (${relAtt.trust})` };
  }

  // 4) Guardas / Ordem da Coroa intervêm se virem alguém atacar um morador inocente de perto.
  const isGuardNpc = npcClan.id === 'clan:crown' || temp === 'stoic';
  if (
    isGuardNpc &&
    !target.sheet?.isMonster &&
    relAtt.trust < 20 &&
    distanceToFight <= 9 &&
    clanTgt !== 'rival'
  ) {
    return { join: true, allyOf: 'target', reason: 'Guarda intervindo na confusão' };
  }

  // Caso padrão: "Não tenho nada a ver com isso!" — fica fora do combate!
  return { join: false, reason: 'Não tem nada a ver com a briga' };
}

/** Ferido a ponto de fugir (nao entra em briga nem conta como aliado). */
export function isHurt(mini: MiniatureData): boolean {
  const fleeAt = profileOf(mini).fleeAt;
  const maxHp = Number(mini.maxHp) || 0;
  if (fleeAt <= 0 || maxHp <= 0) return false;
  return Number(mini.hp ?? maxHp) / maxHp <= fleeAt;
}

/** Pasta de vozes (frontend/public/sfx/voices/<voz>) usada por este personagem. */
export type NpcVoice = 'goblin' | 'undead' | 'monster' | 'human';

/** Situacoes em que humanos/NPCs soltam um gemido (no resto so o balao). */
const HUMAN_VOICED = new Set<SpeechSituation>(['attacked', 'attack', 'flee']);

/** Voz que acompanha a fala, ou undefined para fala so com balao. */
export function voiceFor(mini: MiniatureData, situation: SpeechSituation): NpcVoice | undefined {
  const p = profileOf(mini);
  if (p.undead) return 'undead';
  if (p.cowardly) return 'goblin';
  if (mini.sheet?.isMonster) return 'monster';
  return HUMAN_VOICED.has(situation) ? 'human' : undefined;
}
