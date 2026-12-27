import { createHash } from 'crypto';

/*
 * RAG por personagem: em vez de mandar toda a história/contexto, o mapa e as
 * lembranças do NPC em cada fala (prompt enorme = resposta lenta e confusa no
 * modelo pequeno), quebra esses textos em trechos, gera embeddings com o
 * Ollama local (nomic-embed-text, na CPU para não tirar o modelo de conversa
 * da GPU) e manda só os trechos mais ligados ao que acabou de ser dito.
 *
 * Os vetores ficam em memória, indexados pelo hash do trecho: texto que não
 * mudou não é recalculado. Qualquer falha devolve null e quem chama usa o
 * texto original resumido.
 */

export interface RagSource {
  /** Rótulo curto que vai junto do trecho (ex.: "história", "mapa"). */
  label: string;
  text: string;
}

const CHUNK_TARGET = 160;
const CACHE_MAX = 6000;
const EMBED_TIMEOUT_MS = 6000;

const norm = (v: number[]) => {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
};

const dot = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += a[i] * b[i];
  return s;
};

/** Quebra em trechos de ~160 caracteres respeitando parágrafos e frases. */
export function chunkText(text: string): string[] {
  const clean = String(text || '').replace(/\r/g, '').trim();
  if (!clean) return [];
  const sentences = clean
    .split(/\n+/)
    .flatMap((p) => p.split(/(?<=[.!?…])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && cur.length + s.length + 1 > CHUNK_TARGET) {
      chunks.push(cur);
      cur = '';
    }
    cur = cur ? `${cur} ${s}` : s;
    // Frase gigante sozinha: corta em pedaços.
    while (cur.length > CHUNK_TARGET * 1.6) {
      chunks.push(cur.slice(0, CHUNK_TARGET));
      cur = cur.slice(CHUNK_TARGET).trim();
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

export class NpcRag {
  private vectors = new Map<string, number[]>();
  private disabledUntil = 0;

  private config() {
    if (process.env.OLLAMA_ENABLED === 'false' || process.env.NPC_RAG === 'false') return null;
    const root = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/v1$/i, '');
    const model = (process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text').trim();
    return { root, model };
  }

  private key(kind: 'doc' | 'query', text: string) {
    return createHash('sha1').update(`${kind}|${text}`).digest('hex');
  }

  private async embed(texts: string[], kind: 'doc' | 'query'): Promise<number[][]> {
    const cfg = this.config();
    if (!cfg) throw new Error('RAG desligado');
    // nomic-embed-text espera estes prefixos para separar documento de pergunta.
    const prefix = kind === 'doc' ? 'search_document: ' : 'search_query: ';
    const res = await fetch(`${cfg.root}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        input: texts.map((t) => prefix + t),
        keep_alive: '30m',
        // CPU com 8 threads: mantem a GPU livre para o modelo de conversa e responde rapido.
        options: { num_gpu: 0, num_thread: Number(process.env.OLLAMA_NUM_THREAD) || 8 },
      }),
      signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`embed HTTP ${res.status}`);
    const data = (await res.json()) as { embeddings?: number[][] };
    if (!data.embeddings || data.embeddings.length !== texts.length) throw new Error('embed sem vetores');
    return data.embeddings.map(norm);
  }

  private async vectorsFor(texts: string[], kind: 'doc' | 'query'): Promise<number[][]> {
    const keys = texts.map((t) => this.key(kind, t));
    const missing = texts.filter((_, i) => !this.vectors.has(keys[i]));
    if (missing.length) {
      const fresh = await this.embed(missing, kind);
      missing.forEach((t, i) => this.vectors.set(this.key(kind, t), fresh[i]));
      // Limite simples: descarta os mais antigos.
      while (this.vectors.size > CACHE_MAX) {
        const oldest = this.vectors.keys().next().value as string;
        this.vectors.delete(oldest);
      }
    }
    return keys.map((k) => this.vectors.get(k)!);
  }

  /**
   * Devolve os trechos mais relevantes para `query` (até `maxChars`), na ordem
   * em que aparecem nas fontes, ou null se o RAG não estiver disponível.
   */
  async retrieve(sources: RagSource[], query: string, opts: { k?: number; maxChars?: number } = {}): Promise<string | null> {
    if (Date.now() < this.disabledUntil) return null;
    const k = opts.k ?? 4;
    const maxChars = opts.maxChars ?? 900;
    const chunks = sources.flatMap((src) => chunkText(src.text).map((text) => ({ label: src.label, text })));
    if (!chunks.length) return '';
    const total = chunks.reduce((n, c) => n + c.text.length, 0);
    // Já é curto: manda tudo, sem gastar tempo com busca.
    if (total <= maxChars) return chunks.map((c) => `- (${c.label}) ${c.text}`).join('\n');
    try {
      const [qv] = await this.vectorsFor([query.slice(0, 500)], 'query');
      const dv = await this.vectorsFor(chunks.map((c) => c.text), 'doc');
      const ranked = chunks
        .map((c, i) => ({ ...c, i, score: dot(qv, dv[i]) }))
        .sort((a, b) => b.score - a.score);
      const picked: typeof ranked = [];
      let used = 0;
      for (const c of ranked) {
        if (picked.length >= k) break;
        if (used + c.text.length > maxChars && picked.length > 0) continue;
        picked.push(c);
        used += c.text.length;
      }
      picked.sort((a, b) => a.i - b.i);
      return picked.map((c) => `- (${c.label}) ${c.text}`).join('\n');
    } catch (err) {
      // Ollama/modelo de embedding fora: pausa 60 s e segue sem RAG.
      this.disabledUntil = Date.now() + 60_000;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[RAG] indisponível, usando contexto resumido: ${msg.slice(0, 120)}`);
      return null;
    }
  }
}
