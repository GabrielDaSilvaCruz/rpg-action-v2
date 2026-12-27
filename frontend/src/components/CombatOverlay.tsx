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
  X,
} from 'lucide-react';
import type { CombatAction, MiniatureData, RoomState, Role } from '../types/vtt';
import { getCachedMiniPortrait, getMiniPortraitKey, requestMiniPortrait } from '../utils/portraitSnapshot';

type CombatEntry = NonNullable<RoomState['combat']>['entries'][number];
import { resolveMiniSheet } from '../utils/sheetTemplates';
import { attackRangeCells, combatMoveLeft, controlsCombatant } from '../utils/combatTurns';

/*
 * Combate por turnos estilo Clair Obscur: Expedition 33:
 *  - Timeline vertical de turnos à esquerda com aura solar dourada no ativo e moldura carmesim nos inimigos;
 *  - Cartas de habilidades inclinadas em perspectiva 3D flutuando ao lado do personagem;
 *  - Anel dourado estilo QTE para rolagem de acerto (d20) e dano;
 *  - Cartões de grupo no canto inferior direito com barra de PV carmesim e diamantes azuis de ação;
 *  - Barra de atalhos minimalista no canto inferior esquerdo + controle de câmera cinematográfica.
 */

interface CombatOverlayProps {
  roomState: RoomState;
  role: Role;
  userName: string;
  cinematicCamera: boolean;
  onToggleCinematicCamera: () => void;
  focusTargetId: string | null;
  onSelectFocusTarget: (targetId: string | null) => void;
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

/** Ornamento Art Déco solar atrás do retrato ativo (assinatura visual Expedition 33). */
function SunburstDeco({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 120"
      className={`pointer-events-none select-none ${className}`}
      aria-hidden="true"
    >
      <g stroke="#e7c678" strokeOpacity="0.62" fill="none" strokeWidth="1">
        <circle cx="60" cy="60" r="34" strokeDasharray="3 3" />
        <circle cx="60" cy="60" r="44" strokeOpacity="0.35" />
        {Array.from({ length: 16 }).map((_, i) => {
          const ang = (i * Math.PI * 2) / 16;
          const r1 = i % 2 === 0 ? 28 : 34;
          const r2 = i % 2 === 0 ? 58 : 49;
          return (
            <line
              key={i}
              x1={60 + Math.cos(ang) * r1}
              y1={60 + Math.sin(ang) * r1}
              x2={60 + Math.cos(ang) * r2}
              y2={60 + Math.sin(ang) * r2}
            />
          );
        })}
      </g>
    </svg>
  );
}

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
  size?: 'sm' | 'md' | 'lg' | 'xl';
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
    size === 'xl'
      ? 'w-16 h-16 text-lg'
      : size === 'lg'
        ? 'w-14 h-14 text-base'
        : size === 'sm'
          ? 'w-10 h-10 text-xs'
          : 'w-12 h-12 text-sm';

