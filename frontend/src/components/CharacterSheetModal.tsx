import React, { useEffect, useState, useRef } from 'react';
import {
  Backpack,
  Bookmark,
  Check,
  Coins,
  Crown,
  Dices,
  Download,
  Eye,
  EyeOff,
  Heart,
  Lock,
  Plus,
  ScrollText,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CharacterSheet, InventoryItem, MiniatureData, Role, RoomUser } from '../types/vtt';
import { exportActorAsJson, importActorFromJson, saveActorFromMini } from '../utils/actorStorage';
import { QUATERNIUS_WEAPONS } from '../engine/modularCharacter';
import { InventoryModal } from './InventoryModal';
import {
  ALL_SHEET_TEMPLATES,
  calcMod,
  canUserEditSheet,
  canUserViewSheet,
  cloneSheet,
  formatMod,
  parseAttackBonus,
  parseDiceFormula,
  resolveMiniSheet,
} from '../utils/sheetTemplates';

interface CharacterSheetModalProps {
  mini: MiniatureData;
  role: Role;
  userName: string;
  users: RoomUser[];
  inCombat?: boolean;
  onSaveSheet: (
    id: string,
    payload: {
      name: string;
      hp: number;
      maxHp: number;
      sheet: CharacterSheet;
      ownerName?: string;
    }
  ) => void;
  onUpdateMini?: (id: string, patch: Partial<MiniatureData>) => void;
  onDropItem?: (actor: MiniatureData, item: InventoryItem) => void;
  onRollDice: (die: number, modifier?: number, count?: number, label?: string) => void;
  onStartAttackAim?: (
    attackerId: string,
    attack: { name: string; bonus: number; damage: string }
  ) => void;
  onClose: () => void;
}

const STAT_FIELDS: { key: keyof CharacterSheet['stats']; label: string }[] = [
  { key: 'str', label: 'FOR' },
  { key: 'dex', label: 'DES' },
  { key: 'con', label: 'CON' },
  { key: 'int', label: 'INT' },
  { key: 'wis', label: 'SAB' },
  { key: 'cha', label: 'CAR' },
];

