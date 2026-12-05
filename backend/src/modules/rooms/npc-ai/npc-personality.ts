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

export function profileOf(mini: MiniatureData): NpcProfile {
  const name = String(mini.name || '').toLowerCase();
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  // O resumo configurado pelo Mestre também governa o comportamento. Assim,
  // "arqueira covarde", "morto-vivo" etc. funcionam mesmo com um modelo 3D
  // ou nome genérico.
  const text = [
    name,
    mini.assetId,
    mini.assetName,
    mini.aiDescription,
    sheet.raceOrType,
    sheet.classOrRole,
    sheet.equipment,
  ]
    .map((value) => String(value || '').toLowerCase())
    .join(' ');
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
  | 'trip';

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
