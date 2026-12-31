import { canWearOutfit } from '../engine/outfits';
import { capes, capeOf, equipOutfit } from '../engine/capeCatalog';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  Backpack,
  Coins,
  FlaskConical,
  Gift,
  Heart,
  Package,
  Shield,
  Shirt,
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
import { isRelic, RELIC_ARMOR } from '../engine/heroLineages';
import { ModelPreview3D } from './ModelPreview3D';
import { ARROW_BATCH, ARROW_RECIPE, arrowCount, craftArrows, equippedBow, usesMagic } from '../utils/archery';
import { getInventoryItemPreviewUrl } from '../utils/assetCatalog';
import { countItem } from '../utils/inventory';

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

const UNDRESS_PATCH: Partial<ModularEquipmentConfig> = {
  torso: 'none',
  arms: 'none',
  legs: 'none',
  boots: 'none',
  hood: false,
  pauldrons: false,
  bracers: false,
  belts: false,
  kneepads: false,
  scarfTint: '',
};

type OutfitPartKey =
  | 'torso'
  | 'arms'
  | 'legs'
  | 'boots'
  | 'hood'
  | 'pauldrons'
  | 'bracers'
  | 'belts'
  | 'kneepads'
  | 'capeStyle'
  | 'regalia'
  | 'adornment'
  | 'scarfTint';

function buildWornOutfitItems(eq: ModularEquipmentConfig): InventoryItem[] {
  const items: InventoryItem[] = [];
  const cape = capeOf(eq);
  if (cape !== 'none') items.push({
    id: 'eq-cloth-cape-' + cape, name: 'Capa ' + capes[cape].name,
    kind: 'armor', quantity: 1, armorPatch: { capeStyle: cape },
  });
  for (const key of ['regalia', 'adornment'] as const) {
    const style = eq[key];
    if (!isRelic(style)) continue;
    items.push({
      id: `eq-cloth-${key}-${style}`,
      name: key === 'regalia' ? RELIC_ARMOR[style].name : RELIC_ARMOR[style].helm,
      kind: 'armor',
      quantity: 1,
      armorPatch: { [key]: style },
    });
  }
  const styleLabel = (s?: string) => (s === 'ranger' ? 'de Armadura' : 'Leve');
  if (eq.torso && eq.torso !== 'none') {
    items.push({
      id: `eq-cloth-torso-${eq.torso}`,
      name: eq.torso === 'short' ? (eq.bodice === 'wrap' ? 'Faixa cruzada' : eq.bodice === 'vest' ? 'Colete curto' : 'Top bordado') : eq.torso === 'ranger' ? 'Peitoral de Armadura' : 'Túnica de Tecido',
      kind: 'armor',
      quantity: 1,
      armorPatch: { torso: eq.torso, ...(eq.torso === 'short' && { bodice: eq.bodice, tunicTint: eq.tunicTint }) },
      description: `Vestimenta superior (${styleLabel(eq.torso)}) equipada no torso.`,
    });
  }
  if (eq.arms && eq.arms !== 'none') {
    items.push({
      id: `eq-cloth-arms-${eq.arms}`,
      name: eq.arms === 'ranger' ? 'Mangas de Armadura' : 'Mangas de Túnica',
      kind: 'armor',
      quantity: 1,
      armorPatch: { arms: eq.arms },
      description: `Proteção/mangas dos braços (${styleLabel(eq.arms)}).`,
    });
  }
  if (eq.legs && eq.legs !== 'none') {
    items.push({
      id: `eq-cloth-legs-${eq.legs}`,
      name: eq.legs === 'short' ? (eq.skirt && eq.skirt !== 'none' ? 'Short e saia ' + capes[eq.skirt].name : 'Short de couro') : eq.legs === 'ranger' ? 'Calças Reforçadas' : 'Calças de Tecido',
      kind: 'armor',
      quantity: 1,
      armorPatch: { legs: eq.legs, ...(eq.legs === 'short' && { skirt: eq.skirt, legTint: eq.legTint }) },
      description: `Vestimenta inferior (${styleLabel(eq.legs)}) equipada nas pernas.`,
    });
  }
  if (eq.boots && eq.boots !== 'none') {
    items.push({
      id: `eq-cloth-boots-${eq.boots}`,
      name: eq.boots === 'ranger' ? 'Botas de Armadura' : 'Botas de Viagem',
      kind: 'armor',
      quantity: 1,
      armorPatch: { boots: eq.boots },
      description: `Calçado (${styleLabel(eq.boots)}) equipado nos pés.`,
    });
  }
  if (eq.hood) {
    items.push({
      id: 'eq-cloth-hood',
      name: 'Capuz de Viajante',
      kind: 'armor',
      quantity: 1,
      armorPatch: { hood: true },
      description: 'Capuz modular equipado na cabeça.',
    });
  }
  if (eq.pauldrons) {
    items.push({
      id: 'eq-cloth-pauldrons',
      name: 'Ombreiras',
      kind: 'armor',
      quantity: 1,
      armorPatch: { pauldrons: true },
      description: 'Proteção modular equipada nos ombros.',
    });
  }
  if (eq.bracers) {
    items.push({
      id: 'eq-cloth-bracers',
      name: 'Braçadeiras',
      kind: 'armor',
      quantity: 1,
      armorPatch: { bracers: true },
      description: 'Proteção modular equipada nos antebraços.',
    });
  }
  if (eq.belts) {
    items.push({
      id: 'eq-cloth-belts',
      name: 'Cintos e Bolsas',
      kind: 'armor',
      quantity: 1,
      armorPatch: { belts: true },
      description: 'Cinto de aventura equipado na cintura.',
    });
  }
  if (eq.kneepads) {
    items.push({
      id: 'eq-cloth-kneepads',
      name: 'Joelheiras',
      kind: 'armor',
      quantity: 1,
      armorPatch: { kneepads: true },
      description: 'Proteção modular equipada nos joelhos.',
    });
  }
  if (eq.scarfTint) {
    items.push({
      id: 'eq-cloth-scarf',
      name: 'Gola com Broche',
      kind: 'armor',
      quantity: 1,
      armorPatch: { scarfTint: eq.scarfTint },
      description: 'Gola ornamental de tecido presa com broche.',
    });
  }
  return items;
}

