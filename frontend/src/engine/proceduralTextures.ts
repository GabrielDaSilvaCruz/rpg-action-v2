import * as THREE from 'three';

export interface ProceduralTexturePack {
  stoneMap: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  cobbleMap: THREE.CanvasTexture;
  cobbleBump: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  cliffMap: THREE.CanvasTexture;
  cliffBump: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
  waterBump: THREE.CanvasTexture;
  lavaMap: THREE.CanvasTexture;
  lavaEmissiveMap: THREE.CanvasTexture;
  lavaBump: THREE.CanvasTexture;
  snowMap: THREE.CanvasTexture;
  snowBump: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  sandBump: THREE.CanvasTexture;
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
  for (let i = 0; i < 14; i++) {
    stonePts.push({ x: rng(), y: rng(), shade: rng() });
  }

  for (let y = 0; y < 512; y++) {
    const v = y / 512;
    for (let x = 0; x < 512; x++) {
      const u = x / 512;
      const warpX = (fbmTileable(u, v, 4, 101, 3) - 0.5) * 0.055;
      const warpY = (fbmTileable(u + 0.37, v + 0.19, 4, 211, 3) - 0.5) * 0.055;
      const vor = voronoiPeriodic((u + warpX + 1) % 1, (v + warpY + 1) % 1, stonePts);
      const edge = vor.d2 - vor.d1;
      const crack = Math.max(0, Math.min(1, edge / 0.024)); // 0 in seam, 1 on slab face

      const macroRock = fbmTileable(u, v, 6, 313, 4);
      const microGrain = fbmTileable(u, v, 24, 419, 3);
      const strata = 0.5 + 0.5 * Math.sin((u * 3 + v * 2 + macroRock * 1.6) * Math.PI * 2);

      const slabTone = 86 + vor.shade * 28 + (macroRock - 0.5) * 34 + (microGrain - 0.5) * 20;
      const warm = (vor.shade - 0.45) * 14 + (strata - 0.5) * 8;
      // Dark weathered mortar/crevice between irregular stone slabs
      const creviceFactor = 0.42 + 0.58 * Math.pow(crack, 0.55);
      // Slight bright bevel right next to crack
      const bevel = crack > 0.25 && crack < 0.72 ? (1 - Math.abs(crack - 0.48) / 0.24) * 14 : 0;

      const r = Math.max(24, Math.min(220, Math.round((slabTone + warm + bevel) * creviceFactor)));
      const g = Math.max(24, Math.min(220, Math.round((slabTone + warm * 0.45 + bevel) * creviceFactor)));
      const b = Math.max(26, Math.min(225, Math.round((slabTone - warm * 0.35 + 6 + bevel) * creviceFactor)));

      const idx = (y * 512 + x) * 4;
      stoneImg.data[idx] = r;
      stoneImg.data[idx + 1] = g;
      stoneImg.data[idx + 2] = b;
      stoneImg.data[idx + 3] = 255;

      const bv = Math.max(
        18,
        Math.min(248, Math.round((95 + macroRock * 80 + microGrain * 55) * (0.22 + 0.78 * crack)))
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

  // 2. Rustic Weathered Cobblestone Blocks (512x512)
  const [cobC, cobCtx] = makeCanvas(512);
  const [cobBC, cobBCtx] = makeCanvas(512);
  cobCtx.fillStyle = '#242322';
  cobCtx.fillRect(0, 0, 512, 512);
  cobBCtx.fillStyle = '#181818';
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
        const base = 104 + Math.floor(rng() * 38);
        const warmShift = (rng() - 0.35) * 26;
        const rCol = Math.round(base + warmShift * 0.85);
        const gCol = Math.round(base + warmShift * 0.35);
        const bCol = Math.round(base - warmShift * 0.35);

        const g = cobCtx.createLinearGradient(ox, sy, ox + cw, sy + cobRowH);
        g.addColorStop(0, `rgb(${rCol + 18}, ${gCol + 16}, ${bCol + 14})`);
        g.addColorStop(0.55, `rgb(${rCol}, ${gCol}, ${bCol})`);
        g.addColorStop(1, `rgb(${rCol - 22}, ${gCol - 20}, ${bCol - 18})`);
        cobCtx.fillStyle = g;
        cobCtx.beginPath();
        cobCtx.roundRect(ox + 3.5, sy + 3.5, cw - 7, cobRowH - 7, 7);
        cobCtx.fill();

        // Top-left stone chisel edge highlight
        cobCtx.strokeStyle = 'rgba(245, 240, 232, 0.22)';
        cobCtx.lineWidth = 2;
        cobCtx.stroke();

        // Subtle stone fracture lines inside block
        if (rng() > 0.45) {
          cobCtx.strokeStyle = 'rgba(30, 26, 22, 0.28)';
          cobCtx.lineWidth = 1.2;
          cobCtx.beginPath();
          const fx = ox + 14 + rng() * (cw - 28);
          const fy = sy + 12 + rng() * (cobRowH - 24);
          cobCtx.moveTo(fx, fy);
          cobCtx.lineTo(fx + (rng() - 0.5) * 32, fy + (rng() - 0.5) * 22);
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
        bg.addColorStop(0, '#e2e2e2');
        bg.addColorStop(0.72, '#aeaeae');
        bg.addColorStop(1, '#484848');
        cobBCtx.fillStyle = bg;
        cobBCtx.beginPath();
        cobBCtx.roundRect(ox + 3.5, sy + 3.5, cw - 7, cobRowH - 7, 7);
        cobBCtx.fill();
      };
      drawBlock(sx);
      if (sx < 0) drawBlock(sx + 512);
      if (sx + cw > 512) drawBlock(sx - 512);
      sx += cw;
    }
    // Occasional mossy mortar fleck
    if (r % 2 === 1) {
      cobCtx.fillStyle = 'rgba(54, 78, 42, 0.45)';
      cobCtx.fillRect(rng() * 440, sy - 1, 24 + rng() * 36, 4);
    }
  }
  for (let i = 0; i < 4200; i++) {
    const px = rng() * 512;
    const py = rng() * 512;
    const sz = 1 + rng() * 2.4;
    const light = rng() > 0.48;
    cobCtx.fillStyle = light ? 'rgba(240,236,228,0.09)' : 'rgba(18,16,14,0.14)';
    cobCtx.fillRect(px, py, sz, sz);
    cobBCtx.fillStyle = light ? 'rgba(220,220,220,0.16)' : 'rgba(48,48,48,0.16)';
    cobBCtx.fillRect(px, py, sz, sz);
  }
  const cobbleMap = finalizeTexture(cobC, true, maxAnisotropy);
  const cobbleBump = finalizeTexture(cobBC, false, maxAnisotropy);

  // 3. Aged Rustic Oak Wood Planks with Knots & Weathering (512x512)
  const [woodC, woodCtx] = makeCanvas(512);
  const [woodBC, woodBCtx] = makeCanvas(512);
  woodCtx.fillStyle = '#24140a';
  woodCtx.fillRect(0, 0, 512, 512);
  woodBCtx.fillStyle = '#1e1e1e';
  woodBCtx.fillRect(0, 0, 512, 512);

  for (let p = 0; p < 4; p++) {
    const y = p * 128;
    const tone = 98 + (p % 2) * 16 - (p === 2 ? 10 : 0);
    const pg = woodCtx.createLinearGradient(0, y, 0, y + 124);
    pg.addColorStop(0, `rgb(${tone + 34}, ${Math.round(tone * 0.86)}, ${Math.round(tone * 0.54)})`);
    pg.addColorStop(0.45, `rgb(${tone + 18}, ${Math.round(tone * 0.72)}, ${Math.round(tone * 0.44)})`);
    pg.addColorStop(1, `rgb(${tone - 8}, ${Math.round(tone * 0.54)}, ${Math.round(tone * 0.31)})`);
    woodCtx.fillStyle = pg;
    woodCtx.fillRect(0, y + 3, 512, 121);

    woodBCtx.fillStyle = '#9c9c9c';
    woodBCtx.fillRect(0, y + 3, 512, 121);

    // Rich organic wood grain fibers
    for (let g = 0; g < 46; g++) {
      const gy = y + 5 + g * 2.55;
      const dark = g % 3 !== 0;
      woodCtx.strokeStyle = dark ? 'rgba(32, 16, 6, 0.28)' : 'rgba(204, 154, 98, 0.16)';
      woodCtx.lineWidth = 1.1 + (g % 2) * 0.7;
      woodCtx.beginPath();
      woodCtx.moveTo(0, gy);
      woodCtx.bezierCurveTo(
        160,
        gy + Math.sin(g * 0.7 + p) * 5,
        340,
        gy - Math.cos(g * 0.6 + p) * 5,
        512,
        gy
      );
      woodCtx.stroke();

      woodBCtx.strokeStyle = dark ? '#707070' : '#b8b8b8';
      woodBCtx.lineWidth = 1.2;
      woodBCtx.beginPath();
      woodBCtx.moveTo(0, gy);
      woodBCtx.lineTo(512, gy);
      woodBCtx.stroke();
    }

    // Realistic wood knot with concentric dark rings
    const kx = 90 + ((p * 137) % 340);
    const ky = y + 34 + ((p * 41) % 60);
    for (let ring = 4; ring >= 1; ring--) {
      woodCtx.strokeStyle = ring === 1 ? 'rgba(22, 10, 4, 0.85)' : 'rgba(44, 22, 9, 0.42)';
      woodCtx.lineWidth = ring === 1 ? 3 : 2;
      woodCtx.beginPath();
      woodCtx.ellipse(kx, ky, ring * 9, ring * 4.2, 0.12, 0, Math.PI * 2);
      woodCtx.stroke();
    }
    woodCtx.fillStyle = '#1d0f07';
    woodCtx.beginPath();
    woodCtx.ellipse(kx, ky, 5, 3, 0.12, 0, Math.PI * 2);
    woodCtx.fill();

    // Iron plank nails
    const nailXs = [26, 486, p % 2 === 0 ? 256 : 176];
    for (const nx of nailXs) {
      for (const ny of [y + 22, y + 104]) {
        woodCtx.fillStyle = '#181412';
        woodCtx.beginPath();
        woodCtx.arc(nx, ny, 4.2, 0, Math.PI * 2);
        woodCtx.fill();
        woodBCtx.fillStyle = '#dcdcdc';
        woodBCtx.beginPath();
        woodBCtx.arc(nx, ny, 4.2, 0, Math.PI * 2);
        woodBCtx.fill();
      }
    }

    // Deep beveled plank seam
    woodCtx.fillStyle = '#170b04';
    woodCtx.fillRect(0, y, 512, 5);
    woodCtx.fillStyle = 'rgba(255, 215, 165, 0.12)';
    woodCtx.fillRect(0, y + 5, 512, 2);
    woodBCtx.fillStyle = '#181818';
    woodBCtx.fillRect(0, y, 512, 5);
  }
  const woodMap = finalizeTexture(woodC, true, maxAnisotropy);
  const woodBump = finalizeTexture(woodBC, false, maxAnisotropy);

  // 4. Organic Meadow Grass with Dry Turf & Fine Blades (512x512)
  const [grassC, grassCtx] = makeCanvas(512);
  const [grassBC, grassBCtx] = makeCanvas(512);
  grassCtx.fillStyle = '#5b6c2e';
  grassCtx.fillRect(0, 0, 512, 512);
  grassBCtx.fillStyle = '#787878';
  grassBCtx.fillRect(0, 0, 512, 512);

  // Organic dry-meadow & lush-green patches (wrapped seamlessly)
  for (let i = 0; i < 68; i++) {
    const cx = rng() * 512;
    const cy = rng() * 512;
    const rad = 26 + rng() * 68;
    const kind = i % 5;
    const drawPatch = (px: number, py: number) => {
      const g = grassCtx.createRadialGradient(px, py, 4, px, py, rad);
      if (kind === 0 || kind === 1) {
        // Golden dry grass / meadow soil
        g.addColorStop(0, 'rgba(154, 134, 72, 0.52)');
        g.addColorStop(1, 'rgba(154, 134, 72, 0)');
      } else if (kind === 2) {
        // Rich deep forest green
        g.addColorStop(0, 'rgba(54, 96, 36, 0.56)');
        g.addColorStop(1, 'rgba(54, 96, 36, 0)');
      } else {
        // Sunlit olive/lime turf
        g.addColorStop(0, 'rgba(116, 148, 48, 0.48)');
        g.addColorStop(1, 'rgba(116, 148, 48, 0)');
      }
      grassCtx.fillStyle = g;
      grassCtx.beginPath();
      grassCtx.arc(px, py, rad, 0, Math.PI * 2);
      grassCtx.fill();
    };
    drawPatch(cx, cy);
    if (cx < rad) drawPatch(cx + 512, cy);
    if (cx > 512 - rad) drawPatch(cx - 512, cy);
    if (cy < rad) drawPatch(cx, cy + 512);
    if (cy > 512 - rad) drawPatch(cx, cy - 512);
  }
  // Dense natural grass blades & soil speckles
  for (let i = 0; i < 5200; i++) {
    const gx = rng() * 512;
    const gy = rng() * 512;
    const dry = rng() > 0.62;
    if (dry) {
      const v = 128 + Math.floor(rng() * 55);
      grassCtx.strokeStyle = `rgb(${v}, ${Math.round(v * 0.86)}, ${Math.round(v * 0.45)})`;
    } else {
      const v = 90 + Math.floor(rng() * 68);
      grassCtx.strokeStyle = `rgb(${Math.round(v * 0.65)}, ${v}, ${Math.round(v * 0.32)})`;
    }
    grassCtx.lineWidth = 1.4;
    grassCtx.beginPath();
    grassCtx.moveTo(gx, gy);
    grassCtx.lineTo(gx + (rng() - 0.5) * 6, gy - 4 - rng() * 6);
    grassCtx.stroke();

    const bv = 95 + Math.floor(rng() * 125);
    grassBCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    grassBCtx.fillRect(gx, gy, 2.5, 3.5);
  }
  const grassMap = finalizeTexture(grassC, true, maxAnisotropy);
  const grassBump = finalizeTexture(grassBC, false, maxAnisotropy);

  // 5. Stratified Cliff Masonry for Elevated Blocks (512x512)
  const [cliffC, cliffCtx] = makeCanvas(512);
  const [cliffBC, cliffBCtx] = makeCanvas(512);
  cliffCtx.fillStyle = '#20242c';
  cliffCtx.fillRect(0, 0, 512, 512);
  cliffBCtx.fillStyle = '#262626';
  cliffBCtx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 4; row++) {
    const ry = row * 128;
    const offset = row % 2 === 0 ? 0 : 64;
    for (let col = -1; col < 5; col++) {
      const rx = col * 128 + offset;
      const tone = 56 + ((row * 13 + (col + 2) * 19) % 24);
      cliffCtx.fillStyle = `rgb(${tone}, ${tone + 4}, ${tone + 10})`;
      cliffCtx.beginPath();
      cliffCtx.roundRect(rx + 4, ry + 4, 120, 120, 8);
      cliffCtx.fill();
      cliffCtx.strokeStyle = 'rgba(200,210,225,0.12)';
      cliffCtx.lineWidth = 2;
      cliffCtx.stroke();

      cliffBCtx.fillStyle = `rgb(${155 + ((row + col) % 35)}, ${155 + ((row + col) % 35)}, ${155 + ((row + col) % 35)})`;
      cliffBCtx.beginPath();
      cliffBCtx.roundRect(rx + 4, ry + 4, 120, 120, 8);
      cliffBCtx.fill();
    }
  }
  const cliffMap = finalizeTexture(cliffC, true, maxAnisotropy);
  const cliffBump = finalizeTexture(cliffBC, false, maxAnisotropy);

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

