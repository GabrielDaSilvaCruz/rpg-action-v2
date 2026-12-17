import type { MiniatureData } from './npc-ai.types';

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
  ]
    .map((value) => String(value || '').toLowerCase())
    .join(' ');
};

export interface NpcSocialProfile {
  feminine: boolean;
  jealous: boolean;
  traits: string[];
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
  return { feminine, jealous: explicitlyJealous, traits };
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
  | 'cleared';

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
};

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