function isArmorPatchEquipped(
  patch: Partial<ModularEquipmentConfig> | undefined,
  eq: ModularEquipmentConfig
): boolean {
  if (!patch) return false;
  const entries = Object.entries(patch) as Array<[keyof ModularEquipmentConfig, unknown]>;
  if (entries.length === 0) return false;
  return entries.every(([key, val]) => {
    if (val === undefined) return true;
    return eq[key] === val;
  });
}

function buildUnequipArmorPatch(
  patch: Partial<ModularEquipmentConfig>
): Partial<ModularEquipmentConfig> {
  const out: Partial<ModularEquipmentConfig> = {};
  for (const key of Object.keys(patch) as OutfitPartKey[]) {
    if (key === 'torso' || key === 'arms' || key === 'legs' || key === 'boots') {
      out[key] = 'none';
    } else if (key === 'capeStyle') {
      out.capeStyle = 'none';
    } else if (key === 'regalia') {
      out.regalia = undefined;
    } else if (key === 'adornment') {
      out.adornment = 'none';
    } else if (key === 'scarfTint') {
      out.scarfTint = '';
    } else if (
      key === 'hood' ||
      key === 'pauldrons' ||
      key === 'bracers' ||
      key === 'belts' ||
      key === 'kneepads'
    ) {
      out[key] = false;
    }
  }
  return out;
}

