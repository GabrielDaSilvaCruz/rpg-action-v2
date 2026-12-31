import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Backpack,
  Eye,
  HelpCircle,
  Megaphone,
  MessageSquare,
  MessageSquareOff,
  Music,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trees,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { audioSynth } from '../engine/audioSynth';
import {
  AUDIO_MIXER_PRESETS,
  DEFAULT_AUDIO_SETTINGS,
  getAudioSettings,
  subscribeAudioSettings,
  updateAudioSettings,
  type AudioMixerSettings,
  type AudioPresetId,
} from '../utils/audioSettings';
import type { FollowCameraMode } from './TabletopViewport';

export interface GameEscMenuModalProps {
  onClose: () => void;
  muted: boolean;
  onToggleMute: () => void;
  npcVoiceOn?: boolean;
  npcVoiceSupported?: boolean;
  onToggleNpcVoice?: () => void;
  showBalloons?: boolean;
  onToggleBalloons?: () => void;
  hasActiveHero?: boolean;
  isGameMode?: boolean;
  followCameraMode?: FollowCameraMode;
  onToggleCamera?: () => void;
  onOpenBag?: () => void;
  onOpenSkills?: () => void;
  onOpenHelp?: () => void;
}

type MixerChannelKey = keyof AudioMixerSettings;

interface ChannelMeta {
  key: MixerChannelKey;
  label: string;
  description: string;
  icon: React.ReactNode;
  accentClass: string;
  testable?: boolean;
}

const CHANNELS: ChannelMeta[] = [
  {
    key: 'master',
    label: 'Volume Geral',
    description: 'Ajusta todos os canais de áudio do jogo em conjunto',
    icon: <Volume2 className="h-4 w-4 text-amber-300" />,
    accentClass: 'accent-amber-400',
  },
  {
    key: 'ambient',
    label: 'Som Ambiente',
    description: 'Passarinhos, fogueira/brasa, rio, vento, chuva e grilos à noite',
    icon: <Trees className="h-4 w-4 text-emerald-300" />,
    accentClass: 'accent-emerald-400',
  },
  {
    key: 'sfx',
    label: 'Efeitos & Combate',
    description: 'Passos, pulo, cambalhota, espada, arco, mineração e pesca',
    icon: <Swords className="h-4 w-4 text-sky-300" />,
    accentClass: 'accent-sky-400',
    testable: true,
  },
  {
    key: 'music',
    label: 'Música da Mesa',
    description: 'Trilha sonora sincronizada do YouTube',
    icon: <Music className="h-4 w-4 text-violet-300" />,
    accentClass: 'accent-violet-400',
  },
  {
    key: 'voices',
    label: 'Vozes & NPCs',
    description: 'Falas em áudio dos aldeões, mercadores e grunhidos de monstros',
    icon: <Megaphone className="h-4 w-4 text-rose-300" />,
    accentClass: 'accent-rose-400',
  },
];

function matchesPreset(settings: AudioMixerSettings, preset: AudioMixerSettings): boolean {
  return (
    Math.abs(settings.master - preset.master) < 0.015 &&
    Math.abs(settings.ambient - preset.ambient) < 0.015 &&
    Math.abs(settings.sfx - preset.sfx) < 0.015 &&
    Math.abs(settings.music - preset.music) < 0.015 &&
    Math.abs(settings.voices - preset.voices) < 0.015
  );
}

