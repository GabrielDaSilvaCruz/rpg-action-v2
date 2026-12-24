/*
 * Prompt de interação estilo Skyrim: aparece abaixo do centro da tela só
 * quando há algo por perto, com o nome do alvo e "[Enter] Ação".
 */

interface InteractPromptProps {
  /** Nome do alvo (NPC, cama, destino da porta). */
  target: string;
  /** Verbo da ação: Falar, Deitar, Levantar, Entrar... */
  action: string;
  /** Tecla ou botão principal exibido (padrão: Enter; no controle: A / ✕). */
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
      className="pointer-events-none fixed left-1/2 top-[58%] z-[60] -translate-x-1/2 select-none text-center"
      style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.7)' }}
    >
      {target && (
        <div className="mb-1.5 max-w-[60vw] truncate font-display text-base font-medium tracking-[0.06em] text-[#e8d7ad]">
          <span className="mr-1.5 text-[#d1ad69]">✧</span>
          {target}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-[#e8ddc2]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onActivate}
            tabIndex={-1}
            className={`${onActivate ? 'pointer-events-auto cursor-pointer' : ''} rounded-[3px] border border-[#c4a363]/80 bg-[#171a19]/90 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#f0d58c] shadow`}
          >
            {primaryKey}
          </button>
          <span className="font-medium uppercase tracking-[0.18em] text-[#f0d58c]">{action}</span>
        </div>
        {secondaryKey && secondaryAction && (
          <div className="flex items-center gap-2 text-[#f0cf82]">
            <button
              type="button"
              onClick={onSecondaryActivate}
              tabIndex={-1}
              className={`${onSecondaryActivate ? 'pointer-events-auto cursor-pointer' : ''} rounded-[3px] border border-[#d1ad69]/85 bg-[#27221b]/90 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#f0cf82] shadow`}
            >
              {secondaryKey}
            </button>
            <span className="font-medium uppercase tracking-[0.18em]">{secondaryAction}</span>
          </div>
        )}
      </div>
    </div>
  );
}
