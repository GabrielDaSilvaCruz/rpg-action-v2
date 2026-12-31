import {
  getAudioSettings,
  subscribeAudioSettings,
  type AudioMixerSettings,
} from '../utils/audioSettings';

type FootstepSize = 'small' | 'medium' | 'large';

/** Superfície onde o pé pisa (mesmos nomes do terreno do tabuleiro). */
export type FootstepSurface =
  | 'void'
  | 'stone'
  | 'grass'
  | 'wood'
  | 'cobble'
  | 'water'
  | 'lava'
  | 'snow'
  | 'sand';

/** Posição de um som no mundo (mesmas coordenadas do tabuleiro: 1 casa = 1 unidade). */
export interface SoundPosition {
  x: number;
  y?: number;
  z: number;
}

export interface FootstepOptions {
  /** Onde o passo acontece. Sem posição o som é "na cabeça" (UI). */
  position?: SoundPosition;
  surface?: FootstepSurface;
  running?: boolean;
  /** Quem está pisando: o limite de frequência dos passos é por personagem. */
  sourceId?: string;
}

const FOOTSTEP_URLS: Record<FootstepSize, string> = {
  small: '/sfx/footstep-small.mp3?v=2',
  medium: '/sfx/footstep-medium.mp3?v=2',
  large: '/sfx/footstep-large.mp3?v=3',
};

/** Volume geral de todos os efeitos sonoros (1 = volume cheio). */
const MASTER_VOLUME = 0.68;
/** Eco do ambiente nos sons. Desligado a pedido. */
const ECHO_ENABLED = false;

/** Volume geral dos passos (bem discreto). Ajuste aqui: 1 = volume anterior. */
const FOOTSTEP_VOLUME = 0.15;

const FOOTSTEP_GAIN: Record<FootstepSize, number> = {
  small: 0.26 * FOOTSTEP_VOLUME,
  medium: 0.32 * FOOTSTEP_VOLUME,
  large: 0.42 * FOOTSTEP_VOLUME,
};

const FOOTSTEP_MIN_INTERVAL_MS: Record<FootstepSize, number> = {
  small: 150,
  medium: 200,
  large: 320,
};

const DOOR_OPEN_URL = '/sfx/door-open.mp3?v=1';

/** Vozes CC0 dos NPCs (ver public/sfx/voices/CREDITOS.md). */
export type NpcVoiceKind = 'goblin' | 'undead' | 'monster' | 'human';
const VOICE_COUNTS: Record<NpcVoiceKind, number> = { goblin: 15, undead: 24, monster: 18, human: 6 };
const VOICE_GAIN = 0.6;

// Volume baixo: o arquivo ja foi reduzido em 6 dB e aqui reduz mais.
const DOOR_GAIN = 0.4;

/*
 * Atenuação por distância (igual vida real): até REF_DISTANCE o som fica no
 * volume cheio; depois cai na curva inversa (1/d). Além de MAX_AUDIBLE nem é
 * tocado. Longe também fica abafado (perde agudos) e com mais eco.
 */
const REF_DISTANCE = 1.6;
const ROLLOFF = 1.35;
const MAX_AUDIBLE = 34;

function distanceGainFor(distance: number, ref = REF_DISTANCE, rolloff = ROLLOFF): number {
  if (distance <= ref) return 1;
  if (distance >= MAX_AUDIBLE) return 0;
  const inverse = ref / (ref + rolloff * (distance - ref));
  // Some suavemente perto do limite, em vez de cortar de uma vez.
  const edgeFade = Math.min(1, (MAX_AUDIBLE - distance) / 6);
  return inverse * edgeFade;
}

/** Espécies / vocalizações naturais usadas no ambiente sonoro 3D. */
export type BirdSpecies = 'sabia' | 'chirp' | 'trill' | 'dove' | 'owl' | 'cricket';

/** Estilo de arma corpo-a-corpo para moldar o timbre do golpe e do impacto. */
export type MeleeWeaponStyle = 'sword' | 'dagger' | 'axe' | 'hammer' | 'spear' | 'unarmed';

/** Superfície atingida por flechas ou golpes corpo-a-corpo. */
export type HitSurface = 'flesh' | 'wood' | 'stone' | 'armor' | 'water';

/** Infere o estilo acústico da arma a partir do nome do ataque e do equipamento equipado. */
export function resolveMeleeWeaponStyle(
  attackName?: string,
  weaponId?: string
): MeleeWeaponStyle {
  const txt = `${attackName || ''} ${weaponId || ''}`.toLowerCase();
  if (/adaga|dagger|faca|punhal|knife/.test(txt)) return 'dagger';
  if (/machad|axe|alabard|halberd|foice|scythe/.test(txt)) return 'axe';
  if (/martel|hammer|maça|maca|clava|club|porrete/.test(txt)) return 'hammer';
  if (/lança|lanca|spear|trident|pique/.test(txt)) return 'spear';
  if (/espada|sword|claymore|lâmina|lamina|katana|sabre|blade|corte|slash/.test(txt)) return 'sword';
  if (/soco|punho|garra|mordida|unarmed|bite|claw/.test(txt)) return 'unarmed';
  return 'sword';
}

/** Manifest opcional de gravações reais (MP3/OGG/WAV) em `/public/sfx/`. */
export interface SfxManifest {
  ambient: {
    forestDay: string | null;
    nightCrickets: string | null;
    rainStorm: string | null;
    riverWater: string | null;
    campfireLoop: string | null;
    birds: string[];
  };
  actions: {
    miningHit: string[];
    miningBreak: string[];
    swordSwing: string[];
    swordHit: string[];
    axeHit: string[];
    woodHit: string[];
    swordDraw: string[];
    swordSheath: string[];
    bowDraw: string[];
    bowRelease: string[];
    arrowHit: string[];
    waterSplash: string[];
    anvilForge: string[];
    roastSizzle: string[];
    forageRustle: string[];
    coins: string[];
  };
}

export type ActionSfxKey = keyof SfxManifest['actions'];

const EMPTY_SFX_MANIFEST: SfxManifest = {
  ambient: {
    forestDay: null,
    nightCrickets: null,
    rainStorm: null,
    riverWater: null,
    campfireLoop: null,
    birds: [],
  },
  actions: {
    miningHit: [],
    miningBreak: [],
    swordSwing: [],
    swordHit: [],
    axeHit: [],
    woodHit: [],
    swordDraw: [],
    swordSheath: [],
    bowDraw: [],
    bowRelease: [],
    arrowHit: [],
    waterSplash: [],
    anvilForge: [],
    roastSizzle: [],
    forageRustle: [],
    coins: [],
  },
};

export type AudioBusKind = 'sfx' | 'ambient' | 'voice';

class AudioSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private reverbInput: GainNode | null = null;
  private sprayBuffer: AudioBuffer | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private fireCrackleBuffer: AudioBuffer | null = null;
  private creekWaterBuffer: AudioBuffer | null = null;
  private nightCricketsBuffer: AudioBuffer | null = null;
  private customBuffers = new Map<string, AudioBuffer>();
  private customLoading = new Map<string, Promise<AudioBuffer | null>>();
  private lastCustomIndex = new Map<string, number>();
  private sfxManifest: SfxManifest = EMPTY_SFX_MANIFEST;
  private manifestPromise: Promise<SfxManifest> | null = null;
  private manifestListeners = new Set<(manifest: SfxManifest) => void>();
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceLoading = new Map<string, Promise<AudioBuffer | null>>();
  private lastVoiceIndex: Partial<Record<NpcVoiceKind, number>> = {};
  private doorBuffer: AudioBuffer | null = null;
  private doorLoading: Promise<AudioBuffer | null> | null = null;
  private footstepBuffers: Partial<Record<FootstepSize, AudioBuffer>> = {};
  private footstepLoading: Partial<Record<FootstepSize, Promise<AudioBuffer | null>>> = {};
  private lastFootstepTime = new Map<string, number>();
  private footParity = new Map<string, boolean>();
  private listener = { x: 0, y: 1.6, z: 0, fx: 0, fz: 1, known: false };
  private lastAppliedListener = { x: NaN, y: NaN, z: NaN, fx: NaN, fz: NaN, atMs: 0 };
  private _muted = false;
  private muteListeners = new Set<(muted: boolean) => void>();

  constructor() {
    subscribeAudioSettings((settings) => {
      this.applyMixerLevels(settings);
    });
  }

  private applyMixerLevels(settings: AudioMixerSettings = getAudioSettings()) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const masterGain = this._muted ? 0.0001 : Math.max(0.0001, MASTER_VOLUME * settings.master);
    this.master?.gain.setTargetAtTime(masterGain, now, 0.035);
    this.sfxBus?.gain.setTargetAtTime(Math.max(0.0001, settings.sfx), now, 0.035);
    this.ambientBus?.gain.setTargetAtTime(Math.max(0.0001, settings.ambient), now, 0.045);
    this.voiceBus?.gain.setTargetAtTime(Math.max(0.0001, settings.voices), now, 0.035);
  }

  public get muted(): boolean {
    return this._muted;
  }

  public set muted(value: boolean) {
    const next = Boolean(value);
    if (this._muted === next) return;
    this._muted = next;
    this.applyMixerLevels();
    for (const cb of this.muteListeners) cb(next);
  }

  public onMuteChange(cb: (muted: boolean) => void): () => void {
    this.muteListeners.add(cb);
    return () => this.muteListeners.delete(cb);
  }

  public onManifestLoaded(cb: (manifest: SfxManifest) => void): () => void {
    this.manifestListeners.add(cb);
    return () => this.manifestListeners.delete(cb);
  }

  public getSfxManifest(): SfxManifest {
    return this.sfxManifest;
  }

  /** Carrega `/sfx/manifest.json` uma vez (zero 404s) para usar gravações reais quando existirem. */
  public loadSfxManifest(): Promise<SfxManifest> {
    if (this.manifestPromise) return this.manifestPromise;
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      return Promise.resolve(this.sfxManifest);
    }
    this.manifestPromise = fetch('/sfx/manifest.json')
      .then((res) => (res.ok ? (res.json() as Promise<Partial<SfxManifest>>) : null))
      .then((raw) => {
        if (raw && typeof raw === 'object') {
          this.sfxManifest = {
            ambient: {
              ...EMPTY_SFX_MANIFEST.ambient,
              ...(raw.ambient || {}),
              birds: Array.isArray(raw.ambient?.birds) ? raw.ambient!.birds : [],
            },
            actions: {
              ...EMPTY_SFX_MANIFEST.actions,
              ...(raw.actions || {}),
            },
          };
          for (const cb of this.manifestListeners) cb(this.sfxManifest);
        }
        return this.sfxManifest;
      })
      .catch(() => this.sfxManifest);
    return this.manifestPromise;
  }

  /** Decodifica e armazena em cache um arquivo real de áudio (MP3/OGG/WAV). */
  public loadAudioSample(url: string): Promise<AudioBuffer | null> {
    const cached = this.customBuffers.get(url);
    if (cached) return Promise.resolve(cached);
    const existing = this.customLoading.get(url);
    if (existing) return existing;
    const ctx = this.ensureContext(false);
    if (!ctx) return Promise.resolve(null);
    const task = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.customBuffers.set(url, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => this.customLoading.delete(url));
    this.customLoading.set(url, task);
    return task;
  }

  /**
   * Tenta tocar uma gravação real configurada em `manifest.json` para a ação.
   * Retorna `true` se já estava pronta e tocou; se ainda estiver baixando ou não
   * houver arquivo configurado, retorna `false` para cair no fallback sintetizado.
   */
  private tryPlayCustomAction(
    key: ActionSfxKey,
    gainValue: number,
    opts: { position?: SoundPosition; rateMin?: number; rateMax?: number; reverb?: number } = {}
  ): boolean {
    const list = this.sfxManifest.actions[key];
    if (!list || list.length === 0) return false;
    let idx = Math.floor(Math.random() * list.length);
    if (list.length > 1 && idx === this.lastCustomIndex.get(key)) {
      idx = (idx + 1) % list.length;
    }
    this.lastCustomIndex.set(key, idx);
    const url = list[idx];
    const buf = this.customBuffers.get(url);
    if (!buf) {
      void this.loadAudioSample(url);
      return false;
    }
    const rMin = opts.rateMin ?? 0.94;
    const rMax = opts.rateMax ?? 1.06;
    const rate = rMin + Math.random() * (rMax - rMin);
    this.playBuffer(buf, gainValue, {
      position: opts.position,
      rate,
      reverb: opts.reverb ?? 0.12,
    });
    return true;
  }

  /** Desbloqueia o AudioContext no primeiro gesto do usuário (para ambiente e SFX). */
  public unlock(): AudioContext | null {
    const ctx = this.ensureContext(true);
    void this.loadSfxManifest();
    return ctx;
  }

  public getContext(resume = false): AudioContext | null {
    return this.ensureContext(resume);
  }

  public getMasterOutput(): AudioNode | null {
    if (!this.ctx) return null;
    return this.out(this.ctx);
  }

  /** Barramento dedicado do som ambiente (controlado pelo slider "Som Ambiente"). */
  public getAmbientOutput(): AudioNode | null {
    if (!this.ctx) return null;
    return this.ambientBus || this.out(this.ctx);
  }

  /**
   * Buffer contínuo pré-renderizado de 4,2s com ~185 micro-estalos físicos de lenha,
   * brasas estourando e faíscas de fogueira (muito mais natural que rajadas isoladas).
   */
  public getFireCrackleBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.fireCrackleBuffer) {
      const sr = ctx.sampleRate;
      const length = Math.floor(sr * 4.2);
      const buffer = ctx.createBuffer(1, length, sr);
      const data = buffer.getChannelData(0);

      for (let e = 0; e < 185; e += 1) {
        const start = Math.floor(Math.random() * length);
        const kind = Math.random();
        if (kind < 0.62) {
          // Estalo agudo e seco de fibra de lenha seca / resina ("tick-snap")
          const dur = Math.floor(sr * (0.0012 + Math.random() * 0.0045));
          const amp = (0.12 + Math.random() * 0.34) * (Math.random() < 0.18 ? 1.65 : 1);
          const f = 1900 + Math.random() * 5200;
          const phase0 = Math.random() * Math.PI * 2;
          for (let j = 0; j < dur; j += 1) {
            const u = j / dur;
            const env = Math.pow(1 - u, 3.2);
            const sig =
              Math.sin(phase0 + (2 * Math.PI * f * j) / sr) * 0.55 +
              (Math.random() * 2 - 1) * 0.45;
            data[(start + j) % length] += amp * env * sig;
          }
        } else if (kind < 0.88) {
          // Estalo oco de brasa / madeira partindo no calor ("pop")
          const dur = Math.floor(sr * (0.005 + Math.random() * 0.014));
          const amp = 0.15 + Math.random() * 0.28;
          const f0 = 360 + Math.random() * 680;
          for (let j = 0; j < dur; j += 1) {
            const u = j / dur;
            const env = Math.min(1, u * 18) * Math.pow(1 - u, 2.8);
            const freq = f0 * (1 - 0.38 * u);
            const sig =
              Math.sin((2 * Math.PI * freq * j) / sr) * 0.7 +
              (Math.random() * 2 - 1) * 0.3;
            data[(start + j) % length] += amp * env * sig;
          }
        } else {
          // Mini-rajada rápida de faíscas / seiva chiando na brasa
          const subCount = 3 + Math.floor(Math.random() * 4);
          for (let s = 0; s < subCount; s += 1) {
            const subStart = (start + Math.floor(sr * (s * 0.008 + Math.random() * 0.007))) % length;
            const dur = Math.floor(sr * (0.002 + Math.random() * 0.006));
            const amp = 0.08 + Math.random() * 0.16;
            for (let j = 0; j < dur; j += 1) {
              const u = j / dur;
              data[(subStart + j) % length] += amp * (1 - u) * (1 - u) * (Math.random() * 2 - 1);
            }
          }
        }
      }
      // Normaliza para pico ~0.85 para que ganhos de ambiente sejam previsíveis e audíveis.
      let peak = 0.001;
      for (let i = 0; i < length; i += 1) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const norm = 0.85 / peak;
      for (let i = 0; i < length; i += 1) data[i] *= norm;
      const fade = Math.min(2048, Math.floor(length * 0.03));
      for (let i = 0; i < fade; i += 1) {
        const t = i / fade;
        data[i] = data[i] * t + data[length - fade + i] * (1 - t);
      }
      this.fireCrackleBuffer = buffer;
    }
    return this.fireCrackleBuffer;
  }

  /**
   * Buffer contínuo pré-renderizado de 4,2s de riacho / margem d'água com
   * centenas de micro-bolhas orgânicas e suaves marolas (sem som estático artificial).
   */
  public getCreekWaterBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.creekWaterBuffer) {
      const sr = ctx.sampleRate;
      const length = Math.floor(sr * 4.2);
      const buffer = ctx.createBuffer(1, length, sr);
      const data = buffer.getChannelData(0);

      for (let i = 0; i < 240; i += 1) {
        const start = Math.floor(Math.random() * length);
        const f0 = 320 + 2100 * Math.random() ** 2.2;
        const dur = Math.floor(sr * (0.014 + 12 / f0));
        const sweep = 0.18 + Math.random() * 0.42;
        const amp = 0.02 + 0.08 * Math.random() ** 2;
        for (let j = 0; j < dur; j += 1) {
          const u = j / dur;
          const env = Math.min(1, u * 10) * Math.pow(1 - u, 3.2);
          const phase = (2 * Math.PI * f0 * j) / sr * (1 + sweep * u);
          data[(start + j) % length] += amp * env * Math.sin(phase);
        }
      }
      let peak = 0.001;
      for (let i = 0; i < length; i += 1) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
      const norm = 0.82 / peak;
      for (let i = 0; i < length; i += 1) data[i] *= norm;
      const fade = Math.min(2048, Math.floor(length * 0.03));
      for (let i = 0; i < fade; i += 1) {
        const t = i / fade;
        data[i] = data[i] * t + data[length - fade + i] * (1 - t);
      }
      this.creekWaterBuffer = buffer;
    }
    return this.creekWaterBuffer;
  }

  /**
   * Coro noturno contínuo estéreo (6s em loop suave) de 4 grilos de campo distantes
   * ("cri-cri-cri..."), com batidas naturais de 3–4 sílabas, pausa orgânica e timbre
   * suave para soar baixinho e relaxante à noite.
   */
  public getNightCricketsBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.nightCricketsBuffer) {
      const sr = ctx.sampleRate;
      const seconds = 6.0;
      const length = Math.floor(sr * seconds);
      const buffer = ctx.createBuffer(2, length, sr);
      const left = buffer.getChannelData(0);
      const right = buffer.getChannelData(1);

      const voices = [
        { freq: 4260, period: 0.54, pulses: 4, pulseDur: 0.021, pulseGap: 0.033, pan: -0.62, amp: 0.17, offset: 0.08 },
        { freq: 4540, period: 0.47, pulses: 3, pulseDur: 0.019, pulseGap: 0.031, pan: 0.58, amp: 0.13, offset: 0.24 },
        { freq: 3980, period: 0.62, pulses: 4, pulseDur: 0.023, pulseGap: 0.035, pan: -0.34, amp: 0.08, offset: 0.41 },
        { freq: 4780, period: 0.58, pulses: 3, pulseDur: 0.018, pulseGap: 0.029, pan: 0.3, amp: 0.065, offset: 0.15 },
      ];

      for (const v of voices) {
        const panAngle = ((v.pan + 1) * Math.PI) / 4;
        const gL = Math.cos(panAngle);
        const gR = Math.sin(panAngle);
        let t = v.offset;
        let chirpIndex = 0;
        while (t < seconds - 0.18) {
          chirpIndex += 1;
          // Pequena pausa orgânica a cada ~6 cantos para não soar mecânico
          if (chirpIndex % 6 === 0) {
            t += v.period * 0.85;
            continue;
          }
          const chirpAmp = v.amp * (0.84 + Math.random() * 0.28);
          const chirpFreq = v.freq * (0.992 + Math.random() * 0.016);
          for (let p = 0; p < v.pulses; p += 1) {
            const pStart = Math.floor((t + p * v.pulseGap) * sr);
            const pLen = Math.floor(v.pulseDur * sr);
            // Primeira e última sílaba levemente mais suaves (como grilo real)
            const pulseShape = p === 0 ? 0.78 : p === v.pulses - 1 ? 0.84 : 1.0;
            const phase0 = Math.random() * Math.PI * 2;
            for (let j = 0; j < pLen; j += 1) {
              const idx = (pStart + j) % length;
              const u = j / pLen;
              const env = Math.pow(Math.sin(Math.PI * u), 1.6);
              const phase = phase0 + (2 * Math.PI * chirpFreq * j) / sr;
              const sample =
                chirpAmp *
                pulseShape *
                env *
                (Math.sin(phase) * 0.86 +
                  Math.sin(phase * 2) * 0.08 +
                  (Math.random() * 2 - 1) * 0.06);
              left[idx] += sample * gL;
              right[idx] += sample * gR;
            }
          }
          t += v.period * (0.94 + Math.random() * 0.12);
        }
      }

      const fade = Math.min(2048, Math.floor(length * 0.03));
      let maxAbs = 0.001;
      for (const ch of [left, right]) {
        for (let i = 0; i < length; i += 1) {
          const a = Math.abs(ch[i]);
          if (a > maxAbs) maxAbs = a;
        }
      }
      const norm = 0.72 / maxAbs;
      for (const ch of [left, right]) {
        for (let i = 0; i < length; i += 1) {
          ch[i] *= norm;
        }
        for (let i = 0; i < fade; i += 1) {
          const blend = i / fade;
          ch[i] = ch[i] * blend + ch[length - fade + i] * (1 - blend);
        }
      }
      this.nightCricketsBuffer = buffer;
    }
    return this.nightCricketsBuffer;
  }

  /** Ruído rosa (1/f) natural normalizado para vento, folhas, chuva, água e fogo. */
  public getPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.pinkNoiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 3.5);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      let peak = 0.001;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const val = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        data[i] = val;
        if (Math.abs(val) > peak) peak = Math.abs(val);
      }
      const norm = 0.82 / peak;
      for (let i = 0; i < length; i += 1) data[i] *= norm;
      const fade = Math.min(2048, Math.floor(length * 0.04));
      for (let i = 0; i < fade; i += 1) {
        const t = i / fade;
        data[i] = data[i] * t + data[length - fade + i] * (1 - t);
      }
      this.pinkNoiseBuffer = buffer;
    }
    return this.pinkNoiseBuffer;
  }

  /** Ruído marrom (1/f²) quente normalizado para fogo da fogueira, brasa e magma. */
  public getBrownNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.brownNoiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 3.5);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      let peak = 0.001;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.024 * white) / 1.024;
        data[i] = last;
        if (Math.abs(last) > peak) peak = Math.abs(last);
      }
      const norm = 0.85 / peak;
      for (let i = 0; i < length; i += 1) data[i] *= norm;
      const fade = Math.min(2048, Math.floor(length * 0.04));
      for (let i = 0; i < fade; i += 1) {
        const t = i / fade;
        data[i] = data[i] * t + data[length - fade + i] * (1 - t);
      }
      this.brownNoiseBuffer = buffer;
    }
    return this.brownNoiseBuffer;
  }

  // ===========================================================================
  // Contexto, mixagem final e reverberação
  // ===========================================================================

  private ensureContext(resume = true): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.buildMixer(this.ctx);
      this.applyListener();
    }
    if (resume && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Master com compressor (sem estourar quando muitos sons tocam juntos) + eco do ambiente. */
  private buildMixer(ctx: AudioContext) {
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    compressor.connect(ctx.destination);

    const settings = getAudioSettings();
    const master = ctx.createGain();
    master.gain.value = this._muted ? 0.0001 : Math.max(0.0001, MASTER_VOLUME * settings.master);
    master.connect(compressor);
    this.master = master;

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = Math.max(0.0001, settings.sfx);
    sfxBus.connect(master);
    this.sfxBus = sfxBus;

    const ambientBus = ctx.createGain();
    ambientBus.gain.value = Math.max(0.0001, settings.ambient);
    ambientBus.connect(master);
    this.ambientBus = ambientBus;

    const voiceBus = ctx.createGain();
    voiceBus.gain.value = Math.max(0.0001, settings.voices);
    voiceBus.connect(master);
    this.voiceBus = voiceBus;

    // Eco (reverberação) desligado: com reverbInput nulo, nenhum som manda
    // nada para o eco. Para religar, troque ECHO_ENABLED para true.
    if (!ECHO_ENABLED) {
      this.reverbInput = null;
      return;
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = this.createImpulseResponse(ctx, 1.6, 2.8);
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.55;
    const reverbInput = ctx.createGain();
    reverbInput.gain.value = 1;
    reverbInput.connect(reverb);
    reverb.connect(reverbReturn);
    reverbReturn.connect(master);
    this.reverbInput = reverbInput;
  }

  private createImpulseResponse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = impulse.getChannelData(channel);
      // Pré-delay curto + primeiras reflexões + cauda difusa.
      const preDelay = Math.floor(ctx.sampleRate * 0.012);
      for (let i = preDelay; i < length; i += 1) {
        const t = (i - preDelay) / (length - preDelay);
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
      for (let r = 0; r < 6; r += 1) {
        const at = preDelay + Math.floor(ctx.sampleRate * (0.008 + Math.random() * 0.05));
        if (at < length) data[at] += (Math.random() > 0.5 ? 1 : -1) * (0.5 - r * 0.06);
      }
    }
    return impulse;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const length = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  private out(ctx: AudioContext, bus: AudioBusKind = 'sfx'): AudioNode {
    if (bus === 'ambient' && this.ambientBus) return this.ambientBus;
    if (bus === 'voice' && this.voiceBus) return this.voiceBus;
    return this.sfxBus || this.master || ctx.destination;
  }

  // ===========================================================================
  // Ouvinte (onde estão os "ouvidos" do jogador) e espacialização
  // ===========================================================================

  /**
   * Atualizado pelo tabuleiro: no modo Game os ouvidos ficam no personagem; no
   * Tabuleiro, no ponto para onde a câmera olha. Com throttle (~20 Hz) e zona
   * morta para nunca acumular centenas de automações por segundo durante corrida
   * (o que causava chiado/engasgo no Web Audio ao se movimentar).
   */
  public setListener(x: number, y: number, z: number, forwardX: number, forwardZ: number) {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      !Number.isFinite(forwardX) ||
      !Number.isFinite(forwardZ)
    ) {
      return;
    }
    const len = Math.hypot(forwardX, forwardZ) || 1;
    const fx = forwardX / len;
    const fz = forwardZ / len;
    this.listener = { x, y, z, fx, fz, known: true };
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastAppliedListener;
    let largeTurn = false;
    if (Number.isFinite(prev.x)) {
      if (nowMs - prev.atMs < 48) return;
      const moveSq = (x - prev.x) * (x - prev.x) + (y - prev.y) * (y - prev.y) + (z - prev.z) * (z - prev.z);
      const rotDot = fx * prev.fx + fz * prev.fz;
      if (moveSq < 0.0025 && rotDot > 0.9992) return;
      largeTurn = rotDot < 0.45;
    }
    this.lastAppliedListener = { x, y, z, fx, fz, atMs: nowMs };
    this.applyListener(largeTurn);
  }

  private applyListener(snapOrientation = false) {
    const ctx = this.ctx;
    if (!ctx || !this.listener.known) return;
    const l = ctx.listener;
    const { x, y, z, fx, fz } = this.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(x, t, 0.045);
      l.positionY.setTargetAtTime(y, t, 0.045);
      l.positionZ.setTargetAtTime(z, t, 0.045);
      if (snapOrientation) {
        // Giro brusco (ex.: 180°): evita interpolação linear de forward passar por (0,0,0)
        l.forwardX.cancelScheduledValues(t);
        l.forwardY.cancelScheduledValues(t);
        l.forwardZ.cancelScheduledValues(t);
        l.forwardX.setValueAtTime(fx, t);
        l.forwardY.setValueAtTime(0, t);
        l.forwardZ.setValueAtTime(fz, t);
      } else {
        l.forwardX.setTargetAtTime(fx, t, 0.04);
        l.forwardY.setTargetAtTime(0, t, 0.04);
        l.forwardZ.setTargetAtTime(fz, t, 0.04);
      }
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      (l as unknown as { setPosition: (a: number, b: number, c: number) => void }).setPosition(x, y, z);
      (l as unknown as {
        setOrientation: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
      }).setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** Distância do som até os ouvidos do jogador (Infinity se ainda não sabe onde ele está). */
  public distanceTo(pos: SoundPosition): number {
    if (!this.listener.known) return 0;
    return Math.hypot(
      pos.x - this.listener.x,
      (pos.y ?? this.listener.y) - this.listener.y,
      pos.z - this.listener.z
    );
  }

  /** 0..1: quanto um som nessa posição é ouvido (usado também pela voz falada dos NPCs). */
  public distanceGain(pos: SoundPosition | null | undefined): number {
    if (!pos || !this.listener.known) return 1;
    return distanceGainFor(this.distanceTo(pos));
  }

  /**
   * Cria a cadeia de um som: entrada -> abafamento por distância -> panner 3D
   * (HRTF) -> master, com envio de eco que cresce com a distância. Retorna o
   * nó de entrada, ou null se estiver longe demais para ser ouvido.
   */
  private createVoiceChain(
    ctx: AudioContext,
    pos: SoundPosition | undefined,
    opts: { reverb?: number; ref?: number; bus?: AudioBusKind } = {}
  ): AudioNode | null {
    const input = ctx.createGain();
    const baseReverb = opts.reverb ?? 0.12;
    const dest = this.out(ctx, opts.bus ?? 'sfx');

    if (!pos || !this.listener.known) {
      input.connect(dest);
      if (this.reverbInput && baseReverb > 0) {
        const send = ctx.createGain();
        send.gain.value = baseReverb * 0.6;
        input.connect(send);
        send.connect(this.reverbInput);
      }
      return input;
    }

    const distance = this.distanceTo(pos);
    if (distance >= MAX_AUDIBLE) return null;

    // Ar abafa os agudos: perto ~18 kHz, a 10 casas ~4 kHz, a 25 casas ~1,2 kHz.
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = Math.max(900, 18000 * Math.exp(-distance / 6.5));
    lowpass.Q.value = 0.5;

    // Sons colados no próprio corpo/pés do jogador (< 1.85 casas): evita PannerNode
    // para não dar chicote estéreo quando o personagem anda sobre o próprio passo.
    if (distance < 1.85) {
      input.connect(lowpass);
      lowpass.connect(dest);
      if (this.reverbInput && baseReverb > 0) {
        const send = ctx.createGain();
        send.gain.value = baseReverb * 0.6;
        lowpass.connect(send);
        send.connect(this.reverbInput);
      }
      return input;
    }

    // 'equalpower' evita estalos de convolução HRTF ao correr/girar câmera rápido
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = opts.ref ?? REF_DISTANCE;
    panner.rolloffFactor = ROLLOFF;
    panner.maxDistance = MAX_AUDIBLE;
    const y = pos.y ?? Math.max(0.2, this.listener.y - 1.2);
    if (panner.positionX) {
      panner.positionX.value = pos.x;
      panner.positionY.value = y;
      panner.positionZ.value = pos.z;
    } else {
      (panner as unknown as { setPosition: (a: number, b: number, c: number) => void }).setPosition(pos.x, y, pos.z);
    }

    // Fade nas bordas do alcance (o modelo inverse nunca chega a zero).
    const edge = ctx.createGain();
    edge.gain.value = Math.min(1, (MAX_AUDIBLE - distance) / 6);

    input.connect(lowpass);
    lowpass.connect(panner);
    panner.connect(edge);
    edge.connect(dest);

    if (this.reverbInput) {
      // Longe: proporcionalmente mais eco que som direto.
      const send = ctx.createGain();
      const wet = Math.min(0.55, baseReverb + distance * 0.028);
      send.gain.value = wet * Math.max(0.15, distanceGainFor(distance) * 2.2);
      lowpass.connect(send);
      send.connect(this.reverbInput);
    }
    return input;
  }

  private playBuffer(
    buf: AudioBuffer,
    gainValue: number,
    opts: { position?: SoundPosition; rate?: number; reverb?: number; offset?: number; bus?: AudioBusKind } = {}
  ) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, opts.position, { reverb: opts.reverb, bus: opts.bus });
    if (!chain) return;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buf;
    source.playbackRate.value = opts.rate ?? 1;
    gain.gain.value = gainValue;
    source.connect(gain);
    gain.connect(chain);
    source.start(ctx.currentTime, Math.min(opts.offset ?? 0, Math.max(0, buf.duration - 0.05)));
  }

  /** Rajada curta de ruído filtrado (camada de textura dos passos e impactos). */
  private noiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    at: number,
    opts: {
      type: BiquadFilterType;
      freq: number;
      freqEnd?: number;
      q?: number;
      gain: number;
      attack?: number;
      duration: number;
    }
  ) {
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    filter.frequency.setValueAtTime(opts.freq, at);
    if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(opts.freqEnd, at + opts.duration);
    filter.Q.value = opts.q ?? 0.8;
    const env = ctx.createGain();
    const attack = opts.attack ?? 0.004;
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(opts.gain, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + opts.duration);
    noise.connect(filter);
    filter.connect(env);
    env.connect(dest);
    noise.start(at, Math.random() * 0.3);
    noise.stop(at + opts.duration + 0.02);
  }

  // ===========================================================================
  // Passos
  // ===========================================================================

  // Criar o AudioContext no primeiro passo bloqueia o quadro de movimento.
  // Decodifique durante o carregamento sem iniciar reprodução automática.
  public preloadFootsteps() {
    const ctx = this.ensureContext(false);
    if (!ctx) return;
    for (const size of ['small', 'medium', 'large'] as const) {
      void this.loadFootstepBuffer(size, ctx);
    }
  }

  private loadFootstepBuffer(size: FootstepSize, ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.footstepBuffers[size]) {
      return Promise.resolve(this.footstepBuffers[size]!);
    }
    if (this.footstepLoading[size]) {
      return this.footstepLoading[size]!;
    }
    const task = fetch(FOOTSTEP_URLS[size])
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.footstepBuffers[size] = decoded;
        return decoded;
      })
      .catch(() => null);

    this.footstepLoading[size] = task;
    return task;
  }

  /**
   * Passo real conforme a escala do personagem (footprint * scaleMultiplier),
   * o chão onde pisa e a distância até o jogador. Cada passo varia um pouco
   * (pé esquerdo/direito, força, tom) para não soar repetido.
   */
  public playFootstep(footprint = 1, scaleMultiplier = 1, opts: FootstepOptions = {}) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;

    const effectiveSize = Math.max(0.25, (footprint || 1) * (scaleMultiplier || 1));
    const size: FootstepSize =
      effectiveSize < 0.85 ? 'small' : effectiveSize <= 1.65 ? 'medium' : 'large';

    if (opts.position && this.distanceGain(opts.position) < 0.02) return;

    const sourceId = opts.sourceId || 'local';
    const nowMs = performance.now();
    const minInterval = FOOTSTEP_MIN_INTERVAL_MS[size] * (opts.running ? 0.65 : 1);
    if (nowMs - (this.lastFootstepTime.get(sourceId) ?? 0) < minInterval) return;
    this.lastFootstepTime.set(sourceId, nowMs);
    if (this.lastFootstepTime.size > 200) this.lastFootstepTime.clear();

    const leftFoot = !this.footParity.get(sourceId);
    this.footParity.set(sourceId, leftFoot);

    const play = (buf: AudioBuffer) => this.renderFootstep(ctx, buf, size, leftFoot, opts);

    const cached = this.footstepBuffers[size];
    if (cached) {
      play(cached);
    } else {
      void this.loadFootstepBuffer(size, ctx).then((buf) => {
        if (buf) play(buf);
      });
    }
  }

  private renderFootstep(
    ctx: AudioContext,
    buf: AudioBuffer,
    size: FootstepSize,
    leftFoot: boolean,
    opts: FootstepOptions
  ) {
    if (this.muted) return;
    const surface = opts.surface || 'stone';
    const running = Boolean(opts.running);
    const chain = this.createVoiceChain(ctx, opts.position, {
      reverb: surface === 'grass' || surface === 'sand' || surface === 'snow' ? 0.04 : 0.14,
    });
    if (!chain) return;
    const now = ctx.currentTime;

    // Bus do passo com o "caráter" da superfície.
    const tone = ctx.createBiquadFilter();
    const body = ctx.createBiquadFilter();
    tone.connect(body);
    body.connect(chain);

    let sampleGain = FOOTSTEP_GAIN[size] * (running ? 1.25 : 1);
    switch (surface) {
      case 'wood':
        // Madeira: oca, com ressonância grave do assoalho.
        tone.type = 'peaking';
        tone.frequency.value = 220;
        tone.Q.value = 1.4;
        tone.gain.value = 7;
        body.type = 'lowpass';
        body.frequency.value = 5200;
        break;
      case 'grass':
        tone.type = 'lowpass';
        tone.frequency.value = 2100;
        body.type = 'highpass';
        body.frequency.value = 90;
        sampleGain *= 0.6;
        break;
      case 'sand':
        tone.type = 'lowpass';
        tone.frequency.value = 1500;
        body.type = 'highpass';
        body.frequency.value = 120;
        sampleGain *= 0.45;
        break;
      case 'snow':
        tone.type = 'lowpass';
        tone.frequency.value = 2600;
        body.type = 'highpass';
        body.frequency.value = 150;
        sampleGain *= 0.5;
        break;
      case 'water':
        tone.type = 'lowpass';
        tone.frequency.value = 1100;
        body.type = 'highpass';
        body.frequency.value = 80;
        sampleGain *= 0.35;
        break;
      default:
        // Pedra / calçamento: seco e brilhante (o eco da sala faz o resto).
        tone.type = 'highshelf';
        tone.frequency.value = 2800;
        tone.gain.value = surface === 'cobble' ? 2 : 4;
        body.type = 'peaking';
        body.frequency.value = surface === 'cobble' ? 700 : 1200;
        body.Q.value = 1;
        body.gain.value = 2;
        break;
    }

    // Amostra gravada, com variação de pé, força e tom.
    const source = ctx.createBufferSource();
    const sGain = ctx.createGain();
    source.buffer = buf;
    source.playbackRate.value = (leftFoot ? 0.97 : 1.03) * (0.93 + Math.random() * 0.12);
    sGain.gain.value = sampleGain * (0.78 + Math.random() * 0.4);
    source.connect(sGain);
    sGain.connect(tone);
    source.start(now, Math.random() * 0.012);

    // Camada sintética da superfície (o que tira o som de "passo genérico").
    const layer = ctx.createGain();
    layer.gain.value =
      (size === 'large' ? 1.3 : size === 'small' ? 0.7 : 1) * (running ? 1.3 : 1) * FOOTSTEP_VOLUME;
    layer.connect(chain);
    const jitter = () => 0.85 + Math.random() * 0.3;
    switch (surface) {
      case 'grass':
        this.noiseBurst(ctx, layer, now, { type: 'bandpass', freq: 3800 * jitter(), q: 0.7, gain: 0.11, attack: 0.012, duration: 0.13 });
        this.noiseBurst(ctx, layer, now + 0.03, { type: 'highpass', freq: 5200, gain: 0.05, attack: 0.01, duration: 0.09 });
        break;
      case 'sand':
        this.noiseBurst(ctx, layer, now, { type: 'lowpass', freq: 1500 * jitter(), q: 0.6, gain: 0.14, attack: 0.015, duration: 0.16 });
        break;
      case 'snow':
        // Neve range: vários grãozinhos em sequência.
        for (let i = 0; i < 5; i += 1) {
          this.noiseBurst(ctx, layer, now + i * 0.018 + Math.random() * 0.008, {
            type: 'bandpass',
            freq: 1600 + Math.random() * 1600,
            q: 2,
            gain: 0.09 * (1 - i * 0.12),
            attack: 0.002,
            duration: 0.035,
          });
        }
        break;
      case 'water': {
        // Chapinhar + bolha.
        this.noiseBurst(ctx, layer, now, { type: 'bandpass', freq: 1200 * jitter(), freqEnd: 380, q: 0.9, gain: 0.3, attack: 0.01, duration: 0.26 });
        const bubble = ctx.createOscillator();
        const bubbleGain = ctx.createGain();
        bubble.type = 'sine';
        const bAt = now + 0.05 + Math.random() * 0.04;
        bubble.frequency.setValueAtTime(500 * jitter(), bAt);
        bubble.frequency.exponentialRampToValueAtTime(1500 * jitter(), bAt + 0.06);
        bubbleGain.gain.setValueAtTime(0.0001, bAt);
        bubbleGain.gain.exponentialRampToValueAtTime(0.05, bAt + 0.01);
        bubbleGain.gain.exponentialRampToValueAtTime(0.0001, bAt + 0.07);
        bubble.connect(bubbleGain);
        bubbleGain.connect(layer);
        bubble.start(bAt);
        bubble.stop(bAt + 0.08);
        break;
      }
      case 'wood': {
        // Batida oca do salto na tábua (+ rangido ocasional).
        const knock = ctx.createOscillator();
        const knockGain = ctx.createGain();
        knock.type = 'sine';
        knock.frequency.setValueAtTime(190 * jitter(), now);
        knock.frequency.exponentialRampToValueAtTime(105, now + 0.08);
        knockGain.gain.setValueAtTime(0.0001, now);
        knockGain.gain.exponentialRampToValueAtTime(0.16, now + 0.004);
        knockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
        knock.connect(knockGain);
        knockGain.connect(layer);
        knock.start(now);
        knock.stop(now + 0.1);
        if (Math.random() < 0.12) {
          const creak = ctx.createOscillator();
          const creakFilter = ctx.createBiquadFilter();
          const creakGain = ctx.createGain();
          creak.type = 'sawtooth';
          const cAt = now + 0.04;
          creak.frequency.setValueAtTime(70 + Math.random() * 40, cAt);
          creak.frequency.linearRampToValueAtTime(110 + Math.random() * 60, cAt + 0.25);
          creakFilter.type = 'bandpass';
          creakFilter.frequency.value = 900;
          creakFilter.Q.value = 6;
          creakGain.gain.setValueAtTime(0.0001, cAt);
          creakGain.gain.exponentialRampToValueAtTime(0.035, cAt + 0.05);
          creakGain.gain.exponentialRampToValueAtTime(0.0001, cAt + 0.28);
          creak.connect(creakFilter);
          creakFilter.connect(creakGain);
          creakGain.connect(layer);
          creak.start(cAt);
          creak.stop(cAt + 0.3);
        }
        break;
      }
      default:
        // Pedra: estalo seco do salto + arrasto curto da sola.
        this.noiseBurst(ctx, layer, now, { type: 'bandpass', freq: 2600 * jitter(), q: 1.6, gain: 0.07, attack: 0.001, duration: 0.03 });
        if (running || Math.random() < 0.4) {
          this.noiseBurst(ctx, layer, now + 0.04, { type: 'highpass', freq: 3500, gain: 0.025, attack: 0.01, duration: 0.07 });
        }
        break;
    }
  }

  // ===========================================================================
  // Sons de interface (sem posição: tocam "na cabeça")
  // ===========================================================================

  /** Som de tick/snap do cursor estilo Yu-Gi-Oh Forbidden Memories */
  public playCursorMove() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.035);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playTilePlace() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.08);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playMiniPickup() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.06);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.out(ctx));
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Encaixar a flecha / erguer o arco ou cajado para mirar. */
  public playBowNock(position: SoundPosition, isMagic = false) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08, ref: 4.5 });
    if (!chain) return;
    const now = ctx.currentTime;
    if (isMagic) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.16);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(env).connect(chain);
      osc.start(now);
      osc.stop(now + 0.2);
      return;
    }
    // Haste da flecha deslizando no arco + encaixe firme na corda ("shk-tik")
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 2100,
      freqEnd: 3200,
      q: 1.2,
      gain: 0.34,
      attack: 0.008,
      duration: 0.09,
    });
    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(620, now + 0.075);
    tick.frequency.exponentialRampToValueAtTime(280, now + 0.11);
    tickGain.gain.setValueAtTime(0.0001, now + 0.075);
    tickGain.gain.exponentialRampToValueAtTime(0.24, now + 0.078);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
    tick.connect(tickGain).connect(chain);
    tick.start(now + 0.075);
    tick.stop(now + 0.12);
  }

  /** Tensão orgânica bem audível ao puxar a corda do arco (madeira rangendo + corda esticando) ou carregar magia. */
  public playBowDraw(position: SoundPosition, isMagic = false) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (!isMagic && this.tryPlayCustomAction('bowDraw', 0.82, { position, rateMin: 0.94, rateMax: 1.06 })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;

    if (isMagic) {
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      harm.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.48);
      harm.frequency.setValueAtTime(360, now);
      harm.frequency.exponentialRampToValueAtTime(780, now + 0.48);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.18, now + 0.12);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);
      osc.connect(env);
      harm.connect(env);
      env.connect(chain);
      osc.start(now);
      harm.start(now);
      osc.stop(now + 0.56);
      harm.stop(now + 0.56);
      this.noiseBurst(ctx, chain, now, {
        type: 'bandpass',
        freq: 900,
        freqEnd: 2800,
        q: 1.3,
        gain: 0.24,
        attack: 0.1,
        duration: 0.46,
      });
      return;
    }

    // 1. Madeira do arco tensionando (estalos "stick-slip" claros e orgânicos)
    const ticks = 8;
    let cursor = now + 0.01;
    for (let i = 0; i < ticks; i += 1) {
      const prog = i / Math.max(1, ticks - 1);
      const dur = 0.028 + Math.random() * 0.018;
      const woodOsc = ctx.createOscillator();
      const woodGain = ctx.createGain();
      const woodBp = ctx.createBiquadFilter();
      woodOsc.type = 'triangle';
      const baseF = (230 + prog * 185) * (0.93 + Math.random() * 0.14);
      woodOsc.frequency.setValueAtTime(baseF, cursor);
      woodOsc.frequency.exponentialRampToValueAtTime(baseF * 0.68, cursor + dur);
      woodBp.type = 'bandpass';
      woodBp.frequency.value = 540 + prog * 540;
      woodBp.Q.value = 1.4;
      woodGain.gain.setValueAtTime(0.0001, cursor);
      woodGain.gain.exponentialRampToValueAtTime(0.24 + prog * 0.14, cursor + 0.003);
      woodGain.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);
      woodOsc.connect(woodBp).connect(woodGain).connect(chain);
      woodOsc.start(cursor);
      woodOsc.stop(cursor + dur + 0.01);

      this.noiseBurst(ctx, chain, cursor, {
        type: 'bandpass',
        freq: 1300 + prog * 1300,
        q: 1.5,
        gain: 0.22 + prog * 0.12,
        attack: 0.002,
        duration: 0.022,
      });
      cursor += 0.048 + (1 - prog) * 0.022 + Math.random() * 0.018;
    }

    // 2. Fricção nítida da corda esticando + haste da flecha deslizando no arco
    this.noiseBurst(ctx, chain, now + 0.02, {
      type: 'bandpass',
      freq: 1550,
      freqEnd: 2950,
      q: 0.95,
      gain: 0.36,
      attack: 0.06,
      duration: 0.46,
    });
  }

  /** Disparo do arco: vibração firme da corda + estalo seco da madeira + assobio das penas da flecha. */
  public playBowRelease(position: SoundPosition, charge: number) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction('bowRelease', 0.85, { position, rateMin: 0.92 + charge * 0.08, rateMax: 1.04 + charge * 0.08 })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.12, ref: 6.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const c = Math.max(0.2, Math.min(1, charge));
    const jitter = 0.95 + Math.random() * 0.1;

    // 1. Vibração grave + harmônico da corda solta ("TWANG!")
    const string = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const volume = ctx.createGain();
    const overGain = ctx.createGain();
    string.type = 'triangle';
    overtone.type = 'sine';
    const fStart = (195 + c * 155) * jitter;
    string.frequency.setValueAtTime(fStart, now);
    string.frequency.exponentialRampToValueAtTime(74 * jitter, now + 0.2);
    overtone.frequency.setValueAtTime(fStart * 2.15, now);
    overtone.frequency.exponentialRampToValueAtTime(160 * jitter, now + 0.13);
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.exponentialRampToValueAtTime(0.32 + c * 0.16, now + 0.003);
    volume.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    overGain.gain.value = 0.4;
    string.connect(volume);
    overtone.connect(overGain).connect(volume);
    volume.connect(chain);
    string.start(now);
    overtone.start(now);
    string.stop(now + 0.26);
    overtone.stop(now + 0.26);

    // 2. Estalo seco da madeira voltando à posição
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 1350 * jitter,
      freqEnd: 650,
      q: 1.0,
      gain: 0.42 + c * 0.14,
      attack: 0.002,
      duration: 0.06,
    });

    // 3. Assobio agudo da flecha cortando o ar ("FWWIP!")
    this.noiseBurst(ctx, chain, now + 0.012, {
      type: 'bandpass',
      freq: 2400 + c * 1300,
      freqEnd: 1150,
      q: 1.1,
      gain: 0.44 + c * 0.16,
      attack: 0.008,
      duration: 0.17 + c * 0.06,
    });
  }

  /** Impacto realista de flecha acertando carne, madeira/boneco, pedra ou água. */
  public playArrowHit(position: SoundPosition, surface: HitSurface = 'flesh') {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (surface === 'water') {
      this.playWaterSplash(position, 'medium');
      return;
    }
    if (this.tryPlayCustomAction('arrowHit', 0.85, { position, rateMin: 0.92, rateMax: 1.08 })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.12, ref: 8.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    if (surface === 'stone' || surface === 'armor') {
      const modes = [
        { f: 2280, g: 0.24, d: 0.18 },
        { f: 3820, g: 0.18, d: 0.13 },
      ];
      for (const m of modes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(m.f * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(m.f * jitter * 0.92, now + m.d);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(m.g, now + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, now + m.d);
        osc.connect(env).connect(chain);
        osc.start(now);
        osc.stop(now + m.d + 0.02);
      }
      this.noiseBurst(ctx, chain, now, {
        type: 'highpass',
        freq: 2400,
        gain: 0.42,
        attack: 0.001,
        duration: 0.06,
      });
      return;
    }

    const isWood = surface === 'wood';
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime((isWood ? 225 : 165) * jitter, now);
    thud.frequency.exponentialRampToValueAtTime(isWood ? 74 : 48, now + 0.1);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.exponentialRampToValueAtTime(isWood ? 0.52 : 0.58, now + 0.003);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    thud.connect(thudGain).connect(chain);
    thud.start(now);
    thud.stop(now + 0.14);

    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: (isWood ? 1450 : 980) * jitter,
      freqEnd: 420,
      q: isWood ? 1.2 : 0.85,
      gain: isWood ? 0.55 : 0.62,
      attack: 0.002,
      duration: 0.08,
    });

    const shaft = ctx.createOscillator();
    const shaftGain = ctx.createGain();
    shaft.type = 'sine';
    shaft.frequency.setValueAtTime((isWood ? 310 : 250) * jitter, now + 0.02);
    shaft.frequency.exponentialRampToValueAtTime(165, now + 0.16);
    shaftGain.gain.setValueAtTime(0.0001, now + 0.02);
    shaftGain.gain.exponentialRampToValueAtTime(isWood ? 0.16 : 0.09, now + 0.035);
    shaftGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    shaft.connect(shaftGain).connect(chain);
    shaft.start(now + 0.02);
    shaft.stop(now + 0.19);
  }

  /**
   * Golpe corpo-a-corpo realista (espada, adaga, machado, martelo, lança ou punho):
   * 1) Corte/assobio da lâmina no ar na posição do atacante;
   * 2) Impacto visceral (corte metálico + corpo, pancada pesada ou madeira no boneco de treino).
   */
  public playMeleeStrike(
    from: SoundPosition,
    to: SoundPosition,
    style: MeleeWeaponStyle = 'sword',
    targetSurface: HitSurface = 'flesh'
  ) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const jitter = 0.93 + Math.random() * 0.14;
    const hitDelay = style === 'dagger' ? 0.11 : style === 'axe' || style === 'hammer' ? 0.19 : 0.15;

    // 1. Balanço / corte da lâmina no ar (tenta MP3 real antes do fallback sintetizado)
    const playedSwing = this.tryPlayCustomAction('swordSwing', 0.78, {
      position: from,
      rateMin: style === 'dagger' ? 1.12 : style === 'axe' || style === 'hammer' ? 0.8 : 0.95,
      rateMax: style === 'dagger' ? 1.24 : style === 'axe' || style === 'hammer' ? 0.92 : 1.08,
    });
    const fromChain = playedSwing ? null : this.createVoiceChain(ctx, from, { reverb: 0.1, ref: 6.0 });
    if (fromChain) {
      const heavy = style === 'axe' || style === 'hammer';
      const fast = style === 'dagger';
      const swingDur = fast ? 0.14 : heavy ? 0.29 : 0.21;
      this.noiseBurst(ctx, fromChain, now, {
        type: 'bandpass',
        freq: (fast ? 2400 : heavy ? 560 : 1220) * jitter,
        freqEnd: (fast ? 880 : heavy ? 190 : 380) * jitter,
        q: fast ? 1.1 : 0.8,
        gain: heavy ? 0.68 : fast ? 0.5 : 0.58,
        attack: fast ? 0.015 : heavy ? 0.055 : 0.03,
        duration: swingDur,
      });

      if (style === 'sword' || style === 'dagger' || style === 'spear') {
        this.noiseBurst(ctx, fromChain, now + 0.02, {
          type: 'bandpass',
          freq: (fast ? 4100 : 3000) * jitter,
          freqEnd: 1500,
          q: 1.8,
          gain: 0.26,
          attack: 0.012,
          duration: swingDur * 0.78,
        });
      }
    }

    // 2. Impacto no alvo (tenta MP3 real agendado no instante do contato!)
    const hitActionKey: ActionSfxKey =
      targetSurface === 'wood'
        ? 'woodHit'
        : style === 'axe' || style === 'hammer'
          ? 'axeHit'
          : 'swordHit';
    const customHitList = this.sfxManifest.actions[hitActionKey];
    if (customHitList && customHitList.length > 0) {
      const url = customHitList[Math.floor(Math.random() * customHitList.length)];
      if (this.customBuffers.has(url)) {
        window.setTimeout(() => {
          this.tryPlayCustomAction(hitActionKey, 0.88, { position: to, rateMin: 0.92, rateMax: 1.08 });
        }, Math.round(hitDelay * 1000));
        return;
      }
      void this.loadAudioSample(url);
    }

    const toChain = this.createVoiceChain(ctx, to, { reverb: 0.18, ref: 7.0 });
    if (!toChain) return;
    const hitAt = now + hitDelay;

    if (targetSurface === 'wood') {
      const woodThock = ctx.createOscillator();
      const woodGain = ctx.createGain();
      woodThock.type = 'triangle';
      woodThock.frequency.setValueAtTime(250 * jitter, hitAt);
      woodThock.frequency.exponentialRampToValueAtTime(84, hitAt + 0.12);
      woodGain.gain.setValueAtTime(0.0001, hitAt);
      woodGain.gain.exponentialRampToValueAtTime(0.62, hitAt + 0.003);
      woodGain.gain.exponentialRampToValueAtTime(0.0001, hitAt + 0.14);
      woodThock.connect(woodGain).connect(toChain);
      woodThock.start(hitAt);
      woodThock.stop(hitAt + 0.15);

      this.noiseBurst(ctx, toChain, hitAt, {
        type: 'bandpass',
        freq: 1320 * jitter,
        freqEnd: 480,
        q: 1.1,
        gain: 0.68,
        attack: 0.002,
        duration: 0.095,
      });
      if (style === 'sword' || style === 'axe' || style === 'dagger') {
        this.noiseBurst(ctx, toChain, hitAt + 0.004, {
          type: 'highpass',
          freq: 2800,
          gain: 0.28,
          attack: 0.001,
          duration: 0.045,
        });
      }
      return;
    }

    const heavy = style === 'axe' || style === 'hammer';
    const body = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime((heavy ? 138 : 175) * jitter, hitAt);
    body.frequency.exponentialRampToValueAtTime(heavy ? 38 : 54, hitAt + (heavy ? 0.22 : 0.14));
    bodyGain.gain.setValueAtTime(0.0001, hitAt);
    bodyGain.gain.exponentialRampToValueAtTime(heavy ? 0.68 : 0.56, hitAt + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, hitAt + (heavy ? 0.25 : 0.16));
    body.connect(bodyGain).connect(toChain);
    body.start(hitAt);
    body.stop(hitAt + 0.27);

    this.noiseBurst(ctx, toChain, hitAt, {
      type: 'bandpass',
      freq: (heavy ? 900 : 1750) * jitter,
      freqEnd: heavy ? 250 : 580,
      q: 0.8,
      gain: heavy ? 0.78 : 0.68,
      attack: 0.002,
      duration: heavy ? 0.17 : 0.12,
    });

    if (style !== 'unarmed') {
      const armorBoost = targetSurface === 'armor' ? 1.3 : 0.85;
      const clangModes = heavy
        ? [
            { f: 740, g: 0.18 * armorBoost, d: 0.14 },
            { f: 1490, g: 0.14 * armorBoost, d: 0.1 },
          ]
        : [
            { f: 1580, g: 0.17 * armorBoost, d: 0.12 },
            { f: 2740, g: 0.13 * armorBoost, d: 0.085 },
          ];
      for (const m of clangModes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(m.f * jitter, hitAt);
        osc.frequency.exponentialRampToValueAtTime(m.f * jitter * 0.96, hitAt + m.d);
        env.gain.setValueAtTime(0.0001, hitAt);
        env.gain.exponentialRampToValueAtTime(m.g, hitAt + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, hitAt + m.d);
        osc.connect(env).connect(toChain);
        osc.start(hitAt);
        osc.stop(hitAt + m.d + 0.02);
      }
      this.noiseBurst(ctx, toChain, hitAt, {
        type: 'highpass',
        freq: 2900,
        gain: 0.36 * armorBoost,
        attack: 0.001,
        duration: 0.05,
      });
    }
  }

  /** Sacar espada da bainha (SHING metálico!) ou guardar nas costas (couro + trava seca). */
  public playWeaponSheath(position: SoundPosition, drawn: boolean) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction(drawn ? 'swordDraw' : 'swordSheath', 0.8, { position })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.12, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const jitter = 0.95 + Math.random() * 0.1;

    if (drawn) {
      this.noiseBurst(ctx, chain, now, {
        type: 'bandpass',
        freq: 2100 * jitter,
        freqEnd: 5200 * jitter,
        q: 2.2,
        gain: 0.45,
        attack: 0.02,
        duration: 0.25,
      });
      const ringModes = [
        { f: 1840, g: 0.18, d: 0.34 },
        { f: 3120, g: 0.14, d: 0.26 },
        { f: 4780, g: 0.09, d: 0.18 },
      ];
      for (const m of ringModes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(m.f * jitter * 0.94, now + 0.02);
        osc.frequency.exponentialRampToValueAtTime(m.f * jitter, now + 0.16);
        env.gain.setValueAtTime(0.0001, now + 0.02);
        env.gain.exponentialRampToValueAtTime(m.g, now + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.02 + m.d);
        osc.connect(env).connect(chain);
        osc.start(now + 0.02);
        osc.stop(now + 0.04 + m.d);
      }
    } else {
      this.noiseBurst(ctx, chain, now, {
        type: 'bandpass',
        freq: 3400 * jitter,
        freqEnd: 1200 * jitter,
        q: 1.6,
        gain: 0.36,
        attack: 0.015,
        duration: 0.17,
      });
      const clack = ctx.createOscillator();
      const clackGain = ctx.createGain();
      clack.type = 'triangle';
      clack.frequency.setValueAtTime(300 * jitter, now + 0.13);
      clack.frequency.exponentialRampToValueAtTime(105, now + 0.19);
      clackGain.gain.setValueAtTime(0.0001, now + 0.13);
      clackGain.gain.exponentialRampToValueAtTime(0.42, now + 0.134);
      clackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      clack.connect(clackGain).connect(chain);
      clack.start(now + 0.13);
      clack.stop(now + 0.22);
    }
  }

  /** Salto ágil (impulso firme dos pés + deslocamento de ar/roupa). */
  public playJump(position: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Impulso seco das botas no chão
    const push = ctx.createOscillator();
    const pushGain = ctx.createGain();
    push.type = 'triangle';
    push.frequency.setValueAtTime(195 * jitter, now);
    push.frequency.exponentialRampToValueAtTime(76, now + 0.085);
    pushGain.gain.setValueAtTime(0.0001, now);
    pushGain.gain.exponentialRampToValueAtTime(0.42, now + 0.005);
    pushGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    push.connect(pushGain).connect(chain);
    push.start(now);
    push.stop(now + 0.11);

    // 2. Ar/roupa subindo ("hup-whoosh!")
    this.noiseBurst(ctx, chain, now + 0.01, {
      type: 'bandpass',
      freq: 460 * jitter,
      freqEnd: 1550 * jitter,
      q: 0.75,
      gain: 0.48,
      attack: 0.018,
      duration: 0.19,
    });
  }

  /** Aterrissagem do pulo no terreno (ou splash se cair na água). */
  public playLand(position: SoundPosition, surface: FootstepSurface = 'stone') {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (surface === 'water') {
      this.playWaterSplash(position, 'medium');
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime((surface === 'wood' ? 175 : 140) * jitter, now);
    thud.frequency.exponentialRampToValueAtTime(44, now + 0.12);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.exponentialRampToValueAtTime(0.48, now + 0.004);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    thud.connect(thudGain).connect(chain);
    thud.start(now);
    thud.stop(now + 0.14);

    this.noiseBurst(ctx, chain, now, {
      type: surface === 'grass' || surface === 'sand' ? 'lowpass' : 'bandpass',
      freq: surface === 'grass' ? 1800 : surface === 'sand' ? 1300 : 1500 * jitter,
      freqEnd: 420,
      q: 0.8,
      gain: 0.46,
      attack: 0.004,
      duration: 0.14,
    });
  }

  /** Cambalhota / esquiva (whoosh + rolamento de couro/tecido + pancada no chão). */
  public playRoll(position: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;

    // 1. Impulso rápido no ar
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 920,
      freqEnd: 320,
      q: 0.65,
      gain: 0.62,
      attack: 0.02,
      duration: 0.3,
    });

    // 2. Impacto do ombro/costas rolando no chão
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(155, now + 0.08);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.22);
    thumpGain.gain.setValueAtTime(0.0001, now + 0.08);
    thumpGain.gain.exponentialRampToValueAtTime(0.52, now + 0.095);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    thump.connect(thumpGain).connect(chain);
    thump.start(now + 0.08);
    thump.stop(now + 0.26);

    // 3. Atrito do tecido/botas levantando no final da cambalhota
    this.noiseBurst(ctx, chain, now + 0.2, {
      type: 'bandpass',
      freq: 1450,
      freqEnd: 650,
      q: 0.85,
      gain: 0.38,
      attack: 0.015,
      duration: 0.18,
    });
  }

  /** Beber poção/bebida (goles suaves) ou comer alimento (mordida crocante). */
  public playConsume(position: SoundPosition, isDrink = true) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 4.5, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    if (isDrink) {
      for (let i = 0; i < 3; i += 1) {
        const at = now + i * 0.15;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240 + i * 25, at);
        osc.frequency.exponentialRampToValueAtTime(540 + i * 35, at + 0.085);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.24, at + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
        osc.connect(env).connect(chain);
        osc.start(at);
        osc.stop(at + 0.12);
      }
      return;
    }
    for (let i = 0; i < 3; i += 1) {
      this.noiseBurst(ctx, chain, now + i * 0.13, {
        type: 'bandpass',
        freq: 1450 + Math.random() * 750,
        q: 1.1,
        gain: 0.42,
        attack: 0.004,
        duration: 0.075,
      });
    }
  }

  /** Corte rápido de faca ao coletar couro/carne de caça. */
  public playKnifeCut(position: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 4.5, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i += 1) {
      this.noiseBurst(ctx, chain, now + i * 0.14, {
        type: 'bandpass',
        freq: 2600 + i * 450,
        freqEnd: 980,
        q: 1.2,
        gain: 0.38,
        attack: 0.006,
        duration: 0.11,
      });
    }
  }

  // Muitas bolhas pequenas em um só buffer. A altura aumenta enquanto cada
  // bolha encolhe. O ponto inicial varia a cada lançamento.
  private getSprayBuffer(ctx: AudioContext) {
    if (this.sprayBuffer) return this.sprayBuffer;
    const rate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, rate, rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < 380; i++) {
      const start = Math.floor(Math.random() * rate);
      const freq = 290 + 3200 * Math.random() ** 2;
      const duration = Math.floor(rate * (.012 + 14 / freq));
      const sweep = Math.random() * .35;
      const amplitude = .018 + .085 * Math.random() ** 2;
      for (let j = 0; j < duration; j++) {
        const u = j / duration;
        const envelope = Math.min(1, u * 16) * (1 - u) ** 4;
        const phase = 2 * Math.PI * freq * j / rate * (1 + sweep * u);
        data[(start + j) % rate] += amplitude * envelope * Math.sin(phase);
      }
    }
    this.sprayBuffer = buffer;
    return buffer;
  }

  public playSpell(position: SoundPosition, spell: import('../types/vtt').Spell, impact: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: spell === 'wind' ? .26 : .12 });
    if (!chain) return;
    const now = ctx.currentTime;
    // Uma envoltória contínua por camada evita estalos entre rajadas.
    const layer = (delay: number, type: BiquadFilterType, from: number, peak: number, end: number,
      volume: number, attack: number, duration: number, q = .8, spray = false) => {
      const source = ctx.createBufferSource();
      source.buffer = spray ? this.getSprayBuffer(ctx) : this.getNoiseBuffer(ctx);
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      const gain = ctx.createGain();
      const at = now + delay;
      filter.frequency.setValueAtTime(from, at);
      filter.frequency.exponentialRampToValueAtTime(peak, at + attack);
      filter.frequency.exponentialRampToValueAtTime(end, at + duration * .88);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume, at + attack);
      for (let i = 1; i <= 6; i++) {
        const u = i / 7;
        const swell = .72 + .38 * Math.random();
        gain.gain.linearRampToValueAtTime(volume * swell * (1 - u) ** 2, at + attack + u * (duration - attack));
      }
      gain.gain.linearRampToValueAtTime(0, at + duration);
      source.connect(filter).connect(gain).connect(chain);
      source.start(at, Math.random() * (1 - duration));
      source.stop(at + duration + .005);
    };
    const attack = impact ? .018 : .095;
    if (spell === 'fire') {
      // Combustão contínua com um sopro grave, sem cliques agudos.
      layer(0, 'lowpass', 180, impact ? 900 : 580, 105, .58, attack, .78);
      layer(.02, 'bandpass', 420, 1260, 260, .125, attack + .03, .61);
      layer(.08, 'bandpass', 140, 310, 95, .39, .12, .76, 1.6);
    } else if (spell === 'water') {
      layer(0, 'bandpass', 260, impact ? 780 : 1200, 240, .28, attack, .54);
      layer(.01, 'highpass', 5300, 2400, 7600, .055, attack + .018, .46);
      layer(.025, 'lowpass', 1250, 5300, 1700, impact ? 1.15 : .88, attack + .012, .84, .65, true);
    } else if (spell === 'wind') {
      layer(0, 'bandpass', 180, impact ? 860 : 1380, 130, .34, attack * 1.55, .82);
      layer(.045, 'bandpass', 550, 2150, 380, .26, attack + .12, .74, 5);
      layer(.16, 'bandpass', 350, 840, 1850, .17, .14, .57, 3);
    } else {
      layer(0, 'highpass', 5400, impact ? 2650 : 3800, 7400, .064, attack, .82);
      layer(.03, 'bandpass', 1440, 3050, 540, .15, attack + .04, .68, 3);
      layer(.08, 'lowpass', 780, 1450, 380, .68, .08, .77, 1.2, true);
    }
  }

  public playMiniDrop(position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08 });
    if (!chain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 * (0.94 + Math.random() * 0.12), now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(chain);
    osc.start(now);
    osc.stop(now + 0.12);
    this.noiseBurst(ctx, chain, now, { type: 'bandpass', freq: 1800, q: 1.2, gain: 0.05, attack: 0.001, duration: 0.025 });
  }

  public playDiceRoll() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dado de resina quicando na mesa de madeira: batidas cada vez mais
    // próximas e fracas, cada uma com estalo + corpo grave.
    let t = now;
    let gap = 0.11;
    let strength = 1;
    for (let i = 0; i < 7; i += 1) {
      this.noiseBurst(ctx, this.out(ctx), t, {
        type: 'bandpass',
        freq: 2400 + Math.random() * 1800,
        q: 2.5,
        gain: 0.12 * strength,
        attack: 0.001,
        duration: 0.03,
      });
      const knock = ctx.createOscillator();
      const knockGain = ctx.createGain();
      knock.type = 'sine';
      knock.frequency.setValueAtTime(280 + Math.random() * 120, t);
      knock.frequency.exponentialRampToValueAtTime(140, t + 0.05);
      knockGain.gain.setValueAtTime(0.0001, t);
      knockGain.gain.exponentialRampToValueAtTime(0.09 * strength, t + 0.003);
      knockGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      knock.connect(knockGain);
      knockGain.connect(this.out(ctx));
      knock.start(t);
      knock.stop(t + 0.07);
      t += gap * (0.8 + Math.random() * 0.4);
      gap *= 0.72;
      strength *= 0.72;
    }
    // Rolando um pouquinho no fim.
    this.noiseBurst(ctx, this.out(ctx), t, { type: 'bandpass', freq: 1500, q: 1, gain: 0.03, attack: 0.02, duration: 0.18 });
  }

  public playPortalTeleport() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const freqs = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.out(ctx));
    if (this.reverbInput) {
      const send = ctx.createGain();
      send.gain.value = 0.5;
      bus.connect(send);
      send.connect(this.reverbInput);
    }
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.045);
      osc.frequency.exponentialRampToValueAtTime(f * 1.35, now + idx * 0.045 + 0.22);
      gain.gain.setValueAtTime(0.07, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.28);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.3);
    });
    this.noiseBurst(ctx, bus, now, { type: 'bandpass', freq: 600, freqEnd: 4000, q: 1.5, gain: 0.05, attack: 0.15, duration: 0.5 });
  }

  // ===========================================================================
  // Vozes, porta e combate
  // ===========================================================================

  /**
   * Gemido/risada/grunhido de um NPC da IA, sorteado da pasta do tipo dele
   * (sem repetir o ultimo), com leve variacao de tom e vindo de onde o NPC está.
   */
  public playNpcVoice(kind: NpcVoiceKind, position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (position && this.distanceGain(position) < 0.02) return;
    const count = VOICE_COUNTS[kind];
    if (!count) return;
    let index = 1 + Math.floor(Math.random() * count);
    if (count > 1 && index === this.lastVoiceIndex[kind]) index = (index % count) + 1;
    this.lastVoiceIndex[kind] = index;
    const url = `/sfx/voices/${kind}/${index}.mp3`;
    // A voz sai da boca, não do chão.
    const mouth = position ? { ...position, y: (position.y ?? 0) + 1.5 } : undefined;

    const play = (buf: AudioBuffer) =>
      this.playBuffer(buf, VOICE_GAIN, { position: mouth, rate: 0.92 + Math.random() * 0.16, reverb: 0.16, bus: 'voice' });

    const cached = this.voiceBuffers.get(url);
    if (cached) {
      play(cached);
      return;
    }
    let task = this.voiceLoading.get(url);
    if (!task) {
      task = fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((arr) => ctx.decodeAudioData(arr))
        .then((decoded) => {
          this.voiceBuffers.set(url, decoded);
          return decoded;
        })
        .catch(() => null)
        .finally(() => this.voiceLoading.delete(url));
      this.voiceLoading.set(url, task);
    }
    void task.then((buf) => buf && play(buf));
  }

  /** Carrega o som de porta antes de ser usado (sem tocar). */
  public preloadDoorSounds() {
    void this.loadDoorBuffer();
  }

  /** Som real de porta abrindo, tocado uma unica vez por passagem. */
  public playDoorOpen() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const play = (buf: AudioBuffer) => this.playBuffer(buf, DOOR_GAIN, { reverb: 0.22 });
    if (this.doorBuffer) play(this.doorBuffer);
    else void this.loadDoorBuffer().then((buf) => buf && play(buf));
  }

  private loadDoorBuffer(): Promise<AudioBuffer | null> {
    if (this.doorBuffer) return Promise.resolve(this.doorBuffer);
    if (this.doorLoading) return this.doorLoading;
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);

    const task = fetch(DOOR_OPEN_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        this.doorBuffer = decoded;
        return decoded;
      })
      .catch(() => {
        this.doorLoading = null;
        return null;
      });
    this.doorLoading = task;
    return task;
  }

  /**
   * Golpe/disparo saindo de quem ataca e explosão onde acerta, cada um na sua
   * posição: de perto estoura, de longe vira um estrondo abafado.
   */
  public playAttackExplosion(from?: SoundPosition, to?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;

    // 1. Disparo rápido saindo do atacante (whoosh de energia).
    const fromChain = this.createVoiceChain(ctx, from, { reverb: 0.1 });
    if (fromChain) {
      const whoosh = ctx.createOscillator();
      const whooshGain = ctx.createGain();
      whoosh.type = 'sawtooth';
      whoosh.frequency.setValueAtTime(520, now);
      whoosh.frequency.exponentialRampToValueAtTime(140, now + 0.14);
      whooshGain.gain.setValueAtTime(0.07, now);
      whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      whoosh.connect(whooshGain);
      whooshGain.connect(fromChain);
      whoosh.start(now);
      whoosh.stop(now + 0.16);
      this.noiseBurst(ctx, fromChain, now, { type: 'bandpass', freq: 900, freqEnd: 3500, q: 1.2, gain: 0.08, attack: 0.03, duration: 0.14 });
    }

    // 2. Impacto no alvo. Som viaja: de longe chega um pouquinho depois.
    const toChain = this.createVoiceChain(ctx, to, { reverb: 0.3 });
    if (!toChain) return;
    const travelDelay = to ? Math.min(0.08, this.distanceTo(to) / 343) : 0;
    const boomTime = now + 0.11 + travelDelay;
    const boom = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(135, boomTime);
    boom.frequency.exponentialRampToValueAtTime(28, boomTime + 0.55);
    boomGain.gain.setValueAtTime(0.45, boomTime);
    boomGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 0.62);
    boom.connect(boomGain);
    boomGain.connect(toChain);
    boom.start(boomTime);
    boom.stop(boomTime + 0.65);

    // 3. Ruído filtrado de explosão + estalo do impacto.
    this.noiseBurst(ctx, toChain, boomTime, { type: 'lowpass', freq: 1400, freqEnd: 180, q: 0.7, gain: 0.38, attack: 0.003, duration: 0.65 });
    this.noiseBurst(ctx, toChain, boomTime, { type: 'highpass', freq: 2500, gain: 0.12, attack: 0.001, duration: 0.05 });
  }

  /** Fanfarra medieval dourada ao subir de nível em uma Skill (estilo Skyrim / RuneScape). */
  public playLevelUp() {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [293.66, 369.99, 440.0, 587.33]; // D4, F#4, A4, D5
    notes.forEach((freq, i) => {
      const start = now + i * 0.095;
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      harm.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      harm.frequency.setValueAtTime(freq * 2, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + (i === notes.length - 1 ? 0.95 : 0.42));
      osc.connect(gain);
      harm.connect(gain);
      gain.connect(this.out(ctx));
      osc.start(start);
      harm.start(start);
      osc.stop(start + 1.0);
      harm.stop(start + 1.0);
    });
  }

  // ===========================================================================
  // Ambiente natural, fogueira, mineração (picareta na pedra), água e ofícios
  // ===========================================================================

  /**
   * Canto orgânico de passarinhos, grilos e coruja espacializado em 3D.
   * Usa gravações reais de `manifest.ambient.birds` para pássaros diurnos quando presentes.
   */
  public playBirdSong(position: SoundPosition, species: BirdSpecies = 'sabia') {
    const ctx = this.ensureContext(false);
    if (!ctx || this.muted || ctx.state !== 'running') return;
    if (this.distanceGain(position) < 0.025) return;

    // Se o usuário instalou gravações reais de pássaros (ex.: Pixabay), toca elas em 3D!
    const customBirds = this.sfxManifest.ambient.birds;
    if (
      species !== 'cricket' &&
      species !== 'owl' &&
      customBirds.length > 0
    ) {
      const url = customBirds[Math.floor(Math.random() * customBirds.length)];
      const cached = this.customBuffers.get(url);
      if (cached) {
        this.playBuffer(cached, 0.42, {
          position,
          rate: 0.94 + Math.random() * 0.12,
          reverb: 0.12,
          bus: 'ambient',
        });
        return;
      }
      void this.loadAudioSample(url);
    }

    const chain = this.createVoiceChain(ctx, position, {
      reverb: 0.14,
      ref: species === 'owl' ? 16 : species === 'cricket' ? 6 : 12,
      bus: 'ambient',
    });
    if (!chain) return;
    const now = ctx.currentTime;

    // Suavização natural do ar florestal para tirar qualquer brilho "eletrônico"
    const airSoft = ctx.createBiquadFilter();
    airSoft.type = 'lowpass';
    airSoft.frequency.value = species === 'cricket' ? 5200 : 4800;
    airSoft.Q.value = 0.5;
    airSoft.connect(chain);

    if (species === 'cricket') {
      const baseFreq = 4050 + Math.random() * 520;
      const pulses = 3 + Math.floor(Math.random() * 2);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = baseFreq;
      bp.Q.value = 5.5;
      bp.connect(airSoft);
      for (let i = 0; i < pulses; i += 1) {
        const at = now + i * (0.033 + Math.random() * 0.005);
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, at);
        osc.frequency.linearRampToValueAtTime(baseFreq * 1.015, at + 0.02);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(0.048, at + 0.007);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.024);
        osc.connect(env).connect(bp);
        osc.start(at);
        osc.stop(at + 0.028);
      }
      return;
    }

    if (species === 'owl') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 780;
      lp.connect(chain);
      const base = 365 + Math.random() * 55;
      const notes = [
        { t: 0, dur: 0.34, f0: base * 1.04, f1: base * 0.96, g: 0.18 },
        { t: 0.54, dur: 0.14, f0: base * 1.08, f1: base * 1.01, g: 0.14 },
        { t: 0.74, dur: 0.46, f0: base * 1.02, f1: base * 0.87, g: 0.2 },
      ];
      for (const n of notes) {
        const at = now + n.t;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.f0, at);
        osc.frequency.exponentialRampToValueAtTime(n.f1, at + n.dur);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(n.g, at + 0.065);
        env.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
        osc.connect(env).connect(lp);
        osc.start(at);
        osc.stop(at + n.dur + 0.02);
      }
      return;
    }

    if (species === 'dove') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      lp.connect(chain);
      const f = 485 + Math.random() * 65;
      const segs = [
        { t: 0, dur: 0.24, a: f * 0.92, b: f * 1.12, g: 0.17 },
        { t: 0.3, dur: 0.32, a: f * 1.06, b: f * 0.88, g: 0.15 },
      ];
      for (const s of segs) {
        const at = now + s.t;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(s.a, at);
        osc.frequency.exponentialRampToValueAtTime(s.b, at + s.dur);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(s.g, at + 0.05);
        env.gain.exponentialRampToValueAtTime(0.0001, at + s.dur);
        osc.connect(env).connect(lp);
        osc.start(at);
        osc.stop(at + s.dur + 0.02);
      }
      return;
    }

    if (species === 'trill') {
      const base = 3150 + Math.random() * 950;
      const count = 5 + Math.floor(Math.random() * 4);
      const step = 0.048 + Math.random() * 0.015;
      for (let i = 0; i < count; i += 1) {
        const at = now + i * step;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        const hi = base * (1.12 + (i % 2) * 0.08);
        osc.frequency.setValueAtTime(base * 0.92, at);
        osc.frequency.exponentialRampToValueAtTime(hi, at + step * 0.45);
        osc.frequency.exponentialRampToValueAtTime(base * 0.88, at + step * 0.9);
        const peak = 0.13 * (0.7 + 0.3 * Math.sin((i / count) * Math.PI));
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(peak, at + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, at + step * 0.92);
        osc.connect(env).connect(airSoft);
        osc.start(at);
        osc.stop(at + step);
      }
      return;
    }

    if (species === 'chirp') {
      const base = 2750 + Math.random() * 750;
      const notes = Math.random() < 0.55 ? 2 : 3;
      let cursor = now;
      for (let i = 0; i < notes; i += 1) {
        const dur = 0.08 + Math.random() * 0.045;
        const osc = ctx.createOscillator();
        const harm = ctx.createOscillator();
        const env = ctx.createGain();
        const harmGain = ctx.createGain();
        osc.type = 'sine';
        harm.type = 'sine';
        const f0 = base * (0.88 + i * 0.12);
        const fPeak = f0 * (1.28 + Math.random() * 0.16);
        const fEnd = f0 * (0.94 + Math.random() * 0.1);
        osc.frequency.setValueAtTime(f0, cursor);
        osc.frequency.exponentialRampToValueAtTime(fPeak, cursor + dur * 0.42);
        osc.frequency.exponentialRampToValueAtTime(fEnd, cursor + dur);
        harm.frequency.setValueAtTime(f0 * 2, cursor);
        harm.frequency.exponentialRampToValueAtTime(fPeak * 2, cursor + dur * 0.42);
        harmGain.gain.value = 0.12;
        env.gain.setValueAtTime(0.0001, cursor);
        env.gain.exponentialRampToValueAtTime(0.15, cursor + 0.012);
        env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);
        osc.connect(env);
        harm.connect(harmGain).connect(env);
        env.connect(airSoft);
        osc.start(cursor);
        harm.start(cursor);
        osc.stop(cursor + dur + 0.015);
        harm.stop(cursor + dur + 0.015);
        cursor += dur + 0.075 + Math.random() * 0.06;
      }
      return;
    }

    const root = 2150 + Math.random() * 650;
    const intervals = [1, 1.18, 1.33, 1.12, 1.42];
    const phraseLen = 3 + Math.floor(Math.random() * 2);
    let cursor = now;
    for (let i = 0; i < phraseLen; i += 1) {
      const dur = 0.12 + Math.random() * 0.085;
      const ratio = intervals[(i + Math.floor(Math.random() * 2)) % intervals.length];
      const fStart = root * ratio * (0.94 + Math.random() * 0.06);
      const fEnd = root * ratio * (1.03 + Math.random() * 0.09);
      const osc = ctx.createOscillator();
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, cursor);
      osc.frequency.exponentialRampToValueAtTime(fEnd, cursor + dur * 0.72);
      vib.type = 'sine';
      vib.frequency.value = 24 + Math.random() * 14;
      vibGain.gain.value = 28 + Math.random() * 22;
      vib.connect(vibGain).connect(osc.frequency);
      env.gain.setValueAtTime(0.0001, cursor);
      env.gain.exponentialRampToValueAtTime(0.16, cursor + 0.024);
      env.gain.exponentialRampToValueAtTime(0.0001, cursor + dur);
      osc.connect(env).connect(airSoft);
      osc.start(cursor);
      vib.start(cursor);
      osc.stop(cursor + dur + 0.02);
      vib.stop(cursor + dur + 0.02);
      cursor += dur + 0.055 + Math.random() * 0.07;
    }
  }

  /**
   * Estalo orgânico de brasa / lenha estalando na fogueira (espacializado em 3D).
   */
  public playFireCrackle(position: SoundPosition, intensity = 1, roasting = false) {
    const ctx = this.ensureContext(false);
    if (!ctx || this.muted || ctx.state !== 'running') return;
    if (this.distanceGain(position) < 0.03) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.05, ref: 3.6, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    const scale = Math.max(0.4, Math.min(1.4, intensity));

    const pops = Math.random() < 0.45 ? 2 : 1;
    for (let i = 0; i < pops; i += 1) {
      const at = now + i * (0.024 + Math.random() * 0.045);
      const snapFreq = 2200 + Math.random() * 4200;
      this.noiseBurst(ctx, chain, at, {
        type: 'bandpass',
        freq: snapFreq,
        freqEnd: snapFreq * 0.65,
        q: 2.0 + Math.random() * 2.0,
        gain: (0.34 + Math.random() * 0.28) * scale,
        attack: 0.001,
        duration: 0.011 + Math.random() * 0.016,
      });

      if (Math.random() < 0.6) {
        const pop = ctx.createOscillator();
        const popGain = ctx.createGain();
        pop.type = 'triangle';
        const pf = 340 + Math.random() * 520;
        pop.frequency.setValueAtTime(pf, at);
        pop.frequency.exponentialRampToValueAtTime(pf * 0.48, at + 0.024);
        popGain.gain.setValueAtTime(0.0001, at);
        popGain.gain.exponentialRampToValueAtTime(0.19 * scale, at + 0.002);
        popGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.028);
        pop.connect(popGain).connect(chain);
        pop.start(at);
        pop.stop(at + 0.032);
      }
    }

    if (roasting || Math.random() < 0.35) {
      const sAt = now + 0.012 + Math.random() * 0.03;
      this.noiseBurst(ctx, chain, sAt, {
        type: 'highpass',
        freq: roasting ? 3400 + Math.random() * 1400 : 4600 + Math.random() * 2000,
        q: 0.9,
        gain: (roasting ? 0.2 : 0.12) * scale,
        attack: 0.005,
        duration: roasting ? 0.08 + Math.random() * 0.09 : 0.04 + Math.random() * 0.045,
      });
    }
  }

  /** Chiado gostoso imediato ao colocar carne/peixe para assar no espeto da fogueira. */
  public playRoastSizzle(position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction('roastSizzle', 0.78, { position })) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 4.5, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 4600,
      freqEnd: 2800,
      q: 0.7,
      gain: 0.44,
      attack: 0.025,
      duration: 0.62,
    });
    for (let i = 0; i < 4; i += 1) {
      this.noiseBurst(ctx, chain, now + 0.06 + i * 0.09 + Math.random() * 0.04, {
        type: 'bandpass',
        freq: 3600 + Math.random() * 2600,
        q: 1.8,
        gain: 0.28,
        attack: 0.002,
        duration: 0.03,
      });
    }
  }

  /**
   * Golpe realista de picareta batendo na pedra / veio de minério.
   */
  public playMiningHit(position: SoundPosition, stage = 1, finalBreak = false) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (
      this.tryPlayCustomAction(finalBreak ? 'miningBreak' : 'miningHit', finalBreak ? 0.9 : 0.8, {
        position,
        rateMin: 0.92,
        rateMax: 1.08,
      })
    ) {
      return;
    }
    if (finalBreak && this.tryPlayCustomAction('miningHit', 0.85, { position, rateMin: 0.85, rateMax: 0.95 })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.18, ref: 6.5 });
    if (!chain) return;
    const now = ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;
    const stagePitch = 1 + Math.min(4, Math.max(0, stage - 1)) * 0.025;

    const steelModes = [
      { f: 1680, g: 0.22, d: 0.095 },
      { f: 2890, g: 0.19, d: 0.075 },
      { f: 4420, g: 0.13, d: 0.055 },
    ];
    for (const m of steelModes) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(m.f * jitter * stagePitch, now);
      osc.frequency.exponentialRampToValueAtTime(m.f * jitter * stagePitch * 0.95, now + m.d);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(m.g, now + 0.0012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + m.d);
      osc.connect(env).connect(chain);
      osc.start(now);
      osc.stop(now + m.d + 0.015);
    }

    const rockBody = ctx.createOscillator();
    const rockBodyGain = ctx.createGain();
    rockBody.type = 'triangle';
    rockBody.frequency.setValueAtTime(175 * jitter, now);
    rockBody.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    rockBodyGain.gain.setValueAtTime(0.0001, now);
    rockBodyGain.gain.exponentialRampToValueAtTime(finalBreak ? 0.65 : 0.54, now + 0.002);
    rockBodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    rockBody.connect(rockBodyGain).connect(chain);
    rockBody.start(now);
    rockBody.stop(now + 0.14);

    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 1180 * jitter,
      freqEnd: 400,
      q: 0.75,
      gain: finalBreak ? 0.8 : 0.66,
      attack: 0.001,
      duration: 0.1,
    });
    this.noiseBurst(ctx, chain, now + 0.005, {
      type: 'bandpass',
      freq: 3000 * jitter,
      freqEnd: 1350,
      q: 1.1,
      gain: 0.44,
      attack: 0.001,
      duration: 0.055,
    });

    const chipCount = finalBreak ? 11 : 5 + Math.floor(Math.random() * 3);
    for (let i = 0; i < chipCount; i += 1) {
      const at = now + 0.045 + i * (finalBreak ? 0.038 : 0.035) + Math.random() * 0.035;
      const chipGain = (finalBreak ? 0.34 : 0.24) * (1 - i / (chipCount + 2));
      this.noiseBurst(ctx, chain, at, {
        type: 'bandpass',
        freq: 1600 + Math.random() * 3200,
        q: 1.6,
        gain: chipGain,
        attack: 0.001,
        duration: 0.022 + Math.random() * 0.024,
      });
    }

    if (finalBreak) {
      const crumbleAt = now + 0.025;
      const rumble = ctx.createOscillator();
      const rumbleGain = ctx.createGain();
      rumble.type = 'sine';
      rumble.frequency.setValueAtTime(108, crumbleAt);
      rumble.frequency.exponentialRampToValueAtTime(32, crumbleAt + 0.5);
      rumbleGain.gain.setValueAtTime(0.0001, crumbleAt);
      rumbleGain.gain.exponentialRampToValueAtTime(0.58, crumbleAt + 0.015);
      rumbleGain.gain.exponentialRampToValueAtTime(0.0001, crumbleAt + 0.54);
      rumble.connect(rumbleGain).connect(chain);
      rumble.start(crumbleAt);
      rumble.stop(crumbleAt + 0.56);

      this.noiseBurst(ctx, chain, crumbleAt, {
        type: 'lowpass',
        freq: 1150,
        freqEnd: 200,
        q: 0.65,
        gain: 0.7,
        attack: 0.008,
        duration: 0.58,
      });
    }
  }

  /** Splash bem nítido na água (boia caindo, peixe fugindo, fisgada, peixe puxado ou pulo na água). */
  public playWaterSplash(position: SoundPosition, size: 'small' | 'medium' | 'large' = 'medium') {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.distanceGain(position) < 0.025) return;
    const customGain = size === 'small' ? 0.68 : size === 'large' ? 0.95 : 0.85;
    if (this.tryPlayCustomAction('waterSplash', customGain, { position, rateMin: size === 'small' ? 1.06 : 0.9, rateMax: size === 'small' ? 1.2 : 1.06 })) {
      return;
    }
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.1, ref: 7.5 });
    if (!chain) return;
    const now = ctx.currentTime;
    const mul = size === 'small' ? 0.82 : size === 'large' ? 1.4 : 1.12;

    // 1. Plop líquido encorpado (bolha característica da boia ou peixe na água!)
    const plop = ctx.createOscillator();
    const plopGain = ctx.createGain();
    plop.type = 'sine';
    const f0 = (size === 'small' ? 300 : 205) * (0.92 + Math.random() * 0.16);
    plop.frequency.setValueAtTime(f0, now);
    plop.frequency.exponentialRampToValueAtTime(f0 * 2.8, now + 0.095);
    plopGain.gain.setValueAtTime(0.0001, now);
    plopGain.gain.exponentialRampToValueAtTime(0.36 * mul, now + 0.007);
    plopGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    plop.connect(plopGain).connect(chain);
    plop.start(now);
    plop.stop(now + 0.14);

    // 2. Respingos borbulhantes ricos (sprayBuffer no mesmo patamar da magia de água)
    const spray = ctx.createBufferSource();
    spray.buffer = this.getSprayBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.4);
    filter.Q.value = 0.6;
    const env = ctx.createGain();
    const dur = size === 'small' ? 0.3 : size === 'large' ? 0.56 : 0.44;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(1.15 * mul, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    spray.connect(filter).connect(env).connect(chain);
    spray.start(now, Math.random() * 0.45);
    spray.stop(now + dur + 0.02);

    // 3. Gotas voltando na superfície da água
    this.noiseBurst(ctx, chain, now + 0.018, {
      type: 'bandpass',
      freq: 2100,
      freqEnd: 780,
      q: 0.75,
      gain: 0.55 * mul,
      attack: 0.008,
      duration: dur * 0.9,
    });
  }

  /** Fisgada na boia de pesca: dois "bloop-plop!" rápidos na água avisando para puxar! */
  public playFishingBite(position: SoundPosition) {
    this.playWaterSplash(position, 'small');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.playWaterSplash(position, 'small');
      }, 170);
    }
  }

  /** Molinete recolhendo a linha + splash grande do peixe saindo da água. */
  public playFishingReel(position: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    this.playWaterSplash(position, 'medium');
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08, ref: 6.5 });
    if (!chain) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 6; i += 1) {
      this.noiseBurst(ctx, chain, now + 0.04 + i * 0.055, {
        type: 'bandpass',
        freq: 3400 + i * 160,
        q: 2.2,
        gain: 0.24,
        attack: 0.001,
        duration: 0.018,
      });
    }
  }

  /** Ondinha suave batendo na margem ou píer (usado pelo ambiente espacial). */
  public playWaterLap(position: SoundPosition, intensity = 0.6) {
    const ctx = this.ensureContext(false);
    if (!ctx || this.muted || ctx.state !== 'running') return;
    if (this.distanceGain(position) < 0.03) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 4.5, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    const g = 0.19 * Math.max(0.25, Math.min(1, intensity));
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 420 + Math.random() * 240,
      freqEnd: 880,
      q: 0.9,
      gain: g,
      attack: 0.16,
      duration: 0.6 + Math.random() * 0.28,
    });
  }

  /** Gota pontual de chuva em telhado/folha/poça (ambiente de tempestade). */
  public playRainDrop(position: SoundPosition) {
    const ctx = this.ensureContext(false);
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.04, ref: 4.0, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    const f = 900 + Math.random() * 1400;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 1.6, now + 0.028);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.11, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.034);
    osc.connect(env).connect(chain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  /** Bolha viscosa de lava estourando (ambiente vulcânico). */
  public playLavaBubble(position: SoundPosition) {
    const ctx = this.ensureContext(false);
    if (!ctx || this.muted || ctx.state !== 'running') return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.15, ref: 6.0, bus: 'ambient' });
    if (!chain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    const f = 68 + Math.random() * 48;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 2.4, now + 0.14);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(0.28, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(env).connect(chain);
    osc.start(now);
    osc.stop(now + 0.2);
    this.noiseBurst(ctx, chain, now + 0.11, {
      type: 'lowpass',
      freq: 650,
      freqEnd: 180,
      gain: 0.24,
      attack: 0.006,
      duration: 0.16,
    });
  }

  /** Arremesso da vara de pesca (chicotada firme no ar + cliques do molinete). */
  public playFishingCast(position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.08, ref: 5.5 });
    if (!chain) return;
    const now = ctx.currentTime;
    this.noiseBurst(ctx, chain, now, {
      type: 'bandpass',
      freq: 620,
      freqEnd: 2700,
      q: 0.9,
      gain: 0.56,
      attack: 0.045,
      duration: 0.29,
    });
    for (let i = 0; i < 4; i += 1) {
      this.noiseBurst(ctx, chain, now + 0.14 + i * 0.036, {
        type: 'highpass',
        freq: 3000,
        gain: 0.2,
        attack: 0.001,
        duration: 0.016,
      });
    }
  }

  /** Farfalhar de folhas ao colher frutas silvestres. */
  public playForageRustle(position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction('forageRustle', 0.78, { position })) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.06, ref: 5.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i += 1) {
      this.noiseBurst(ctx, chain, now + i * 0.095, {
        type: 'bandpass',
        freq: 2200 + Math.random() * 1400,
        q: 0.75,
        gain: 0.44 - i * 0.07,
        attack: 0.015,
        duration: 0.15,
      });
    }
  }

  /** Martelo batendo na bigorna da forja + breve vapor de têmpera. */
  public playAnvilForge(position?: SoundPosition) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction('anvilForge', 0.85, { position })) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.22, ref: 6.0 });
    if (!chain) return;
    const now = ctx.currentTime;
    const hits = [0, 0.24];
    const modes = [
      { f: 790, g: 0.3, d: 0.52 },
      { f: 1510, g: 0.24, d: 0.4 },
      { f: 2520, g: 0.16, d: 0.28 },
      { f: 3980, g: 0.1, d: 0.18 },
    ];
    for (const offset of hits) {
      const at = now + offset;
      const j = 0.97 + Math.random() * 0.06;
      for (const m of modes) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(m.f * j, at);
        env.gain.setValueAtTime(0.0001, at);
        env.gain.exponentialRampToValueAtTime(m.g, at + 0.002);
        env.gain.exponentialRampToValueAtTime(0.0001, at + m.d);
        osc.connect(env).connect(chain);
        osc.start(at);
        osc.stop(at + m.d + 0.02);
      }
      this.noiseBurst(ctx, chain, at, {
        type: 'highpass',
        freq: 2400,
        gain: 0.3,
        attack: 0.001,
        duration: 0.03,
      });
    }
    this.noiseBurst(ctx, chain, now + 0.46, {
      type: 'bandpass',
      freq: 3400,
      freqEnd: 1600,
      q: 0.7,
      gain: 0.28,
      attack: 0.03,
      duration: 0.36,
    });
  }

  /** Tilintar suave de moedas de ouro (compra, venda e recompensa). */
  public playCoinChime() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    if (this.tryPlayCustomAction('coins', 0.72)) return;
    const now = ctx.currentTime;
    const freqs = [3680, 4420, 5260];
    freqs.forEach((f, idx) => {
      const at = now + idx * 0.048;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * (0.98 + Math.random() * 0.04), at);
      env.gain.setValueAtTime(0.0001, at);
      env.gain.exponentialRampToValueAtTime(0.14, at + 0.002);
      env.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      osc.connect(env).connect(this.out(ctx));
      osc.start(at);
      osc.stop(at + 0.18);
    });
  }
}

export const audioSynth = new AudioSynth();
