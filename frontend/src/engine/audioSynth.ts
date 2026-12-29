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
const MASTER_VOLUME = 0.5;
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

class AudioSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverbInput: GainNode | null = null;
  private sprayBuffer: AudioBuffer | null = null;
  private noiseBuffer: AudioBuffer | null = null;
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
  public muted = false;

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

    const master = ctx.createGain();
    master.gain.value = MASTER_VOLUME;
    master.connect(compressor);
    this.master = master;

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

  private out(ctx: AudioContext): AudioNode {
    return this.master || ctx.destination;
  }

  // ===========================================================================
  // Ouvinte (onde estão os "ouvidos" do jogador) e espacialização
  // ===========================================================================

  /**
   * Atualizado a cada quadro pelo tabuleiro: no modo Game os ouvidos ficam no
   * personagem; no Tabuleiro, no ponto para onde a câmera olha.
   */
  public setListener(x: number, y: number, z: number, forwardX: number, forwardZ: number) {
    const len = Math.hypot(forwardX, forwardZ) || 1;
    this.listener = { x, y, z, fx: forwardX / len, fz: forwardZ / len, known: true };
    this.applyListener();
  }

  private applyListener() {
    const ctx = this.ctx;
    if (!ctx || !this.listener.known) return;
    const l = ctx.listener;
    const { x, y, z, fx, fz } = this.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(x, t, 0.03);
      l.positionY.setTargetAtTime(y, t, 0.03);
      l.positionZ.setTargetAtTime(z, t, 0.03);
      l.forwardX.setTargetAtTime(fx, t, 0.03);
      l.forwardY.setTargetAtTime(0, t, 0.03);
      l.forwardZ.setTargetAtTime(fz, t, 0.03);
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
    opts: { reverb?: number; ref?: number } = {}
  ): AudioNode | null {
    const input = ctx.createGain();
    const baseReverb = opts.reverb ?? 0.12;

    if (!pos || !this.listener.known) {
      input.connect(this.out(ctx));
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

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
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
    edge.connect(this.out(ctx));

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
    opts: { position?: SoundPosition; rate?: number; reverb?: number; offset?: number } = {}
  ) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const chain = this.createVoiceChain(ctx, opts.position, { reverb: opts.reverb });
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

  /** Peça pousando na mesa: "toc" de madeira/resina, posicional se der a posição. */
  public playBowRelease(position: SoundPosition, charge: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const chain = this.createVoiceChain(ctx, position, { reverb: 0.12 });
    if (!chain) return;
    const now = ctx.currentTime;
    const string = ctx.createOscillator(), volume = ctx.createGain();
    string.type = 'triangle';
    string.frequency.setValueAtTime(210 + charge * 140, now);
    string.frequency.exponentialRampToValueAtTime(84, now + 0.14);
    volume.gain.setValueAtTime(0.13, now);
    volume.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    string.connect(volume).connect(chain);
    string.start(now);
    string.stop(now + 0.18);
    this.noiseBurst(ctx, chain, now, { type: 'bandpass', freq: 3400, q: 1.3, gain: 0.1, attack: 0.003, duration: 0.12 });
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
      this.playBuffer(buf, VOICE_GAIN, { position: mouth, rate: 0.92 + Math.random() * 0.16, reverb: 0.16 });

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
}

export const audioSynth = new AudioSynth();
