import { apiUrl } from './backendUrl';
import { audioSynth, SoundPosition } from '../engine/audioSynth';

/*
 * Voz dos NPCs: lê em voz alta a fala do balão.
 *
 * Usa as vozes neurais do servidor (/api/tts -> container `tts`, vozes do
 * Edge: Antonio para homens, Francisca para mulheres). Cada NPC fica
 * sempre com a mesma voz, tom e ritmo (escolhidos pelo id), para dar para
 * reconhecer quem fala. Se o serviço de voz falhar, a fala fica só no texto
 * (não usa a voz robótica do navegador).
 */

export type NpcVoiceKind = 'goblin' | 'undead' | 'monster' | 'human';

interface SpeakRequest {
  miniId: string;
  /** Nome + raça/classe da ficha: usado para saber se é personagem feminina. */
  hint?: string;
  text: string;
  kind?: NpcVoiceKind;
  shout?: boolean;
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

/** Tipo de personagem deduzido do nome/raça/classe: muda voz e ritmo. */
type Archetype = 'elder' | 'young' | 'dwarf' | 'elf' | 'brute' | 'noble' | 'merchant' | 'common';

const ARCHETYPES: Array<[Archetype, RegExp]> = [
  ['elder', /(velh|anci[aã]|s[aá]bi|avô|avó|eremita|abade|elder|old|ancient|sage|arquimago)/i],
  ['young', /(jovem|crian[cç]a|menin|garot|aprendiz|escudeir|pajem|child|kid|boy|girl|young)/i],
  ['dwarf', /(an[aã]o|an[aã]|dwarf|ferreir|mineir|smith)/i],
  ['elf', /(elf|elfa|elfo|fada|fae|druid|sylv)/i],
  ['brute', /(orc|ogr|troll|gigante|b[aá]rbar|brut|mercen[aá]ri|guarda|soldad|capit|guard|soldier|giant|barbarian)/i],
  ['noble', /(rei|rainha|pr[ií]ncip|princesa|nobre|lord|lady|duque|duquesa|conde|bar[aã]o|imperad|sacerdot|cl[eé]rig|king|queen|noble|priest)/i],
  ['merchant', /(mercad|comerci|vendedo|taverneir|estalajad|bardo|barda|merchant|innkeep|bard|trader)/i],
];

function archetypeOf(hint?: string): Archetype {
  const text = hint || '';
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
  const feminine = isFeminine(req.hint);
  const archetype = archetypeOf(req.hint);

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
  const params = new URLSearchParams({
    text: req.text,
    voice: p.voice,
    pitch: signed(p.pitch, 'Hz'),
    rate: signed(rate, '%'),
  });
  return apiUrl(`/api/tts?${params.toString()}`);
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

  /** Volume da fala conforme a distância até o jogador (gritos vão mais longe). */
  private volumeFor(item: QueueItem): number {
    const base = item.shout ? 1 : 0.9;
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
    // Já começa a baixar o áudio enquanto a fala anterior toca.
    item.audio = new Audio();
    item.audio.preload = 'auto';
    item.audio.src = speechUrl(item);
    this.queue.push(item);
    // Fila curta: se muita gente fala ao mesmo tempo, as falas velhas saem.
    while (this.queue.length > 3) {
      const dropped = this.queue.shift();
      dropped?.audio?.removeAttribute('src');
    }
    this.pump();
  }

  private pump() {
    if (this.current) return;
    let item = this.queue.shift();
    while (item && Date.now() - item.at > MAX_WAIT_MS) {
      item.audio?.removeAttribute('src');
      item = this.queue.shift();
    }
    // Longe demais para ouvir: pula a fala (o balão continua na tela).
    while (item && this.volumeFor(item) < 0.03) {
      item.audio?.removeAttribute('src');
      item = this.queue.shift();
    }
    if (!item) return;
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
