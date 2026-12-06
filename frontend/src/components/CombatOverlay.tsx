import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Footprints, Shield, Skull, Sparkles, Swords, X, ChevronRight, Eye, EyeOff } from 'lucide-react';
import type { CombatAction, RoomState, Role } from '../types/vtt';
import { resolveMiniSheet } from '../utils/sheetTemplates';
import { attackRangeCells, combatMoveLeft, controlsCombatant } from '../utils/combatTurns';

/*
 * Combate por turnos, inspirado nos RPGs de turno (Final Fantasy):
 *  - modal de iniciativa para todos quando o mestre inicia o combate;
 *  - faixa "Rodada N · Vez de X" a cada turno;
 *  - menu de comandos de quem está na vez (Atacar / Mover / Passar);
 *  - faixa de resultado do ataque (acerto contra CA e dano) para todos.
 */

interface CombatOverlayProps {
  roomState: RoomState;
  role: Role;
  userName: string;
  onRollInitiative: (miniId: string) => void;
  onRollMonstersInitiative: () => void;
  onRollAllInitiative: () => void;
  onEndCombat: () => void;
  onNextTurn: () => void;
  onAimAttack: (
    attackerId: string,
    attack: { name: string; bonus: number; damage: string; attackIndex: number }
  ) => void;
  onRollHit: () => void;
  onRollDamage: () => void;
  onCancelAttack: () => void;
  onDeathSave: () => void;
}