  // 6c. Crisp Winter Powder Snow with Wind-Drift Ripples (512x512)
  const [snowC, snowCtx] = makeCanvas(512);
  const [snowBC, snowBCtx] = makeCanvas(512);
  const snowImg = snowCtx.createImageData(512, 512);
  const snowBImg = snowBCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const v = (y / 512) * Math.PI * 2;
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const drift =
        0.5 +
        0.26 * Math.sin(u * 2 + Math.sin(v * 2) * 0.9) +
        0.16 * Math.cos(v * 3 + Math.sin(u * 3) * 0.6) +
        0.08 * Math.sin((u + v) * 7);
      const sparkle = rng() > 0.985 ? 24 : 0;
      const idx = (y * 512 + x) * 4;
      snowImg.data[idx] = Math.min(255, Math.round(202 + drift * 46 + sparkle));
      snowImg.data[idx + 1] = Math.min(255, Math.round(216 + drift * 36 + sparkle));
      snowImg.data[idx + 2] = Math.min(255, Math.round(234 + drift * 21 + sparkle));
      snowImg.data[idx + 3] = 255;

      const bv = Math.round(90 + drift * 145);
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

  // 6d. Warm Desert Sand / Dirt Trail (512x512)
  const [sandC, sandCtx] = makeCanvas(512);
  const [sandBC, sandBCtx] = makeCanvas(512);
  const sandImg = sandCtx.createImageData(512, 512);
  const sandBImg = sandBCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    const v = (y / 512) * Math.PI * 2;
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const ripple =
        0.5 +
        0.28 * Math.sin(v * 7 + Math.sin(u * 2) * 1.1) +
        0.14 * Math.cos(u * 3 - v * 2) +
        (rng() - 0.5) * 0.16;
      const k = Math.max(0, Math.min(1, ripple));
      const idx = (y * 512 + x) * 4;
      sandImg.data[idx] = Math.round(156 + k * 54);
      sandImg.data[idx + 1] = Math.round(128 + k * 46);
      sandImg.data[idx + 2] = Math.round(86 + k * 34);
      sandImg.data[idx + 3] = 255;

