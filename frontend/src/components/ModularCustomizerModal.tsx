import React, { useMemo, useState } from 'react';
import {
  Check,
  Footprints,
  Play,
  Shield,
  Sparkles,
  Swords,
  User,
  X,
} from 'lucide-react';
import type {
  MiniatureData,
  ModularEquipmentConfig,
  QuaterniusOutfitStyle,
  QuaterniusRaceId,
} from '../types/vtt';
import {
  getDefaultModularConfig,
  getRaceUrl,
  inferRaceFromUrl,
  isQuaterniusModularUrl,
  QUATERNIUS_ARMOR_TINTS,
  QUATERNIUS_HAIRS,
  QUATERNIUS_PRESETS,
  QUATERNIUS_RACES,
  QUATERNIUS_WEAPONS,
} from '../engine/modularCharacter';
import { ModelPreview3D } from './ModelPreview3D';

interface ModularCustomizerModalProps {
  mini: MiniatureData;
  onClose: () => void;
  onApply: (patch: Partial<MiniatureData>) => void;
  defaultTab?: CustomizerTab;
  titleOverride?: string;
  confirmLabel?: string;
}

type CustomizerTab = 'presets' | 'body' | 'armor' | 'weapons';

const OUTFIT_STYLES: Array<{ id: QuaterniusOutfitStyle; label: string }> = [
  { id: 'none', label: 'Sem peça' },
  { id: 'ranger', label: 'Armadura / Patrulheiro' },
  { id: 'peasant', label: 'Túnica / Leve' },
];