/** Bolinhas de sucesso/falha da salvaguarda contra a morte. */
function DeathSaveDots({ successes, failures, size = 'sm' }: { successes: number; failures: number; size?: 'sm' | 'lg' }) {
  const dot = size === 'lg' ? 'w-3.5 h-3.5' : 'w-2 h-2';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex gap-0.5" title={`${successes} sucesso(s)`}>
        {[0, 1, 2].map((i) => (
          <span
            key={`s${i}`}
            className={`${dot} rounded-full border border-emerald-400/70 ${i < successes ? 'bg-emerald-400' : 'bg-transparent'}`}
          />
        ))}
      </span>
      <span className="inline-flex gap-0.5" title={`${failures} falha(s)`}>
        {[0, 1, 2].map((i) => (
          <span
            key={`f${i}`}
            className={`${dot} rounded-full border border-red-500/70 ${i < failures ? 'bg-red-500' : 'bg-transparent'}`}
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

export default function CombatOverlay(props: CombatOverlayProps) {
  const { roomState, role, userName } = props;
  const combat = roomState.combat;
  const active = Boolean(combat?.active);
  const phase = combat?.phase;

  // ---- Faixa "Rodada N · Vez de X" ---------------------------------------
  const [turnBanner, setTurnBanner] = useState<{ key: string; round: number; name: string; mine: boolean } | null>(
    null
  );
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

  // ---- Faixa de resultado do ataque --------------------------------------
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

  const [initiativeHidden, setInitiativeHidden] = useState(false);
  useEffect(() => {
    if (phase === 'initiative') setInitiativeHidden(false);
  }, [phase]);

  const [attackListOpen, setAttackListOpen] = useState(false);
  useEffect(() => setAttackListOpen(false), [combat?.turnKey]);

  const activeMini = combat?.turn ? roomState.miniatures[combat.turn.miniId] : undefined;
  const canControl =
    active && phase === 'turns' && Boolean(activeMini) && controlsCombatant(activeMini, role, userName);
  const aiActing = Boolean(activeMini?.aiControlled);
  const activeDying = Boolean(
    activeMini && typeof activeMini.hp === 'number' && activeMini.hp <= 0 && activeMini.deathSaves && !activeMini.deathSaves.stable
  );
  const movesLeft = combatMoveLeft(roomState);
  const attacked = (combat?.turn?.attacks || 0) >= 1;
  const sheetAttacks = useMemo(
    () => (activeMini ? resolveMiniSheet(activeMini).attacks : []),
    [activeMini]
  );

  if (!active || !combat) return null;

  const rolledCount = combat.entries.filter((e) => e.hasRolled).length;

  return (
    <>
      {/* ================= Painel lateral de iniciativa (igual ao Log da Mesa) ================= */}
      {!initiativeHidden ? (
        <div className="fixed top-14 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] max-h-[75vh] flex flex-col rounded-2xl border border-amber-500/50 bg-[#0e121a]/98 backdrop-blur-md shadow-2xl text-stone-200 pointer-events-auto animate-fade-in">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-stone-800">
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              <span className="font-display text-xs font-bold text-stone-200">
                {phase === 'initiative' ? 'Rolagem de Iniciativa' : `Combate · Rodada ${combat.round || 1}`}
              </span>
              <span className="font-mono text-[11px] text-stone-400 px-1.5 py-0.5 bg-[#161c28] rounded border border-stone-800">
                {phase === 'initiative' ? `${rolledCount}/${combat.entries.length}` : combat.entries.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setInitiativeHidden(true)}
              title="Recolher painel (o combate continua)"
              className="p-1 text-stone-400 hover:text-stone-200 hover:bg-[#1a2230] rounded-lg transition-colors cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          </div>

          {combat.reason && phase === 'initiative' && (
            <p className="px-3.5 pt-2 text-xs font-semibold text-rose-300">⚔️ {combat.reason}</p>
          )}
          {phase === 'initiative' && (
            <p className="px-3.5 pt-2 text-[11px] text-stone-400">
              Todos rolam d20 + bônus. Quem tirar mais age primeiro.
            </p>
          )}

          {phase === 'turns' && activeMini && (
            <div className="mx-2.5 mt-2.5 rounded-xl border border-amber-500/40 bg-gradient-to-r from-amber-600/25 to-transparent px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-amber-400/80">Vez de</div>
                  <div className="font-display text-sm font-bold text-amber-200 truncate flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    {canControl && role !== 'gm' ? `${activeMini.name} (você)` : activeMini.name}
                  </div>
                </div>
                {canControl && !aiActing && role !== 'gm' && (
                  <button
                    type="button"
                    onClick={props.onNextTurn}
                    className="shrink-0 flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-stone-950 border border-amber-300 cursor-pointer"
                  >
                    Passar vez <ChevronRight className="w-3 h-3" />
                  </button>
                )}
                {aiActing && (
                  <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-violet-500/30 text-violet-200">
                    IA agindo…
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-stone-300">
                {typeof activeMini.hp === 'number' && (
                  <span>
                    PV {activeMini.hp}/{activeMini.maxHp}
                  </span>
                )}
                {movesLeft !== null && (
                  <span className="flex items-center gap-0.5">
                    <Footprints className="w-3 h-3 text-emerald-300" /> {movesLeft} casa{movesLeft === 1 ? '' : 's'}
                  </span>
                )}
                <span className="flex items-center gap-0.5">
                  <Swords className="w-3 h-3 text-rose-300" /> {attacked ? 'já atacou' : 'ataque disponível'}
                </span>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 scrollbar-thin">
            {combat.entries.map((entry, idx) => {
              const mini = roomState.miniatures[entry.miniId];
              const mine = controlsCombatant(mini, role, userName) && (role === 'gm' || !entry.isMonster);
              const isTurn = phase === 'turns' && combat.turn?.miniId === entry.miniId;
              const hp = typeof mini?.hp === 'number' ? mini.hp : entry.hp;
              const maxHp = typeof mini?.maxHp === 'number' ? mini.maxHp : entry.maxHp;
              const down = typeof hp === 'number' && hp <= 0;
              return (
                <div
                  key={entry.id || entry.miniId}
                  className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-all ${
                    isTurn
                      ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                      : entry.hasRolled
                      ? 'border-stone-700/70 bg-[#141924]'
                      : 'border-stone-800 bg-[#11151d]'
                  } ${down && !(mini?.deathSaves && !mini.deathSaves.stable) ? 'opacity-40' : ''}`}
                >
                  {phase === 'turns' && (
                    <span className="w-5 text-[10px] font-mono text-stone-400 text-right">{idx + 1}º</span>
                  )}
                  {entry.isMonster ? (
                    <Skull className="w-4 h-4 text-rose-400 shrink-0" />
                  ) : (
                    <Shield className="w-4 h-4 text-sky-400 shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-semibold truncate ${isTurn ? 'text-amber-200' : ''}`}>
                      {entry.name}
                      {down && mini?.deathSaves?.stable ? ' · estável' : ''}
                    </div>
                    {down && mini?.deathSaves && !mini.deathSaves.stable && (
                      <div className="mt-0.5">
                        <DeathSaveDots successes={mini.deathSaves.successes} failures={mini.deathSaves.failures} />
                      </div>
                    )}
                    {phase === 'turns' && typeof hp === 'number' && typeof maxHp === 'number' && maxHp > 0 ? (
                      <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full border border-stone-700/50 bg-stone-800">
                        <div
                          className={`h-full transition-all ${
                            hp / maxHp > 0.5 ? 'bg-emerald-500' : hp / maxHp > 0.25 ? 'bg-amber-500' : 'bg-red-500'
                          }`}
                          style={{ width: `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%` }}
                        />
                      </div>
                    ) : (
                      <div className="text-[10px] text-stone-400">
                        Iniciativa {bonusText(entry.bonus || 0)}
                        {entry.ownerName && entry.ownerName !== '__GM__' ? ` · ${entry.ownerName}` : ''}
                      </div>
                    )}
                  </div>
                  {entry.hasRolled ? (
                    <div className="text-right" title={`d20 ${entry.roll} ${bonusText(entry.bonus || 0)}`}>
                      <div className="font-mono text-base font-bold text-amber-300 leading-none">{entry.initiative}</div>
                      <div className="text-[9px] text-stone-500 font-mono">
                        {entry.roll}
                        {bonusText(entry.bonus || 0)}
                      </div>
                    </div>
                  ) : mine ? (
                    <button
                      type="button"
                      onClick={() => props.onRollInitiative(entry.miniId)}
                      className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow border border-emerald-400/40 cursor-pointer animate-pulse"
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
            <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-2 border-t border-stone-800">
              <button
                type="button"
                onClick={props.onEndCombat}
                className="mr-auto flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg border border-red-800/60 bg-red-950/40 text-red-300 hover:bg-red-900/60 cursor-pointer"
              >
                <X className="w-3 h-3" /> {phase === 'initiative' ? 'Cancelar' : 'Encerrar'}
              </button>
              {phase === 'initiative' && (
                <>
                  <button
                    type="button"
                    onClick={props.onRollMonstersInitiative}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg border border-rose-500/40 bg-[#1f2633] text-rose-300 hover:bg-[#2b3547] cursor-pointer"
                  >
                    <Skull className="w-3 h-3" /> NPCs
                  </button>
                  <button
                    type="button"
                    onClick={props.onRollAllInitiative}
                    title="Rola por quem ainda não rolou (inclusive jogadores)"
                    className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg border border-amber-400 bg-gradient-to-r from-amber-600 to-amber-500 text-stone-950 hover:from-amber-500 hover:to-amber-400 cursor-pointer"
                  >
                    <Dices className="w-3 h-3" /> Rolar o que falta
                  </button>
                </>
              )}
              {phase === 'turns' && (
                <button
                  type="button"
                  onClick={props.onNextTurn}
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold rounded-lg border border-amber-400 bg-gradient-to-r from-amber-600 to-amber-500 text-stone-950 hover:from-amber-500 hover:to-amber-400 cursor-pointer"
                >
                  Próximo <ChevronRight className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setInitiativeHidden(false)}
          className="fixed top-14 right-4 z-40 flex items-center gap-1.5 rounded-full border border-amber-500/60 bg-[#12161e]/95 px-3 py-1 text-xs text-amber-200 shadow-lg cursor-pointer pointer-events-auto"
        >
          <Eye className="w-3.5 h-3.5" />
          {phase === 'initiative'
            ? `Iniciativa ${rolledCount}/${combat.entries.length}`
            : `Rodada ${combat.round || 1}${activeMini ? ` · ${activeMini.name}` : ''}`}
        </button>
      )}

      {/* ================= Chamada para o jogador rolar a iniciativa ================= */}
      {phase === 'initiative' &&
        role !== 'gm' &&
        (() => {
          const mineToRoll = combat.entries.filter(
            (e) => !e.hasRolled && !e.isMonster && controlsCombatant(roomState.miniatures[e.miniId], role, userName)
          );
          if (!mineToRoll.length) return null;
          return (
            <div className="fixed left-1/2 top-[30%] z-[58] -translate-x-1/2 w-[min(92vw,380px)] rounded-2xl border-2 border-emerald-400/70 bg-[#07140f]/95 px-5 py-4 text-center shadow-[0_0_40px_rgba(16,185,129,0.35)]">
              <div className="text-[11px] uppercase tracking-[0.3em] text-emerald-300/80">Combate!</div>
              {combat.reason && <div className="mt-1 text-xs text-rose-300">{combat.reason}</div>}
              <div className="mt-1 font-display text-xl font-bold text-emerald-100">Role sua iniciativa</div>
              <div className="mt-3 flex flex-col gap-2">
                {mineToRoll.map((entry) => (
                  <button
                    key={entry.miniId}
                    type="button"
                    onClick={() => props.onRollInitiative(entry.miniId)}
                    className="flex items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg hover:from-emerald-500 hover:to-teal-400 cursor-pointer animate-pulse"
                  >
                    <Dices className="w-5 h-5" />
                    {entry.name}: d20{bonusText(entry.bonus || 0)}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

      {/* ================= Faixa da vez ================= */}
      {turnBanner && (
        <div key={turnBanner.key} className="pointer-events-none fixed inset-x-0 top-[38%] z-[55] flex justify-center">
          <div className="combat-turn-banner w-full py-3 text-center bg-gradient-to-r from-transparent via-black/80 to-transparent border-y border-amber-400/60">
            <div className="text-[11px] uppercase tracking-[0.35em] text-amber-400/90">Rodada {turnBanner.round}</div>
            <div className="font-display text-3xl font-bold text-amber-200 drop-shadow-[0_0_12px_rgba(251,191,36,0.6)]">
              {turnBanner.mine ? 'Sua vez!' : `Vez de ${turnBanner.name}`}
            </div>
          </div>
        </div>
      )}

      {/* ================= Resultado do ataque ================= */}
      {shownAction && (
        <div className="pointer-events-none fixed left-1/2 top-[4.5rem] z-[50] -translate-x-1/2 w-[min(92vw,560px)]">
          <div className="rounded-xl border border-amber-500/50 bg-[#0d1017]/95 px-4 py-2.5 shadow-2xl text-center">
            <div className="text-sm text-stone-200">
              <span className="font-bold text-amber-300">{shownAction.attackerName}</span> usa{' '}
              <span className="font-semibold text-orange-300">{shownAction.attackName}</span> em{' '}
              <span className="font-bold text-rose-300">{shownAction.targetName}</span>
            </div>
            {shownAction.needsHit && typeof shownAction.hitRoll === 'number' && (
              <div className="mt-1 font-mono text-sm">
                🎲 {shownAction.hitRoll} {bonusText(shownAction.bonus)} ={' '}
                <span className="font-bold">{shownAction.hitTotal}</span> vs CA {shownAction.targetAc} —{' '}
                {shownAction.crit ? (
                  <span className="font-bold text-yellow-300">CRÍTICO!</span>
                ) : shownAction.hit ? (
                  <span className="font-bold text-emerald-400">ACERTOU</span>
                ) : (
                  <span className="font-bold text-stone-400">{shownAction.fumble ? 'FALHA CRÍTICA' : 'ERROU'}</span>
                )}
              </div>
            )}
            {shownAction.needsHit && shownAction.stage === 'hit' && (
              <div className="mt-1 text-xs text-stone-400 italic">rolando o acerto (d20 {bonusText(shownAction.bonus)} contra CA {shownAction.targetAc})…</div>
            )}
            {shownAction.stage === 'damage' && (
              <div className="mt-1 text-xs text-stone-400 italic">rolando o dano ({shownAction.damage})…</div>
            )}
            {typeof shownAction.damageTotal === 'number' && (
              <div className="mt-1 text-base">
                💥 <span className="font-bold text-red-400 text-lg">{shownAction.damageTotal}</span> de dano
                {shownAction.damageRolls?.length ? (
                  <span className="text-xs text-stone-400 font-mono"> ({shownAction.damageRolls.join(' + ')})</span>
                ) : null}
                {typeof shownAction.targetHp === 'number' && (
                  <span className="text-xs text-stone-300">
                    {' '}
                    · {shownAction.targetName} {shownAction.targetHp}/{shownAction.targetMaxHp ?? '?'} PV
                  </span>
                )}
                {shownAction.hitWhileDown && shownAction.deathOutcome !== 'dead' && (
                  <div className="font-bold text-violet-300">
                    {shownAction.targetName} estava caído: perdeu {shownAction.deathFailsAdded || 1} salvaguarda
                    {(shownAction.deathFailsAdded || 1) > 1 ? 's' : ''} ({shownAction.deathFailures}/3 falhas)
                  </div>
                )}
                {shownAction.downed && !(shownAction.hitWhileDown && shownAction.deathOutcome !== 'dead') && (
                  <div className="font-bold text-rose-400">
                    {shownAction.deathOutcome === 'dead'
                      ? `☠ ${shownAction.targetName} morreu!`
                      : `${shownAction.targetName} caiu com 0 PV!`}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= Resultado da salvaguarda / morte ================= */}
      {shownDeath && (
        <div className="pointer-events-none fixed left-1/2 top-[10.5rem] z-[50] -translate-x-1/2 w-[min(92vw,460px)]">
          <div
            className={`rounded-xl border px-4 py-2.5 text-center shadow-2xl ${
              shownDeath.kind === 'dead'
                ? 'border-red-600/70 bg-[#1a0707]/95'
                : shownDeath.kind === 'revived' || shownDeath.kind === 'stable'
                ? 'border-emerald-500/60 bg-[#06140e]/95'
                : 'border-violet-500/60 bg-[#110d1f]/95'
            }`}
          >
            <div className="text-[11px] uppercase tracking-wider text-stone-400">Salvaguarda contra a Morte</div>
            <div className="text-sm text-stone-100">
              <span className="font-bold">{shownDeath.name}</span>
              {typeof shownDeath.roll === 'number' && <span className="font-mono"> · 🎲 {shownDeath.roll}</span>}
              {' — '}
              {shownDeath.kind === 'success' && <span className="font-bold text-emerald-400">sucesso</span>}
              {shownDeath.kind === 'failure' && (
                <span className="font-bold text-red-400">{shownDeath.roll === 1 ? 'falha dupla (1 natural)' : 'falha'}</span>
              )}
              {shownDeath.kind === 'stable' && <span className="font-bold text-emerald-300">estabilizou! (inconsciente)</span>}
              {shownDeath.kind === 'revived' && <span className="font-bold text-yellow-300">20 natural! Levanta com 1 PV</span>}
              {shownDeath.kind === 'dead' && <span className="font-bold text-red-500">☠ morreu</span>}
            </div>
            {typeof shownDeath.successes === 'number' && shownDeath.kind !== 'revived' && (
              <div className="mt-1 flex justify-center">
                <DeathSaveDots successes={shownDeath.successes} failures={shownDeath.failures || 0} size="lg" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= Menu de comandos da vez ================= */}
      {phase === 'turns' && activeMini && canControl && !aiActing && (
        <div className="fixed bottom-24 left-3 z-[45] w-[min(92vw,330px)] rounded-2xl border-2 border-sky-300/50 bg-gradient-to-b from-[#1b2a5a]/95 to-[#0b1230]/95 shadow-[0_0_24px_rgba(56,189,248,0.25)] text-stone-100 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-sky-300/20 flex items-center justify-between">
            <div>
              <div className="font-display font-bold text-sky-100 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-300" />
                {activeMini.name}
              </div>
              <div className="text-[11px] text-sky-200/80">
                PV {activeMini.hp}/{activeMini.maxHp}
                {movesLeft !== null ? ` · anda ${movesLeft} casa${movesLeft === 1 ? '' : 's'}` : ''}
                {attacked ? ' · já atacou' : ''}
              </div>
            </div>
          </div>

          {activeDying ? (
            <div className="p-3 space-y-2">
              <div className="text-xs text-violet-100">
                Caído com 0 PV. Role d20: <b>10 ou mais</b> = sucesso, abaixo = falha. 3 sucessos estabiliza, 3 falhas
                morre. 1 natural = 2 falhas; 20 natural = levanta com 1 PV.
              </div>
              <div className="flex justify-center">
                <DeathSaveDots
                  successes={activeMini.deathSaves?.successes || 0}
                  failures={activeMini.deathSaves?.failures || 0}
                  size="lg"
                />
              </div>
              {combat.turn?.deathSaveRolled ? (
                <div className="text-center text-xs text-stone-300 italic">Salvaguarda rolada…</div>
              ) : (
                <button
                  type="button"
                  onClick={props.onDeathSave}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-white bg-gradient-to-r from-violet-700 to-fuchsia-600 hover:from-violet-600 hover:to-fuchsia-500 shadow cursor-pointer animate-pulse"
                >
                  <Skull className="w-5 h-5" /> Rolar Salvaguarda contra a Morte
                </button>
              )}
            </div>
          ) : /* Ataque em andamento: rolar acerto -> rolar dano */
          action && action.stage !== 'done' && action.attackerId === activeMini.id ? (
            <div className="p-3 space-y-2">
              <div className="text-xs text-sky-100">
                <span className="font-semibold text-orange-300">{action.attackName}</span> em{' '}
                <span className="font-semibold text-rose-300">{action.targetName}</span>
              </div>
              {action.stage === 'hit' && (
                <button
                  type="button"
                  onClick={props.onRollHit}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-stone-950 bg-gradient-to-r from-amber-500 to-yellow-300 hover:from-amber-400 hover:to-yellow-200 shadow cursor-pointer animate-pulse"
                >
                  <Dices className="w-5 h-5" /> Rolar Acerto · d20{bonusText(action.bonus)} vs CA {action.targetAc}
                </button>
              )}
              {action.stage === 'damage' && (
                <button
                  type="button"
                  onClick={props.onRollDamage}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-white bg-gradient-to-r from-red-600 to-orange-500 hover:from-red-500 hover:to-orange-400 shadow cursor-pointer animate-pulse"
                >
                  <Dices className="w-5 h-5" /> Rolar Dano · {action.damage}
                  {action.crit ? ' (crítico: dobra os dados)' : ''}
                </button>
              )}
              {action.stage === 'hit' && (
                <button
                  type="button"
                  onClick={props.onCancelAttack}
                  className="w-full py-1 text-xs text-sky-200/80 hover:text-white cursor-pointer"
                >
                  Trocar ataque / alvo
                </button>
              )}
            </div>
          ) : (
            <div className="p-2 space-y-1">
              <button
                type="button"
                disabled={attacked}
                onClick={() => setAttackListOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-semibold hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Swords className="w-4 h-4 text-rose-300" /> Atacar
                </span>
                <ChevronRight className={`w-4 h-4 transition-transform ${attackListOpen ? 'rotate-90' : ''}`} />
              </button>
              {attackListOpen && !attacked && (
                <div className="ml-2 space-y-1 border-l border-sky-300/30 pl-2">
                  {sheetAttacks.length === 0 && (
                    <div className="text-[11px] text-sky-200/70 px-2 py-1">Sem ataques na ficha.</div>
                  )}
                  {sheetAttacks.map((atk, idx) => {
                    const bonus = parseBonus(atk.bonus);
                    const range = attackRangeCells(atk);
                    return (
                      <button
                        key={`${atk.name}-${idx}`}
                        type="button"
                        onClick={() => {
                          setAttackListOpen(false);
                          props.onAimAttack(activeMini.id, {
                            name: atk.name || 'Ataque',
                            bonus,
                            damage: atk.damage || '',
                            attackIndex: idx,
                          });
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        <div className="text-sm font-medium text-stone-100">{atk.name || 'Ataque'}</div>
                        <div className="text-[11px] text-sky-200/80">
                          {atk.needsHit !== false ? `acerto ${bonusText(bonus)}` : 'acerto automático'} · dano{' '}
                          {atk.damage || '—'} · alcance {range} casa{range > 1 ? 's' : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2 px-3 py-2 text-sm text-sky-100/90">
                <Footprints className="w-4 h-4 text-emerald-300" />
                Mover: ande com o personagem ({movesLeft ?? 0} casas)
              </div>
              <button
                type="button"
                onClick={props.onNextTurn}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold hover:bg-white/10 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4 text-amber-300" /> Passar a vez
              </button>
            </div>
          )}
        </div>
      )}

      {phase === 'turns' && activeMini && aiActing && (
        <div className="pointer-events-none fixed bottom-24 left-3 z-[45] flex items-center gap-2 rounded-full border border-violet-400/50 bg-[#141026]/90 px-3 py-1.5 text-xs text-violet-200 shadow-lg">
          <Sparkles className="w-3.5 h-3.5 animate-spin" /> {activeMini.name} está agindo…
        </div>
      )}
    </>
  );
}
