import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { NpcAttitude, NpcRelationship } from '../types/vtt';

const ATTITUDE_BADGE: Record<
  NpcAttitude,
  { label: string; cls: string }
> = {
  devoto: { label: 'Devoto', cls: 'border-emerald-400/60 bg-emerald-950/80 text-emerald-200' },
  aliado: { label: 'Aliado', cls: 'border-emerald-500/50 bg-emerald-950/70 text-emerald-300' },
  amigavel: { label: 'Amigável', cls: 'border-sky-400/50 bg-sky-950/70 text-sky-200' },
  indiferente: { label: 'Indiferente', cls: 'border-stone-500/50 bg-stone-900/75 text-stone-300' },
  desconfiado: { label: 'Desconfiado', cls: 'border-amber-500/50 bg-amber-950/75 text-amber-200' },
  hostil: { label: 'Hostil', cls: 'border-rose-500/60 bg-rose-950/80 text-rose-200' },
};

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
  Boolean((window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
    (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);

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

/** Caixa para o jogador falar com o NPC que ele clicou no modo interagir. */
export function NpcTalkBox({ npcName, aiEnabled, relationship, lastReply, onSay, onClose }: NpcTalkBoxProps) {
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [canUseMic] = useState(micSupported);

  // Para o microfone ao fechar a caixa.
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
      // Terminou de falar: já manda para o NPC.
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
    inputRef.current?.focus();
  }, [npcName]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const line = text.trim();
    if (!line) return;
    onSay(line.slice(0, 200));
    setText('');
  };

  return (
    <form
      data-gp-modal="true"
      onSubmit={submit}
      onKeyDown={(e) => {
        // Nao deixa as teclas da caixa moverem o personagem nem abrirem atalhos.
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
      className="rafael-dialogue absolute bottom-20 sm:bottom-24 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,520px)] px-3.5 sm:px-5 py-3 sm:py-4 backdrop-blur"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-[#aa8d55]/35 pb-2 text-xs text-[#c5b99c]">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="tracking-[0.06em] truncate min-w-0">
            <span className="mr-1.5 text-[#d1ad69]">✧</span>
            Diálogo com <strong className="font-display text-sm font-medium text-[#f0d58c]">{npcName}</strong>
          </span>
          {(() => {
            const att: NpcAttitude = relationship?.attitude || 'indiferente';
            const trust = relationship?.trust ?? 0;
            const badge = ATTITUDE_BADGE[att];
            const tip = relationship
              ? `Confiança ${trust >= 0 ? '+' : ''}${trust} · Respeito ${relationship.respect >= 0 ? '+' : ''}${relationship.respect} · Medo ${relationship.fear}${relationship.lastReason ? ` — ${relationship.lastReason}` : ''}`
              : 'Status inicial com este personagem (muda conforme suas falas e ações)';
            return (
              <span
                title={tip}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide shrink-0 ${badge.cls}`}
              >
                <span>{badge.label}</span>
                <span className="opacity-80 font-mono">
                  {trust >= 0 ? `+${trust}` : trust}
                </span>
              </span>
            );
          })()}
        </div>
        <button type="button" onClick={onClose} className="px-1.5 text-[#b6ab93] hover:text-[#f0cf82] shrink-0" title="Fechar (Esc)">
          ✕
        </button>
      </div>
      {relationship?.lastReason && (
        <div className="mb-2 text-[11px] text-[#b8aa8c] italic truncate" title={relationship.lastReason}>
          {relationship.lastReason}
        </div>
      )}
      {lastReply && (
        <div className="mb-2.5 rounded-lg border border-amber-500/30 bg-[#0d1017]/90 px-3 py-2 text-xs leading-relaxed text-[#f3e7c8]">
          {lastReply === '…' || lastReply === '...' ? (
            <span className="inline-flex items-center gap-1.5 text-amber-300/90 italic animate-pulse">
              <span>Pensando na resposta…</span>
            </span>
          ) : (
            <span>“{lastReply}”</span>
          )}
        </div>
      )}
      <div className="flex gap-2 min-w-0">
        <input
          id="npc-talk-input"
          ref={inputRef}
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            listening
              ? 'Ouvindo… fale com o personagem'
              : aiEnabled
              ? 'Diga algo... (Enter) ou use o 🎤'
              : 'Diga algo... (Enter)'
          }
          className="rafael-input min-w-0 flex-1 px-3 py-2 text-sm placeholder:text-[#92794e]"
        />
        {canUseMic && (
          <button
            type="button"
            onClick={toggleMic}
            title={listening ? 'Ouvindo... clique para parar' : 'Falar pelo microfone'}
            aria-label={listening ? 'Parar microfone' : 'Falar pelo microfone'}
            className={`shrink-0 rounded-[3px] px-3 py-2 text-sm font-semibold ${
              listening
                ? 'bg-red-700 text-white animate-pulse border border-red-400'
                : 'rafael-btn'
            }`}
          >
            🎤
          </button>
        )}
        <button
          type="submit"
          className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-semibold text-amber-50 hover:bg-amber-600 disabled:opacity-50"
          disabled={!text.trim()}
        >
          Falar
        </button>
      </div>
      {micError && <div className="mt-1 px-1 text-[10px] text-rose-300">{micError}</div>}
      <div className="mt-1 px-1 text-[10px] text-amber-200/55">
        Fale naturalmente. Exemplos: pedir para pescar, minerar, descansar, seguir, entrar no grupo ou ir embora.
      </div>
    </form>
  );
}
