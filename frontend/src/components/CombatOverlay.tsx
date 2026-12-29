import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Backpack,
  Camera,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Dices,
  Footprints,
  Shield,
  Skull,
  Sparkles,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type { CombatAction, MiniatureData, RoomState, Role, Spell } from '../types/vtt';
import { getCachedMiniPortrait, getMiniPortraitKey, requestMiniPortrait } from '../utils/portraitSnapshot';
import { resolveMiniSheet } from '../utils/sheetTemplates';
import {
  attackRangeCells,
  combatMoveLeft,
  combatMovementSummary,
  controlsCombatant,
} from '../utils/combatTurns';
import { ELEMENTS, SPELLS, SPELL_STATS, usesMagic } from '../utils/archery';

type CombatEntry = NonNullable<RoomState['combat']>['entries'][number];

interface CombatOverlayProps {
  roomState: RoomState;
  role: Role;
  userName: string;
  cinematicCamera: boolean;
  onToggleCinematicCamera: () => void;
  focusTargetId: string | null;
  onSelectFocusTarget: (targetId: string | null) => void;
  selectedSpell?: Spell;
  onSelectSpell?: (spell: Spell) => void;
  onCastSpell?: (attackerId: string, targetId: string | null, spell: Spell) => void;
  onStartManualAim?: () => void;
  onOpenBag?: (miniId: string) => void;
  onRollInitiative: (miniId: string) => void;
  onRollMonstersInitiative: () => void;
  onRollAllInitiative: () => void;
  onEndCombat: () => void;
  onNextTurn: () => void;
  onAimAttack: (
    attackerId: string,
    attack: { name: string; bonus: number; damage: string; attackIndex: number }
  ) => void;
  onQuickAttack?: (
    attackerId: string,
    targetId: string,
    attack: { name: string; bonus: number; damage: string; attackIndex: number }
  ) => void;
  onRollHit: () => void;
  onRollDamage: () => void;
  onCancelAttack: () => void;
  onDeathSave: () => void;
  onAddCombatParticipant?: (miniId: string, enemyOfId?: string) => void;
  onRemoveCombatParticipant?: (miniId: string) => void;
}

type StanceKind = 'offensive' | 'defensive' | 'neutral';

/** Bolinhas de sucesso/falha da salvaguarda contra a morte. */
function DeathSaveDots({
  successes,
  failures,
  size = 'sm',
}: {
  successes: number;
  failures: number;
  size?: 'sm' | 'lg';
}) {
  const dot = size === 'lg' ? 'w-3.5 h-3.5' : 'w-2 h-2';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex gap-0.5" title={`${successes} sucesso(s)`}>
        {[0, 1, 2].map((i) => (
          <span
            key={`s${i}`}
            className={`${dot} rounded-full border border-emerald-400/70 ${
              i < successes ? 'bg-emerald-400' : 'bg-transparent'
            }`}
          />
        ))}
      </span>
      <span className="inline-flex gap-0.5" title={`${failures} falha(s)`}>
        {[0, 1, 2].map((i) => (
          <span
            key={`f${i}`}
            className={`${dot} rounded-full border border-red-500/70 ${
              i < failures ? 'bg-red-500' : 'bg-transparent'
            }`}
          />
        ))}
      </span>
    </span>
  );
}

function bonusText(n: number) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function parseBonus(raw: string | number | undefined): number {
  if (typeof raw === 'number') return raw;
  const m = String(raw || '').match(/[+-]?\s*\d+/);
  return m ? parseInt(m[0].replace(/\s+/g, ''), 10) : 0;
}

function getInitials(name: string): string {
  const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}

function PortraitAvatar({
  mini,
  entry,
  size = 'md',
}: {
  mini?: MiniatureData;
  entry: CombatEntry;
  size?: 'sm' | 'md' | 'lg';
}) {
  const color = mini?.color || (entry.isMonster ? '#be123c' : '#d97706');
  const portraitKey = getMiniPortraitKey(mini);
  const [renderedPortrait, setRenderedPortrait] = useState<string | null>(() =>
    getCachedMiniPortrait(mini)
  );

  useEffect(() => {
    const cached = getCachedMiniPortrait(mini);
    if (cached) {
      setRenderedPortrait(cached);
      return;
    }
    let cancelled = false;
    void requestMiniPortrait(mini).then((url) => {
      if (!cancelled && url) setRenderedPortrait(url);
    });
    return () => {
      cancelled = true;
    };
  }, [portraitKey]);

  const avatarSrc = mini?.format === 'image' ? mini?.remoteUrl : renderedPortrait || undefined;
  const dim =
    size === 'lg'
      ? 'w-12 h-12 text-sm'
      : size === 'sm'
        ? 'w-9 h-9 text-xs'
        : 'w-10 h-10 text-xs';

  return (
    <div
      className={`${dim} relative overflow-hidden rounded-[4px] shrink-0 flex items-center justify-center font-display font-bold text-stone-100 select-none border border-[#d9be83]/50`}
      style={{
        background: `radial-gradient(circle at 50% 30%, ${color}99, #12100d 88%)`,
      }}
    >
      {avatarSrc ? (
        <img
          src={avatarSrc}
          alt={entry.name}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <>
          <span className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] tracking-wider">
            {getInitials(entry.name)}
          </span>
          {entry.isMonster ? (
            <Skull className="w-3 h-3 text-rose-200/80 absolute bottom-0.5 right-0.5" />
          ) : (
            <Shield className="w-3 h-3 text-amber-200/75 absolute bottom-0.5 right-0.5" />
          )}
        </>
      )}
    </div>
  );
}

