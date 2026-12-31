export interface AudioMixerSettings {
  /** Volume geral (0..1) */
  master: number;
  /** Som ambiente: passarinhos, fogueira/brasa, rio, vento, chuva, grilos (0..1) */
  ambient: number;
  /** Efeitos & combate: passos, pulo, cambalhota, espada, arco, mineração, pesca (0..1) */
  sfx: number;
  /** Música sincronizada do YouTube (0..1) */
  music: number;
  /** Vozes faladas (TTS) e grunhidos de NPCs/monstros (0..1) */
  voices: number;
}

export type AudioPresetId = 'balanced' | 'nature' | 'quiet_night' | 'no_music';

const STORAGE_KEY = 'rpg-audio-settings-v1';
const LEGACY_MUSIC_KEY = 'spiretable_music_vol';

export const DEFAULT_AUDIO_SETTINGS: AudioMixerSettings = {
  master: 0.85,
  ambient: 0.75,
  sfx: 0.85,
  music: 0.45,
  voices: 0.85,
};

export const AUDIO_MIXER_PRESETS: Record<
  AudioPresetId,
  { label: string; values: AudioMixerSettings }
> = {
  balanced: {
    label: 'Equilibrado',
    values: { master: 0.85, ambient: 0.75, sfx: 0.85, music: 0.45, voices: 0.85 },
  },
  nature: {
    label: 'Foco na Natureza',
    values: { master: 0.9, ambient: 0.95, sfx: 0.8, music: 0.2, voices: 0.8 },
  },
  quiet_night: {
    label: 'Suave / Noite',
    values: { master: 0.65, ambient: 0.45, sfx: 0.6, music: 0.25, voices: 0.65 },
  },
  no_music: {
    label: 'Sem Música',
    values: { master: 0.85, ambient: 0.85, sfx: 0.85, music: 0, voices: 0.85 },
  },
};

function clamp01(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function loadInitialSettings(): AudioMixerSettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioMixerSettings>;
      return {
        master: clamp01(parsed.master, DEFAULT_AUDIO_SETTINGS.master),
        ambient: clamp01(parsed.ambient, DEFAULT_AUDIO_SETTINGS.ambient),
        sfx: clamp01(parsed.sfx, DEFAULT_AUDIO_SETTINGS.sfx),
        music: clamp01(parsed.music, DEFAULT_AUDIO_SETTINGS.music),
        voices: clamp01(parsed.voices, DEFAULT_AUDIO_SETTINGS.voices),
      };
    }
    // Preserva o volume de música anterior caso o usuário já tenha ajustado
    const legacyMusic = localStorage.getItem(LEGACY_MUSIC_KEY);
    if (legacyMusic !== null) {
      const pct = Number(legacyMusic);
      if (Number.isFinite(pct)) {
        return { ...DEFAULT_AUDIO_SETTINGS, music: clamp01(pct / 100, DEFAULT_AUDIO_SETTINGS.music) };
      }
    }
  } catch {
    // Sem acesso a localStorage
  }
  return { ...DEFAULT_AUDIO_SETTINGS };
}

let currentSettings: AudioMixerSettings = loadInitialSettings();
const listeners = new Set<(settings: AudioMixerSettings) => void>();

export function getAudioSettings(): AudioMixerSettings {
  return currentSettings;
}

export function updateAudioSettings(patch: Partial<AudioMixerSettings>): AudioMixerSettings {
  const next: AudioMixerSettings = {
    master: clamp01(patch.master ?? currentSettings.master, currentSettings.master),
    ambient: clamp01(patch.ambient ?? currentSettings.ambient, currentSettings.ambient),
    sfx: clamp01(patch.sfx ?? currentSettings.sfx, currentSettings.sfx),
    music: clamp01(patch.music ?? currentSettings.music, currentSettings.music),
    voices: clamp01(patch.voices ?? currentSettings.voices, currentSettings.voices),
  };
  if (
    next.master === currentSettings.master &&
    next.ambient === currentSettings.ambient &&
    next.sfx === currentSettings.sfx &&
    next.music === currentSettings.music &&
    next.voices === currentSettings.voices
  ) {
    return currentSettings;
  }
  currentSettings = next;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem(LEGACY_MUSIC_KEY, String(Math.round(next.music * 100)));
    } catch {
      // ignore storage quota errors
    }
  }
  for (const cb of listeners) cb(next);
  return next;
}

export function subscribeAudioSettings(cb: (settings: AudioMixerSettings) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