export const GameEscMenuModal: React.FC<GameEscMenuModalProps> = ({
  onClose,
  muted,
  onToggleMute,
  npcVoiceOn = true,
  npcVoiceSupported = false,
  onToggleNpcVoice,
  showBalloons = true,
  onToggleBalloons,
  hasActiveHero = false,
  isGameMode = false,
  followCameraMode = 'shoulder',
  onToggleCamera,
  onOpenBag,
  onOpenSkills,
  onOpenHelp,
}) => {
  const [settings, setSettings] = useState<AudioMixerSettings>(() => getAudioSettings());
  const prevNonZeroRef = useRef<Record<MixerChannelKey, number>>({
    master: settings.master || DEFAULT_AUDIO_SETTINGS.master,
    ambient: settings.ambient || DEFAULT_AUDIO_SETTINGS.ambient,
    sfx: settings.sfx || DEFAULT_AUDIO_SETTINGS.sfx,
    music: settings.music || DEFAULT_AUDIO_SETTINGS.music,
    voices: settings.voices || DEFAULT_AUDIO_SETTINGS.voices,
  });

  useEffect(() => {
    return subscribeAudioSettings((next) => setSettings(next));
  }, []);

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const setChannelPercent = (key: MixerChannelKey, pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const val = clamped / 100;
    if (val > 0.01) {
      prevNonZeroRef.current[key] = val;
    }
    updateAudioSettings({ [key]: val });
    if (muted && val > 0 && key === 'master') {
      onToggleMute();
    }
  };

  const toggleChannelMute = (key: MixerChannelKey) => {
    if (settings[key] > 0.01) {
      prevNonZeroRef.current[key] = settings[key];
      updateAudioSettings({ [key]: 0 });
    } else {
      const restored = prevNonZeroRef.current[key] || DEFAULT_AUDIO_SETTINGS[key] || 0.7;
      updateAudioSettings({ [key]: restored });
    }
  };

  const applyPreset = (presetId: AudioPresetId) => {
    const vals = AUDIO_MIXER_PRESETS[presetId].values;
    (Object.keys(vals) as MixerChannelKey[]).forEach((k) => {
      if (vals[k] > 0.01) prevNonZeroRef.current[k] = vals[k];
    });
    updateAudioSettings(vals);
    if (muted) onToggleMute();
  };

  const handleTestSfx = () => {
    if (muted) onToggleMute();
    audioSynth.unlock();
    audioSynth.playCoinChime();
  };

  const modalNode = (
    <div
      className="dw-backdrop pointer-events-auto fixed inset-0 z-[270] flex items-center justify-center p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Menu do Jogo e Áudio"
    >
      <div
        className="dw-modal w-full max-w-xl max-h-[90dvh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="dw-modal-header flex items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#d9be83]/35 bg-[#1b1610] text-amber-300">
              <SlidersHorizontal className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.12em] text-[#f6e6be] truncate">
                Menu do Jogo &amp; Áudio
              </h2>
              <p className="text-[11px] text-[#b8ad97] mt-0.5 truncate">
                Ajuste ambiente, música, efeitos e vozes em tempo real · <kbd className="rounded border border-[#d9be83]/30 bg-[#1a1611] px-1 py-0.5 text-[10px] text-[#f5e2b5]">Esc</kbd> para retomar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white cursor-pointer"
            aria-label="Fechar menu do jogo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Barra superior de silenciar tudo + restaurar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d9be83]/20 bg-[#12100d]/90 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleMute}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  muted
                    ? 'border-rose-500/60 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70'
                    : 'border-emerald-500/45 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50'
                }`}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                <span>{muted ? 'Áudio Silenciado' : 'Áudio Ativo'}</span>
              </button>
              <span className="text-[11px] text-[#9f9583] hidden sm:inline">
                {muted ? 'Clique para reativar todos os sons' : 'Alterações salvas automaticamente'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => applyPreset('balanced')}
              className="flex items-center gap-1 rounded-lg border border-stone-700/80 bg-[#191612] px-2.5 py-1.5 text-[11px] font-medium text-stone-300 hover:border-[#d9be83]/50 hover:text-[#f6e6be] transition-colors cursor-pointer"
              title="Restaurar volumes padrão"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Padrão</span>
            </button>
          </div>

          {/* Perfis rápidos de mixagem */}
          <div>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#b8ad97]">
              Perfis Rápidos de Som
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(Object.keys(AUDIO_MIXER_PRESETS) as AudioPresetId[]).map((presetId) => {
                const preset = AUDIO_MIXER_PRESETS[presetId];
                const active = !muted && matchesPreset(settings, preset.values);
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => applyPreset(presetId)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[#e8c982] bg-[#2a2114] text-[#fff2d2]'
                        : 'border-[#d9be83]/20 bg-[#14110e] text-[#cfc4ae] hover:border-[#d9be83]/50 hover:text-[#f6e6be]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sliders por canal */}
          <div className="space-y-2.5">
            {CHANNELS.map((ch) => {
              const pct = Math.round(settings[ch.key] * 100);
              const isSilent = muted || pct === 0;
              return (
                <div
                  key={ch.key}
                  className={`rounded-xl border px-3.5 py-2.5 transition-colors ${
                    isSilent
                      ? 'border-stone-800/90 bg-[#100e0c]/75 opacity-80'
                      : 'border-[#d9be83]/22 bg-[#14110e]/95'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleChannelMute(ch.key)}
                        title={pct === 0 ? `Restaurar ${ch.label}` : `Zerar ${ch.label}`}
                        aria-label={pct === 0 ? `Restaurar ${ch.label}` : `Silenciar ${ch.label}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-stone-700/80 bg-[#1b1712] hover:border-[#d9be83]/50 transition-colors cursor-pointer"
                      >
                        {pct === 0 ? <VolumeX className="h-3.5 w-3.5 text-rose-400" /> : ch.icon}
                      </button>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#f6e6be] leading-tight">
                          {ch.label}
                        </div>
                        <div className="text-[10px] text-[#9f9583] leading-tight mt-0.5 truncate">
                          {ch.description}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {ch.testable && (
                        <button
                          type="button"
                          onClick={handleTestSfx}
                          title="Tocar som de teste"
                          className="rounded-md border border-stone-700/80 bg-[#1a1712] px-2 py-0.5 text-[10px] font-medium text-sky-300 hover:border-sky-400/60 hover:text-sky-200 transition-colors cursor-pointer"
                        >
                          Testar
                        </button>
                      )}
                      <span className="w-10 text-right font-mono-tabular text-xs font-bold text-[#f5e2b5]">
                        {muted ? '0%' : `${pct}%`}
                      </span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={pct}
                    aria-label={ch.label}
                    onChange={(e) => setChannelPercent(ch.key, Number(e.target.value))}
                    className={`w-full h-1.5 rounded-lg cursor-pointer bg-stone-800 ${ch.accentClass}`}
                  />
                </div>
              );
            })}
          </div>

          {/* Opções extras de imersão (voz falada + balões) */}
          {(npcVoiceSupported && onToggleNpcVoice) || onToggleBalloons ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {npcVoiceSupported && onToggleNpcVoice && (
                <button
                  type="button"
                  onClick={onToggleNpcVoice}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                    npcVoiceOn
                      ? 'border-amber-500/45 bg-[#1e1810] text-[#f6e6be]'
                      : 'border-stone-800 bg-[#12100d] text-stone-400 hover:border-stone-700'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-medium">
                    <Megaphone className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    <span>Voz falada dos NPCs</span>
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider">
                    {npcVoiceOn ? 'Ligada' : 'Desligada'}
                  </span>
                </button>
              )}
              {onToggleBalloons && (
                <button
                  type="button"
                  onClick={onToggleBalloons}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                    showBalloons
                      ? 'border-amber-500/45 bg-[#1e1810] text-[#f6e6be]'
                      : 'border-stone-800 bg-[#12100d] text-stone-400 hover:border-stone-700'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-medium">
                    {showBalloons ? (
                      <MessageSquare className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <MessageSquareOff className="h-3.5 w-3.5 text-stone-500 shrink-0" />
                    )}
                    <span>Balões de fala</span>
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider">
                    {showBalloons ? 'Visíveis' : 'Ocultos'}
                  </span>
                </button>
              )}
            </div>
          ) : null}
        </div>

        {/* Rodapé de ações rápidas do jogo */}
        <div className="border-t border-[#d9be83]/20 bg-[#0e0c0a]/95 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {hasActiveHero && onOpenBag && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBag();
                }}
                className="dw-btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <Backpack className="h-3.5 w-3.5 text-amber-300" />
                <span>Bolsa</span>
              </button>
            )}
            {hasActiveHero && onOpenSkills && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSkills();
                }}
                className="dw-btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                <span>Skills</span>
              </button>
            )}
            {isGameMode && onToggleCamera && (
              <button
                type="button"
                onClick={onToggleCamera}
                className="dw-btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5 text-sky-300" />
                <span>{followCameraMode === 'first-person' ? '1ª Pessoa' : '3ª Pessoa'}</span>
              </button>
            )}
            {onOpenHelp && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenHelp();
                }}
                className="dw-btn-ghost flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5 text-stone-300" />
                <span>Atalhos</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="dw-btn-primary flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Retomar Jogo</span>
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalNode, document.body);
};
