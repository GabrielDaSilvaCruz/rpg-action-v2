import { apiUrl } from './backendUrl';
import { audioSynth, SoundPosition } from '../engine/audioSynth';
import { getAudioSettings, subscribeAudioSettings } from './audioSettings';

/*
 * Voz dos NPCs: lê em voz alta a fala do balão.
 *
 * Usa o Gemini TTS do servidor (/api/tts -> gemini-3.8-flash-tts, com voz e
 * direção de atuação por tipo de personagem; reserva: vozes do Edge). Cada NPC fica
 * sempre com a mesma voz, tom e ritmo (escolhidos pelo id), para dar para
 * reconhecer quem fala. Se o serviço de voz falhar, a fala fica só no texto
 * (não usa a voz robótica do navegador).
 */

export type NpcVoiceKind = 'goblin' | 'undead' | 'monster' | 'human';

interface SpeakRequest {
  miniId: string;
  /** Texto legado agregado; os campos estruturados abaixo têm prioridade. */
  hint?: string;
  name?: string;
  raceOrType?: string;
  classOrRole?: string;
  assetId?: string;
  assetName?: string;
  /** Conceito visual/comportamental individual escrito para o NPC. */
  description?: string;
  text: string;
  kind?: NpcVoiceKind;
  shout?: boolean;
  /** Prioriza Gemini TTS; falas ambientes continuam no Edge gratuito. */
  talk?: boolean;
}

interface QueueItem extends SpeakRequest {
  at: number;
  audio?: HTMLAudioElement;
}

const STORAGE_KEY = 'npc-tts-enabled';
/** Fala que esperou demais na fila já perdeu o sentido: é pulada. */
const MAX_WAIT_MS = 15000;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Palavras que indicam personagem feminina (elfa, guerreira, rainha...). */
const FEMININE_RE =
  /(?<!\p{L})(elfa|an[aã]|humana|orquesa|guerreira|rainha|princesa|senhora|dama|bruxa|feiticeira|maga|sacerdotisa|curandeira|ladra|ca[cç]adora|camponesa|taverneira|estalajadeira|mo[cç]a|menina|garota|mulher|lady|queen|witch|sorceress|priestess|duquesa|condessa|druidesa|paladina|barda|monja|arqueira|cl[eé]riga|ferreira|vendedora|cozinheira|serva|criada|irm[aã]|m[aã]e|filha|av[oó]|tia|imperatriz|baronesa|viscondessa|herdeira|aprendiz feminina)(?!\p{L})/iu;

function isFeminine(hint?: string): boolean {
  return FEMININE_RE.test(hint || '');
}

/**
 * Personagem feminina? Mesma regra da voz (nome, raça, classe, descrição),
 * mais a pasta/ID "female" dos modelos do catálogo. Usado também para o
 * jeito de andar.
 */
export function isFeminineCharacter(parts: Array<string | undefined | null>): boolean {
  const text = parts.filter(Boolean).join(' ');
  return isFeminine(text) || /(^|[^a-z])female([^a-z]|$)/i.test(text);
}

/** Variação fixa por NPC dentro de [min, max]. */
function spread(seed: string, min: number, max: number): number {
  return Math.round(min + ((hash(seed) % 1000) / 999) * (max - min));
}

function signed(n: number, unit: string): string {
  return `${n >= 0 ? '+' : ''}${n}${unit}`;
}

/*
 * Vozes neurais nativas de português (as "Multilingual" estrangeiras trocavam
 * de idioma sozinhas). Duarte e Raquel são de Portugal: o sotaque diferente
 * ajuda a distinguir anões, nobres e forasteiros.
 */
const MALE_VOICES = ['pt-BR-AntonioNeural', 'pt-PT-DuarteNeural'] as const;
const FEMALE_VOICES = [
  'pt-BR-FranciscaNeural',
  'pt-BR-ThalitaMultilingualNeural',
  'pt-PT-RaquelNeural',
] as const;

/** Tipo de personagem deduzido primeiro da raça e depois do papel/conceito. */
type Archetype = 'elder' | 'young' | 'dwarf' | 'elf' | 'brute' | 'noble' | 'merchant' | 'common';

const ELF_RE = /(?<!\p{L})(?:elf\p{L}*|fae|fada|sylv\p{L}*)(?!\p{L})/iu;
const DWARF_RE = /(?<!\p{L})(?:an[aã]|an[aã]o|an[oõ]es|an[aã]s|dwarf\p{L}*)(?!\p{L})/iu;

