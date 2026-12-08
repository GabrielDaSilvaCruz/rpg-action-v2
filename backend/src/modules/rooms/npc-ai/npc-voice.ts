import type { MiniatureData } from './npc-ai.types';
import { profileOf } from './npc-personality';

/*
 * "Jeito de falar" de cada NPC: temperamento, registro, bordões e manias.
 *
 * É escolhido de forma FIXA pelo id do personagem (o mesmo NPC fala sempre do
 * mesmo jeito) e pelo tipo dele (anão, guarda, goblin...). Serve para duas
 * coisas:
 *  - entra no pedido para a IA, para cada um ter voz própria em vez de todos
 *    soarem como o mesmo narrador;
 *  - reescreve as falas prontas (modo NLP), que antes saíam iguais para todos.
 */

export type VoiceArchetype =
  | 'elf'
  | 'dwarf'
  | 'guard'
  | 'innkeeper'
  | 'blacksmith'
  | 'mage'
  | 'rogue'
  | 'goblin'
  | 'orc'
  | 'undead'
  | 'noble'
  | 'monster'
  | 'peasant'
  | 'warrior';

export interface NpcVoiceStyle {
  archetype: VoiceArchetype;
  temperament: string;
  register: string;
  sentences: 'curtas' | 'médias';
  quirk: string;
  catchphrases: string[];
  /** Forma de chamar o outro (rapaz, forasteiro, vossa mercê...). */
  addressing: string;
  /** Texto pronto para o pedido da IA. */
  promptText: string;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const pick = <T>(list: readonly T[], seed: string): T => list[hash(seed) % list.length];

function pickTwo<T>(list: readonly T[], seed: string): T[] {
  if (list.length <= 2) return [...list];
  const a = hash(seed) % list.length;
  let b = hash(`${seed}#2`) % list.length;
  if (b === a) b = (b + 1) % list.length;
  return [list[a], list[b]];
}

export function detectVoiceArchetype(mini: MiniatureData): VoiceArchetype {
  const sheet = (mini.sheet || {}) as Record<string, unknown>;
  const blob = norm(
    [mini.name, mini.assetName, mini.aiDescription, sheet.raceOrType, sheet.classOrRole]
      .map((v) => String(v || ''))
      .join(' ')
  );
  // Radicais casam com qualquer final (taverneir -> taverneira/taverneiro);
  // palavras curtas (rei, ana, orc...) precisam ser a palavra inteira.
  const has = (stems: string[], words: string[] = []) =>
    stems.some((st) => new RegExp(`\\b${st}`).test(blob)) ||
    words.some((w) => new RegExp(`\\b${w}\\b`).test(blob));
  if (has(['goblin', 'kobold', 'gnoll'])) return 'goblin';
  if (has(['vampir', 'esquelet', 'morto-viv', 'undead', 'reaper', 'ceifador', 'hollow', 'zumbi', 'zombie', 'fantasm', 'ghost'], ['lich']))
    return 'undead';
  if (has(['taverneir', 'estalajadeir', 'innkeeper', 'garcon', 'cervejeir', 'bard'])) return 'innkeeper';
  if (has(['ferreir', 'blacksmith', 'forja', 'runesmith'])) return 'blacksmith';
  if (has(['duques', 'duchess', 'nobre', 'princes', 'princip', 'condess', 'rainha', 'baron', 'barao', 'imperad'], ['rei', 'king', 'queen', 'lord', 'lady', 'conde', 'duque']))
    return 'noble';
  if (has(['guarda', 'guard', 'soldad', 'sentinel', 'capita', 'paladin', 'cavaleir'])) return 'guard';
  if (has(['elf', 'elfa', 'elfo'])) return 'elf';
  if (has(['anao', 'anoes', 'dwarf', 'dwarv'], ['ana'])) return 'dwarf';
  if (has(['mago', 'maga', 'mage', 'arquimag', 'feitic', 'brux', 'necroman', 'clerig', 'sacerdot', 'xama', 'shaman', 'sorcer', 'witch', 'wizard', 'druid']))
    return 'mage';
  if (has(['ladr', 'ladin', 'assassin', 'rogue', 'nightblade', 'bandid', 'thief'])) return 'rogue';
  if (has(['ogr', 'troll', 'barbar'], ['orc', 'orcs', 'orque', 'orquesa'])) return 'orc';
  if (has(['campones', 'fazendeir', 'aldea', 'mendig', 'pescador', 'lenhador', 'farmer', 'peasant', 'crianc', 'menin']))
    return 'peasant';
  if (sheet.isMonster) return 'monster';
  return 'warrior';
}

/** Troca palavra inteira (funciona com acento, ao contrário de \\b). */
const swapWord = (text: string, from: string, to: string) =>
  text.replace(new RegExp(`(?<!\\p{L})${from}(?!\\p{L})`, 'gu'), to);

interface ArchetypeVoice {
  registers: readonly string[];
  temperaments: readonly string[];
  catchphrases: readonly string[];
  addressing: readonly string[];
  quirks: readonly string[];
  sentences?: 'curtas' | 'médias';
}

const VOICES: Record<VoiceArchetype, ArchetypeVoice> = {
  dwarf: {
    registers: ['rude e direto, gírias de mineiro e de forja', 'simples, seco, sem rodeios'],
    temperaments: ['rabugento', 'teimoso e orgulhoso', 'bonachão e barulhento', 'desconfiado de estranhos'],
    catchphrases: ['Por minha barba!', 'Pelas pedras da montanha!', 'Bah!', 'Aço não mente.', 'Hmpf.'],
    addressing: ['rapaz', 'moleque', 'forasteiro', 'cabeça-de-vento'],
    quirks: ['resmunga antes de concordar', 'compara tudo com metal e pedra', 'reclama de elfos e de cerveja aguada'],
    sentences: 'curtas',
  },
  elf: {
    registers: ['poético e calmo, com imagens da natureza', 'formal e um pouco distante'],
    temperaments: ['sereno', 'altivo e levemente arrogante', 'melancólico', 'curioso e gentil'],
    catchphrases: ['Que as estrelas te guiem.', 'O vento sussurra coisas...', 'Paciência, jovem.', 'Hm, interessante.'],
    addressing: ['jovem', 'viajante', 'filho dos homens', 'amigo'],
    quirks: ['fala devagar, como quem já viu séculos', 'faz metáforas com árvores, lua e vento', 'acha a pressa humana engraçada'],
    sentences: 'médias',
  },
  guard: {
    registers: ['militar, ríspido, com ordens curtas', 'formal de serviço, protocolar'],
    temperaments: ['desconfiado', 'entediado do turno', 'zeloso e cheio de si', 'cansado mas honesto'],
    catchphrases: ['Alto lá!', 'Circulando.', 'Ordens são ordens.', 'Nada de confusão aqui.'],
    addressing: ['cidadão', 'você aí', 'forasteiro', 'senhor'],
    quirks: ['reclama do turno e do capitão', 'pergunta nome e motivo antes de tudo', 'cita a lei da cidade'],
    sentences: 'curtas',
  },
  innkeeper: {
    registers: ['falante e popular, cheio de gírias de taverna', 'caloroso e brincalhão'],
    temperaments: ['alegre e fofoqueiro', 'esperto com dinheiro', 'maternal/paternal', 'cansado mas simpático'],
    catchphrases: ['Mais uma rodada?', 'Ah, se essas paredes falassem!', 'Sente-se, sente-se!', 'Por conta da casa? Hah, essa é boa.'],
    addressing: ['meu bem', 'freguês', 'amigão', 'querido'],
    quirks: ['sempre tenta vender algo', 'adora espalhar boatos', 'fala de clientes estranhos que passaram por lá'],
    sentences: 'médias',
  },
  blacksmith: {
    registers: ['prático e técnico, fala de ofício', 'rude de oficina'],
    temperaments: ['orgulhoso do trabalho', 'impaciente', 'meticuloso'],
    catchphrases: ['Malho enquanto o ferro tá quente.', 'Isso aqui é trabalho de primeira.', 'Hum, lâmina judiada.'],
    addressing: ['chefe', 'rapaz', 'freguês'],
    quirks: ['avalia o equipamento do outro sem ser perguntado', 'fala em preço e prazo'],
    sentences: 'curtas',
  },
  mage: {
    registers: ['erudito, com palavras difíceis', 'enigmático e cheio de mistério'],
    temperaments: ['distraído e excêntrico', 'arrogante intelectual', 'sombrio e reservado', 'curioso e falante'],
    catchphrases: ['Fascinante...', 'As runas não mentem.', 'Tudo tem um preço arcano.', 'Hmm, sinto algo.'],
    addressing: ['aprendiz', 'mortal', 'meu caro', 'criança'],
    quirks: ['responde perguntas com outra pergunta', 'perde o fio pensando em magia', 'fala de livros antigos'],
    sentences: 'médias',
  },
  rogue: {
    registers: ['malandro, cochichado, gírias de rua', 'irônico e sedutor'],
    temperaments: ['sarcástico', 'ganancioso', 'charmoso e mentiroso', 'paranoico'],
    catchphrases: ['Fala baixo.', 'Isso vai te custar.', 'Eu não vi nada.', 'Heh.'],
    addressing: ['parceiro', 'chapa', 'bonitão', 'meu chapa'],
    quirks: ['sempre quer tirar vantagem', 'olha para os lados antes de falar', 'nunca dá resposta direta'],
    sentences: 'curtas',
  },
  goblin: {
    registers: ['português quebrado, frases tortas, fala de si na terceira pessoa às vezes'],
    temperaments: ['ganancioso e risonho', 'covarde e nervoso', 'maldoso e debochado'],
    catchphrases: ['Hehehe!', 'Brilhante! Dá pra Snik?', 'Nada não, nada não!', 'Ouro! Ouro!'],
    addressing: ['grandão', 'carne-mole', 'tonto'],
    quirks: ['ri no meio das frases', 'quer tudo que brilha', 'some do assunto quando tem perigo'],
    sentences: 'curtas',
  },
  orc: {
    registers: ['bruto e simples, poucas palavras', 'guerreiro tribal, honra e força'],
    temperaments: ['agressivo', 'orgulhoso da força', 'zombeteiro', 'honrado à moda dele'],
    catchphrases: ['Grah!', 'Fraco!', 'Sangue e glória!', 'Hmm. Talvez.'],
    addressing: ['pele-rosa', 'fracote', 'pequeno', 'guerreiro'],
    quirks: ['mede tudo pela força', 'desafia os outros sem motivo', 'ri alto de fraqueza'],
    sentences: 'curtas',
  },
  undead: {
    registers: ['arrastado e sombrio, com reticências', 'arcaico e solene, como de outro século'],
    temperaments: ['frio e cruel', 'triste e saudoso da vida', 'faminto e obcecado'],
    catchphrases: ['A morte espera...', 'Tão quente... tão vivo...', 'Ssss...'],
    addressing: ['mortal', 'carne viva', 'criança'],
    quirks: ['fala da própria morte', 'faz pausas longas', 'lembra de séculos passados'],
    sentences: 'curtas',
  },
  noble: {
    registers: ['formal e rebuscado, trata por "vossa mercê"', 'educado, frio e superior'],
    temperaments: ['arrogante', 'calculista', 'entediado com plebeus', 'gentil mas cheio de etiqueta'],
    catchphrases: ['Que impertinência.', 'Naturalmente.', 'Ora, ora.', 'Não me faça perder tempo.'],
    addressing: ['vossa mercê', 'plebeu', 'caro senhor', 'aventureiro'],
    quirks: ['menciona linhagem e títulos', 'despreza quem é simples', 'troca favores por favores'],
    sentences: 'médias',
  },
  monster: {
    registers: ['grunhidos e pouquíssimas palavras'],
    temperaments: ['faminto', 'territorial', 'feroz'],
    catchphrases: ['Grrr...', 'Rrraaah!', 'Comida...'],
    addressing: ['presa', 'intruso'],
    quirks: ['fala em fragmentos', 'ameaça em vez de conversar'],
    sentences: 'curtas',
  },
  peasant: {
    registers: ['simples do interior, fala do campo', 'humilde e tímido'],
    temperaments: ['medroso', 'falador e curioso', 'cansado da vida dura', 'otimista ingênuo'],
    catchphrases: ['Ave!', 'Credo!', 'Ô, sô.', 'Que os deuses nos ajudem.'],
    addressing: ['moço', 'senhor', 'patrão'],
    quirks: ['reclama da colheita e dos impostos', 'tem medo de monstros e de nobres'],
    sentences: 'curtas',
  },
  warrior: {
    registers: ['direto, de quem já viu guerra', 'camarada e bem-humorado'],
    temperaments: ['corajoso e confiante', 'cínico e cansado de batalhas', 'brincalhão', 'leal e sério'],
    catchphrases: ['Lâmina pronta.', 'Já vi coisa pior.', 'Vamos nessa.', 'Ha! Essa é boa.'],
    addressing: ['camarada', 'amigo', 'parceiro', 'recruta'],
    quirks: ['conta histórias de batalhas antigas', 'avalia quem é bom de briga'],
    sentences: 'médias',
  },
};

/** Cumprimentos típicos (trocam "Saudações"/"Olá" das falas prontas). */
const OPENERS: Record<VoiceArchetype, readonly string[]> = {
  dwarf: ['Hmpf,', 'Opa,', 'Bah,'],
  elf: ['Hm,', 'Ah,', 'Bem-vindo à sombra das árvores,'],
  guard: ['Alto lá,', 'Ei, você,', 'Pois não,'],
  innkeeper: ['Ora, ora,', 'Opa, opa,', 'Chega mais,'],
  blacksmith: ['Fala,', 'Opa,', 'Diga,'],
  mage: ['Ah... sim,', 'Hmm,', 'Curioso,'],
  rogue: ['Psiu,', 'Ei,', 'Olha só,'],
  goblin: ['Ei, ei!', 'Hehe,', 'Oi oi!'],
  orc: ['Grah,', 'Hm,', 'Fala,'],
  undead: ['Ahhh...', 'Ssss...', 'Hmm...'],
  noble: ['Boa tarde,', 'Pois não,', 'Ah,'],
  monster: ['Grrr...', 'Rrr...'],
  peasant: ['Ô, moço,', 'Ah, bom dia,', 'Ê,'],
  warrior: ['E aí,', 'Opa,', 'Fala,'],
};

export function voiceStyleOf(mini: MiniatureData): NpcVoiceStyle {
  const archetype = detectVoiceArchetype(mini);
  const v = VOICES[archetype];
  const id = String(mini.id || mini.name || 'npc');
  const p = profileOf(mini);
  const temperament = p.cowardly && archetype !== 'goblin' ? 'covarde e nervoso' : pick(v.temperaments, `${id}:t`);
  const register = pick(v.registers, `${id}:r`);
  const sentences = v.sentences || (hash(`${id}:s`) % 2 ? 'curtas' : 'médias');
  const quirk = pick(v.quirks, `${id}:q`);
  const catchphrases = pickTwo(v.catchphrases, `${id}:c`);
  const addressing = pick(v.addressing, `${id}:a`);

  const promptText = [
    `Temperamento: ${temperament}.`,
    `Registro: ${register}.`,
    `Frases ${sentences}.`,
    `Mania: ${quirk}.`,
    `Chama os outros de "${addressing}" (às vezes).`,
    `Bordões dele (use de vez em quando, sem repetir sempre): ${catchphrases.map((c) => `"${c}"`).join(', ')}.`,
  ].join(' ');

  return { archetype, temperament, register, sentences, quirk, catchphrases, addressing, promptText };
}

/**
 * Reescreve uma fala pronta (genérica) no jeito de falar do personagem, para
 * dois NPCs não dizerem a mesma frase do mesmo jeito.
 */
export function styleNpcLine(line: string, mini: MiniatureData, otherName?: string): string {
  let text = String(line || '').trim();
  if (!text || text === '…' || text === '...') return text;
  const style = voiceStyleOf(mini);
  // Muda a cada fala, mas de forma estável para a mesma frase.
  const seed = hash(`${mini.id}:${text}:${Math.floor(Date.now() / 5000)}`);
  const roll = (n: number) => seed % n;

  // Trocar o vocativo genérico pela forma de tratamento dele.
  if (otherName) {
    const escaped = otherName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (roll(3) === 0) text = text.replace(new RegExp(escaped), style.addressing);
  }
  text = text.replace(/\bviajante\b/gi, style.addressing);

  switch (style.archetype) {
    case 'noble':
      text = swapWord(swapWord(text, 'você', 'vossa mercê'), 'Você', 'Vossa mercê');
      break;
    case 'undead':
      text = text.replace(/[.!]\s+/g, '... ').replace(/[.!]?$/, '...');
      break;
    case 'goblin': {
      const name = String(mini.name || 'Goblin').split(/[\s—-]/)[0];
      text = text
        .replace(/\bEu\b/g, name)
        .replace(/\beu\b/g, name)
        .replace(/\b(o|a|os|as) /gi, '')
        .replace(/[.]$/, '!');
      if (roll(2) === 0) text = `${text} Hehe!`;
      break;
    }
    case 'orc':
    case 'monster':
      // Bruto: só a primeira frase, sem enfeite.
      text = text.split(/(?<=[.!?])\s/)[0];
      break;
    case 'peasant':
      text = swapWord(swapWord(swapWord(text, 'Você', 'Ocê'), 'você', 'ocê'), 'para', 'pra');
      break;
    case 'rogue':
    case 'innkeeper':
    case 'warrior':
      text = swapWord(swapWord(swapWord(text, 'Você está', 'Cê tá'), 'está', 'tá'), 'para', 'pra');
      break;
    default:
      break;
  }

  // Abertura de manual ("Saudações", "Olá") vira o cumprimento típico dele.
  const opener = pick(OPENERS[style.archetype], `${mini.id}:o:${seed % 3}`);
  text = text.replace(/^(Saudações|Olá|Ola|Salve|Bem-vindo|Seja bem-vindo|Boas-vindas)\b[,!.]?\s*/i, `${opener} `);

  // Bordão no começo ou no fim, às vezes.
  const r = roll(10);
  const phrase = style.catchphrases[seed % style.catchphrases.length];
  if (phrase && r < 3) text = `${phrase} ${text}`;
  else if (phrase && r < 5) text = `${text} ${phrase}`;

  return text.replace(/\s+/g, ' ').trim();
}
