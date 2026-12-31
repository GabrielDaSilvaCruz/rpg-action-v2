import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { MiniatureData } from '../types/vtt';
import { getSkillStatuses, getTotalSkillLevel, type SkillLevelUpEvent } from '../utils/skills';

interface SkillsModalProps {
  actor: MiniatureData;
  onClose: () => void;
}

export const SkillsModal: React.FC<SkillsModalProps> = ({ actor, onClose }) => {
  const skills = useMemo(() => getSkillStatuses(actor.adventureProgress), [actor.adventureProgress]);
  const totalLevel = useMemo(
    () => getTotalSkillLevel(actor.adventureProgress),
    [actor.adventureProgress]
  );

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const modalNode = (
    <div
      className="dw-backdrop pointer-events-auto fixed inset-0 z-[260] flex items-center justify-center p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Habilidades do personagem"
    >
      <div
        className="dw-modal w-full max-w-2xl max-h-[88dvh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dw-modal-header flex items-center justify-between gap-3 px-5 py-3.5">
          <div>
            <h2 className="font-display text-sm font-bold uppercase tracking-[0.12em] text-[#f6e6be]">
              Habilidades & Maestria — {actor.name}
            </h2>
            <p className="text-[11px] text-[#b8ad97] mt-0.5">
              Nível Total <strong className="text-[#f5e2b5] font-mono-tabular">{totalLevel}</strong> · Evolua praticando ações no mundo
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
            aria-label="Fechar habilidades"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {skills.map((sk) => (
            <div
              key={sk.key}
              className="rounded-xl border border-[#d9be83]/25 bg-[#12100d]/90 p-3.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg leading-none" aria-hidden="true">
                    {sk.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-xs font-bold uppercase tracking-[0.06em] text-[#f6e6be] truncate">
                      {sk.name}
                    </div>
                    <div className="text-[10px] text-[#b8ad97]">{sk.rankTitle}</div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className="inline-block rounded-md border px-2 py-0.5 font-mono-tabular text-xs font-bold"
                    style={{
                      borderColor: `${sk.accent}66`,
                      backgroundColor: `${sk.accent}1a`,
                      color: sk.accent,
                    }}
                  >
                    Nv. {sk.level}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-black/70 ring-1 ring-[#d9be83]/20">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.round(sk.progressRatio * 100)}%`,
                      background: `linear-gradient(90deg, ${sk.accent}aa, ${sk.accent})`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono-tabular text-[10px] text-stone-400">
                  <span>{sk.xp} XP</span>
                  <span>Próximo: {sk.nextLevelXp} XP</span>
                </div>
              </div>

              <p className="text-[11px] leading-snug text-[#c7bda6]">{sk.perkText}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export const LevelUpBanner: React.FC<{ event: SkillLevelUpEvent }> = ({ event }) => (
  <div
    className="dw-top-toast pointer-events-none fixed left-1/2 z-[85] -translate-x-1/2 flex flex-col items-center gap-1 rounded-xl border border-[#f5e2b5]/70 bg-[#14110c]/95 px-6 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.78)] backdrop-blur-md animate-fade-in"
    role="status"
    aria-live="polite"
  >
    <span className="font-display text-[10px] uppercase tracking-[0.26em] text-[#d9be83]">
      Nível Aumentado
    </span>
    <div className="flex items-center gap-2">
      <span className="text-xl leading-none">{event.icon}</span>
      <span className="font-display text-base font-bold uppercase tracking-[0.08em] text-[#fff6dc]">
        {event.name} · Nv. {event.newLevel}
      </span>
    </div>
    <span className="text-[11px] text-[#cbbd9d]">Posto: {event.rankTitle}</span>
  </div>
);