const ARCHETYPES: Array<[Archetype, RegExp]> = [
  ['elder', /(?<!\p{L})(?:velh\p{L}*|anci[aã]\p{L}*|s[aá]bi\p{L}*|av[oó]|eremita|abade|elder|old|ancient|sage|arquimago)(?!\p{L})/iu],
  ['young', /(?<!\p{L})(?:jovem|crian[cç]a|menin\p{L}*|garot\p{L}*|aprendiz|escudeir\p{L}*|pajem|child|kid|boy|girl|young)(?!\p{L})/iu],
  ['brute', /(?<!\p{L})(?:orc\p{L}*|ogr\p{L}*|troll|gigante|b[aá]rbar\p{L}*|brut\p{L}*|mercen[aá]ri\p{L}*|guarda|soldad\p{L}*|capit[aã]\p{L}*|guard|soldier|giant|barbarian)(?!\p{L})/iu],
  ['noble', /(?<!\p{L})(?:rei|rainha|pr[ií]ncip\p{L}*|princesa|nobre|lord|lady|duque|duquesa|conde|bar[aã]o|imperad\p{L}*|sacerdot\p{L}*|cl[eé]rig\p{L}*|king|queen|noble|priest)(?!\p{L})/iu],
  ['merchant', /(?<!\p{L})(?:mercad\p{L}*|comerci\p{L}*|vendedo\p{L}*|taverneir\p{L}*|estalajad\p{L}*|bardo|barda|merchant|innkeep\p{L}*|bard|trader)(?!\p{L})/iu],
];

function identityText(req: SpeakRequest): string {
  return [req.name, req.raceOrType, req.classOrRole, req.assetId, req.assetName, req.description, req.hint]
    .filter(Boolean)
    .join(' ');
}

function archetypeOf(req: SpeakRequest): Archetype {
  // Raça e nome do asset mandam no conceito. Assim "elfa arcana" nunca vira
  // anã só porque "arcana" contém as letras "ana".
  const racial = [req.raceOrType, req.assetId, req.assetName, req.name].filter(Boolean).join(' ');
  if (ELF_RE.test(racial)) return 'elf';
  if (DWARF_RE.test(racial)) return 'dwarf';

  const text = identityText(req);
  if (ELF_RE.test(text)) return 'elf';
  if (DWARF_RE.test(text)) return 'dwarf';
  for (const [kind, re] of ARCHETYPES) if (re.test(text)) return kind;
  return 'common';
}

/** Escolha fixa por NPC dentro de uma lista. */
function pick<T>(seed: string, list: readonly T[]): T {
  return list[hash(seed) % list.length];
}

/**
 * Voz neural, tom (Hz) e ritmo (%) de cada NPC.
 *
 * Tom quase intocado: alterar muito o tom é o que deixa a voz robótica. A
 * diferença entre NPCs vem da voz escolhida (5 vozes), do ritmo e de um
 * leve ajuste de tom fixo por personagem, todos dentro da faixa natural.
 */
function voiceProfile(req: SpeakRequest): { voice: string; pitch: number; rate: number } {
  const id = req.miniId;
  const concept = identityText(req);
  const feminine = isFeminine(concept);
  const archetype = archetypeOf(req);

  // Criaturas: mesmas vozes naturais, só um pouco mais graves/lentas ou
  // agudas/rápidas (antes era ±16 Hz, que soava metálico).
  switch (req.kind) {
    case 'goblin':
      return { voice: pick(`${id}v`, MALE_VOICES), pitch: spread(`${id}p`, 5, 8), rate: spread(`${id}r`, 8, 14) };
    case 'undead':
      return { voice: pick(`${id}v`, MALE_VOICES), pitch: spread(`${id}p`, -8, -5), rate: spread(`${id}r`, -14, -9) };
    case 'monster':
      return { voice: pick(`${id}v`, MALE_VOICES), pitch: spread(`${id}p`, -9, -6), rate: spread(`${id}r`, -10, -5) };
    default:
      break;
  }

  // Sotaque de Portugal para anões e nobres; elfas com voz mais suave (Thalita).
  let voice: string;
  if (feminine) {
    voice =
      archetype === 'elf'
        ? 'pt-BR-ThalitaMultilingualNeural'
        : archetype === 'dwarf' || archetype === 'noble'
          ? 'pt-PT-RaquelNeural'
          : pick(`${id}v`, FEMALE_VOICES);
  } else {
    voice =
      archetype === 'dwarf' || archetype === 'noble'
        ? 'pt-PT-DuarteNeural'
        : pick(`${id}v`, MALE_VOICES);
  }

  // Faixas de tom e ritmo por tipo (pequenas, para continuar natural).
  const ranges: Record<Archetype, { pitch: [number, number]; rate: [number, number] }> = {
    elder: { pitch: [-5, -2], rate: [-14, -8] },
    young: { pitch: [3, 6], rate: [4, 10] },
    dwarf: { pitch: [-6, -3], rate: [-4, 2] },
    elf: { pitch: [0, 3], rate: [-8, -3] },
    brute: { pitch: [-7, -4], rate: [-6, 0] },
    noble: { pitch: [-2, 1], rate: [-10, -5] },
    merchant: { pitch: [0, 3], rate: [3, 9] },
    common: { pitch: [-3, 3], rate: [-5, 5] },
  };
  const r = ranges[archetype];
  return {
    voice,
    pitch: spread(`${id}p`, r.pitch[0], r.pitch[1]),
    rate: spread(`${id}r`, r.rate[0], r.rate[1]),
  };
}

