import { useEffect, useRef, useState } from 'react';
import type { DiceRollEvent } from '../types/vtt';
import { DieShapeIcon } from './DieShapeIcon';

interface DiceRollToastProps {
  recentRolls?: DiceRollEvent[];
}

/**
 * Exibe o dado correto girando (d4, d6, d8, d10, d12, d20, d100) enquanto rola
 * e depois mostra o resultado limpo (sem ícone em cima do número), com espaço abaixo da navbar.
 */
export function DiceRollToast({ recentRolls }: DiceRollToastProps) {
  const latest = recentRolls && recentRolls.length > 0 ? recentRolls[0] : null;
  const [visibleRoll, setVisibleRoll] = useState<DiceRollEvent | null>(null);
  const [rolling, setRolling] = useState(false);
  const [flickerNum, setFlickerNum] = useState<number>(1);
  const lastSeenIdRef = useRef<string>('');

  useEffect(() => {
    if (!latest) return;
    if (latest.id === lastSeenIdRef.current) return;
    lastSeenIdRef.current = latest.id;
    if (Date.now() - latest.timestamp > 8000) return;

    setVisibleRoll(latest);
    setRolling(true);

    const sides = latest.die || 20;
    const flicker = window.setInterval(() => {
      setFlickerNum(1 + Math.floor(Math.random() * sides));
    }, 65);

    const settleTimer = window.setTimeout(() => {
      window.clearInterval(flicker);
      setRolling(false);
    }, 780);

    const hideTimer = window.setTimeout(() => {
      setVisibleRoll((cur) => (cur?.id === latest.id ? null : cur));
    }, 5800);

    return () => {
      window.clearInterval(flicker);
      window.clearTimeout(settleTimer);
      window.clearTimeout(hideTimer);
    };
  }, [latest?.id, latest?.timestamp]);

  if (!visibleRoll) return null;

  const sides = visibleRoll.die || 20;
  const count = visibleRoll.count || visibleRoll.rolls?.length || 1;
  const mod = visibleRoll.modifier || 0;
  const modStr = mod > 0 ? `+${mod}` : mod < 0 ? `${mod}` : '';
  const formula = `${count}d${sides}${modStr}`;
  const isCrit = !rolling && sides === 20 && count === 1 && visibleRoll.result === 20;
  const isFumble = !rolling && sides === 20 && count === 1 && visibleRoll.result === 1;
  const rollValues =
    Array.isArray(visibleRoll.rolls) && visibleRoll.rolls.length > 0
      ? visibleRoll.rolls
      : [visibleRoll.result];
  const accentColor = rolling
    ? '#f0cf82'
    : isCrit
      ? '#fde047'
      : isFumble
        ? '#fb7185'
        : '#d1ad69';

  return (
    <div
      className="pointer-events-none fixed right-4 top-[78px] z-[48] min-w-[260px] max-w-[340px] rounded-[3px] border border-[#c4a363]/80 px-3.5 py-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.88)] select-none"
      style={{ backgroundColor: 'rgba(14, 13, 11, 0.96)' }}
    >
      <div className="flex items-center gap-3">
        {/* Quadro do resultado final limpo (sem ícone em cima do total) */}
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[3px] border ${
            rolling
              ? 'border-[#f0cf82] bg-[#2a2217] text-[#f0cf82]'
              : isCrit
                ? 'border-[#fde047] bg-[#4a3b14] text-[#fde047] shadow-[0_0_16px_rgba(253,224,71,0.35)]'
                : isFumble
                  ? 'border-rose-500/80 bg-[#3a1219] text-rose-300'
                  : 'border-[#c4a363]/70 bg-[#231e17] text-[#f0d58c]'
          }`}
        >
          <span className="font-mono-tabular text-lg font-bold leading-none">
            {rolling ? flickerNum : visibleRoll.total}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-display text-[11px] font-semibold uppercase tracking-[0.1em] text-[#e8d7ad]">
              {visibleRoll.userName}
            </span>
            <span className="shrink-0 font-mono-tabular text-[10px] text-[#bda36c]">
              {formula}
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            {rolling ? (
              <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[#d1ad69]">
                <DieShapeIcon sides={sides} className="h-6 w-6" spinning strokeColor={accentColor} />
                <span>Rolando d{sides}…</span>
              </span>
            ) : (
              <>
                <span className="inline-flex flex-wrap items-center gap-1 font-mono-tabular text-[#c5b99c]">
                  {rollValues.map((val, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1">
                      {idx > 0 && <span className="text-[#92794e]">+</span>}
                      <span className="relative inline-flex h-7 w-7 items-center justify-center">
                        <DieShapeIcon
                          sides={sides}
                          className="h-7 w-7"
                          strokeColor={accentColor}
                          fillColor="#231e17"
                        />
                        <span
                          className="absolute inset-0 flex items-center justify-center text-[10px] font-bold leading-none"
                          style={{
                            color: '#fff1c4',
                            textShadow: '0 1px 3px rgba(0,0,0,0.95)',
                          }}
                        >
                          {val}
                        </span>
                      </span>
                    </span>
                  ))}
                  {modStr ? <span className="ml-0.5">{modStr}</span> : null}
                  <span>=</span>
                  <strong className="text-[#fff1c4]">{visibleRoll.total}</strong>
                </span>
                {isCrit && (
                  <span className="shrink-0 font-display text-[9px] font-bold uppercase tracking-widest text-[#fde047]">
                    CRÍTICO
                  </span>
                )}
                {isFumble && (
                  <span className="shrink-0 font-display text-[9px] font-bold uppercase tracking-widest text-rose-400">
                    FALHA
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
