import * as THREE from 'three';

export interface ProceduralTexturePack {
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  stoneNormal: THREE.CanvasTexture;
  cobbleMap: THREE.CanvasTexture;
  cobbleBump: THREE.CanvasTexture;
  cobbleNormal: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  woodNormal: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  cliffMap: THREE.CanvasTexture;
  cliffBump: THREE.CanvasTexture;
  cliffNormal: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
  waterBump: THREE.CanvasTexture;
  lavaMap: THREE.CanvasTexture;
  lavaEmissiveMap: THREE.CanvasTexture;
  lavaBump: THREE.CanvasTexture;
  lavaNormal: THREE.CanvasTexture;
  snowMap: THREE.CanvasTexture;
  snowBump: THREE.CanvasTexture;
  snowNormal: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  sandBump: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  tableWoodMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  resinBump: THREE.CanvasTexture;
  chessStoneMap: THREE.CanvasTexture;
  chessStoneBump: THREE.CanvasTexture;
  emberMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeat = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a seamless tangent-space normal map from a grayscale height/bump canvas
 * using a periodic Sobel kernel so directional sunlight reveals crisp 3D relief.
 */
function heightCanvasToNormalMap(
  bumpCanvas: HTMLCanvasElement,
  strength: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = bumpCanvas.width;
  const h = bumpCanvas.height;
  const srcCtx = bumpCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;
  const [nC, nCtx] = makeCanvas(w);
  const dstImg = nCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.max(0, Math.min(255, Math.round((nx * invLen * 0.5 + 0.5) * 255)));
      dst[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * invLen * 0.5 + 0.5) * 255)));
      dst[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0);
  return finalizeTexture(nC, false, maxAnisotropy);
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function fbmTileable(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let i = 0; i < octaves; i++) {
    const x = u * freq;
    const y = v * freq;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const s = seed + i * 47;
    const a = hash2Periodic(x0, y0, freq, s);
    const b = hash2Periodic(x0 + 1, y0, freq, s);
    const c = hash2Periodic(x0, y0 + 1, freq, s);
    const d = hash2Periodic(x0 + 1, y0 + 1, freq, s);
    const val = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    sum += val * amp;
    norm += amp;
    amp *= 0.52;
    freq *= 2;
  }
  return sum / norm;
}

