import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles, X } from 'lucide-react';
import type { NpcAttitude, NpcRelationship } from '../types/vtt';

const ATTITUDE_STYLE: Record<
  NpcAttitude,
  { label: string; dot: string; text: string; ring: string }
> = {
  devoto: {
    label: 'Devoto',
    dot: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]',
    text: 'text-emerald-200',
    ring: 'border-emerald-400/35 bg-emerald-950/35',
  },
  aliado: {
    label: 'Aliado',
    dot: 'bg-emerald-400',
    text: 'text-emerald-200',
    ring: 'border-emerald-400/30 bg-emerald-950/30',
  },
  amigavel: {
    label: 'Amigável',
    dot: 'bg-sky-400',
    text: 'text-sky-200',
    ring: 'border-sky-400/30 bg-sky-950/30',
  },
  indiferente: {
    label: 'Neutro',
    dot: 'bg-[#cbbda0]',
    text: 'text-[#d8ccb2]',
    ring: 'border-[#d9be83]/25 bg-white/[0.04]',
  },
  desconfiado: {
    label: 'Cauteloso',
    dot: 'bg-amber-400',
    text: 'text-amber-200',
    ring: 'border-amber-400/30 bg-amber-950/30',
  },
  hostil: {
    label: 'Hostil',
    dot: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.75)]',
    text: 'text-rose-200',
    ring: 'border-rose-400/35 bg-rose-950/35',
  },
};

const QUICK_PROMPTS: ReadonlyArray<{ label: string; message: string }> = [
  { label: 'Seguir', message: 'Me siga, por favor.' },
  { label: 'Entrar no grupo', message: 'Quer entrar no nosso grupo?' },
  { label: 'Pescar', message: 'Pode ir pescar para nós?' },
  { label: 'Minerar', message: 'Pode minerar ferro por aqui?' },
  { label: 'Descansar', message: 'Pode descansar um pouco.' },
];

// Reconhecimento de voz do navegador (Chrome/Edge). Tipos mínimos, porque o
// TypeScript não traz a definição da Web Speech API.
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function createRecognition(): SpeechRecognitionLike | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

