import * as THREE from 'three';
import { SceneEnvironment } from '../types/vtt';

type InteriorKind = 'interior-wood' | 'interior-mansion' | 'interior-castle';

export function isInteriorEnvironment(env: SceneEnvironment): env is InteriorKind {
  return (
    env === 'interior-wood' ||
    env === 'interior-mansion' ||
    env === 'interior-castle'
  );
}

// Fast deterministic periodic 2D hash + smooth value noise (seamless in X)
function hash2(ix: number, iy: number, periodX: number, seed: number): number {
  const x = ((ix % periodX) + periodX) % periodX;
  let n = (x * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function smoothNoise(
  x: number,
  y: number,
  periodX: number,
  seed: number
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);

  const a = hash2(x0, y0, periodX, seed);
  const b = hash2(x0 + 1, y0, periodX, seed);
  const c = hash2(x0, y0 + 1, periodX, seed);
  const d = hash2(x0 + 1, y0 + 1, periodX, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmPeriodic(
  u: number,
  v: number,
  freqX: number,
  freqY: number,
  seed: number,
  octaves = 4
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = freqX;
  let fy = freqY;
  for (let i = 0; i < octaves; i++) {
    sum += amp * smoothNoise(u * fx, v * fy, fx, seed + i * 31);
    norm += amp;
    amp *= 0.52;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

interface SkyPalette {
  zenith: [number, number, number];
  mid: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  cloudDark: [number, number, number];
  cloudLight: [number, number, number];
  cloudRim: [number, number, number];
  sunU: number; // 0..1 horizontal
  sunV: number; // 0..0.5 vertical (0 = zenith, 0.5 = horizon)
  sunColor: [number, number, number];
  sunRadius: number;
  sunGlow: number;
  cloudCoverage: number; // lower = more clouds (0.38..0.62)
  cloudSharpness: number;
  cloudOpacity: number;
  mountainColor: [number, number, number];
  mountainHeight: number;
  drawMoonCraters?: boolean;
  drawGodRays?: boolean;
  drawStars?: boolean;
  seed: number;
}

const SKY_PALETTES: Record<
  Exclude<SceneEnvironment, 'interior-wood' | 'interior-mansion' | 'interior-castle'>,
  SkyPalette
> = {
  starry: {
    // Batman Arkham-inspired gothic moonlit night with dramatic blue-slate clouds
    zenith: [8, 15, 30],
    mid: [18, 34, 58],
    horizon: [36, 62, 92],
    ground: [8, 12, 20],
    cloudDark: [12, 20, 34],
    cloudLight: [56, 86, 118],
    cloudRim: [175, 222, 255],
    sunU: 0.28,
    sunV: 0.25,
    sunColor: [218, 244, 255],
    sunRadius: 0.055,
    sunGlow: 0.95,
    cloudCoverage: 0.44,
    cloudSharpness: 2.3,
    cloudOpacity: 0.86,
    mountainColor: [11, 18, 30],
    mountainHeight: 0.055,
    drawMoonCraters: true,
    drawStars: true,
    seed: 17,
  },
  sunny: {
    // Bright sunlit cumulus clouds with warm silver-gold edges
    zenith: [42, 118, 206],
    mid: [112, 174, 232],
    horizon: [232, 214, 198],
    ground: [92, 118, 142],
    cloudDark: [124, 138, 162],
    cloudLight: [252, 246, 236],
    cloudRim: [255, 238, 198],
    sunU: 0.58,
    sunV: 0.26,
    sunColor: [255, 248, 224],
    sunRadius: 0.042,
    sunGlow: 1.15,
    cloudCoverage: 0.48,
    cloudSharpness: 2.5,
    cloudOpacity: 0.92,
    mountainColor: [126, 148, 172],
    mountainHeight: 0.05,
    drawGodRays: true,
    seed: 41,
  },
  sunset: {
    // Horizon-inspired golden-hour sunset with backlit cumulus clouds & rays
    zenith: [42, 24, 58],
    mid: [132, 54, 72],
    horizon: [246, 134, 72],
    ground: [48, 22, 34],
    cloudDark: [56, 30, 52],
    cloudLight: [228, 118, 84],
    cloudRim: [255, 216, 142],
    sunU: 0.5,
    sunV: 0.37,
    sunColor: [255, 238, 186],
    sunRadius: 0.045,
    sunGlow: 1.35,
    cloudCoverage: 0.45,
    cloudSharpness: 2.4,
    cloudOpacity: 0.94,
    mountainColor: [64, 34, 48],
    mountainHeight: 0.065,
    drawGodRays: true,
    seed: 73,
  },
  sinister: {
    // Fiery crimson & obsidian storm clouds backlit by glowing ember sky
    zenith: [14, 4, 12],
    mid: [68, 12, 20],
    horizon: [215, 62, 22],
    ground: [18, 5, 10],
    cloudDark: [22, 6, 14],
    cloudLight: [148, 28, 22],
    cloudRim: [255, 164, 62],
    sunU: 0.45,
    sunV: 0.4,
    sunColor: [255, 206, 98],
    sunRadius: 0.042,
    sunGlow: 1.4,
    cloudCoverage: 0.38,
    cloudSharpness: 2.1,
    cloudOpacity: 0.96,
    mountainColor: [18, 6, 10],
    mountainHeight: 0.04,
    seed: 109,
  },
  fog: {
    // Dense misty slate cloud layers with diffused pale glow
    zenith: [74, 88, 106],
    mid: [112, 126, 142],
    horizon: [164, 176, 188],
    ground: [72, 82, 96],
    cloudDark: [88, 102, 118],
    cloudLight: [176, 186, 198],
    cloudRim: [218, 226, 234],
    sunU: 0.62,
    sunV: 0.34,
    sunColor: [228, 234, 240],
    sunRadius: 0.035,
    sunGlow: 0.6,
    cloudCoverage: 0.35,
    cloudSharpness: 1.6,
    cloudOpacity: 0.88,
    mountainColor: [94, 108, 122],
    mountainHeight: 0.048,
    seed: 149,
  },
  snow: {
    // Bright overcast winter sky: mostly white with restrained icy-blue shadows
    zenith: [102, 134, 156],
    mid: [151, 178, 196],
    horizon: [221, 232, 237],
    ground: [194, 211, 220],
    cloudDark: [128, 151, 166],
    cloudLight: [229, 237, 241],
    cloudRim: [247, 251, 252],
    sunU: 0.6,
    sunV: 0.3,
    sunColor: [245, 251, 255],
    sunRadius: 0.04,
    sunGlow: 0.8,
    cloudCoverage: 0.3,
    cloudSharpness: 1.3,
    cloudOpacity: 0.88,
    mountainColor: [67, 92, 111],
    mountainHeight: 0.27,
    seed: 193,
  },
  volcano: {
    // Erupting stratovolcano on the horizon with incandescent plume and ember sky
    zenith: [16, 28, 56],
    mid: [58, 42, 74],
    horizon: [232, 92, 34],
    ground: [18, 11, 11],
    cloudDark: [36, 22, 26],
    cloudLight: [168, 76, 46],
    cloudRim: [255, 186, 86],
    sunU: 0.855,
    sunV: 0.375,
    sunColor: [255, 210, 96],
    sunRadius: 0.05,
    sunGlow: 1.35,
    cloudCoverage: 0.56,
    cloudSharpness: 1.5,
    cloudOpacity: 0.38,
    mountainColor: [24, 18, 20],
    mountainHeight: 0.065,
    seed: 227,
  },
  hurricane: {
    // Calm dark storm eye overhead surrounded by bright silver-slate eyewall & cyclone bands
    zenith: [10, 18, 30],
    mid: [56, 68, 82],
    horizon: [118, 130, 144],
    ground: [16, 22, 30],
    cloudDark: [34, 42, 54],
    cloudLight: [188, 198, 208],
    cloudRim: [232, 240, 246],
    sunU: 0.5,
    sunV: 0.0,
    sunColor: [180, 205, 228],
    sunRadius: 0.02,
    sunGlow: 0.25,
    cloudCoverage: 0.3,
    cloudSharpness: 1.8,
    cloudOpacity: 0.96,
    mountainColor: [24, 30, 38],
    mountainHeight: 0.0,
    seed: 263,
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

const skyTextureCache = new Map<string, THREE.Texture>();
const cloudTextureCache = new Map<string, THREE.CanvasTexture>();
let volcanoPlumeTexCache: THREE.CanvasTexture | null = null;
let hurricaneVortexWallTexCache: THREE.CanvasTexture | null = null;

export function getOutdoorSkyTexture(
  env: Exclude<SceneEnvironment, 'interior-wood' | 'interior-mansion' | 'interior-castle'>
): THREE.Texture {
  const cached = skyTextureCache.get(env);
  if (cached) return cached;

  if (env === 'volcano') {
    const loader = new THREE.TextureLoader();
    const tex = loader.load('/environments/volcano-sky.jpg');
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 4;
    skyTextureCache.set(env, tex);
    return tex;
  }

  const p = SKY_PALETTES[env];
  const isHurricane = env === 'hurricane';
  const W = isHurricane ? 768 : 512;
  const H = isHurricane ? 384 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = new THREE.CanvasTexture(canvas);
    skyTextureCache.set(env, fallback);
    return fallback;
  }

  const img = ctx.createImageData(W, H);
  const data = img.data;
  const horizonV = 0.51;

  // Precompute distant mountain silhouette height per column
  const mountainTop = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = x / W;
    if (p.mountainHeight <= 0) {
      mountainTop[x] = 1.0;
      continue;
    }
    const ridge1 = fbmPeriodic(u, 0.25, 8, 4, p.seed + 301, 3);
    const ridge2 = fbmPeriodic(u, 0.75, 16, 4, p.seed + 503, 2);
    mountainTop[x] = horizonV - p.mountainHeight * (ridge1 * 0.75 + ridge2 * 0.25);
  }

  for (let y = 0; y < H; y++) {
    const v = y / H; // 0 = zenith, 0.5 = horizon, 1 = nadir
    const skyT = clamp01(v / horizonV);

    // Base sky vertical gradient
    let baseR: number;
    let baseG: number;
    let baseB: number;
    if (v <= horizonV) {
      if (skyT < 0.58) {
        const k = skyT / 0.58;
        baseR = lerp(p.zenith[0], p.mid[0], k);
        baseG = lerp(p.zenith[1], p.mid[1], k);
        baseB = lerp(p.zenith[2], p.mid[2], k);
      } else {
        const k = (skyT - 0.58) / 0.42;
        const smoothK = k * k * (3 - 2 * k);
        baseR = lerp(p.mid[0], p.horizon[0], smoothK);
        baseG = lerp(p.mid[1], p.horizon[1], smoothK);
        baseB = lerp(p.mid[2], p.horizon[2], smoothK);
      }
    } else {
      const gt = clamp01((v - horizonV) / 0.14);
      baseR = lerp(p.horizon[0] * 0.72, p.ground[0], gt);
      baseG = lerp(p.horizon[1] * 0.72, p.ground[1], gt);
      baseB = lerp(p.horizon[2] * 0.72, p.ground[2], gt);
    }

    // Clouds are rendered on a separate transparent dome so they can pass in
    // front of the Sun/Moon without dragging the background and stars along.
    const cloudFade = 0;

    for (let x = 0; x < W; x++) {
      const u = x / W;
      let r = baseR;
      let g = baseG;
      let b = baseB;

      // Angular distance to sun/moon (wrap horizontally)
      let du = u - p.sunU;
      if (du > 0.5) du -= 1;
      if (du < -0.5) du += 1;
      const dv = v - p.sunV;
      // Equirectangular aspect correction (W = 2*H)
      const distSun = Math.hypot(du * 2.0, dv);

      if (v <= horizonV + 0.01) {
        if (isHurricane) {
          // Dramatic overhead cyclone eye + spiraling storm cloud bands
          const rNorm = clamp01(v / 0.51);
          const theta = u * Math.PI * 2;
          const spiralTurn = Math.log(Math.max(0.06, rNorm)) * 5.2;
          const swirlNoise = fbmPeriodic(
            ((u + spiralTurn / (Math.PI * 2)) % 1 + 1) % 1,
            rNorm * 1.4,
            6,
            4,
            p.seed + 11,
            4
          );
          const fineBand = fbmPeriodic(
            ((u + spiralTurn * 1.15 / (Math.PI * 2)) % 1 + 1) % 1,
            rNorm * 2.5,
            12,
            6,
            p.seed + 47,
            3
          );
          const bandWave = 0.5 + 0.5 * Math.sin(theta * 3.0 + spiralTurn + (swirlNoise - 0.5) * 3.2);
          const cloudShade = clamp01(bandWave * 0.45 + swirlNoise * 0.4 + fineBand * 0.15);

          if (rNorm < 0.22) {
            const eyeT = clamp01(rNorm / 0.22);
            const wallBlend = Math.pow(eyeT, 2.2);
            r = lerp(p.zenith[0], 178, wallBlend * 0.85);
            g = lerp(p.zenith[1], 192, wallBlend * 0.85);
            b = lerp(p.zenith[2], 208, wallBlend * 0.85);
          } else if (rNorm < 0.48) {
            const wallT = clamp01((rNorm - 0.22) / 0.26);
            const brightWall = lerp(218, 128, wallT) * (0.78 + cloudShade * 0.28);
            r = lerp(brightWall * 0.88, p.cloudDark[0], wallT * 0.35);
            g = lerp(brightWall * 0.94, p.cloudDark[1], wallT * 0.35);
            b = lerp(brightWall, p.cloudDark[2], wallT * 0.35);
          } else {
            const outerT = clamp01((rNorm - 0.48) / 0.52);
            r = lerp(p.cloudDark[0], p.cloudLight[0], cloudShade * (1 - outerT * 0.45));
            g = lerp(p.cloudDark[1], p.cloudLight[1], cloudShade * (1 - outerT * 0.45));
            b = lerp(p.cloudDark[2], p.cloudLight[2], cloudShade * (1 - outerT * 0.45));
            const horizMist = Math.pow(outerT, 1.8) * 0.55;
            r = lerp(r, p.horizon[0], horizMist);
            g = lerp(g, p.horizon[1], horizMist);
            b = lerp(b, p.horizon[2], horizMist);
          }
        }

        // Layered volumetric-look clouds with directional backlit rim
        if (cloudFade > 0.005) {
          // Slight horizontal stretching for realistic cloud banks
          const n1 = fbmPeriodic(u, v * 1.55, 6, 4, p.seed, 5);
          const n2 = fbmPeriodic(u + 0.13, v * 2.7, 12, 8, p.seed + 19, 4);
          const n3 = fbmPeriodic(u - 0.08, v * 4.2, 24, 12, p.seed + 53, 2);
          const rawDensity = n1 * 0.64 + n2 * 0.26 + n3 * 0.1;
          const density = clamp01(
            ((rawDensity - p.cloudCoverage) / Math.max(0.18, 1 - p.cloudCoverage)) *
              p.cloudSharpness * 1.65
          );

          if (density > 0.005) {
            const stepLen = 0.014;
            const invDist = 1 / Math.max(0.02, distSun);
            const towardU = u - (du * invDist) * stepLen * 0.5;
            const towardV = clamp01(v - (dv * invDist) * stepLen);
            const nSun =
              fbmPeriodic(towardU, towardV * 1.65, 6, 4, p.seed, 3) * 0.72 +
              fbmPeriodic(towardU + 0.13, towardV * 2.8, 12, 8, p.seed + 19, 2) * 0.28;
            const sunDensity = clamp01((nSun - p.cloudCoverage) * p.cloudSharpness);

            const rim = clamp01((density - sunDensity) * 2.4 + Math.exp(-distSun * 5.2) * 0.85);
            const lit = clamp01(0.32 + (1 - density) * 0.45 + rim * 0.55);

            let cr = lerp(p.cloudDark[0], p.cloudLight[0], lit);
            let cg = lerp(p.cloudDark[1], p.cloudLight[1], lit);
            let cb = lerp(p.cloudDark[2], p.cloudLight[2], lit);

            const rimBoost = clamp01(rim * (0.45 + Math.exp(-distSun * 3.8) * 0.9));
            cr = lerp(cr, p.cloudRim[0], rimBoost * 0.85);
            cg = lerp(cg, p.cloudRim[1], rimBoost * 0.85);
            cb = lerp(cb, p.cloudRim[2], rimBoost * 0.85);

            const body = density * density * (3 - 2 * density);
            const alpha = clamp01(body * p.cloudOpacity * cloudFade);
            r = lerp(r, cr, alpha);
            g = lerp(g, cg, alpha);
            b = lerp(b, cb, alpha);
          }
        }
      } else if (isHurricane) {
        // Churning dark stormy mist below the horizon
        const chop = fbmPeriodic(u, v * 3.5, 16, 8, p.seed + 211, 3);
        const crest = clamp01((chop - 0.54) * 3.5) * clamp01(1 - (v - 0.52) / 0.25);
        r = lerp(r, 152, crest * 0.35);
        g = lerp(g, 168, crest * 0.38);
        b = lerp(b, 184, crest * 0.42);
      }

      // Distant mountain horizon silhouette
      if (p.mountainHeight > 0 && v >= mountainTop[x] && v <= horizonV + 0.015) {
        const mh = clamp01((v - mountainTop[x]) / 0.008);
        const haze = clamp01((v - mountainTop[x]) / Math.max(0.01, p.mountainHeight));
        const mr = lerp(p.mountainColor[0], p.horizon[0] * 0.55, (1 - haze) * 0.35);
        const mg = lerp(p.mountainColor[1], p.horizon[1] * 0.55, (1 - haze) * 0.35);
        const mb = lerp(p.mountainColor[2], p.horizon[2] * 0.55, (1 - haze) * 0.35);

        r = lerp(r, mr, mh * 0.96);
        g = lerp(g, mg, mh * 0.96);
        b = lerp(b, mb, mh * 0.96);
      }

      const idx = (y * W + x) * 4;
      data[idx] = r > 255 ? 255 : r < 0 ? 0 : r;
      data[idx + 1] = g > 255 ? 255 : g < 0 ? 0 : g;
      data[idx + 2] = b > 255 ? 255 : b < 0 ? 0 : b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Stars use real distant points in the viewport. Keeping them out of this
  // equirectangular texture prevents radial stretching at the sphere's pole.

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  skyTextureCache.set(env, tex);
  return tex;
}

export function getOutdoorCloudTexture(
  env: Exclude<SceneEnvironment, InteriorKind>
): THREE.CanvasTexture {
  const cached = cloudTextureCache.get(env);
  if (cached) return cached;

  const p = SKY_PALETTES[env];
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = new THREE.CanvasTexture(canvas);
    cloudTextureCache.set(env, fallback);
    return fallback;
  }

  const img = ctx.createImageData(W, H);
  const data = img.data;
  const isHurricane = env === 'hurricane';
  const isVolcano = env === 'volcano';

  for (let y = 0; y < H; y++) {
    const v = y / H;
    let verticalFade: number;
    if (isHurricane) {
      // Open circular Eye right at the pole (v < 0.125), dense cyclone wall (0.18..0.46)
      const eyeT = clamp01((v - 0.125) / 0.055);
      const eyeFade = eyeT * eyeT * (3 - 2 * eyeT);
      const horizT = clamp01((v - 0.45) / 0.07);
      const horizFade = 1 - horizT * horizT * (3 - 2 * horizT);
      verticalFade = eyeFade * horizFade;
    } else if (isVolcano) {
      // Keep the volcano mountain and lower eruption column 100% clear; faint ash wisps high overhead
      const topT = clamp01((v - 0.08) / 0.12);
      const topFade = topT * topT * (3 - 2 * topT);
      const horizonT = clamp01((v - 0.22) / 0.1);
      const horizonFade = 1 - horizonT * horizonT * (3 - 2 * horizonT);
      verticalFade = topFade * horizonFade;
    } else {
      // Keep a broad clean cap around the sphere pole. This removes the radial
      // pinwheel artifact produced when cloud shapes converge at the zenith.
      const topT = clamp01((v - 0.1) / 0.15);
      const topFade = topT * topT * (3 - 2 * topT);
      const horizonT = clamp01((v - 0.37) / 0.13);
      const horizonFade = 1 - horizonT * horizonT * (3 - 2 * horizonT);
      verticalFade = topFade * horizonFade;
    }

    const spiralShift = isHurricane ? Math.log(Math.max(0.08, v * 2.0)) * 0.28 : 0;

    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      if (verticalFade <= 0.001) {
        data[idx + 3] = 0;
        continue;
      }

      const u = x / W;
      const sampleU = isHurricane ? ((u + spiralShift) % 1 + 1) % 1 : u;
      const n1 = fbmPeriodic(sampleU, v * 1.55, 6, 4, p.seed, 5);
      const n2 = fbmPeriodic((sampleU + 0.13) % 1, v * 2.7, 12, 8, p.seed + 19, 4);
      const n3 = fbmPeriodic(((sampleU - 0.08) % 1 + 1) % 1, v * 4.2, 24, 12, p.seed + 53, 2);
      let rawDensity = n1 * 0.64 + n2 * 0.26 + n3 * 0.1;

      if (isHurricane) {
        const armWave = 0.5 + 0.5 * Math.sin(sampleU * Math.PI * 6.0);
        rawDensity = rawDensity * 0.78 + armWave * 0.22;
      }

      const density = clamp01(
        ((rawDensity - p.cloudCoverage) / Math.max(0.18, 1 - p.cloudCoverage)) *
          p.cloudSharpness * 1.65
      );
      if (density <= 0.004) {
        data[idx + 3] = 0;
        continue;
      }

      const body = density * density * (3 - 2 * density);
      const eyeRimBoost = isHurricane ? clamp01(1 - (v - 0.13) / 0.12) * 0.28 : 0;
      const lit = clamp01(0.32 + (1 - density) * 0.5 + eyeRimBoost);

      const r = lerp(p.cloudDark[0], p.cloudLight[0], lit);
      const g = lerp(p.cloudDark[1], p.cloudLight[1], lit);
      const b = lerp(p.cloudDark[2], p.cloudLight[2], lit);

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(clamp01(body * p.cloudOpacity * verticalFade) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cloudTextureCache.set(env, tex);
  return tex;
}

export function getVolcanoPlumeTexture(): THREE.CanvasTexture {
  if (volcanoPlumeTexCache) return volcanoPlumeTexCache;
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(S, S);
  const data = img.data;

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const nx = (x / S - 0.5) * 2;
      const ny = (y / S - 0.5) * 2;
      const r = Math.hypot(nx, ny);
      const idx = (y * S + x) * 4;
      if (r >= 1) {
        data[idx + 3] = 0;
        continue;
      }
      const n = fbmPeriodic((x / S) * 0.9, (y / S) * 0.9, 5, 5, 317, 4);
      const radial = Math.pow(clamp01(1 - r), 1.45);
      const lobe = clamp01(radial * (0.55 + n * 0.85));
      const shade = Math.round(210 + n * 45);
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade;
      data[idx + 3] = Math.round(lobe * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  volcanoPlumeTexCache = tex;
  return tex;
}

export function getHurricaneVortexWallTexture(): THREE.CanvasTexture {
  if (hurricaneVortexWallTexCache) return hurricaneVortexWallTexCache;
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const data = img.data;

  for (let y = 0; y < H; y++) {
    const v = y / H;
    // Fade smoothly to 0 at top and bottom cylinder edges so seams never show
    const edgeFade = Math.sin(v * Math.PI);
    const vFade = Math.pow(clamp01(edgeFade), 1.35);

    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 4;
      if (vFade <= 0.002) {
        data[idx + 3] = 0;
        continue;
      }
      const u = x / W;
      // Helical shear: shift u diagonally with v while preserving exact periodic wrap in X
      const su = ((u + v * 0.45) % 1 + 1) % 1;
      const streak = fbmPeriodic(su, v * 2.2, 6, 8, 419, 4);
      const fine = fbmPeriodic((su + 0.25) % 1, v * 5.0, 14, 14, 521, 3);
      const density = clamp01((streak * 0.65 + fine * 0.35 - 0.34) * 2.2);
      const tone = Math.round(165 + density * 85);

      data[idx] = Math.round(tone * 0.92);
      data[idx + 1] = Math.round(tone * 0.96);
      data[idx + 2] = tone;
      data[idx + 3] = Math.round(density * vFade * 225);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  hurricaneVortexWallTexCache = tex;
  return tex;
}

// ============================================================================
// Simple block-built interiors. Props belong on the board as real 3D objects;
// painting them into the walls creates a distorted backdrop when the camera moves.
// ============================================================================

const interiorMaterialsCache = new Map<InteriorKind, THREE.MeshBasicMaterial[]>();

function createBlockInteriorWall(kind: InteriorKind, variant: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const isWood = kind === 'interior-wood';
  const isMansion = kind === 'interior-mansion';
  const rows = isWood ? 12 : 10;
  const rowH = H / rows;

  // A restrained material palette keeps the room readable behind miniatures.
  ctx.fillStyle = isWood ? '#3a2416' : isMansion ? '#24201d' : '#272b33';
  ctx.fillRect(0, 0, W, H);

  for (let row = 0; row < rows; row++) {
    const blockW = isWood ? 170 : 128;
    const offset = ((row + variant) % 2) * (blockW / 2);
    for (let x = -offset; x < W; x += blockW) {
      const noise = hash2(Math.floor(x / blockW) + 20, row + 40, 127, 701 + variant * 13);
      const light = Math.round((noise - 0.5) * (isWood ? 18 : 12));
      const base = isWood
        ? [86, 52, 29]
        : isMansion
        ? [55, 48, 42]
        : [61, 66, 76];
      ctx.fillStyle = `rgb(${base[0] + light}, ${base[1] + light}, ${base[2] + light})`;
      // Hairline joints instead of broad dark stripes.
      ctx.fillRect(x + 1, row * rowH + 1, blockW - 2, rowH - 2);

      if (isWood) {
        // A few irregular grain lines are enough to read as timber, without fake furniture.
        ctx.strokeStyle = 'rgba(25, 12, 5, 0.22)';
        ctx.lineWidth = 1;
        for (let grain = 0; grain < 4; grain++) {
          const gy = row * rowH + 8 + grain * 8 + noise * 4;
          ctx.beginPath();
          ctx.moveTo(x + 10, gy);
          ctx.bezierCurveTo(x + 45, gy - 2, x + 118, gy + 3, x + blockW - 10, gy);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.025)';
        ctx.fillRect(x + 5, row * rowH + 5, blockW - 10, 2);
      }
    }
  }

  // Fine deterministic pores, scratches and knots break up flat cartoon-like color.
  for (let i = 0; i < 3400; i++) {
    const px = hash2(i, 83, 4093, 811 + variant) * W;
    const py = hash2(i, 137, 4093, 877 + variant) * H;
    const mark = hash2(i, 191, 4093, 929 + variant);
    ctx.fillStyle = mark > 0.52
      ? `rgba(255,235,205,${(0.012 + mark * 0.018).toFixed(3)})`
      : `rgba(10,6,4,${(0.018 + (1 - mark) * 0.026).toFixed(3)})`;
    const size = mark > 0.94 ? 2 : 1;
    ctx.fillRect(px, py, size, size);
  }

  // Sparse, narrow structural posts; broad bands dominated the old material.
  const postColor = isWood ? '#24140b' : isMansion ? '#181411' : '#1b1e25';
  ctx.fillStyle = postColor;
  for (let x = 0; x <= W; x += 512) ctx.fillRect(x - 4, 0, 8, H);
  ctx.fillRect(0, 0, W, 8);
  ctx.fillRect(0, H - 8, W, 8);

  const vignette = ctx.createLinearGradient(0, 0, 0, H);
  vignette.addColorStop(0, 'rgba(0,0,0,0.28)');
  vignette.addColorStop(0.25, 'rgba(0,0,0,0)');
  vignette.addColorStop(0.82, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function drawFramedPainting(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: 'landscape' | 'portrait' | 'crest' | 'moon'
) {
  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.52)';
  ctx.fillRect(x + 6, y + 8, w, h);

  // Outer ornate gold/bronze frame
  const frameGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  frameGrad.addColorStop(0, '#c89b45');
  frameGrad.addColorStop(0.5, '#7c5620');
  frameGrad.addColorStop(1, '#d8ad56');
  ctx.fillStyle = frameGrad;
  ctx.fillRect(x, y, w, h);

  // Inner bevel
  ctx.strokeStyle = '#3b260c';
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);

  const ix = x + 11;
  const iy = y + 11;
  const iw = w - 22;
  const ih = h - 22;

  if (theme === 'landscape') {
    const bg = ctx.createLinearGradient(ix, iy, ix, iy + ih);
    bg.addColorStop(0, '#2a3a52');
    bg.addColorStop(0.55, '#c97b4c');
    bg.addColorStop(1, '#263428');
    ctx.fillStyle = bg;
    ctx.fillRect(ix, iy, iw, ih);
    // Mountains
    ctx.fillStyle = '#1e2532';
    ctx.beginPath();
    ctx.moveTo(ix, iy + ih * 0.72);
    ctx.lineTo(ix + iw * 0.3, iy + ih * 0.38);
    ctx.lineTo(ix + iw * 0.62, iy + ih * 0.62);
    ctx.lineTo(ix + iw * 0.82, iy + ih * 0.35);
    ctx.lineTo(ix + iw, iy + ih * 0.68);
    ctx.lineTo(ix + iw, iy + ih);
    ctx.lineTo(ix, iy + ih);
    ctx.closePath();
    ctx.fill();
  } else if (theme === 'portrait') {
    const bg = ctx.createRadialGradient(
      ix + iw * 0.5,
      iy + ih * 0.4,
      8,
      ix + iw * 0.5,
      iy + ih * 0.5,
      iw * 0.8
    );
    bg.addColorStop(0, '#5a3d2e');
    bg.addColorStop(1, '#17100e');
    ctx.fillStyle = bg;
    ctx.fillRect(ix, iy, iw, ih);
    // Noble silhouette
    ctx.fillStyle = '#1c191d';
    ctx.beginPath();
    ctx.ellipse(ix + iw * 0.5, iy + ih * 0.88, iw * 0.36, ih * 0.34, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c8a384';
    ctx.beginPath();
    ctx.ellipse(ix + iw * 0.5, iy + ih * 0.4, iw * 0.16, ih * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(ix + iw * 0.42, iy + ih * 0.58, iw * 0.16, ih * 0.18);
  } else if (theme === 'moon') {
    const bg = ctx.createLinearGradient(ix, iy, ix, iy + ih);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e293b');
    ctx.fillStyle = bg;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(ix + iw * 0.62, iy + ih * 0.32, Math.min(iw, ih) * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#090d16';
    ctx.fillRect(ix, iy + ih * 0.7, iw, ih * 0.3);
  } else {
    ctx.fillStyle = '#291519';
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.moveTo(ix + iw * 0.25, iy + ih * 0.2);
    ctx.lineTo(ix + iw * 0.75, iy + ih * 0.2);
    ctx.lineTo(ix + iw * 0.75, iy + ih * 0.58);
    ctx.lineTo(ix + iw * 0.5, iy + ih * 0.84);
    ctx.lineTo(ix + iw * 0.25, iy + ih * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawGlowSconce(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  warmColor = 'rgba(255, 190, 95, 0.38)'
) {
  const grad = ctx.createRadialGradient(x, y, 4, x, y, 95);
  grad.addColorStop(0, warmColor);
  grad.addColorStop(0.5, 'rgba(255, 145, 50, 0.14)');
  grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, 95, 0, Math.PI * 2);
  ctx.fill();

  // Iron bracket + flame
  ctx.fillStyle = '#1f232b';
  ctx.fillRect(x - 4, y + 6, 8, 28);
  ctx.fillRect(x - 10, y + 4, 20, 6);
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.ellipse(x, y - 2, 5, 10, 0, 0, Math.PI * 2);
  ctx.fill();
}

function createWoodInteriorWall(variant: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Warm medieval plaster upper wall + oak wood paneling
  const wallGrad = ctx.createLinearGradient(0, 0, 0, H);
  wallGrad.addColorStop(0, '#3a271b');
  wallGrad.addColorStop(0.58, '#4e3524');
  wallGrad.addColorStop(1, '#2b1b12');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, W, H);

  // Horizontal wood planks
  const plankH = 32;
  for (let y = 0; y < H; y += plankH) {
    const shade = ((y / plankH) * 17 + variant * 7) % 11;
    ctx.fillStyle = `rgba(0,0,0,${(0.05 + shade * 0.012).toFixed(3)})`;
    ctx.fillRect(0, y, W, plankH - 2);
    ctx.fillStyle = 'rgba(12,6,2,0.55)';
    ctx.fillRect(0, y + plankH - 2, W, 2);
  }

  // Lower carved wood wainscoting
  const wainscotY = 330;
  ctx.fillStyle = '#2d1c12';
  ctx.fillRect(0, wainscotY, W, H - wainscotY);
  for (let x = 24; x < W - 24; x += 64) {
    ctx.fillStyle = '#382316';
    ctx.fillRect(x, wainscotY + 18, 48, H - wainscotY - 40);
    ctx.strokeStyle = '#1b1009';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, wainscotY + 18, 48, H - wainscotY - 40);
  }
  // Dado rail & baseboard
  ctx.fillStyle = '#5c3c26';
  ctx.fillRect(0, wainscotY - 8, W, 14);
  ctx.fillStyle = '#1a0f08';
  ctx.fillRect(0, H - 18, W, 18);

  // Heavy vertical timber beams
  const beamXs = [0, 246, 502, 758, W - 26];
  for (const bx of beamXs) {
    ctx.fillStyle = '#23150d';
    ctx.fillRect(bx, 0, 26, H);
    ctx.fillStyle = 'rgba(255,210,160,0.06)';
    ctx.fillRect(bx + 3, 0, 4, H);
  }
  // Top crown beam
  ctx.fillStyle = '#1e120b';
  ctx.fillRect(0, 0, W, 28);

  // Wall details per side: windows, framed paintings, sconces
  if (variant % 2 === 0) {
    // Framed oil paintings
    drawFramedPainting(ctx, 74, 118, 128, 152, 'landscape');
    drawFramedPainting(ctx, 578, 118, 128, 152, 'portrait');
    // Medieval paned window in center bay
    const wx = 312;
    const wy = 92;
    const ww = 152;
    const wh = 184;
    ctx.fillStyle = '#1a110a';
    ctx.fillRect(wx - 10, wy - 10, ww + 20, wh + 24);
    const winGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    winGrad.addColorStop(0, '#1e3a5f');
    winGrad.addColorStop(0.6, '#475569');
    winGrad.addColorStop(1, '#d97706');
    ctx.fillStyle = winGrad;
    ctx.fillRect(wx, wy, ww, wh);
    ctx.strokeStyle = '#26170d';
    ctx.lineWidth = 6;
    ctx.strokeRect(wx, wy, ww, wh);
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy);
    ctx.lineTo(wx + ww / 2, wy + wh);
    ctx.moveTo(wx, wy + wh / 2);
    ctx.lineTo(wx + ww, wy + wh / 2);
    ctx.stroke();

    drawGlowSconce(ctx, 882, 185);
  } else {
    // Tavern shelves + framed paintings + warm lanterns
    drawFramedPainting(ctx, 326, 116, 124, 152, 'crest');
    drawFramedPainting(ctx, 816, 124, 116, 140, 'moon');
    // Rustic wooden shelf with bottles/books in bay 1
    for (const sy of [150, 215, 275]) {
      ctx.fillStyle = '#23140b';
      ctx.fillRect(54, sy, 168, 12);
      for (let bx = 64; bx < 208; bx += 18) {
        const bh = 22 + ((bx * 7 + sy) % 20);
        ctx.fillStyle = bx % 36 === 0 ? '#7c2d12' : bx % 54 === 0 ? '#14532d' : '#78350f';
        ctx.fillRect(bx, sy - bh, 12, bh);
      }
    }
    drawGlowSconce(ctx, 640, 180);
    drawGlowSconce(ctx, 138, 92);
  }

  // Soft ceiling/floor vignette for realistic room depth
  const vig = ctx.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(0,0,0,0.38)');
  vig.addColorStop(0.18, 'rgba(0,0,0,0)');
  vig.addColorStop(0.84, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMansionInteriorWall(variant: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Resident Evil Spencer Mansion dark emerald-slate damask wallpaper
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#13201e');
  bg.addColorStop(0.6, '#1d302c');
  bg.addColorStop(1, '#121817');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle vertical Victorian wallpaper stripes
  for (let x = 0; x < W; x += 24) {
    ctx.fillStyle = x % 48 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.025)';
    ctx.fillRect(x, 0, 12, 330);
  }

  // Dark walnut wainscoting
  const wainscotY = 325;
  ctx.fillStyle = '#221510';
  ctx.fillRect(0, wainscotY, W, H - wainscotY);
  for (let x = 28; x < W - 28; x += 72) {
    ctx.fillStyle = '#2c1c15';
    ctx.fillRect(x, wainscotY + 18, 54, H - wainscotY - 38);
    ctx.strokeStyle = '#120a07';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, wainscotY + 18, 54, H - wainscotY - 38);
  }
  ctx.fillStyle = '#472f22';
  ctx.fillRect(0, wainscotY - 8, W, 12);
  ctx.fillStyle = '#140c08';
  ctx.fillRect(0, 0, W, 24);
  ctx.fillRect(0, H - 16, W, 16);

  // Carved walnut pilasters
  for (const px of [0, 324, 668, W - 26]) {
    ctx.fillStyle = '#1e120d';
    ctx.fillRect(px, 0, 26, H);
    ctx.fillStyle = 'rgba(210,175,120,0.08)';
    ctx.fillRect(px + 4, 0, 3, H);
  }

  if (variant % 2 === 0) {
    // Ancestral portraits + tall arched moonlit gothic window
    drawFramedPainting(ctx, 98, 108, 148, 174, 'portrait');
    drawFramedPainting(ctx, 766, 108, 148, 174, 'crest');

    // Arched gothic window in middle bay
    const wx = 424;
    const wy = 78;
    const ww = 168;
    const wh = 216;
    ctx.fillStyle = '#160e0a';
    ctx.beginPath();
    ctx.arc(wx + ww / 2, wy + ww / 2, ww / 2 + 12, Math.PI, Math.PI * 2);
    ctx.lineTo(wx + ww + 12, wy + wh + 10);
    ctx.lineTo(wx - 12, wy + wh + 10);
    ctx.closePath();
    ctx.fill();

    const moonWin = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    moonWin.addColorStop(0, '#0f1f38');
    moonWin.addColorStop(0.55, '#33537a');
    moonWin.addColorStop(1, '#1d324d');
    ctx.fillStyle = moonWin;
    ctx.beginPath();
    ctx.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, Math.PI * 2);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.lineTo(wx, wy + wh);
    ctx.closePath();
    ctx.fill();

    // Window mullions
    ctx.strokeStyle = '#18100b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy);
    ctx.lineTo(wx + ww / 2, wy + wh);
    ctx.moveTo(wx, wy + wh * 0.55);
    ctx.lineTo(wx + ww, wy + wh * 0.55);
    ctx.stroke();

    drawGlowSconce(ctx, 372, 185, 'rgba(255, 198, 118, 0.34)');
    drawGlowSconce(ctx, 642, 185, 'rgba(255, 198, 118, 0.34)');
  } else {
    // Built-in Victorian library bookshelves + framed moon painting
    const drawBookcase = (bx: number, bw: number) => {
      ctx.fillStyle = '#1c110b';
      ctx.fillRect(bx, 68, bw, 256);
      ctx.strokeStyle = '#3b2416';
      ctx.lineWidth = 6;
      ctx.strokeRect(bx, 68, bw, 256);
      const bookColors = ['#6b1d1d', '#1d3b2a', '#1e2f4d', '#5c4022', '#4a2344', '#78350f'];
      for (let sy = 114; sy <= 306; sy += 48) {
        ctx.fillStyle = '#2d1b11';
        ctx.fillRect(bx + 6, sy, bw - 12, 8);
        let cx = bx + 12;
        let bi = 0;
        while (cx < bx + bw - 22) {
          const bookW = 10 + ((bi * 7 + sy) % 8);
          const bookH = 26 + ((bi * 11 + sy) % 14);
          ctx.fillStyle = bookColors[(bi + sy) % bookColors.length];
          ctx.fillRect(cx, sy - bookH, bookW, bookH);
          ctx.fillStyle = 'rgba(234,179,8,0.35)';
          ctx.fillRect(cx + 1, sy - bookH + 5, bookW - 2, 2);
          cx += bookW + 2;
          bi++;
        }
      }
    };
    drawBookcase(58, 232);
    drawBookcase(726, 232);
    drawFramedPainting(ctx, 424, 108, 168, 174, 'moon');
    drawGlowSconce(ctx, 372, 185, 'rgba(255, 198, 118, 0.34)');
    drawGlowSconce(ctx, 642, 185, 'rgba(255, 198, 118, 0.34)');
  }

  const vig = ctx.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(0,0,0,0.46)');
  vig.addColorStop(0.2, 'rgba(0,0,0,0)');
  vig.addColorStop(0.84, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCastleInteriorWall(variant: number): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Ashlar stone blocks
  ctx.fillStyle = '#252932';
  ctx.fillRect(0, 0, W, H);

  const rowH = 36;
  for (let row = 0; row * rowH < H; row++) {
    const y = row * rowH;
    const offset = (row % 2) * 38;
    for (let x = -offset; x < W; x += 76) {
      const h = ((row * 13 + x * 7 + variant * 19) % 15) - 7;
      const c = 44 + h;
      ctx.fillStyle = `rgb(${c}, ${c + 3}, ${c + 9})`;
      ctx.fillRect(x + 2, y + 2, 72, rowH - 4);
    }
  }

  // Stone pillars / arches
  for (const px of [0, 326, 672, W - 30]) {
    ctx.fillStyle = '#1b1f27';
    ctx.fillRect(px, 0, 30, H);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(px + 4, 0, 4, H);
  }
  ctx.fillStyle = '#171a22';
  ctx.fillRect(0, 0, W, 30);
  ctx.fillRect(0, H - 22, W, 22);

  // Crimson & gold heraldic banners
  const drawBanner = (bx: number) => {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(bx + 6, 86, 92, 236);
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.moveTo(bx, 80);
    ctx.lineTo(bx + 92, 80);
    ctx.lineTo(bx + 92, 286);
    ctx.lineTo(bx + 46, 322);
    ctx.lineTo(bx, 286);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 4;
    ctx.stroke();
    // Gold emblem
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.moveTo(bx + 46, 134);
    ctx.lineTo(bx + 64, 178);
    ctx.lineTo(bx + 46, 222);
    ctx.lineTo(bx + 28, 178);
    ctx.closePath();
    ctx.fill();
  };

  if (variant % 2 === 0) {
    drawBanner(124);
    drawBanner(798);
    // Tall gothic stained-glass window in center
    const wx = 446;
    const wy = 78;
    const ww = 128;
    const wh = 228;
    const glass = ctx.createLinearGradient(wx, wy, wx, wy + wh);
    glass.addColorStop(0, '#312e81');
    glass.addColorStop(0.5, '#1e40af');
    glass.addColorStop(1, '#7c2d12');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, Math.PI * 2);
    ctx.lineTo(wx + ww, wy + wh);
    ctx.lineTo(wx, wy + wh);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 7;
    ctx.stroke();

    drawGlowSconce(ctx, 378, 190, 'rgba(255, 165, 65, 0.42)');
    drawGlowSconce(ctx, 646, 190, 'rgba(255, 165, 65, 0.42)');
  } else {
    drawFramedPainting(ctx, 434, 114, 152, 178, 'crest');
    drawGlowSconce(ctx, 174, 190, 'rgba(255, 165, 65, 0.42)');
    drawGlowSconce(ctx, 846, 190, 'rgba(255, 165, 65, 0.42)');
  }

  const vig = ctx.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(0,0,0,0.45)');
  vig.addColorStop(0.22, 'rgba(0,0,0,0)');
  vig.addColorStop(0.82, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.52)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createInteriorCeilingTexture(kind: InteriorKind): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const base = kind === 'interior-castle'
    ? [33, 36, 43]
    : kind === 'interior-mansion'
    ? [38, 28, 22]
    : [55, 35, 22];
  ctx.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
  ctx.fillRect(0, 0, S, S);

  // Continuous mottled material: no rafters, grid bands or diagonal strips.
  for (let i = 0; i < 5200; i++) {
    const x = hash2(i, 211, 6151, 1201 + base[0]) * S;
    const y = hash2(i, 263, 6151, 1301 + base[1]) * S;
    const tone = hash2(i, 307, 6151, 1409 + base[2]);
    ctx.fillStyle = tone > 0.5
      ? `rgba(255,240,220,${(0.012 + tone * 0.022).toFixed(3)})`
      : `rgba(5,4,3,${(0.018 + (1 - tone) * 0.028).toFixed(3)})`;
    ctx.fillRect(x, y, tone > 0.95 ? 2 : 1, tone > 0.95 ? 2 : 1);
  }

  const softShade = ctx.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.7);
  softShade.addColorStop(0, 'rgba(255,255,255,0.025)');
  softShade.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = softShade;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createInteriorFloorTexture(kind: InteriorKind): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  if (kind === 'interior-castle') {
    ctx.fillStyle = '#151820';
    ctx.fillRect(0, 0, S, S);
    const rows = 8;
    const rowH = S / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = r % 2 === 0 ? 0 : 48;
      for (let c = -1; c < 6; c++) {
        const x = c * 96 + offset;
        const tone = 34 + Math.floor(hash2(c + 10, r + 20, 7919, 311) * 18);
        ctx.fillStyle = `rgb(${tone}, ${tone + 3}, ${tone + 9})`;
        ctx.fillRect(x + 2, y + 2, 92, rowH - 4);
      }
    }
  } else {
    const isMansion = kind === 'interior-mansion';
    ctx.fillStyle = isMansion ? '#160e0a' : '#1e120b';
    ctx.fillRect(0, 0, S, S);
    const planks = 8;
    const pH = S / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * pH;
      const tone = (isMansion ? 38 : 52) + Math.floor(hash2(p, 7, 7919, 419) * 16);
      ctx.fillStyle = `rgb(${tone + 14}, ${Math.round(tone * 0.72)}, ${Math.round(tone * 0.44)})`;
      ctx.fillRect(0, y + 2, S, pH - 4);
      for (let g = 0; g < 10; g++) {
        const gy = y + 4 + (g / 10) * (pH - 8);
        ctx.fillStyle = g % 2 === 0 ? 'rgba(12,6,3,0.22)' : 'rgba(220,170,115,0.06)';
        ctx.fillRect(0, gy, S, 1.5);
      }
      const jointX = Math.floor(hash2(p, 19, 7919, 523) * 420) + 46;
      ctx.fillStyle = '#120905';
      ctx.fillRect(jointX, y + 2, 3, pH - 4);
    }
  }

  for (let i = 0; i < 3200; i++) {
    const x = hash2(i, 101, 6151, 809) * S;
    const y = hash2(i, 151, 6151, 907) * S;
    const tone = hash2(i, 199, 6151, 1009);
    ctx.fillStyle = tone > 0.5 ? 'rgba(255,235,210,0.025)' : 'rgba(4,4,4,0.045)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

export function getInteriorRoomMaterials(kind: InteriorKind): THREE.MeshBasicMaterial[] {
  const cached = interiorMaterialsCache.get(kind);
  if (cached) return cached;

  const makeWall = (variant: number) => createBlockInteriorWall(kind, variant);

  const wallA = makeWall(0);
  const wallB = makeWall(1);
  const ceilingTex = createInteriorCeilingTexture(kind);
  const floorTex = createInteriorFloorTexture(kind);

  // BoxGeometry material order: +x, -x, +y (ceiling), -y (floor), +z, -z
  const mats: THREE.MeshBasicMaterial[] = [
    new THREE.MeshBasicMaterial({ map: wallA, side: THREE.BackSide, fog: false }),
    new THREE.MeshBasicMaterial({ map: wallA, side: THREE.BackSide, fog: false }),
    new THREE.MeshBasicMaterial({ map: ceilingTex, side: THREE.BackSide, fog: false }),
    new THREE.MeshBasicMaterial({ map: floorTex, side: THREE.BackSide, fog: false }),
    new THREE.MeshBasicMaterial({ map: wallB, side: THREE.BackSide, fog: false }),
    new THREE.MeshBasicMaterial({ map: wallB, side: THREE.BackSide, fog: false }),
  ];

  interiorMaterialsCache.set(kind, mats);
  return mats;
}