export default function CombatOverlay(props: CombatOverlayProps) {
  const {
    roomState,
    role,
    userName,
    cinematicCamera,
    onToggleCinematicCamera,
    focusTargetId,
    onSelectFocusTarget,
    selectedSpell = 'fire',
    onSelectSpell,
    onCastSpell,
    onStartManualAim,
    onOpenBag,
  } = props;
  const combat = roomState.combat;
  const active = Boolean(combat?.active);
  const phase = combat?.phase;

  // ---- Faixa cinematográfica "Rodada N · Vez de X" ----
  const [turnBanner, setTurnBanner] = useState<{
    key: string;
    round: number;
    name: string;
    mine: boolean;
  } | null>(null);
  const lastTurnKeyRef = useRef<string>('');
  useEffect(() => {
    if (!active || phase !== 'turns' || !combat?.turn || !combat.turnKey) return;
    if (lastTurnKeyRef.current === combat.turnKey) return;
    lastTurnKeyRef.current = combat.turnKey;
    const mini = roomState.miniatures[combat.turn.miniId];
    setTurnBanner({
      key: combat.turnKey,
      round: combat.round || 1,
      name: mini?.name || 'Combatente',
      mine: role !== 'gm' && controlsCombatant(mini, role, userName),
    });
    const t = window.setTimeout(() => setTurnBanner(null), 2200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, phase, combat?.turnKey]);

  // ---- Resultado do ataque ----
  const action = active ? combat?.action || null : null;
  const [shownAction, setShownAction] = useState<CombatAction | null>(null);
  useEffect(() => {
    if (!action) {
      setShownAction(null);
      return;
    }
    setShownAction(action);
    if (action.stage === 'done') {
      const t = window.setTimeout(() => setShownAction(null), 4500);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [action?.id, action?.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const deathEvent = active ? combat?.deathEvent || null : null;
  const [shownDeath, setShownDeath] = useState<typeof deathEvent>(null);
  useEffect(() => {
    if (!deathEvent || Date.now() - deathEvent.at > 8000) return;
    setShownDeath(deathEvent);
    const t = window.setTimeout(() => setShownDeath(null), 4500);
    return () => window.clearTimeout(t);
  }, [deathEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [targetPickerOpen, setTargetPickerOpen] = useState<boolean>(false);
  const [participantsOpen, setParticipantsOpen] = useState<boolean>(false);
  const [stanceByMini, setStanceByMini] = useState<Record<string, StanceKind>>({});

  const activeMini = combat?.turn ? roomState.miniatures[combat.turn.miniId] : undefined;
  const activeEntry =
    combat && Array.isArray(combat.entries) && combat.entries.length > 0
      ? combat.entries[combat.turnIndex] || combat.entries.find((e) => e.miniId === combat.turn?.miniId)
      : undefined;
  const activeIsMonster = Boolean(activeEntry?.isMonster ?? activeMini?.sheet?.isMonster);

  const canControl =
    active &&
    phase === 'turns' &&
    Boolean(activeMini) &&
    controlsCombatant(activeMini, role, userName);
  const aiActing = Boolean(activeMini?.aiControlled);
  const activeDying = Boolean(
    activeMini &&
      typeof activeMini.hp === 'number' &&
      activeMini.hp <= 0 &&
      activeMini.deathSaves &&
      !activeMini.deathSaves.stable
  );
  const canUseMagic = Boolean(activeMini && usesMagic(activeMini) && onCastSpell);
  const [actionTab, setActionTab] = useState<'spells' | 'attacks'>('attacks');

  useEffect(() => {
    setActionTab(canUseMagic ? 'spells' : 'attacks');
  }, [combat?.turnKey, activeMini?.id, canUseMagic]);

  const moveInfo = combatMovementSummary(roomState);
  const movesLeft = combatMoveLeft(roomState);
  const attacked = (combat?.turn?.attacks || 0) >= 1;

  const sheetAttacks = useMemo(() => {
    if (!activeMini) return [];
    const list = resolveMiniSheet(activeMini).attacks || [];
    if (list.length > 0) return list;
    return [{ name: 'Ataque Básico', bonus: '+3', damage: '1d8+2', range: 1, needsHit: true }];
  }, [activeMini]);

  // Lista de todos os alvos vivos (inimigos primeiro, depois aliados)
  const opponentEntries = useMemo(() => {
    if (!combat?.entries) return [];
    const alive = combat.entries.filter((ent) => {
      if (ent.miniId === activeMini?.id) return false;
      const m = roomState.miniatures[ent.miniId];
      const hp = typeof m?.hp === 'number' ? m.hp : ent.hp;
      return typeof hp !== 'number' || hp > 0;
    });
    const enemies = alive.filter((ent) => {
      const m = roomState.miniatures[ent.miniId];
      return Boolean(ent.isMonster ?? m?.sheet?.isMonster) !== activeIsMonster;
    });
    const allies = alive.filter((ent) => {
      const m = roomState.miniatures[ent.miniId];
      return Boolean(ent.isMonster ?? m?.sheet?.isMonster) === activeIsMonster;
    });
    return [...enemies, ...allies];
  }, [combat?.entries, roomState.miniatures, activeMini?.id, activeIsMonster]);

  // Inimigo padrão mais próximo
  const defaultEnemyEntry = useMemo(() => {
    const enemies = opponentEntries.filter((ent) => {
      const m = roomState.miniatures[ent.miniId];
      return Boolean(ent.isMonster ?? m?.sheet?.isMonster) !== activeIsMonster;
    });
    const pool = enemies.length > 0 ? enemies : opponentEntries;
    if (pool.length === 0) return null;
    if (!activeMini) return pool[0];
    let best = pool[0];
    let bestD2 = Infinity;
    for (const ent of pool) {
      const m = roomState.miniatures[ent.miniId];
      if (!m) continue;
      const d2 = (m.x - activeMini.x) ** 2 + (m.z - activeMini.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = ent;
      }
    }
    return best;
  }, [opponentEntries, activeMini, activeIsMonster, roomState.miniatures]);

  useEffect(() => {
    setTargetPickerOpen(false);
    if (!active || phase !== 'turns') return;
    if (defaultEnemyEntry) {
      onSelectFocusTarget(defaultEnemyEntry.miniId);
    }
  }, [active, phase, combat?.turnIndex, activeMini?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolvedTargetEntry = useMemo(() => {
    if (opponentEntries.length === 0) return null;
    if (focusTargetId) {
      const match = opponentEntries.find((e) => e.miniId === focusTargetId);
      if (match) return match;
    }
    return defaultEnemyEntry;
  }, [opponentEntries, focusTargetId, defaultEnemyEntry]);

  const resolvedTargetMini = resolvedTargetEntry
    ? roomState.miniatures[resolvedTargetEntry.miniId]
    : undefined;

  useEffect(() => {
    if (!active || phase !== 'turns') return;
    if (resolvedTargetEntry && resolvedTargetEntry.miniId !== focusTargetId) {
      onSelectFocusTarget(resolvedTargetEntry.miniId);
    }
  }, [active, phase, resolvedTargetEntry?.miniId]); // eslint-disable-line react-hooks/exhaustive-deps

  const cycleTarget = (delta: number) => {
    if (opponentEntries.length <= 1) return;
    const curIdx = opponentEntries.findIndex((e) => e.miniId === resolvedTargetEntry?.miniId);
    const nextIdx = (Math.max(0, curIdx) + delta + opponentEntries.length) % opponentEntries.length;
    onSelectFocusTarget(opponentEntries[nextIdx].miniId);
  };

  const triggerSkill = (idx: number) => {
    if (!activeMini || attacked || !canControl || aiActing) return;
    const atk = sheetAttacks[idx];
    if (!atk) return;
    const payload = {
      name: atk.name || 'Ataque',
      bonus: parseBonus(atk.bonus),
      damage: atk.damage || '',
      attackIndex: idx,
    };
    if (resolvedTargetMini && props.onQuickAttack) {
      props.onQuickAttack(activeMini.id, resolvedTargetMini.id, payload);
    } else {
      props.onAimAttack(activeMini.id, payload);
    }
  };

  const triggerSpell = (spell: Spell) => {
    if (!activeMini || attacked || !canControl || aiActing || !onCastSpell) return;
    onSelectSpell?.(spell);
    onCastSpell(activeMini.id, resolvedTargetMini?.id || null, spell);
  };

  // Atalhos de teclado durante turnos
  useEffect(() => {
    if (!active || phase !== 'turns') return;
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
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        onToggleCinematicCamera();
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        cycleTarget(-1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        cycleTarget(1);
        return;
      }

      if (!canControl || aiActing || !activeMini) return;

      if ((e.key === 'm' || e.key === 'M') && canUseMagic) {
        e.preventDefault();
        setActionTab((prev) => (prev === 'spells' ? 'attacks' : 'spells'));
        return;
      }

      if (e.code === 'Space') {
        if (activeDying && !combat?.turn?.deathSaveRolled) {
          e.preventDefault();
          props.onDeathSave();
          return;
        }
        if (action && action.attackerId === activeMini.id) {
          if (action.stage === 'hit') {
            e.preventDefault();
            props.onRollHit();
            return;
          }
          if (action.stage === 'damage') {
            e.preventDefault();
            props.onRollDamage();
            return;
          }
        }
      }

      if ((e.key === 'b' || e.key === 'B') && action?.stage === 'hit' && action.attackerId === activeMini.id) {
        e.preventDefault();
        props.onCancelAttack();
        return;
      }

      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        props.onNextTurn();
        return;
      }

      if (!attacked && !action) {
        if (actionTab === 'spells' && canUseMagic) {
          if (/^[1-4]$/.test(e.key)) {
            const spell = ELEMENTS[Number(e.key) - 1];
            if (spell) {
              e.preventDefault();
              triggerSpell(spell);
            }
          }
          return;
        }
        if (e.key === '1' || e.key === 'y' || e.key === 'Y') {
          if (sheetAttacks[0]) {
            e.preventDefault();
            triggerSkill(0);
          }
        } else if (e.key === '2' || e.key === 'x' || e.key === 'X') {
          if (sheetAttacks[1]) {
            e.preventDefault();
            triggerSkill(1);
          }
        } else if (e.key === '3' && sheetAttacks[2]) {
          e.preventDefault();
          triggerSkill(2);
        } else if (e.key === '4' && sheetAttacks[3]) {
          e.preventDefault();
          triggerSkill(3);
        } else if (e.key === '5' && sheetAttacks[4]) {
          e.preventDefault();
          triggerSkill(4);
        } else if (e.key === '6' && sheetAttacks[5]) {
          e.preventDefault();
          triggerSkill(5);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    active,
    phase,
    canControl,
    aiActing,
    activeMini?.id,
    activeDying,
    action?.id,
    action?.stage,
    attacked,
    actionTab,
    canUseMagic,
    sheetAttacks,
    opponentEntries,
    resolvedTargetMini?.id,
  ]);

  if (!active || !combat) return null;

  const rolledCount = combat.entries.filter((e) => e.hasRolled).length;

  // Timeline ordenada a partir do combatente da vez
  const timelineEntries: Array<{ entry: CombatEntry; isCurrent: boolean; orderIndex: number }> = [];
  if (phase === 'turns' && combat.entries.length > 0) {
    const n = combat.entries.length;
    const startIdx = Math.max(0, Math.min(n - 1, combat.turnIndex || 0));
    const countToShow = Math.min(6, n);
    for (let i = 0; i < countToShow; i++) {
      const idx = (startIdx + i) % n;
      timelineEntries.push({
        entry: combat.entries[idx],
        isCurrent: i === 0,
        orderIndex: idx,
      });
    }
  }

  const partyEntries = combat.entries.filter((ent) => {
    const m = roomState.miniatures[ent.miniId];
    return !(ent.isMonster ?? m?.sheet?.isMonster);
  });

  const distToTarget =
    activeMini && resolvedTargetMini
      ? Math.max(
          Math.abs(Math.round(resolvedTargetMini.x) - Math.round(activeMini.x)),
          Math.abs(Math.round(resolvedTargetMini.z) - Math.round(activeMini.z))
        )
      : null;

  const isTrainingBattle = (() => {
    if (!combat?.active) return false;
    if (combat.reason === 'Treino no Boneco') return true;
    const monsters = (combat.entries || []).filter((e) => e.isMonster);
    return (
      monsters.length > 0 &&
      monsters.every((e) => {
        const m = roomState.miniatures[e.miniId];
        return (
          m?.assetId === 'q-home-dummy' ||
          m?.assetId === 'cat:q-home-dummy' ||
          String(m?.remoteUrl || '').includes('training_dummy') ||
          String(m?.name || e.name || '').toLowerCase().includes('boneco de treino')
        );
      })
    );
  })();

  const leaveBattleLabel =
    role === 'gm'
      ? 'Encerrar Combate'
      : isTrainingBattle
        ? 'Sair do Treino'
        : 'Fugir da Batalha';
  const currentStance: StanceKind = activeMini ? stanceByMini[activeMini.id] || 'neutral' : 'neutral';
  const cycleStance = () => {
    if (!activeMini) return;
    setStanceByMini((prev) => {
      const cur = prev[activeMini.id] || 'neutral';
      const next: StanceKind =
        cur === 'neutral' ? 'offensive' : cur === 'offensive' ? 'defensive' : 'neutral';
      return { ...prev, [activeMini.id]: next };
    });
  };
  const stanceLabel = (st: StanceKind) =>
    st === 'offensive' ? 'Ofensiva' : st === 'defensive' ? 'Defensiva' : 'Neutra';

  const inCombatIds = new Set(combat.entries.map((e) => e.miniId || e.id));
  const combatSceneId = combat.sceneId || roomState.activeSceneId || 'scene-default';
  const primaryHeroId =
    combat.entries.find((e) => !e.isMonster && !roomState.miniatures[e.miniId]?.aiControlled)?.miniId ||
    combat.entries[0]?.miniId;
  const sceneActors = Object.values(roomState.miniatures || {})
    .filter((m) => {
      if (!m?.id || m.isPropOnly || m.dead) return false;
      if (typeof m.hp === 'number' && m.hp <= 0) return false;
      const mScene = m.sceneId || roomState.activeSceneId || 'scene-default';
      if (mScene !== combatSceneId) return false;
      const dummySig = `${m.name || ''} ${m.assetId || ''} ${m.remoteUrl || ''}`.toLowerCase();
      const isDummy =
        dummySig.includes('training_dummy') ||
        dummySig.includes('q-home-dummy') ||
        dummySig.includes('boneco de treino');
      if (isDummy && !inCombatIds.has(m.id)) return false;
      return true;
    })
    .sort((a, b) => {
      const aIn = inCombatIds.has(a.id) ? 0 : 1;
      const bIn = inCombatIds.has(b.id) ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
      return a.name.localeCompare(b.name);
    });
  const bystandersCount = sceneActors.filter((m) => !inCombatIds.has(m.id)).length;

  const targetIsAlly = Boolean(
    resolvedTargetMini &&
      Boolean(resolvedTargetEntry?.isMonster ?? resolvedTargetMini.sheet?.isMonster) === activeIsMonster
  );

  return (
    <>
      {/* ========================================================================
          FASE 1: ROLAGEM DE INICIATIVA (Dragonwilds)
         ======================================================================== */}
      {phase === 'initiative' && (
        <div className="fixed top-16 left-4 z-40 w-[min(92vw,380px)] max-h-[76vh] flex flex-col dw-combat-panel text-stone-100 pointer-events-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#d9be83]/25">
            <div className="flex items-center gap-2.5">
              <Swords className="w-4 h-4 text-[#e7c678]" />
              <div>
                <div className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#f3dfb0]">
                  Iniciativa de Combate
                </div>
                <div className="text-[11px] text-stone-400">
                  {rolledCount}/{combat.entries.length} rolaram · d20 + bônus
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={props.onEndCombat}
              title={leaveBattleLabel}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-rose-500/45 bg-rose-950/60 text-[11px] text-rose-200 hover:bg-rose-900/75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{role === 'gm' ? 'Cancelar' : 'Sair'}</span>
            </button>
          </div>

          {combat.reason && (
            <p className="px-4 pt-2.5 text-xs font-semibold text-rose-300">⚔️ {combat.reason}</p>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
            {combat.entries.map((entry) => {
              const mini = roomState.miniatures[entry.miniId];
              const mine =
                controlsCombatant(mini, role, userName) && (role === 'gm' || !entry.isMonster);
              return (
                <div
                  key={entry.id || entry.miniId}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded ${
                    entry.isMonster ? 'dw-combat-row-enemy' : 'dw-combat-row-ally'
                  }`}
                >
                  <PortraitAvatar mini={mini} entry={entry} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="font-display text-xs font-bold truncate text-stone-100">
                      {entry.name}
                    </div>
                    <div className="text-[10px] text-stone-400">
                      Iniciativa {bonusText(entry.bonus || 0)}
                    </div>
                  </div>
                  {entry.hasRolled ? (
                    <div className="text-right">
                      <div className="font-display text-lg font-bold text-[#f3d487] leading-none">
                        {entry.initiative}
                      </div>
                      <div className="text-[10px] font-mono text-stone-400">
                        {entry.roll}
                        {bonusText(entry.bonus || 0)}
                      </div>
                    </div>
                  ) : mine ? (
                    <button
                      type="button"
                      onClick={() => props.onRollInitiative(entry.miniId)}
                      className="dw-btn-primary flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold cursor-pointer animate-pulse"
                    >
                      <Dices className="w-3.5 h-3.5" />
                      d20{bonusText(entry.bonus || 0)}
                    </button>
                  ) : (
                    <span className="text-[10px] italic text-stone-500">aguardando…</span>
                  )}
                </div>
              );
            })}
          </div>

          {role === 'gm' && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-2.5 border-t border-[#d9be83]/20">
              <button
                type="button"
                onClick={() => setParticipantsOpen((v) => !v)}
                className={`dw-btn flex items-center gap-1 px-2.5 py-1.5 text-[11px] cursor-pointer ${
                  participantsOpen ? 'border-[#e7c678]/75 text-[#f5dfa6]' : ''
                }`}
                title="Escolher quem participa ou fica de fora desta batalha"
              >
                <Users className="w-3 h-3" />
                <span>Participantes{bystandersCount > 0 ? ` (+${bystandersCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={props.onRollMonstersInitiative}
                className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded border border-rose-500/45 bg-rose-950/50 text-rose-200 hover:bg-rose-900/65 cursor-pointer"
              >
                <Skull className="w-3 h-3" /> Rolar NPCs
              </button>
              <button
                type="button"
                onClick={props.onRollAllInitiative}
                className="dw-btn-primary ml-auto flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5" /> Iniciar Batalha
              </button>
            </div>
          )}
        </div>
      )}

      {/* Chamada central para o jogador rolar a iniciativa */}
      {phase === 'initiative' &&
        role !== 'gm' &&
        (() => {
          const mineToRoll = combat.entries.filter(
            (e) =>
              !e.hasRolled &&
              !e.isMonster &&
              controlsCombatant(roomState.miniatures[e.miniId], role, userName)
          );
          if (!mineToRoll.length) return null;
          return (
            <div className="fixed left-1/2 top-[30%] z-[58] -translate-x-1/2 w-[min(92vw,390px)] dw-combat-panel px-6 py-5 text-center">
              <div className="font-display text-[11px] uppercase tracking-[0.35em] text-[#e7c678]">
                Prepare-se para a Batalha
              </div>
              {combat.reason && <div className="mt-1 text-xs text-rose-300">{combat.reason}</div>}
              <div className="mt-1 font-display text-xl font-bold text-stone-100">
                Role sua Iniciativa
              </div>
              <div className="mt-4 flex flex-col gap-2">
                {mineToRoll.map((entry) => (
                  <button
                    key={entry.miniId}
                    type="button"
                    onClick={() => props.onRollInitiative(entry.miniId)}
                    className="dw-btn-primary flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold cursor-pointer animate-pulse"
                  >
                    <Dices className="w-5 h-5" />
                    {entry.name}: d20{bonusText(entry.bonus || 0)}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

      {/* Painel do Mestre para escolher participantes */}
      {role === 'gm' && participantsOpen && (
        <div className="fixed top-16 left-[min(404px,46vw)] z-[62] w-[min(92vw,340px)] max-h-[70vh] flex flex-col dw-combat-panel text-stone-100 pointer-events-auto">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#d9be83]/25">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#e7c678]" />
              <div>
                <div className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#f3dfb0]">
                  Participantes da Batalha
                </div>
                <div className="text-[10px] text-stone-400">
                  Mestre decide quem entra ou fica de fora
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setParticipantsOpen(false)}
              className="p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {sceneActors.map((actor) => {
              const joined = inCombatIds.has(actor.id);
              const rel =
                primaryHeroId && actor.id !== primaryHeroId
                  ? actor.relationships?.[primaryHeroId]
                  : undefined;
              const trustText = rel
                ? `${rel.attitude} (${rel.trust >= 0 ? `+${rel.trust}` : rel.trust})`
                : null;
              return (
                <div
                  key={actor.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border ${
                    joined
                      ? 'border-[#d9be83]/45 bg-[#1b1712]/95'
                      : 'border-stone-700/60 bg-stone-900/80 opacity-85'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate text-stone-100">
                      {actor.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-stone-400">
                      <span>
                        {actor.sheet?.isMonster
                          ? 'Monstro'
                          : actor.aiControlled
                            ? 'NPC'
                            : 'Jogador'}
                      </span>
                      {trustText && (
                        <span
                          className={
                            (rel?.trust ?? 0) <= -12
                              ? 'text-rose-300'
                              : (rel?.trust ?? 0) >= 15
                                ? 'text-emerald-300'
                                : 'text-stone-400'
                          }
                        >
                          · {trustText}
                        </span>
                      )}
                    </div>
                  </div>
                  {joined ? (
                    <button
                      type="button"
                      onClick={() => props.onRemoveCombatParticipant?.(actor.id)}
                      disabled={combat.entries.length <= 1}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/45 bg-rose-950/70 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/80 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <UserMinus className="w-3 h-3" /> Sair
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => props.onAddCombatParticipant?.(actor.id, primaryHeroId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-500/50 bg-emerald-950/70 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-900/80 cursor-pointer shrink-0"
                    >
                      <UserPlus className="w-3 h-3" /> Entrar
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================
          FASE 2: COMBATE ATIVO (Layout Dragonwilds Limpo + Magias + Limite de Turno)
         ======================================================================== */}
      {phase === 'turns' && (
        <>
          {/* 1. ORDEM DE TURNO (Topo-Esquerdo, alto contraste sobre qualquer terreno) */}
          <div className="fixed top-[102px] left-4 z-40 flex flex-col items-start pointer-events-auto select-none">
            <div className="mb-2 flex items-center gap-2">
              <div className="dw-hud-pill flex items-center gap-2 px-3 py-1 text-[11px] font-display font-bold uppercase tracking-[0.18em] text-[#f5dfa6]">
                <Swords className="w-3.5 h-3.5 text-[#e7c678]" />
                <span>Ordem de Turno</span>
                <span className="text-[#d9be83]/45">◇</span>
                <span className="text-amber-300">Rodada {combat.round || 1}</span>
              </div>
              {role === 'gm' && (
                <button
                  type="button"
                  onClick={() => setParticipantsOpen((v) => !v)}
                  title="Adicionar ou remover participantes da batalha"
                  className={`dw-hud-pill flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider cursor-pointer ${
                    participantsOpen ? 'border-[#f3d487] text-[#f5dfa6]' : 'text-stone-200 hover:text-[#f5dfa6]'
                  }`}
                >
                  <Users className="w-3 h-3" />
                  <span>
                    {combat.entries.length}/{sceneActors.length}
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              {timelineEntries.map(({ entry, isCurrent }, idx) => {
                const mini = roomState.miniatures[entry.miniId];
                const hp = typeof mini?.hp === 'number' ? mini.hp : entry.hp;
                const maxHp = typeof mini?.maxHp === 'number' ? mini.maxHp : entry.maxHp;
                const pct =
                  typeof hp === 'number' && typeof maxHp === 'number' && maxHp > 0
                    ? Math.max(0, Math.min(100, (hp / maxHp) * 100))
                    : 100;
                const down = typeof hp === 'number' && hp <= 0;
                const isFocusedTarget = resolvedTargetEntry?.miniId === entry.miniId;
                const isClickableTarget = !down && entry.miniId !== activeMini?.id;
                const isMyTurn = isCurrent && canControl && !aiActing;

                return (
                  <button
                    key={`${entry.miniId}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (isClickableTarget) onSelectFocusTarget(entry.miniId);
                    }}
                    title={`${idx + 1}º na ordem · ${entry.name}${
                      typeof hp === 'number' ? ` · ${hp}/${maxHp} PV` : ''
                    }${isClickableTarget ? ' — clique para focar alvo' : ''}`}
                    className={`relative flex items-center gap-2.5 rounded-[5px] px-2.5 py-1.5 text-left transition-all ${
                      isClickableTarget ? 'cursor-pointer hover:translate-x-1' : 'cursor-default'
                    } ${down ? 'opacity-45 grayscale' : ''} ${
                      isCurrent
                        ? 'dw-combat-card dw-combat-card-active w-[244px]'
                        : entry.isMonster
                          ? `dw-combat-row-enemy w-[226px] border-l-[3px] ${
                              isFocusedTarget
                                ? 'border-l-[#fb7185] ring-1 ring-rose-400/75'
                                : 'border-l-rose-500/80'
                            }`
                          : `dw-combat-row-ally w-[226px] border-l-[3px] ${
                              isFocusedTarget
                                ? 'border-l-[#f3d487] ring-1 ring-[#f3d487]/60'
                                : 'border-l-sky-400/65'
                            }`
                    }`}
                  >
                    <PortraitAvatar mini={mini} entry={entry} size={isCurrent ? 'lg' : 'sm'} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-[9px] font-display font-bold uppercase tracking-[0.15em] ${
                            isCurrent
                              ? 'text-[#f5d88b]'
                              : entry.isMonster
                                ? 'text-rose-300'
                                : 'text-sky-300'
                          }`}
                        >
                          {isCurrent
                            ? isMyTurn
                              ? '1º · Sua Vez'
                              : '1º · Agindo'
                            : `${idx + 1}º · ${entry.isMonster ? 'Inimigo' : 'Aliado'}`}
                        </span>
                        {typeof hp === 'number' && typeof maxHp === 'number' && (
                          <span className="font-mono text-[10px] text-stone-200 tabular-nums shrink-0">
                            {hp}/{maxHp}
                          </span>
                        )}
                      </div>
                      <div
                        className={`font-display text-xs font-bold truncate leading-snug ${
                          isCurrent
                            ? 'text-[#fff4d4]'
                            : entry.isMonster
                              ? 'text-rose-100'
                              : 'text-stone-100'
                        }`}
                      >
                        {entry.name}
                      </div>
                      <div className="mt-1 h-[4px] w-full rounded-full bg-black/75 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            entry.isMonster
                              ? 'bg-gradient-to-r from-rose-700 to-rose-400'
                              : 'bg-gradient-to-r from-[#b9382c] via-[#e56b4e] to-[#f5b971]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    {isCurrent && (
                      <span className="text-[#f5d88b] text-xs font-bold shrink-0">✦</span>
                    )}
                    {isFocusedTarget && !isCurrent && (
                      <Crosshair className="w-4 h-4 text-rose-300 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. BARRA SUPERIOR DO ALVO FOCADO (Estilo Boss Dragonwilds, nome completo legível) */}
          {resolvedTargetEntry && resolvedTargetMini && (
            <div className="fixed top-[66px] left-1/2 -translate-x-1/2 z-30 w-[min(92vw,490px)] pointer-events-auto select-none">
              <div className="dw-combat-panel relative flex items-center gap-2.5 px-3.5 py-2">
                {opponentEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => cycleTarget(-1)}
                    title="Alvo anterior (←)"
                    className="p-1.5 rounded border border-[#d9be83]/30 bg-black/40 text-[#e7c678] hover:border-[#f3d487] hover:text-white cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-display font-bold uppercase tracking-wider shrink-0 ${
                          targetIsAlly
                            ? 'bg-sky-950/90 text-sky-200 border border-sky-400/40'
                            : 'bg-rose-950/90 text-rose-200 border border-rose-500/40'
                        }`}
                      >
                        {targetIsAlly ? 'Aliado' : 'Alvo'}
                      </span>
                      <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#fae6b4] truncate">
                        {resolvedTargetMini.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] text-stone-300 shrink-0">
                      <span className="px-1.5 py-0.5 rounded bg-black/55 border border-[#d9be83]/25">
                        CA {resolveMiniSheet(resolvedTargetMini).ac}
                      </span>
                      {distToTarget !== null && (
                        <span className="px-1.5 py-0.5 rounded bg-black/55 border border-sky-400/30 text-sky-200">
                          {distToTarget} {distToTarget === 1 ? 'casa' : 'casas'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <div className="relative flex-1 h-2.5 rounded-full bg-black/80 border border-[#d9be83]/35 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#7f1d1d] via-[#be123c] to-[#f43f5e] transition-all duration-300"
                        style={{
                          width: `${Math.max(
                            0,
                            Math.min(
                              100,
                              ((resolvedTargetMini.hp || 0) /
                                Math.max(1, resolvedTargetMini.maxHp || 1)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="font-mono text-xs font-bold text-rose-100 tabular-nums shrink-0">
                      {resolvedTargetMini.hp}/{resolvedTargetMini.maxHp} PV
                    </span>
                  </div>
                </div>
                {opponentEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => cycleTarget(1)}
                    title="Próximo alvo (→)"
                    className="p-1.5 rounded border border-[#d9be83]/30 bg-black/40 text-[#e7c678] hover:border-[#f3d487] hover:text-white cursor-pointer shrink-0"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. PAINEL DE COMANDO DO TURNO (Direita-Inferior, acima dos cartões do grupo — Dragonwilds) */}
          {activeMini && canControl && !aiActing && (
            <div className="fixed right-4 bottom-[126px] z-[45] pointer-events-auto select-none w-[min(92vw,428px)]">
              {activeDying ? (
                /* Salvaguarda contra a Morte */
                <div className="dw-combat-panel border-rose-400/60 p-4 space-y-3">
                  <div className="font-display text-sm font-bold uppercase tracking-[0.16em] text-rose-200">
                    À Beira da Morte — {activeMini.name}
                  </div>
                  <p className="text-xs text-stone-300 leading-relaxed">
                    Role d20: <span className="text-emerald-300 font-semibold">10+</span> sucesso ·{' '}
                    <span className="text-rose-300 font-semibold">3 falhas</span> morre ·{' '}
                    <span className="text-amber-300 font-semibold">20 natural</span> levanta com 1 PV.
                  </p>
                  <div className="flex justify-center">
                    <DeathSaveDots
                      successes={activeMini.deathSaves?.successes || 0}
                      failures={activeMini.deathSaves?.failures || 0}
                      size="lg"
                    />
                  </div>
                  {combat.turn?.deathSaveRolled ? (
                    <div className="text-center text-xs text-stone-400 italic">
                      Salvaguarda rolada…
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={props.onDeathSave}
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded border border-rose-300/70 bg-gradient-to-r from-rose-800 via-rose-700 to-rose-800 hover:brightness-110 font-display text-xs font-bold uppercase tracking-[0.16em] text-white cursor-pointer"
                    >
                      <Skull className="w-4 h-4" /> [Espaço] Rolar Salvaguarda
                    </button>
                  )}
                </div>
              ) : action && action.stage !== 'done' && action.attackerId === activeMini.id ? (
                /* Rolagem de Acerto / Dano estilo Dragonwilds */
                <div className="flex flex-col items-stretch gap-2">
                  <button
                    type="button"
                    onClick={action.stage === 'hit' ? props.onRollHit : props.onRollDamage}
                    className="dw-combat-panel dw-combat-card-active px-4 py-4 text-left cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[#d9be83]/25 pb-2">
                      <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-[#fae6b4] truncate">
                        {action.attackName}
                      </span>
                      <span className="text-xs font-mono text-rose-300 shrink-0">
                        → {action.targetName}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <span className="w-10 h-10 rounded-full border-2 border-[#f2d080] bg-black/75 flex items-center justify-center text-[#fae6b4] shrink-0 group-hover:scale-105 transition-transform">
                        <Dices className="w-5 h-5" />
                      </span>
                      <div>
                        <div className="font-display text-xs font-bold uppercase tracking-[0.14em] text-white">
                          {action.stage === 'hit'
                            ? `[Espaço] Rolar Acerto · d20${bonusText(action.bonus)}`
                            : `[Espaço] Rolar Dano · ${action.damage}`}
                        </div>
                        <div className="text-xs text-stone-300 mt-0.5">
                          {action.stage === 'hit'
                            ? `Contra Classe de Armadura ${action.targetAc}`
                            : action.crit
                              ? 'Acerto Crítico! Dados de dano dobrados!'
                              : 'Confirme o golpe no alvo'}
                        </div>
                      </div>
                    </div>
                  </button>
                  {action.stage === 'hit' && (
                    <button
                      type="button"
                      onClick={props.onCancelAttack}
                      className="self-end dw-hud-pill px-3 py-1 text-[11px] text-stone-300 hover:text-white cursor-pointer"
                    >
                      <kbd className="dw-kbd mr-1">B</kbd> Voltar / Trocar Ataque
                    </button>
                  )}
                </div>
              ) : (
                /* Painel Principal de Combate (Deslocamento + Magias / Armas + Ações Rápidas) */
                <div className="dw-combat-panel overflow-visible">
                  {/* Cabeçalho do Turno + Limite de Caminhada Sempre Visível */}
                  <div className="px-3.5 pt-3 pb-2.5 border-b border-[#d9be83]/20">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rotate-45 bg-[#e7c678] shrink-0" />
                        <span className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#f5dfa6] truncate">
                          Sua Vez · {activeMini.name}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shrink-0 ${
                          attacked
                            ? 'bg-stone-800/90 text-stone-400 border border-stone-600/50'
                            : 'bg-amber-950/75 text-[#f5d88b] border border-[#e7c678]/45'
                        }`}
                      >
                        {attacked ? 'Ação usada' : '1 ação pronta'}
                      </span>
                    </div>

                    {/* Medidor de Limite de Caminhada do Turno */}
                    {moveInfo && moveInfo.moveMax > 0 && (
                      <div className="mt-2 rounded border border-[#d9be83]/25 bg-black/45 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="flex items-center gap-1.5 font-semibold text-stone-200">
                            <Footprints
                              className={`w-3.5 h-3.5 ${
                                moveInfo.exhausted ? 'text-amber-400' : 'text-[#e7c678]'
                              }`}
                            />
                            <span>Limite de Caminhada</span>
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              moveInfo.exhausted
                                ? 'text-amber-300'
                                : moveInfo.movesLeft <= 2
                                  ? 'text-amber-200'
                                  : 'text-[#f5dfa6]'
                            }`}
                          >
                            {moveInfo.movesLeft}/{moveInfo.moveMax}{' '}
                            {moveInfo.moveMax === 1 ? 'casa' : 'casas'}
                          </span>
                        </div>
                        {moveInfo.moveMax <= 12 ? (
                          <div className="mt-1.5 flex items-center gap-1">
                            {Array.from({ length: moveInfo.moveMax }).map((_, i) => {
                              const available = i < moveInfo.movesLeft;
                              return (
                                <span
                                  key={i}
                                  className={`h-1.5 flex-1 rounded-full transition-all duration-200 ${
                                    available
                                      ? 'bg-gradient-to-r from-[#d4a447] to-[#f5dfa6] shadow-[0_0_6px_rgba(231,198,120,0.45)]'
                                      : 'bg-stone-800/90 border border-stone-700/50'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <div className="mt-1.5 h-1.5 w-full rounded-full bg-stone-800/90 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-[#d4a447] to-[#f5dfa6] transition-all duration-200"
                              style={{ width: `${moveInfo.pct}%` }}
                            />
                          </div>
                        )}
                        <div className="mt-1 text-[10px] text-stone-400">
                          {moveInfo.exhausted
                            ? 'Limite atingido neste turno — volte ao ponto inicial ou passe a vez.'
                            : 'WASD ou clique no chão · a borda dourada no mapa mostra até onde você alcança.'}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Abas Magias / Armas quando o personagem pode conjurar */}
                  {canUseMagic && !attacked && (
                    <div className="flex items-center gap-1.5 px-3.5 pt-2.5">
                      <button
                        type="button"
                        onClick={() => setActionTab('spells')}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-display font-bold uppercase tracking-[0.12em] border transition-all cursor-pointer ${
                          actionTab === 'spells'
                            ? 'border-[#e7c678]/80 bg-[#2a2114]/95 text-[#fae6b4] shadow-[0_0_12px_rgba(231,198,120,0.2)]'
                            : 'border-[#d9be83]/20 bg-black/35 text-stone-400 hover:text-stone-200 hover:border-[#d9be83]/45'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5 text-[#f3d487]" />
                        <span>Magias</span>
                        <span className="text-[10px] font-mono opacity-75">(4)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionTab('attacks')}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-display font-bold uppercase tracking-[0.12em] border transition-all cursor-pointer ${
                          actionTab === 'attacks'
                            ? 'border-[#e7c678]/80 bg-[#2a2114]/95 text-[#fae6b4] shadow-[0_0_12px_rgba(231,198,120,0.2)]'
                            : 'border-[#d9be83]/20 bg-black/35 text-stone-400 hover:text-stone-200 hover:border-[#d9be83]/45'
                        }`}
                      >
                        <Swords className="w-3.5 h-3.5 text-amber-300" />
                        <span>Armas</span>
                        <span className="text-[10px] font-mono opacity-75">({sheetAttacks.length})</span>
                      </button>
                      <kbd className="dw-kbd text-[10px] shrink-0" title="Alternar Magias / Armas">
                        M
                      </kbd>
                    </div>
                  )}

                  {/* Corpo: Magias, Armas ou Estado "Ação Concluída" */}
                  <div className="p-3">
                    {attacked ? (
                      <div className="space-y-2.5 text-center py-1">
                        <div className="font-display text-xs font-bold uppercase tracking-[0.16em] text-[#f5d88b]">
                          Ação de Ataque Concluída
                        </div>
                        <p className="text-xs text-stone-300">
                          {moveInfo && moveInfo.movesLeft > 0
                            ? `Você ainda pode andar até ${moveInfo.movesLeft} ${
                                moveInfo.movesLeft === 1 ? 'casa' : 'casas'
                              } ou finalizar o turno.`
                            : 'Finalize seu turno para passar a vez ao próximo combatente.'}
                        </p>
                        <button
                          type="button"
                          onClick={props.onNextTurn}
                          className="dw-btn-primary w-full py-2.5 font-display text-xs font-bold uppercase tracking-[0.16em] cursor-pointer"
                        >
                          [P] Passar Turno ▸
                        </button>
                      </div>
                    ) : actionTab === 'spells' && canUseMagic ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          {ELEMENTS.map((spell, idx) => {
                            const info = SPELLS[spell];
                            const stat = SPELL_STATS[spell];
                            const isSelected = selectedSpell === spell;
                            const outOfRange = distToTarget !== null && distToTarget > stat.range;
                            return (
                              <button
                                key={spell}
                                type="button"
                                onClick={() => triggerSpell(spell)}
                                className={`group relative flex flex-col gap-1 rounded-[5px] border px-3 py-2.5 text-left transition-all cursor-pointer ${
                                  isSelected
                                    ? 'border-[#f3d487]/85 bg-[#251e15]/95 shadow-[0_0_16px_rgba(231,198,120,0.2)]'
                                    : 'border-[#d9be83]/30 bg-[#151310]/90 hover:border-[#f3d487]/75 hover:bg-[#211b14]/95'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="flex items-center gap-1.5 min-w-0">
                                    <svg
                                      width="16"
                                      height="16"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke={info.color}
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="shrink-0"
                                    >
                                      <path d={info.icon} />
                                    </svg>
                                    <span
                                      className="font-display text-xs font-bold uppercase tracking-[0.1em] truncate"
                                      style={{ color: info.color }}
                                    >
                                      {info.name}
                                    </span>
                                  </span>
                                  <kbd className="dw-kbd text-[10px] shrink-0">{idx + 1}</kbd>
                                </div>
                                <div className="text-[11px] text-stone-200 leading-tight">
                                  {info.hint}
                                </div>
                                <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-stone-400">
                                  <span>{stat.detail}</span>
                                  {outOfRange && (
                                    <span className="text-amber-400 font-sans font-semibold">
                                      Longe
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-stone-400">
                          <span className="truncate">
                            {resolvedTargetMini
                              ? `Alvo: ${resolvedTargetMini.name}`
                              : 'Lança à frente'}
                          </span>
                          {onStartManualAim && (
                            <button
                              type="button"
                              onClick={onStartManualAim}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#d9be83]/35 bg-black/45 text-[10px] font-semibold text-[#f3dfb0] hover:border-[#f3d487] cursor-pointer shrink-0"
                            >
                              <Crosshair className="w-3 h-3" />
                              Mirar livre
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-[225px] overflow-y-auto pr-0.5">
                        {sheetAttacks.map((atk, idx) => {
                          const bonus = parseBonus(atk.bonus);
                          const range = attackRangeCells(atk);
                          const inRange =
                            distToTarget === null ||
                            distToTarget <= range + Math.max(0, movesLeft ?? 0);
                          return (
                            <button
                              key={`atk-${atk.name}-${idx}`}
                              type="button"
                              onClick={() => triggerSkill(idx)}
                              className="w-full group flex items-start gap-2.5 rounded-[5px] border border-[#d9be83]/35 bg-[#161411]/95 px-3 py-2.5 text-left transition-all hover:border-[#f3d487]/85 hover:bg-[#241d15]/95 cursor-pointer"
                            >
                              <kbd className="dw-kbd mt-0.5 text-[11px] shrink-0">{idx + 1}</kbd>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-display text-xs sm:text-[13px] font-bold uppercase tracking-[0.08em] text-[#faf1da] leading-snug">
                                    {atk.name || 'Ataque'}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-black/65 border border-sky-400/40 text-[10px] font-mono text-sky-200 shrink-0">
                                    {atk.needsHit !== false ? bonusText(bonus) : 'AUTO'}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-stone-300">
                                  <span>
                                    Dano{' '}
                                    <span className="text-[#f3d487] font-semibold">
                                      {atk.damage || '1d6'}
                                    </span>
                                    {' · '}
                                    Alcance{' '}
                                    <span className="text-sky-300">
                                      {range} {range === 1 ? 'casa' : 'casas'}
                                    </span>
                                  </span>
                                  {!inRange && (
                                    <span className="text-amber-400 font-semibold text-[10px]">
                                      Aproxime-se
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Barra Tática Compacta Inferior do Painel */}
                  <div className="relative flex flex-wrap items-center gap-1.5 px-3 py-2 border-t border-[#d9be83]/20 bg-black/35">
                    {onOpenBag && (
                      <button
                        type="button"
                        onClick={() => onOpenBag(activeMini.id)}
                        className="dw-btn flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                        title={
                          targetIsAlly && resolvedTargetMini
                            ? `Dar item para ${resolvedTargetMini.name}`
                            : 'Abrir Bolsa / Poções (I)'
                        }
                      >
                        <Backpack className="w-3.5 h-3.5 text-[#e7c678]" />
                        <span>{targetIsAlly ? 'Dar Item' : 'Bolsa'}</span>
                        <kbd className="dw-kbd text-[9px]">I</kbd>
                      </button>
                    )}

                    {!attacked && opponentEntries.length > 0 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setTargetPickerOpen((prev) => !prev)}
                          className={`dw-btn flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                            targetPickerOpen ? 'border-[#f3d487] text-[#fae6b4]' : ''
                          }`}
                        >
                          <Crosshair className="w-3.5 h-3.5 text-rose-300" />
                          <span>Alvo</span>
                          <span className="font-mono text-[10px] text-[#d9be83]">
                            ({opponentEntries.length})
                          </span>
                        </button>

                        {targetPickerOpen && (
                          <div className="absolute bottom-full left-0 mb-2 z-[70] w-[272px] dw-combat-panel p-2">
                            <div className="mb-1.5 flex items-center justify-between border-b border-[#d9be83]/25 pb-1.5 px-1">
                              <span className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#f0d58c]">
                                ✦ Escolher Alvo
                              </span>
                              <button
                                type="button"
                                onClick={() => setTargetPickerOpen(false)}
                                className="text-xs text-stone-400 hover:text-white cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                            <div className="max-h-[220px] overflow-y-auto space-y-1 pr-0.5">
                              {opponentEntries.map((ent) => {
                                const m = roomState.miniatures[ent.miniId];
                                const isEnemy =
                                  Boolean(ent.isMonster ?? m?.sheet?.isMonster) !== activeIsMonster;
                                const isSelected = resolvedTargetEntry?.miniId === ent.miniId;
                                const hpVal = typeof m?.hp === 'number' ? m.hp : ent.hp;
                                const maxHpVal = typeof m?.maxHp === 'number' ? m.maxHp : ent.maxHp;
                                const dist =
                                  activeMini && m
                                    ? Math.max(
                                        Math.abs(Math.round(m.x) - Math.round(activeMini.x)),
                                        Math.abs(Math.round(m.z) - Math.round(activeMini.z))
                                      )
                                    : null;
                                return (
                                  <button
                                    key={ent.miniId}
                                    type="button"
                                    onClick={() => {
                                      onSelectFocusTarget(ent.miniId);
                                      setTargetPickerOpen(false);
                                    }}
                                    className={`w-full flex items-center gap-2 rounded border px-2 py-1.5 text-left transition-all cursor-pointer ${
                                      isSelected
                                        ? 'border-[#f0cf82] bg-[#342a1c]'
                                        : 'border-[#92794e]/35 bg-[#171512] hover:border-[#d1ad69]'
                                    }`}
                                  >
                                    <PortraitAvatar mini={m} entry={ent} size="sm" />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="truncate font-display text-xs font-semibold text-[#f0e3c4]">
                                          {ent.name}
                                        </span>
                                        {dist !== null && (
                                          <span className="shrink-0 font-mono text-[10px] text-[#bda36c]">
                                            {dist}c
                                          </span>
                                        )}
                                      </div>
                                      <div className="mt-0.5 flex items-center justify-between gap-1 text-[10px]">
                                        <span
                                          className={`font-display uppercase tracking-[0.12em] ${
                                            isEnemy ? 'text-rose-300' : 'text-sky-300'
                                          }`}
                                        >
                                          {isEnemy ? 'Inimigo' : 'Aliado'}
                                        </span>
                                        {typeof hpVal === 'number' &&
                                          typeof maxHpVal === 'number' && (
                                            <span className="font-mono text-stone-300">
                                              {hpVal}/{maxHpVal} PV
                                            </span>
                                          )}
                                      </div>
                                    </div>
                                    {isSelected && (
                                      <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#f0cf82]" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={cycleStance}
                      title="Alternar postura tática"
                      className="dw-btn flex items-center gap-1 px-2 py-1.5 text-[11px] cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5 text-sky-300" />
                      <span>{stanceLabel(currentStance)}</span>
                    </button>

                    {!attacked && (
                      <button
                        type="button"
                        onClick={props.onNextTurn}
                        className="dw-btn ml-auto flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold text-[#f5d88b] border-[#e7c678]/55 cursor-pointer"
                      >
                        <span>Passar</span>
                        <kbd className="dw-kbd text-[9px]">P</kbd>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Indicador elegante quando outro jogador ou IA está agindo */}
          {activeMini && (!canControl || aiActing) && (
            <div className="pointer-events-none fixed right-4 bottom-[126px] z-[42] dw-combat-panel flex items-center gap-2.5 px-4 py-2.5 text-xs text-[#f3dfb0]">
              <Sparkles className="w-4 h-4 text-[#e7c678] animate-spin" />
              <div>
                <div className="font-display font-bold uppercase tracking-[0.14em]">
                  {aiActing ? `${activeMini.name} está agindo…` : `Turno de ${activeMini.name}`}
                </div>
                <div className="text-[10px] text-stone-400">
                  Aguarde sua vez para se mover ou atacar
                </div>
              </div>
            </div>
          )}

          {/* 4. CARTÕES DO GRUPO (Canto Inferior Direito — Fundo Escuro Unificado e Nítido) */}
          {partyEntries.length > 0 && (
            <div className="fixed bottom-4 right-4 z-[44] flex items-end gap-2.5 pointer-events-auto select-none max-w-[66vw] overflow-x-auto">
              {partyEntries.slice(0, 4).map((entry) => {
                const mini = roomState.miniatures[entry.miniId];
                const isTurn = combat.turn?.miniId === entry.miniId;
                const hp = typeof mini?.hp === 'number' ? mini.hp : entry.hp ?? 0;
                const maxHp = Math.max(
                  1,
                  typeof mini?.maxHp === 'number' ? mini.maxHp : entry.maxHp ?? 1
                );
                const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
                const down = hp <= 0;
                const st = stanceByMini[entry.miniId] || 'neutral';
                const totalPips = 6;
                const filledPips = isTurn
                  ? Math.min(
                      totalPips,
                      (attacked ? 0 : 2) + Math.min(4, Math.ceil((movesLeft ?? 0) / 2))
                    )
                  : down
                    ? 0
                    : 4;

                return (
                  <div
                    key={`party-${entry.miniId}`}
                    className={`dw-combat-card px-2.5 py-2 transition-all duration-200 shrink-0 ${
                      isTurn ? 'dw-combat-card-active w-[224px]' : 'w-[186px] opacity-95'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <PortraitAvatar mini={mini} entry={entry} size={isTurn ? 'md' : 'sm'} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display text-[11px] font-bold text-[#faf0d7] truncate">
                            {entry.name}
                          </span>
                          {isTurn && (
                            <span className="text-[9px] font-display uppercase tracking-wider text-[#f5d88b] shrink-0">
                              {stanceLabel(st)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-[6px] flex-1 rounded-full bg-black/80 overflow-hidden border border-[#d9be83]/25">
                            <div
                              className="h-full bg-gradient-to-r from-[#9f1239] via-[#e11d48] to-[#fb7185] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] font-bold text-stone-100 tabular-nums shrink-0">
                            {hp}/{maxHp}
                          </span>
                        </div>
                      </div>
                    </div>

                    {down && mini?.deathSaves && !mini.deathSaves.stable ? (
                      <div className="mt-1.5 flex justify-center">
                        <DeathSaveDots
                          successes={mini.deathSaves.successes}
                          failures={mini.deathSaves.failures}
                        />
                      </div>
                    ) : (
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <span className="text-[9px] font-mono uppercase tracking-wider text-sky-300/90 shrink-0">
                          {isTurn && moveInfo ? `${moveInfo.movesLeft}c` : 'PA'}
                        </span>
                        <div className="flex items-center gap-1 flex-1">
                          {Array.from({ length: totalPips }).map((_, pIdx) => (
                            <span
                              key={pIdx}
                              className={`h-[5px] flex-1 rounded-full transition-all ${
                                pIdx < filledPips
                                  ? 'bg-gradient-to-r from-sky-500 to-cyan-300'
                                  : 'bg-stone-800/90'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 5. BARRA COMPACTA DE ATALHOS (Canto Inferior Esquerdo — Limpo e sem colisão) */}
          <div className="fixed bottom-4 left-16 z-[44] dw-hud-pill flex flex-wrap items-center gap-2 px-3 py-1.5 pointer-events-auto select-none">
            <button
              type="button"
              onClick={onToggleCinematicCamera}
              title="Alternar entre Câmera Cinematográfica e Câmera Livre (C)"
              className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer"
            >
              <kbd className="dw-kbd text-[10px]">C</kbd>
              <Camera className="w-3.5 h-3.5 text-[#e7c678]" />
              <span>{cinematicCamera ? 'Câmera Cin.' : 'Câmera Livre'}</span>
            </button>

            {canControl && !aiActing && (
              <>
                <span className="text-[#d9be83]/30">|</span>
                <button
                  type="button"
                  onClick={props.onNextTurn}
                  className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer"
                >
                  <kbd className="dw-kbd text-[10px]">P</kbd>
                  <span>Passar Turno</span>
                </button>
              </>
            )}

            {opponentEntries.length > 1 && (
              <>
                <span className="text-[#d9be83]/30">|</span>
                <button
                  type="button"
                  onClick={() => cycleTarget(1)}
                  className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer"
                >
                  <kbd className="dw-kbd text-[10px]">←→</kbd>
                  <span>Alvo</span>
                </button>
              </>
            )}

            {role === 'gm' && (
              <>
                <span className="text-[#d9be83]/30">|</span>
                <button
                  type="button"
                  onClick={props.onNextTurn}
                  className="flex items-center gap-1 text-xs font-semibold text-[#f5d88b] hover:text-white transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  <span>Próximo (GM)</span>
                </button>
              </>
            )}

            <span className="text-[#d9be83]/30">|</span>
            <button
              type="button"
              onClick={props.onEndCombat}
              title={leaveBattleLabel}
              className="flex items-center gap-1 px-2 py-0.5 rounded border border-rose-400/60 bg-rose-950/75 hover:bg-rose-900/90 text-xs font-semibold text-rose-100 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5 text-rose-300" />
              <span>{leaveBattleLabel}</span>
            </button>
          </div>
        </>
      )}

      {/* ================= Faixa cinematográfica da vez ================= */}
      {turnBanner && (
        <div
          key={turnBanner.key}
          className="pointer-events-none fixed inset-x-0 top-[36%] z-[55] flex justify-center"
        >
          <div className="combat-turn-banner w-full py-3.5 text-center bg-gradient-to-r from-transparent via-black/85 to-transparent border-y border-[#e7c678]/55">
            <div className="font-display text-[11px] uppercase tracking-[0.42em] text-[#e7c678]">
              Rodada {turnBanner.round}
            </div>
            <div className="font-display text-3xl font-bold uppercase tracking-[0.18em] text-[#faf0d7] drop-shadow-[0_0_16px_rgba(231,198,120,0.65)]">
              {turnBanner.mine ? 'Sua Vez' : turnBanner.name}
            </div>
          </div>
        </div>
      )}

      {/* ================= Banner de resultado do ataque ================= */}
      {shownAction && (
        <div className="pointer-events-none fixed left-1/2 top-[8.9rem] z-[50] -translate-x-1/2 w-[min(92vw,520px)]">
          <div className="dw-combat-panel px-6 py-2.5 text-center">
            <div className="font-display text-xs uppercase tracking-[0.16em] text-stone-200">
              <span className="font-bold text-[#f3d487]">{shownAction.attackerName}</span>
              {' · '}
              <span className="text-amber-200">{shownAction.attackName}</span>
              {' → '}
              <span className="font-bold text-rose-300">{shownAction.targetName}</span>
            </div>
            {shownAction.needsHit && typeof shownAction.hitRoll === 'number' && (
              <div className="mt-1 font-mono text-xs text-stone-200">
                🎲 {shownAction.hitRoll} {bonusText(shownAction.bonus)} ={' '}
                <span className="font-bold text-white">{shownAction.hitTotal}</span> vs CA{' '}
                {shownAction.targetAc} —{' '}
                {shownAction.crit ? (
                  <span className="font-display font-bold tracking-widest text-[#fde047]">
                    CRÍTICO!
                  </span>
                ) : shownAction.hit ? (
                  <span className="font-display font-bold tracking-widest text-emerald-300">
                    ACERTOU
                  </span>
                ) : (
                  <span className="font-display font-bold tracking-widest text-stone-400">
                    {shownAction.fumble ? 'FALHA CRÍTICA' : 'ESQUIVOU'}
                  </span>
                )}
              </div>
            )}
            {typeof shownAction.damageTotal === 'number' && (
              <div className="mt-1 flex items-center justify-center gap-2">
                <span className="font-display text-xl font-bold text-rose-400 drop-shadow-[0_0_10px_rgba(244,63,94,0.6)]">
                  -{shownAction.damageTotal} PV
                </span>
                {shownAction.damageRolls?.length ? (
                  <span className="text-[11px] text-stone-400 font-mono">
                    ({shownAction.damageRolls.join(' + ')})
                  </span>
                ) : null}
                {shownAction.downed && (
                  <span className="font-display text-xs font-bold uppercase tracking-wider text-rose-300">
                    {shownAction.deathOutcome === 'dead' ? '· Abatido!' : '· Caiu!'}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= Resultado da salvaguarda / morte ================= */}
      {shownDeath && (
        <div className="pointer-events-none fixed left-1/2 top-[12.5rem] z-[50] -translate-x-1/2 w-[min(92vw,460px)]">
          <div className="rounded border-y border-rose-400/60 bg-gradient-to-r from-transparent via-[#14090d]/95 to-transparent px-5 py-2.5 text-center shadow-2xl">
            <div className="font-display text-[10px] uppercase tracking-[0.26em] text-stone-400">
              Salvaguarda contra a Morte
            </div>
            <div className="text-sm text-stone-100 mt-0.5">
              <span className="font-display font-bold">{shownDeath.name}</span>
              {typeof shownDeath.roll === 'number' && (
                <span className="font-mono"> · 🎲 {shownDeath.roll}</span>
              )}
              {' — '}
              {shownDeath.kind === 'success' && (
                <span className="font-bold text-emerald-400">sucesso</span>
              )}
              {shownDeath.kind === 'failure' && (
                <span className="font-bold text-red-400">
                  {shownDeath.roll === 1 ? 'falha dupla (1 natural)' : 'falha'}
                </span>
              )}
              {shownDeath.kind === 'stable' && (
                <span className="font-bold text-emerald-300">estabilizou!</span>
              )}
              {shownDeath.kind === 'revived' && (
                <span className="font-bold text-yellow-300">20 natural! Levanta com 1 PV</span>
              )}
              {shownDeath.kind === 'dead' && (
                <span className="font-bold text-red-500">☠ morreu</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
