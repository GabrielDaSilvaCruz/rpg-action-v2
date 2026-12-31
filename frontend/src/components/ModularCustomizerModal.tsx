import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  RotateCcw,
  Shirt,
  Search,
  Wind,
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
import { capes, capeOf, capeStyles } from '../engine/capeCatalog';
import { summerOutfits } from '../engine/outfits';
import styles from './HeroStudio.module.css';
import { CUSTOM_HERO_TEMPLATE } from '../utils/customHero';
import { HERO_SHEET_TEMPLATES } from '../utils/sheetTemplates';
import { magicFocus } from '../utils/archery';
import { ModelPreview3D } from './ModelPreview3D';
import { FANTASY_HEROES, HERO_DYES, LINEAGES, RELIC_ARMOR, lineageOf } from '../engine/heroLineages';

const heroChoices = [...FANTASY_HEROES, ...QUATERNIUS_PRESETS.filter(hero => !FANTASY_HEROES.includes(hero))];

interface ModularCustomizerModalProps {
  mini: MiniatureData;
  onClose: () => void;
  onApply: (patch: Partial<MiniatureData>, templateId: string) => void;
  creation?: { name: string; templateId: string };
  defaultTab?: CustomizerTab;
  titleOverride?: string;
  confirmLabel?: string;
}

type CustomizerTab = 'presets' | 'body' | 'clothes' | 'armor' | 'capes' | 'weapons';

const tabs = [
  { id: 'presets', label: 'Heróis', icon: Sparkles },
  { id: 'body', label: 'Corpo', icon: User },
  { id: 'clothes', label: 'Roupas', icon: Shirt },
  { id: 'armor', label: 'Armadura', icon: Shield },
  { id: 'capes', label: 'Capas', icon: Wind },
  { id: 'weapons', label: 'Armas', icon: Swords },
] as const;

