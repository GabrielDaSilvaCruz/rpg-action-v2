/*
 * Voz dos NPCs via Gemini TTS (modelo padrão: gemini-3.8-flash-tts).
 *
 * A API devolve PCM 16-bit mono 24 kHz em base64; aqui embrulhamos em WAV
 * para o <audio> do navegador tocar direto.
 *
 * Economia de cota (o plano grátis dá só ~3 falas/min e ~10-15/dia):
 *  - cache em disco (uploads/tts-cache): fala já gerada nunca é paga de novo,
 *    nem depois de reiniciar o servidor;
 *  - disjuntor: ao receber 429/erro de cota, para de chamar o Gemini até a
 *    cota voltar (o chamador usa a voz reserva do Edge nesse meio-tempo);
 *  - limite diário local opcional (GEMINI_TTS_DAILY_LIMIT).
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export const GEMINI_TTS_DEFAULT_MODEL = 'gemini-3.8-flash-tts';

/** Vozes pré-prontas do Gemini aceitas pelo endpoint /api/tts. */
export const GEMINI_MALE_VOICES = [
  'Charon', 'Fenrir', 'Orus', 'Puck', 'Iapetus', 'Algenib', 'Gacrux', 'Enceladus',
  'Umbriel', 'Algieba', 'Rasalgethi', 'Schedar', 'Achird', 'Zubenelgenubi', 'Sadaltager', 'Alnilam',
] as const;
export const GEMINI_FEMALE_VOICES = [
  'Kore', 'Aoede', 'Leda', 'Zephyr', 'Despina', 'Erinome', 'Laomedeia', 'Achernar',
  'Pulcherrima', 'Vindemiatrix', 'Sadachbia', 'Sulafat', 'Autonoe', 'Callirrhoe',
] as const;
const ALLOWED = new Set<string>([...GEMINI_MALE_VOICES, ...GEMINI_FEMALE_VOICES]);

/** Vozes antigas do Edge -> voz Gemini equivalente (compatibilidade). */
const EDGE_TO_GEMINI: Record<string, string> = {
  'pt-BR-AntonioNeural': 'Charon',
  'pt-PT-DuarteNeural': 'Orus',
  'pt-BR-FranciscaNeural': 'Kore',
  'pt-BR-ThalitaMultilingualNeural': 'Aoede',
  'pt-PT-RaquelNeural': 'Leda',
};

export interface GeminiTtsRequest {
  text: string;
  /** Voz Gemini (Kore, Charon...) ou voz Edge antiga (mapeada). */
  voice?: string;
  /** Legado do cliente; não é enviado ao Google para nunca virar áudio. */
  style?: string;
}

export function resolveGeminiVoice(voice?: string): string {
  const v = String(voice || '').trim();
  if (ALLOWED.has(v)) return v;
  return EDGE_TO_GEMINI[v] || 'Charon';
}