export const CharacterSheetModal: React.FC<CharacterSheetModalProps> = ({
  mini,
  role,
  userName,
  users,
  inCombat = false,
  onSaveSheet,
  onUpdateMini,
  onDropItem,
  onRollDice,
  onStartAttackAim,
  onClose,
}) => {
  const canView = canUserViewSheet(mini, role);
  const canEdit = canUserEditSheet(mini, role, userName);
  const [activeTab, setActiveTab] = useState<'sheet' | 'bag'>('sheet');

  const [name, setName] = useState(mini.name);
  const [hp, setHp] = useState(mini.hp);
  const [maxHp, setMaxHp] = useState(mini.maxHp);
  const [ownerName, setOwnerName] = useState(mini.ownerName);
  const [sheet, setSheet] = useState<CharacterSheet>(() => resolveMiniSheet(mini));
  const [templateId, setTemplateId] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [libraryNotice, setLibraryNotice] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveToLibrary = () => {
    saveActorFromMini({ ...mini, name, hp, maxHp, sheet, ownerName });
    setLibraryNotice(true);
    setTimeout(() => setLibraryNotice(false), 2500);
  };

  const handleExportJson = () => {
    exportActorAsJson({ ...mini, name, hp, maxHp, sheet, ownerName });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const imported = await importActorFromJson(file);
      setName(imported.name);
      setHp(imported.hp);
      setMaxHp(imported.maxHp);
      setSheet(imported.sheet);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err: any) {
      alert(err?.message || 'Falha ao importar ficha JSON.');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Reset tab only when switching to a different miniature
  useEffect(() => {
    setActiveTab('sheet');
  }, [mini.id]);

  // Sync draft when switching to a different miniature or receiving an external update
  useEffect(() => {
    setName(mini.name);
    setHp(mini.hp);
    setMaxHp(mini.maxHp);
    setOwnerName(mini.ownerName);
    setSheet(resolveMiniSheet(mini));
    setTemplateId('');
  }, [mini]);

  const rawBagItems = Array.isArray(mini.inventory) ? mini.inventory : [];
  const rightWeaponMeta =
    mini.modularEquipment?.rightHandWeapon && mini.modularEquipment.rightHandWeapon !== 'none'
      ? QUATERNIUS_WEAPONS.find((w) => w.id === mini.modularEquipment?.rightHandWeapon) || null
      : null;
  const leftWeaponMeta =
    mini.modularEquipment?.leftHandWeapon && mini.modularEquipment.leftHandWeapon !== 'none'
      ? QUATERNIUS_WEAPONS.find((w) => w.id === mini.modularEquipment?.leftHandWeapon) || null
      : null;
  const bagDisplayCount =
    rawBagItems.length +
    (rightWeaponMeta && !rawBagItems.some((it) => it.weaponId === rightWeaponMeta.id) ? 1 : 0) +
    (leftWeaponMeta && !rawBagItems.some((it) => it.weaponId === leftWeaponMeta.id) ? 1 : 0);
  const goldCount = mini.gold || 0;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      ) {
        return;
      }
      if (onUpdateMini && (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setActiveTab((prev) => (prev === 'sheet' ? 'bag' : 'sheet'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, onUpdateMini]);

  const handleApplyTemplate = (selectedId: string) => {
    setTemplateId(selectedId);
    const tpl = ALL_SHEET_TEMPLATES.find((t) => t.id === selectedId);
    if (!tpl) return;
    setSheet(cloneSheet(tpl.sheet));
    setHp(tpl.suggestedHp);
    setMaxHp(tpl.suggestedHp);
    if (tpl.isMonster) {
      setOwnerName('__GM__');
    } else if (ownerName === '__GM__') {
      setOwnerName('');
    }
  };

  const handleSave = (closeAfter = false) => {
    if (!canEdit) return;
    const safeMax = Math.max(1, Math.round(maxHp || 1));
    const safeHp = Math.max(0, Math.min(safeMax, Math.round(hp || 0)));
    onSaveSheet(mini.id, {
      name: name.trim() || mini.name,
      hp: safeHp,
      maxHp: safeMax,
      sheet,
      ownerName: role === 'gm' ? ownerName : undefined,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1600);
    if (closeAfter) {
      onClose();
    }
  };

  const adjustHp = (delta: number) => {
    if (!canEdit) return;
    const nextHp = Math.max(0, Math.min(Math.max(1, maxHp), hp + delta));
    setHp(nextHp);
  };

  const hpPct = maxHp > 0 ? Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100))) : 0;
  const hpBarColor =
    hpPct > 55 ? 'bg-emerald-500' : hpPct > 25 ? 'bg-amber-500' : 'bg-rose-500';

  if (!canView) {
    return (
      <div
        className="dw-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
        onClick={onClose}
      >
        <div
          className="dw-modal w-full max-w-md p-6 text-center space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <Lock className="w-8 h-8 text-[#e8cf94] mx-auto" />
          <h2 className="font-display text-lg font-bold uppercase tracking-[0.1em] text-[#f6e6be]">
            Ficha Oculta pelo Mestre
          </h2>
          <p className="text-xs text-[#cfc3aa]">
            Os atributos e segredos de <strong>{mini.name}</strong> estão ocultos para jogadores.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="dw-btn-primary px-5 py-2 text-xs cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="dw-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 pointer-events-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Ficha de ${name}`}
        onClick={(e) => e.stopPropagation()}
        className={`dw-modal w-full flex flex-col overflow-hidden text-stone-200 transition-all ${
          activeTab === 'bag' ? 'max-w-5xl h-[min(90dvh,760px)] max-h-[90dvh]' : 'max-w-4xl max-h-[92dvh]'
        }`}
      >
        {/* Top Modal Header — Dragonwilds Navigation Strip */}
        <div className="dw-modal-header shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded flex items-center justify-center border shrink-0 ${
                sheet.isMonster
                  ? 'bg-rose-950/50 border-rose-400/45 text-rose-200'
                  : 'bg-[#d9be83]/12 border-[#d9be83]/45 text-[#f4dfac]'
              }`}
            >
              {activeTab === 'bag' ? (
                <Backpack className="w-4.5 h-4.5 text-[#f4dfac]" />
              ) : sheet.isMonster ? (
                <Skull className="w-4.5 h-4.5" />
              ) : (
                <ScrollText className="w-4.5 h-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.1em] text-[#f6e6be] truncate">
                {name}
              </div>
              <div className="flex items-center gap-2 flex-wrap mt-0.5">
                <span className="text-[10px] uppercase tracking-[0.14em] text-[#c8b282]">
                  {sheet.isMonster ? 'Monstro / NPC' : 'Personagem'}
                </span>
                {!canEdit && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded border border-white/10 bg-white/[0.04] text-[#b8ad97] flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" />
                    Somente Leitura
                  </span>
                )}
                {ownerName && ownerName !== '__GM__' && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded border border-sky-400/30 bg-sky-950/35 text-sky-200">
                    {ownerName}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {onUpdateMini && (
              <div className="flex items-center gap-2" role="tablist">
                <span className="dw-kbd hidden sm:inline-flex">Q</span>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'sheet'}
                  onClick={() => setActiveTab('sheet')}
                  className={`dw-tab flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    activeTab === 'sheet' ? 'dw-tab-active' : ''
                  }`}
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  <span>Ficha</span>
                </button>
                <span className="text-[10px] text-[#d9be83]/45 select-none">◇</span>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'bag'}
                  onClick={() => setActiveTab('bag')}
                  className={`dw-tab flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    activeTab === 'bag' ? 'dw-tab-active' : ''
                  }`}
                >
                  <Backpack className="w-3.5 h-3.5" />
                  <span>Bolsa</span>
                  <span className="px-1.5 py-0.2 rounded bg-white/[0.08] text-[10px] font-mono text-[#f4dfac]">
                    {bagDisplayCount}
                  </span>
                </button>
                <span className="dw-kbd hidden sm:inline-flex">E</span>
              </div>
            )}

            {savedNotice && (
              <span className="flex items-center gap-1 text-xs text-emerald-300 font-medium">
                <Check className="w-3.5 h-3.5" />
                Salvo
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar ficha"
              className="flex items-center gap-1.5 px-2 py-1 text-stone-300 hover:text-[#fff3d2] hover:bg-white/[0.06] rounded transition-colors cursor-pointer"
            >
              <span className="dw-kbd hidden sm:inline-flex">ESC</span>
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Aba Bolsa 3D estilo Skyrim integrada dentro da Ficha */}
        {activeTab === 'bag' && onUpdateMini ? (
          <InventoryModal
            embedded
            mini={mini}
            inCombat={inCombat}
            canEdit={canEdit}
            onUpdateMini={onUpdateMini}
            onDropItem={onDropItem}
            onClose={onClose}
          />
        ) : (
          <>
        {/* GM Quick Configuration Bar */}
        {role === 'gm' && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5 bg-[#161b25] border-b border-stone-800/90 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="flex items-center gap-1 text-amber-300 font-medium">
                <Crown className="w-3.5 h-3.5" />
                Mestre:
              </span>

              <button
                type="button"
                onClick={() => {
                  const nextIsMonster = !sheet.isMonster;
                  setSheet((prev) => ({
                    ...prev,
                    isMonster: nextIsMonster,
                    hiddenFromPlayers: nextIsMonster ? prev.hiddenFromPlayers : false,
                  }));
                  if (nextIsMonster) setOwnerName('__GM__');
                  else if (ownerName === '__GM__') setOwnerName('');
                }}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                  sheet.isMonster
                    ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                    : 'bg-sky-950/50 border-sky-500/50 text-sky-200'
                }`}
              >
                {sheet.isMonster ? 'Tipo: Monstro / NPC' : 'Tipo: Personagem'}
              </button>

              <select
                value={templateId}
                onChange={(e) => handleApplyTemplate(e.target.value)}
                className="max-w-full px-2.5 py-1 bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-200"
              >
                <option value="">Aplicar Modelo Pronta...</option>
                <optgroup label="Modelos de Monstros">
                  {ALL_SHEET_TEMPLATES.filter((t) => t.isMonster).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.suggestedHp} PV)
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Modelos de Herois">
                  {ALL_SHEET_TEMPLATES.filter((t) => !t.isMonster).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.suggestedHp} PV)
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <select
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="max-w-full px-2.5 py-1 bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-200"
              >
                <option value="">Editavel: Qualquer Jogador</option>
                <option value="__GM__">Editavel: Apenas Mestre</option>
                {users
                  .filter((u) => u.role === 'player')
                  .map((u) => (
                    <option key={u.id} value={u.name}>
                      Jogador: {u.name}
                    </option>
                  ))}
              </select>

              <button
                type="button"
                onClick={() =>
                  setSheet((prev) => ({
                    ...prev,
                    hiddenFromPlayers: !prev.hiddenFromPlayers,
                  }))
                }
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer ${
                  sheet.hiddenFromPlayers
                    ? 'bg-amber-950/60 border-amber-500/60 text-amber-200'
                    : 'bg-[#0c0f15] border-stone-700 text-stone-300'
                }`}
              >
                {sheet.hiddenFromPlayers ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                    <span>Oculta p/ Jogadores</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Visivel p/ Jogadores</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Sheet Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-5 space-y-4 sm:space-y-5">
          {/* Identity Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            <label className="sm:col-span-2 lg:col-span-5 block min-w-0">
              <span className="text-[11px] text-stone-400 block mb-1">Nome</span>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={32}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm font-semibold bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-100 disabled:opacity-70 focus:outline-none focus:border-amber-500"
              />
            </label>
            <label className="lg:col-span-3 block min-w-0">
              <span className="text-[11px] text-stone-400 block mb-1">
                {sheet.isMonster ? 'Tipo / Criatura' : 'Raca / Origem'}
              </span>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={48}
                value={sheet.raceOrType}
                onChange={(e) => setSheet({ ...sheet, raceOrType: e.target.value })}
                placeholder="Ex: Nordico / Dragao"
                className="w-full px-3 py-2 text-xs bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-200 disabled:opacity-70 focus:outline-none focus:border-amber-500"
              />
            </label>
            <label className="lg:col-span-4 block min-w-0">
              <span className="text-[11px] text-stone-400 block mb-1">
                {sheet.isMonster ? 'Papel / Desafio' : 'Classe / Nivel'}
              </span>
              <div className="flex gap-1.5 min-w-0">
                <input
                  type="text"
                  disabled={!canEdit}
                  maxLength={48}
                  value={sheet.classOrRole}
                  onChange={(e) => setSheet({ ...sheet, classOrRole: e.target.value })}
                  placeholder="Classe"
                  className="min-w-0 flex-1 px-2.5 py-2 text-xs bg-[#0c0f15] border border-stone-700 rounded-lg text-stone-200 disabled:opacity-70 focus:outline-none focus:border-amber-500"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  maxLength={24}
                  value={sheet.levelOrCr}
                  onChange={(e) => setSheet({ ...sheet, levelOrCr: e.target.value })}
                  placeholder="Nv/ND"
                  className="w-20 sm:w-24 shrink-0 px-2 py-2 text-xs font-mono-tabular bg-[#0c0f15] border border-stone-700 rounded-lg text-amber-300 disabled:opacity-70 focus:outline-none focus:border-amber-500"
                />
              </div>
            </label>
          </div>

          {/* Combat Vitals Strip: HP + AC + Speed + Initiative */}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-12 gap-3">
            {/* HP Box */}
            <div className="sm:col-span-3 lg:col-span-5 p-3.5 bg-[#0c0f15] border border-stone-800 rounded-xl space-y-2 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                  <Heart className="w-4 h-4 text-rose-400 shrink-0" />
                  Pontos de Vida (PV)
                </span>
                <div className="flex items-center gap-1.5 font-mono-tabular">
                  <input
                    type="number"
                    disabled={!canEdit}
                    min={0}
                    max={9999}
                    value={hp}
                    onChange={(e) => setHp(Math.max(0, parseInt(e.target.value || '0', 10)))}
                    className="w-16 px-2 py-1 text-sm font-bold text-center bg-[#161b24] border border-stone-700 rounded text-stone-100 disabled:opacity-70"
                  />
                  <span className="text-stone-500">/</span>
                  <input
                    type="number"
                    disabled={!canEdit}
                    min={1}
                    max={9999}
                    value={maxHp}
                    onChange={(e) =>
                      setMaxHp(Math.max(1, parseInt(e.target.value || '1', 10)))
                    }
                    className="w-16 px-2 py-1 text-sm font-bold text-center bg-[#161b24] border border-stone-700 rounded text-stone-300 disabled:opacity-70"
                  />
                </div>
              </div>

              <div className="w-full h-2 bg-stone-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all ${hpBarColor}`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <div className="flex items-center gap-1">
                    {[-5, -1].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => adjustHp(delta)}
                        className="px-2 py-0.5 text-[11px] font-mono-tabular bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/30 rounded text-rose-200 cursor-pointer"
                      >
                        {delta} PV
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    {[+1, +5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => adjustHp(delta)}
                        className="px-2 py-0.5 text-[11px] font-mono-tabular bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/30 rounded text-emerald-200 cursor-pointer"
                      >
                        +{delta} PV
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* AC, Speed, Initiative */}
            <div className="lg:col-span-2 p-3.5 bg-[#0c0f15] border border-stone-800 rounded-xl flex flex-col justify-between gap-2 min-w-0">
              <span
                className="flex items-center gap-1.5 text-[11px] text-stone-400 whitespace-nowrap"
                title="Classe de Armadura"
              >
                <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>CA</span>
              </span>
              <input
                type="number"
                disabled={!canEdit}
                min={1}
                max={50}
                value={sheet.ac}
                onChange={(e) =>
                  setSheet({ ...sheet, ac: Math.max(1, parseInt(e.target.value || '10', 10)) })
                }
                className="w-full px-2 py-1.5 text-lg font-bold font-mono-tabular text-center bg-[#161b24] border border-stone-700 rounded-lg text-sky-300 disabled:opacity-70"
              />
            </div>

            <div className="lg:col-span-3 p-3.5 bg-[#0c0f15] border border-stone-800 rounded-xl flex flex-col justify-between gap-2 min-w-0">
              <span className="text-[11px] text-stone-400 whitespace-nowrap">Deslocamento</span>
              <input
                type="text"
                disabled={!canEdit}
                maxLength={32}
                value={sheet.speed}
                onChange={(e) => setSheet({ ...sheet, speed: e.target.value })}
                className="w-full px-2.5 py-2 text-xs font-mono-tabular text-center bg-[#161b24] border border-stone-700 rounded-lg text-stone-200 disabled:opacity-70"
              />
            </div>

            <div className="lg:col-span-2 p-3.5 bg-[#0c0f15] border border-stone-800 rounded-xl flex flex-col justify-between gap-2 min-w-0">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] text-stone-400 whitespace-nowrap">Iniciativa</span>
                <button
                  type="button"
                  title="Rolar Iniciativa (d20 + bonus)"
                  onClick={() => onRollDice(20, sheet.initiativeBonus)}
                  className="p-1 text-amber-400 hover:text-amber-300 bg-[#181d27] rounded cursor-pointer shrink-0"
                >
                  <Dices className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="number"
                disabled={!canEdit}
                min={-10}
                max={30}
                value={sheet.initiativeBonus}
                onChange={(e) =>
                  setSheet({
                    ...sheet,
                    initiativeBonus: parseInt(e.target.value || '0', 10) || 0,
                  })
                }
                className="w-full px-2 py-1.5 text-base font-bold font-mono-tabular text-center bg-[#161b24] border border-stone-700 rounded-lg text-amber-300 disabled:opacity-70"
              />
            </div>
          </div>

          {/* 6 Attributes with clickable d20 + Modifier Roll */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Atributos (clique no dado para testar d20 + mod)
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 sm:gap-2.5">
              {STAT_FIELDS.map(({ key, label }) => {
                const score = sheet.stats[key];
                const mod = calcMod(score);
                return (
                  <div
                    key={key}
                    className="p-2.5 bg-[#0c0f15] border border-stone-800 rounded-xl flex flex-col items-center gap-1.5 min-w-0"
                  >
                    <span className="text-[11px] font-bold tracking-wider text-stone-400">
                      {label}
                    </span>
                    <input
                      type="number"
                      disabled={!canEdit}
                      min={1}
                      max={30}
                      value={score}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(30, parseInt(e.target.value || '10', 10)));
                        setSheet({
                          ...sheet,
                          stats: { ...sheet.stats, [key]: val },
                        });
                      }}
                      className="w-full max-w-[4.5rem] px-1.5 py-1 text-base font-bold font-mono-tabular text-center bg-[#161b24] border border-stone-700 rounded-lg text-stone-100 disabled:opacity-70"
                    />
                    <button
                      type="button"
                      onClick={() => onRollDice(20, mod)}
                      title={`Rolar Teste de ${label} (d20 ${formatMod(mod)})`}
                      className="w-full flex items-center justify-center gap-1 py-1 text-xs font-mono-tabular font-semibold bg-[#181d27] hover:bg-amber-600 hover:text-stone-950 border border-stone-700/80 rounded-md text-amber-300 transition-colors cursor-pointer"
                    >
                      <Dices className="w-3 h-3" />
                      <span>{formatMod(mod)}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Attacks & Combat Actions */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-300">
                <Swords className="w-3.5 h-3.5 text-amber-400" />
                Ataques & Acoes
              </h3>
              {canEdit && sheet.attacks.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    setSheet({
                      ...sheet,
                      attacks: [...sheet.attacks, { name: 'Novo Ataque', bonus: '+4', damage: '1d8+2' }],
                    })
                  }
                  className="flex items-center gap-1 px-2.5 py-1 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-amber-300 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Ataque</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {sheet.attacks.map((atk, idx) => (
                <div
                  key={idx}
                  className="p-2.5 bg-[#0c0f15] border border-stone-800 rounded-xl space-y-2 min-w-0"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_5rem_minmax(0,13.5rem)] gap-2">
                    <input
                      type="text"
                      disabled={!canEdit}
                      maxLength={48}
                      value={atk.name}
                      onChange={(e) => {
                        const next = [...sheet.attacks];
                        next[idx] = { ...atk, name: e.target.value };
                        setSheet({ ...sheet, attacks: next });
                      }}
                      placeholder="Nome da arma / magia"
                      className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-100 disabled:opacity-70"
                    />
                    <input
                      type="text"
                      disabled={!canEdit}
                      maxLength={12}
                      value={atk.bonus}
                      onChange={(e) => {
                        const next = [...sheet.attacks];
                        next[idx] = { ...atk, bonus: e.target.value };
                        setSheet({ ...sheet, attacks: next });
                      }}
                      placeholder="+5"
                      className="w-full px-2 py-1.5 text-xs font-mono-tabular text-center bg-[#161b24] border border-stone-700 rounded-lg text-amber-300 disabled:opacity-70"
                    />
                    <input
                      type="text"
                      disabled={!canEdit}
                      maxLength={48}
                      value={atk.damage}
                      onChange={(e) => {
                        const next = [...sheet.attacks];
                        next[idx] = { ...atk, damage: e.target.value };
                        setSheet({ ...sheet, attacks: next });
                      }}
                      placeholder="1d8+3 Cortante"
                      className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-[#161b24] border border-stone-700 rounded-lg text-stone-200 disabled:opacity-70"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        className="flex items-center gap-1.5 text-[11px] text-stone-300 whitespace-nowrap cursor-pointer"
                        title="Marcado: no combate rola d20 + bônus contra a CA do alvo antes do dano. Desmarcado: acerta sozinho (ex.: Mísseis Mágicos) e só rola o dano."
                      >
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={atk.needsHit !== false}
                          onChange={(e) => {
                            const next = [...sheet.attacks];
                            next[idx] = { ...atk, needsHit: e.target.checked };
                            setSheet({ ...sheet, attacks: next });
                          }}
                          className="accent-amber-500"
                        />
                        Pede acerto
                      </label>
                      <label
                        className="flex items-center gap-1.5 text-[11px] text-stone-300 whitespace-nowrap"
                        title="Alcance em casas. Vazio = corpo a corpo (1 casa), ou 12 se o nome parece de arma à distância/magia."
                      >
                        <span>Alcance</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          disabled={!canEdit}
                          value={typeof atk.range === 'number' ? atk.range : ''}
                          placeholder="1"
                          onChange={(e) => {
                            const next = [...sheet.attacks];
                            const v = parseInt(e.target.value, 10);
                            next[idx] = { ...atk, range: Number.isFinite(v) && v > 0 ? Math.min(60, v) : undefined };
                            setSheet({ ...sheet, attacks: next });
                          }}
                          className="w-14 px-1.5 py-1 text-xs text-center bg-[#161b24] border border-stone-700 rounded-lg text-stone-200 disabled:opacity-70"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                      {onStartAttackAim && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartAttackAim(mini.id, {
                              name: atk.name || 'Ataque',
                              bonus: parseAttackBonus(atk.bonus),
                              damage: atk.damage || '',
                            })
                          }
                          title={`Direcionar ataque "${atk.name}" no tabuleiro em linha reta + rolar d20 ${atk.bonus}`}
                          className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-rose-600/25 hover:bg-rose-500 hover:text-stone-950 border border-rose-500/50 rounded-lg text-rose-200 transition-colors cursor-pointer"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          <span>Atacar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onRollDice(20, parseAttackBonus(atk.bonus), 1, `${atk.name || 'Ataque'} · Acerto`)
                        }
                        title={`Rolar Acerto (${atk.name}: 1d20 ${atk.bonus})`}
                        className="flex items-center gap-1 px-2 py-1.5 text-xs font-medium bg-amber-600/20 hover:bg-amber-600 hover:text-stone-950 border border-amber-500/40 rounded-lg text-amber-300 transition-colors cursor-pointer"
                      >
                        <Dices className="w-3.5 h-3.5" />
                        <span>d20</span>
                      </button>
                      {(() => {
                        const dmg = parseDiceFormula(atk.damage);
                        if (!dmg) return null;
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              onRollDice(dmg.die, dmg.modifier, dmg.count, `${atk.name || 'Ataque'} · Dano`)
                            }
                            title={`Rolar Dano (${atk.name}: ${dmg.notation})`}
                            className="flex items-center gap-1 px-2 py-1.5 text-xs font-semibold bg-orange-600/25 hover:bg-orange-500 hover:text-stone-950 border border-orange-500/50 rounded-lg text-orange-200 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Dices className="w-3.5 h-3.5" />
                            <span>{dmg.notation}</span>
                          </button>
                        );
                      })()}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setSheet({
                              ...sheet,
                              attacks: sheet.attacks.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remover ataque"
                          className="p-1.5 text-stone-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {sheet.attacks.length === 0 && (
                <p className="text-xs text-stone-500 italic">Nenhum ataque cadastrado.</p>
              )}
            </div>
          </div>

          {/* Abilities, Equipment & Notes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex flex-col min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-300 mb-1.5 min-h-[26px]">
                <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span>Habilidades, Magias & Tracos</span>
              </span>
              <textarea
                rows={4}
                disabled={!canEdit}
                maxLength={1500}
                value={sheet.abilities}
                onChange={(e) => setSheet({ ...sheet, abilities: e.target.value })}
                placeholder="Magias preparadas, talentos, resistencias, acoes lendarias..."
                className="w-full flex-1 p-2.5 text-xs bg-[#0c0f15] border border-stone-700 rounded-xl text-stone-200 disabled:opacity-70 focus:outline-none focus:border-amber-500"
              />
            </label>

            <div className="flex flex-col space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 min-h-[26px]">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-stone-300">
                  <Backpack className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{sheet.isMonster ? 'Tesouro / Loot' : 'Equipamento & Mochila'}</span>
                </span>
                {onUpdateMini && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('bag')}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-amber-200 transition-colors cursor-pointer shrink-0"
                  >
                    <Backpack className="w-3.5 h-3.5" />
                    <span>Abrir Bolsa 3D ({bagDisplayCount})</span>
                  </button>
                )}
              </div>
              {onUpdateMini && (
                <button
                  type="button"
                  onClick={() => setActiveTab('bag')}
                  className="w-full flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0c0f15] hover:bg-[#141a26] border border-stone-700/80 hover:border-amber-500/50 text-[11px] text-left transition-colors cursor-pointer"
                  title="Clique para abrir a Bolsa 3D estilo Skyrim e equipar armas, armaduras ou beber poções"
                >
                  {rightWeaponMeta ? (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200 font-medium">
                      Dir: {rightWeaponMeta.label}
                    </span>
                  ) : null}
                  {leftWeaponMeta ? (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-200 font-medium">
                      Esq: {leftWeaponMeta.label}
                    </span>
                  ) : null}
                  {!rightWeaponMeta && !leftWeaponMeta && (
                    <span className="text-stone-400">Sem armas equipadas</span>
                  )}
                  <span className="ml-auto flex items-center gap-1 font-mono text-amber-300 shrink-0">
                    <Coins className="w-3 h-3" />
                    {goldCount} PO
                  </span>
                </button>
              )}
              <textarea
                rows={onUpdateMini ? 3 : 4}
                disabled={!canEdit}
                maxLength={1500}
                value={sheet.equipment}
                onChange={(e) => setSheet({ ...sheet, equipment: e.target.value })}
                placeholder="Anotacoes extras de equipamento, itens magicos..."
                className="w-full flex-1 p-2.5 text-xs bg-[#0c0f15] border border-stone-700 rounded-xl text-stone-200 disabled:opacity-70 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          <label className="block">
            <span className="text-xs font-semibold text-stone-300 block mb-1.5">
              {sheet.isMonster ? 'Taticas & Anotacoes do Mestre' : 'Historia & Anotacoes'}
            </span>
            <textarea
              rows={2}
              disabled={!canEdit}
              maxLength={1500}
              value={sheet.notes}
              onChange={(e) => setSheet({ ...sheet, notes: e.target.value })}
              placeholder="Anotacoes de sessao, condicoes, segredos..."
              className="w-full p-2.5 text-xs bg-[#0c0f15] border border-stone-700 rounded-xl text-stone-200 disabled:opacity-70 focus:outline-none focus:border-amber-500"
            />
          </label>

          {canEdit && (
            <label className="block">
              <span className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-stone-300 mb-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Contexto do personagem (IA)</span>
                <span className="font-normal text-stone-500">
                  — a IA usa isto quando ele fala e age; outros personagens não sabem
                </span>
              </span>
              <textarea
                rows={4}
                maxLength={2000}
                value={sheet.aiContext || ''}
                onChange={(e) => setSheet({ ...sheet, aiContext: e.target.value })}
                placeholder={
                  'História: ferreiro da vila há 30 anos, perdeu o filho para os goblins.\n' +
                  'O que sabe: viu o mercador sair da taverna com um encapuzado na noite do crime.\n' +
                  'Segredo: deve dinheiro ao chefe da guarda; não conta a estranhos.\n' +
                  'Objetivo: quer vingança contra os goblins da caverna ao norte.\n' +
                  'Jeito de falar: rabugento, frases curtas, chama todo mundo de "rapaz".'
                }
                className="w-full p-2.5 text-xs bg-[#0c0f15] border border-sky-900/60 rounded-xl text-stone-200 focus:outline-none focus:border-sky-500"
              />
            </label>
          )}
        </div>

        {/* Bottom Modal Footer */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-5 py-3 bg-[#0c0f15] border-t border-stone-800">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSaveToLibrary}
              title="Salvar modelo desta ficha na sua biblioteca pessoal para invocar em outros mapas"
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                libraryNotice
                  ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                  : 'bg-[#181d27] hover:bg-[#222938] border-stone-700 text-stone-300 hover:text-amber-300'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 text-amber-400" />
              <span>{libraryNotice ? 'Salvo na Biblioteca! ✓' : 'Salvar na Biblioteca'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              title="Exportar arquivo .json da ficha para seu computador"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-stone-300 hover:text-white cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>Exportar JSON</span>
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Importar ficha de arquivo .json do seu computador"
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-[#181d27] hover:bg-[#222938] border border-stone-700 rounded-lg text-stone-300 hover:text-white cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Importar JSON</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="dw-btn px-3.5 py-2 text-xs cursor-pointer"
            >
              Fechar
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="dw-btn px-3.5 py-2 text-xs text-[#f4dfac] cursor-pointer"
                >
                  Salvar
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="dw-btn-primary px-4 py-2 text-xs cursor-pointer"
                >
                  Salvar & Fechar
                </button>
              </>
            )}
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
};
