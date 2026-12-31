import React, { useEffect, useMemo, useRef } from 'react';
import type { InventoryItem, MiniatureData, Spell } from '../types/vtt';
import { getInventoryItemPreviewUrl } from '../utils/assetCatalog';
import { ELEMENTS, SPELLS, usesMagic } from '../utils/archery';
import { QUATERNIUS_WEAPONS, RELIC_WEAPONS } from '../engine/modularCharacter';

export type HotbarSlot =
  | {
      slotIndex: number;
      keyLabel: string;
      kind: 'spell';
      spell: Spell;
      name: string;
      color: string;
      active: boolean;
      glyph: string;
    }
  | {
      slotIndex: number;
      keyLabel: string;
      kind: 'weapon' | 'shield';
      weaponId: string;
      itemId?: string;
      name: string;
      previewUrl?: string;
      equippedHand?: 'right' | 'left';
      quantity: number;
    }
  | {
      slotIndex: number;
      keyLabel: string;
      kind: 'consumable';
      item: InventoryItem;
      name: string;
      previewUrl?: string;
      quantity: number;
      badge?: string;
    };

const WEAPON_META_BY_ID = new Map(
  [...QUATERNIUS_WEAPONS, ...RELIC_WEAPONS].map((w) => [w.id, w])
);

const SPELL_GLYPHS: Record<Spell, string> = {
  fire: '🔥',
  water: '💧',
  wind: '🌪️',
  poison: '☠️',
};

/**
 * Monta até 8 slots inteligentes para a Hotbar Dragonwilds (1–8) com base no equipamento
 * e na mochila reais do personagem.
 * - Com cajado equipado: 1–4 são os 4 elementos (compatível com atalhos 1–4 de magia), 5–8 são equipamentos/consumíveis.
 * - Sem cajado: 1–8 priorizam armas/escudo equipados, armas da mochila e poções/comidas consumíveis.
 */
export function buildHotbarSlots(
  actor: MiniatureData | undefined,
  selectedSpell: Spell
): HotbarSlot[] {
  if (!actor || actor.isPropOnly) return [];
  const slots: HotbarSlot[] = [];
  const eq = actor.modularEquipment;
  const inv = actor.inventory || [];
  const seenWeaponIds = new Set<string>();
  const seenItemIds = new Set<string>();

  type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
  type HotbarSlotInput = DistributiveOmit<HotbarSlot, 'slotIndex' | 'keyLabel'>;

  const pushSlot = (slotData: HotbarSlotInput) => {
    if (slots.length >= 8) return;
    const idx = slots.length;
    slots.push({
      ...slotData,
      slotIndex: idx,
      keyLabel: String(idx + 1),
    } as HotbarSlot);
  };

  // 1) Se empunha cajado mágico, os 4 primeiros slots são os 4 elementos
  if (usesMagic(actor)) {
    for (const spell of ELEMENTS) {
      pushSlot({
        kind: 'spell',
        spell,
        name: SPELLS[spell].name,
        color: SPELLS[spell].color,
        active: selectedSpell === spell,
        glyph: SPELL_GLYPHS[spell],
      });
    }
  }

  // 2) Armas e escudo atualmente equipados
  const addEquippedWeapon = (weaponId: string | undefined, hand: 'right' | 'left') => {
    if (!weaponId || weaponId === 'none' || seenWeaponIds.has(weaponId)) return;
    const meta = WEAPON_META_BY_ID.get(weaponId);
    if (!meta) return;
    seenWeaponIds.add(weaponId);
    const matchingInv = inv.find((it) => it.weaponId === weaponId);
    if (matchingInv) seenItemIds.add(matchingInv.id);
    pushSlot({
      kind: meta.kind === 'shield' ? 'shield' : 'weapon',
      weaponId,
      itemId: matchingInv?.id,
      name: matchingInv?.name || meta.label,
      previewUrl: meta.icon,
      equippedHand: hand,
      quantity: matchingInv?.quantity || 1,
    });
  };
  addEquippedWeapon(eq?.rightHandWeapon, 'right');
  addEquippedWeapon(eq?.leftHandWeapon, 'left');

  // 3) Outras armas / escudos na mochila (ex.: arco reserva, espada, tocha, escudo)
  for (const item of inv) {
    if (slots.length >= 8) break;
    if (!item.weaponId || seenWeaponIds.has(item.weaponId)) continue;
    const meta = WEAPON_META_BY_ID.get(item.weaponId);
    if (!meta) continue;
    seenWeaponIds.add(item.weaponId);
    seenItemIds.add(item.id);
    pushSlot({
      kind: meta.kind === 'shield' ? 'shield' : 'weapon',
      weaponId: item.weaponId,
      itemId: item.id,
      name: item.name,
      previewUrl: getInventoryItemPreviewUrl(item) || meta.icon,
      quantity: item.quantity || 1,
    });
  }

  // 4) Poções, bebidas e comidas consumíveis na mochila
  for (const item of inv) {
    if (slots.length >= 8) break;
    if (seenItemIds.has(item.id)) continue;
    const isConsumable =
      item.kind === 'potion_hp' ||
      item.kind === 'potion_mp' ||
      Boolean(item.healHp) ||
      Boolean(item.foodValue) ||
      Boolean(item.waterValue);
    if (!isConsumable) continue;
    seenItemIds.add(item.id);
    const badge = item.healHp
      ? `+${item.healHp}`
      : item.foodValue
        ? `+${item.foodValue}F`
        : item.waterValue
          ? `+${item.waterValue}A`
          : undefined;
    pushSlot({
      kind: 'consumable',
      item,
      name: item.name,
      previewUrl: getInventoryItemPreviewUrl(item),
      quantity: item.quantity || 1,
      badge,
    });
  }

  return slots;
}