function voronoiPeriodic(
  u: number,
  v: number,
  pts: Array<{ x: number; y: number; shade: number }>
): { d1: number; d2: number; shade: number } {
  let d1 = 999;
  let d2 = 999;
  let bestShade = 0.5;
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    let dx = u - pt.x;
    let dy = v - pt.y;
    if (dx > 0.5) dx -= 1;
    else if (dx < -0.5) dx += 1;
    if (dy > 0.5) dy -= 1;
    else if (dy < -0.5) dy += 1;
    const dist = Math.hypot(dx, dy);
    if (dist < d1) {
      d2 = d1;
      d1 = dist;
      bestShade = pt.shade;
    } else if (dist < d2) {
      d2 = dist;
    }
  }
  return { d1, d2, shade: bestShade };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const rng = seededRand(42017);

  // 1. Natural Carved Dungeon Stone / Slate Rock (512x512, seamless Voronoi + fBM)
  const [stoneC, stoneCtx] = makeCanvas(512);
  const [stoneBC, stoneBCtx] = makeCanvas(512);
  const stoneImg = stoneCtx.createImageData(512, 512);
  const stoneBImg = stoneBCtx.createImageData(512, 512);

  const stonePts: Array<{ x: number; y: number; shade: number }> = [];
  for (let i = 0; i < 18; i++) {
    stonePts.push({ x: rng(), y: rng(), shade: rng() });
  }

  for (let y = 0; y < 512; y++) {
    const v = y / 512;
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const warpX = (fbmTileable(u, v, 4, 101, 3) - 0.5) * 0.048;
      const warpY = (fbmTileable(u + 0.37, v + 0.19, 4, 211, 3) - 0.5) * 0.048;
      const vor = voronoiPeriodic((u + warpX + 1) % 1, (v + warpY + 1) % 1, stonePts);
      const edge = vor.d2 - vor.d1;
      const crack = Math.max(0, Math.min(1, edge / 0.028)); // 0 in seam, 1 on slab face

      const macroRock = fbmTileable(u, v, 6, 313, 4);
      const microGrain = fbmTileable(u, v, 24, 419, 3);
      const strata = 0.5 + 0.5 * Math.sin((u * 3 + v * 2 + macroRock * 1.8) * Math.PI * 2);

      const slabTone = 82 + vor.shade * 46 + (macroRock - 0.5) * 44 + (microGrain - 0.5) * 28;
      const warm = (vor.shade - 0.45) * 20 + (strata - 0.5) * 12;
      // Deep weathered mortar/crevice between irregular stone slabs
      const creviceFactor = 0.24 + 0.76 * Math.pow(crack, 0.65);
      // Crisp bright chiseled bevel right next to crack
      const bevel = crack > 0.22 && crack < 0.74 ? (1 - Math.abs(crack - 0.46) / 0.26) * 24 : 0;

      const r = Math.max(18, Math.min(228, Math.round((slabTone + warm + bevel) * creviceFactor)));
      const g = Math.max(18, Math.min(228, Math.round((slabTone + warm * 0.48 + bevel) * creviceFactor)));
      const b = Math.max(20, Math.min(232, Math.round((slabTone - warm * 0.32 + 7 + bevel) * creviceFactor)));

      const idx = (y * 512 + x) * 4;
      stoneImg.data[idx] = r;
      stoneImg.data[idx + 1] = g;
      stoneImg.data[idx + 2] = b;
      stoneImg.data[idx + 3] = 255;

      const bv = Math.max(
        8,
        Math.min(252, Math.round((78 + macroRock * 95 + microGrain * 68) * (0.12 + 0.88 * crack)))
      );
      stoneBImg.data[idx] = bv;
      stoneBImg.data[idx + 1] = bv;
      stoneBImg.data[idx + 2] = bv;
      stoneBImg.data[idx + 3] = 255;
    }
  }
  stoneCtx.putImageData(stoneImg, 0, 0);
  stoneBCtx.putImageData(stoneBImg, 0, 0);

  const stoneMap = finalizeTexture(stoneC, true, maxAnisotropy);
  const stoneBump = finalizeTexture(stoneBC, false, maxAnisotropy);
  const stoneNormal = heightCanvasToNormalMap(stoneBC, 3.2, maxAnisotropy);

  // 2. Rustic Weathered Cobblestone Blocks (512x512)
  const [cobC, cobCtx] = makeCanvas(512);
  const [cobBC, cobBCtx] = makeCanvas(512);
  cobCtx.fillStyle = '#191817';
  cobCtx.fillRect(0, 0, 512, 512);
  cobBCtx.fillStyle = '#0e0e0e';
  cobBCtx.fillRect(0, 0, 512, 512);

  const cobRows = 6;
  const cobRowH = 512 / cobRows;
  for (let r = 0; r < cobRows; r++) {
    const sy = r * cobRowH;
    const widths = r % 2 === 0 ? [126, 148, 108, 130] : [96, 142, 134, 140];
    let sx = r % 2 === 0 ? 0 : -44;
    for (let c = 0; c < widths.length + 1; c++) {
      const cw = widths[c % widths.length];
      const drawBlock = (ox: number) => {
        const base = 92 + Math.floor(rng() * 58);
        const warmShift = (rng() - 0.35) * 38;
        const rCol = Math.max(45, Math.min(205, Math.round(base + warmShift * 0.9)));
        const gCol = Math.max(44, Math.min(200, Math.round(base + warmShift * 0.38)));
        const bCol = Math.max(42, Math.min(198, Math.round(base - warmShift * 0.38)));

        const g = cobCtx.createLinearGradient(ox, sy, ox + cw, sy + cobRowH);
        g.addColorStop(0, `rgb(${Math.min(235, rCol + 26)}, ${Math.min(230, gCol + 24)}, ${Math.min(225, bCol + 20)})`);
        g.addColorStop(0.55, `rgb(${rCol}, ${gCol}, ${bCol})`);
        g.addColorStop(1, `rgb(${Math.max(24, rCol - 32)}, ${Math.max(22, gCol - 30)}, ${Math.max(20, bCol - 28)})`);
        cobCtx.fillStyle = g;
        cobCtx.beginPath();
        cobCtx.roundRect(ox + 4.5, sy + 4.5, cw - 9, cobRowH - 9, 8);
        cobCtx.fill();

        // Top-left stone chisel edge highlight
        cobCtx.strokeStyle = 'rgba(248, 242, 232, 0.28)';
        cobCtx.lineWidth = 2.2;
        cobCtx.stroke();

        // Stone fracture lines inside block
        if (rng() > 0.38) {
          cobCtx.strokeStyle = 'rgba(22, 18, 14, 0.36)';
          cobCtx.lineWidth = 1.4;
          cobCtx.beginPath();
          const fx = ox + 14 + rng() * (cw - 28);
          const fy = sy + 12 + rng() * (cobRowH - 24);
          cobCtx.moveTo(fx, fy);
          cobCtx.lineTo(fx + (rng() - 0.5) * 36, fy + (rng() - 0.5) * 24);
          cobCtx.stroke();
        }

        const bg = cobBCtx.createRadialGradient(
          ox + cw / 2,
          sy + cobRowH / 2,
          4,
          ox + cw / 2,
          sy + cobRowH / 2,
          Math.max(cw, cobRowH) * 0.62
        );
        bg.addColorStop(0, '#f2f2f2');
        bg.addColorStop(0.68, '#b8b8b8');
        bg.addColorStop(1, '#343434');
        cobBCtx.fillStyle = bg;
        cobBCtx.beginPath();
        cobBCtx.roundRect(ox + 4.5, sy + 4.5, cw - 9, cobRowH - 9, 8);
        cobBCtx.fill();
      };
      drawBlock(sx);
      if (sx < 0) drawBlock(sx + 512);
      if (sx + cw > 512) drawBlock(sx - 512);
      sx += cw;
    }
    // Occasional mossy mortar fleck
    if (r % 2 === 1) {
      cobCtx.fillStyle = 'rgba(56, 86, 40, 0.58)';
      cobCtx.fillRect(rng() * 440, sy - 1.5, 28 + rng() * 42, 5.5);
    }
  }
  for (let i = 0; i < 4800; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const sz = 1.2 + rng() * 2.6;
    const light = rng() > 0.48;
    cobCtx.fillStyle = light ? 'rgba(245,240,232,0.12)' : 'rgba(14,12,10,0.18)';
    cobCtx.fillRect(px, py, sz, sz);
    cobBCtx.fillStyle = light ? 'rgba(235,235,235,0.2)' : 'rgba(38,38,38,0.2)';
    cobBCtx.fillRect(px, py, sz, sz);
  }
  const cobbleMap = finalizeTexture(cobC, true, maxAnisotropy);
  const cobbleBump = finalizeTexture(cobBC, false, maxAnisotropy);
  const cobbleNormal = heightCanvasToNormalMap(cobBC, 3.4, maxAnisotropy);

  // 3. Aged Rustic Oak Wood Planks with Staggered Joints, Knots & Weathering (512x512)
  const [woodC, woodCtx] = makeCanvas(512);
  const [woodBC, woodBCtx] = makeCanvas(512);
  woodCtx.fillStyle = '#1b0d05';
  woodCtx.fillRect(0, 0, 512, 512);
  woodBCtx.fillStyle = '#121212';
  woodBCtx.fillRect(0, 0, 512, 512);

  const plankCount = 5;
  const plankH = 512 / plankCount;
  const plankJointXs = [180, 390, 95, 310, 445];
  for (let p = 0; p < plankCount; p++) {
    const y = p * plankH;
    const h = plankH - 5;
    const tone = 92 + ((p * 23) % 34) - 10;
    const pg = woodCtx.createLinearGradient(0, y, 0, y + h);
    pg.addColorStop(0, `rgb(${tone + 44}, ${Math.round(tone * 0.94)}, ${Math.round(tone * 0.56)})`);
    pg.addColorStop(0.48, `rgb(${tone + 24}, ${Math.round(tone * 0.78)}, ${Math.round(tone * 0.44)})`);
    pg.addColorStop(1, `rgb(${Math.max(24, tone - 14)}, ${Math.round(tone * 0.54)}, ${Math.round(tone * 0.28)})`);
    woodCtx.fillStyle = pg;
    woodCtx.fillRect(0, y + 3.5, 512, h);

    woodBCtx.fillStyle = '#a8a8a8';
    woodBCtx.fillRect(0, y + 3.5, 512, h);

    // Rich organic wood grain fibers
    for (let g = 0; g < 38; g++) {
      const gy = y + 5 + (g / 38) * (h - 4);
      const dark = g % 3 !== 0;
      woodCtx.strokeStyle = dark ? 'rgba(28, 12, 4, 0.34)' : 'rgba(218, 166, 104, 0.22)';
      woodCtx.lineWidth = 1.2 + (g % 2) * 0.8;
      woodCtx.beginPath();
      woodCtx.moveTo(0, gy);
      woodCtx.bezierCurveTo(
        160,
        gy + Math.sin(g * 0.7 + p) * 4.5,
        340,
        gy - Math.cos(g * 0.6 + p) * 4.5,
        512,
        gy
      );
      woodCtx.stroke();

      woodBCtx.strokeStyle = dark ? '#646464' : '#cccccc';
      woodBCtx.lineWidth = 1.3;
      woodBCtx.beginPath();
      woodBCtx.moveTo(0, gy);
      woodBCtx.lineTo(512, gy);
      woodBCtx.stroke();
    }

    // Staggered vertical plank butt-joint with subtle brightness shift across seam
    const jx = plankJointXs[p];
    woodCtx.fillStyle = p % 2 === 0 ? 'rgba(255, 224, 178, 0.08)' : 'rgba(18, 8, 3, 0.14)';
    woodCtx.fillRect(jx, y + 3.5, 512 - jx, h);
    woodCtx.fillStyle = '#140903';
    woodCtx.fillRect(jx - 2, y + 3.5, 4.5, h);
    woodCtx.fillStyle = 'rgba(255, 218, 170, 0.16)';
    woodCtx.fillRect(jx + 2.5, y + 3.5, 1.8, h);
    woodBCtx.fillStyle = '#141414';
    woodBCtx.fillRect(jx - 2, y + 3.5, 4.5, h);

    // Realistic wood knot with concentric dark rings
    const kx = (jx + 150 + p * 67) % 440 + 36;
    const ky = y + 24 + ((p * 37) % Math.max(16, Math.floor(h - 44)));
    for (let ring = 4; ring >= 1; ring--) {
      woodCtx.strokeStyle = ring === 1 ? 'rgba(20, 9, 3, 0.88)' : 'rgba(40, 18, 7, 0.48)';
      woodCtx.lineWidth = ring === 1 ? 3 : 2;
      woodCtx.beginPath();
      woodCtx.ellipse(kx, ky, ring * 8, ring * 3.8, 0.12, 0, Math.PI * 2);
      woodCtx.stroke();
    }
    woodCtx.fillStyle = '#1a0c05';
    woodCtx.beginPath();
    woodCtx.ellipse(kx, ky, 4.5, 2.8, 0.12, 0, Math.PI * 2);
    woodCtx.fill();

    // Iron plank nails flanking the butt joint
    const nailXs = [jx - 14, jx + 14];
    for (const nx of nailXs) {
      const wnx = ((nx % 512) + 512) % 512;
      for (const ny of [y + 18, y + h - 14]) {
        woodCtx.fillStyle = '#151210';
        woodCtx.beginPath();
        woodCtx.arc(wnx, ny, 3.8, 0, Math.PI * 2);
        woodCtx.fill();
        woodBCtx.fillStyle = '#e5e5e5';
        woodBCtx.beginPath();
        woodBCtx.arc(wnx, ny, 3.8, 0, Math.PI * 2);
        woodBCtx.fill();
      }
    }

    // Deep beveled horizontal plank seam
    woodCtx.fillStyle = '#120803';
    woodCtx.fillRect(0, y, 512, 5.5);
    woodCtx.fillStyle = 'rgba(255, 218, 170, 0.16)';
    woodCtx.fillRect(0, y + 5.5, 512, 2);
    woodBCtx.fillStyle = '#101010';
    woodBCtx.fillRect(0, y, 512, 5.5);
  }
  const woodMap = finalizeTexture(woodC, true, maxAnisotropy);
  const woodBump = finalizeTexture(woodBC, false, maxAnisotropy);
  const woodNormal = heightCanvasToNormalMap(woodBC, 2.8, maxAnisotropy);

  // 4. Rich Painterly Meadow Grass with Earth Pockets, Clover & Multi-Scale Turf Relief (512x512)
  const [grassC, grassCtx] = makeCanvas(512);
  const [grassBC, grassBCtx] = makeCanvas(512);
  const grassImg = grassCtx.createImageData(512, 512);
  const grassBImg = grassBCtx.createImageData(512, 512);

  for (let y = 0; y < 512; y++) {
    const v = y / 512;
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const macro = fbmTileable(u, v, 4, 907, 4);
      const meso = fbmTileable(u + 0.17, v + 0.43, 12, 1013, 4);
      const micro = fbmTileable(u, v, 36, 1109, 3);
      const dryMask = Math.max(0, Math.min(1, (macro - 0.56) * 3.4));
      const soilMask = Math.max(0, Math.min(1, (0.34 - meso) * 3.2)) * (0.4 + 0.6 * macro);

      // Base lush meadow green (deep moss -> sunlit spring green)
      let r = 42 + meso * 46 + micro * 24;
      let g = 88 + meso * 68 + micro * 32;
      let b = 22 + meso * 22 + micro * 12;

      // Sun-warmed olive / dry meadow grass patches
      r = r * (1 - dryMask * 0.55) + (136 + micro * 28) * (dryMask * 0.55);
      g = g * (1 - dryMask * 0.42) + (128 + micro * 24) * (dryMask * 0.42);
      b = b * (1 - dryMask * 0.45) + (48 + micro * 18) * (dryMask * 0.45);

      // Natural dark earth/turf pockets peeking between grass clumps
      r = r * (1 - soilMask * 0.62) + (68 + micro * 20) * (soilMask * 0.62);
      g = g * (1 - soilMask * 0.68) + (54 + micro * 16) * (soilMask * 0.68);
      b = b * (1 - soilMask * 0.55) + (32 + micro * 12) * (soilMask * 0.55);

      const idx = (y * 512 + x) * 4;
      grassImg.data[idx] = Math.max(18, Math.min(220, Math.round(r)));
      grassImg.data[idx + 1] = Math.max(26, Math.min(230, Math.round(g)));
      grassImg.data[idx + 2] = Math.max(14, Math.min(150, Math.round(b)));
      grassImg.data[idx + 3] = 255;

      // Multi-scale turf height field (clumps raised, soil pockets recessed)
      const hVal = Math.max(
        12,
        Math.min(248, Math.round((70 + meso * 115 + micro * 65) * (1 - soilMask * 0.55)))
      );
      grassBImg.data[idx] = hVal;
      grassBImg.data[idx + 1] = hVal;
      grassBImg.data[idx + 2] = hVal;
      grassBImg.data[idx + 3] = 255;
    }
  }
  grassCtx.putImageData(grassImg, 0, 0);
  grassBCtx.putImageData(grassBImg, 0, 0);

  // Layered painterly grass tufts & clover clusters (wrapped seamlessly)
  for (let i = 0; i < 4200; i++) {
    const gx = rng() * 512;
    const gy = rng() * 512;
    const kind = rng();
    const len = 5 + rng() * 9;
    const dx = (rng() - 0.5) * 7;
    if (kind > 0.72) {
      // Golden sunlit blade tip
      const v = 138 + Math.floor(rng() * 52);
      grassCtx.strokeStyle = `rgba(${v}, ${Math.round(v * 0.92)}, ${Math.round(v * 0.42)}, 0.72)`;
    } else if (kind > 0.28) {
      // Vibrant sunlit green blade
      const v = 108 + Math.floor(rng() * 72);
      grassCtx.strokeStyle = `rgba(${Math.round(v * 0.56)}, ${v}, ${Math.round(v * 0.28)}, 0.75)`;
    } else {
      // Deep shaded under-blade for contrast
      grassCtx.strokeStyle = 'rgba(22, 46, 14, 0.62)';
    }
    grassCtx.lineWidth = 1.6 + rng() * 0.9;
    grassCtx.beginPath();
    grassCtx.moveTo(gx, gy);
    grassCtx.lineTo(gx + dx, gy - len);
    grassCtx.stroke();

    const bv = kind > 0.28 ? 175 + Math.floor(rng() * 75) : 55 + Math.floor(rng() * 45);
    grassBCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    grassBCtx.lineWidth = 2.0;
    grassBCtx.beginPath();
    grassBCtx.moveTo(gx, gy);
    grassBCtx.lineTo(gx + dx, gy - len);
    grassBCtx.stroke();
  }
  const grassMap = finalizeTexture(grassC, true, maxAnisotropy);
  const grassBump = finalizeTexture(grassBC, false, maxAnisotropy);
  const grassNormal = heightCanvasToNormalMap(grassBC, 2.4, maxAnisotropy);

  // 5. Stratified Cliff Masonry for Elevated Blocks (512x512)
  const [cliffC, cliffCtx] = makeCanvas(512);
  const [cliffBC, cliffBCtx] = makeCanvas(512);
  cliffCtx.fillStyle = '#181c24';
  cliffCtx.fillRect(0, 0, 512, 512);
  cliffBCtx.fillStyle = '#141414';
  cliffBCtx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 4; row++) {
    const ry = row * 128;
    const offset = row % 2 === 0 ? 0 : 64;
    for (let col = -1; col < 5; col++) {
      const rx = col * 128 + offset;
      const tone = 58 + ((row * 17 + (col + 2) * 23) % 34);
      cliffCtx.fillStyle = `rgb(${tone}, ${tone + 5}, ${tone + 12})`;
      cliffCtx.beginPath();
      cliffCtx.roundRect(rx + 5, ry + 5, 118, 118, 8);
      cliffCtx.fill();
      cliffCtx.strokeStyle = 'rgba(215,225,240,0.18)';
      cliffCtx.lineWidth = 2.2;
      cliffCtx.stroke();

      cliffBCtx.fillStyle = `rgb(${155 + ((row * 13 + col * 7) % 55)}, ${155 + ((row * 13 + col * 7) % 55)}, ${155 + ((row * 13 + col * 7) % 55)})`;
      cliffBCtx.beginPath();
      cliffBCtx.roundRect(rx + 5, ry + 5, 118, 118, 8);
      cliffBCtx.fill();
    }
  }
  const cliffMap = finalizeTexture(cliffC, true, maxAnisotropy);
  const cliffBump = finalizeTexture(cliffBC, false, maxAnisotropy);
  const cliffNormal = heightCanvasToNormalMap(cliffBC, 3.0, maxAnisotropy);

  // 6. Deep Ocean / River Water Ripples (512x512)
  const [watC, watCtx] = makeCanvas(512);
  const [watBC, watBCtx] = makeCanvas(512);
  const watImg = watCtx.createImageData(512, 512);
  const watBImg = watBCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const v = (y / 512) * Math.PI * 2;
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const w1 = Math.sin(u * 4 + Math.sin(v * 3) * 1.4);
      const w2 = Math.cos(v * 6 - Math.sin(u * 5) * 1.1);
      const w3 = Math.sin((u + v) * 9) * 0.45 + Math.cos((u * 2 - v * 3) * 5) * 0.35;
      const crest = Math.max(0, Math.min(1, 0.5 + (w1 * 0.38 + w2 * 0.34 + w3 * 0.28) * 0.55));
      const spec = Math.pow(crest, 4.5);
      const idx = (y * 512 + x) * 4;
      watImg.data[idx] = Math.min(255, Math.round(14 + crest * 34 + spec * 120));
      watImg.data[idx + 1] = Math.min(255, Math.round(58 + crest * 76 + spec * 125));
      watImg.data[idx + 2] = Math.min(255, Math.round(108 + crest * 92 + spec * 110));
      watImg.data[idx + 3] = 255;

      const bv = Math.round(crest * 255);
      watBImg.data[idx] = bv;
      watBImg.data[idx + 1] = bv;
      watBImg.data[idx + 2] = bv;
      watBImg.data[idx + 3] = 255;
    }
  }
  watCtx.putImageData(watImg, 0, 0);
  watBCtx.putImageData(watBImg, 0, 0);
  const waterMap = finalizeTexture(watC, true, maxAnisotropy);
  const waterBump = finalizeTexture(watBC, false, maxAnisotropy);

  // 6b. Volcanic Basalt Plates & Incandescent Molten Magma Veins (512x512, Voronoi + fBM)
  const [lavaC, lavaCtx] = makeCanvas(512);
  const [lavaEC, lavaECtx] = makeCanvas(512);
  const [lavaBC, lavaBCtx] = makeCanvas(512);
  const lavaImg = lavaCtx.createImageData(512, 512);
  const lavaEImg = lavaECtx.createImageData(512, 512);
  const lavaBImg = lavaBCtx.createImageData(512, 512);

  const lavaPts: Array<{ x: number; y: number; shade: number }> = [];
  for (let i = 0; i < 20; i++) {
    lavaPts.push({ x: rng(), y: rng(), shade: rng() });
  }
  const subLavaPts: Array<{ x: number; y: number; shade: number }> = [];
  for (let i = 0; i < 38; i++) {
    subLavaPts.push({ x: rng(), y: rng(), shade: rng() });
  }

  for (let y = 0; y < 512; y++) {
    const v = y / 512;
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const warpX = (fbmTileable(u, v, 5, 601, 3) - 0.5) * 0.11;
      const warpY = (fbmTileable(u + 0.41, v + 0.23, 5, 709, 3) - 0.5) * 0.11;
      const wu = (u + warpX + 1) % 1;
      const wv = (v + warpY + 1) % 1;

      const mainVor = voronoiPeriodic(wu, wv, lavaPts);
      const subVor = voronoiPeriodic(wu, wv, subLavaPts);
      const mainEdge = mainVor.d2 - mainVor.d1;
      const subEdge = subVor.d2 - subVor.d1;

      // Primary molten magma rivers + fine secondary glowing fissures
      const mainHeat = Math.max(0, Math.min(1, 1 - mainEdge / 0.052));
      const subHeat = Math.max(0, Math.min(1, 1 - subEdge / 0.017)) * 0.72;
      const heat = Math.max(mainHeat, subHeat);
      const hot = Math.pow(heat, 1.45);
      const core = Math.pow(heat, 3.6);

      const crustRough = fbmTileable(u, v, 16, 823, 4);
      const idx = (y * 512 + x) * 4;

      if (hot > 0.04) {
        // Blazing magma temperature ramp: deep red -> bright orange -> incandescent yellow-white
        const mr = Math.min(255, Math.round(95 + hot * 165 + core * 30));
        const mg = Math.min(255, Math.round(hot * 118 + core * 145));
        const mb = Math.min(255, Math.round(core * 140));
        lavaImg.data[idx] = mr;
        lavaImg.data[idx + 1] = mg;
        lavaImg.data[idx + 2] = mb;
        lavaEImg.data[idx] = mr;
        lavaEImg.data[idx + 1] = mg;
        lavaEImg.data[idx + 2] = mb;
      } else {
        // Matte cooled dark volcanic basalt crust (emissive = 0 so it stays jet-dark!)
        const c = Math.round(18 + crustRough * 26 + mainVor.shade * 10);
        lavaImg.data[idx] = c + 4;
        lavaImg.data[idx + 1] = c;
        lavaImg.data[idx + 2] = c + 1;
        lavaEImg.data[idx] = 0;
        lavaEImg.data[idx + 1] = 0;
        lavaEImg.data[idx + 2] = 0;
      }
      lavaImg.data[idx + 3] = 255;
      lavaEImg.data[idx + 3] = 255;

      // Raised jagged basalt plates, recessed magma channels
      const bv = Math.round((1 - hot) * (120 + crustRough * 125));
      lavaBImg.data[idx] = bv;
      lavaBImg.data[idx + 1] = bv;
      lavaBImg.data[idx + 2] = bv;
      lavaBImg.data[idx + 3] = 255;
    }
  }
  lavaCtx.putImageData(lavaImg, 0, 0);
  lavaECtx.putImageData(lavaEImg, 0, 0);
  lavaBCtx.putImageData(lavaBImg, 0, 0);
  const lavaMap = finalizeTexture(lavaC, true, maxAnisotropy);
  const lavaEmissiveMap = finalizeTexture(lavaEC, true, maxAnisotropy);
  const lavaBump = finalizeTexture(lavaBC, false, maxAnisotropy);
  const lavaNormal = heightCanvasToNormalMap(lavaBC, 3.0, maxAnisotropy);

  // 6c. Crisp Winter Powder Snow with Sculpted Wind-Drift Ripples & Glacial Troughs (512x512)
  const [snowC, snowCtx] = makeCanvas(512);
  const [snowBC, snowBCtx] = makeCanvas(512);
  const snowImg = snowCtx.createImageData(512, 512);
  const snowBImg = snowBCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const vNorm = y / 512;
    const v = vNorm * Math.PI * 2;
    for (let x = 0; x < 512; x++) {
      const uNorm = x / 512;
      const u = uNorm * Math.PI * 2;
      const macro = fbmTileable(uNorm, vNorm, 5, 1301, 4);
      const grain = fbmTileable(uNorm, vNorm, 28, 1409, 3);
      const rawDrift =
        0.5 +
        0.28 * Math.sin(u * 2 + Math.sin(v * 2) * 1.1 + macro * 1.6) +
        0.18 * Math.cos(v * 3 + Math.sin(u * 3) * 0.8) +
        0.10 * Math.sin((u + v) * 6);
      const drift = Math.max(0, Math.min(1, rawDrift * 0.78 + macro * 0.22));
      const sparkle = rng() > 0.988 ? 22 : 0;
      const idx = (y * 512 + x) * 4;
      // Deeper cool ice-blue troughs so snow texture never blows out to flat white under sunny light
      snowImg.data[idx] = Math.min(246, Math.round(146 + drift * 78 + (grain - 0.5) * 18 + sparkle));
      snowImg.data[idx + 1] = Math.min(248, Math.round(168 + drift * 66 + (grain - 0.5) * 16 + sparkle));
      snowImg.data[idx + 2] = Math.min(254, Math.round(196 + drift * 50 + (grain - 0.5) * 14 + sparkle));
      snowImg.data[idx + 3] = 255;

      const bv = Math.max(12, Math.min(250, Math.round(35 + drift * 185 + (grain - 0.5) * 44)));
      snowBImg.data[idx] = bv;
      snowBImg.data[idx + 1] = bv;
      snowBImg.data[idx + 2] = bv;
      snowBImg.data[idx + 3] = 255;
    }
  }
  snowCtx.putImageData(snowImg, 0, 0);
  snowBCtx.putImageData(snowBImg, 0, 0);
  const snowMap = finalizeTexture(snowC, true, maxAnisotropy);
  const snowBump = finalizeTexture(snowBC, false, maxAnisotropy);
  const snowNormal = heightCanvasToNormalMap(snowBC, 2.2, maxAnisotropy);

  // 6d. Sculpted Warm Desert / Beach Sand with Ripples, Grain & Coastal Pebbles (512x512)
  const [sandC, sandCtx] = makeCanvas(512);
  const [sandBC, sandBCtx] = makeCanvas(512);
  const sandImg = sandCtx.createImageData(512, 512);
  const sandBImg = sandBCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const vNorm = y / 512;
    const v = vNorm * Math.PI * 2;
    for (let x = 0; x < 512; x++) {
      const uNorm = x / 512;
      const u = uNorm * Math.PI * 2;
      const macro = fbmTileable(uNorm, vNorm, 5, 1601, 4);
      const grain = fbmTileable(uNorm, vNorm, 32, 1709, 3);
      const phase = v * 6 + Math.sin(u * 2 + macro * 2.2) * 1.35;
      // Asymmetric wind-sculpted sand ripple profile (steep lee side, gentle windward crest)
      const wave = 0.5 + 0.34 * Math.sin(phase) + 0.14 * Math.sin(phase * 2 - 0.5);
      const k = Math.max(0, Math.min(1, wave * 0.72 + macro * 0.28 + (grain - 0.5) * 0.24));
      const idx = (y * 512 + x) * 4;
      sandImg.data[idx] = Math.max(88, Math.min(235, Math.round(136 + k * 84 + (grain - 0.5) * 24)));
      sandImg.data[idx + 1] = Math.max(66, Math.min(205, Math.round(104 + k * 74 + (grain - 0.5) * 20)));
      sandImg.data[idx + 2] = Math.max(38, Math.min(148, Math.round(62 + k * 54 + (grain - 0.5) * 16)));
      sandImg.data[idx + 3] = 255;

      const bv = Math.max(10, Math.min(250, Math.round(28 + k * 195 + (grain - 0.5) * 46)));
      sandBImg.data[idx] = bv;
      sandBImg.data[idx + 1] = bv;
      sandBImg.data[idx + 2] = bv;
      sandBImg.data[idx + 3] = 255;
    }
  }
  sandCtx.putImageData(sandImg, 0, 0);
  sandBCtx.putImageData(sandBImg, 0, 0);

  // Subtle embedded pebbles & shell flecks so sand stays rich close-up and from above
  for (let i = 0; i < 420; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const rx = 1.6 + rng() * 3.4;
    const ry = 1.2 + rng() * 2.4;
    const ang = rng() * Math.PI;
    const light = rng() > 0.58;
    const drawPebble = (ox: number, oy: number) => {
      sandCtx.fillStyle = light ? 'rgba(236, 218, 178, 0.72)' : 'rgba(98, 72, 44, 0.58)';
      sandCtx.beginPath();
      sandCtx.ellipse(ox, oy, rx, ry, ang, 0, Math.PI * 2);
      sandCtx.fill();
      sandBCtx.fillStyle = light ? '#f0f0f0' : '#d2d2d2';
      sandBCtx.beginPath();
      sandBCtx.ellipse(ox, oy, rx, ry, ang, 0, Math.PI * 2);
      sandBCtx.fill();
    };
    drawPebble(px, py);
    if (px < rx + 2) drawPebble(px + 512, py);
    if (px > 512 - rx - 2) drawPebble(px - 512, py);
    if (py < ry + 2) drawPebble(px, py + 512);
    if (py > 512 - ry - 2) drawPebble(px, py - 512);
  }
  const sandMap = finalizeTexture(sandC, true, maxAnisotropy);
  const sandBump = finalizeTexture(sandBC, false, maxAnisotropy);
  const sandNormal = heightCanvasToNormalMap(sandBC, 2.5, maxAnisotropy);

  // 7. Rich Walnut Tabletop Frame (512x512)
  const [tabC, tabCtx] = makeCanvas(512);
  tabCtx.fillStyle = '#24160e';
  tabCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 120; i++) {
    tabCtx.fillStyle = i % 2 === 0 ? 'rgba(66, 40, 24, 0.34)' : 'rgba(16, 9, 5, 0.38)';
    tabCtx.fillRect(0, i * 4.3, 512, 3);
  }
  const tableWoodMap = finalizeTexture(tabC, true, maxAnisotropy, 3);

  // 8. Soft Radial Contact Shadow
  const [shC, shCtx] = makeCanvas(128);
  const shGrad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  shGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shC);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  // 9. Fine 3D-Print Micro-Layer Bump
  const [resC, resCtx] = makeCanvas(128);
  resCtx.fillStyle = '#808080';
  resCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    resCtx.fillStyle = y % 4 === 0 ? '#8c8c8c' : '#747474';
    resCtx.fillRect(0, y, 128, 1);
  }
  const resinBump = finalizeTexture(resC, false, maxAnisotropy, 4);

  // 9b. Honed Gray Chess-Stone (Granite / Limestone Marble 512x512)
  const [csC, csCtx] = makeCanvas(512);
  const [csBC, csBCtx] = makeCanvas(512);
  csCtx.fillStyle = '#a2a7af';
  csCtx.fillRect(0, 0, 512, 512);
  csBCtx.fillStyle = '#808080';
  csBCtx.fillRect(0, 0, 512, 512);

  // Soft cloudy mineral variations (keeps neutral chess-stone gray tone)
  for (let i = 0; i < 60; i++) {
    const cx = rng() * 512;
    const cy = rng() * 512;
    const rad = 28 + rng() * 75;
    const shade = rng() > 0.5 ? 'rgba(202, 207, 214, 0.14)' : 'rgba(112, 117, 126, 0.14)';
    const g = csCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    g.addColorStop(0, shade);
    g.addColorStop(1, 'rgba(162, 167, 175, 0)');
    csCtx.fillStyle = g;
    csCtx.beginPath();
    csCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    csCtx.fill();
  }

  // Subtle carved stone veins
  for (let v = 0; v < 14; v++) {
    let vx = rng() * 512;
    let vy = rng() * 512;
    const lightVein = v % 3 === 0;
    csCtx.strokeStyle = lightVein ? 'rgba(218, 223, 230, 0.16)' : 'rgba(84, 89, 98, 0.14)';
    csCtx.lineWidth = 1.2 + rng() * 1.4;
    csBCtx.strokeStyle = lightVein ? '#949494' : '#6c6c6c';
    csBCtx.lineWidth = 1.4;
    csCtx.beginPath();
    csBCtx.beginPath();
    csCtx.moveTo(vx, vy);
    csBCtx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (rng() - 0.5) * 90;
      vy += (rng() - 0.5) * 90;
      csCtx.lineTo(vx, vy);
      csBCtx.lineTo(vx, vy);
    }
    csCtx.stroke();
    csBCtx.stroke();
  }

  // Fine mineral grain speckles
  for (let i = 0; i < 4800; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const sz = 1 + rng() * 2.2;
    const light = rng() > 0.48;
    csCtx.fillStyle = light ? 'rgba(220, 224, 230, 0.09)' : 'rgba(65, 70, 78, 0.09)';
    csCtx.fillRect(px, py, sz, sz);
    csBCtx.fillStyle = light ? 'rgba(180, 180, 180, 0.16)' : 'rgba(90, 90, 90, 0.16)';
    csBCtx.fillRect(px, py, sz, sz);
  }
  const chessStoneMap = finalizeTexture(csC, true, maxAnisotropy);
  const chessStoneBump = finalizeTexture(csBC, false, maxAnisotropy);

  // 10. Atmospheric Ember / Dust Sprite
  const [embC, embCtx] = makeCanvas(64);
  const embGrad = embCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  embGrad.addColorStop(0, 'rgba(255, 226, 165, 1)');
  embGrad.addColorStop(0.45, 'rgba(255, 155, 65, 0.55)');
  embGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
  embCtx.fillStyle = embGrad;
  embCtx.fillRect(0, 0, 64, 64);
  const emberMap = new THREE.CanvasTexture(embC);
  emberMap.colorSpace = THREE.SRGBColorSpace;
  emberMap.needsUpdate = true;

  return {
    stoneMap,
    stoneBump,
    stoneNormal,
    cobbleMap,
    cobbleBump,
    cobbleNormal,
    woodMap,
    woodBump,
    woodNormal,
    grassMap,
    grassBump,
    grassNormal,
    cliffMap,
    cliffBump,
    cliffNormal,
    waterMap,
    waterBump,
    lavaMap,
    lavaEmissiveMap,
    lavaBump,
    lavaNormal,
    snowMap,
    snowBump,
    snowNormal,
    sandMap,
    sandBump,
    sandNormal,
    tableWoodMap,
    contactShadowMap,
    resinBump,
    chessStoneMap,
    chessStoneBump,
    emberMap,
    dispose: () => {
      stoneMap.dispose();
      stoneBump.dispose();
      stoneNormal.dispose();
      cobbleMap.dispose();
      cobbleBump.dispose();
      cobbleNormal.dispose();
      woodMap.dispose();
      woodBump.dispose();
      woodNormal.dispose();
      grassMap.dispose();
      grassBump.dispose();
      grassNormal.dispose();
      cliffMap.dispose();
      cliffBump.dispose();
      cliffNormal.dispose();
      waterMap.dispose();
      waterBump.dispose();
      lavaMap.dispose();
      lavaEmissiveMap.dispose();
      lavaBump.dispose();
      lavaNormal.dispose();
      snowMap.dispose();
      snowBump.dispose();
      snowNormal.dispose();
      sandMap.dispose();
      sandBump.dispose();
      sandNormal.dispose();
      tableWoodMap.dispose();
      contactShadowMap.dispose();
      resinBump.dispose();
      chessStoneMap.dispose();
      chessStoneBump.dispose();
      emberMap.dispose();
    },
  };
}