const micSupported = () =>
  typeof window !== 'undefined' &&
  Boolean(
    (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
  );

interface NpcTalkBoxProps {
  npcName: string;
  /** Jogador tem conta logada no assistente de IA (fala gerada pelo provedor dele). */
  aiEnabled: boolean;
  /** Status atual de confiança/respeito/medo deste NPC com o personagem do jogador. */
  relationship?: NpcRelationship | null;
  /** Última resposta recebida deste NPC (ou '…' enquanto está pensando). */
  lastReply?: string | null;
  onSay: (text: string) => void;
  onClose: () => void;
}

/** Caixa cinematográfica de diálogo estilo Dragonwilds para falar com NPCs. */
export function NpcTalkBox({ npcName, aiEnabled, relationship, lastReply, onSay, onClose }: NpcTalkBoxProps) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [canUseMic] = useState(micSupported);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  const toggleMic = useCallback(() => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const rec = createRecognition();
    if (!rec) return;
    recognitionRef.current = rec;
    rec.lang = 'pt-BR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const r = event.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setText((finalText + interim).trim());
    };
    rec.onerror = (event) => {
      setMicError(
        event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Permita o microfone no navegador.'
          : event.error === 'no-speech'
          ? 'Não ouvi nada. Tente de novo.'
          : 'Microfone indisponível.'
      );
    };
    rec.onend = () => {
      setListening(false);
      const line = finalText.trim();
      if (line) {
        onSay(line.slice(0, 200));
        setText('');
      }
    };
    setMicError('');
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [listening, onSay]);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, [npcName]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const line = text.trim();
    if (!line) return;
    onSay(line.slice(0, 200));
    setText('');
  };

  const att: NpcAttitude = relationship?.attitude || 'indiferente';
  const trust = relationship?.trust ?? 0;
  const attitudeStyle = ATTITUDE_STYLE[att];
  const tip = relationship
    ? `Confiança ${trust >= 0 ? '+' : ''}${trust} · Respeito ${relationship.respect >= 0 ? '+' : ''}${relationship.respect} · Medo ${relationship.fear}${relationship.lastReason ? ` — ${relationship.lastReason}` : ''}`
    : 'Relação inicial com este personagem';
  const isThinking = lastReply === '…' || lastReply === '...';

  return (
    <form
      data-gp-modal="true"
      onSubmit={submit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
      style={{
        bottom: 'calc(var(--hud-dock-height, 54px) + 0.85rem)',
        maxHeight: 'calc(100dvh - var(--hud-dock-height, 54px) - 1.7rem)',
      }}
      className="dw-dialogue fixed overflow-y-auto overscroll-contain left-1/2 -translate-x-1/2 z-[62] w-[min(94vw,600px)] px-4 sm:px-6 pt-3.5 pb-3.5 transition-[bottom] duration-150"
    >
      {/* Ornamento dourado sutil no topo */}
      <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 flex items-center gap-2">
        <span className="h-px w-10 bg-gradient-to-r from-transparent to-[#e8d094]/80" />
        <span className="h-2 w-2 rotate-45 border border-[#f5e2b5]/80 bg-[#1c1812] shadow-[0_0_8px_rgba(245,226,181,0.55)]" />
        <span className="h-px w-10 bg-gradient-to-l from-transparent to-[#e8d094]/80" />
      </div>

      {/* Cabeçalho limpo: Nome em Cinzel + Relação discreta + Esc */}
      <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#d9be83]/20">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.12em] text-[#f6e6be] truncate">
              {npcName}
            </h3>
            <span
              title={tip}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wide shrink-0 ${attitudeStyle.ring} ${attitudeStyle.text}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${attitudeStyle.dot}`} />
              <span>{attitudeStyle.label}</span>
              <span className="font-mono-tabular opacity-75">
                {trust >= 0 ? `+${trust}` : trust}
              </span>
            </span>
          </div>
          {relationship?.lastReason && (
            <p className="mt-0.5 text-[11px] text-[#b4a78e] italic truncate" title={relationship.lastReason}>
              {relationship.lastReason}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Fechar diálogo (Esc)"
          className="flex items-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-[#b8ad97] hover:bg-white/[0.06] hover:text-[#f6e6be] transition-colors cursor-pointer shrink-0"
        >
          <span className="dw-kbd hidden sm:inline-flex">ESC</span>
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Fala do NPC (estilo legenda/diálogo de RPG, sem caixa pesada) */}
      {lastReply && (
        <div className="mt-3 mb-3 max-h-[30dvh] overflow-y-auto overscroll-contain break-words border-l-2 border-[#d9be83]/60 pl-3.5 py-0.5">
          {isThinking ? (
            <div className="inline-flex items-center gap-2 text-xs text-[#e8d4a2]/90">
              <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#f5dfab]" />
              <span className="italic tracking-wide animate-pulse">Ouvindo e formulando resposta…</span>
            </div>
          ) : (
            <p className="text-[13px] sm:text-sm leading-relaxed text-[#f5ecd8]">
              “{lastReply}”
            </p>
          )}
        </div>
      )}

      {/* Ações rápidas clicáveis (estilo jogo intuitivo) */}
      <div className="mt-2.5 mb-2.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q.label}
            type="button"
            onClick={() => onSay(q.message)}
            className="dw-chip shrink-0 whitespace-nowrap"
          >
            {q.label}
          </button>
        ))}
      </div>

      {/* Barra de resposta */}
      <div className="flex items-center gap-2 min-w-0">
        <input
          id="npc-talk-input"
          ref={inputRef}
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            listening
              ? 'Ouvindo sua voz… fale agora'
              : aiEnabled
              ? 'Escreva sua fala ou use o microfone…'
              : 'Escreva sua fala para o personagem…'
          }
          className="dw-input min-w-0 flex-1 px-3.5 py-2.5 text-sm placeholder:text-[#8f836d]"
        />
        {canUseMic && (
          <button
            type="button"
            onClick={toggleMic}
            title={listening ? 'Ouvindo… clique para parar' : 'Falar pelo microfone'}
            aria-label={listening ? 'Parar microfone' : 'Falar pelo microfone'}
            className={`shrink-0 grid h-10 w-10 place-items-center rounded border transition-all cursor-pointer ${
              listening
                ? 'border-rose-400/80 bg-rose-900/70 text-rose-100 animate-pulse shadow-[0_0_16px_rgba(244,63,94,0.4)]'
                : 'dw-btn'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
        <button
          type="submit"
          disabled={!text.trim()}
          className="dw-btn-primary shrink-0 flex items-center gap-1.5 h-10 px-4 text-xs disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
          <span>Falar</span>
        </button>
      </div>
      {micError && <div className="mt-1.5 text-[11px] text-rose-300">{micError}</div>}
    </form>
  );
}