interface DragonwildsHotbarProps {
  actor: MiniatureData;
  selectedSpell: Spell;
  hotkeysEnabled: boolean;
  onActivateSlot: (slot: HotbarSlot) => void;
  onOpenBag: () => void;
  onOpenSkills: () => void;
  totalSkillLevel: number;
  compact?: boolean;
}

export const DragonwildsHotbar: React.FC<DragonwildsHotbarProps> = React.memo(
  function DragonwildsHotbar({
    actor,
    selectedSpell,
    hotkeysEnabled,
    onActivateSlot,
    onOpenBag,
    onOpenSkills,
    totalSkillLevel,
    compact = false,
  }) {
    const hotbarRef = useRef<HTMLDivElement | null>(null);
    const slots = useMemo(
      () => buildHotbarSlots(actor, selectedSpell),
      [actor, selectedSpell]
    );

    useEffect(() => {
      if (typeof document === 'undefined') return;
      const root = document.documentElement;
      const syncHeight = () => {
        const rect = hotbarRef.current?.getBoundingClientRect();
        const h = rect ? Math.ceil(rect.height + 10) : 64;
        root.style.setProperty('--hud-hotbar-height', `${h}px`);
        root.dataset.hudHotbarOpen = 'true';
      };
      syncHeight();
      const rafId = window.requestAnimationFrame(syncHeight);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncHeight) : null;
      if (ro && hotbarRef.current) ro.observe(hotbarRef.current);
      window.addEventListener('resize', syncHeight);
      return () => {
        window.cancelAnimationFrame(rafId);
        ro?.disconnect();
        window.removeEventListener('resize', syncHeight);
        root.style.removeProperty('--hud-hotbar-height');
        delete root.dataset.hudHotbarOpen;
      };
    }, []);

    useEffect(() => {
      if (!hotkeysEnabled || slots.length === 0) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector('[aria-modal="true"]')) return;
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        const digit = Number(e.key);
        if (!Number.isInteger(digit) || digit < 1 || digit > 8) return;
        const slot = slots[digit - 1];
        if (!slot) return;
        e.preventDefault();
        onActivateSlot(slot);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [hotkeysEnabled, slots, onActivateSlot]);

    return (
      <div
        ref={hotbarRef}
        className={`dw-hotbar pointer-events-auto fixed left-1/2 z-[45] -translate-x-1/2 flex items-center gap-1.5 px-2 py-1.5 max-w-[calc(100vw-1.5rem)] overflow-x-auto scrollbar-none rounded-lg border border-[#d9be83]/35 bg-[#12100d]/88 backdrop-blur-md shadow-[0_12px_34px_rgba(0,0,0,0.68)] select-none ${
          compact ? 'opacity-80 hover:opacity-100' : 'opacity-100'
        }`}
        aria-label="Barra rápida de equipamentos e consumíveis"
      >
        {/* Botão compacto de Skills (nível total estilo RuneScape) */}
        <button
          type="button"
          onClick={onOpenSkills}
          title="Ver Habilidades & Níveis (Skills)"
          className="flex flex-col items-center justify-center h-11 px-2 rounded-md border border-[#d9be83]/30 bg-white/[0.03] hover:border-[#f5e2b5]/75 hover:bg-[#d9be83]/15 transition-colors cursor-pointer shrink-0"
        >
          <span className="font-display text-[9px] uppercase tracking-[0.1em] text-[#b8ad97]">
            Skills
          </span>
          <span className="font-mono-tabular text-xs font-bold text-[#f5e2b5]">
            Nv.{totalSkillLevel}
          </span>
        </button>

        <span className="h-7 w-px bg-[#d9be83]/20 shrink-0" aria-hidden="true" />

        {/* 8 slots rápidos */}
        <div className="flex items-center gap-1">
          {Array.from({ length: 8 }, (_, idx) => {
            const slot = slots[idx];
            if (!slot) {
              return (
                <div
                  key={idx}
                  className="relative h-11 w-11 rounded-md border border-[#d9be83]/15 bg-black/40 hidden md:flex items-center justify-center shrink-0"
                >
                  <span className="absolute left-1 top-0.5 font-mono-tabular text-[9px] text-stone-600">
                    {idx + 1}
                  </span>
                </div>
              );
            }

            const isActive =
              (slot.kind === 'spell' && slot.active) ||
              ((slot.kind === 'weapon' || slot.kind === 'shield') &&
                Boolean(slot.equippedHand) &&
                Boolean(actor.weaponsDrawn));

            return (
              <button
                key={idx}
                type="button"
                onClick={() => onActivateSlot(slot)}
                title={`${slot.keyLabel} · ${slot.name}${
                  slot.kind === 'consumable'
                    ? ' (clique para usar)'
                    : slot.kind === 'spell'
                      ? ' (selecionar magia)'
                      : ' (equipar / sacar)'
                }`}
                className={`group relative h-11 w-11 rounded-md border overflow-hidden transition-all cursor-pointer flex items-center justify-center ${
                  isActive
                    ? 'border-[#f5e2b5] bg-[#d9be83]/20 shadow-[0_0_12px_rgba(245,226,181,0.35)] scale-[1.03]'
                    : 'border-[#d9be83]/30 bg-[#14171c]/90 hover:border-[#f5e2b5]/75 hover:bg-[#1e232c]'
                }`}
              >
                {slot.kind === 'spell' ? (
                  <span
                    className="text-lg leading-none drop-shadow"
                    style={{ textShadow: `0 0 10px ${slot.color}` }}
                  >
                    {slot.glyph}
                  </span>
                ) : slot.previewUrl ? (
                  <img
                    src={slot.previewUrl}
                    alt={slot.name}
                    width={44}
                    height={44}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-[10px] font-semibold text-amber-200 px-0.5 truncate">
                    {slot.name.slice(0, 4)}
                  </span>
                )}

                {/* Número do atalho (1-8) */}
                <span className="absolute left-0.5 top-0.5 rounded bg-black/75 px-1 font-mono-tabular text-[9px] font-bold leading-tight text-[#f5e2b5]">
                  {slot.keyLabel}
                </span>

                {/* Indicador de mão equipada (DIR/ESQ) */}
                {(slot.kind === 'weapon' || slot.kind === 'shield') && slot.equippedHand && (
                  <span
                    className={`absolute bottom-0.5 right-0.5 rounded px-1 font-mono-tabular text-[8px] font-bold leading-tight ${
                      slot.equippedHand === 'right'
                        ? 'bg-amber-500/85 text-stone-950'
                        : 'bg-sky-400/85 text-stone-950'
                    }`}
                  >
                    {slot.equippedHand === 'right' ? 'D' : 'E'}
                  </span>
                )}

                {/* Quantidade / Cura de consumível */}
                {slot.kind === 'consumable' && (
                  <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 font-mono-tabular text-[9px] font-bold leading-tight text-emerald-300">
                    {slot.quantity > 1 ? `×${slot.quantity}` : slot.badge || '1'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <span className="h-7 w-px bg-[#d9be83]/20 shrink-0" aria-hidden="true" />

        {/* Atalho rápido para Bolsa (I) */}
        <button
          type="button"
          onClick={onOpenBag}
          title="Abrir Bolsa (I)"
          className="flex flex-col items-center justify-center h-11 px-2 rounded-md border border-[#d9be83]/30 bg-white/[0.03] hover:border-[#f5e2b5]/75 hover:bg-[#d9be83]/15 transition-colors cursor-pointer shrink-0"
        >
          <span className="font-display text-[9px] uppercase tracking-[0.1em] text-[#b8ad97]">
            Bolsa
          </span>
          <span className="font-mono-tabular text-[11px] font-bold text-[#f5e2b5]">I</span>
        </button>
      </div>
    );
  }
);
