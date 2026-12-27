import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anvil,
  ArrowLeft,
  Backpack,
  Coins,
  Fish,
  Hammer,
  Handshake,
  Leaf,
  MessageCircle,
  Mic,
  Pickaxe,
  ShoppingBag,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import type {
  AdventureProgress,
  AdventureStationKind,
  InventoryItem,
  MiniatureData,
} from '../types/vtt';

import { GATHER, rockStage } from '../utils/gathering';
import {
  pickVendorDialogue,
  type VendorDialogueEvent,
  type VendorKind,
} from '../utils/vendorDialogues';
import { ModelPreview3D } from './ModelPreview3D';

interface AdventureActivityHUDProps {
  target?: MiniatureData['activityTarget'];
  approachMs?: number;
  actor: MiniatureData;
  station: MiniatureData;
  vendor?: MiniatureData | null;
  kind: AdventureStationKind;
  onUpdateMini: (id: string, patch: Partial<MiniatureData>) => void;
  onVendorSpeak?: (vendor: MiniatureData, line: string) => void;
  onOpenFreeTalk?: (vendor: MiniatureData) => void;
  onClose: () => void;
  onNotice: (message: string) => void;
}

type Page = 'home' | 'buy' | 'sell' | 'craft';

interface ShopOffer {
  id: string;
  name: string;
  price: number;
  description: string;
  item: Omit<InventoryItem, 'id' | 'quantity'>;
}

interface ArmorRecipe {
  name: string;
  gold: number;
  materials: Array<{ name: string; quantity: number }>;
  armorPatch: NonNullable<InventoryItem['armorPatch']>;
  description: string;
}

const SHOP_OFFERS: ShopOffer[] = [
  {
    id: 'bait',
    name: 'Isca de Minhoca',
    price: 3,
    description: 'Aumenta a janela de tempo para fisgar um peixe.',
    item: { name: 'Isca de Minhoca', kind: 'misc' },
  },
  {
    id: 'pickaxe',
    name: 'Picareta de Ferro',
    price: 24,
    description: 'Ferramenta de mineração. Ajuda a tirar mais minério da rocha.',
    item: { name: 'Picareta de Ferro', kind: 'misc', modelUrl: '/models/quaternius/weapons/pickaxe_bronze.glb' },
  },
  {
    id: 'leather',
    name: 'Couro Curtido',
    price: 10,
    description: 'Material resistente para fabricar armaduras leves.',
    item: { name: 'Couro Curtido', kind: 'misc' },
  },
  {
    id: 'wood',
    name: 'Tábua de Madeira',
    price: 4,
    description: 'Material de construção e fabricação.',
    item: { name: 'Tábua de Madeira', kind: 'misc' },
  },
  {
    id: 'potion',
    name: 'Poção de Vida',
    price: 16,
    description: 'Recupera 20 pontos de vida.',
    item: {
      name: 'Poção de Vida',
      kind: 'potion_hp',
      healHp: 20,
      modelUrl: '/models/quaternius/props/potion_red.glb',
    },
  },
];

const ARMOR_RECIPES: ArmorRecipe[] = [
  {
    name: 'Armadura de Couro Reforçada',
    gold: 20,
    materials: [
      { name: 'Couro Curtido', quantity: 4 },
      { name: 'Minério de Ferro', quantity: 2 },
    ],
    armorPatch: {
      torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger',
      hood: false, pauldrons: false, belts: true, bracers: true, kneepads: false,
      metallicArmor: false, armorTint: '#76553b', rangerVariant: 1,
    },
    description: 'Proteção flexível de couro para explorar a floresta.',
  },
  {
    name: 'Armadura de Aço Negro',
    gold: 55,
    materials: [
      { name: 'Minério de Ferro', quantity: 6 },
      { name: 'Couro Curtido', quantity: 3 },
    ],
    armorPatch: {
      torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger',
      hood: true, pauldrons: true, belts: true, bracers: true, kneepads: true,
      metallicArmor: true, armorTint: '#303b4b', rangerVariant: 2,
    },
    description: 'Conjunto pesado de placas escuras, feito na forja de Arne.',
  },
  {
    name: 'Armadura do Guardião Verde',
    gold: 40,
    materials: [
      { name: 'Couro Curtido', quantity: 3 },
      { name: 'Tábua de Madeira', quantity: 2 },
      { name: 'Minério de Ferro', quantity: 3 },
    ],
    armorPatch: {
      torso: 'ranger', arms: 'ranger', legs: 'ranger', boots: 'ranger',
      hood: true, pauldrons: true, belts: true, bracers: true, kneepads: false,
      metallicArmor: false, armorTint: '#466343', rangerVariant: 3,
    },
    description: 'Equipamento leve para patrulhar as trilhas e proteger a vila.',
  },
];

