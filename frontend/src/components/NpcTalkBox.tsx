import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';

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
  onSay: (text: string) => void;
  onClose: () => void;
}

/** Caixa para o jogador falar com o NPC que ele clicou no modo interagir. */
export function NpcTalkBox({ npcName, aiEnabled, onSay, onClose }: NpcTalkBoxProps) {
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
        <span className="tracking-[0.06em] truncate min-w-0">
          <span className="mr-1.5 text-[#d1ad69]">✧</span>
          Diálogo com <strong className="font-display text-sm font-medium text-[#f0d58c]">{npcName}</strong>
        </span>
        <button type="button" onClick={onClose} className="px-1.5 text-[#b6ab93] hover:text-[#f0cf82] shrink-0" title="Fechar (Esc)">
          ✕
        </button>
      </div>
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
        Fale naturalmente. Exemplos: pedir para seguir, descansar, entrar no grupo ou ir embora.
      </div>
    </form>
  );
}
