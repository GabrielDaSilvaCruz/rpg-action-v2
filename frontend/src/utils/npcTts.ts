import { apiUrl } from './backendUrl';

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

/** Variação fixa por NPC dentro de [min, max]. */
function spread(seed: string, min: number, max: number): number {
  return Math.round(min + ((hash(seed) % 1000) / 999) * (max - min));
}

function signed(n: number, unit: string): string {
  return `${n >= 0 ? '+' : ''}${n}${unit}`;
}

/**
 * Voz neural, tom (Hz) e ritmo (%) de cada NPC. Só vozes nativas de pt-BR
 * (as "Multilingual" trocavam de idioma sozinhas) e ajustes pequenos: mexer
 * muito no tom deixa a voz artificial.
 */
function voiceProfile(req: SpeakRequest): { voice: string; pitch: number; rate: number } {
  const id = req.miniId;
  switch (req.kind) {
    case 'goblin':
      return { voice: 'pt-BR-AntonioNeural', pitch: spread(`${id}p`, 14, 20), rate: spread(`${id}r`, 8, 14) };
    case 'undead':
      return { voice: 'pt-BR-AntonioNeural', pitch: spread(`${id}p`, -16, -12), rate: spread(`${id}r`, -12, -8) };
    case 'monster':
      return { voice: 'pt-BR-AntonioNeural', pitch: spread(`${id}p`, -18, -14), rate: spread(`${id}r`, -8, -4) };
    default:
      break;
  }
  if (isFeminine(req.hint)) {
    return { voice: 'pt-BR-FranciscaNeural', pitch: spread(`${id}p`, -3, 3), rate: spread(`${id}r`, -3, 4) };
  }
  // Homens: voz do Antonio com variação leve por NPC (tom e ritmo).
  return { voice: 'pt-BR-AntonioNeural', pitch: spread(`${id}p`, -6, 2), rate: spread(`${id}r`, -5, 4) };
}

function speechUrl(req: SpeakRequest): string {
  const p = voiceProfile(req);
  const rate = Math.max(-50, Math.min(50, p.rate + (req.shout ? 5 : 0)));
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
    if (!item) return;
    this.current = item;
    let finished = false;
    const next = () => {
      if (finished) return;
      finished = true;
      if (this.current === item) this.current = null;
      this.pump();
    };
    const audio = item.audio!;
    audio.volume = item.shout ? 1 : 0.9;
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