function speechUrl(req: SpeakRequest): string {
  const p = voiceProfile(req);
  const rate = Math.max(-50, Math.min(50, p.rate + (req.shout ? 6 : 0)));
  // Grito: um pouco mais agudo e rápido, como alguém exaltado.
  p.pitch = Math.max(-20, Math.min(20, p.pitch + (req.shout ? 3 : 0)));
  const g = geminiProfile(req);
  const params = new URLSearchParams({
    text: req.text,
    voice: p.voice,
    pitch: signed(p.pitch, 'Hz'),
    rate: signed(rate, '%'),
    gvoice: g.voice,
    prio: req.talk ? 'talk' : 'ambient',
  });
  return apiUrl(`/api/tts?${params.toString()}`);
}

/*
 * Gemini TTS: vozes pré-prontas. Cada NPC fica sempre
 * com a mesma voz (escolhida pelo id dentro do tipo de personagem).
 */
const GEMINI_MALE: Record<Archetype | 'creature', readonly string[]> = {
  elder: ['Gacrux', 'Rasalgethi', 'Iapetus'],
  young: ['Puck', 'Achird', 'Zubenelgenubi'],
  dwarf: ['Algieba', 'Alnilam', 'Sadaltager'],
  elf: ['Enceladus', 'Umbriel', 'Iapetus'],
  brute: ['Fenrir', 'Alnilam', 'Algenib'],
  noble: ['Charon', 'Schedar', 'Orus'],
  merchant: ['Puck', 'Achird', 'Sadaltager'],
  common: ['Charon', 'Orus', 'Iapetus', 'Umbriel', 'Achird', 'Schedar'],
  creature: ['Fenrir', 'Algenib', 'Gacrux'],
};
const GEMINI_FEMALE: Record<Archetype, readonly string[]> = {
  elder: ['Sulafat', 'Vindemiatrix'],
  young: ['Leda', 'Zephyr', 'Laomedeia'],
  dwarf: ['Kore', 'Erinome'],
  elf: ['Aoede', 'Despina', 'Achernar'],
  brute: ['Kore', 'Erinome'],
  noble: ['Pulcherrima', 'Callirrhoe', 'Vindemiatrix'],
  merchant: ['Laomedeia', 'Autonoe', 'Sadachbia'],
  common: ['Kore', 'Leda', 'Aoede', 'Autonoe', 'Callirrhoe', 'Despina'],
};
function geminiProfile(req: SpeakRequest): { voice: string } {
  const id = req.miniId;
  const concept = identityText(req);
  const archetype = archetypeOf(req);
  const feminine = isFeminine(concept);
  const creature = req.kind && req.kind !== 'human' ? req.kind : null;
  const voice = creature
    ? pick(`${id}g`, GEMINI_MALE.creature)
    : pick(`${id}g`, feminine ? GEMINI_FEMALE[archetype] : GEMINI_MALE[archetype]);
  return { voice };
}

class NpcTts {
  private enabled: boolean;
  private muted = false;
  private queue: QueueItem[] = [];
  private current: QueueItem | null = null;
  private volumeTimer: number | null = null;
  /** Onde está o NPC agora (para o volume cair com a distância, igual vida real). */
  private resolvePosition: ((miniId: string) => SoundPosition | null) | null = null;

