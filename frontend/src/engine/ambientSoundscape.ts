import type { SceneEnvironment } from '../types/vtt';
import { audioSynth, type BirdSpecies, type SfxManifest, type SoundPosition } from './audioSynth';

export interface AmbientFireSource {
  x: number;
  y: number;
  z: number;
  /** Intensidade relativa do fogo (1 = fogueira/lareira, 0.55 = tocha). */
  strength: number;
  /** Verdadeiro quando há carne ou peixe assando no espeto desta fogueira. */
  roasting?: boolean;
}

export interface AmbientWorldSnapshot {
  environment: SceneEnvironment;
  active: boolean;
  listener: SoundPosition;
  /** Posição do fogo ativo mais próximo (fogueira, lareira, braseiro ou tocha) e intensidade. */
  nearestFire: AmbientFireSource | null;
  /** Distância até o fogo mais próximo (em casas). */
  nearestFireDist: number;
  /** Posição da célula de água mais próxima do ouvinte, se houver água por perto. */
  nearestWater: SoundPosition | null;
  /** Distância até a água mais próxima (em casas). */
  nearestWaterDist: number;
  /** Posições de aves vivas voando no cenário para espacializar o canto dos passarinhos. */
  birds: SoundPosition[];
  /** Se o cenário tem árvores/vegetação para reforçar vento nas folhas e vida silvestre. */
  hasFoliage: boolean;
}

export interface EnvironmentAudioProfile {
  windGain: number;
  windFreq: number;
  windQ: number;
  foliageGain: number;
  rainGain: number;
  lavaGain: number;
  birdsRate: number;
  cricketsRate: number;
  owlRate: number;
  indoor: boolean;
}

/**
 * Perfil acústico de cada bioma/ambiente do jogo.
 * Exportado para testes unitários e ajuste fino.
 */
export function getEnvironmentAudioProfile(env: SceneEnvironment): EnvironmentAudioProfile {
  switch (env) {
    case 'sunny':
      return {
        windGain: 0.052,
        windFreq: 380,
        windQ: 0.75,
        foliageGain: 0.024,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 1.0,
        cricketsRate: 0,
        owlRate: 0,
        indoor: false,
      };
    case 'sunset':
      return {
        windGain: 0.046,
        windFreq: 310,
        windQ: 0.7,
        foliageGain: 0.018,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0.55,
        cricketsRate: 0.45,
        owlRate: 0.15,
        indoor: false,
      };
    case 'starry':
      return {
        windGain: 0.038,
        windFreq: 240,
        windQ: 0.65,
        foliageGain: 0.012,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0,
        cricketsRate: 1.0,
        owlRate: 0.45,
        indoor: false,
      };
    case 'sinister':
      return {
        windGain: 0.062,
        windFreq: 185,
        windQ: 1.4,
        foliageGain: 0.015,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0,
        cricketsRate: 0.45,
        owlRate: 0.65,
        indoor: false,
      };
    case 'fog':
      return {
        windGain: 0.048,
        windFreq: 270,
        windQ: 0.8,
        foliageGain: 0.016,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0.35,
        cricketsRate: 0.2,
        owlRate: 0.25,
        indoor: false,
      };
    case 'snow':
      return {
        windGain: 0.072,
        windFreq: 560,
        windQ: 1.5,
        foliageGain: 0.01,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0.12,
        cricketsRate: 0,
        owlRate: 0.15,
        indoor: false,
      };
    case 'hurricane':
      return {
        windGain: 0.125,
        windFreq: 520,
        windQ: 1.35,
        foliageGain: 0.038,
        rainGain: 0.088,
        lavaGain: 0,
        birdsRate: 0,
        cricketsRate: 0,
        owlRate: 0,
        indoor: false,
      };
    case 'volcano':
      return {
        windGain: 0.05,
        windFreq: 220,
        windQ: 0.9,
        foliageGain: 0,
        rainGain: 0,
        lavaGain: 0.095,
        birdsRate: 0,
        cricketsRate: 0,
        owlRate: 0,
        indoor: false,
      };
    case 'interior-wood':
    case 'interior-mansion':
      return {
        windGain: 0.01,
        windFreq: 190,
        windQ: 0.6,
        foliageGain: 0,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0,
        cricketsRate: 0,
        owlRate: 0,
        indoor: true,
      };
    default:
      return {
        windGain: 0.045,
        windFreq: 320,
        windQ: 0.75,
        foliageGain: 0.015,
        rainGain: 0,
        lavaGain: 0,
        birdsRate: 0.6,
        cricketsRate: 0,
        owlRate: 0,
        indoor: false,
      };
  }
}