      const bv = Math.round(70 + k * 155);
      sandBImg.data[idx] = bv;
      sandBImg.data[idx + 1] = bv;
      sandBImg.data[idx + 2] = bv;
      sandBImg.data[idx + 3] = 255;
    }
  }
  sandCtx.putImageData(sandImg, 0, 0);
  sandBCtx.putImageData(sandBImg, 0, 0);
  const sandMap = finalizeTexture(sandC, true, maxAnisotropy);
  const sandBump = finalizeTexture(sandBC, false, maxAnisotropy);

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
    cobbleMap,
    cobbleBump,
    woodMap,
    woodBump,
    grassMap,
    grassBump,
    cliffMap,
    cliffBump,
    waterMap,
    waterBump,
    lavaMap,
    lavaEmissiveMap,
    lavaBump,
    snowMap,
    snowBump,
    sandMap,
    sandBump,
    tableWoodMap,
    contactShadowMap,
    resinBump,
    chessStoneMap,
    chessStoneBump,
    emberMap,
    dispose: () => {
      stoneMap.dispose();
      stoneBump.dispose();
      cobbleMap.dispose();
      cobbleBump.dispose();
      woodMap.dispose();
      woodBump.dispose();
      grassMap.dispose();
      grassBump.dispose();
      cliffMap.dispose();
      cliffBump.dispose();
      waterMap.dispose();
      waterBump.dispose();
      lavaMap.dispose();
      lavaEmissiveMap.dispose();
      lavaBump.dispose();
      snowMap.dispose();
      snowBump.dispose();
      sandMap.dispose();
      sandBump.dispose();
      tableWoodMap.dispose();
      contactShadowMap.dispose();
      resinBump.dispose();
      chessStoneMap.dispose();
      chessStoneBump.dispose();
      emberMap.dispose();
    },
  };
}
