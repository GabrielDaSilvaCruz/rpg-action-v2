import { FormEvent, useEffect, useRef, useState } from 'react';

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
          placeholder={aiEnabled ? 'Diga algo... (Enter)' : 'Diga algo... (entre na conta da IA para respostas criativas)'}
          className="flex-1 rounded-lg border border-amber-900/60 bg-black/40 px-3 py-1.5 text-sm text-amber-50 placeholder:text-amber-200/40 outline-none focus:border-amber-500"
        />
        <button
          type="submit"
          className="rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-semibold text-amber-50 hover:bg-amber-600 disabled:opacity-50"
          disabled={!text.trim()}
        >
          Falar
        </button>
      </div>
      <div className="mt-1 px-1 text-[10px] text-amber-200/55">
        Fale naturalmente. Exemplos: pedir para seguir, descansar, entrar no grupo ou ir embora.
      </div>
    </form>
  );
}