/** Calcula fator de proximidade (0..1) suave para fontes contínuas como fogo e água. */
export function proximityFactor(distance: number, fullDist: number, maxDist: number): number {
  if (!Number.isFinite(distance) || distance >= maxDist) return 0;
  if (distance <= fullDist) return 1;
  const t = 1 - (distance - fullDist) / Math.max(0.001, maxDist - fullDist);
  return t * t;
}

const DAY_BIRD_SPECIES: BirdSpecies[] = ['sabia', 'chirp', 'trill', 'sabia', 'chirp', 'dove'];

class AmbientSoundscape {
  private initialized = false;
  private running = false;
  private paused = false;
  private bus: GainNode | null = null;

  // Camada 1: Vento + folhas + chuva + vulcão + coro noturno suave de grilos
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private foliageGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private lavaGain: GainNode | null = null;
  private cricketsBedGain: GainNode | null = null;

  // Camada 2: Água / rio / mar espacializada no ponto de água mais próximo
  private waterPanner: PannerNode | null = null;
  private waterGain: GainNode | null = null;

  // Camada 3: Fogo / brasa contínua espacializada na fogueira/lareira mais próxima
  private firePanner: PannerNode | null = null;
  private fireGain: GainNode | null = null;
  private fireSizzleGain: GainNode | null = null;

  // Timers orgânicos (em ms de performance.now())
  private nextBirdAt = 0;
  private nextCricketAt = 0;
  private nextOwlAt = 0;
  private nextCrackleAt = 0;
  private nextWaterLapAt = 0;
  private nextRainDropAt = 0;
  private nextLavaBubbleAt = 0;
  private lastSpeciesIdx = -1;

  // Camadas opcionais de gravações reais (MP3/OGG/WAV de `/sfx/ambient/` via manifest.json)
  private customLoops = new Map<
    'forestDay' | 'nightCrickets' | 'rainStorm' | 'riverWater' | 'campfireLoop',
    { gain: GainNode; url: string }
  >();
  private customLoopsLoading = new Set<string>();

  private sources: AudioBufferSourceNode[] = [];
  private lfos: OscillatorNode[] = [];
  private lastBusTarget = -1;
  private smoothedWaterPos: SoundPosition | null = null;
  private smoothedFirePos: SoundPosition | null = null;

  constructor() {
    audioSynth.onMuteChange((muted) => {
      this.syncMasterGain(muted || this.paused);
    });
    audioSynth.onManifestLoaded((manifest) => {
      if (this.initialized) this.attachCustomAmbientSamples(manifest);
    });
  }

