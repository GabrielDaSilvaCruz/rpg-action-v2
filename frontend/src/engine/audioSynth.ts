type FootstepSize = 'small' | 'medium' | 'large';

const FOOTSTEP_URLS: Record<FootstepSize, string> = {
  small: '/sfx/footstep-small.mp3?v=2',
  medium: '/sfx/footstep-medium.mp3?v=2',
  large: '/sfx/footstep-large.mp3?v=3',
};

const FOOTSTEP_GAIN: Record<FootstepSize, number> = {
  small: 0.22,
  medium: 0.28,
  large: 0.36,
};

const FOOTSTEP_MIN_INTERVAL_MS: Record<FootstepSize, number> = {
  small: 180,
  medium: 260,
  large: 420,
};

const DOOR_OPEN_URL = '/sfx/door-open.mp3?v=1';

/** Vozes CC0 dos NPCs (ver public/sfx/voices/CREDITOS.md). */
export type NpcVoiceKind = 'goblin' | 'undead' | 'monster' | 'human';
const VOICE_COUNTS: Record<NpcVoiceKind, number> = { goblin: 15, undead: 24, monster: 18, human: 6 };
const VOICE_GAIN = 0.55;

// Volume baixo: o arquivo ja foi reduzido em 6 dB e aqui reduz mais.
const DOOR_GAIN = 0.4;

class AudioSynth {
  private ctx: AudioContext | null = null;
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceLoading = new Map<string, Promise<AudioBuffer | null>>();
  private lastVoiceIndex: Partial<Record<NpcVoiceKind, number>> = {};
  private doorBuffer: AudioBuffer | null = null;
  private doorLoading: Promise<AudioBuffer | null> | null = null;
  private footstepBuffers: Partial<Record<FootstepSize, AudioBuffer>> = {};
  private footstepLoading: Partial<Record<FootstepSize, Promise<AudioBuffer | null>>> = {};
  private lastFootstepTime = 0;
  public muted = false;

  private loadFootstepBuffer(size: FootstepSize): Promise<AudioBuffer | null> {
    if (this.footstepBuffers[size]) {
      return Promise.resolve(this.footstepBuffers[size]!);
    }
    if (this.footstepLoading[size]) {
      return this.footstepLoading[size]!;
    }
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);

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
   * Reproduz 1 passo real conforme a escala efetiva do personagem (footprint * scaleMultiplier):
   * pequeno (< 0.85), médio (0.85..1.65) ou grande (> 1.65).
   */
  public playFootstep(footprint = 1, scaleMultiplier = 1) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;

    const effectiveSize = Math.max(0.25, (footprint || 1) * (scaleMultiplier || 1));
    const size: FootstepSize =
      effectiveSize < 0.85 ? 'small' : effectiveSize <= 1.65 ? 'medium' : 'large';

    const nowMs = performance.now();
    if (nowMs - this.lastFootstepTime < FOOTSTEP_MIN_INTERVAL_MS[size]) return;
    this.lastFootstepTime = nowMs;

    const playBuf = (buf: AudioBuffer) => {
      if (this.muted) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      // Leve variação orgânica de pitch para passos repetidos soarem naturais
      source.playbackRate.value = 0.94 + Math.random() * 0.12;
      gain.gain.value = FOOTSTEP_GAIN[size];
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(ctx.currentTime);
    };

    const cached = this.footstepBuffers[size];
    if (cached) {
      playBuf(cached);
    } else {
      // Pré-carrega os 3 tamanhos na primeira interação para zero latência nos próximos passos
      (['small', 'medium', 'large'] as FootstepSize[]).forEach((s) => {
        void this.loadFootstepBuffer(s);
      });
      void this.loadFootstepBuffer(size).then((buf) => {
        if (buf) playBuf(buf);
        else this.playMiniDrop();
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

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
    gain.connect(ctx.destination);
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
    gain.connect(ctx.destination);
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
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playMiniDrop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playDiceRoll() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bounces = [0, 0.07, 0.15, 0.25];
    bounces.forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const base = 320 - idx * 45;
      osc.frequency.setValueAtTime(base, now + offset);
      osc.frequency.exponentialRampToValueAtTime(110, now + offset + 0.04);
      gain.gain.setValueAtTime(0.06 / (idx + 1), now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.05);
    });
  }

  public playPortalTeleport() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    const freqs = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.045);
      osc.frequency.exponentialRampToValueAtTime(f * 1.35, now + idx * 0.045 + 0.22);
      gain.gain.setValueAtTime(0.07, now + idx * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.3);
    });
  }

  /**
   * Gemido/risada/grunhido de um NPC da IA, sorteado da pasta do tipo dele
   * (sem repetir o ultimo) e com leve variacao de tom.
   */
  public playNpcVoice(kind: NpcVoiceKind) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const count = VOICE_COUNTS[kind];
    if (!count) return;
    let index = 1 + Math.floor(Math.random() * count);
    if (count > 1 && index === this.lastVoiceIndex[kind]) index = (index % count) + 1;
    this.lastVoiceIndex[kind] = index;
    const url = `/sfx/voices/${kind}/${index}.mp3`;

    const play = (buf: AudioBuffer) => {
      if (this.muted) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      source.playbackRate.value = 0.92 + Math.random() * 0.16;
      gain.gain.value = VOICE_GAIN;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(ctx.currentTime);
    };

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

    const play = (buf: AudioBuffer) => {
      if (this.muted) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      gain.gain.value = DOOR_GAIN;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(ctx.currentTime);
    };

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

  /** Som de disparo + explosão ao atacar um inimigo */
  public playAttackExplosion() {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;

    // 1. Disparo rápido até o alvo (whoosh/energia)
    const whoosh = ctx.createOscillator();
    const whooshGain = ctx.createGain();
    whoosh.type = 'sawtooth';
    whoosh.frequency.setValueAtTime(520, now);
    whoosh.frequency.exponentialRampToValueAtTime(140, now + 0.14);
    whooshGain.gain.setValueAtTime(0.08, now);
    whooshGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    whoosh.connect(whooshGain);
    whooshGain.connect(ctx.destination);
    whoosh.start(now);
    whoosh.stop(now + 0.16);

    // 2. Impacto grave (sub-bass boom da explosão)
    const boomTime = now + 0.11;
    const boom = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(135, boomTime);
    boom.frequency.exponentialRampToValueAtTime(28, boomTime + 0.55);
    boomGain.gain.setValueAtTime(0.45, boomTime);
    boomGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 0.62);
    boom.connect(boomGain);
    boomGain.connect(ctx.destination);
    boom.start(boomTime);
    boom.stop(boomTime + 0.65);

    // 3. Ruído filtrado de explosão
    const bufferSize = Math.floor(ctx.sampleRate * 0.65);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.4);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, boomTime);
    filter.frequency.exponentialRampToValueAtTime(180, boomTime + 0.6);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.38, boomTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, boomTime + 0.65);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(boomTime);
    noise.stop(boomTime + 0.66);
  }
}

export const audioSynth = new AudioSynth();
