import React from 'react';
import {
  ArrowDownToLine,
  Backpack,
  Coins,
  FlaskConical,
  Heart,
  Shield,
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

interface InventoryModalProps {
  mini: MiniatureData;
  onUpdateMini: (id: string, patch: Partial<MiniatureData>) => void;
  onDropItem?: (actor: MiniatureData, item: InventoryItem) => void;
  onOpenCustomizer?: () => void;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  mini,
  onUpdateMini,
  onDropItem,
  onOpenCustomizer,
  onClose,
  onNotice,
}) => {
  const isModular = isQuaterniusModularUrl(mini.remoteUrl || mini.assetId);
  const currentEq: ModularEquipmentConfig = {
    ...getDefaultModularConfig(inferRaceFromUrl(mini.remoteUrl || mini.assetId)),
    ...(mini.modularEquipment || {}),
  };
  const inventory: InventoryItem[] = Array.isArray(mini.inventory) ? mini.inventory : [];
  const gold = mini.gold || 0;

  const rightWeapon =
    currentEq.rightHandWeapon && currentEq.rightHandWeapon !== 'none'
      ? QUATERNIUS_WEAPONS.find((w) => w.id === currentEq.rightHandWeapon) || null
      : null;
  const leftWeapon =
    currentEq.leftHandWeapon && currentEq.leftHandWeapon !== 'none'
      ? QUATERNIUS_WEAPONS.find((w) => w.id === currentEq.leftHandWeapon) || null
      : null;

  const ensureInInventory = (list: InventoryItem[], weaponId: string): InventoryItem[] => {
    const w = QUATERNIUS_WEAPONS.find((x) => x.id === weaponId);
    if (!w) return list;
    const already = list.some((it) => it.weaponId === weaponId);
    if (already) return list;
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

  const handleUnequipHand = (hand: 'right' | 'left', dropToGround: boolean) => {
    const weapon = hand === 'right' ? rightWeapon : leftWeapon;
    if (!weapon) return;
    const nextEq: ModularEquipmentConfig = {
      ...currentEq,
      ...(hand === 'right' ? { rightHandWeapon: 'none' } : { leftHandWeapon: 'none' }),
    };

    if (dropToGround && onDropItem) {
      // Remove 1 copia da mochila se existir e larga no chao
      const idx = inventory.findIndex((it) => it.weaponId === weapon.id);
      const nextInv = [...inventory];
      if (idx >= 0) {
        if ((nextInv[idx].quantity || 1) > 1) {
          nextInv[idx] = { ...nextInv[idx], quantity: nextInv[idx].quantity - 1 };
        } else {
          nextInv.splice(idx, 1);
        }
      }
      onUpdateMini(mini.id, { modularEquipment: nextEq, inventory: nextInv });
      onDropItem(mini, {
        id: `drop-${Date.now()}`,
        name: weapon.label,
        kind: weapon.kind === 'shield' ? 'shield' : 'weapon',
        quantity: 1,
        weaponId: weapon.id,
        modelUrl: weapon.url,
      });
      onNotice?.(`${weapon.label} largado no chão.`);
    } else {
      const nextInv = ensureInInventory(inventory, weapon.id);
      onUpdateMini(mini.id, { modularEquipment: nextEq, inventory: nextInv });
      onNotice?.(`${weapon.label} guardado na mochila.`);
    }
  };

  const handleUsePotion = (item: InventoryItem) => {
    const heal = item.healHp || 15;
    const nextHp = Math.min(mini.maxHp || 30, (mini.hp || 0) + heal);
    const nextInv = inventory
      .map((it) => (it.id === item.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it))
      .filter((it) => (it.quantity || 0) > 0);
    onUpdateMini(mini.id, { hp: nextHp, inventory: nextInv });
    onNotice?.(`Bebeu ${item.name}! PV: ${nextHp}/${mini.maxHp}`);
  };

  const handleEquipFromBag = (item: InventoryItem, hand?: 'right' | 'left') => {
    if (!isModular) {
      onNotice?.('Converta o personagem para Modular em "Armadura & Armas" para equipar itens 3D nas mãos.');
      return;
    }
    if (item.kind === 'armor' && item.armorPatch) {
      onUpdateMini(mini.id, {
        modularEquipment: { ...currentEq, ...item.armorPatch },
      });
      onNotice?.(`Vestiu ${item.name}!`);
      return;
    }
    if (item.weaponId) {
      const targetHand = hand || (item.kind === 'shield' ? 'left' : 'right');
      const nextEq: ModularEquipmentConfig = {
        ...currentEq,
        ...(targetHand === 'right'
          ? { rightHandWeapon: item.weaponId }
          : { leftHandWeapon: item.weaponId }),
      };
      // Se havia outra arma naquela mao, garante que ela fique salva na mochila
      const prevId = targetHand === 'right' ? currentEq.rightHandWeapon : currentEq.leftHandWeapon;
      const nextInv =
        prevId && prevId !== 'none' && prevId !== item.weaponId
          ? ensureInInventory(inventory, prevId)
          : inventory;
      onUpdateMini(mini.id, { modularEquipment: nextEq, inventory: nextInv });
      onNotice?.(
        `Equipou ${item.name} na ${targetHand === 'right' ? 'mão direita' : 'mão esquerda'}!`
      );
    }
  };

  const handleDropFromBag = (item: InventoryItem) => {
    if (!onDropItem) return;
    const nextInv = inventory
      .map((it) => (it.id === item.id ? { ...it, quantity: (it.quantity || 1) - 1 } : it))
      .filter((it) => (it.quantity || 0) > 0);
    const patch: Partial<MiniatureData> = { inventory: nextInv };
    // Se largou a ultima unidade de uma arma que estava equipada na mao, desequipa tambem
    const stillHas = nextInv.some((it) => item.weaponId && it.weaponId === item.weaponId);
    if (!stillHas && item.weaponId && isModular) {
      const nextEq = { ...currentEq };
      if (nextEq.rightHandWeapon === item.weaponId) nextEq.rightHandWeapon = 'none';
      if (nextEq.leftHandWeapon === item.weaponId) nextEq.leftHandWeapon = 'none';
      patch.modularEquipment = nextEq;
    }
    onUpdateMini(mini.id, patch);
    onDropItem(mini, { ...item, quantity: 1 });
  };

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] bg-[#10141d] border border-emerald-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-stone-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-800 bg-[#151b27]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-300">
              <Backpack className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-emerald-200 leading-tight">
                Mochila & Equipamento — {mini.name}
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-stone-400 mt-0.5">
                <span className="flex items-center gap-1 text-rose-300 font-medium">
                  <Heart className="w-3 h-3" /> {mini.hp}/{mini.maxHp} PV
                </span>
                <span className="flex items-center gap-1 text-amber-300 font-medium">
                  <Coins className="w-3 h-3" /> {gold} PO
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Mãos atuais */}
          {isModular && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#151b27] border border-amber-500/30 space-y-2">
                <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                  <Swords className="w-3.5 h-3.5" /> Mão Direita
                </div>
                <div className="text-xs font-bold text-stone-100">
                  {rightWeapon ? rightWeapon.label : 'Desarmado (mão vazia)'}
                </div>
                {rightWeapon && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUnequipHand('right', false)}
                      className="px-2 py-1 text-[11px] rounded-lg bg-[#1d2433] hover:bg-[#273145] border border-stone-700 text-stone-200 cursor-pointer"
                    >
                      Guardar na Mochila
                    </button>
                    {onDropItem && (
                      <button
                        type="button"
                        onClick={() => handleUnequipHand('right', true)}
                        className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3 h-3" /> Largar no Chão
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-[#151b27] border border-sky-500/30 space-y-2">
                <div className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" /> Mão Esquerda
                </div>
                <div className="text-xs font-bold text-stone-100">
                  {leftWeapon ? leftWeapon.label : 'Mão livre'}
                </div>
                {leftWeapon && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleUnequipHand('left', false)}
                      className="px-2 py-1 text-[11px] rounded-lg bg-[#1d2433] hover:bg-[#273145] border border-stone-700 text-stone-200 cursor-pointer"
                    >
                      Guardar na Mochila
                    </button>
                    {onDropItem && (
                      <button
                        type="button"
                        onClick={() => handleUnequipHand('left', true)}
                        className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/40 text-rose-200 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3 h-3" /> Largar no Chão
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Lista de Itens na Mochila */}
          <div>
            <div className="text-xs font-semibold text-stone-300 mb-2">
              Itens na Mochila ({inventory.length})
            </div>
            {inventory.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-stone-700/80 bg-[#0d1118] text-center space-y-1.5">
                <p className="text-xs text-stone-300 font-medium">Sua mochila está vazia.</p>
                <p className="text-[11px] text-stone-500">
                  Aproxime-se de espadas, escudos, poções ou kits de armadura no chão e aperte{' '}
                  <span className="px-1.5 py-0.5 rounded bg-stone-800 text-stone-200 font-mono">Enter</span>{' '}
                  para pegar!
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {inventory.map((item) => {
                  const isEquippedR = Boolean(item.weaponId && currentEq.rightHandWeapon === item.weaponId);
                  const isEquippedL = Boolean(item.weaponId && currentEq.leftHandWeapon === item.weaponId);
                  const weaponMeta = item.weaponId
                    ? QUATERNIUS_WEAPONS.find((w) => w.id === item.weaponId)
                    : null;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#151b27] border border-stone-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-stone-100 truncate">
                            {item.name}
                          </span>
                          {(item.quantity || 1) > 1 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-stone-800 text-amber-300">
                              x{item.quantity}
                            </span>
                          )}
                          {isEquippedR && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-200 border border-amber-500/40">
                              Mão Dir.
                            </span>
                          )}
                          {isEquippedL && (
                            <span className="px-1.5 py-0.5 text-[10px] rounded bg-sky-500/20 text-sky-200 border border-sky-500/40">
                              Mão Esq.
                            </span>
                          )}
                        </div>
                        {item.description && (
                          <p className="text-[11px] text-stone-400 truncate mt-0.5">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(item.kind === 'potion_hp' || item.kind === 'potion_mp') && (
                          <button
                            type="button"
                            onClick={() => handleUsePotion(item)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-stone-950 cursor-pointer"
                          >
                            <FlaskConical className="w-3 h-3" />
                            Beber (+{item.healHp || 15} PV)
                          </button>
                        )}

                        {item.kind === 'weapon' && item.weaponId && !isEquippedR && (
                          <button
                            type="button"
                            onClick={() => handleEquipFromBag(item, 'right')}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 cursor-pointer"
                          >
                            <Swords className="w-3 h-3" /> Mão Dir.
                          </button>
                        )}

                        {(item.kind === 'shield' || (item.kind === 'weapon' && weaponMeta?.allowLeft)) &&
                          item.weaponId &&
                          !isEquippedL && (
                            <button
                              type="button"
                              onClick={() => handleEquipFromBag(item, 'left')}
                              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 cursor-pointer"
                            >
                              <Shield className="w-3 h-3" /> Mão Esq.
                            </button>
                          )}

                        {item.kind === 'armor' && item.armorPatch && (
                          <button
                            type="button"
                            onClick={() => handleEquipFromBag(item)}
                            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 cursor-pointer"
                          >
                            <Shield className="w-3 h-3" /> Vestir
                          </button>
                        )}

                        {onDropItem && (
                          <button
                            type="button"
                            onClick={() => handleDropFromBag(item)}
                            className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg bg-[#1c2333] hover:bg-rose-900/60 border border-stone-700 hover:border-rose-500/50 text-stone-300 hover:text-rose-200 cursor-pointer"
                          >
                            <ArrowDownToLine className="w-3 h-3" /> Largar
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5 border-t border-stone-800 bg-[#151b27]">
          {onOpenCustomizer ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCustomizer();
              }}
              className="text-xs text-amber-300 hover:text-amber-200 underline cursor-pointer"
            >
              Abrir Customizador Completo (Raça, Cabelo & Peças)
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#1e2638] border border-stone-700 text-stone-200 hover:text-white cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