function resolveItemModelUrl(item: InventoryItem): string {
  if (item.modelUrl) return item.modelUrl;
  if (item.weaponId) {
    const meta = QUATERNIUS_WEAPONS.find((w) => w.id === item.weaponId);
    if (meta?.url) return meta.url;
    return `/models/quaternius/weapons/${item.weaponId}.glb`;
  }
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
      capeStyle: capeOf(mini.modularEquipment),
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
    if (isModular) {
      for (const worn of buildWornOutfitItems(currentEq)) {
        const sameExists = list.some(
          (it) =>
            it.kind === 'armor' &&
            it.armorPatch &&
            JSON.stringify(it.armorPatch) === JSON.stringify(worn.armorPatch)
        );
        if (!sameExists) list.push(worn);
      }
    }
    return list;
  }, [rawInventory, currentEq, isModular]);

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

  const selectedCape = capeOf({ capeStyle: selectedItem?.armorPatch?.capeStyle });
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
      heldDrink: null,
      actionAnim: { kind: 'consume', seq: Date.now(), drinkUrl: url },
    });
    notify(`Bebeu ${item.name}! PV: ${nextHp}/${mini.maxHp}`);
  };

  const handleEatFood = (item: InventoryItem) => {
    if (!canEdit || !item.foodValue) return;
    const current = mini.survival || { hunger: 100, energy: 100, hydration: 100, lastUpdated: Date.now() };
    const nextHunger = Math.min(100, Math.max(0, current.hunger) + item.foodValue);
    const nextInv = rawInventory
      .map((entry) => entry.id === item.id ? { ...entry, quantity: (entry.quantity || 1) - 1 } : entry)
      .filter((entry) => (entry.quantity || 0) > 0);
    onUpdateMini(mini.id, {
      inventory: nextInv,
      survival: {
        ...current,
        hunger: nextHunger,
        hydration: Math.min(100, (current.hydration ?? 100) + (item.waterValue || 0)),
        lastUpdated: Date.now(),
      },
      actionAnim: { kind: 'consume', seq: Date.now() },
    });
    notify(`Comeu ${item.name}. Fome: ${Math.round(nextHunger)}%.`);
  };

  const handleToggleEquip = (item: InventoryItem, forceHand?: 'right' | 'left') => {
    if (!canEdit) return;
    if (!isModular) {
      notify('Use "Customizar Aparência" para converter este personagem para o sistema modular.');
      return;
    }
    if (item.kind === 'armor' && item.armorPatch) {
      if (!canWearOutfit(currentEq.race, item.armorPatch)) {
        notify('Este traje serve nas personagens femininas de todas as linhagens.');
        return;
      }
      const alreadyWearing = isArmorPatchEquipped(item.armorPatch, currentEq);
      if (alreadyWearing) {
        const removePatch = buildUnequipArmorPatch(item.armorPatch);
        const alreadySaved = rawInventory.some(
          (it) =>
            it.kind === 'armor' &&
            it.armorPatch &&
            JSON.stringify(it.armorPatch) === JSON.stringify(item.armorPatch)
        );
        const nextInv = alreadySaved
          ? rawInventory
          : [
              ...rawInventory,
              {
                ...item,
                id: item.id.startsWith('eq-cloth-')
                  ? `inv-cloth-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
                  : item.id,
                quantity: 1,
              },
            ];
        onUpdateMini(mini.id, {
          modularEquipment: { ...currentEq, ...removePatch },
          inventory: nextInv,
          actionAnim: { kind: 'interact', seq: Date.now() },
        });
        notify(`Tirou ${item.name} e guardou na bolsa.`);
      } else {
        onUpdateMini(mini.id, {
          modularEquipment: equipOutfit(currentEq, item.armorPatch),
          actionAnim: { kind: 'interact', seq: Date.now() },
        });
        notify(`Vestiu ${item.name}!`);
      }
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
      ? item.weaponId
        ? rawInventory.filter((it) => it.weaponId !== item.weaponId)
        : rawInventory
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
    } else if (
      item.kind === 'armor' &&
      item.armorPatch &&
      isModular &&
      isArmorPatchEquipped(item.armorPatch, currentEq)
    ) {
      giverPatch.modularEquipment = { ...currentEq, ...buildUnequipArmorPatch(item.armorPatch) };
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
      ? item.weaponId
        ? rawInventory.filter((it) => it.weaponId !== item.weaponId)
        : rawInventory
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
    } else if (item.kind === 'armor' && item.armorPatch && isModular && isArmorPatchEquipped(item.armorPatch, currentEq)) {
      patch.modularEquipment = { ...currentEq, ...buildUnequipArmorPatch(item.armorPatch) };
    }
    onUpdateMini(mini.id, patch);
    onDropItem(mini, { ...item, quantity: 1 });
    notify(`${item.name} largado no chão.`);
  };

  const handlePrimaryAction = (item: InventoryItem) => {
    if (item.foodValue && item.kind === 'misc') {
      handleEatFood(item);
    } else if (item.kind === 'potion_hp' || item.kind === 'potion_mp') {
      handleUsePotion(item);
    } else {
      handleToggleEquip(item);
    }
  };

  // Remove foco residual de botões da HUD (como "Bolsa") ao abrir o modal
  useEffect(() => {
    if (embedded) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [embedded]);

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
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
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

  const hasAnyClothesWorn = useMemo(
    () => isModular && buildWornOutfitItems(currentEq).length > 0,
    [isModular, currentEq]
  );

  const handleToggleAllClothes = () => {
    if (!canEdit || !isModular) return;
    if (hasAnyClothesWorn) {
      const wornItems = buildWornOutfitItems(currentEq);
      let nextInv = [...rawInventory];
      for (const worn of wornItems) {
        const exists = nextInv.some(
          (it) =>
            it.kind === 'armor' &&
            it.armorPatch &&
            JSON.stringify(it.armorPatch) === JSON.stringify(worn.armorPatch)
        );
        if (!exists) {
          nextInv.push({
            ...worn,
            id: `inv-cloth-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          });
        }
      }
      onUpdateMini(mini.id, {
        modularEquipment: {
          ...currentEq, ...UNDRESS_PATCH, capeStyle: 'none',
          ...(isRelic(currentEq.regalia) ? { regalia: undefined } : {}),
          ...(isRelic(currentEq.adornment) ? { adornment: 'none' } : {}),
        },
        inventory: nextInv,
        actionAnim: { kind: 'interact', seq: Date.now() },
      });
      notify('Roupas tiradas e guardadas na bolsa!');
    } else {
      const savedArmorPatches = rawInventory
        .filter((it) => it.kind === 'armor' && it.armorPatch && canWearOutfit(currentEq.race, it.armorPatch))
        .map((it) => it.armorPatch!);
      const merged: Partial<ModularEquipmentConfig> =
        savedArmorPatches.length > 0
          ? Object.assign({}, ...savedArmorPatches)
          : { torso: 'peasant', arms: 'peasant', legs: 'peasant', boots: 'peasant' };
      onUpdateMini(mini.id, {
        modularEquipment: { ...currentEq, ...merged },
        actionAnim: { kind: 'interact', seq: Date.now() },
      });
      notify('Roupas vestidas novamente!');
    }
  };

  const isSelectedRight = Boolean(
    selectedItem?.weaponId && currentEq.rightHandWeapon === selectedItem.weaponId
  );
  const isSelectedLeft = Boolean(
    selectedItem?.weaponId && currentEq.leftHandWeapon === selectedItem.weaponId
  );
  const isSelectedArmorWorn = Boolean(
    selectedItem?.kind === 'armor' && isArmorPatchEquipped(selectedItem.armorPatch, currentEq)
  );
  const selectedWeaponMeta = selectedItem?.weaponId
    ? QUATERNIUS_WEAPONS.find((w) => w.id === selectedItem.weaponId)
    : null;

  const content = (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-transparent text-stone-100'
          : 'dw-modal w-full max-w-5xl h-[min(90dvh,720px)] max-h-[90dvh] flex flex-col overflow-hidden text-stone-100'
      }
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top bar estilo Dragonwilds (somente no modal independente) */}
      {!embedded && (
        <div className="dw-modal-header shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded border border-[#d9be83]/40 bg-[#d9be83]/12 text-[#f4dfac]">
              <Backpack className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold tracking-[0.12em] uppercase text-[#f6e6be] truncate">
                Bolsa — {mini.name}
              </h3>
              <p className="text-[11px] text-[#b8ad97] truncate">
                Inspecione em 3D, equipe armas, beba poções ou largue itens no mundo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-[#b8ad97] hover:text-[#fff3d2] hover:bg-white/[0.06] cursor-pointer shrink-0 transition-colors"
            title="Fechar Bolsa (I ou Esc)"
          >
            <span className="dw-kbd hidden sm:inline-flex">ESC</span>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

        {/* 3 Colunas estilo Dragonwilds (empilhadas com scroll no mobile/tablet) */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:grid md:grid-cols-[175px_minmax(0,1fr)_275px] lg:grid-cols-[195px_minmax(0,1fr)_315px] md:overflow-hidden">
          {/* Coluna 1: Categorias */}
          <div className="dw-rail shrink-0 border-b md:border-b-0 md:border-r p-2 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto">
            {categories.map((cat) => {
              const Icon = cat.icon;
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`flex items-center justify-between gap-2 px-2.5 sm:px-3 py-2 rounded text-xs tracking-wide transition-colors cursor-pointer shrink-0 whitespace-nowrap border ${
                    active
                      ? 'dw-row-active text-[#fff3d2] font-semibold'
                      : 'border-transparent text-[#b8ad97] hover:text-[#f6e6be] hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{cat.label}</span>
                  </span>
                  <span className="text-[10px] font-mono text-[#c8b282]/80 shrink-0">{cat.count}</span>
                </button>
              );
            })}
          </div>

          {/* Coluna 2: Lista de Itens */}
          <div className="min-h-[160px] max-h-[34dvh] md:max-h-none md:min-h-0 border-b md:border-b-0 md:border-r border-[#d9be83]/16 bg-black/20 overflow-y-auto p-2">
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
                  const eqArmor = Boolean(
                    item.kind === 'armor' && isArmorPatchEquipped(item.armorPatch, currentEq)
                  );
                  const thumbUrl = getInventoryItemPreviewUrl(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      onDoubleClick={() => handlePrimaryAction(item)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left transition-colors cursor-pointer rounded-md ${
                        isSel
                          ? 'bg-amber-500/15 text-amber-100'
                          : 'text-stone-300 hover:bg-stone-800/50 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-xs font-bold w-2.5 shrink-0 ${
                            eqR || eqL || eqArmor ? 'text-amber-400' : 'text-transparent'
                          }`}
                        >
                          ▸
                        </span>
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt=""
                            width={34}
                            height={34}
                            loading="lazy"
                            className="h-8 w-8 rounded-md object-cover border border-[#d9be83]/25 bg-[#0c1215] shrink-0"
                          />
                        ) : (
                          <span className="grid h-8 w-8 place-items-center rounded-md border border-stone-700/70 bg-[#12161f] text-stone-400 shrink-0">
                            <Package className="h-3.5 w-3.5" />
                          </span>
                        )}
                        <span className="text-xs font-medium truncate">
                          {item.name}
                          {(item.quantity || 1) > 1 ? ` (${item.quantity})` : ''}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 max-w-[48%]">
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
                        {eqArmor && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40 font-semibold">
                            Vestido
                          </span>
                        )}
                        {(item.kind === 'potion_hp' || item.kind === 'potion_mp') && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-500/15 text-emerald-300">
                            +{item.healHp || 15} PV
                          </span>
                        )}
                        {item.foodValue && <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-500/15 text-amber-300">+{item.foodValue} fome</span>}
                        {item.waterValue && <span className="px-1.5 py-0.5 text-[10px] rounded bg-cyan-500/15 text-cyan-300">+{item.waterValue} água</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Coluna 3: Inspeção 3D + Ações (estilo Skyrim) */}
          <div className="min-w-0 md:min-h-0 bg-[#090c12] p-3 sm:p-4 flex flex-col items-center justify-between gap-3 md:overflow-y-auto">
            {selectedItem ? (
              <>
                <div className="w-full flex flex-col items-center gap-3">
                  {selectedCape !== 'none' ? (
                    <img src={`/ui/capes/${selectedCape}.webp`} alt={selectedItem.name} width={180} height={220} className="rounded-lg" />
                  ) : <ModelPreview3D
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
                  />}

                  <div className="w-full text-center space-y-1 border-t border-stone-800 pt-3">
                    <h4 className="text-sm font-bold tracking-wide text-amber-200 uppercase">
                      {selectedItem.name}
                    </h4>
                    <p className="text-[11px] text-stone-400">
                      {selectedItem.description || 'Item coletado durante a aventura.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 pt-1 text-[11px] font-mono text-stone-300">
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
                      {selectedItem.foodValue && <span className="text-amber-300">ALIMENTO: +{selectedItem.foodValue} FOME</span>}
                      {selectedItem.waterValue && <span className="text-cyan-300">ÁGUA: +{selectedItem.waterValue}</span>}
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

                  {selectedItem.foodValue && selectedItem.kind === 'misc' && (
                    <button
                      type="button"
                      onClick={() => handleEatFood(selectedItem)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 cursor-pointer"
                    >
                      <span>🍎</span>
                      <span>[E] Comer (+{selectedItem.foodValue} fome)</span>
                    </button>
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
                      className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg cursor-pointer ${
                        isSelectedArmorWorn
                          ? 'bg-stone-700 hover:bg-stone-600 text-stone-100'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-stone-950'
                      }`}
                    >
                      <Shirt className="w-4 h-4" />
                      <span>
                        {isSelectedArmorWorn ? '[E] Tirar Peça (Guardar na Bolsa)' : '[E] Vestir Peça'}
                      </span>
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

        {isModular && (
          <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-amber-700/30 bg-[#171910] px-4 py-2 text-xs text-stone-300">
            <strong className="text-amber-200">Flechas de caça · {arrowCount(rawInventory)}</strong>
            <div className="flex-1 min-w-52">
              {ARROW_RECIPE.map(part => (
                <span key={part.name} className={countItem(rawInventory, part.name) < part.quantity ? 'text-orange-300 mr-3' : 'text-emerald-300 mr-3'}>
                  {part.name} {countItem(rawInventory, part.name)}/{part.quantity}
                </span>
              ))}
              <div className="mt-1 text-[11px]">
                {usesMagic(mini)
                  ? 'Magias · Mire com o botão direito ou LT. Escolha com 1–4, roda do mouse ou ← → do controle. Segure e solte o esquerdo ou RT para lançar.'
                  : equippedBow(mini)
                  ? 'Modo Game · Segure o direito ou LT para mirar. Puxe e solte o esquerdo ou RT para atirar. Agache e acerte por trás para surpreender.'
                  : 'Equipe um arco em uma das mãos. O comerciante vende arcos, flechas e tábuas.'}
              </div>
            </div>
            <button type="button"
              disabled={!canEdit || ARROW_RECIPE.some(p => countItem(rawInventory, p.name) < p.quantity)}
              className="rounded-lg border border-amber-500/40 bg-amber-900/40 px-3 py-2 font-semibold text-amber-100 hover:bg-amber-800/50 disabled:opacity-50"
              onClick={() => {
                const inventory = craftArrows(rawInventory);
                if (!inventory) return;
                onUpdateMini(mini.id, { inventory });
                notify(`Você fabricou ${ARROW_BATCH} flechas de caça.`);
              }}>
              Fabricar {ARROW_BATCH} flechas
            </button>
          </div>
        )}
        {/* Rodapé estilo Skyrim: Barra de HP, Ouro, Status de Armas (Costas vs Mãos) e Customizador */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-5 py-2.5 border-t border-stone-800 bg-[#0d111a]">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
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
                onClick={handleToggleAllClothes}
                disabled={!canEdit}
                title="Tirar todas as roupas/armaduras externas (guarda na bolsa) ou vestir novamente"
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-60 ${
                  hasAnyClothesWorn
                    ? 'bg-rose-950/50 border-rose-500/50 text-rose-200 hover:bg-rose-900/60'
                    : 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200 hover:bg-emerald-900/60'
                }`}
              >
                <Shirt className="w-3 h-3" />
                <span>{hasAnyClothesWorn ? 'Tirar Roupas' : 'Vestir Roupas'}</span>
              </button>
            )}

            {isModular && (
              <button
                type="button"
                onClick={() =>
                  canEdit && !mini.activityPose && mini.pose !== 'lying' && mini.pose !== 'sitting' &&
                    onUpdateMini(mini.id, { weaponsDrawn: !mini.weaponsDrawn, actionAnim: { kind: 'sheath', seq: Date.now() } })
                }
                disabled={inCombat || !canEdit || !!mini.activityPose || mini.pose === 'lying' || mini.pose === 'sitting'}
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

          <div className="flex flex-wrap items-center gap-2 ml-auto">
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
            <span className="hidden sm:inline-flex items-center gap-2 text-[10px] text-[#b8ad97]">
              <span className="inline-flex items-center gap-1"><span className="dw-kbd">↑↓</span> Navegar</span>
              <span className="inline-flex items-center gap-1"><span className="dw-kbd">E</span> Equipar</span>
              <span className="inline-flex items-center gap-1"><span className="dw-kbd">X</span> Largar</span>
              {!embedded && <span className="inline-flex items-center gap-1"><span className="dw-kbd">I</span> Fechar</span>}
            </span>
          </div>
        </div>
      </div>
  );

  if (embedded) {
    return content;
  }

  const modalNode = (
    <div
      className="dw-backdrop pointer-events-auto fixed inset-0 z-[260] flex items-center justify-center p-2 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`Bolsa de ${mini.name}`}
      onClick={onClose}
    >
      {content}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