  return (
    <div
      className={`${dim} relative overflow-hidden rounded-sm shrink-0 flex items-center justify-center font-display font-bold text-stone-100 select-none border border-[#c4a363]/45`}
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

  const [hoveredAttackIdx, setHoveredAttackIdx] = useState<number>(0);
  const [targetPickerOpen, setTargetPickerOpen] = useState<boolean>(false);
  const [participantsOpen, setParticipantsOpen] = useState<boolean>(false);
  const [stanceByMini, setStanceByMini] = useState<Record<string, StanceKind>>({});

  useEffect(() => {
    setHoveredAttackIdx(0);
  }, [combat?.turnKey]);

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
  const movesLeft = combatMoveLeft(roomState);
  const attacked = (combat?.turn?.attacks || 0) >= 1;

  const sheetAttacks = useMemo(() => {
    if (!activeMini) return [];
    const list = resolveMiniSheet(activeMini).attacks || [];
    if (list.length > 0) return list;
    return [{ name: 'Ataque Básico', bonus: '+3', damage: '1d8+2', range: 1, needsHit: true }];
  }, [activeMini]);

  // Lista de todos os alvos vivos (inimigos primeiro, depois aliados — permite mirar em qualquer um)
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

  // Inimigo padrão mais próximo (sempre começa travado em um inimigo)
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

  // Ao trocar de turno, garante que o alvo inicial volte a ficar travado no inimigo padrão
  useEffect(() => {
    setTargetPickerOpen(false);
    if (!active || phase !== 'turns') return;
    if (defaultEnemyEntry) {
      onSelectFocusTarget(defaultEnemyEntry.miniId);
    }
  }, [active, phase, combat?.turnIndex, activeMini?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Alvo atualmente focado (pode ser inimigo ou aliado se o jogador escolheu; padrão é inimigo)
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

  // Sincroniza foco automático com a câmera 3D quando o turno muda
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

  // Atalhos de teclado Expedition 33 durante turnos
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

      // Durante rolagem de ataque/morte: Espaço rola o dado (QTE)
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
        } else if (e.key === '3') {
          if (sheetAttacks[2]) {
            e.preventDefault();
            triggerSkill(2);
          }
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
  }, [active, phase, canControl, aiActing, activeMini?.id, activeDying, action?.id, action?.stage, attacked, sheetAttacks, opponentEntries, resolvedTargetMini?.id]);

  if (!active || !combat) return null;

  const rolledCount = combat.entries.filter((e) => e.hasRolled).length;

  // Timeline ordenada a partir do combatente da vez (ativo sempre no topo, estilo Expedition 33)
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

  // Cartões do grupo (heróis aliados no canto inferior direito)
  const partyEntries = combat.entries.filter((ent) => {
    const m = roomState.miniatures[ent.miniId];
    return !(ent.isMonster ?? m?.sheet?.isMonster);
  });

  // Cartas da direita (principais com descrição, até 3 — Y/X/A) e da esquerda (compactas — Spark/Percée/Swift Stride)
  const primarySkills = sheetAttacks.slice(0, 3);
  const secondarySkills = sheetAttacks.slice(3, 6);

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
    st === 'offensive' ? 'Postura Ofensiva' : st === 'defensive' ? 'Postura Defensiva' : 'Sem Postura';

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
      const isDummy = dummySig.includes('training_dummy') || dummySig.includes('q-home-dummy') || dummySig.includes('boneco de treino');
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

  return (
    <>
      {/* ========================================================================
          FASE 1: ROLAGEM DE INICIATIVA (Lado Esquerdo — Art Déco Clair Obscur)
         ======================================================================== */}
      {phase === 'initiative' && (
        <div className="fixed top-16 left-4 z-40 w-[min(92vw,375px)] max-h-[76vh] flex flex-col rounded-xl border border-[#d6b36a]/60 bg-[#0a0c12]/95 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.85)] text-stone-100 pointer-events-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#d6b36a]/25 bg-gradient-to-r from-[#171310] via-[#12141c] to-[#0a0c12]">
            <div className="flex items-center gap-2.5">
              <Swords className="w-4 h-4 text-[#e7c678]" />
              <div>
                <div className="font-display text-xs font-bold uppercase tracking-[0.2em] text-[#f3dfb0]">
                  Iniciativa de Combate
                </div>
                <div className="text-[10px] text-stone-400">
                  {rolledCount}/{combat.entries.length} rolaram · d20 + bônus
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={props.onEndCombat}
              title={leaveBattleLabel}
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-rose-500/40 bg-rose-950/50 text-[11px] text-rose-200 hover:bg-rose-900/70 cursor-pointer"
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
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border ${
                    entry.isMonster
                      ? 'border-rose-700/50 bg-[#1a0d12]/80'
                      : 'border-[#d6b36a]/30 bg-[#12151f]/90'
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
                      <div className="text-[9px] font-mono text-stone-400">
                        {entry.roll}
                        {bonusText(entry.bonus || 0)}
                      </div>
                    </div>
                  ) : mine ? (
                    <button
                      type="button"
                      onClick={() => props.onRollInitiative(entry.miniId)}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-md bg-gradient-to-r from-[#d4a447] to-[#f1d287] text-stone-950 shadow cursor-pointer animate-pulse"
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
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-2.5 border-t border-[#d6b36a]/20 bg-[#0b0d13]">
              <button
                type="button"
                onClick={() => setParticipantsOpen((v) => !v)}
                className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-md border cursor-pointer ${
                  participantsOpen
                    ? 'border-[#e7c678]/70 bg-[#2a2114] text-[#f5dfa6]'
                    : 'border-stone-600/60 bg-stone-900/70 text-stone-200 hover:bg-stone-800'
                }`}
                title="Escolher quem participa ou fica de fora desta batalha"
              >
                <Users className="w-3 h-3" />
                <span>Participantes{bystandersCount > 0 ? ` (+${bystandersCount})` : ''}</span>
              </button>
              <button
                type="button"
                onClick={props.onRollMonstersInitiative}
                className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded-md border border-rose-500/40 bg-rose-950/40 text-rose-200 hover:bg-rose-900/60 cursor-pointer"
              >
                <Skull className="w-3 h-3" /> Rolar NPCs
              </button>
              <button
                type="button"
                onClick={props.onRollAllInitiative}
                className="ml-auto flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold rounded-md bg-gradient-to-r from-[#c8983b] to-[#ecd088] text-stone-950 hover:brightness-110 cursor-pointer"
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
            <div className="fixed left-1/2 top-[30%] z-[58] -translate-x-1/2 w-[min(92vw,390px)] rounded-xl border border-[#e7c678]/70 bg-[#0a0c12]/95 px-6 py-5 text-center shadow-[0_0_50px_rgba(217,173,92,0.3)]">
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
                    className="flex items-center justify-center gap-2 rounded-lg border border-[#f5dfa6] bg-gradient-to-r from-[#b9872b] via-[#e2be6d] to-[#b9872b] px-4 py-2.5 text-sm font-bold text-stone-950 shadow-lg hover:brightness-110 cursor-pointer animate-pulse"
                  >
                    <Dices className="w-5 h-5" />
                    {entry.name}: d20{bonusText(entry.bonus || 0)}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

      {/* Painel do Mestre para escolher quem participa ou fica de fora do combate (funciona na iniciativa e nos turnos) */}
      {role === 'gm' && participantsOpen && (
        <div className="fixed top-16 left-[min(404px,46vw)] z-[62] w-[min(92vw,340px)] max-h-[70vh] flex flex-col rounded-xl border border-[#d6b36a]/65 bg-[#0b0e16]/95 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.85)] text-stone-100 pointer-events-auto">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[#d6b36a]/25">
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
              const rel = primaryHeroId && actor.id !== primaryHeroId ? actor.relationships?.[primaryHeroId] : undefined;
              const trustText = rel
                ? `${rel.attitude} (${rel.trust >= 0 ? `+${rel.trust}` : rel.trust})`
                : null;
              return (
                <div
                  key={actor.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border ${
                    joined
                      ? 'border-[#d6b36a]/45 bg-[#181611]/90'
                      : 'border-stone-700/60 bg-stone-900/65 opacity-85'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate text-stone-100">
                      {actor.name}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-stone-400">
                      <span>{actor.sheet?.isMonster ? 'Monstro' : actor.aiControlled ? 'NPC' : 'Jogador'}</span>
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
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-500/45 bg-rose-950/60 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/70 disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <UserMinus className="w-3 h-3" /> Sair
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => props.onAddCombatParticipant?.(actor.id, primaryHeroId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-500/50 bg-emerald-950/65 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-900/75 cursor-pointer shrink-0"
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
          FASE 2: COMBATE ATIVO ESTILO CLAIR OBSCUR: EXPEDITION 33
         ======================================================================== */}
      {phase === 'turns' && (
        <>
          {/* 1. TIMELINE VERTICAL DE TURNOS À ESQUERDA (Turno por personagem, ampliado estilo Expedition 33) */}
          <div className="fixed top-[106px] left-4 z-40 flex flex-col items-start pointer-events-auto select-none">
            <div className="mb-2 flex items-center gap-2">
              <div className="flex items-center gap-2 px-3 py-1 rounded-sm bg-black/70 border border-[#e7c678]/50 text-[11px] font-display font-bold uppercase tracking-[0.22em] text-[#f5dfa6] shadow-lg">
                <span>Ordem de Turno</span>
                <span className="text-stone-500">·</span>
                <span className="text-amber-300">Rodada {combat.round || 1}</span>
              </div>
              {role === 'gm' && (
                <button
                  type="button"
                  onClick={() => setParticipantsOpen((v) => !v)}
                  title="Adicionar ou remover quem participa desta batalha"
                  className={`flex items-center gap-1 px-2 py-1 rounded-sm border text-[10px] font-semibold uppercase tracking-wider shadow cursor-pointer ${
                    participantsOpen
                      ? 'border-[#f3d487] bg-[#2a2114]/95 text-[#f5dfa6]'
                      : 'border-[#d6b36a]/45 bg-black/70 text-stone-200 hover:border-[#f3d487]'
                  }`}
                >
                  <Users className="w-3 h-3" />
                  <span>{combat.entries.length}/{sceneActors.length}</span>
                </button>
              )}
            </div>

            <div className="relative flex flex-col gap-2.5 pl-1">
              {/* Linha dourada vertical conectando os turnos */}
              <div className="pointer-events-none absolute left-[28px] top-5 bottom-5 w-[1.5px] bg-gradient-to-b from-[#f3d487] via-[#d6b36a]/55 to-transparent" />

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
                      if (isClickableTarget) {
                        onSelectFocusTarget(entry.miniId);
                      }
                    }}
                    title={`${idx + 1}º na ordem · ${entry.name}${typeof hp === 'number' ? ` · ${hp}/${maxHp} PV` : ''}${
                      isClickableTarget ? ' — clique para focar alvo' : ''
                    }`}
                    className={`group relative flex items-center text-left transition-all ${
                      isClickableTarget ? 'cursor-pointer hover:translate-x-1.5' : 'cursor-default'
                    } ${down ? 'opacity-40 grayscale' : ''}`}
                  >
                    {/* Sunburst Art Déco dourado atrás do personagem ativo */}
                    {isCurrent && (
                      <SunburstDeco className="w-28 h-28 absolute -left-6 -top-6 opacity-90 e33-sunburst" />
                    )}

                    <div
                      className={`relative flex items-center gap-2.5 pr-3.5 pl-1.5 py-1.5 transition-all ${
                        entry.isMonster ? 'e33-enemy-frame' : 'rounded-sm'
                      } ${
                        isCurrent
                          ? 'w-[216px] bg-gradient-to-r from-[#18140f]/95 via-[#251e14]/94 to-[#100d0a]/92 border-2 border-[#f3d487] shadow-[0_0_26px_rgba(243,212,135,0.45)]'
                          : entry.isMonster
                            ? `w-[186px] bg-gradient-to-r from-[#130d12]/94 via-[#290f18]/92 to-[#6b1223]/88 border-l-2 ${
                                isFocusedTarget
                                  ? 'border-l-[#fb7185] ring-1 ring-rose-400/80 shadow-[0_0_18px_rgba(244,63,94,0.5)]'
                                  : 'border-l-rose-600/80'
                              }`
                            : 'w-[186px] bg-gradient-to-r from-[#0e1118]/92 to-[#171c28]/88 border border-[#d6b36a]/40'
                      }`}
                    >
                      <PortraitAvatar mini={mini} entry={entry} size={isCurrent ? 'lg' : 'sm'} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`text-[9px] font-display font-bold uppercase tracking-[0.16em] ${
                              isCurrent
                                ? 'text-[#f5d88b]'
                                : entry.isMonster
                                  ? 'text-rose-300'
                                  : 'text-sky-300/90'
                            }`}
                          >
                            {isCurrent
                              ? isMyTurn
                                ? '1º · Sua Vez'
                                : '1º · Agindo'
                              : `${idx + 1}º · ${entry.isMonster ? 'Inimigo' : 'Aliado'}`}
                          </span>
                          {typeof hp === 'number' && typeof maxHp === 'number' && (
                            <span className="font-mono text-[10px] text-stone-300 tabular-nums">
                              {hp}/{maxHp}
                            </span>
                          )}
                        </div>
                        <div
                          className={`font-display text-xs sm:text-[13px] font-bold truncate leading-snug ${
                            isCurrent
                              ? 'text-[#fff4d4]'
                              : entry.isMonster
                                ? 'text-rose-100'
                                : 'text-stone-100'
                          }`}
                        >
                          {entry.name}
                        </div>
                        <div className="mt-1 h-[4px] w-full bg-black/75 overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              entry.isMonster
                                ? 'bg-gradient-to-r from-rose-700 to-rose-400'
                                : 'bg-gradient-to-r from-[#be123c] to-[#fb7185]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      {isCurrent && (
                        <span className="text-[#f5d88b] text-sm font-bold drop-shadow">✦</span>
                      )}
                      {isFocusedTarget && !isCurrent && (
                        <Crosshair className="w-4 h-4 text-rose-300 shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. BARRA SUPERIOR DO ALVO FOCADO (Estilo Boss/Inimigo Expedition 33 — Ampliada) */}
          {resolvedTargetEntry && resolvedTargetMini && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 w-[min(86vw,430px)] pointer-events-auto select-none">
              <div className="flex items-center gap-2.5 px-4 py-2 rounded-sm bg-[#090b10]/85 backdrop-blur-sm border border-[#e7c678]/45 shadow-2xl">
                {opponentEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => cycleTarget(-1)}
                    title="Alvo anterior (←)"
                    className="p-1 text-[#e7c678] hover:text-white cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-sm font-bold uppercase tracking-[0.18em] text-[#fae6b4] truncate">
                      {resolvedTargetMini.name}
                    </span>
                    <span className="font-mono text-[11px] text-stone-300 shrink-0">
                      CA {resolveMiniSheet(resolvedTargetMini).ac}
                      {distToTarget !== null ? ` · ${distToTarget}c` : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 relative h-2.5 bg-black/85 border border-[#e7c678]/40 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#7f1d1d] via-[#be123c] to-[#f43f5e] transition-all duration-300"
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(
                            100,
                            ((resolvedTargetMini.hp || 0) / Math.max(1, resolvedTargetMini.maxHp || 1)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
                <span className="font-display text-sm font-bold text-rose-200 tabular-nums shrink-0">
                  {resolvedTargetMini.hp}/{resolvedTargetMini.maxHp}
                </span>
                {opponentEntries.length > 1 && (
                  <button
                    type="button"
                    onClick={() => cycleTarget(1)}
                    title="Próximo alvo (→)"
                    className="p-1 text-[#e7c678] hover:text-white cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. CARTAS INCLINADAS DE HABILIDADES & AÇÕES (Direita-Centro — Design Ampliado Expedition 33!) */}
          {activeMini && canControl && !aiActing && (
            <div className="fixed right-[4vw] sm:right-[7.5vw] bottom-[168px] sm:bottom-[195px] z-[45] pointer-events-auto select-none max-w-[92vw]">
              {activeDying ? (
                /* Carta de Salvaguarda contra a Morte */
                <div className="e33-deck-tilt">
                  <div className="e33-skill-card w-[min(88vw,340px)] rounded-sm border border-rose-400/60 p-4 space-y-3">
                    <div className="font-display text-sm font-bold uppercase tracking-[0.18em] text-rose-200">
                      À Beira da Morte — {activeMini.name}
                    </div>
                    <p className="text-[11px] text-stone-300 leading-relaxed">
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
                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-sm border border-rose-300/70 bg-gradient-to-r from-rose-800 via-fuchsia-700 to-rose-800 hover:brightness-115 font-display text-xs font-bold uppercase tracking-[0.16em] text-white cursor-pointer"
                      >
                        <Skull className="w-4 h-4" /> [Espaço] Rolar Salvaguarda
                      </button>
                    )}
                  </div>
                </div>
              ) : action && action.stage !== 'done' && action.attackerId === activeMini.id ? (
                /* Anel QTE dourado + Rolagem de Acerto / Dano estilo Clair Obscur */
                <div className="flex flex-col items-center gap-3">
                  <div className="relative flex items-center justify-center">
                    <div className="pointer-events-none absolute w-28 h-28 rounded-full border-2 border-[#f2d080]/80 e33-qte-pulse" />
                    <div className="pointer-events-none absolute w-24 h-24 rounded-full border border-[#d6b36a]/45" />
                    <button
                      type="button"
                      onClick={action.stage === 'hit' ? props.onRollHit : props.onRollDamage}
                      className="relative w-[min(86vw,340px)] e33-skill-card e33-skill-card-active border border-[#f2d080]/80 px-5 py-4 text-left cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[#e7c678]/30 pb-2">
                        <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-[#fae6b4]">
                          {action.attackName}
                        </span>
                        <span className="text-[11px] font-mono text-rose-300">
                          → {action.targetName}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-3">
                        <span className="w-9 h-9 rounded-full border-2 border-[#f2d080] bg-black/80 flex items-center justify-center font-display text-xs font-bold text-[#fae6b4] shrink-0 group-hover:scale-110 transition-transform">
                          <Dices className="w-4 h-4" />
                        </span>
                        <div>
                          <div className="font-display text-xs font-bold uppercase tracking-[0.14em] text-white">
                            {action.stage === 'hit'
                              ? `[Espaço] Rolar Acerto · d20${bonusText(action.bonus)}`
                              : `[Espaço] Rolar Dano · ${action.damage}`}
                          </div>
                          <div className="text-[11px] text-stone-300">
                            {action.stage === 'hit'
                              ? `Contra Classe de Armadura ${action.targetAc}`
                              : action.crit
                                ? 'Acerto Crítico! Dados de dano dobrados!'
                                : 'Confirme o golpe no alvo'}
                          </div>
                        </div>
                      </div>
                    </button>
                  </div>
                  {action.stage === 'hit' && (
                    <button
                      type="button"
                      onClick={props.onCancelAttack}
                      className="px-3 py-1 rounded-full bg-black/70 border border-stone-600/60 text-[11px] text-stone-300 hover:text-white cursor-pointer"
                    >
                      (B) Voltar / Trocar Ataque
                    </button>
                  )}
                </div>
              ) : (
                /* Deck Inclinado 2 Colunas Ampliado (Exatamente como a imagem do Expedition 33!) */
                <div className="e33-deck-tilt flex items-end gap-4">
                  {/* Coluna Esquerda: Strips compactos (Habilidades extras + Táticas rápidas) */}
                  <div className="hidden sm:flex flex-col gap-2.5 w-[208px] mb-1">
                    {secondarySkills.map((atk, offset) => {
                      const realIdx = 3 + offset;
                      const bonus = parseBonus(atk.bonus);
                      const range = attackRangeCells(atk);
                      return (
                        <button
                          key={`sec-${atk.name}-${realIdx}`}
                          type="button"
                          disabled={attacked}
                          onMouseEnter={() => setHoveredAttackIdx(realIdx)}
                          onClick={() => triggerSkill(realIdx)}
                          className="e33-skill-card relative flex items-center justify-between gap-2 px-3.5 py-2.5 border border-[#d6b36a]/45 text-left transition-all hover:translate-x-1 disabled:opacity-40 cursor-pointer"
                        >
                          <span className="font-display text-xs font-semibold uppercase tracking-[0.13em] text-stone-100 truncate">
                            {atk.name}
                          </span>
                          <span className="flex items-center gap-1 text-[11px] font-mono text-sky-300 shrink-0">
                            <span className="inline-block w-2 h-2 rotate-45 bg-sky-400/90" />
                            {range > 1 ? `${range}c` : bonusText(bonus)}
                          </span>
                        </button>
                      );
                    })}

                    {/* Ações Táticas compactas no mesmo estilo */}
                    {onOpenBag && (
                      <button
                        type="button"
                        onClick={() => onOpenBag(activeMini.id)}
                        className="e33-skill-card flex items-center justify-between gap-2 px-3.5 py-2.5 border border-[#d6b36a]/45 text-left transition-all hover:translate-x-1 cursor-pointer"
                      >
                        <span className="font-display text-xs font-semibold uppercase tracking-[0.13em] text-amber-100 flex items-center gap-2 truncate">
                          <Backpack className="w-4 h-4 text-[#e7c678] shrink-0" />
                          <span className="truncate">
                            {resolvedTargetMini &&
                            Boolean(resolvedTargetEntry?.isMonster ?? resolvedTargetMini.sheet?.isMonster) ===
                              activeIsMonster
                              ? `Dar Item · ${resolvedTargetMini.name}`
                              : 'Bolsa / Poções'}
                          </span>
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-black/75 border border-[#d6b36a]/55 text-[10px] font-mono text-[#f3d487]">
                          I
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={cycleStance}
                      className="e33-skill-card flex items-center justify-between gap-2 px-3.5 py-2.5 border border-[#d6b36a]/45 text-left transition-all hover:translate-x-1 cursor-pointer"
                    >
                      <span className="font-display text-xs font-semibold uppercase tracking-[0.13em] text-stone-100 flex items-center gap-2">
                        <Shield className="w-4 h-4 text-sky-300" />
                        {stanceLabel(currentStance)}
                      </span>
                      <span className="inline-block w-2.5 h-2.5 rotate-45 border border-sky-300 bg-sky-500/40" />
                    </button>

                    {!attacked && opponentEntries.length > 0 && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setTargetPickerOpen((prev) => !prev)}
                          className={`e33-skill-card w-full flex items-center justify-between gap-2 px-3.5 py-2.5 border text-left transition-all hover:translate-x-1 cursor-pointer ${
                            targetPickerOpen
                              ? 'border-[#f0cf82] shadow-[0_0_16px_rgba(240,207,130,0.28)]'
                              : 'border-[#d6b36a]/45'
                          }`}
                        >
                          <span className="font-display text-xs font-semibold uppercase tracking-[0.13em] text-stone-200 flex items-center gap-2">
                            <Crosshair className="w-4 h-4 text-rose-300" /> Escolher Alvo
                          </span>
                          <span className="text-[10px] font-mono text-[#d1ad69]">
                            {opponentEntries.length}
                          </span>
                        </button>

                        {targetPickerOpen && (
                          <div
                            className="absolute bottom-full left-0 mb-2 z-[70] w-[268px] rounded-[3px] border border-[#c4a363]/85 p-2 shadow-[0_18px_45px_rgba(0,0,0,0.92)]"
                            style={{ backgroundColor: 'rgba(14, 13, 11, 0.97)' }}
                          >
                            <div className="mb-1.5 flex items-center justify-between border-b border-[#c4a363]/35 pb-1.5 px-1">
                              <span className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#f0d58c]">
                                ✧ Escolher Alvo
                              </span>
                              <button
                                type="button"
                                onClick={() => setTargetPickerOpen(false)}
                                className="text-xs text-[#b6ab93] hover:text-[#f0cf82] cursor-pointer"
                              >
                                ✕
                              </button>
                            </div>
                            <div className="max-h-[240px] overflow-y-auto space-y-1.5 pr-0.5">
                              {opponentEntries.map((ent) => {
                                const m = roomState.miniatures[ent.miniId];
                                const isEnemy = Boolean(ent.isMonster ?? m?.sheet?.isMonster) !== activeIsMonster;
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
                                    className={`w-full flex items-center gap-2.5 rounded-[3px] border px-2 py-1.5 text-left transition-all cursor-pointer ${
                                      isSelected
                                        ? 'border-[#f0cf82] bg-[#342a1c] shadow-[0_0_12px_rgba(240,207,130,0.22)]'
                                        : 'border-[#92794e]/40 bg-[#1b1916] hover:border-[#d1ad69] hover:bg-[#27221b]'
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
                                          className={`font-display uppercase tracking-[0.14em] ${
                                            isEnemy ? 'text-rose-300' : 'text-sky-300'
                                          }`}
                                        >
                                          {isEnemy ? 'Inimigo' : 'Aliado'}
                                        </span>
                                        {typeof hpVal === 'number' && typeof maxHpVal === 'number' && (
                                          <span className="font-mono text-[#c5b99c]">
                                            {hpVal}/{maxHpVal} PV
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    {isSelected && (
                                      <Crosshair className="h-4 w-4 shrink-0 text-[#f0cf82]" />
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
                      onClick={props.onNextTurn}
                      className="e33-skill-card flex items-center justify-between gap-2 px-3.5 py-2.5 border border-[#e7c678]/60 text-left transition-all hover:translate-x-1 cursor-pointer"
                    >
                      <span className="font-display text-xs font-bold uppercase tracking-[0.15em] text-[#f5d88b]">
                        Passar Turno
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-black/75 border border-[#d6b36a]/55 text-[10px] font-mono text-[#f3d487]">
                        P
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={props.onEndCombat}
                      className="e33-skill-card flex items-center justify-between gap-2 px-3.5 py-2 border border-rose-500/50 text-left transition-all hover:translate-x-1 cursor-pointer"
                    >
                      <span className="font-display text-xs font-semibold uppercase tracking-[0.13em] text-rose-200 flex items-center gap-1.5">
                        <X className="w-3.5 h-3.5 text-rose-300" />
                        {isTrainingBattle ? 'Sair do Treino' : 'Fugir'}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-full bg-black/75 border border-rose-400/50 text-[9px] font-mono text-rose-200">
                        SAIR
                      </span>
                    </button>
                  </div>

                  {/* Coluna Direita: 3 Cartas Detalhadas Ampliadas com Keycaps Circulares (Y / X / A — 1 / 2 / 3) */}
                  <div className="flex flex-col gap-3 w-[min(88vw,345px)]">
                    {attacked ? (
                      <div className="e33-skill-card border border-[#e7c678]/60 px-5 py-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-[#f5d88b]">
                            Ação Concluída
                          </span>
                          <span className="text-xs font-mono text-sky-300 flex items-center gap-1">
                            <Footprints className="w-3.5 h-3.5" /> {movesLeft ?? 0} casas
                          </span>
                        </div>
                        <p className="text-xs text-stone-300">
                          Você ainda pode reposicionar o personagem ou encerrar seu turno.
                        </p>
                        <button
                          type="button"
                          onClick={props.onNextTurn}
                          className="w-full py-2.5 font-display text-xs font-bold uppercase tracking-[0.18em] bg-gradient-to-r from-[#b9872b] via-[#e2be6d] to-[#b9872b] text-stone-950 rounded-sm cursor-pointer hover:brightness-110"
                        >
                          [P] Finalizar Turno ▸
                        </button>
                      </div>
                    ) : (
                      primarySkills.map((atk, idx) => {
                        const keyBadges = ['1', '2', '3'];
                        const keyHints = ['Y', 'X', 'A'];
                        const bonus = parseBonus(atk.bonus);
                        const range = attackRangeCells(atk);
                        const isHovered = hoveredAttackIdx === idx;
                        const inRange =
                          distToTarget === null ||
                          distToTarget <= range + Math.max(0, movesLeft ?? 0);

                        return (
                          <button
                            key={`pri-${atk.name}-${idx}`}
                            type="button"
                            onMouseEnter={() => setHoveredAttackIdx(idx)}
                            onClick={() => triggerSkill(idx)}
                            style={{ animationDelay: `${idx * 55}ms` }}
                            className={`e33-skill-card relative group flex items-start gap-3 px-4 py-3.5 border text-left transition-all cursor-pointer ${
                              isHovered
                                ? 'e33-skill-card-active border-[#f3d487]/85 -translate-x-1.5'
                                : 'border-[#d6b36a]/45 hover:border-[#f3d487]/80 hover:-translate-x-1'
                            }`}
                          >
                            {/* Ornamento de canto dourado */}
                            <span className="pointer-events-none absolute -top-[3px] -left-[3px] w-2 h-2 rotate-45 bg-[#e7c678]/85" />
                            <span className="pointer-events-none absolute -bottom-[3px] -right-[3px] w-2 h-2 rotate-45 bg-[#e7c678]/85" />

                            {/* Keycap Circular estilo Controle/Teclado */}
                            <span
                              className={`mt-0.5 w-8 h-8 rounded-full border-2 flex flex-col items-center justify-center shrink-0 transition-colors ${
                                isHovered
                                  ? 'border-[#f5dfa6] bg-[#1c160c] text-[#f5dfa6]'
                                  : 'border-stone-500/75 bg-black/85 text-stone-100'
                              }`}
                            >
                              <span className="font-mono text-xs font-bold leading-none">
                                {keyBadges[idx]}
                              </span>
                              <span className="text-[8px] text-stone-400 leading-none">
                                {keyHints[idx]}
                              </span>
                            </span>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-display text-sm sm:text-[15px] font-bold uppercase tracking-[0.14em] text-[#faf1da] truncate">
                                  {atk.name || 'Ataque'}
                                </span>
                                {/* Badge Diamante de Bônus/Alcance (canto superior direito como o AP do Expedition 33) */}
                                <span className="flex items-center gap-1 px-2 py-0.5 rounded-sm bg-black/70 border border-sky-400/50 text-[11px] font-mono text-sky-200 shrink-0">
                                  <span className="inline-block w-2 h-2 rotate-45 bg-sky-400" />
                                  {atk.needsHit !== false ? bonusText(bonus) : 'AUTO'}
                                </span>
                              </div>

                              <div className="mt-1.5 text-xs text-stone-200 leading-snug">
                                Dano{' '}
                                <span className="text-[#f3d487] font-semibold">
                                  {atk.damage || '1d6'}
                                </span>
                                {' · '}
                                Alcance{' '}
                                <span className="text-sky-300 font-medium">
                                  {range} casa{range > 1 ? 's' : ''}
                                </span>
                              </div>
                              <div className="mt-1 text-[11px] text-stone-400 flex items-center justify-between">
                                <span>
                                  {resolvedTargetMini
                                    ? `Alvo: ${resolvedTargetMini.name}`
                                    : 'Clique para escolher alvo'}
                                </span>
                                {!inRange && (
                                  <span className="text-amber-400 font-medium">Aproxime-se</span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}

                    {/* Botões rápidos no mobile (onde a coluna esquerda compacta está oculta) */}
                    <div className="flex sm:hidden items-center gap-1.5 pt-1">
                      {onOpenBag && (
                        <button
                          type="button"
                          onClick={() => onOpenBag(activeMini.id)}
                          className="flex-1 e33-skill-card py-1.5 text-[11px] font-display uppercase text-amber-200 border border-[#d6b36a]/40 text-center"
                        >
                          Bolsa
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={props.onNextTurn}
                        className="flex-1 e33-skill-card py-1.5 text-[11px] font-display uppercase text-[#f5d88b] border border-[#e7c678]/60 text-center"
                      >
                        Passar Turno
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Indicador elegante quando IA / outro jogador está agindo */}
          {activeMini && (!canControl || aiActing) && (
            <div className="pointer-events-none fixed right-6 bottom-[165px] z-[42] flex items-center gap-2 rounded-sm border border-[#d6b36a]/45 bg-[#0a0c12]/88 px-3.5 py-2 text-xs text-[#f3dfb0] shadow-xl">
              <Sparkles className="w-3.5 h-3.5 text-[#e7c678] animate-spin" />
              <span className="font-display uppercase tracking-[0.16em]">
                {aiActing ? `${activeMini.name} está agindo…` : `Turno de ${activeMini.name}`}
              </span>
            </div>
          )}

          {/* 4. CARTÕES DO GRUPO NO CANTO INFERIOR DIREITO (Ampliados — Idêntico ao Expedition 33!) */}
          {partyEntries.length > 0 && (
            <div className="fixed bottom-4 right-5 z-[44] flex items-end gap-3.5 pointer-events-auto select-none max-w-[68vw] overflow-x-auto pb-1">
              {partyEntries.slice(0, 4).map((entry) => {
                const mini = roomState.miniatures[entry.miniId];
                const isTurn = combat.turn?.miniId === entry.miniId;
                const hp = typeof mini?.hp === 'number' ? mini.hp : entry.hp ?? 0;
                const maxHp = Math.max(1, typeof mini?.maxHp === 'number' ? mini.maxHp : entry.maxHp ?? 1);
                const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
                const down = hp <= 0;
                const st = stanceByMini[entry.miniId] || 'neutral';
                const totalPips = 6;
                const filledPips = isTurn
                  ? Math.min(totalPips, (attacked ? 0 : 2) + Math.min(4, Math.ceil((movesLeft ?? 0) / 2)))
                  : down
                    ? 0
                    : 4;

                return (
                  <div
                    key={`party-${entry.miniId}`}
                    className={`relative flex flex-col transition-all duration-300 ${
                      isTurn
                        ? 'w-[218px] -translate-y-2'
                        : 'w-[172px] opacity-92 hover:opacity-100'
                    }`}
                  >
                    {/* Retrato sobreposto + Sunburst no ativo */}
                    <div className="relative flex items-end justify-between px-1 mb-0.5">
                      <div className="relative">
                        {isTurn && (
                          <SunburstDeco className="w-28 h-28 absolute -left-6 -top-7 opacity-95 e33-sunburst" />
                        )}
                        <div
                          className={`relative border-2 ${
                            isTurn
                              ? 'border-[#f3d487] shadow-[0_0_20px_rgba(243,212,135,0.5)]'
                              : 'border-[#c8b282]/55'
                          }`}
                        >
                          <PortraitAvatar mini={mini} entry={entry} size={isTurn ? 'xl' : 'md'} />
                        </div>
                      </div>
                      <div className="text-right min-w-0 pl-2">
                        {isTurn && (
                          <div className="text-[11px] font-display tracking-wider text-[#f5dfa6] truncate">
                            {stanceLabel(st)}
                          </div>
                        )}
                        <div className="font-display text-xs font-bold text-stone-100 truncate drop-shadow">
                          {entry.name}
                        </div>
                      </div>
                    </div>

                    {/* Barra de PV Carmesim + Números Grandes estilo Expedition 33 */}
                    <div className="relative bg-black/85 border border-[#e7c678]/45 px-2.5 py-1.5 shadow-xl">
                      <div className="flex items-baseline justify-end gap-0.5 leading-none mb-1">
                        <span className="font-display text-lg font-bold text-white tabular-nums drop-shadow">
                          {hp}
                        </span>
                        <span className="font-mono text-[11px] text-stone-400 tabular-nums">
                          /{maxHp}
                        </span>
                      </div>
                      <div className="h-[6px] w-full bg-[#1a0d12] overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#9f1239] via-[#e11d48] to-[#fb7185] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      {down && mini?.deathSaves && !mini.deathSaves.stable ? (
                        <div className="mt-1.5 flex justify-center">
                          <DeathSaveDots
                            successes={mini.deathSaves.successes}
                            failures={mini.deathSaves.failures}
                          />
                        </div>
                      ) : (
                        /* Diamantes Azuis de Ação (AP Pips estilo Expedition 33) */
                        <div className="mt-2 flex items-center gap-1">
                          <span className="w-4.5 h-4.5 rotate-45 border border-sky-300/90 bg-sky-950/90 flex items-center justify-center mr-1 shrink-0">
                            <span className="-rotate-45 font-mono text-[10px] font-bold text-sky-200 leading-none">
                              {filledPips}
                            </span>
                          </span>
                          <div className="flex items-center gap-[3px] flex-1">
                            {Array.from({ length: totalPips }).map((_, pIdx) => (
                              <span
                                key={pIdx}
                                className={`h-[7px] flex-1 -skew-x-12 transition-all ${
                                  pIdx < filledPips
                                    ? 'bg-gradient-to-r from-sky-500 to-cyan-300 shadow-[0_0_7px_rgba(56,189,248,0.7)]'
                                    : 'bg-stone-800/90 border border-stone-700/60'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 5. BARRA MINIMALISTA DE ATALHOS NO CANTO INFERIOR ESQUERDO (Estilo Expedition 33) */}
          <div className="fixed bottom-4 left-4 z-[44] flex flex-wrap items-center gap-3 pointer-events-auto select-none">
            <button
              type="button"
              onClick={onToggleCinematicCamera}
              title="Alternar entre Câmera Cinematográfica Expedition 33 e Câmera Livre (C)"
              className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
            >
              <span className="w-6 h-6 rounded-full border border-stone-300/75 bg-black/75 flex items-center justify-center font-mono text-[10px] font-bold">
                C
              </span>
              <span className="flex items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-[#e7c678]" />
                {cinematicCamera ? 'Câmera Cin.' : 'Câmera Livre'}
              </span>
            </button>

            {canControl && !aiActing && (
              <button
                type="button"
                onClick={props.onNextTurn}
                className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
              >
                <span className="w-6 h-6 rounded-full border border-stone-300/75 bg-black/75 flex items-center justify-center font-mono text-[10px] font-bold">
                  P
                </span>
                <span>Passar Turno</span>
              </button>
            )}

            {opponentEntries.length > 1 && (
              <button
                type="button"
                onClick={() => cycleTarget(1)}
                className="flex items-center gap-1.5 text-xs text-stone-200 hover:text-[#f5d88b] transition-colors cursor-pointer drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
              >
                <span className="px-1.5 h-6 rounded-full border border-stone-300/75 bg-black/75 flex items-center justify-center font-mono text-[10px] font-bold">
                  ←→
                </span>
                <span>Trocar Alvo</span>
              </button>
            )}

            {role === 'gm' && (
              <button
                type="button"
                onClick={props.onNextTurn}
                className="flex items-center gap-1.5 text-xs text-[#f5d88b] hover:text-white transition-colors cursor-pointer drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
              >
                <span className="w-6 h-6 rounded-full border border-[#e7c678]/80 bg-black/75 flex items-center justify-center">
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
                <span>Próximo (GM)</span>
              </button>
            )}

            <button
              type="button"
              onClick={props.onEndCombat}
              title={leaveBattleLabel}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-rose-400/75 bg-rose-950/75 hover:bg-rose-900/90 text-xs font-semibold text-rose-100 transition-colors cursor-pointer shadow-lg"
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
          <div className="combat-turn-banner w-full py-3.5 text-center bg-gradient-to-r from-transparent via-black/82 to-transparent border-y border-[#e7c678]/55">
            <div className="font-display text-[11px] uppercase tracking-[0.42em] text-[#e7c678]">
              Rodada {turnBanner.round}
            </div>
            <div className="font-display text-3xl font-bold uppercase tracking-[0.18em] text-[#faf0d7] drop-shadow-[0_0_16px_rgba(231,198,120,0.65)]">
              {turnBanner.mine ? 'Sua Vez' : turnBanner.name}
            </div>
          </div>
        </div>
      )}

      {/* ================= Banner de resultado do ataque (Clair Obscur) ================= */}
      {shownAction && (
        <div className="pointer-events-none fixed left-1/2 top-[8.6rem] z-[50] -translate-x-1/2 w-[min(92vw,520px)]">
          <div
            className="rounded-[3px] border border-[#c4a363]/85 px-6 py-2.5 shadow-[0_14px_38px_rgba(0,0,0,0.92)] text-center"
            style={{ backgroundColor: 'rgba(14, 13, 11, 0.96)' }}
          >
            <div className="font-display text-xs uppercase tracking-[0.18em] text-stone-200">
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
        <div className="pointer-events-none fixed left-1/2 top-[12.2rem] z-[50] -translate-x-1/2 w-[min(92vw,460px)]">
          <div className="rounded-sm border-y border-rose-400/60 bg-gradient-to-r from-transparent via-[#14090d]/95 to-transparent px-5 py-2.5 text-center shadow-2xl">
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
              {shownDeath.kind === 'dead' && <span className="font-bold text-red-500">☠ morreu</span>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