export const ModularCustomizerModal: React.FC<ModularCustomizerModalProps> = ({
  mini,
  onClose,
  onApply,
  defaultTab,
  titleOverride,
  confirmLabel,
}) => {
  const alreadyModular = isQuaterniusModularUrl(mini.remoteUrl || mini.assetId);
  const initialRace: QuaterniusRaceId =
    mini.modularEquipment?.race ||
    (alreadyModular ? inferRaceFromUrl(mini.remoteUrl || mini.assetId) : 'human_male');

  const [draft, setDraft] = useState<ModularEquipmentConfig>(() => ({
    ...getDefaultModularConfig(initialRace),
    ...(mini.modularEquipment || {}),
    race: initialRace,
  }));
  const [tab, setTab] = useState<CustomizerTab>(defaultTab || 'weapons');
  const [animMode, setAnimMode] = useState<'idle' | 'walk' | 'run' | 'attack'>('idle');
  const [attackNonce, setAttackNonce] = useState(0);

  const raceMeta = useMemo(
    () => QUATERNIUS_RACES.find((r) => r.id === draft.race) || QUATERNIUS_RACES[0],
    [draft.race]
  );

  const rightWeapons = useMemo(
    () => QUATERNIUS_WEAPONS.filter((w) => w.allowRight),
    []
  );
  const leftWeapons = useMemo(
    () => QUATERNIUS_WEAPONS.filter((w) => w.allowLeft),
    []
  );

  const updateDraft = (patch: Partial<ModularEquipmentConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSave = () => {
    const raceUrl = getRaceUrl(draft.race);
    onApply({
      format: 'glb',
      assetId: undefined,
      remoteUrl: raceUrl,
      assetName: `${raceMeta.label} (Modular)`,
      finish: 'original',
      fixZUp: false,
      modelRotX: 0,
      modelRotY: 0,
      modelRotZ: 0,
      autoRig: false,
      rigConfig: null,
      modularEquipment: { ...draft },
    });
    onClose();
  };

  const previewUrl = getRaceUrl(draft.race);

  const triggerAttackPreview = () => {
    setAnimMode('idle');
    setAttackNonce((n) => n + 1);
    window.setTimeout(() => setAnimMode('attack'), 20);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-[#10141d] border border-amber-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-stone-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-stone-800 bg-[#151b27]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
              <Swords className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-amber-200 leading-tight">
                {titleOverride || `Armadura & Armas Modulares — ${mini.name}`}
              </h3>
              <p className="text-[11px] text-stone-400">
                Quaternius CC0 · Troque peças da armadura, destaque armas nas mãos e teste a corrida nativa
              </p>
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
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left: Live 3D Preview + Animation Tester */}
          <div className="w-full md:w-[320px] shrink-0 p-4 border-b md:border-b-0 md:border-r border-stone-800 flex flex-col items-center gap-3 bg-[#0c1018]">
            <ModelPreview3D
              key={`mod-preview-${attackNonce}`}
              format="glb"
              remoteUrl={previewUrl}
              footprint={1}
              scaleMultiplier={1}
              showBase={mini.showBase}
              baseStyle={mini.baseStyle || 'rune'}
              finish="original"
              color={mini.color || '#3b82f6'}
              isPropOnly={false}
              autoRotate={animMode === 'idle'}
              sizePx={280}
              modularEquipment={draft}
              previewAnimMode={animMode}
              label="Arraste para girar"
            />

            <div className="w-full">
              <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-1.5 font-semibold">
                Testar Animação Nativa
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => setAnimMode('idle')}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    animMode === 'idle'
                      ? 'bg-amber-600/30 border-amber-400 text-amber-200'
                      : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                  }`}
                >
                  Parado
                </button>
                <button
                  type="button"
                  onClick={() => setAnimMode('walk')}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    animMode === 'walk'
                      ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                      : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                  }`}
                >
                  Andar
                </button>
                <button
                  type="button"
                  onClick={() => setAnimMode('run')}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                    animMode === 'run'
                      ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                      : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                  }`}
                >
                  <Footprints className="w-3 h-3" />
                  Correr
                </button>
                <button
                  type="button"
                  onClick={triggerAttackPreview}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                    animMode === 'attack'
                      ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                      : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                  }`}
                >
                  <Play className="w-3 h-3" />
                  Atacar
                </button>
              </div>
            </div>

            {!alreadyModular && (
              <div className="w-full text-[11px] text-amber-200/90 bg-amber-950/40 border border-amber-700/50 rounded-lg px-2.5 py-2">
                Ao salvar, <strong>{mini.name}</strong> passará a usar este boneco modular Quaternius com animações nativas e equipamento destacável.
              </div>
            )}
          </div>

          {/* Right: Controls */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Tabs */}
            <div className="flex gap-1.5 px-4 pt-3 pb-2 border-b border-stone-800 bg-[#121722] shrink-0">
              {[
                { id: 'weapons' as const, label: 'Armas & Escudo', icon: Swords },
                { id: 'armor' as const, label: 'Armadura', icon: Shield },
                { id: 'body' as const, label: 'Raça & Cabelo', icon: User },
                { id: 'presets' as const, label: 'Presets Prontos', icon: Sparkles },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      tab === t.id
                        ? 'bg-amber-600/25 border-amber-500 text-amber-200'
                        : 'bg-[#171d29] border-stone-700/70 text-stone-300 hover:border-stone-500'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {tab === 'presets' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {QUATERNIUS_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraft({ ...preset.config })}
                      className="text-left p-3 rounded-xl bg-[#161c28] hover:bg-[#1d2536] border border-stone-700/80 hover:border-amber-500/60 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-200">{preset.name}</span>
                        <span
                          className="w-3 h-3 rounded-full border border-white/20 shrink-0"
                          style={{ backgroundColor: preset.color }}
                        />
                      </div>
                      <p className="text-[11px] text-stone-400 mt-1">{preset.description}</p>
                    </button>
                  ))}
                </div>
              )}

              {tab === 'body' && (
                <div className="space-y-4">
                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">Raça & Corpo Base</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {QUATERNIUS_RACES.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => updateDraft({ race: r.id })}
                          className={`px-3 py-2 rounded-lg text-xs font-medium border text-left transition-colors cursor-pointer ${
                            draft.race === r.id
                              ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                              : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {raceMeta.supportsSkinTone && (
                    <div>
                      <div className="text-xs font-semibold text-stone-300 mb-2">Tom de Pele</div>
                      <div className="flex gap-2">
                        {[
                          { id: 'light' as const, label: 'Claro' },
                          { id: 'dark' as const, label: 'Escuro' },
                        ].map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => updateDraft({ skinTone: st.id })}
                            className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                              (draft.skinTone || 'light') === st.id
                                ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                                : 'bg-[#161c28] border-stone-700 text-stone-300'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">
                      Cabelo Modular {draft.hood ? '(oculto enquanto usa Capuz)' : ''}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {QUATERNIUS_HAIRS.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => updateDraft({ hair: h.id })}
                          className={`px-2.5 py-1.5 rounded-lg text-xs border text-left cursor-pointer ${
                            (draft.hair || 'none') === h.id
                              ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                              : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                          }`}
                        >
                          {h.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => updateDraft({ beard: !draft.beard })}
                      className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                        draft.beard
                          ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                          : 'bg-[#161c28] border-stone-700 text-stone-300'
                      }`}
                    >
                      {draft.beard ? '✓ Barba equipada' : '+ Adicionar Barba'}
                    </button>
                    {raceMeta.hasHorns && (
                      <button
                        type="button"
                        onClick={() => updateDraft({ hideHorns: !draft.hideHorns })}
                        className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                          !draft.hideHorns
                            ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                            : 'bg-[#161c28] border-stone-700 text-stone-300'
                        }`}
                      >
                        {draft.hideHorns ? 'Mostrar Chifres' : '✓ Chifres visíveis'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {tab === 'armor' && (
                <div className="space-y-4">
                  {/* Main armor slots */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'torso', label: 'Peitoral / Tronco' },
                        { key: 'arms', label: 'Mangas / Braços' },
                        { key: 'legs', label: 'Calças / Pernas' },
                        { key: 'boots', label: 'Botas / Pés' },
                      ] as const
                    ).map((slot) => (
                      <div key={slot.key} className="bg-[#151b27] border border-stone-800 rounded-xl p-2.5">
                        <div className="text-[11px] font-semibold text-stone-300 mb-1.5">{slot.label}</div>
                        <div className="grid grid-cols-3 gap-1">
                          {OUTFIT_STYLES.map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => updateDraft({ [slot.key]: st.id })}
                              className={`px-1.5 py-1.5 rounded-lg text-[10px] font-medium border transition-colors cursor-pointer ${
                                (draft[slot.key] || 'none') === st.id
                                  ? 'bg-amber-600/30 border-amber-400 text-amber-100'
                                  : 'bg-[#10141d] border-stone-700/80 text-stone-400 hover:text-stone-200'
                              }`}
                            >
                              {st.id === 'none' ? 'Nenhum' : st.id === 'ranger' ? 'Armadura' : 'Túnica'}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Extra modular armor plates */}
                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">
                      Peças & Proteções Extras (Ligar / Desligar)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { key: 'hood', label: 'Capuz' },
                          { key: 'pauldrons', label: 'Ombreiras' },
                          { key: 'bracers', label: 'Braçadeiras' },
                          { key: 'belts', label: 'Cintos & Bolsas' },
                          { key: 'kneepads', label: 'Joelheiras' },
                        ] as const
                      ).map((acc) => {
                        const active = Boolean(draft[acc.key]);
                        return (
                          <button
                            key={acc.key}
                            type="button"
                            onClick={() => updateDraft({ [acc.key]: !active })}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                              active
                                ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100'
                                : 'bg-[#161c28] border-stone-700 text-stone-400 hover:text-stone-200'
                            }`}
                          >
                            {active ? `✓ ${acc.label}` : `+ ${acc.label}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Texture variant + metallic armor mode */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="bg-[#151b27] border border-stone-800 rounded-xl p-2.5">
                      <div className="text-[11px] font-semibold text-stone-300 mb-1.5">
                        Textura Base da Armadura
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([1, 2, 3] as const).map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => updateDraft({ rangerVariant: v, peasantVariant: v })}
                            className={`px-2 py-1.5 rounded-lg text-xs border cursor-pointer ${
                              (draft.rangerVariant || 1) === v
                                ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                                : 'bg-[#10141d] border-stone-700 text-stone-300'
                            }`}
                          >
                            {v === 1 ? 'Estilo 1' : v === 2 ? 'Estilo 2' : 'Estilo 3'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#151b27] border border-stone-800 rounded-xl p-2.5 flex flex-col justify-between">
                      <div className="text-[11px] font-semibold text-stone-300 mb-1.5">
                        Material da Armadura
                      </div>
                      <button
                        type="button"
                        onClick={() => updateDraft({ metallicArmor: !draft.metallicArmor })}
                        className={`w-full px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          draft.metallicArmor
                            ? 'bg-sky-600/30 border-sky-400 text-sky-100'
                            : 'bg-[#10141d] border-stone-700 text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        {draft.metallicArmor ? '🛡️ Placas Metálicas (Ativo)' : 'Couro / Tecido (Clique p/ Aço)'}
                      </button>
                    </div>
                  </div>

                  {/* Color tint */}
                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">Cor / Pintura da Armadura</div>
                    <div className="flex flex-wrap gap-2">
                      {QUATERNIUS_ARMOR_TINTS.map((t) => {
                        const selected = (draft.armorTint || '') === t.id;
                        return (
                          <button
                            key={t.label}
                            type="button"
                            onClick={() => updateDraft({ armorTint: t.id })}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer ${
                              selected
                                ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                                : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/30"
                              style={{ background: t.swatch }}
                            />
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'weapons' && (
                <div className="space-y-4">
                  {/* Right Hand */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-amber-200">
                        ⚔️ Mão Direita (Arma Principal)
                      </span>
                      <button
                        type="button"
                        onClick={() => updateDraft({ rightHandWeapon: 'none' })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                          !draft.rightHandWeapon || draft.rightHandWeapon === 'none'
                            ? 'bg-rose-600/25 border-rose-400 text-rose-100'
                            : 'bg-[#161c28] border-stone-700 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Destacar / Desarmado
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {rightWeapons.map((w) => {
                        const active = draft.rightHandWeapon === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => updateDraft({ rightHandWeapon: w.id })}
                            className={`px-2.5 py-2 rounded-lg text-left border transition-colors cursor-pointer ${
                              active
                                ? 'bg-amber-600/25 border-amber-400 text-amber-100'
                                : 'bg-[#161c28] border-stone-700/80 text-stone-300 hover:border-stone-500'
                            }`}
                          >
                            <div className="text-xs font-medium truncate">{w.label}</div>
                            <div className="text-[10px] text-stone-400">{w.category}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Left Hand */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-sky-200">
                        🛡️ Mão Esquerda (Escudo / Arma Secundária)
                      </span>
                      <button
                        type="button"
                        onClick={() => updateDraft({ leftHandWeapon: 'none' })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                          !draft.leftHandWeapon || draft.leftHandWeapon === 'none'
                            ? 'bg-rose-600/25 border-rose-400 text-rose-100'
                            : 'bg-[#161c28] border-stone-700 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        Destacar / Mão Livre
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {leftWeapons.map((w) => {
                        const active = draft.leftHandWeapon === w.id;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => updateDraft({ leftHandWeapon: w.id })}
                            className={`px-2.5 py-2 rounded-lg text-left border transition-colors cursor-pointer ${
                              active
                                ? 'bg-sky-600/25 border-sky-400 text-sky-100'
                                : 'bg-[#161c28] border-stone-700/80 text-stone-300 hover:border-stone-500'
                            }`}
                          >
                            <div className="text-xs font-medium truncate">{w.label}</div>
                            <div className="text-[10px] text-stone-400">{w.category}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-stone-800 bg-[#151b27]">
          <div className="text-[11px] text-stone-400">
            Arma e armadura sincronizam para todos os jogadores na sala.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#1a2130] border border-stone-700 text-stone-300 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-stone-950 cursor-pointer shadow-lg shadow-amber-900/30"
            >
              <Check className="w-4 h-4" />
              {confirmLabel || 'Aplicar na Mesa'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
