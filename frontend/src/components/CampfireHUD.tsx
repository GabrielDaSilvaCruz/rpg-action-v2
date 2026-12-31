import React, { useEffect, useState } from 'react';
import { Backpack, Drumstick, Fish, Flame, Utensils, X } from 'lucide-react';
import type { MiniatureData } from '../types/vtt';
import { finishRoast, recipeFor, ROAST_MS, roastProgress, startRoast } from '../utils/cooking';
import { countItem } from '../utils/inventory';
import { audioSynth } from '../engine/audioSynth';

interface Props {
  actor: MiniatureData;
  station: MiniatureData;
  onUpdateMini: (id: string, patch: Partial<MiniatureData>) => void;
  onClose: () => void;
  onNotice: (text: string) => void;
}

export function CampfireHUD({ actor, station, onUpdateMini, onClose, onNotice }: Props) {
  const [now, setNow] = useState(Date.now);
  const roast = actor.roast;
  const progress = roast ? roastProgress(roast, now) : 0;
  const ready = progress === 1;
  const meal = roast && recipeFor(roast.ingredient);
  useEffect(() => {
    if (!roast || ready) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [roast, ready]);

  const inventory = actor.inventory ?? [];
  const choices = [...new Set(inventory.filter(item => item.quantity > 0 && recipeFor(item.name)).map(item => item.name))];
  function serve(eat: boolean) {
    const patch = finishRoast(actor, eat, Date.now());
    if (!patch || !meal) return;
    onUpdateMini(actor.id, patch);
    onNotice(eat ? `Você comeu ${meal.name}. Saciedade ${Math.round(patch.survival!.hunger)}%. Fabricação +15 XP.`
      : `${meal.name} na mochila. Fabricação +15 XP.`);
    onClose();
  }

  return (
    <section role="dialog" aria-label="Fogueira" style={{ position: 'fixed', bottom: 'calc(var(--hud-dock-height, 56px) + 0.85rem)' }}
      className="dw-dialogue pointer-events-auto right-3 z-[65] w-[min(340px,calc(100vw-1.5rem))] px-4 py-3.5 text-stone-100 sm:right-4">
      <div className="mb-3 flex items-center gap-2">
        <Flame className="h-5 w-5 text-orange-300" />
        <h2 className="flex-1 font-display text-sm font-bold uppercase tracking-[0.1em] text-[#f6e6be]">Fogueira</h2>
        <span className="text-xs text-[#cec2aa]">Saciedade {Math.round(actor.survival?.hunger ?? 100)}%</span>
        <button type="button" aria-label="Fechar fogueira" onClick={onClose} className="cursor-pointer p-1 hover:text-orange-200"><X size={16} /></button>
      </div>
      {roast && meal ? (
        <>
          <div role="status" className="flex items-center justify-between gap-2 text-sm">
            <strong className="truncate text-[#ffe2aa]">{ready ? meal.name : roast.ingredient}</strong>
            <span className="text-xs">{ready ? 'Pronto!' : `Assando · ${Math.ceil((1 - progress) * ROAST_MS / 1000)} s`}</span>
          </div>
          <div role="progressbar" aria-label="Preparo" aria-valuenow={Math.round(progress * 100)} className="my-2 h-1.5 overflow-hidden rounded-full bg-black/50">
            <div className="h-full bg-gradient-to-r from-orange-600 to-amber-200 transition-[width]" style={{ width: progress * 100 + '%' }} />
          </div>
          <p className="text-xs text-[#cec2aa]">{ready ? `+${meal.foodValue} de saciedade · +15 XP de fabricação`
            : roast.stationId === station.id ? 'Pode fechar e voltar. A comida continua no espeto.' : 'Sua comida está assando em outra fogueira.'}</p>
          {ready && (
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => serve(true)} className="dw-btn-primary flex flex-1 cursor-pointer items-center justify-center gap-2 py-2 text-xs"><Utensils size={15} /> Comer agora</button>
              <button type="button" onClick={() => serve(false)} className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-amber-100/30 py-2 text-xs hover:bg-white/10"><Backpack size={15} /> Guardar</button>
            </div>
          )}
        </>
      ) : choices.length ? (
        <>
          <p className="mb-2 text-xs text-[#cec2aa]">Escolha uma porção para assar no espeto · {ROAST_MS / 1000} s</p>
          <div className="grid max-h-[32vh] gap-1.5 overflow-y-auto">
            {choices.map(name => {
              const recipe = recipeFor(name)!;
              const Icon = recipe.name === 'Peixe Assado' ? Fish : Drumstick;
              return (
                <button key={name} type="button" className="flex cursor-pointer items-center gap-2 rounded border border-amber-200/20 bg-black/20 px-2.5 py-2.5 text-xs hover:bg-orange-400/15"
                  onClick={() => {
                    const patch = startRoast(actor, station.id, name, Date.now());
                    if (patch) {
                      audioSynth.playRoastSizzle({ x: station.x, y: 0.6, z: station.z });
                      onUpdateMini(actor.id, patch);
                    }
                  }}>
                  <Icon size={16} className="text-orange-300" />
                  <strong>{name}</strong><span className="text-stone-400">×{countItem(inventory, name)}</span>
                  <span className="ml-auto text-amber-200">Assar +{recipe.foodValue}</span>
                </button>
              );
            })}
          </div>
        </>
      ) : <p className="text-sm text-[#cec2aa]">Pesque um peixe, cace uma ave ou recolha carne crua de uma criatura para assar aqui.</p>}
    </section>
  );
}
