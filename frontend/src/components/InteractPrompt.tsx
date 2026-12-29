interface InteractPromptProps {
  /** Nome do alvo (NPC, cama, destino da porta). */
  target: string;
  /** Verbo da ação: Falar, Deitar, Levantar, Entrar... */
  action: string;
  /** Tecla ou botão principal exibido (padrão: Enter; no controle: X / □). */
  primaryKey?: string;
  /** Clique na tecla faz a mesma ação do Enter (opcional). */
  onActivate?: () => void;
  /** Ação secundária opcional (ex.: [G] Beber enquanto sentado). */
  secondaryKey?: string;
  secondaryAction?: string;
  onSecondaryActivate?: () => void;
}

export function InteractPrompt({
  target,
  action,
  primaryKey = 'Enter',
  onActivate,
  secondaryKey,
  secondaryAction,
  onSecondaryActivate,
}: InteractPromptProps) {
  return (
    <div
      data-interaction
      className="game-action-slot pointer-events-none fixed z-[60] flex flex-wrap items-center justify-center gap-1.5 select-none"
    >
      <button
        type="button"
        onClick={onActivate}
        tabIndex={-1}
        className="game-action-button"
      >
        <kbd>{primaryKey}</kbd>
        <span className="min-w-0 text-left">
          <span className="block text-sm font-semibold leading-tight">{action}</span>
          {target && <span className="block truncate text-xs text-stone-300">{target}</span>}
        </span>
      </button>
      {secondaryKey && secondaryAction && (
        <button
          type="button"
          onClick={onSecondaryActivate}
          tabIndex={-1}
          className="game-action-button"
        >
          <kbd>{secondaryKey}</kbd>
          <span className="text-sm font-semibold">{secondaryAction}</span>
        </button>
      )}
    </div>
  );
}
