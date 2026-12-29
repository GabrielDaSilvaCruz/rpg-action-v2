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
  type QuaterniusWeaponOption,
} from '../engine/modularCharacter';
import { magicFocus } from '../utils/archery';
import { ModelPreview3D } from './ModelPreview3D';
import { FANTASY_HEROES, HERO_DYES, LINEAGES, RELIC_ARMOR, lineageOf } from '../engine/heroLineages';

const heroChoices = [...FANTASY_HEROES, ...QUATERNIUS_PRESETS.filter(hero => !FANTASY_HEROES.includes(hero))];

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

function WeaponLabel({ weapon }: { weapon: QuaterniusWeaponOption }) {
  return (
    <>
      {weapon.icon && (
        <div className="mb-1.5 flex h-20 w-full items-center justify-center overflow-hidden rounded-md border border-[#d9be83]/20 bg-[#151a28]">
          <img
            src={weapon.icon}
            alt=""
            width={192}
            height={192}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-contain"
          />
        </div>
      )}
      <div className="text-xs font-semibold leading-tight truncate">{weapon.label}</div>
      <div className="text-[10px] text-stone-400">{weapon.category}</div>
    </>
  );
}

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
  const [portrait, setPortrait] = useState(false);
  const [chosenHero, setChosenHero] = useState<string>();
  const lineage = lineageOf(draft.race);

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
    setChosenHero(undefined);
    setDraft((prev) => ({
      ...prev,
      ...patch,
      // Os mantos já incluem a gola e as proteções dos ombros.
      ...(patch.pauldrons || patch.scarfTint ? { regalia: undefined } : {}),
    }));
  };

  const chooseBody = (id: typeof lineage.id, gender: 'male' | 'female') => {
    const race: QuaterniusRaceId = `${id}_${gender}`;
    updateDraft({
      race,
      ...(gender === 'male' && draft.torso === 'short' ? { torso: 'ranger' } : {}),
      ...(gender === 'male' && draft.legs === 'short' ? { legs: 'ranger' } : {}),
      ...(lineage.id !== id ? { hideHorns: id !== 'tiefling' } : {}),
      ...(draft.hair?.startsWith('hair_buzzed')
        ? { hair: gender === 'female' ? 'hair_buzzed_female' : 'hair_buzzed' } : {}),
    });
  };
  const choice = (label: string, active: boolean, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={active} onClick={onClick}
      className={`px-3 py-2 text-xs rounded-lg border cursor-pointer transition-colors ${active
        ? 'bg-amber-600/25 border-amber-400 text-amber-100'
        : 'bg-[#161c28] border-stone-700 text-stone-300 hover:border-stone-500'}`}>
      {label}
    </button>
  );
  const swatches = (field: 'hairTint' | 'legTint' | 'tunicTint' | 'scarfTint', label: string) => (
    <fieldset>
      <legend className="text-xs font-semibold text-stone-300 mb-2">{label}</legend>
      <div className="flex gap-2 flex-wrap">
        {HERO_DYES.map(([name, value]) => {
          const active = (draft[field] || '') === value;
          const hint = !value && field === 'scarfTint' ? 'Sem gola' : name;
          return (
            <button key={name} type="button" title={hint} aria-label={label + ' · ' + hint}
              aria-pressed={active} onClick={() => updateDraft({ [field]: value })}
              className={`w-6 h-6 rounded-full border border-white/30 grid place-items-center cursor-pointer hover:scale-110 ${active ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-[#10141d]' : ''}`}
              style={{ background: value || 'linear-gradient(135deg,#374151 45%,#d6d3d1 47% 53%,#374151 55%)' }}>
              {active && <Check className="w-4 h-4 text-white drop-shadow-[0_1px_1px_black]" />}
            </button>
          );
        })}
      </div>
    </fieldset>
  );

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
      className="dw-backdrop fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-3"
      onClick={onClose}
    >
      <div
        className="dw-modal w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden text-stone-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header estilo Dragonwilds */}
        <div className="dw-modal-header shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded bg-[#d9be83]/14 border border-[#d9be83]/45 flex items-center justify-center text-[#f4dfac]">
              <Swords className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold uppercase tracking-[0.1em] text-[#f6e6be] leading-tight truncate">
                {titleOverride || `Personalizar Herói — ${mini.name}`}
              </h3>
              <p className="text-[11px] text-[#b8ad97] truncate">
                {raceMeta.label} · Arraste a prévia 3D para girar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-2 py-1 shrink-0 rounded text-[#b8ad97] hover:text-[#fff3d2] hover:bg-white/[0.06] cursor-pointer transition-colors"
          >
            <span className="dw-kbd hidden sm:inline-flex">ESC</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          {/* Left: Live 3D Preview + Animation Tester */}
          <div className="dw-rail w-full md:w-[300px] lg:w-[320px] shrink-0 p-3 sm:p-4 border-b md:border-b-0 md:border-r flex flex-col items-center gap-3 md:overflow-y-auto">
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
              autoRotate={false}
              portrait={portrait}
              sizePx={288}
              modularEquipment={draft}
              previewAnimMode={animMode}
              label="Arraste para girar"
            />
            <div className="grid grid-cols-2 gap-1 w-full">
              {choice('Corpo inteiro', !portrait, () => setPortrait(false))}
              {choice('Retrato', portrait, () => setPortrait(true))}
            </div>

            <div className="w-full">
              <div className="text-[10px] uppercase tracking-wider text-stone-400 mb-1.5 font-semibold">
                Testar animação
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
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

            {chosenHero && <p className="text-xs text-stone-300">
              {QUATERNIUS_PRESETS.find(p => p.id === chosenHero)?.description}
            </p>}
            {!alreadyModular && (
              <div className="w-full text-[11px] text-amber-200/90 bg-amber-950/40 border border-amber-700/50 rounded-lg px-2.5 py-2">
                Ao salvar, <strong>{mini.name}</strong> passará a usar este boneco modular Quaternius com animações nativas e equipamento destacável.
              </div>
            )}
          </div>

          {/* Right: Controls */}
          <div className="flex-1 min-w-0 flex flex-col md:min-h-0 md:overflow-hidden">
            {/* Tabs estilo Dragonwilds */}
            <div className="flex flex-wrap items-center gap-1 px-4 pt-2.5 pb-0 border-b border-[#d9be83]/20 bg-black/25 shrink-0" role="tablist">
              {[
                { id: 'weapons' as const, label: 'Armas', icon: Swords },
                { id: 'armor' as const, label: 'Armadura', icon: Shield },
                { id: 'body' as const, label: 'Raça & Cabelo', icon: User },
                { id: 'presets' as const, label: 'Heróis', icon: Sparkles },
              ].map((t, idx) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <React.Fragment key={t.id}>
                    {idx > 0 && <span className="text-[9px] text-[#d9be83]/35 px-1 select-none">◇</span>}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(t.id)}
                      className={`dw-tab flex items-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                        active ? 'dw-tab-active' : ''
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      {t.label}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="flex-1 md:overflow-y-auto p-3 sm:p-4 space-y-4">
              {tab === 'presets' && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {heroChoices.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      aria-pressed={chosenHero === preset.id}
                      onClick={() => {
                        setChosenHero(preset.id);
                        setDraft({ ...getDefaultModularConfig(preset.config.race), ...preset.config });
                      }}
                      className={`text-left rounded-lg overflow-hidden border transition-colors cursor-pointer flex flex-col ${chosenHero === preset.id
                        ? 'border-amber-400 bg-amber-950/60' : 'border-stone-700/80 bg-[#161c28] hover:border-amber-500/60'}`}
                    >
                      <img src={`/ui/heroes/${preset.id}.webp`} alt="" width={256} height={256}
                        className="aspect-square w-full object-cover" />
                      <span className="flex items-center gap-2 px-2.5 py-2">
                        <span className="text-xs font-semibold text-amber-100">{preset.name}</span>
                        {chosenHero === preset.id && <Check className="w-4 h-4 shrink-0 text-amber-300" />}
                      </span>
                    </button>
                  ))}
                </div>
              )}


              {tab === 'body' && (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center gap-2 justify-between mb-2">
                      <span className="text-xs font-semibold text-stone-300">Linhagem</span>
                      <div className="flex gap-1">
                        {choice('Masculino', raceMeta.gender === 'male', () => chooseBody(lineage.id, 'male'))}
                        {choice('Feminino', raceMeta.gender === 'female', () => chooseBody(lineage.id, 'female'))}
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {LINEAGES.map(option => choice(option.names[raceMeta.gender === 'male' ? 0 : 1],
                        lineage === option, () => chooseBody(option.id, raceMeta.gender)))}
                    </div>
                  </div>

                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Porte físico</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {choice('Atlético', draft.physique === 'athletic', () => updateDraft({ physique: 'athletic' }))}
                      {choice('Original', draft.physique === 'original', () => updateDraft({ physique: 'original' }))}
                      {choice(raceMeta.gender === 'female' ? 'Curvilínea' : 'Forte',
                        (draft.physique ?? 'heroic') === 'heroic', () => updateDraft({ physique: 'heroic' }))}
                      {choice(raceMeta.gender === 'female' ? 'Voluptuosa' : 'Musculoso',
                        draft.physique === 'bold', () => updateDraft({ physique: 'bold' }))}
                    </div>
                  </fieldset>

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
                      {QUATERNIUS_HAIRS.filter(h => !h.id.startsWith('hair_buzzed') ||
                        h.id === (raceMeta.gender === 'female' ? 'hair_buzzed_female' : 'hair_buzzed')).map((h) => (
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

                  {swatches('hairTint', 'Cabelo e barba')}
                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">Adorno de cabeça</div>
                    <div className="flex flex-wrap gap-2">
                      {(['none', 'diadem', 'antlers', 'goggles', 'astral', 'crimson', 'bone', 'eclipse', 'sun', 'skull', 'frost'] as const).map((style, i) =>
                        choice(['Nenhum', 'Diadema', 'Galhada', 'Óculos', 'Chapéu astral', 'Chapéu carmesim', 'Coroa de osso', 'Elmo do eclipse', 'Elmo solar', 'Elmo da cripta', 'Elmo boreal'][i], (draft.adornment || 'none') === style,
                          () => updateDraft({ adornment: style, ...(style !== 'none' ? { hood: false } : {}) })))}
                    </div>
                    {draft.hood && <p className="mt-2 text-xs text-stone-400">Escolher um adorno remove o capuz.</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {choice(draft.beard ? 'Barba equipada' : 'Adicionar barba', !!draft.beard,
                      () => updateDraft({ beard: !draft.beard }))}
                    {raceMeta.hasHorns && !draft.hood && draft.adornment !== 'antlers' &&
                      choice(draft.hideHorns ? 'Mostrar chifres' : 'Chifres visíveis', !draft.hideHorns,
                        () => updateDraft({ hideHorns: !draft.hideHorns }))}
                  </div>
                </div>
              )}

              {tab === 'armor' && (
                <div className="space-y-4">
                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Armaduras completas</legend>
                    <div className="grid grid-cols-3 gap-2">
                      {Object.values(RELIC_ARMOR).map(({ id, name, patch }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateDraft(patch)}
                          aria-pressed={Object.entries(patch).every(([k, v]) => draft[k as keyof ModularEquipmentConfig] === v)}
                          className="overflow-hidden rounded-lg text-xs border border-stone-700 bg-[#161c28] hover:border-amber-300 aria-pressed:border-amber-400 cursor-pointer"
                        >
                          <img alt="" className="w-full aspect-square object-cover" src={`/ui/heroes/quaternius-${id}.webp`} />
                          <span className="block py-1.5">{name}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Manto e ombreiras</legend>
                    <p className="mb-2 text-xs text-stone-400">O manto substitui a gola e as ombreiras avulsas.</p>
                    <div className="flex flex-wrap gap-2">
                      {choice('Sem manto', !draft.regalia, () => updateDraft({ regalia: undefined }))}
                      {(['astral', 'bone', 'crimson', 'obsidian', 'eclipse', 'sun', 'skull', 'frost'] as const).map((style,i) =>
                        choice(['Astral', 'Osso', 'Carmesim', 'Obsidiana', 'Eclipse', 'Solar', 'Cripta', 'Boreal'][i], draft.regalia === style,
                          () => updateDraft({ regalia: style, pauldrons: false, scarfTint: '' })))}
                    </div>
                  </fieldset>
                  {raceMeta.gender === 'female' && (
                    <fieldset>
                      <legend className="mb-2 text-xs font-semibold text-stone-300">Traje curto</legend>
                      <div className="flex flex-wrap gap-2">
                        {choice('Top bordado', draft.torso === 'short',
                          () => updateDraft({ torso: 'short', arms: 'none', scarfTint: '' }))}
                        {choice('Short de couro', draft.legs === 'short',
                          () => updateDraft({ legs: 'short', belts: false }))}
                        {choice('Conjunto completo', draft.torso === 'short' && draft.legs === 'short',
                          () => updateDraft({ torso: 'short', legs: 'short', arms: 'none', belts: false, scarfTint: '' }))}
                      </div>
                      <p className="mt-2 text-xs text-stone-400">Combine com um manto para acrescentar uma saia curta sobre o short.</p>
                    </fieldset>
                  )}
                  {/* Ações rápidas de vestimenta */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({
                          regalia: undefined,
                          adornment: 'none',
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
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-500/50 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 cursor-pointer"
                    >
                      Tirar todas as roupas
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({
                          regalia: undefined,
                          adornment: 'none',
                          torso: 'peasant',
                          arms: 'peasant',
                          legs: 'peasant',
                          boots: 'peasant',
                          hood: false,
                          pauldrons: false,
                          bracers: false,
                          belts: false,
                          kneepads: false,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40 cursor-pointer"
                    >
                      Vestir túnica leve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft({
                          regalia: undefined,
                          adornment: 'none',
                          torso: 'ranger',
                          arms: 'ranger',
                          legs: 'ranger',
                          boots: 'ranger',
                          pauldrons: true,
                          bracers: true,
                          belts: true,
                          kneepads: true,
                        })
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-500/40 bg-emerald-950/30 text-emerald-200 hover:bg-emerald-900/40 cursor-pointer"
                    >
                      Vestir armadura completa
                    </button>
                  </div>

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

                  {swatches('tunicTint', draft.torso === 'short' ? 'Top bordado' : 'Túnica e mangas')}
                  {swatches('legTint', draft.legs === 'short' ? 'Short e meias' : 'Calças')}
                  {swatches('scarfTint', 'Gola com broche')}
                  {/* Color tint */}
                  <div>
                    <div className="text-xs font-semibold text-stone-300 mb-2">Cor geral da armadura</div>
                    <p className="text-[11px] text-stone-400 mb-2">As cores individuais da túnica e das calças têm prioridade.</p>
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
                  {magicFocus(draft) && (
                    <p className="rounded-lg bg-violet-950/40 border border-violet-300/25 p-3 text-xs text-violet-100">
                      Fogo, água, vento e veneno · No modo Game, mire com o botão direito, escolha com 1–4 e solte o esquerdo para lançar. Desequipe o arco para conjurar.
                    </p>
                  )}
                  {(draft.leftHandWeapon === 'bow_skull' || draft.rightHandWeapon === 'bow_skull') && (
                    <div className="flex items-center gap-3 text-xs text-stone-300">
                      <img src="/ui/relics/arrow_skull.webp" alt="" className="h-12 w-12 rounded-lg" />
                      <span>O Arco da Cripta usa Flechas de Caça e adiciona uma caveira à ponta de cada flecha.</span>
                    </div>
                  )}
                  {/* Right Hand */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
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
                            <WeaponLabel weapon={w} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Left Hand */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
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
                            <WeaponLabel weapon={w} />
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

        {/* Footer estilo Dragonwilds */}
        <div className="dw-modal-footer shrink-0 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3">
          <div className="text-[11px] text-[#b8ad97]">
            Visual e equipamento sincronizam em tempo real para toda a mesa.
          </div>
          <div className="flex flex-wrap items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="dw-btn px-4 py-2 text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="dw-btn-primary flex items-center gap-1.5 px-5 py-2 text-xs cursor-pointer"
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