function addInventoryItem(items: InventoryItem[], item: Omit<InventoryItem, 'id' | 'quantity'>, quantity = 1) {
  const stackable = item.kind === 'misc' || item.kind === 'potion_hp' || item.kind === 'potion_mp';
  const match = stackable
    ? items.findIndex((entry) => entry.name === item.name && entry.kind === item.kind)
    : -1;
  if (match >= 0) {
    return items.map((entry, index) => index === match
      ? { ...entry, quantity: (entry.quantity || 1) + quantity }
      : entry);
  }
  return [...items, { ...item, id: `adv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, quantity }];
}

function countItem(items: InventoryItem[], name: string): number {
  return items.filter((item) => item.name === name).reduce((sum, item) => sum + Math.max(0, item.quantity || 0), 0);
}

function takeItems(items: InventoryItem[], required: Array<{ name: string; quantity: number }>) {
  const next = [...items];
  for (const requirement of required) {
    let remaining = requirement.quantity;
    for (let index = next.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const item = next[index];
      if (item.name !== requirement.name) continue;
      const take = Math.min(remaining, item.quantity || 1);
      remaining -= take;
      const quantity = (item.quantity || 1) - take;
      if (quantity <= 0) next.splice(index, 1);
      else next[index] = { ...item, quantity };
    }
  }
  return next;
}

function sellPrice(item: InventoryItem): number {
  if (item.kind === 'armor') return 22;
  if (/truta dourada/i.test(item.name)) return 30;
  if (/salm[aã]o ancestral/i.test(item.name)) return 42;
  if (/peixe|truta|salm[aã]o/i.test(item.name)) return 12;
  if (/min[eé]rio de ferro/i.test(item.name)) return 7;
  if (/couro cru/i.test(item.name)) return 5;
  if (/carne assada/i.test(item.name)) return 8;
  if (/carne crua/i.test(item.name)) return 3;
  if (/amora|ma[cç][aã]/i.test(item.name)) return 4;
  if (/couro curtido/i.test(item.name)) return 7;
  if (/t[aá]bua de madeira/i.test(item.name)) return 2;
  if (/isca/i.test(item.name)) return 1;
  return item.kind === 'misc' ? 2 : 0;
}

function skillLevel(
  progress: AdventureProgress | undefined,
  key: 'fishingXp' | 'miningXp' | 'foragingXp' | 'craftingXp' | 'huntingXp' | 'persuasionXp'
): number {
  return 1 + Math.floor(Math.max(0, progress?.[key] || 0) / 100);
}

type StarterQuestStep = 'fished' | 'sold' | 'mined' | 'crafted';

function advanceStarterQuest(progress: AdventureProgress, step: StarterQuestStep) {
  const previous = progress.starterQuest || {};
  const next = { ...previous, [step]: true };
  const complete = Boolean(next.fished && next.sold && next.mined && next.crafted);
  const rewardGold = complete && !previous.rewarded ? 50 : 0;
  return {
    progress: { ...progress, starterQuest: { ...next, rewarded: Boolean(previous.rewarded || complete) } },
    rewardGold,
  };
}

const STATION_META: Record<AdventureStationKind, { title: string; subtitle: string; icon: React.ReactNode }> = {
  merchant: { title: 'Mercado de Arne', subtitle: 'Compre suprimentos ou venda o que encontrou.', icon: <Store className="h-5 w-5" /> },
  blacksmith: { title: 'Forja de Arne', subtitle: 'Transforme materiais em armaduras para sua aventura.', icon: <Anvil className="h-5 w-5" /> },
  fishing: { title: 'Píer da Baía Dourada', subtitle: 'A água está calma. Lance a linha e espere a mordida.', icon: <Fish className="h-5 w-5" /> },
  mining: { title: 'Veio de Ferro', subtitle: 'Extraia minério para negociar e fabricar equipamento.', icon: <Pickaxe className="h-5 w-5" /> },
  fruit: { title: 'Pomar Silvestre', subtitle: 'Colha frutas para vender ou levar na mochila.', icon: <Leaf className="h-5 w-5" /> },
  campfire: { title: 'Fogueira da Vila', subtitle: 'Prepare comida quente para recuperar as forças.', icon: <Sparkles className="h-5 w-5" /> },
};

export const AdventureActivityHUD: React.FC<AdventureActivityHUDProps> = ({
  actor,
  station,
  vendor,
  kind,
  target,
  approachMs = 0,
  onUpdateMini,
  onVendorSpeak,
  onOpenFreeTalk,
  onClose,
  onNotice,
}) => {
  const isVendorStation = kind === 'merchant' || kind === 'blacksmith';
  const vendorKind: VendorKind | null = isVendorStation ? kind : null;
  const activeVendor = isVendorStation ? (vendor || (!station.isPropOnly ? station : null)) : null;

  const [page, setPage] = useState<Page>('home');
  const [fishing, setFishing] = useState(false);
  const [fishingPhase, setFishingPhase] = useState<'idle' | 'waiting' | 'bite'>('idle');
  const [striking, setStriking] = useState(false);
  const activePoseRef = useRef<MiniatureData['activityPose']>(null);
  const [clock, setClock] = useState(Date.now());
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bargainDiscount, setBargainDiscount] = useState(0);
  const [bargainAttempted, setBargainAttempted] = useState(false);
  const [vendorLine, setVendorLine] = useState<string>('');
  const [typedLength, setTypedLength] = useState<number>(0);
  const lastVendorLineRef = useRef<string | null>(null);
  const greetedRef = useRef(false);
  const activityStartedRef = useRef(false);
  const activityTimersRef = useRef<number[]>([]);
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const currentStation = useRef(station);
  currentStation.current = station;
  const currentVendor = useRef(activeVendor);
  currentVendor.current = activeVendor;
  const strikePending = useRef(false);
  const completeGather = useRef<() => void>(() => {});
  const activityFinishingRef = useRef(false);
  const activityEnterRef = useRef<() => void>(() => {});
  const meta = STATION_META[kind];
  const inventory = Array.isArray(actor.inventory) ? actor.inventory : [];
  const gold = Math.max(0, actor.gold || 0);
  const progress = actor.adventureProgress || {};
  const survival = actor.survival || { hunger: 100, energy: 100, hydration: 100, lastUpdated: Date.now() };
  const starterQuest = progress.starterQuest || {};

  const speakVendor = useCallback(
    (event: VendorDialogueEvent, options?: { animate?: boolean; broadcast?: boolean }) => {
      if (!vendorKind) return;
      const line = pickVendorDialogue(vendorKind, event, lastVendorLineRef.current);
      lastVendorLineRef.current = line;
      setVendorLine(line);
      setTypedLength(0);
      const speaker = currentVendor.current;
      if (speaker) {
        if (options?.animate !== false) {
          onUpdateMini(speaker.id, { actionAnim: { kind: 'interact', seq: Date.now() } });
        }
        if (options?.broadcast !== false) {
          onVendorSpeak?.(speaker, line);
        }
      }
    },
    [onUpdateMini, onVendorSpeak, vendorKind]
  );

  useEffect(() => {
    if (!vendorLine || typedLength >= vendorLine.length) return;
    const timer = window.setTimeout(() => {
      setTypedLength((len) => Math.min(vendorLine.length, len + 2));
    }, 18);
    return () => window.clearTimeout(timer);
  }, [typedLength, vendorLine]);

  useEffect(() => {
    if (!isVendorStation || greetedRef.current) return;
    greetedRef.current = true;
    speakVendor('greeting');
  }, [isVendorStation, speakVendor]);

  const handleCloseWithFarewell = useCallback(() => {
    if (vendorKind && currentVendor.current) {
      const farewell = pickVendorDialogue(vendorKind, 'farewell', lastVendorLineRef.current);
      onVendorSpeak?.(currentVendor.current, farewell);
    }
    onClose();
  }, [onClose, onVendorSpeak, vendorKind]);

  const openPage = (nextPage: Page) => {
    setPage(nextPage);
    if (!vendorKind) return;
    if (nextPage === 'buy') speakVendor('browse_buy');
    else if (nextPage === 'sell') {
      const hasSellables = inventory.some((item) => sellPrice(item) > 0);
      speakVendor(hasSellables ? 'browse_sell' : 'sell_empty');
    } else if (nextPage === 'craft') speakVendor('browse_craft');
  };
  const notify = (message: string) => {
    if (kind === 'fishing' || kind === 'mining') {
      onNotice(message);
      return;
    }
    setFeedback(message);
    onNotice(message);
    window.setTimeout(() => setFeedback((current) => current === message ? null : current), 3200);
  };
  const survivalPatch = (hungerCost = 0, energyCost = 0) => ({
    survival: {
      hunger: Math.max(0, Math.min(100, survival.hunger - hungerCost)),
      energy: Math.max(0, Math.min(100, survival.energy - energyCost)),
      hydration: Math.max(0, Math.min(100, survival.hydration ?? 100)),
      lastUpdated: Date.now(),
    },
  });

  const resetPose = useCallback(() => {
    activityTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    activityTimersRef.current = [];
    if (!activePoseRef.current) return;
    activePoseRef.current = null;
    onUpdateMini(actor.id, { activityPose: null, activityTarget: null, activityPhase: null, activityPhaseStartedAt: null });
  }, [actor.id, onUpdateMini]);
  useEffect(() => resetPose, [resetPose]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!fishing || fishingPhase !== 'waiting') return;
    const timer = window.setTimeout(() => {
      if (activePoseRef.current !== 'fishing') return;
      setFishingPhase('bite');
      onUpdateMini(actor.id, {
        activityPose: 'fishing',
        activityPhase: 'bite',
        activityPhaseStartedAt: Date.now(),
      });
    }, 2200 + Math.random() * 2000);
    return () => window.clearTimeout(timer);
  }, [actor.id, fishing, fishingPhase, onUpdateMini]);

  const fishXp = progress.fishingXp || 0;
  const miningXp = progress.miningXp || 0;
  const foragingXp = progress.foragingXp || 0;
  const craftingXp = progress.craftingXp || 0;
  const huntingXp = progress.huntingXp || 0;
  const persuasionXp = progress.persuasionXp || 0;
  const resourceMax = kind === 'mining' ? 8 : 6;
  const stationState = station.adventureStation;
  const isRespawning = Boolean(stationState?.respawnsAt && stationState.respawnsAt > clock);
  const resourceCount = isRespawning ? 0 : stationState?.respawnsAt && !stationState.remaining
    ? resourceMax
    : stationState?.remaining ?? resourceMax;
  const respawnSeconds = isRespawning ? Math.ceil(((stationState?.respawnsAt || clock) - clock) / 1000) : 0;

  const buyItem = (offer: ShopOffer) => {
    const price = Math.max(1, Math.floor(offer.price * (1 - bargainDiscount)));
    if (gold < price) {
      speakVendor('buy_no_gold');
      notify('Você não tem ouro suficiente. Pesque, colha ou venda materiais para juntar moedas.');
      return;
    }
    onUpdateMini(actor.id, {
      gold: gold - price,
      inventory: addInventoryItem(inventory, offer.item),
      actionAnim: { kind: 'pickup', seq: Date.now() },
    });
    const buyEvent: VendorDialogueEvent =
      offer.id === 'potion' ? 'buy_potion' : offer.id === 'pickaxe' ? 'buy_tool' : 'buy_success';
    speakVendor(buyEvent);
    notify(`Comprou ${offer.name} por ${price} moedas.${bargainDiscount ? ' Desconto de persuasão aplicado.' : ''}`);
  };

  const sellItem = (item: InventoryItem) => {
    const price = Math.max(1, Math.floor(sellPrice(item) * (1 + bargainDiscount)));
    if (price <= 0) return;
    const next = inventory
      .map((entry) => entry.id === item.id ? { ...entry, quantity: (entry.quantity || 1) - 1 } : entry)
      .filter((entry) => (entry.quantity || 0) > 0);
    const quest = advanceStarterQuest(progress, 'sold');
    onUpdateMini(actor.id, {
      inventory: next,
      gold: gold + price + quest.rewardGold,
      adventureProgress: quest.progress,
      ...survivalPatch(1, 0),
    });
    speakVendor('sell_success');
    notify(`Vendeu ${item.name} por ${price} moedas.${quest.rewardGold ? ' Contrato de Arne completo: +50 ouro!' : ''}`);
  };

  const startFishing = () => {
    const baitIndex = inventory.findIndex((item) => item.name === 'Isca de Minhoca' && item.quantity > 0);
    const hasBait = baitIndex >= 0;
    const nextInventory = hasBait
      ? inventory
          .map((item, index) => index === baitIndex ? { ...item, quantity: item.quantity - 1 } : item)
          .filter((item) => item.quantity > 0)
      : inventory;
    setFishing(true);
    setFishingPhase('idle');
    activePoseRef.current = 'fishing';
    const startedAt = Date.now();
    onUpdateMini(actor.id, {
      ...(hasBait ? { inventory: nextInventory } : {}),
      ...survivalPatch(1, 2),
      activityPose: 'fishing',
      activityTarget: target,
      pose: 'standing',
      activityPhase: 'bait',
      activityPhaseStartedAt: startedAt,
    });
    activityTimersRef.current.push(window.setTimeout(() => {
      onUpdateMini(actor.id, {
        activityPose: 'fishing',
        activityPhase: 'cast',
        activityPhaseStartedAt: Date.now(),
        actionAnim: { kind: 'fishCast', seq: Date.now() },
      });
    }, GATHER.bait));
    activityTimersRef.current.push(window.setTimeout(() => {
      setFishingPhase('waiting');
      onUpdateMini(actor.id, {
        activityPose: 'fishing',
        activityPhase: 'waiting',
        activityPhaseStartedAt: Date.now(),
      });
    }, GATHER.bait + GATHER.cast));
  };

  const pullFishingLine = () => {
    if (!fishing || fishingPhase !== 'bite') return;
    setFishing(false);
    setFishingPhase('idle');
    activityFinishingRef.current = true;
    const level = skillLevel(progress, 'fishingXp');
    const roll = Math.random();
    const name = level >= 5 && roll < 0.12
      ? 'Salmão Ancestral'
      : level >= 3 && roll < 0.35
        ? 'Truta Dourada'
        : 'Peixe da Baía';
    onUpdateMini(actor.id, {
      activityPose: 'fishing',
      activityPhase: 'reel',
      activityPhaseStartedAt: Date.now(),
      actionAnim: { kind: 'fishReel', seq: Date.now() },
    });
    activityTimersRef.current.push(window.setTimeout(() => {
      const latest = currentActor.current;
      const xp = latest.adventureProgress?.fishingXp ?? 0;
      const quest = advanceStarterQuest({ ...latest.adventureProgress, fishingXp: xp + 25 }, 'fished');
      activePoseRef.current = null;
      onUpdateMini(actor.id, {
        inventory: addInventoryItem(latest.inventory ?? [], { name, kind: 'misc', foodValue: 25, waterValue: 4, description: 'Peixe fresco da Baía Dourada. Pode ser comido ou preparado na lareira.' }),
        gold: (latest.gold || 0) + quest.rewardGold,
        adventureProgress: quest.progress,
        activityPose: null,
        activityTarget: null,
        activityPhase: null,
        activityPhaseStartedAt: null,
      });
      notify(`Boa fisgada! Você conseguiu: ${name}. Pesca +25 XP.${quest.rewardGold ? ' Contrato de Arne completo: +50 ouro!' : ''}`);
      activityFinishingRef.current = false;
      onClose();
    }, GATHER.reel));
  };

  const gatherResource = () => {
    if (isRespawning || resourceCount <= 0) {
      notify(`Este local está esgotado. Volte em ${respawnSeconds}s.`);
      return;
    }
    const isMining = kind === 'mining';
    const toolCount = countItem(inventory, 'Picareta de Ferro');
    const level = isMining
      ? skillLevel(progress, 'miningXp')
      : skillLevel(progress, 'foragingXp');
    const extraChance = isMining
      ? toolCount > 0 ? Math.min(0.7, 0.32 + (level - 1) * 0.06) : Math.min(0.25, Math.max(0, level - 1) * 0.05)
      : Math.min(0.72, 0.35 + (level - 1) * 0.07);
    const amount = Math.random() < extraChance ? 2 : 1;
    const itemName = isMining
      ? 'Minério de Ferro'
      : Math.random() < 0.58 ? 'Amora Silvestre' : 'Maçã da Floresta';
    const nextCount = Math.max(0, resourceCount - 1);
    const respawnsAt = isMining
      ? Date.now() + (nextCount === 0 ? 90000 : 12000)
      : nextCount === 0 ? Date.now() + 45000 : undefined;
    const nextProgress = isMining
      ? { ...progress, miningXp: miningXp + 18 }
      : { ...progress, foragingXp: foragingXp + 12 };
    const quest = isMining ? advanceStarterQuest(nextProgress, 'mined') : { progress: nextProgress, rewardGold: 0 };
    onUpdateMini(station.id, {
      adventureStation: {
        ...stationState,
        kind,
        remaining: nextCount,
        damageStage: isMining ? GATHER.hits : stationState?.damageStage,
        respawnsAt,
      },
    });
    onUpdateMini(actor.id, {
      inventory: addInventoryItem(inventory, {
        name: itemName,
        kind: 'misc',
        ...(!isMining ? { foodValue: 22, waterValue: 10 } : {}),
        description: isMining ? 'Minério bruto retirado da colina.' : 'Fruta silvestre fresca da região de Arne.',
      }, amount),
      gold: gold + quest.rewardGold,
      adventureProgress: quest.progress,
      ...survivalPatch(isMining ? 2 : 1, isMining ? 5 : 2),
      ...(!isMining ? { actionAnim: { kind: 'forage' as const, seq: Date.now() } } : {}),
    });
    notify(isMining
      ? `Você extraiu ${amount}x Minério de Ferro. Mineração +18 XP.${toolCount ? '' : ' Uma picareta aumenta seus rendimentos.'}${quest.rewardGold ? ' Contrato de Arne completo: +50 ouro!' : ''}`
      : `Você colheu ${amount}x ${itemName}. Coleta +12 XP.`);
  };

  completeGather.current = gatherResource;

  const strikeMine = () => {
    if (strikePending.current || !target || isRespawning || resourceCount <= 0) return;
    strikePending.current = true;
    setStriking(true);
    const stage = rockStage(stationState, Date.now());
    const nextStage = Math.min(GATHER.hits, stage + 1) as NonNullable<typeof stationState.damageStage>;
    const finalHit = nextStage === GATHER.hits;
    activePoseRef.current = 'mining';
    const now = Date.now();
    onUpdateMini(actor.id, {
      pose: 'standing', activityTarget: target, activityPose: 'mining',
      activityPhase: 'swing', activityPhaseStartedAt: now,
      actionAnim: { kind: 'mine', seq: now },
    });
    activityTimersRef.current.push(window.setTimeout(() => {
      // Um segundo jogador pode ter quebrado ou atingido a mesma rocha durante o arco.
      const latestStage = rockStage(currentStation.current.adventureStation, Date.now());
      if (latestStage !== stage) {
        if (latestStage === GATHER.hits) onClose();
        return;
      }
      if (finalHit) {
        activityFinishingRef.current = true;
        completeGather.current();
      } else {
        onUpdateMini(station.id, {
          adventureStation: { ...stationState, kind: 'mining', remaining: resourceCount, damageStage: nextStage, respawnsAt: undefined },
        });
      }
    }, GATHER.impact));
    activityTimersRef.current.push(window.setTimeout(() => {
      strikePending.current = false;
      setStriking(false);
      if (finalHit) onClose();
    }, GATHER.strike));
  };

  const handleActivityEnter = () => {
    if (activityFinishingRef.current) return;
    if (kind === 'fishing') {
      if (fishingPhase === 'bite') pullFishingLine();
      else if (!fishing) startFishing();
      else onNotice(fishingPhase === 'waiting' ? 'A boia ainda está na água. Espere a fisgada e pressione Enter.' : 'A linha está sendo arremessada.');
    } else if (kind === 'mining') {
      strikeMine();
    }
  };

  activityEnterRef.current = handleActivityEnter;

  useEffect(() => {
    const onActivityEnter = () => activityEnterRef.current();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (kind === 'fishing' || kind === 'mining') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      if (!activityFinishingRef.current) handleCloseWithFarewell();
    };
    const onPageHide = () => {
      if (kind !== 'fishing' && kind !== 'mining') return;
      resetPose();
      onClose();
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('rpg-adventure-activity-enter', onActivityEnter);
    window.addEventListener('keydown', onEscape, true);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('rpg-adventure-activity-enter', onActivityEnter);
      window.removeEventListener('keydown', onEscape, true);
    };
  }, [handleCloseWithFarewell, kind, onClose, resetPose]);

  useEffect(() => {
    if (activityStartedRef.current) return;
    activityStartedRef.current = true;
    if (kind === 'fishing') startFishing();
    else if (kind === 'mining' && approachMs > 0) {
      activePoseRef.current = 'mining';
      strikePending.current = true;
      onUpdateMini(actor.id, {
        pose: 'standing', activityTarget: target, activityPose: 'mining',
        activityPhase: 'ready', activityPhaseStartedAt: Date.now(),
      });
      activityTimersRef.current.push(window.setTimeout(() => {
        strikePending.current = false;
        activityEnterRef.current();
      }, approachMs));
    } else if (kind === 'mining') strikeMine();
    // A primeira interação já inicia o arremesso ou o primeiro golpe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, station.id]);

  const craftArmor = (recipe: ArmorRecipe) => {
    const finalGold = Math.max(1, Math.floor(recipe.gold * (1 - bargainDiscount)));
    if (gold < finalGold || recipe.materials.some((material) => countItem(inventory, material.name) < material.quantity)) {
      speakVendor('craft_missing');
      notify('Faltam moedas ou materiais para fabricar essa armadura.');
      return;
    }
    const nextInventory = addInventoryItem(
      takeItems(inventory, recipe.materials),
      {
        name: recipe.name,
        kind: 'armor',
        armorPatch: recipe.armorPatch,
        modelUrl: '/models/quaternius/dungeon/chest_gold.glb',
        description: `${recipe.description} Equipe pela Mochila em personagens modulares.`,
      }
    );
    const quest = advanceStarterQuest({ ...progress, craftingXp: craftingXp + 35 }, 'crafted');
    onUpdateMini(actor.id, {
      gold: gold - finalGold + quest.rewardGold,
      inventory: nextInventory,
      adventureProgress: quest.progress,
      ...survivalPatch(1, 3),
      actionAnim: { kind: 'craft', seq: Date.now() },
    });
    speakVendor('craft_success');
    notify(`Armadura fabricada: ${recipe.name} (${finalGold} ouro). Fabricação +35 XP.${quest.rewardGold ? ' Contrato de Arne completo: +50 ouro!' : ''}`);
  };

  const cookMeat = () => {
    if (countItem(inventory, 'Carne Crua') <= 0) {
      notify('Você precisa de Carne Crua. Cace uma criatura e recolha a carcaça.');
      return;
    }
    const nextInventory = addInventoryItem(
      takeItems(inventory, [{ name: 'Carne Crua', quantity: 1 }]),
      { name: 'Carne Assada', kind: 'misc', foodValue: 45, description: 'Carne cozida na lareira. Recupera bastante fome.' }
    );
    onUpdateMini(actor.id, {
      inventory: nextInventory,
      adventureProgress: { ...progress, craftingXp: craftingXp + 15 },
      ...survivalPatch(1, 2),
      actionAnim: { kind: 'craft', seq: Date.now() },
    });
    notify('Carne assada pronta. Fabricação +15 XP.');
  };

  const tanHide = () => {
    if (countItem(inventory, 'Couro Cru') < 2) {
      speakVendor('tan_missing');
      notify('São necessários 2 Couros Crus. Cace uma criatura e recolha a carcaça.');
      return;
    }
    onUpdateMini(actor.id, {
      inventory: addInventoryItem(takeItems(inventory, [{ name: 'Couro Cru', quantity: 2 }]), {
        name: 'Couro Curtido', kind: 'misc', description: 'Couro tratado na forja, pronto para armaduras.'
      }),
      adventureProgress: { ...progress, craftingXp: craftingXp + 20 },
      ...survivalPatch(1, 3),
      actionAnim: { kind: 'craft', seq: Date.now() },
    });
    speakVendor('tan_success');
    notify('Dois couros crus viraram Couro Curtido. Fabricação +20 XP.');
  };

  const tryBargain = () => {
    if (bargainAttempted) return;
    const charisma = actor.sheet?.stats?.cha ?? 10;
    const modifier = Math.floor((charisma - 10) / 2);
    const persuasionLevel = skillLevel(progress, 'persuasionXp');
    const total = 1 + Math.floor(Math.random() * 20) + modifier + persuasionLevel - 1;
    const success = total >= 15;
    setBargainAttempted(true);
    setBargainDiscount(success ? 0.15 : 0);
    onUpdateMini(actor.id, {
      adventureProgress: { ...progress, persuasionXp: persuasionXp + (success ? 20 : 8) },
      ...survivalPatch(1, 1),
      actionAnim: { kind: 'persuade', seq: Date.now() },
    });
    speakVendor(success ? 'bargain_success' : 'bargain_fail');
    const vendorLabel = activeVendor?.name || (kind === 'blacksmith' ? 'O ferreiro' : 'O mercador');
    notify(success
      ? `${vendorLabel} aceitou o acordo! 15% de vantagem nesta visita. Persuasão +20 XP (teste ${total}).`
      : `${vendorLabel} manteve o preço. Persuasão +8 XP (teste ${total}).`);
  };

  const skillRows = useMemo(() => [
    ['Pesca', skillLevel(progress, 'fishingXp'), fishXp],
    ['Mineração', skillLevel(progress, 'miningXp'), miningXp],
    ['Coleta', skillLevel(progress, 'foragingXp'), foragingXp],
    ['Fabricação', skillLevel(progress, 'craftingXp'), craftingXp],
    ['Caça', skillLevel(progress, 'huntingXp'), huntingXp],
    ['Persuasão', skillLevel(progress, 'persuasionXp'), persuasionXp],
  ], [craftingXp, fishXp, foragingXp, huntingXp, miningXp, persuasionXp, progress]);

  const activityPhase = actor.activityPhase;
  const displayedMiningStage = rockStage(stationState, clock);

  if (kind === 'fishing' || kind === 'mining') {
    const canAct = kind === 'fishing' ? fishingPhase === 'bite'
      : !striking && activityPhase !== 'ready' && displayedMiningStage < GATHER.hits;
    const fishingStatus = fishingPhase === 'bite'
      ? 'Fisgou! Puxe a linha agora.'
      : activityPhase === 'reel'
        ? 'Recolhendo a linha e trazendo o peixe...'
        : activityPhase === 'cast'
          ? 'Arremessando a linha na água...'
          : activityPhase === 'bait'
            ? 'Colocando a isca no anzol...'
            : 'A linha está na água. Aguarde a boia afundar.';
    const miningStatus = displayedMiningStage === GATHER.hits
      ? 'Rocha quebrada! Recolhendo o minério…'
      : activityPhase === 'ready' ? 'Aproximando-se do veio…'
      : striking ? 'Golpe de picareta…'
      : displayedMiningStage === GATHER.hits - 1 ? 'Falta um golpe para quebrar a rocha.'
      : 'Golpeie a rocha com a picareta.';
    return (
      <div className="pointer-events-none fixed bottom-24 right-4 z-[65] w-[min(340px,calc(100vw-2rem))]">
        <section className="pointer-events-auto rounded-xl border border-amber-500/35 bg-[#111720]/95 px-4 py-3 text-stone-100 shadow-[0_12px_40px_rgba(0,0,0,.55)] backdrop-blur-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-lg">{kind === 'fishing' ? '🎣' : '⛏️'}</span>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-amber-100">{kind === 'fishing' ? 'Pescando' : 'Minerando'}</div>
                <div className="truncate text-[11px] text-stone-300">{actor.name}</div>
              </div>
            </div>
            <button type="button" disabled={activityFinishingRef.current} onClick={() => { if (!activityFinishingRef.current) onClose(); }} className="rounded-md px-2 py-1 text-xs text-stone-400 hover:bg-white/10 hover:text-white disabled:opacity-40" aria-label="Parar atividade">Esc</button>
          </div>
          <p role="status" className={fishingPhase === 'bite' ? 'mt-2 text-sm font-bold text-amber-300' : 'mt-2 text-xs leading-relaxed text-stone-200'}>{kind === 'fishing' ? fishingStatus : miningStatus}</p>
          {kind === 'mining' && (
            <div className="mt-2 flex gap-1.5" aria-label={`Dano na rocha ${displayedMiningStage} de ${GATHER.hits}`}>
              {Array.from({ length: GATHER.hits }, (_, index) => (
                <span key={index} className={`h-1.5 flex-1 rounded-full ${index < displayedMiningStage ? 'bg-amber-300' : 'bg-stone-700'}`} />
              ))}
            </div>
          )}
          {canAct && (
            <button type="button" onClick={handleActivityEnter}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-amber-400 px-3 py-1.5 text-sm font-bold text-stone-950 hover:bg-amber-300">
              <kbd className="rounded border border-stone-800/30 px-1.5 text-xs">Enter</kbd>
              {kind === 'fishing' ? 'Puxar linha' : 'Golpear'}
            </button>
          )}
        </section>
      </div>
    );
  }

  const titleIcon = meta.icon;
  const goBack = () => setPage('home');

  return (
    <div className="pointer-events-none fixed bottom-20 sm:bottom-24 right-2 sm:right-4 z-[65] w-[min(460px,calc(100vw-1rem))] sm:w-[min(460px,calc(100vw-2rem))]">
      <section className="pointer-events-auto flex max-h-[min(74dvh,680px)] w-full flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#111720]/95 text-stone-100 shadow-[0_20px_65px_rgba(0,0,0,.62)] backdrop-blur-md">
        <header className="shrink-0 flex items-center justify-between gap-2 border-b border-amber-800/40 bg-gradient-to-r from-[#24251e] to-[#151a22] px-3.5 sm:px-5 py-3 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="grid h-9 w-9 sm:h-10 sm:w-10 shrink-0 place-items-center rounded-xl border border-amber-500/35 bg-amber-950/50 text-amber-300">{titleIcon}</div>
            <div className="min-w-0">
              <h2 className="truncate text-base sm:text-lg font-bold text-amber-100">
                {activeVendor ? activeVendor.name : meta.title}
              </h2>
              <p className="truncate text-xs text-stone-400">
                {isVendorStation
                  ? `${kind === 'blacksmith' ? 'Forja & Negociação' : 'Loja & Negociação'} · ${meta.subtitle}`
                  : `${station.name} · ${meta.subtitle}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="flex items-center gap-1 rounded-lg border border-amber-600/30 bg-black/25 px-2 sm:px-2.5 py-1 text-xs sm:text-sm font-semibold text-amber-200 whitespace-nowrap"><Coins className="h-3.5 w-3.5 sm:h-4 sm:w-4" />{gold}</span>
            <button type="button" onClick={handleCloseWithFarewell} className="rounded-lg p-1.5 sm:p-2 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer" aria-label="Fechar"><X className="h-5 w-5" /></button>
          </div>
        </header>

        {/* Palco do Mercador / Ferreiro com diálogos estilo Resident Evil 4 */}
        {isVendorStation && activeVendor && (
          <div className="shrink-0 border-b border-amber-700/35 bg-gradient-to-br from-[#16131c] via-[#12161f] to-[#0e1218] px-3.5 sm:px-5 py-3 space-y-2.5">
            <div className="flex items-start gap-3 min-w-0">
              <div className="shrink-0 rounded-xl border border-amber-500/45 bg-[#0b0e14] overflow-hidden shadow-lg">
                <ModelPreview3D
                  key={`vendor-stage-${activeVendor.id}`}
                  format={activeVendor.format}
                  assetId={activeVendor.assetId}
                  remoteUrl={activeVendor.remoteUrl}
                  footprint={activeVendor.footprint}
                  scaleMultiplier={1}
                  fixZUp={activeVendor.fixZUp}
                  modelRotX={activeVendor.modelRotX}
                  modelRotY={activeVendor.modelRotY}
                  modelRotZ={activeVendor.modelRotZ}
                  showBase={false}
                  finish={activeVendor.finish}
                  color={activeVendor.color}
                  isPropOnly={false}
                  modularEquipment={activeVendor.modularEquipment}
                  autoRotate={false}
                  sizePx={68}
                  label={activeVendor.name}
                />
              </div>
              <div
                className="min-w-0 flex-1 rounded-xl border border-amber-500/30 bg-black/35 px-3 py-2 cursor-pointer"
                onClick={() => setTypedLength(vendorLine.length)}
                title="Clique para mostrar a fala completa"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300 truncate">
                    {activeVendor.name} · {kind === 'blacksmith' ? 'Mestre da Forja' : 'Mercador'}
                  </span>
                  {bargainDiscount > 0 && (
                    <span className="rounded bg-emerald-500/20 border border-emerald-400/45 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 whitespace-nowrap">
                      ✓ Acordo -15%
                    </span>
                  )}
                </div>
                <p className="text-xs sm:text-[13px] italic leading-relaxed text-[#f2e6c9]">
                  &ldquo;{vendorLine.slice(0, typedLength)}
                  {typedLength < vendorLine.length ? '▌' : ''}&rdquo;
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => speakVendor('chat')}
                className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/35 hover:bg-amber-900/45 px-2.5 py-1 text-[11px] font-semibold text-amber-100 cursor-pointer transition-colors"
              >
                <MessageCircle className="h-3.5 w-3.5 text-amber-300" />
                <span>Conversar</span>
              </button>
              <button
                type="button"
                disabled={bargainAttempted}
                onClick={tryBargain}
                className="flex items-center gap-1.5 rounded-lg border border-violet-400/45 bg-violet-950/40 hover:bg-violet-800/45 px-2.5 py-1 text-[11px] font-semibold text-violet-100 disabled:opacity-60 cursor-pointer transition-colors"
                title="Teste de Persuasão (d20 + Carisma + nível) para conseguir 15% de desconto e bônus nas vendas"
              >
                <Handshake className="h-3.5 w-3.5 text-violet-300" />
                <span>
                  {bargainAttempted
                    ? bargainDiscount > 0
                      ? 'Negociado (+15%)'
                      : 'Preço mantido'
                    : 'Negociar preço'}
                </span>
              </button>
              {onOpenFreeTalk && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFreeTalk(activeVendor);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/35 hover:bg-sky-900/45 px-2.5 py-1 text-[11px] font-semibold text-sky-100 cursor-pointer transition-colors ml-auto"
                  title="Abrir diálogo livre por texto ou microfone com este personagem"
                >
                  <Mic className="h-3.5 w-3.5 text-sky-300" />
                  <span>Falar livre</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden p-3.5 sm:p-5">
          {page !== 'home' && (
            <button type="button" onClick={goBack} className="mb-3 flex w-fit items-center gap-1 text-xs text-stone-400 hover:text-amber-200"><ArrowLeft className="h-3.5 w-3.5" /> Voltar</button>
          )}

          {feedback && <div role="status" className="mb-3 rounded-lg border border-emerald-700/40 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-100">{feedback}</div>}

          {page === 'home' && (
            <>
              <div className="mb-4 grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl border border-stone-700/70 bg-black/20 p-2.5 sm:p-3">
                {skillRows.map(([name, level, xp]) => (
                  <div key={String(name)} className="rounded-lg bg-[#1a222b] px-2.5 py-2 min-w-0">
                    <div className="text-[10px] uppercase tracking-wide text-stone-500 truncate">{name}</div>
                    <div className="mt-0.5 text-sm font-bold text-amber-100 whitespace-nowrap">Nível {level}</div>
                    <div className="text-[10px] text-stone-500">{xp} XP</div>
                  </div>
                ))}
              </div>

              <div className="mb-4 grid gap-3 rounded-xl border border-emerald-900/60 bg-[#111a1b] p-3 sm:grid-cols-2">
                <SurvivalMeter label="Fome" value={survival.hunger} color="bg-amber-400" />
                <SurvivalMeter label="Hidratação" value={survival.hydration ?? 100} color="bg-cyan-400" />
                <SurvivalMeter label="Sono / energia" value={survival.energy} color="bg-sky-400" />
                <div className="text-[11px] text-stone-400 sm:col-span-2">
                  Coma frutas ou peixe pela mochila, beba na taverna e deite em uma cama para recuperar energia.
                  {survival.hunger <= 20 ? ' A fome está baixa; coma logo.' : ''}
                  {(survival.hydration ?? 100) <= 20 ? ' A sede está forte; beba algo.' : ''}
                  {survival.energy <= 20 ? ' Você está exausto; procure uma cama.' : ''}
                </div>
              </div>

              <div className="mb-4 rounded-xl border border-amber-800/40 bg-gradient-to-r from-amber-950/35 to-[#151b22] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="font-semibold text-amber-100">Contrato de Aprendiz de Arne</div>
                  <div className="text-[10px] font-semibold text-amber-300">Recompensa: 50 ouro</div>
                </div>
                <div className="grid gap-1 text-xs text-stone-300 sm:grid-cols-2">
                  {([
                    ['fished', 'Pesque um peixe'],
                    ['sold', 'Venda um item no mercado'],
                    ['mined', 'Extraia minério de ferro'],
                    ['crafted', 'Fabrique uma armadura'],
                  ] as const).map(([step, label]) => (
                    <div key={step} className={starterQuest[step] ? 'text-emerald-300' : 'text-stone-400'}>
                      {starterQuest[step] ? '✓' : '○'} {label}
                    </div>
                  ))}
                </div>
                {starterQuest.rewarded && <div className="mt-2 text-xs font-semibold text-emerald-300">Contrato concluído. O ouro já foi entregue.</div>}
              </div>

              {kind === 'merchant' && <div className="grid gap-3 sm:grid-cols-2">
                <ActivityCard icon={<ShoppingBag />} title="Comprar suprimentos" description="Iscas, ferramentas, materiais e poções." onClick={() => openPage('buy')} />
                <ActivityCard icon={<Coins />} title="Vender mercadorias" description="Troque peixes, frutas e minérios por ouro." onClick={() => openPage('sell')} />
                <div className="rounded-xl border border-violet-800/50 bg-violet-950/25 p-3 sm:col-span-2">
                  <div className="mb-1.5 font-semibold text-violet-100">Negociar com {activeVendor?.name || 'o mercador'}</div>
                  <p className="mb-2.5 text-xs text-stone-400">Teste de Persuasão (d20 + Carisma + nível). Um sucesso melhora compras e vendas em 15% nesta visita.</p>
                  <button type="button" disabled={bargainAttempted} onClick={tryBargain} className="rounded-lg border border-violet-400/40 bg-violet-800/35 px-4 py-2 text-xs sm:text-sm font-bold text-violet-100 hover:bg-violet-700/45 disabled:opacity-50 cursor-pointer">
                    {bargainAttempted ? bargainDiscount ? 'Acordo fechado · 15% de vantagem' : 'Já tentou negociar' : 'Tentar persuadir'}
                  </button>
                </div>
              </div>}
              {kind === 'blacksmith' && <div className="grid gap-3 sm:grid-cols-2">
                <ActivityCard icon={<Hammer />} title="Fabricar armaduras" description="Gaste materiais e ouro para montar equipamento." onClick={() => openPage('craft')} />
                <ActivityCard icon={<ShoppingBag />} title="Comprar materiais" description="Compre couro, tábuas e poções na oficina." onClick={() => openPage('buy')} />
                <ActivityCard icon={<Coins />} title="Vender materiais" description="Venda recursos que sobraram na mochila." onClick={() => openPage('sell')} />
                <div className="rounded-xl border border-violet-800/50 bg-violet-950/25 p-3 sm:col-span-2">
                  <div className="mb-1.5 font-semibold text-violet-100">Negociar com {activeVendor?.name || 'o ferreiro'}</div>
                  <p className="mb-2.5 text-xs text-stone-400">Teste de Persuasão (d20 + Carisma + nível). Um sucesso reduz o custo em ouro da forja e compras em 15%.</p>
                  <button type="button" disabled={bargainAttempted} onClick={tryBargain} className="rounded-lg border border-violet-400/40 bg-violet-800/35 px-4 py-2 text-xs sm:text-sm font-bold text-violet-100 hover:bg-violet-700/45 disabled:opacity-50 cursor-pointer">
                    {bargainAttempted ? bargainDiscount ? 'Acordo fechado · 15% na forja e loja' : 'Já tentou negociar' : 'Tentar persuadir'}
                  </button>
                </div>
              </div>}
              {kind === 'campfire' && <div className="rounded-2xl border border-orange-800/60 bg-gradient-to-br from-orange-950/55 to-[#191c20] p-5">
                <div className="mb-3 flex items-center gap-2 text-orange-200"><Sparkles className="h-5 w-5" /><span className="font-semibold">Cozinhar na fogueira</span></div>
                <p className="mb-4 text-sm text-stone-300">Carne crua recupera pouco. Asse uma unidade para preparar uma refeição que sustenta mais.</p>
                <div className="mb-4 flex items-center justify-between rounded-lg bg-black/25 px-3 py-2 text-sm"><span>Carne Crua na mochila</span><b>{countItem(inventory, 'Carne Crua')}</b></div>
                <button type="button" disabled={countItem(inventory, 'Carne Crua') < 1} onClick={cookMeat} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-orange-500/45 bg-orange-800/35 px-4 py-3 font-bold text-orange-100 hover:bg-orange-700/45 disabled:cursor-not-allowed disabled:opacity-45">Assar 1 carne · +15 XP fabricação</button>
              </div>}
              {kind === 'fruit' && (
                <div className="rounded-2xl border border-emerald-900/70 bg-gradient-to-br from-emerald-950/50 to-[#161c22] p-5">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-emerald-200">
                      <Leaf className="h-5 w-5" />
                      <span className="font-semibold">Frutas Silvestres</span>
                    </div>
                    <span className="rounded-full bg-black/30 px-2.5 py-1 text-xs text-stone-300">{isRespawning ? `Volta em ${respawnSeconds}s` : `${resourceCount} coletas disponíveis`}</span>
                  </div>
                  <p className="mb-5 text-sm text-stone-300">Colha amoras e maçãs para levar na mochila ou vender no mercado.</p>
                  <button type="button" disabled={isRespawning || resourceCount <= 0} onClick={gatherResource} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-800/40 px-4 py-3 font-bold text-emerald-100 hover:bg-emerald-700/45 disabled:cursor-not-allowed disabled:opacity-50">
                    <Leaf className="h-4 w-4" />
                    {isRespawning ? `Esgotado · ${respawnSeconds}s` : 'Colher frutas'}
                  </button>
                </div>
              )}
            </>
          )}

          {page === 'buy' && <div className="grid grid-cols-1 gap-2">
            {SHOP_OFFERS.map((offer) => (
              (() => { const price = Math.max(1, Math.floor(offer.price * (1 - bargainDiscount))); return (
              <div key={offer.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border border-stone-700/70 bg-[#181f28] p-3">
                <div className="min-w-0 flex-1"><div className="font-semibold text-stone-100 text-sm">{offer.name}</div><div className="mt-0.5 text-xs text-stone-400 leading-snug">{offer.description}</div></div>
                <button type="button" disabled={gold < price} onClick={() => buyItem(offer)} className="shrink-0 ml-auto rounded-lg border border-amber-500/35 bg-amber-900/30 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-800/50 disabled:opacity-45 whitespace-nowrap cursor-pointer">{price} ouro · Comprar</button>
              </div>
              ); })()
            ))}
          </div>}

          {page === 'sell' && <div className="space-y-2">
            {inventory.filter((item) => sellPrice(item) > 0).map((item) => (
              <div key={item.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl border border-stone-700/70 bg-[#181f28] p-3">
                <div className="min-w-0 flex-1"><div className="font-semibold text-stone-100 text-sm truncate">{item.name}</div><div className="text-xs text-stone-500">Na mochila: {item.quantity || 1}</div></div>
                <button type="button" onClick={() => sellItem(item)} className="shrink-0 ml-auto rounded-lg border border-emerald-500/35 bg-emerald-900/25 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-800/45 whitespace-nowrap cursor-pointer">Vender 1 · {Math.max(1, Math.floor(sellPrice(item) * (1 + bargainDiscount)))} ouro</button>
              </div>
            ))}
            {inventory.every((item) => sellPrice(item) <= 0) && <EmptyState text="Sua mochila ainda não tem mercadorias para vender. Pesque, minere ou colha frutas pelo mundo." />}
          </div>}

          {page === 'craft' && <div className="grid grid-cols-1 gap-3">
            <article className="flex flex-col rounded-xl border border-orange-800/50 bg-[#181f28] p-4">
              <div className="mb-1 flex items-center gap-2 text-orange-200"><Sparkles className="h-4 w-4" /><h3 className="font-bold">Curtir couro</h3></div>
              <p className="mb-3 text-xs leading-relaxed text-stone-400">Trate pele crua na forja para usar em armaduras de couro.</p>
              <div className="mb-4 text-xs text-stone-300">Couro Cru: {countItem(inventory, 'Couro Cru')} / 2</div>
              <button type="button" disabled={countItem(inventory, 'Couro Cru') < 2} onClick={tanHide} className="mt-auto rounded-lg border border-orange-500/40 bg-orange-800/35 px-3 py-2 text-sm font-bold text-orange-100 hover:bg-orange-700/50 disabled:cursor-not-allowed disabled:opacity-40">Curtir 2 peles</button>
            </article>
            {ARMOR_RECIPES.map((recipe) => {
              const recipeGold = Math.max(1, Math.floor(recipe.gold * (1 - bargainDiscount)));
              const hasMaterials = recipe.materials.every((material) => countItem(inventory, material.name) >= material.quantity);
              const canCraft = hasMaterials && gold >= recipeGold;
              return (
                <article key={recipe.name} className="flex flex-col rounded-xl border border-stone-700/70 bg-[#181f28] p-4">
                  <div className="mb-1 flex items-center gap-2 text-amber-200"><Sparkles className="h-4 w-4" /><h3 className="font-bold">{recipe.name}</h3></div>
                  <p className="mb-3 text-xs leading-relaxed text-stone-400">{recipe.description}</p>
                  <div className="mb-4 space-y-1 text-xs text-stone-300">
                    {recipe.materials.map((material) => <div key={material.name} className="flex justify-between"><span>{material.name}</span><span className={countItem(inventory, material.name) >= material.quantity ? 'text-emerald-300' : 'text-rose-300'}>{countItem(inventory, material.name)} / {material.quantity}</span></div>)}
                    <div className="flex justify-between"><span>Ouro</span><span className={gold >= recipeGold ? 'text-emerald-300' : 'text-rose-300'}>{gold} / {recipeGold}{bargainDiscount > 0 ? ` (desc. de ${recipe.gold})` : ''}</span></div>
                  </div>
                  <button type="button" disabled={!canCraft} onClick={() => craftArmor(recipe)} className="mt-auto rounded-lg border border-amber-500/40 bg-amber-800/35 px-3 py-2 text-sm font-bold text-amber-100 hover:bg-amber-700/50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer">Fabricar armadura</button>
                </article>
              );
            })}
          </div>}
        </div>

        <footer className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-black/15 px-3.5 sm:px-5 py-2.5 sm:py-3 text-[11px] text-stone-500">
          <span className="flex min-w-0 items-center gap-1.5"><Backpack className="h-3.5 w-3.5 shrink-0" />{inventory.length} tipos de item na mochila</span>
          <span className="flex items-center gap-1.5"><Coins className="h-3.5 w-3.5 text-amber-400" />{gold} ouro</span>
        </footer>
      </section>
    </div>
  );
};

const ActivityCard: React.FC<{ icon: React.ReactNode; title: string; description: string; onClick: () => void }> = ({ icon, title, description, onClick }) => (
  <button type="button" onClick={onClick} className="group flex min-h-28 items-start gap-3 rounded-xl border border-stone-700/70 bg-[#182029] p-4 text-left transition hover:border-amber-500/50 hover:bg-[#202830]">
    <span className="mt-0.5 rounded-lg border border-amber-700/30 bg-amber-950/40 p-2 text-amber-300 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
    <span><span className="block font-bold text-stone-100 group-hover:text-amber-100">{title}</span><span className="mt-1 block text-xs leading-relaxed text-stone-400">{description}</span></span>
  </button>
);

const EmptyState: React.FC<{ text: string }> = ({ text }) => (
  <div className="rounded-xl border border-dashed border-stone-700 bg-black/15 p-7 text-center text-sm text-stone-400">{text}</div>
);

const SurvivalMeter: React.FC<{ label: string; value: number; color: string }> = ({ label, value, color }) => (
  <div>
    <div className="mb-1 flex justify-between text-[11px]"><span className="text-stone-300">{label}</span><b className="text-stone-200">{Math.round(value)}%</b></div>
    <div className="h-2 overflow-hidden rounded-full bg-black/50"><div className={`h-full ${color} transition-[width] duration-500`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
  </div>
);