  private attachCustomAmbientSamples(manifest: SfxManifest) {
    const ctx = audioSynth.getContext(false);
    if (!ctx || !this.bus) return;
    const slots: Array<{
      key: 'forestDay' | 'nightCrickets' | 'rainStorm' | 'riverWater' | 'campfireLoop';
      url: string | null;
      dest: AudioNode | null;
    }> = [
      { key: 'forestDay', url: manifest.ambient.forestDay, dest: this.bus },
      { key: 'nightCrickets', url: manifest.ambient.nightCrickets, dest: this.bus },
      { key: 'rainStorm', url: manifest.ambient.rainStorm, dest: this.bus },
      { key: 'riverWater', url: manifest.ambient.riverWater, dest: this.waterPanner },
      { key: 'campfireLoop', url: manifest.ambient.campfireLoop, dest: this.firePanner },
    ];
    for (const s of slots) {
      if (!s.url || !s.dest) continue;
      if (this.customLoops.has(s.key) || this.customLoopsLoading.has(s.key)) continue;
      this.customLoopsLoading.add(s.key);
      const url = s.url;
      const dest = s.dest;
      void audioSynth
        .loadAudioSample(url)
        .then((buf) => {
          if (!buf || !this.initialized || this.customLoops.has(s.key)) return;
          const liveCtx = audioSynth.getContext(false);
          if (!liveCtx) return;
          const src = liveCtx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const gain = liveCtx.createGain();
          gain.gain.value = 0.0001;
          src.connect(gain).connect(dest);
          src.start(liveCtx.currentTime, Math.random() * Math.max(0.05, buf.duration * 0.4));
          this.sources.push(src);
          this.customLoops.set(s.key, { gain, url });
        })
        .finally(() => this.customLoopsLoading.delete(s.key));
    }
    // Pré-carrega também gravações de pássaros e ações mais comuns
    for (const bUrl of manifest.ambient.birds) {
      void audioSynth.loadAudioSample(bUrl);
    }
    for (const actionList of Object.values(manifest.actions)) {
      for (const aUrl of actionList) {
        void audioSynth.loadAudioSample(aUrl);
      }
    }
  }

  private syncMasterGain(silent: boolean) {
    const ctx = audioSynth.getContext(false);
    if (!ctx || !this.bus) return;
    const target = silent ? 0.0001 : 0.88;
    // Evita chamar cancelScheduledValues repetidamente a cada tick (o que resetava
    // o ganho para 0.0001 e causava cortes/estalos durante o movimento!).
    if (Math.abs(target - this.lastBusTarget) < 0.0005) return;
    this.lastBusTarget = target;
    this.bus.gain.setTargetAtTime(target, ctx.currentTime, 0.22);
  }

  /** Cria o grafo de áudio contínuo uma única vez quando o AudioContext já está ativo. */
  private ensureGraph(): boolean {
    if (this.initialized) return true;
    const ctx = audioSynth.getContext(false);
    if (!ctx || ctx.state !== 'running') return false;
    const dest = audioSynth.getAmbientOutput();
    if (!dest) return false;

    const pink = audioSynth.getPinkNoiseBuffer(ctx);
    const brown = audioSynth.getBrownNoiseBuffer(ctx);
    const fireCrackle = audioSynth.getFireCrackleBuffer(ctx);
    const creekWater = audioSynth.getCreekWaterBuffer(ctx);
    const nightCrickets = audioSynth.getNightCricketsBuffer(ctx);

    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    bus.connect(dest);
    this.bus = bus;

    const spawnLoop = (buf: AudioBuffer, offset = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.start(ctx.currentTime, offset % Math.max(0.1, buf.duration - 0.1));
      this.sources.push(src);
      return src;
    };

    const spawnLfo = (freq: number, depth: number, target: AudioParam) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.value = depth;
      osc.connect(gain);
      gain.connect(target);
      osc.start();
      this.lfos.push(osc);
    };