function searchable(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

const OUTFIT_STYLES: Array<{ id: QuaterniusOutfitStyle; label: string }> = [
  { id: 'none', label: 'Sem peça' },
  { id: 'ranger', label: 'Couro' },
  { id: 'peasant', label: 'Leve' },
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
  creation,
  defaultTab,
  titleOverride,
  confirmLabel,
}) => {
  const alreadyModular = isQuaterniusModularUrl(mini.remoteUrl || mini.assetId);
  const initialRace: QuaterniusRaceId =
    mini.modularEquipment?.race ||
    (alreadyModular ? inferRaceFromUrl(mini.remoteUrl || mini.assetId) : 'human_male');

  const [initial] = useState<ModularEquipmentConfig>(() => ({
    ...getDefaultModularConfig(initialRace),
    ...(mini.modularEquipment || {}),
    race: initialRace,
    capeStyle: capeOf(mini.modularEquipment),
  }));
  const [draft, setDraft] = useState(initial);
  const [name, setName] = useState(creation?.name || '');
  const [templateId, setTemplateId] = useState(creation?.templateId || CUSTOM_HERO_TEMPLATE);
  const [hand, setHand] = useState<'rightHandWeapon' | 'leftHandWeapon'>('rightHandWeapon');
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [tab, setTab] = useState<CustomizerTab>(defaultTab || 'body');
  const [animMode, setAnimMode] = useState<'idle' | 'walk' | 'run' | 'attack'>('idle');
  const [attackNonce, setAttackNonce] = useState(0);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [onClose]);
  const [view, setView] = useState<'front' | 'back' | 'portrait'>(defaultTab === 'capes' ? 'back' : 'front');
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

  const term = searchable(search.trim());
  const heroes = heroChoices.filter(hero => {
    const race = QUATERNIUS_RACES.find(r => r.id === hero.config.race);
    return (!genderFilter || race?.gender === genderFilter)
      && searchable(hero.name + ' ' + race?.label + ' ' + hero.description).includes(term);
  });
  const weapons = (hand === 'rightHandWeapon' ? rightWeapons : leftWeapons)
    .filter(w => searchable(w.label + ' ' + w.category).includes(term));
  const female = raceMeta.gender === 'female';
  const currentHero = heroChoices.find(hero => hero.id === chosenHero);
  const searchField = (placeholder: string) => (
    <label className={styles.search}>
      <Search size={16} />
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </label>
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
      ...(gender !== raceMeta.gender ? { beard: false, chestFit: 0 } : {}),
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
  const fitChoices = (field: 'chestFit' | 'hipFit' | 'armFit', label: string) => (
    <fieldset>
      <legend className="mb-1.5 text-xs font-semibold text-stone-300">{label}</legend>
      <div className="grid grid-cols-3 gap-1">
        {([-1, 0, 1] as const).map(level => choice(['Menor', 'Padrão', 'Maior'][level + 1],
          (draft[field] ?? 0) === level, () => updateDraft({ [field]: level })))}
      </div>
    </fieldset>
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
      ...(creation && { name: name.trim() || currentHero?.name || mini.name }),
    }, templateId);
    onClose();
  };

  const previewUrl = getRaceUrl(draft.race);

  const triggerAttackPreview = () => {
    setAnimMode('attack');
    setAttackNonce(n => n + 1);
  };

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
    >
      <div className={styles.studio} role="dialog" aria-modal="true" aria-labelledby="studio-heading"
        onClick={e => e.stopPropagation()}>
        <header className={styles.header}>
          <div>
            <div className={styles.eyebrow}>Ateliê de heróis</div>
            <h2 id="studio-heading">{titleOverride || mini.name}</h2>
          </div>
          {creation && (
            <div className={styles.character}>
              <label>Nome do personagem
                <input maxLength={32} value={name} placeholder={currentHero?.name || mini.name}
                  onChange={event => setName(event.target.value)} />
              </label>
              <label>Classe
                <select value={templateId} onChange={event => setTemplateId(event.target.value)}>
                  {HERO_SHEET_TEMPLATES.map(t => (
                    <option key={t.id} value={t.id}>{t.sheet.classOrRole} · {t.suggestedHp} PV</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="Fechar personalização"><X size={20} /></button>
        </header>

        <div className={styles.body}>
          <aside className={styles.preview}>
            <div className={styles.identity}>
              <strong>{currentHero?.name || raceMeta.label}</strong>
              <p>{currentHero?.description || 'Arraste o modelo para girar'}</p>
            </div>
            <div className={styles.stage}>
              <ModelPreview3D format="glb" remoteUrl={previewUrl} footprint={1} scaleMultiplier={1}
                showBase={mini.showBase} baseStyle={mini.baseStyle || 'rune'} finish="original"
                color={mini.color || '#3b82f6'} isPropOnly={false} autoRotate={false}
                portrait={view === 'portrait'} rearView={view === 'back'} sizePx={480}
                modularEquipment={draft} previewAnimMode={animMode} attackNonce={attackNonce}
                label="Prévia do herói" />
            </div>
            <div className={styles.controls}>
              <div role="group" aria-label="Vista do personagem">
                {choice('Frente', view === 'front', () => setView('front'))}
                {choice('Costas', view === 'back', () => setView('back'))}
                {choice('Retrato', view === 'portrait', () => setView('portrait'))}
              </div>
              <div role="group" aria-label="Animação">
                {choice('Parado', animMode === 'idle', () => setAnimMode('idle'))}
                {choice('Andar', animMode === 'walk', () => setAnimMode('walk'))}
                {choice('Correr', animMode === 'run', () => setAnimMode('run'))}
                {choice('Atacar', animMode === 'attack', triggerAttackPreview)}
              </div>
            </div>
          </aside>
          <div className={styles.editor}>
            <nav className={styles.tabs} aria-label="Personalização">
              {tabs.map(({id, label, icon: Icon}) => (
                <button key={id} type="button" aria-pressed={tab === id}
                  onClick={() => {
                    setTab(id);
                    setSearch('');
                    if (id === 'capes') setView('back');
                    else if (tab === 'capes' || id !== 'body') setView('front');
                  }}>
                  <Icon size={18} />{label}
                </button>
              ))}
            </nav>
            <div key={tab} className={styles.scroll}>
              {!alreadyModular && <p className="mb-3 text-xs text-amber-200">Salvar vai converter {mini.name} em um herói modular.</p>}
              {tab === 'presets' && (
                <div>
                  {searchField('Buscar por nome, linhagem ou equipamento')}
                  <div className="my-3 flex gap-1.5">
                    {choice('Todos', !genderFilter, () => setGenderFilter(''))}
                    {choice('Feminino', genderFilter === 'female', () => setGenderFilter('female'))}
                    {choice('Masculino', genderFilter === 'male', () => setGenderFilter('male'))}
                  </div>
                  {!heroes.length && <p>Nenhum herói encontrado.</p>}
                  <div className={styles.gallery}>
                  {heroes.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      aria-pressed={chosenHero === preset.id}
                      onClick={() => {
                        setChosenHero(preset.id);
                        setDraft({ ...getDefaultModularConfig(preset.config.race), ...preset.config, capeStyle: capeOf(preset.config) });
                      }}
                      className={`text-left rounded-lg overflow-hidden border transition-colors cursor-pointer flex flex-col ${chosenHero === preset.id
                        ? 'border-amber-400 bg-amber-950/60' : 'border-stone-700/80 bg-[#161c28] hover:border-amber-500/60'}`}
                    >
                      <img src={`/ui/heroes/${preset.id}.webp`} alt="" width={320} height={320} loading="lazy"
                        className="aspect-square w-full object-cover" />
                      <span className="flex items-center gap-2 px-2.5 py-2">
                        <span className="text-xs font-semibold text-amber-100">{preset.name}</span>
                        {chosenHero === preset.id && <Check className="w-4 h-4 shrink-0 text-amber-300" />}
                      </span>
                    </button>
                  ))}
                  </div>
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
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                      {choice('Atlético', draft.physique === 'athletic', () => updateDraft({ physique: 'athletic' }))}
                      {choice('Original', draft.physique === 'original', () => updateDraft({ physique: 'original' }))}
                      {choice(raceMeta.gender === 'female' ? 'Curvilínea' : 'Forte',
                        (draft.physique ?? 'heroic') === 'heroic', () => updateDraft({ physique: 'heroic' }))}
                      {choice(raceMeta.gender === 'female' ? 'Voluptuosa' : 'Musculoso',
                        draft.physique === 'bold', () => updateDraft({ physique: 'bold' }))}
                    </div>
                  </fieldset>

                  <div className="grid lg:grid-cols-2 gap-3 rounded-xl border border-amber-200/15 bg-black/20 p-3">
                    {fitChoices('chestFit', raceMeta.gender === 'female' ? 'Busto' : 'Peitoral')}
                    {raceMeta.gender === 'female' ? fitChoices('hipFit', 'Quadris e glúteos') : fitChoices('armFit', 'Ombros e braços')}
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
                      {(['none', 'diadem', 'antlers', 'goggles', 'astral', 'crimson', 'bone'] as const).map((style, i) =>
                        choice(['Nenhum', 'Diadema', 'Galhada', 'Óculos', 'Chapéu astral', 'Chapéu carmesim', 'Coroa de osso'][i], (draft.adornment || 'none') === style,
                          () => updateDraft({ adornment: style, ...(style !== 'none' ? { hood: false } : {}) })))}
                      {Object.values(RELIC_ARMOR).map(({id,helm}) => choice(helm, draft.adornment === id,
                        () => updateDraft({ adornment: id, hood: false })))}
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

              {tab === 'capes' && (
                <fieldset>
                  <legend className="font-display text-sm text-amber-100">Catálogo de capas</legend>
                  <p className="mt-1 mb-3 text-xs text-stone-400">Escolha uma capa para qualquer armadura. Use Andar ou Correr para ver o caimento.</p>
                  <div className="grid grid-cols-3 gap-2">
                    <button type="button" aria-pressed={draft.capeStyle === 'none'}
                      onClick={() => updateDraft({ capeStyle: 'none' })}
                      className="flex flex-col items-center justify-center gap-2 rounded-lg border border-stone-700 bg-[#161c28] text-xs text-stone-300 hover:border-amber-300 aria-pressed:border-amber-400">
                      <X className="h-6 w-6" />Sem capa
                    </button>
                    {capeStyles.map(style => (
                      <button key={style} type="button" aria-pressed={draft.capeStyle === style}
                        onClick={() => updateDraft({ capeStyle: style })}
                        className="relative overflow-hidden rounded-lg border border-stone-700 bg-[#161c28] text-xs hover:border-amber-300 aria-pressed:border-amber-400">
                        <img alt="" src={`/ui/capes/${style}.webp`} width={252} height={308} className="w-full aspect-square object-cover" />
                        {draft.capeStyle === style && <Check className="absolute right-1.5 top-1.5 w-5 h-5 rounded-full bg-amber-300 text-stone-950 p-0.5" />}
                        <span className="block py-1.5 text-amber-100">{capes[style].name}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {tab === 'clothes' && (
                <div className="space-y-5">
                  {female && <>
                    <fieldset>
                      <legend>Trajes curtos</legend>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                        {summerOutfits.map(({id, name, detail, patch}) => (
                          <button key={id} type="button" className={styles.set}
                            aria-pressed={Object.entries(patch).every(([key, v]) => draft[key as keyof ModularEquipmentConfig] === v)}
                            onClick={() => updateDraft(patch)}>
                            <img src={`/ui/outfits/${id}.webp`} alt="" width={320} height={320} />
                            <strong>{name}</strong><small>{detail}</small>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <fieldset>
                      <legend>Parte de cima</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {(['lace', 'wrap', 'vest'] as const).map((bodice,i) =>
                          choice(['Top bordado','Faixa cruzada','Colete curto'][i], draft.torso === 'short' && (draft.bodice || 'lace') === bodice,
                            () => updateDraft({ torso: 'short', bodice, arms: 'none' })))}
                      </div>
                    </fieldset>
                    <fieldset>
                      <legend>Short e saia sobreposta</legend>
                      <div className="flex flex-wrap gap-1.5">
                        {(['none','crimson','frost','obsidian'] as const).map(skirt =>
                          choice(skirt === 'none' ? 'Só short' : 'Saia ' + capes[skirt].name,
                            draft.legs === 'short' && (draft.skirt ?? draft.regalia ?? 'none') === skirt,
                            () => updateDraft({ legs: 'short', skirt, belts: false })))}
                      </div>
                    </fieldset>
                  </>}
                  <fieldset>
                    <legend>Conjuntos básicos</legend>
                    <div className="flex gap-2 flex-wrap">
                      {(['peasant','ranger','none'] as const).map((kit, i) =>
                        choice(['Túnica leve','Patrulheiro','Remover roupas'][i],
                          draft.legs === kit && draft.arms === kit && draft.torso === kit && draft.boots === kit,
                          () => updateDraft({
                            legs: kit, arms: kit, torso: kit, boots: kit, hood: false,
                            belts: kit === 'ranger', bracers: kit === 'ranger', kneepads: kit === 'ranger',
                            pauldrons: kit === 'ranger', scarfTint: '', regalia: undefined, adornment: 'none',
                          })))}
                    </div>
                  </fieldset>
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
                        <div className="flex flex-wrap gap-1">
                          {female && (slot.key === 'torso' || slot.key === 'legs') &&
                            choice(slot.key === 'torso' ? 'Top' : 'Short', draft[slot.key] === 'short',
                              () => updateDraft({ [slot.key]: 'short' }))}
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
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {swatches('tunicTint', draft.torso === 'short' ? 'Top bordado' : 'Túnica e mangas')}
                  {swatches('legTint', draft.legs === 'short' ? 'Short e meias' : 'Calças')}
                  {swatches('scarfTint', 'Gola com broche')}
                </div>
              )}

              {tab === 'armor' && (
                <div className="space-y-4">
                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Armaduras medievais</legend>
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                      {Object.values(RELIC_ARMOR).map(({ id, name, helm, patch }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateDraft(patch)}
                          aria-pressed={Object.entries(patch).every(([k, v]) => draft[k as keyof ModularEquipmentConfig] === v)}
                          className="overflow-hidden rounded-lg text-xs border border-stone-700 bg-[#161c28] hover:border-amber-300 aria-pressed:border-amber-400 cursor-pointer"
                        >
                          <img alt="" className="w-full aspect-square object-cover" src={`/ui/armor/${id}.webp`} />
                          <strong className="block mt-2">{name}</strong>
                          <span className="block pb-2 text-stone-400">{helm}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Elmo</legend>
                    <div className="flex flex-wrap gap-2">
                      {choice('Sem elmo', !draft.adornment || draft.adornment === 'none', () => updateDraft({ adornment: 'none', hood: false }))}
                      {Object.values(RELIC_ARMOR).map(({id,helm}) => choice(helm, draft.adornment === id,
                        () => updateDraft({ adornment: id, hood: false })))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend className="text-xs font-semibold text-stone-300 mb-2">Proteção do corpo</legend>
                    <p className="mb-2 text-xs text-stone-400">A capa é escolhida separadamente na aba Capas.</p>
                    <div className="flex flex-wrap gap-2">
                      {choice('Sem conjunto', !draft.regalia, () => updateDraft({ regalia: undefined }))}
                      {Object.values(RELIC_ARMOR).map(({id,name}) => choice(name, draft.regalia === id,
                        () => updateDraft({ regalia: id, pauldrons: false, scarfTint: '' })))}
                      {(['astral', 'bone', 'crimson'] as const).map((style,i) =>
                        choice(['Astral', 'Osso', 'Carmesim'][i], draft.regalia === style,
                          () => updateDraft({ regalia: style, pauldrons: false, scarfTint: '' })))}
                    </div>
                  </fieldset>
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
                  <div className="flex flex-wrap gap-2">
                    {choice('Mão direita', hand === 'rightHandWeapon', () => { setHand('rightHandWeapon'); setSearch(''); })}
                    {choice('Mão esquerda', hand === 'leftHandWeapon', () => { setHand('leftHandWeapon'); setSearch(''); })}
                    <button className="ml-auto text-xs px-2 text-amber-200" type="button"
                      onClick={() => updateDraft({ [hand]: 'none' })}>Desarmar</button>
                  </div>
                  <p className="text-xs text-stone-300">
                    {QUATERNIUS_WEAPONS.find(w => w.id === draft[hand])?.label || 'Mão livre'}
                  </p>
                  {searchField('Buscar arma ou categoria')}
                  {!weapons.length && <p>Nenhuma arma encontrada para esta mão.</p>}
                  <div className={styles.gallery}>
                    {weapons.map(w => (
                      <button key={w.id} type="button" aria-pressed={draft[hand] === w.id}
                        onClick={() => updateDraft({ [hand]: w.id })}
                        className="min-w-0 text-left p-2 rounded-lg border border-stone-700 bg-black/20">
                        <WeaponLabel weapon={w} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className={styles.footer}>
          <button type="button" onClick={() => {
            setDraft(initial); setChosenHero(undefined); setView('front'); setAnimMode('idle');
          }}><RotateCcw size={14}/> Restaurar</button>
          <button type="button" onClick={onClose}>Cancelar</button>
          <button type="button" className="dw-btn-primary" onClick={handleSave}>
            <Check size={16} />{confirmLabel || 'Aplicar na mesa'}
          </button>
        </footer>
      </div>
    </div>
  );
};