  setPositionResolver(fn: ((miniId: string) => SoundPosition | null) | null) {
    this.resolvePosition = fn;
  }

  /** Volume da fala conforme a distância até o jogador e os controles de áudio (Geral × Vozes). */
  private volumeFor(item: QueueItem): number {
    if (this.muted) return 0;
    const mixer = getAudioSettings();
    const voiceScale = mixer.master * mixer.voices;
    if (voiceScale <= 0.001) return 0;
    const base = (item.shout ? 1 : 0.9) * voiceScale;
    const pos = this.resolvePosition?.(item.miniId) || null;
    if (!pos) return base;
    const g = audioSynth.distanceGain({ ...pos, y: (pos.y ?? 0) + 1.5 });
    return base * (item.shout ? Math.pow(g, 0.6) : g);
  }

  constructor() {
    let saved: string | null = null;
    try {
      saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    } catch {
      saved = null;
    }
    this.enabled = saved === null ? true : saved === '1';
    subscribeAudioSettings(() => {
      if (this.current?.audio) {
        this.current.audio.volume = Math.min(1, Math.max(0, this.volumeFor(this.current)));
      }
    });
  }

  get isSupported() {
    return typeof window !== 'undefined' && typeof Audio !== 'undefined';
  }

  get isEnabled() {
    return this.enabled && this.isSupported;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    } catch {
      /* sem localStorage: vale só nesta sessão */
    }
    if (!on) this.stop();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.stop();
  }

  stop() {
    for (const item of this.queue) item.audio?.removeAttribute('src');
    this.queue = [];
    if (this.current?.audio) {
      this.current.audio.pause();
      this.current.audio.removeAttribute('src');
    }
    this.current = null;
    if (this.volumeTimer !== null) {
      window.clearInterval(this.volumeTimer);
      this.volumeTimer = null;
    }
  }

  speak(req: SpeakRequest) {
    if (!this.isEnabled || this.muted) return;
    const text = cleanForSpeech(req.text);
    // "…", "...", "?!" etc.: nada para falar.
    if (!/\p{L}/u.test(text)) return;
    const item: QueueItem = { ...req, text, at: Date.now() };
    // Longe demais para ouvir: descarta já no cliente antes de chamar /api/tts no servidor.
    if (this.volumeFor(item) < 0.03) return;
    this.queue.push(item);
    // Fila curta: se muita gente fala ao mesmo tempo, as falas velhas saem antes de baixar áudio.
    while (this.queue.length > 3) {
      const dropped = this.queue.shift();
      dropped?.audio?.removeAttribute('src');
    }
    this.pump();
  }

  private pump() {
    if (this.current) return;
    let item = this.queue.shift();
    while (item && (Date.now() - item.at > MAX_WAIT_MS || this.volumeFor(item) < 0.03)) {
      item.audio?.removeAttribute('src');
      item = this.queue.shift();
    }
    if (!item) return;
    // Só cria o Audio e requisita /api/tts quando esta fala realmente vai tocar agora.
    if (!item.audio) {
      item.audio = new Audio();
      item.audio.preload = 'auto';
      item.audio.src = speechUrl(item);
    }
    this.current = item;
    let finished = false;
    const audio = item.audio!;
    const next = () => {
      if (finished) return;
      finished = true;
      if (this.volumeTimer !== null) {
        window.clearInterval(this.volumeTimer);
        this.volumeTimer = null;
      }
      if (this.current === item) this.current = null;
      this.pump();
    };
    const current = item;
    audio.volume = Math.min(1, Math.max(0, this.volumeFor(current)));
    // NPC e jogador se movem durante a fala: o volume acompanha.
    this.volumeTimer = window.setInterval(() => {
      audio.volume = Math.min(1, Math.max(0, this.volumeFor(current)));
    }, 150);
    audio.onended = next;
    // Serviço de voz falhou: esta fala fica só no texto.
    audio.onerror = next;
    audio.play().catch(() => {
      // Navegador bloqueou o som (ainda sem clique na página): segue a fila.
      next();
    });
  }
}

/** Tira o que não se fala: ações entre *asteriscos*, emojis, colchetes. */
function cleanForSpeech(raw: string): string {
  return String(raw || '')
    .replace(/\*[^*]{0,120}\*/g, ' ')
    .replace(/\[[^\]]{0,60}\]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export const npcTts = new NpcTts();
