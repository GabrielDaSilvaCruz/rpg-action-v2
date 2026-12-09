/*
 * Prompt de interação estilo Skyrim: aparece abaixo do centro da tela só
 * quando há algo por perto, com o nome do alvo e "[Enter] Ação".
 */

interface InteractPromptProps {
  /** Nome do alvo (NPC, cama, destino da porta). */
  target: string;
  /** Verbo da ação: Falar, Deitar, Levantar, Entrar... */
  action: string;
  /** Clique na tecla faz a mesma ação do Enter (opcional). */
  onActivate?: () => void;
}

export function InteractPrompt({ target, action, onActivate }: InteractPromptProps) {
  return (
    <div
      className="pointer-events-none fixed left-1/2 top-[58%] z-[60] -translate-x-1/2 select-none text-center"
      style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.7)' }}
    >
      {target && (
        <div className="mb-1 max-w-[60vw] truncate text-base font-semibold tracking-wide text-stone-100">
          {target}
        </div>
      )}
      <div className="flex items-center justify-center gap-2 text-sm text-stone-200">
        <button
          type="button"
          onClick={onActivate}
          tabIndex={-1}
          className={`${onActivate ? 'pointer-events-auto cursor-pointer' : ''} rounded border border-stone-300/80 bg-black/40 px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase text-stone-100 shadow`}
        >
          Enter
        </button>
        <span className="font-medium uppercase tracking-[0.18em]">{action}</span>
      </div>
    </div>
  );
}