function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bits = 16): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bits) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE((channels * bits) / 8, 32);
  header.writeUInt16LE(bits, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const CACHE_MAX = 300;
const cache = new Map<string, Buffer>();

function cacheDir(): string {
  return path.resolve(process.env.GEMINI_TTS_CACHE_DIR || path.join(process.cwd(), 'uploads', 'tts-cache'));
}

function diskPath(key: string): string {
  return path.join(cacheDir(), `${crypto.createHash('sha1').update(key).digest('hex')}.wav`);
}

function remember(key: string, wav: Buffer) {
  cache.set(key, wav);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/* ---------------- Disjuntor de cota ---------------- */
let blockedUntil = 0;
let blockReason = '';
let dayKey = '';
let dayCount = 0;

function todayKey(): string {
  // A cota diária do Google vira à meia-noite do Pacífico.
  return new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10);
}

function msUntilPacificMidnight(): number {
  const shifted = Date.now() - 8 * 3600_000;
  const nextDay = Math.floor(shifted / 86_400_000 + 1) * 86_400_000;
  return nextDay - shifted + 60_000;
}

function block(ms: number, reason: string) {
  blockedUntil = Math.max(blockedUntil, Date.now() + ms);
  blockReason = reason;
  console.warn(`[TTS] Gemini pausado por ${Math.round(ms / 60000)} min: ${reason}`);
}

/** Status para logs/diagnóstico. */
export function geminiTtsStatus() {
  return {
    configured: isGeminiTtsConfigured(),
    blocked: Date.now() < blockedUntil,
    blockedUntil: blockedUntil ? new Date(blockedUntil).toISOString() : null,
    blockReason,
    usedToday: dayKey === todayKey() ? dayCount : 0,
    dailyLimit: Number(process.env.GEMINI_TTS_DAILY_LIMIT) || 0,
  };
}

/** Pode gastar cota agora? (sem chave, pausado por 429 ou limite diário local) */
export function canCallGeminiTts(): boolean {
  if (!isGeminiTtsConfigured()) return false;
  if (Date.now() < blockedUntil) return false;
  const limit = Number(process.env.GEMINI_TTS_DAILY_LIMIT) || 0;
  if (dayKey !== todayKey()) {
    dayKey = todayKey();
    dayCount = 0;
  }
  return !(limit > 0 && dayCount >= limit);
}

function parseRetryMs(body: string): number | null {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return m ? Math.ceil(Number(m[1]) * 1000) + 1000 : null;
}

export class GeminiTtsUnavailable extends Error {}

export function isGeminiTtsConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

function cacheKey(req: GeminiTtsRequest) {
  const model = (process.env.GEMINI_TTS_MODEL || GEMINI_TTS_DEFAULT_MODEL).trim().replace(/^models\//i, '');
  const voice = resolveGeminiVoice(req.voice);
  const text = String(req.text || '').trim().slice(0, 400);
  // Versão nova impede reutilizar áudios antigos que podiam conter instruções.
  return { model, voice, text, key: `exact-text-v3|${model}|${voice}|${text}` };
}

/** Fala já gerada antes (memória ou disco)? Não gasta cota. */
export function getCachedGeminiTts(req: GeminiTtsRequest): Buffer | null {
  const { key } = cacheKey(req);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  try {
    const wav = fs.readFileSync(diskPath(key));
    remember(key, wav);
    return wav;
  } catch {
    return null;
  }
}

/**
 * Gera a fala em WAV (cache primeiro). Lança GeminiTtsUnavailable se não
 * puder gastar cota agora, ou Error se a API falhar.
 */
export async function synthesizeGeminiTts(req: GeminiTtsRequest): Promise<{ wav: Buffer; voice: string; cached: boolean }> {
  const { model, voice, text, key } = cacheKey(req);
  const cached = getCachedGeminiTts(req);
  if (cached) return { wav: cached, voice, cached: true };
  if (!canCallGeminiTts()) throw new GeminiTtsUnavailable('Gemini TTS sem cota agora');
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  dayCount += 1;
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        // Texto cru: nenhuma direção, ficha, nome ou prompt pode ser narrado.
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
      signal: AbortSignal.timeout(25000),
    }
  );
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    if (response.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(body)) {
      const perDay = /per\s*day|PerDay|daily/i.test(body);
      block(perDay ? msUntilPacificMidnight() : parseRetryMs(body) ?? 10 * 60_000, perDay ? 'cota diária esgotada' : 'limite por minuto (429)');
    } else if (response.status === 401 || response.status === 403) {
      block(60 * 60_000, `chave recusada (HTTP ${response.status})`);
    } else if (response.status === 404) {
      block(60 * 60_000, `modelo ${model} não encontrado`);
    } else if (response.status >= 500) {
      block(60_000, `erro do servidor do Google (HTTP ${response.status})`);
    }
    throw new Error(`Gemini TTS HTTP ${response.status}: ${body.slice(0, 300)}`);
  }
  const data: any = await response.json();
  const part = data?.candidates?.[0]?.content?.parts?.find((p: any) => p?.inlineData?.data);
  const b64: string | undefined = part?.inlineData?.data;
  if (!b64) throw new Error('Gemini TTS não retornou áudio');
  const mime: string = part.inlineData.mimeType || '';
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
  const raw = Buffer.from(b64, 'base64');
  const wav = raw.subarray(0, 4).toString() === 'RIFF' ? raw : pcmToWav(raw, rate);

  remember(key, wav);
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    fs.writeFileSync(diskPath(key), wav);
  } catch (err: any) {
    console.warn('[TTS] Não consegui salvar a fala no cache em disco:', err?.message || err);
  }
  return { wav, voice, cached: false };
}
