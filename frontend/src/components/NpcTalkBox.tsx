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
      onSubmit={submit}
      onKeyDown={(e) => {
        // Nao deixa as teclas da caixa moverem o personagem nem abrirem atalhos.
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
      className="absolute bottom-24 left-1/2 -translate-x-1/2 z-40 w-[min(92vw,440px)] rounded-xl border border-amber-700/60 bg-[#1b1510]/95 p-2 shadow-2xl backdrop-blur"
    >
      <div className="mb-1 flex items-center justify-between px-1 text-xs text-amber-200/80">
        <span>
          Falar com <strong className="text-amber-100">{npcName}</strong>
        </span>
        <button type="button" onClick={onClose} className="px-1 text-amber-200/70 hover:text-amber-100" title="Fechar (Esc)">
          ✕
        </button>
      </div>
      <div className="flex gap-2">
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
              : 'Diga algo... (entre na conta da IA para respostas criativas)'
          }
          className="flex-1 rounded-lg border border-amber-900/60 bg-black/40 px-3 py-1.5 text-sm text-amber-50 placeholder:text-amber-200/40 outline-none focus:border-amber-500"
        />
        {canUseMic && (
          <button
            type="button"
            onClick={toggleMic}
            title={listening ? 'Ouvindo... clique para parar' : 'Falar pelo microfone'}
            aria-label={listening ? 'Parar microfone' : 'Falar pelo microfone'}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
              listening
                ? 'bg-red-600 text-white animate-pulse'
                : 'bg-amber-900/70 text-amber-100 hover:bg-amber-800'
            }`}
          >
            🎤
          </button>
        )}
        <button
          type="submit"
          className="rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-semibold text-amber-50 hover:bg-amber-600 disabled:opacity-50"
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
