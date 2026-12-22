import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Backpack,
  Coins,
  FlaskConical,
  Gift,
  Heart,
  Package,
  Shield,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import type { InventoryItem, MiniatureData, ModularEquipmentConfig } from '../types/vtt';
import {
  getDefaultModularConfig,
  inferRaceFromUrl,
  isQuaterniusModularUrl,
  QUATERNIUS_WEAPONS,
} from '../engine/modularCharacter';
import { ModelPreview3D } from './ModelPreview3D';

interface InventoryModalProps {
  mini: MiniatureData;
  allies?: MiniatureData[];
  initialAllyId?: string | null;
  inCombat?: boolean;
  canEdit?: boolean;
  embedded?: boolean;
  onUpdateMini: (id: string, patch: Partial<MiniatureData>) => void;
  onDropItem?: (actor: MiniatureData, item: InventoryItem) => void;
  onOpenCustomizer?: () => void;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

type BagCategory = 'all' | 'weapons' | 'armor' | 'potions' | 'misc';

function resolveItemModelUrl(item: InventoryItem): string {
  if (item.modelUrl) return item.modelUrl;
  if (item.weaponId) return `/models/quaternius/weapons/${item.weaponId}.glb`;
  if (item.kind === 'potion_hp') return '/models/quaternius/props/potion_red.glb';
  if (item.kind === 'potion_mp') return '/models/quaternius/props/potion_blue.glb';
  if (item.kind === 'coins') return '/models/quaternius/props/coin_pile.glb';
  if (item.kind === 'armor') return '/models/quaternius/dungeon/chest_gold.glb';
  return '/models/quaternius/props/chest_wood.glb';
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  mini,
  allies = [],
  initialAllyId = null,
  inCombat = false,
  canEdit = true,
  embedded = false,
  onUpdateMini,
  onDropItem,
  onOpenCustomizer,
  onClose,
  onNotice,
}) => {
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [selectedAllyId, setSelectedAllyId] = useState<string>(() => {
    if (initialAllyId && allies.some((a) => a.id === initialAllyId)) return initialAllyId;
    return allies[0]?.id || '';
  });
  useEffect(() => {
    if (initialAllyId && allies.some((a) => a.id === initialAllyId)) {
      setSelectedAllyId(initialAllyId);
    } else if (!allies.some((a) => a.id === selectedAllyId)) {
      setSelectedAllyId(allies[0]?.id || '');
    }
  }, [initialAllyId, allies, selectedAllyId]);
  const selectedAlly = useMemo(
    () => allies.find((a) => a.id === selectedAllyId) || allies[0] || null,
    [allies, selectedAllyId]
  );
  const notify = (msg: string) => {
    onNotice?.(msg);
    setInlineNotice(msg);
    window.setTimeout(() => {
      setInlineNotice((prev) => (prev === msg ? null : prev));
    }, 2600);
  };
  const isModular = isQuaterniusModularUrl(mini.remoteUrl || mini.assetId);
  const currentEq: ModularEquipmentConfig = useMemo(
    () => ({
      ...getDefaultModularConfig(inferRaceFromUrl(mini.remoteUrl || mini.assetId)),
      ...(mini.modularEquipment || {}),
    }),
    [mini.remoteUrl, mini.assetId, mini.modularEquipment]
  );

  // Garante que armas/escudos ja equipados nas maos/costas tambem aparecam na bolsa estilo Skyrim
  const rawInventory: InventoryItem[] = useMemo(
    () => (Array.isArray(mini.inventory) ? mini.inventory : []),
    [mini.inventory]
  );

  const displayItems: InventoryItem[] = useMemo(() => {
    const list = [...rawInventory];
    const injectEquipped = (weaponId?: string) => {
      if (!weaponId || weaponId === 'none') return;
      if (list.some((it) => it.weaponId === weaponId)) return;
      const meta = QUATERNIUS_WEAPONS.find((w) => w.id === weaponId);
      if (!meta) return;
      list.unshift({
        id: `eq-${weaponId}`,
        name: meta.label,
        kind: meta.kind === 'shield' ? 'shield' : 'weapon',
        quantity: 1,
        weaponId: meta.id,
        modelUrl: meta.url,
        description: `${meta.category} — carregado pelo personagem.`,
      });
    };
    injectEquipped(currentEq.leftHandWeapon);
    injectEquipped(currentEq.rightHandWeapon);
    return list;
  }, [rawInventory, currentEq.rightHandWeapon, currentEq.leftHandWeapon]);

  const [category, setCategory] = useState<BagCategory>('all');
  const [selectedId, setSelectedId] = useState<string>('');

  const filteredItems = useMemo(() => {
    return displayItems.filter((item) => {
      if (category === 'all') return true;
      if (category === 'weapons') return item.kind === 'weapon';
      if (category === 'armor') return item.kind === 'armor' || item.kind === 'shield';
      if (category === 'potions') return item.kind === 'potion_hp' || item.kind === 'potion_mp';
      return item.kind === 'misc' || item.kind === 'coins';
    });
  }, [displayItems, category]);

  const selectedItem =
    filteredItems.find((i) => i.id === selectedId) || filteredItems[0] || null;

  const gold = mini.gold || 0;
  const hpPct = Math.max(0, Math.min(100, Math.round(((mini.hp || 0) / Math.max(1, mini.maxHp || 1)) * 100)));
  const weaponsOut = Boolean(inCombat || mini.weaponsDrawn);

  const ensureInInventory = (list: InventoryItem[], weaponId: string): InventoryItem[] => {
    const w = QUATERNIUS_WEAPONS.find((x) => x.id === weaponId);
    if (!w) return list;
    if (list.some((it) => it.weaponId === weaponId)) return list;
    return [
      ...list,
      {
        id: `inv-${Math.random().toString(36).slice(2, 10)}`,
        name: w.label,
        kind: w.kind === 'shield' ? 'shield' : 'weapon',
        quantity: 1,
        weaponId: w.id,
        modelUrl: w.url,
        description: `${w.category} — equipamento modular.`,
      },
    ];
  };

  const handleHoldDrink = (item: InventoryItem) => {
    if (!canEdit) return;
    const url = resolveItemModelUrl(item);
    const isWine = url.includes('chalice.glb') || item.kind === 'potion_mp';
    onUpdateMini(mini.id, {
      weaponsDrawn: false,
      heldDrink: {
        kind: isWine ? 'wine' : url.includes('mug.glb') ? 'beer' : 'potion',
        name: item.name,
        modelUrl: url,
        healHp: item.healHp || 12,
        sipsLeft: 3,
      },
    });
    notify(`Segurando ${item.name} na mão! Leve à mesa e aperte [G] para beber.`);
  };

  const handleUsePotion = (item: InventoryItem) => {
    if (!canEdit) return;
    const heal = item.healHp || 15;
    const nextHp = Math.min(mini.maxHp || 30, (mini.hp || 0) + heal);
    const nextInv = rawInventory
      .map((it) => (it.id === item.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it))
      .filter((it) => (it.quantity || 0) > 0);
    const url = resolveItemModelUrl(item);
    onUpdateMini(mini.id, {
      hp: nextHp,
      inventory: nextInv,
      weaponsDrawn: false,
      heldDrink: {
        kind: url.includes('chalice.glb') ? 'wine' : url.includes('mug.glb') ? 'beer' : 'potion',
        name: item.name,
        modelUrl: url,
        healHp: heal,
        sipsLeft: 1,
      },
      actionAnim: { kind: 'consume', seq: Date.now() },
    });
    notify(`Bebeu ${item.name}! PV: ${nextHp}/${mini.maxHp}`);
  };

  const handleToggleEquip = (item: InventoryItem, forceHand?: 'right' | 'left') => {
    if (!canEdit) return;
    if (!isModular) {
      notify('Use "Customizar Aparência" para converter este personagem para o sistema modular.');
      return;
    }
    if (item.kind === 'armor' && item.armorPatch) {
      onUpdateMini(mini.id, {
        modularEquipment: { ...currentEq, ...item.armorPatch },
        actionAnim: { kind: 'interact', seq: Date.now() },
      });
      notify(`Vestiu ${item.name}!`);
      return;
    }
    if (!item.weaponId) return;

    const targetHand = forceHand || (item.kind === 'shield' ? 'left' : 'right');
    const isAlreadyInTarget =
      targetHand === 'right'
        ? currentEq.rightHandWeapon === item.weaponId
        : currentEq.leftHandWeapon === item.weaponId;

    if (isAlreadyInTarget) {
      // Desequipar (guarda na mochila)
      const nextEq: ModularEquipmentConfig = {
        ...currentEq,
        ...(targetHand === 'right' ? { rightHandWeapon: 'none' } : { leftHandWeapon: 'none' }),
      };
      const nextInv = ensureInInventory(rawInventory, item.weaponId);
      onUpdateMini(mini.id, { modularEquipment: nextEq, inventory: nextInv });
      notify(`${item.name} guardado na bolsa.`);
      return;
    }

    const prevId = targetHand === 'right' ? currentEq.rightHandWeapon : currentEq.leftHandWeapon;
    let nextInv = ensureInInventory(rawInventory, item.weaponId);
    if (prevId && prevId !== 'none' && prevId !== item.weaponId) {
      nextInv = ensureInInventory(nextInv, prevId);
    }
    const nextEq: ModularEquipmentConfig = {
      ...currentEq,
      ...(targetHand === 'right'
        ? { rightHandWeapon: item.weaponId }
        : { leftHandWeapon: item.weaponId }),
    };
    onUpdateMini(mini.id, { modularEquipment: nextEq, inventory: nextInv });
    notify(
      `Equipou ${item.name} (${targetHand === 'right' ? 'Mão Direita' : 'Mão Esquerda'})!`
    );
  };

  const handleGiveOrUseOnAlly = (item: InventoryItem, mode: 'give' | 'use') => {
    if (!canEdit || !selectedAlly) return;
    const isSyntheticEquipped = item.id.startsWith('eq-');
    const nextInv = isSyntheticEquipped
      ? rawInventory.filter((it) => it.weaponId !== item.weaponId)
      : rawInventory
          .map((it) => (it.id === item.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it))
          .filter((it) => (it.quantity || 0) > 0);

    const giverPatch: Partial<MiniatureData> = { inventory: nextInv };
    const stillHas = nextInv.some((it) => item.weaponId && it.weaponId === item.weaponId);
    if (!stillHas && item.weaponId && isModular) {
      const nextEq = { ...currentEq };
      if (nextEq.rightHandWeapon === item.weaponId) nextEq.rightHandWeapon = 'none';
      if (nextEq.leftHandWeapon === item.weaponId) nextEq.leftHandWeapon = 'none';
      giverPatch.modularEquipment = nextEq;
    }
    onUpdateMini(mini.id, giverPatch);

    if (mode === 'use' && item.kind === 'potion_hp') {
      const heal = item.healHp || 15;
      const curHp = typeof selectedAlly.hp === 'number' ? selectedAlly.hp : selectedAlly.maxHp || 30;
      const maxHp = selectedAlly.maxHp || Math.max(curHp, 30);
      const nextHp = Math.min(maxHp, curHp + heal);
      onUpdateMini(selectedAlly.id, { hp: nextHp });
      notify(`🧪 Curou ${selectedAlly.name} (+${nextHp - curHp} PV)!`);
      return;
    }

    // Transfere 1 unidade do item para a bolsa do aliado escolhido
    const allyInv: InventoryItem[] = Array.isArray(selectedAlly.inventory)
      ? [...selectedAlly.inventory]
      : [];
    const existingIdx = allyInv.findIndex(
      (it) =>
        it.kind === item.kind &&
        it.name === item.name &&
        (it.weaponId || '') === (item.weaponId || '')
    );
    if (existingIdx >= 0) {
      allyInv[existingIdx] = {
        ...allyInv[existingIdx],
        quantity: (allyInv[existingIdx].quantity || 1) + 1,
      };
    } else {
      allyInv.push({
        ...item,
        id: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        quantity: 1,
      });
    }
    onUpdateMini(selectedAlly.id, { inventory: allyInv });
    notify(`🎁 ${item.name} entregue para ${selectedAlly.name}!`);
  };

  const handleDropItem = (item: InventoryItem) => {
    if (!canEdit || !onDropItem) return;
    const isSyntheticEquipped = item.id.startsWith('eq-');
    const nextInv = isSyntheticEquipped
      ? rawInventory.filter((it) => it.weaponId !== item.weaponId)
      : rawInventory
          .map((it) => (it.id === item.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it))
          .filter((it) => (it.quantity || 0) > 0);

    const patch: Partial<MiniatureData> = { inventory: nextInv };
    const stillHas = nextInv.some((it) => item.weaponId && it.weaponId === item.weaponId);
    if (!stillHas && item.weaponId && isModular) {
      const nextEq = { ...currentEq };
      if (nextEq.rightHandWeapon === item.weaponId) nextEq.rightHandWeapon = 'none';
      if (nextEq.leftHandWeapon === item.weaponId) nextEq.leftHandWeapon = 'none';
      patch.modularEquipment = nextEq;
    }
    onUpdateMini(mini.id, patch);
    onDropItem(mini, { ...item, quantity: 1 });
    notify(`${item.name} largado no chão.`);
  };

  const handlePrimaryAction = (item: InventoryItem) => {
    if (item.kind === 'potion_hp' || item.kind === 'potion_mp') {
      handleUsePotion(item);
    } else {
      handleToggleEquip(item);
    }
  };

  // Atalhos de teclado estilo Skyrim dentro da Bolsa (↑/↓ navegar, E usar/equipar, X largar, Esc/I fechar)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      if (e.key === 'Escape' || (!embedded && (e.key === 'i' || e.key === 'I'))) {
        e.preventDefault();
        onClose();
        return;
      }
      if (filteredItems.length === 0) return;
      const curIdx = Math.max(0, filteredItems.findIndex((i) => i.id === selectedItem?.id));
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        const next = filteredItems[(curIdx + 1) % filteredItems.length];
        if (next) setSelectedId(next.id);
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        const prev = filteredItems[(curIdx - 1 + filteredItems.length) % filteredItems.length];
        if (prev) setSelectedId(prev.id);
      } else if ((e.key === 'e' || e.key === 'E' || e.key === 'Enter') && selectedItem && canEdit) {
        e.preventDefault();
        handlePrimaryAction(selectedItem);
      } else if ((e.key === 'x' || e.key === 'X') && selectedItem && canEdit) {
        e.preventDefault();
        handleDropItem(selectedItem);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredItems, selectedItem, onClose, embedded, canEdit]);

  const categories: Array<{ id: BagCategory; label: string; icon: React.ComponentType<{ className?: string }>; count: number }> = [
    { id: 'all', label: 'Tudo', icon: Package, count: displayItems.length },
    { id: 'weapons', label: 'Armas', icon: Swords, count: displayItems.filter((i) => i.kind === 'weapon').length },
    { id: 'armor', label: 'Armaduras & Escudos', icon: Shield, count: displayItems.filter((i) => i.kind === 'armor' || i.kind === 'shield').length },
    { id: 'potions', label: 'Poções & Bebidas', icon: FlaskConical, count: displayItems.filter((i) => i.kind === 'potion_hp' || i.kind === 'potion_mp').length },
    { id: 'misc', label: 'Outros', icon: Sparkles, count: displayItems.filter((i) => i.kind === 'misc' || i.kind === 'coins').length },
  ];

  const isSelectedRight = Boolean(
    selectedItem?.weaponId && currentEq.rightHandWeapon === selectedItem.weaponId
  );
  const isSelectedLeft = Boolean(
    selectedItem?.weaponId && currentEq.leftHandWeapon === selectedItem.weaponId
  );
  const selectedWeaponMeta = selectedItem?.weaponId
    ? QUATERNIUS_WEAPONS.find((w) => w.id === selectedItem.weaponId)
    : null;

  const content = (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0a0d13] text-stone-100'
          : 'w-full max-w-5xl h-[82vh] max-h-[680px] bg-[#0a0d13]/95 border border-stone-600/70 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-stone-100'
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top bar estilo Skyrim (somente no modal independente) */}
      {!embedded && (
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-800 bg-gradient-to-r from-[#0e131c] via-[#131924] to-[#0e131c]">
          <div className="flex items-center gap-3">
            <Backpack className="w-5 h-5 text-amber-300" />
            <div>
              <h3 className="text-sm font-bold tracking-[0.14em] uppercase text-stone-100">
                Bolsa — {mini.name}
              </h3>
              <p className="text-[11px] text-stone-400">
                Escolha o item para inspecionar em 3D, equipar nas mãos, beber poção ou largar no chão
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
            title="Fechar Bolsa (I ou Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

        {/* 3 Colunas estilo Skyrim */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[190px_1fr_310px] overflow-hidden">
          {/* Coluna 1: Categorias */}
          <div className="border-b md:border-b-0 md:border-r border-stone-800/90 bg-[#0c1018] p-2.5 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto">
            {categories.map((cat) => {
              const Icon = cat.icon;
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs tracking-wide transition-colors cursor-pointer shrink-0 ${
                    active
                      ? 'bg-stone-100/10 text-amber-200 font-bold border-l-2 border-amber-400'
                      : 'text-stone-400 hover:text-stone-100 hover:bg-stone-800/40'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Icon className="w-3.5 h-3.5" />
                    <span>{cat.label}</span>
                  </span>
                  <span className="text-[10px] font-mono text-stone-500">{cat.count}</span>
                </button>
              );
            })}
          </div>

          {/* Coluna 2: Lista de Itens */}
          <div className="border-b md:border-b-0 md:border-r border-stone-800/90 bg-[#0e121b] overflow-y-auto p-2">
            {filteredItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                <Package className="w-8 h-8 text-stone-600" />
                <p className="text-xs text-stone-300 font-medium">
                  Nenhum item nesta categoria.
                </p>
                <p className="text-[11px] text-stone-500 max-w-xs">
                  Aproxime-se de espadas, escudos, armaduras ou poções no chão e aperte{' '}
                  <span className="px-1.5 py-0.5 rounded bg-stone-800 text-stone-200 font-mono">Enter</span>{' '}
                  para guardar na sua bolsa.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-stone-800/60">
                {filteredItems.map((item) => {
                  const isSel = selectedItem?.id === item.id;
                  const eqR = Boolean(item.weaponId && currentEq.rightHandWeapon === item.weaponId);
                  const eqL = Boolean(item.weaponId && currentEq.leftHandWeapon === item.weaponId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      onDoubleClick={() => handlePrimaryAction(item)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors cursor-pointer rounded-md ${
                        isSel
                          ? 'bg-amber-500/15 text-amber-100'
                          : 'text-stone-300 hover:bg-stone-800/50 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-bold w-3 shrink-0 ${
                            eqR || eqL ? 'text-amber-400' : 'text-transparent'
                          }`}
                        >
                          ▸
                        </span>
                        <span className="text-xs font-medium truncate">
                          {item.name}
                          {(item.quantity || 1) > 1 ? ` (${item.quantity})` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {eqR && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-200 border border-amber-500/40 font-semibold">
                            Dir.
                          </span>
                        )}
                        {eqL && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/20 text-sky-200 border border-sky-500/40 font-semibold">
                            Esq.
                          </span>
                        )}
                        {(item.kind === 'potion_hp' || item.kind === 'potion_mp') && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/15 text-emerald-300">
                            +{item.healHp || 15} PV
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Coluna 3: Inspeção 3D + Ações (estilo Skyrim) */}
          <div className="bg-[#090c12] p-4 flex flex-col items-center justify-between gap-3 overflow-y-auto">
            {selectedItem ? (
              <>
                <div className="w-full flex flex-col items-center gap-3">
                  <ModelPreview3D
                    key={`bag-prev-${selectedItem.id}`}
                    format="glb"
                    remoteUrl={resolveItemModelUrl(selectedItem)}
                    footprint={0.5}
                    scaleMultiplier={1}
                    showBase={false}
                    finish="original"
                    color="#f59e0b"
                    isPropOnly={true}
                    autoRotate={true}
                    sizePx={220}
                    label={selectedItem.name}
                  />

                  <div className="w-full text-center space-y-1 border-t border-stone-800 pt-3">
                    <h4 className="text-sm font-bold tracking-wide text-amber-200 uppercase">
                      {selectedItem.name}
                    </h4>
                    <p className="text-[11px] text-stone-400">
                      {selectedItem.description || 'Item coletado durante a aventura.'}
                    </p>
                    <div className="flex items-center justify-center gap-3 pt-1 text-[11px] font-mono text-stone-300">
                      {(selectedItem.kind === 'potion_hp' || selectedItem.kind === 'potion_mp') && (
                        <span className="text-emerald-300">
                          CURA: +{selectedItem.healHp || 15} PV
                        </span>
                      )}
                      {selectedItem.kind === 'weapon' && (
                        <span className="text-amber-300">
                          {isSelectedRight
                            ? 'EQUIPADA (MÃO DIR.)'
                            : isSelectedLeft
                              ? 'EQUIPADA (MÃO ESQ.)'
                              : 'NA BOLSA'}
                        </span>
                      )}
                      {selectedItem.kind === 'shield' && (
                        <span className="text-sky-300">
                          {isSelectedLeft ? 'EQUIPADO (MÃO ESQ.)' : 'NA BOLSA'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Botões de Ação */}
                {canEdit && (
                <div className="w-full space-y-1.5">
                  {(selectedItem.kind === 'potion_hp' || selectedItem.kind === 'potion_mp') && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleUsePotion(selectedItem)}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 cursor-pointer"
                      >
                        <FlaskConical className="w-4 h-4" />
                        <span>[E] Beber (+{selectedItem.healHp || 15} PV)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleHoldDrink(selectedItem)}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/50 text-amber-200 cursor-pointer"
                      >
                        <span>🍺 Levar na Mão (Beber Sentado com G)</span>
                      </button>
                    </>
                  )}

                  {selectedItem.kind === 'weapon' && selectedItem.weaponId && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleEquip(selectedItem, 'right')}
                        className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg cursor-pointer ${
                          isSelectedRight
                            ? 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                            : 'bg-amber-500 hover:bg-amber-400 text-stone-950'
                        }`}
                      >
                        <Swords className="w-4 h-4" />
                        <span>
                          {isSelectedRight ? '[E] Guardar na Bolsa' : '[E] Equipar Mão Direita'}
                        </span>
                      </button>
                      {selectedWeaponMeta?.allowLeft && (
                        <button
                          type="button"
                          onClick={() => handleToggleEquip(selectedItem, 'left')}
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-600/30 hover:bg-sky-600/50 border border-sky-500/50 text-sky-200 cursor-pointer"
                        >
                          <Shield className="w-3.5 h-3.5" />
                          <span>
                            {isSelectedLeft ? 'Desequipar Mão Esquerda' : 'Equipar na Mão Esquerda'}
                          </span>
                        </button>
                      )}
                    </>
                  )}

                  {selectedItem.kind === 'shield' && selectedItem.weaponId && (
                    <button
                      type="button"
                      onClick={() => handleToggleEquip(selectedItem, 'left')}
                      className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg cursor-pointer ${
                        isSelectedLeft
                          ? 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                          : 'bg-sky-500 hover:bg-sky-400 text-stone-950'
                      }`}
                    >
                      <Shield className="w-4 h-4" />
                      <span>
                        {isSelectedLeft ? '[E] Guardar na Bolsa' : '[E] Equipar Escudo (Mão Esq.)'}
                      </span>
                    </button>
                  )}

                  {selectedItem.kind === 'armor' && selectedItem.armorPatch && (
                    <button
                      type="button"
                      onClick={() => handleToggleEquip(selectedItem)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 cursor-pointer"
                    >
                      <Shield className="w-4 h-4" />
                      <span>[E] Vestir Armadura</span>
                    </button>
                  )}

                  {allies.length > 0 && selectedAlly && (
                    <div className="rounded-[3px] border border-[#c4a363]/55 bg-[#1b1916] p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-[0.14em] text-[#d1ad69]">
                        <span className="flex items-center gap-1">
                          <Gift className="w-3 h-3" /> Dar / Usar em Aliado
                        </span>
                      </div>
                      <select
                        value={selectedAlly.id}
                        onChange={(e) => setSelectedAllyId(e.target.value)}
                        className="rafael-input w-full px-2 py-1 text-xs"
                      >
                        {allies.map((a) => (
                          <option key={a.id} value={a.id} className="bg-[#1b1916] text-[#e8ddc2]">
                            {a.name} ({a.hp}/{a.maxHp} PV)
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-1.5">
                        {selectedItem.kind === 'potion_hp' && (
                          <button
                            type="button"
                            onClick={() => handleGiveOrUseOnAlly(selectedItem, 'use')}
                            className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold rounded-[3px] bg-emerald-800/80 hover:bg-emerald-700 border border-emerald-400/50 text-emerald-50 cursor-pointer"
                          >
                            <FlaskConical className="w-3.5 h-3.5" />
                            <span>Curar Aliado</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleGiveOrUseOnAlly(selectedItem, 'give')}
                          className="rafael-btn-primary flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold cursor-pointer"
                        >
                          <Gift className="w-3.5 h-3.5" />
                          <span>Dar Item</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {onDropItem && (
                    <button
                      type="button"
                      onClick={() => handleDropItem(selectedItem)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-950/50 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 cursor-pointer"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span>[X] Largar no Chão</span>
                    </button>
                  )}
                </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-stone-500 text-center">
                Selecione um item na lista para ver em 3D.
              </div>
            )}
          </div>
        </div>

        {/* Rodapé estilo Skyrim: Barra de HP, Ouro, Status de Armas (Costas vs Mãos) e Customizador */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-t border-stone-800 bg-[#0d111a]">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Heart className="w-3.5 h-3.5 text-rose-400" />
              <div className="w-28 h-2 rounded-full bg-stone-800 overflow-hidden border border-stone-700">
                <div
                  className="h-full bg-gradient-to-r from-rose-600 to-rose-400 transition-all"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
              <span className="text-xs font-mono text-rose-200">
                {mini.hp}/{mini.maxHp}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-xs font-mono text-amber-300">
              <Coins className="w-3.5 h-3.5" />
              <span>{gold} PO</span>
            </div>

            {isModular && (
              <button
                type="button"
                onClick={() =>
                  canEdit && onUpdateMini(mini.id, { weaponsDrawn: !mini.weaponsDrawn })
                }
                disabled={inCombat || !canEdit}
                title={
                  inCombat
                    ? 'Em batalha: armas sacadas automaticamente!'
                    : 'Alternar entre armas nas costas (exploração) ou em punho (Tecla R)'
                }
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-70 ${
                  weaponsOut
                    ? 'bg-amber-600/25 border-amber-500/60 text-amber-200'
                    : 'bg-stone-800/80 border-stone-700 text-stone-300 hover:border-stone-500'
                }`}
              >
                <Swords className="w-3 h-3" />
                <span>
                  {inCombat
                    ? 'Em Batalha (Armas em Punho)'
                    : weaponsOut
                      ? 'Armas em Punho (R p/ Costas)'
                      : 'Armas nas Costas (R p/ Sacar)'}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {inlineNotice && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/50 text-[11px] text-emerald-200 font-medium">
                {inlineNotice}
              </span>
            )}
            {onOpenCustomizer && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCustomizer();
                }}
                className="px-3 py-1 text-[11px] rounded-lg bg-[#182030] hover:bg-[#222e45] border border-stone-700 text-amber-200 cursor-pointer"
              >
                Customizar Aparência
              </button>
            )}
            <span className="hidden sm:inline text-[10px] font-mono text-stone-500">
              ↑↓ Navegar · E Usar/Equipar · X Largar{embedded ? '' : ' · I Fechar'}
            </span>
          </div>
        </div>
      </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      {content}
    </div>
  );
};