    // 1A. Vento principal (ruído rosa + bandpass modulado por rajadas lentas)
    const windSrc = spawnLoop(pink, 0.2);
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.75;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter).connect(windGain).connect(bus);
    spawnLfo(0.11, 95, windFilter.frequency);
    spawnLfo(0.067, 55, windFilter.frequency);
    this.windFilter = windFilter;
    this.windGain = windGain;

    // 1B. Sussurro suave de folhas / copa das árvores
    const foliageSrc = spawnLoop(pink, 1.4);
    const foliageFilter = ctx.createBiquadFilter();
    foliageFilter.type = 'bandpass';
    foliageFilter.frequency.value = 2600;
    foliageFilter.Q.value = 0.9;
    const foliageGain = ctx.createGain();
    foliageGain.gain.value = 0.0001;
    foliageSrc.connect(foliageFilter).connect(foliageGain).connect(bus);
    spawnLfo(0.19, 550, foliageFilter.frequency);
    this.foliageGain = foliageGain;

    // 1C. Chuva contínua (para ambiente hurricane)
    const rainSrc = spawnLoop(pink, 2.1);
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = 'highpass';
    rainHp.frequency.value = 1150;
    const rainLp = ctx.createBiquadFilter();
    rainLp.type = 'lowpass';
    rainLp.frequency.value = 5400;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;
    rainSrc.connect(rainHp).connect(rainLp).connect(rainGain).connect(bus);
    this.rainGain = rainGain;

    // 1D. Rumor geotérmico / lava (para ambiente volcano)
    const lavaSrc = spawnLoop(brown, 0.7);
    const lavaLp = ctx.createBiquadFilter();
    lavaLp.type = 'lowpass';
    lavaLp.frequency.value = 125;
    const lavaGain = ctx.createGain();
    lavaGain.gain.value = 0.0001;
    lavaSrc.connect(lavaLp).connect(lavaGain).connect(bus);
    spawnLfo(0.14, 30, lavaLp.frequency);
    this.lavaGain = lavaGain;

    // 1E. Coro contínuo bem baixinho de grilos à noite (estéreo suave)
    const cricketsSrc = spawnLoop(nightCrickets, 0.3);
    const cricketsHp = ctx.createBiquadFilter();
    cricketsHp.type = 'highpass';
    cricketsHp.frequency.value = 3100;
    const cricketsLp = ctx.createBiquadFilter();
    cricketsLp.type = 'lowpass';
    cricketsLp.frequency.value = 5000;
    const cricketsBedGain = ctx.createGain();
    cricketsBedGain.gain.value = 0.0001;
    cricketsSrc.connect(cricketsHp).connect(cricketsLp).connect(cricketsBedGain).connect(bus);
    this.cricketsBedGain = cricketsBedGain;

    // 2. Água espacial (ondas suaves + riacho) — 'equalpower' evita chiado/zipper ao correr
    const waterPanner = ctx.createPanner();
    waterPanner.panningModel = 'equalpower';
    waterPanner.distanceModel = 'inverse';
    waterPanner.refDistance = 4.2;
    waterPanner.rolloffFactor = 1.0;
    waterPanner.maxDistance = 20;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.0001;

    const waterBodySrc = spawnLoop(pink, 0.5);
    const waterBodyFilter = ctx.createBiquadFilter();
    waterBodyFilter.type = 'bandpass';
    waterBodyFilter.frequency.value = 480;
    waterBodyFilter.Q.value = 0.75;
    spawnLfo(0.22, 160, waterBodyFilter.frequency);
    waterBodySrc.connect(waterBodyFilter).connect(waterGain);

    const waterShimmerSrc = spawnLoop(pink, 2.4);
    const waterShimmerFilter = ctx.createBiquadFilter();
    waterShimmerFilter.type = 'bandpass';
    waterShimmerFilter.frequency.value = 1950;
    waterShimmerFilter.Q.value = 1.15;
    const waterShimmerTrim = ctx.createGain();
    waterShimmerTrim.gain.value = 0.24;
    spawnLfo(0.31, 420, waterShimmerFilter.frequency);
    waterShimmerSrc.connect(waterShimmerFilter).connect(waterShimmerTrim).connect(waterGain);

    // Riacho / micro-bolhas orgânicas pré-renderizadas na água
    const creekSrc = spawnLoop(creekWater, 0.8);
    const creekLp = ctx.createBiquadFilter();
    creekLp.type = 'lowpass';
    creekLp.frequency.value = 2800;
    const creekTrim = ctx.createGain();
    creekTrim.gain.value = 0.42;
    creekSrc.connect(creekLp).connect(creekTrim).connect(waterGain);

    waterGain.connect(waterPanner).connect(bus);
    this.waterPanner = waterPanner;
    this.waterGain = waterGain;

    // 3. Fogueira / Lareira / Brasa espacializada em 3D ('equalpower' liso ao movimentar)
    const firePanner = ctx.createPanner();
    firePanner.panningModel = 'equalpower';
    firePanner.distanceModel = 'inverse';
    firePanner.refDistance = 3.4;
    firePanner.rolloffFactor = 1.05;
    firePanner.maxDistance = 18;
    const fireGain = ctx.createGain();
    fireGain.gain.value = 0.0001;

    // Corpo grave aconchegante das chamas
    const fireLowSrc = spawnLoop(brown, 1.1);
    const fireLowLp = ctx.createBiquadFilter();
    fireLowLp.type = 'lowpass';
    fireLowLp.frequency.value = 240;
    const fireLowTrim = ctx.createGain();
    fireLowTrim.gain.value = 0.9;
    spawnLfo(1.85, 55, fireLowLp.frequency);
    fireLowSrc.connect(fireLowLp).connect(fireLowTrim).connect(fireGain);

    // Sopro médio do fogo tremeluzindo
    const fireMidSrc = spawnLoop(pink, 1.9);
    const fireMidBp = ctx.createBiquadFilter();
    fireMidBp.type = 'bandpass';
    fireMidBp.frequency.value = 520;
    fireMidBp.Q.value = 0.85;
    const fireMidTrim = ctx.createGain();
    fireMidTrim.gain.value = 0.3;
    spawnLfo(3.7, 145, fireMidBp.frequency);
    fireMidSrc.connect(fireMidBp).connect(fireMidTrim).connect(fireGain);

    // Campo contínuo de micro-estalos de brasa e madeira seca queimando
    const fireCrackleSrc = spawnLoop(fireCrackle, 0.4);
    const fireCrackleHp = ctx.createBiquadFilter();
    fireCrackleHp.type = 'highpass';
    fireCrackleHp.frequency.value = 340;
    const fireCrackleTrim = ctx.createGain();
    fireCrackleTrim.gain.value = 0.62;
    fireCrackleSrc.connect(fireCrackleHp).connect(fireCrackleTrim).connect(fireGain);

    // Chiado sutil de carne/peixe assando no espeto (só sobe quando roasting === true)
    const sizzleSrc = spawnLoop(pink, 0.3);
    const sizzleHp = ctx.createBiquadFilter();
    sizzleHp.type = 'highpass';
    sizzleHp.frequency.value = 3400;
    const sizzleLp = ctx.createBiquadFilter();
    sizzleLp.type = 'lowpass';
    sizzleLp.frequency.value = 7400;
    const fireSizzleGain = ctx.createGain();
    fireSizzleGain.gain.value = 0.0001;
    spawnLfo(5.2, 650, sizzleLp.frequency);
    sizzleSrc.connect(sizzleHp).connect(sizzleLp).connect(fireSizzleGain).connect(firePanner);

    fireGain.connect(firePanner).connect(bus);
    this.firePanner = firePanner;
    this.fireGain = fireGain;
    this.fireSizzleGain = fireSizzleGain;

    const nowMs = performance.now();
    this.nextBirdAt = nowMs + 1400 + Math.random() * 2000;
    this.nextCricketAt = nowMs + 1200 + Math.random() * 1800;
    this.nextOwlAt = nowMs + 9000 + Math.random() * 9000;
    this.nextCrackleAt = nowMs + 350;
    this.nextWaterLapAt = nowMs + 1200;
    this.nextRainDropAt = nowMs + 250;
    this.nextLavaBubbleAt = nowMs + 1800;

    this.initialized = true;
    this.running = true;
    this.syncMasterGain(audioSynth.muted || this.paused);
    void audioSynth.loadSfxManifest().then((m) => this.attachCustomAmbientSamples(m));
    return true;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    this.syncMasterGain(audioSynth.muted || this.paused);
  }

  private setPannerPos(
    panner: PannerNode | null,
    pos: SoundPosition,
    now: number,
    prev: SoundPosition | null
  ): SoundPosition {
    const y = pos.y ?? 0.6;
    if (!Number.isFinite(pos.x) || !Number.isFinite(y) || !Number.isFinite(pos.z)) {
      return prev ?? { x: 0, y: 0.6, z: 0 };
    }
    const next: SoundPosition = prev
      ? {
          x: prev.x + (pos.x - prev.x) * 0.26,
          y: (prev.y ?? y) + (y - (prev.y ?? y)) * 0.26,
          z: prev.z + (pos.z - prev.z) * 0.26,
        }
      : { x: pos.x, y, z: pos.z };
    if (!panner) return next;
    if (prev) {
      const dSq =
        (next.x - prev.x) * (next.x - prev.x) +
        (next.z - prev.z) * (next.z - prev.z);
      if (dSq < 0.02) return prev;
    }
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(next.x, now, 0.42);
      panner.positionY.setTargetAtTime(next.y ?? y, now, 0.42);
      panner.positionZ.setTargetAtTime(next.z, now, 0.42);
    } else {
      (panner as unknown as { setPosition: (a: number, b: number, c: number) => void }).setPosition(
        next.x,
        next.y ?? y,
        next.z
      );
    }
    return next;
  }

  /**
   * Chamado em baixa frequência (~3 Hz) pelo TabletopViewport para ajustar
   * camas contínuas e disparar eventos orgânicos (passarinhos, estalos de brasa, grilos, água).
   */
  public update(snapshot: AmbientWorldSnapshot) {
    if (typeof window === 'undefined') return;
    if (!snapshot.active || audioSynth.muted || this.paused) {
      if (this.initialized) this.syncMasterGain(true);
      return;
    }
    if (!this.ensureGraph()) return;
    const ctx = audioSynth.getContext(false);
    if (!ctx || ctx.state !== 'running') return;

    this.syncMasterGain(false);
    const now = ctx.currentTime;
    const nowMs = performance.now();
    const profile = getEnvironmentAudioProfile(snapshot.environment);

    // 1. Ajusta camas contínuas (usa MP3 real de `/sfx/ambient/` quando existir,
    // reduzindo suavemente o fallback sintetizado daquela camada)
    const customForest = this.customLoops.get('forestDay');
    const customNight = this.customLoops.get('nightCrickets');
    const customRain = this.customLoops.get('rainStorm');
    const customRiver = this.customLoops.get('riverWater');
    const customFire = this.customLoops.get('campfireLoop');

    const useForestMp3 = Boolean(customForest && profile.birdsRate > 0 && !profile.indoor);
    const useNightMp3 = Boolean(customNight && profile.cricketsRate > 0 && !profile.indoor);
    const useRainMp3 = Boolean(customRain && profile.rainGain > 0);

    customForest?.gain.gain.setTargetAtTime(useForestMp3 ? 0.36 * profile.birdsRate : 0.0001, now, 0.7);
    // Grilos noturnos sempre bem baixinhos e aconchegantes (tanto MP3 real quanto coro embutido)
    customNight?.gain.gain.setTargetAtTime(useNightMp3 ? 0.15 * profile.cricketsRate : 0.0001, now, 0.7);
    customRain?.gain.gain.setTargetAtTime(useRainMp3 ? 0.42 : 0.0001, now, 0.6);

    const windScale = useForestMp3 || useNightMp3 || useRainMp3 ? 0.28 : 1;
    this.windFilter?.frequency.setTargetAtTime(profile.windFreq, now, 0.6);
    if (this.windFilter) this.windFilter.Q.setTargetAtTime(profile.windQ, now, 0.6);
    this.windGain?.gain.setTargetAtTime(profile.windGain * windScale, now, 0.55);
    this.foliageGain?.gain.setTargetAtTime(
      (snapshot.hasFoliage ? profile.foliageGain : profile.foliageGain * 0.25) * windScale,
      now,
      0.55
    );
    this.rainGain?.gain.setTargetAtTime(useRainMp3 ? 0.0001 : profile.rainGain * 1.4, now, 0.55);
    this.lavaGain?.gain.setTargetAtTime(profile.lavaGain * 1.5, now, 0.55);
    this.cricketsBedGain?.gain.setTargetAtTime(
      !useNightMp3 && profile.cricketsRate > 0 && !profile.indoor
        ? 0.0001 + 0.13 * profile.cricketsRate
        : 0.0001,
      now,
      0.85
    );

    // 2. Água espacial (rio / costa / píer)
    const waterProx =
      snapshot.nearestWater && !profile.indoor
        ? proximityFactor(snapshot.nearestWaterDist, 2.5, 14)
        : 0;
    if (snapshot.nearestWater && waterProx > 0.01) {
      this.smoothedWaterPos = this.setPannerPos(
        this.waterPanner,
        snapshot.nearestWater,
        now,
        this.smoothedWaterPos
      );
    } else {
      this.smoothedWaterPos = null;
    }
    customRiver?.gain.gain.setTargetAtTime(
      waterProx > 0.01 ? 0.0001 + waterProx * 0.48 : 0.0001,
      now,
      0.35
    );
    this.waterGain?.gain.setTargetAtTime(
      !customRiver && waterProx > 0.01 ? 0.0001 + waterProx * 0.38 : 0.0001,
      now,
      0.35
    );

    // 3. Fogueira / Lareira / Braseiro espacial
    const fire = snapshot.nearestFire;
    const fireProx = fire ? proximityFactor(snapshot.nearestFireDist, 2.2, 14) * fire.strength : 0;
    if (fire && fireProx > 0.01) {
      this.smoothedFirePos = this.setPannerPos(
        this.firePanner,
        fire,
        now,
        this.smoothedFirePos
      );
    } else {
      this.smoothedFirePos = null;
    }
    customFire?.gain.gain.setTargetAtTime(
      fireProx > 0.01 ? 0.0001 + fireProx * 0.58 : 0.0001,
      now,
      0.25
    );
    this.fireGain?.gain.setTargetAtTime(
      !customFire && fireProx > 0.01 ? 0.0001 + fireProx * 0.54 : 0.0001,
      now,
      0.25
    );
    this.fireSizzleGain?.gain.setTargetAtTime(
      fire?.roasting && fireProx > 0.02 ? 0.0001 + fireProx * 0.24 : 0.0001,
      now,
      0.25
    );

    // 4. Estalos maiores de brasa e madeira na fogueira (só quando não há MP3 próprio de fogueira)
    if (!customFire && fire && fireProx > 0.03 && nowMs >= this.nextCrackleAt) {
      const intensity = Math.min(1.15, (0.45 + Math.random() * 0.7) * fire.strength);
      audioSynth.playFireCrackle(fire, intensity, Boolean(fire.roasting));
      const burst = Math.random() < 0.3;
      const delayMs = burst ? 110 + Math.random() * 210 : 480 + Math.random() * 1050;
      this.nextCrackleAt = nowMs + delayMs / Math.max(0.55, fire.strength);
    }

    // 5. Passarinhos diurnos (espacializados nos pássaros reais do céu ou nas copas ao redor)
    if (profile.birdsRate > 0 && !useForestMp3 && nowMs >= this.nextBirdAt) {
      const pickPos = (): SoundPosition => {
        if (snapshot.birds.length > 0 && Math.random() < 0.72) {
          const b = snapshot.birds[Math.floor(Math.random() * snapshot.birds.length)];
          return { x: b.x, y: Math.min(8.5, Math.max(2.5, b.y ?? 5)), z: b.z };
        }
        const angle = Math.random() * Math.PI * 2;
        const dist = 5.5 + Math.random() * 10.5;
        return {
          x: snapshot.listener.x + Math.cos(angle) * dist,
          y: (snapshot.listener.y ?? 1.6) + 2.4 + Math.random() * 3.5,
          z: snapshot.listener.z + Math.sin(angle) * dist,
        };
      };
      let sIdx = Math.floor(Math.random() * DAY_BIRD_SPECIES.length);
      if (sIdx === this.lastSpeciesIdx) sIdx = (sIdx + 1) % DAY_BIRD_SPECIES.length;
      this.lastSpeciesIdx = sIdx;
      audioSynth.playBirdSong(pickPos(), DAY_BIRD_SPECIES[sIdx]);
      // Ocasionalmente outro passarinho "responde" de outra direção
      const reply = Math.random() < 0.28;
      const baseGap = reply ? 680 + Math.random() * 950 : 2400 + Math.random() * 4200;
      this.nextBirdAt = nowMs + baseGap / profile.birdsRate;
    }

    // 6. Grilo pontual mais distante em 3D para dar profundidade sutil sobre o coro noturno
    if (profile.cricketsRate > 0 && !useNightMp3 && nowMs >= this.nextCricketAt) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 5.5 + Math.random() * 10;
      audioSynth.playBirdSong(
        {
          x: snapshot.listener.x + Math.cos(angle) * dist,
          y: 0.35,
          z: snapshot.listener.z + Math.sin(angle) * dist,
        },
        'cricket'
      );
      this.nextCricketAt = nowMs + (4800 + Math.random() * 4600) / profile.cricketsRate;
    }

    // 7. Coruja distante à noite / ambiente sinistro
    if (profile.owlRate > 0 && nowMs >= this.nextOwlAt) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 11 + Math.random() * 11;
      audioSynth.playBirdSong(
        {
          x: snapshot.listener.x + Math.cos(angle) * dist,
          y: 5.5 + Math.random() * 3,
          z: snapshot.listener.z + Math.sin(angle) * dist,
        },
        'owl'
      );
      this.nextOwlAt = nowMs + (12000 + Math.random() * 14000) / profile.owlRate;
    }

    // 8. Ondinha / borbulha discreta na margem da água
    if (snapshot.nearestWater && waterProx > 0.2 && nowMs >= this.nextWaterLapAt) {
      audioSynth.playWaterLap(snapshot.nearestWater, waterProx);
      this.nextWaterLapAt = nowMs + 2200 + Math.random() * 3400;
    }

    // 9. Gotas de chuva pontuais (hurricane)
    if (profile.rainGain > 0 && nowMs >= this.nextRainDropAt) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 1.5 + Math.random() * 7;
      audioSynth.playRainDrop({
        x: snapshot.listener.x + Math.cos(angle) * dist,
        y: 1.2,
        z: snapshot.listener.z + Math.sin(angle) * dist,
      });
      this.nextRainDropAt = nowMs + 140 + Math.random() * 320;
    }

    // 10. Bolha de lava (volcano)
    if (profile.lavaGain > 0 && nowMs >= this.nextLavaBubbleAt) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 4 + Math.random() * 10;
      audioSynth.playLavaBubble({
        x: snapshot.listener.x + Math.cos(angle) * dist,
        y: 0.4,
        z: snapshot.listener.z + Math.sin(angle) * dist,
      });
      this.nextLavaBubbleAt = nowMs + 2100 + Math.random() * 3800;
    }
  }

  public dispose() {
    this.running = false;
    this.initialized = false;
    for (const s of this.sources) {
      try {
        s.stop();
        s.disconnect();
      } catch {}
    }
    for (const l of this.lfos) {
      try {
        l.stop();
        l.disconnect();
      } catch {}
    }
    this.sources = [];
    this.lfos = [];
    this.lastBusTarget = -1;
    this.smoothedWaterPos = null;
    this.smoothedFirePos = null;
    this.customLoops.clear();
    this.customLoopsLoading.clear();
    try {
      this.bus?.disconnect();
    } catch {}
    this.bus = null;
    this.windFilter = null;
    this.windGain = null;
    this.foliageGain = null;
    this.rainGain = null;
    this.lavaGain = null;
    this.cricketsBedGain = null;
    this.waterPanner = null;
    this.waterGain = null;
    this.firePanner = null;
    this.fireGain = null;
    this.fireSizzleGain = null;
  }

  public isRunning(): boolean {
    return this.running && this.initialized;
  }
}

export const ambientSoundscape = new AmbientSoundscape();
