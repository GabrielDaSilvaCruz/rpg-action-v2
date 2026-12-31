import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import sharp from 'sharp';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(FRONTEND_DIR, 'public');
const OUT_DIR = path.join(PUBLIC_DIR, 'ui/catalog');

// Carrega os módulos TypeScript do projeto diretamente no Node
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith('.') && !/\.\w+$/.test(name) ? name + '.ts' : name, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url, context);
    const { outputText } = ts.transpileModule(fs.readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', shortCircuit: true, source: outputText };
  },
});

const { CURATED_3D_CATALOG } = await import('../src/utils/assetCatalog.ts');
const {
  assembleQuaterniusCharacter,
  getRaceUrl,
  QUATERNIUS_WEAPONS,
  RELIC_WEAPONS,
} = await import('../src/engine/modularCharacter.ts');
const { createTerrainProp } = await import('../src/engine/proceduralModels.ts');
const { wildlifeModels } = await import('../src/engine/wildlifeModels.ts');
hooks.deregister();

const OUT_SIZE = 256;
const SS = 2;
const W = OUT_SIZE * SS;
const H = OUT_SIZE * SS;

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function acesToneMap(x) {
  const a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return Math.max(0, Math.min(1, (x * (a * x + b)) / (x * (c * x + d) + e)));
}

function sampleTexture(tex, u, v, flipY = false) {
  const uu = ((u % 1) + 1) % 1;
  const vvRaw = flipY ? 1 - v : v;
  const vv = ((vvRaw % 1) + 1) % 1;
  const x = Math.min(tex.width - 1, Math.floor(uu * tex.width));
  const y = Math.min(tex.height - 1, Math.floor(vv * tex.height));
  const idx = (y * tex.width + x) * 4;
  return [
    srgbToLinear(tex.data[idx] / 255),
    srgbToLinear(tex.data[idx + 1] / 255),
    srgbToLinear(tex.data[idx + 2] / 255),
    tex.data[idx + 3] / 255,
  ];
}

// Texturas procedurais simples em memória para props procedurais (fogueira, lareira, braseiro, pesca)
function makeProceduralRawTex(kind) {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n = Math.sin(x * 0.45 + y * 0.31) * 0.5 + Math.cos(x * 0.19 - y * 0.57) * 0.5;
      if (kind === 'stone') {
        const v = Math.round(135 + n * 24 + ((x ^ y) & 7) * 1.5);
        data[idx] = v;
        data[idx + 1] = Math.round(v * 0.97);
        data[idx + 2] = Math.round(v * 0.93);
        data[idx + 3] = 255;
      } else {
        const grain = Math.sin(y * 0.7 + Math.sin(x * 0.18) * 2.2) * 18;
        data[idx] = Math.max(0, Math.min(255, Math.round(128 + grain)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(88 + grain * 0.75)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(54 + grain * 0.5)));
        data[idx + 3] = 255;
      }
    }
  }
  const tex = new THREE.Texture();
  tex.userData.rawImage = { data, width: size, height: size };
  return tex;
}

const PROC_TEXTURES = {
  stoneMap: makeProceduralRawTex('stone'),
  woodMap: makeProceduralRawTex('wood'),
};

// Loader GLTF que decodifica texturas reais via sharp (sem precisar de DOM/Canvas)
const textureDecodeCache = new Map();

function createSharpGltfLoader(glbDir) {
  const loader = new GLTFLoader();
  loader.register((parser) => ({
    name: 'sharpTextureLoader',
    async loadTexture(textureIndex) {
      const json = parser.json;
      const texDef = json.textures?.[textureIndex];
      const imgIdx = texDef?.source;
      const imgDef = imgIdx !== undefined ? json.images?.[imgIdx] : undefined;
      const tex = new THREE.Texture();
      tex.flipY = false;
      if (!imgDef) return tex;

      try {
        let imgBytes = null;
        let cacheKey = null;
        if (imgDef.bufferView !== undefined) {
          const buf = await parser.getDependency('bufferView', imgDef.bufferView);
          imgBytes = Buffer.from(buf);
        } else if (imgDef.uri) {
          const resolved = path.resolve(glbDir, decodeURIComponent(imgDef.uri));
          if (fs.existsSync(resolved)) {
            cacheKey = resolved;
            if (!textureDecodeCache.has(cacheKey)) {
              imgBytes = fs.readFileSync(resolved);
            }
          }
        }
        if (cacheKey && textureDecodeCache.has(cacheKey)) {
          tex.userData.rawImage = textureDecodeCache.get(cacheKey);
        } else if (imgBytes) {
          const { data, info } = await sharp(imgBytes)
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          const rawImage = { data, width: info.width, height: info.height };
          if (cacheKey) textureDecodeCache.set(cacheKey, rawImage);
          tex.userData.rawImage = rawImage;
        }
      } catch {
        // Fallback gracioso para baseColorFactor
      }
      return tex;
    },
  }));
  return loader;
}

async function loadGltfScene(url) {
  const fullPath = path.join(PUBLIC_DIR, url.replace(/^\/+/, ''));
  const bytes = fs.readFileSync(fullPath);
  const loader = createSharpGltfLoader(path.dirname(fullPath));
  const gltf = await loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    ''
  );
  gltf.scene.userData.animations = gltf.animations || [];
  return gltf.scene;
}

function applyNaturalIdlePose(root) {
  const clips = root.userData?.animations || [];
  if (clips.length) {
    const clip =
      clips.find((c) => /^idle$/i.test(c.name)) ||
      clips.find((c) => /^idle/i.test(c.name)) ||
      clips.find((c) => /idle|flying|fly|stand|breath/i.test(c.name)) ||
      clips[0];
    if (clip) {
      const mixer = new THREE.AnimationMixer(root);
      const action = mixer.clipAction(clip);
      action.play();
      mixer.update(Math.min(0.35, (clip.duration || 1) * 0.18));
      root.updateMatrixWorld(true);
      return;
    }
  }
  // Fallback para monstros sem clipes embutidos em T-pose (ex.: imp, puglin):
  // baixa os braços naturalmente para uma postura relaxada.
  let relaxed = false;
  root.traverse((obj) => {
    if (!obj.isBone) return;
    const n = obj.name.toLowerCase();
    if (/upperarm.*l|arm.*l$|^l_?arm|shoulder.*l/.test(n) && !/fore|lower|hand/.test(n)) {
      obj.rotation.z -= 0.95;
      relaxed = true;
    } else if (/upperarm.*r|arm.*r$|^r_?arm|shoulder.*r/.test(n) && !/fore|lower|hand/.test(n)) {
      obj.rotation.z += 0.95;
      relaxed = true;
    }
  });
  if (relaxed) root.updateMatrixWorld(true);
}

function extractMaterialInfo(mat, obj) {
  if (!mat) {
    return {
      baseColor: [0.75, 0.75, 0.78, 1],
      metallic: 0.15,
      roughness: 0.55,
      emissive: [0, 0, 0],
      emissiveTex: null,
      baseTex: null,
      flipY: false,
      doubleSided: true,
      isFlame: false,
    };
  }
  if (mat.isShaderMaterial) {
    // O 3º mesh de chama em createTerrainProp (scale ~1) é o domo de brilho/fumaça aditivo:
    // pula esse domo para não tampar a fogueira/lareira/braseiro.
    if (obj && obj.scale && obj.scale.x > 0.45) {
      return {
        baseColor: [0, 0, 0, 0],
        metallic: 0,
        roughness: 1,
        emissive: [0, 0, 0],
        emissiveTex: null,
        baseTex: null,
        flipY: false,
        doubleSided: true,
        isFlame: true,
      };
    }
    const isCore = mat.blending === THREE.AdditiveBlending;
    return {
      baseColor: isCore ? [1.0, 0.92, 0.42, 0.96] : [1.0, 0.46, 0.08, 0.92],
      metallic: 0,
      roughness: 0.4,
      emissive: isCore ? [1.35, 1.05, 0.32] : [1.05, 0.36, 0.04],
      emissiveTex: null,
      baseTex: null,
      flipY: false,
      doubleSided: true,
      isFlame: true,
    };
  }
  const col = mat.color ? [mat.color.r, mat.color.g, mat.color.b] : [0.82, 0.82, 0.82];
  const opacity = typeof mat.opacity === 'number' ? mat.opacity : 1;
  const emissiveTex = mat.emissiveMap?.userData?.rawImage || null;
  // Quando existe emissiveMap mas ele não foi decodificado, não aplica emissive sólido (evita estourar branco!).
  const useEmissive = !mat.emissiveMap || Boolean(emissiveTex);
  const em =
    mat.emissive && useEmissive
      ? [
          mat.emissive.r * (mat.emissiveIntensity ?? 1),
          mat.emissive.g * (mat.emissiveIntensity ?? 1),
          mat.emissive.b * (mat.emissiveIntensity ?? 1),
        ]
      : [0, 0, 0];
  const rawTex = mat.map?.userData?.rawImage || null;
  return {
    baseColor: [col[0], col[1], col[2], opacity],
    metallic: typeof mat.metalness === 'number' ? mat.metalness : 0.08,
    roughness: typeof mat.roughness === 'number' ? mat.roughness : 0.62,
    emissive: em,
    emissiveTex,
    baseTex: rawTex,
    flipY: Boolean(mat.map?.flipY),
    doubleSided: mat.side === THREE.DoubleSide || mat.transparent,
    vertexColors: Boolean(mat.vertexColors),
    isFlame: false,
  };
}

function extractTrianglesFromObject(root) {
  root.updateMatrixWorld(true);
  const triangles = [];
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();
  const normMat = new THREE.Matrix3();

  root.traverseVisible((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geo = obj.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr || posAttr.count < 3) return;
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const colAttr = geo.getAttribute('color');
    const idxAttr = geo.getIndex();
    const isSkinned = Boolean(obj.isSkinnedMesh && obj.skeleton);
    if (isSkinned) obj.skeleton.update();

    const mat4 = obj.matrixWorld;
    normMat.getNormalMatrix(mat4);

    const groups = geo.groups?.length
      ? geo.groups
      : [{ start: 0, count: idxAttr ? idxAttr.count : posAttr.count, materialIndex: 0 }];
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

    // Pré-calcula vértices transformados em espaço do mundo (com skinning real quando SkinnedMesh!)
    const vertCount = posAttr.count;
    const worldPos = new Array(vertCount);
    const worldNorm = new Array(vertCount);
    const uvs = new Array(vertCount);
    const cols = colAttr ? new Array(vertCount) : null;

    for (let i = 0; i < vertCount; i++) {
      if (isSkinned) {
        obj.getVertexPosition(i, vPos).applyMatrix4(mat4);
      } else {
        vPos.fromBufferAttribute(posAttr, i).applyMatrix4(mat4);
      }
      worldPos[i] = vPos.clone();

      if (normAttr) {
        vNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normMat).normalize();
        worldNorm[i] = vNorm.clone();
      } else {
        worldNorm[i] = null;
      }
      uvs[i] = uvAttr ? [uvAttr.getX(i), uvAttr.getY(i)] : [0, 0];
      if (colAttr) {
        cols[i] = [colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i)];
      }
    }

    // Para SkinnedMesh, calcula normais suaves diretamente sobre os vértices deformados
    if (isSkinned) {
      const accum = Array.from({ length: vertCount }, () => new THREE.Vector3());
      const e1 = new THREE.Vector3();
      const e2 = new THREE.Vector3();
      const fn = new THREE.Vector3();
      const triLen = idxAttr ? idxAttr.count : vertCount;
      for (let t = 0; t + 2 < triLen; t += 3) {
        const i0 = idxAttr ? idxAttr.getX(t) : t;
        const i1 = idxAttr ? idxAttr.getX(t + 1) : t + 1;
        const i2 = idxAttr ? idxAttr.getX(t + 2) : t + 2;
        const p0 = worldPos[i0], p1 = worldPos[i1], p2 = worldPos[i2];
        if (!p0 || !p1 || !p2) continue;
        e1.subVectors(p1, p0);
        e2.subVectors(p2, p0);
        fn.crossVectors(e1, e2);
        accum[i0].add(fn);
        accum[i1].add(fn);
        accum[i2].add(fn);
      }
      for (let i = 0; i < vertCount; i++) {
        worldNorm[i] = accum[i].lengthSq() > 1e-8 ? accum[i].normalize() : new THREE.Vector3(0, 1, 0);
      }
    }

    for (const grp of groups) {
      const mat = extractMaterialInfo(mats[grp.materialIndex ?? 0] || mats[0], obj);
      if (mat.baseColor[3] < 0.08) continue;
      const start = grp.start;
      const end = Math.min(grp.start + grp.count, idxAttr ? idxAttr.count : vertCount);
      for (let t = start; t + 2 < end; t += 3) {
        const i0 = idxAttr ? idxAttr.getX(t) : t;
        const i1 = idxAttr ? idxAttr.getX(t + 1) : t + 1;
        const i2 = idxAttr ? idxAttr.getX(t + 2) : t + 2;
        const p0 = worldPos[i0], p1 = worldPos[i1], p2 = worldPos[i2];
        if (!p0 || !p1 || !p2) continue;
        let n0 = worldNorm[i0], n1 = worldNorm[i1], n2 = worldNorm[i2];
        if (!n0 || !n1 || !n2) {
          const e1 = p1.clone().sub(p0);
          const e2 = p2.clone().sub(p0);
          const fn = e1.cross(e2).normalize();
          if (fn.lengthSq() < 1e-6) continue;
          n0 = fn;
          n1 = fn;
          n2 = fn;
        }
        triangles.push({
          p0, p1, p2,
          n0, n1, n2,
          uv0: uvs[i0], uv1: uvs[i1], uv2: uvs[i2],
          c0: cols && mat.vertexColors ? cols[i0] : null,
          c1: cols && mat.vertexColors ? cols[i1] : null,
          c2: cols && mat.vertexColors ? cols[i2] : null,
          mat,
        });
      }
    }
  });

  return triangles;
}

// Ângulos de câmera por item/categoria para enquadramento limpo e reconhecível
function getCameraPoseForItem(item) {
  const id = item.id;
  if (id === 'q-monster-dragon') return { yaw: 0.62, pitch: 0.22, zoom: 1.08 };
  if (id === 'q-monster-bat') return { yaw: 0.35, pitch: 0.2, zoom: 1.04 };
  if (id === 'q-monster-orc-raider' || id === 'q-monster-dark-knight' || id === 'q-item-armor-ranger') {
    return { yaw: -0.26, pitch: 0.08, zoom: 1.02 };
  }
  if (item.category === 'monster') return { yaw: -0.35, pitch: 0.14, zoom: 1.04 };
  if (id === 'ambient-birds') return { yaw: 0.65, pitch: 0.24, zoom: 1.04 };
  if (id === 'ambient-butterflies') return { yaw: 0.45, pitch: 0.32, zoom: 1.05 };
  if (id.includes('floor') || id.includes('trapdoor') || id.includes('spikes') || id.includes('rock-path')) {
    return { yaw: 0.55, pitch: 0.72, zoom: 1.06 };
  }
  if (id.includes('wall') || id.includes('arch') || id.includes('door') || id.includes('banner') || id.includes('swords') || id.includes('cobweb') || id.includes('lantern')) {
    return { yaw: 0.32, pitch: 0.14, zoom: 1.05 };
  }
  if (id.includes('house') || id === 'q-home-wagon' || id === 'q-tavern-stall') {
    return { yaw: 0.58, pitch: 0.28, zoom: 1.06 };
  }
  if (item.category === 'item') {
    return { yaw: 0.42, pitch: 0.24, zoom: 1.06 };
  }
  if (item.category === 'nature') {
    return { yaw: 0.48, pitch: 0.22, zoom: 1.04 };
  }
  return { yaw: 0.54, pitch: 0.28, zoom: 1.05 };
}

function renderObjectPixels(triangles, item) {
  const { yaw, pitch, zoom } = getCameraPoseForItem(item);

  const box = new THREE.Box3();
  for (const t of triangles) {
    box.expandByPoint(t.p0);
    box.expandByPoint(t.p1);
    box.expandByPoint(t.p2);
  }
  const center = box.getCenter(new THREE.Vector3());

  // Pose de câmera: centraliza + gira objeto em Y (yaw) e inclina em X (pitch)
  const mCenter = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
  const mYaw = new THREE.Matrix4().makeRotationY(yaw);
  const mPitch = new THREE.Matrix4().makeRotationX(pitch);
  const pose = new THREE.Matrix4().multiply(mPitch).multiply(mYaw).multiply(mCenter);
  const poseNorm = new THREE.Matrix3().getNormalMatrix(pose);

  const tBox = new THREE.Box3();
  const xformed = triangles.map((tri) => {
    const p0 = tri.p0.clone().applyMatrix4(pose);
    const p1 = tri.p1.clone().applyMatrix4(pose);
    const p2 = tri.p2.clone().applyMatrix4(pose);
    const n0 = tri.n0.clone().applyMatrix3(poseNorm).normalize();
    const n1 = tri.n1.clone().applyMatrix3(poseNorm).normalize();
    const n2 = tri.n2.clone().applyMatrix3(poseNorm).normalize();
    tBox.expandByPoint(p0);
    tBox.expandByPoint(p1);
    tBox.expandByPoint(p2);
    return { ...tri, p0, p1, p2, n0, n1, n2 };
  });

  const tCenter = tBox.getCenter(new THREE.Vector3());
  const tSize = tBox.getSize(new THREE.Vector3());
  for (const tri of xformed) {
    tri.p0.sub(tCenter);
    tri.p1.sub(tCenter);
    tri.p2.sub(tCenter);
  }

  const fovDeg = 30;
  const halfTan = Math.tan((fovDeg * Math.PI) / 360);
  const maxSpan = Math.max(tSize.x, tSize.y, 0.001);
  const camDist = ((maxSpan * 0.62) / halfTan + tSize.z * 0.56) * zoom;
  const f = (H * 0.5) / halfTan;

  // Fundo estúdio idêntico aos heróis (/ui/heroes/*.webp):
  // gradiente radial verde-ardósia escuro + 2 anéis dourados finos concêntricos + sombra oval no pé
  const rgba = new Uint8Array(W * H * 4);
  const zbuf = new Float32Array(W * H);
  zbuf.fill(Infinity);

  const ringR1 = 0.62;
  const ringR2 = 0.72;
  const ringWidth = 0.0065;

  for (let y = 0; y < H; y++) {
    const dy = (y / H - 0.5) * 2;
    for (let x = 0; x < W; x++) {
      const dx = (x / W - 0.5) * 2;
      const r = Math.hypot(dx, dy);
      const lift = Math.max(0, 1 - r * 0.72);
      // Paleta fiel aos cards de herói (#253235 centro -> #0c1215 borda)
      let br = 13 + lift * 24;
      let bg = 18 + lift * 31;
      let bb = 21 + lift * 33;

      // Dois círculos concêntricos dourados sutis
      const d1 = Math.abs(r - ringR1);
      const d2 = Math.abs(r - ringR2);
      const ringAlpha =
        (d1 < ringWidth ? (1 - d1 / ringWidth) * 0.17 : 0) +
        (d2 < ringWidth * 0.85 ? (1 - d2 / (ringWidth * 0.85)) * 0.11 : 0);
      if (ringAlpha > 0) {
        br = br * (1 - ringAlpha) + 195 * ringAlpha;
        bg = bg * (1 - ringAlpha) + 178 * ringAlpha;
        bb = bb * (1 - ringAlpha) + 132 * ringAlpha;
      }

      // Sombra oval suave sob a base do objeto
      const sx = dx / 0.58;
      const sy = (dy - 0.76) / 0.11;
      const sr2 = sx * sx + sy * sy;
      if (sr2 < 1) {
        const sh = (1 - sr2) * 0.45;
        br *= 1 - sh;
        bg *= 1 - sh;
        bb *= 1 - sh;
      }

      const idx = (y * W + x) * 4;
      rgba[idx] = Math.round(br);
      rgba[idx + 1] = Math.round(bg);
      rgba[idx + 2] = Math.round(bb);
      rgba[idx + 3] = 255;
    }
  }

  const keyDir = new THREE.Vector3(0.55, 0.78, 0.82).normalize();
  const fillDir = new THREE.Vector3(-0.72, 0.28, 0.56).normalize();
  const rimDir = new THREE.Vector3(-0.32, 0.52, -0.78).normalize();
  const keyHalf = keyDir.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
  const fillHalf = fillDir.clone().add(new THREE.Vector3(0, 0, 1)).normalize();

  const project = (p) => {
    const vz = camDist - p.z;
    const invZ = 1 / Math.max(0.01, vz);
    return {
      sx: W * 0.5 + p.x * f * invZ,
      sy: H * 0.5 - p.y * f * invZ,
      z: vz,
      invZ,
    };
  };

  for (const tri of xformed) {
    const s0 = project(tri.p0);
    const s1 = project(tri.p1);
    const s2 = project(tri.p2);

    const area = (s1.sx - s0.sx) * (s2.sy - s0.sy) - (s2.sx - s0.sx) * (s1.sy - s0.sy);
    if (Math.abs(area) < 1e-4) continue;
    const invArea = 1 / area;

    const minX = Math.max(0, Math.floor(Math.min(s0.sx, s1.sx, s2.sx)));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(s0.sx, s1.sx, s2.sx)));
    const minY = Math.max(0, Math.floor(Math.min(s0.sy, s1.sy, s2.sy)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(s0.sy, s1.sy, s2.sy)));
    if (minX > maxX || minY > maxY) continue;

    const mat = tri.mat;
    const metal = Math.max(0, Math.min(1, mat.metallic));
    const rough = Math.max(0.16, Math.min(1, mat.roughness));
    const shininess = Math.pow(2, (1 - rough) * 6.5 + 1.5);
    const specStrength = 0.14 + metal * 0.78;

    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((s1.sx - px) * (s2.sy - py) - (s2.sx - px) * (s1.sy - py)) * invArea;
        const w1 = ((s2.sx - px) * (s0.sy - py) - (s0.sx - px) * (s2.sy - py)) * invArea;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;

        const z = w0 * s0.z + w1 * s1.z + w2 * s2.z;
        const pidx = y * W + x;
        if (z >= zbuf[pidx]) continue;

        const q0 = w0 * s0.invZ;
        const q1 = w1 * s1.invZ;
        const q2 = w2 * s2.invZ;
        const invQ = 1 / (q0 + q1 + q2);

        let cr = mat.baseColor[0];
        let cg = mat.baseColor[1];
        let cb = mat.baseColor[2];
        let alpha = mat.baseColor[3];

        if (mat.baseTex) {
          const u = (q0 * tri.uv0[0] + q1 * tri.uv1[0] + q2 * tri.uv2[0]) * invQ;
          const v = (q0 * tri.uv0[1] + q1 * tri.uv1[1] + q2 * tri.uv2[1]) * invQ;
          const texCol = sampleTexture(mat.baseTex, u, v, mat.flipY);
          cr *= texCol[0];
          cg *= texCol[1];
          cb *= texCol[2];
          alpha *= texCol[3];
        }
        if (alpha < 0.22) continue;

        if (tri.c0 && tri.c1 && tri.c2) {
          cr *= (q0 * tri.c0[0] + q1 * tri.c1[0] + q2 * tri.c2[0]) * invQ;
          cg *= (q0 * tri.c0[1] + q1 * tri.c1[1] + q2 * tri.c2[1]) * invQ;
          cb *= (q0 * tri.c0[2] + q1 * tri.c1[2] + q2 * tri.c2[2]) * invQ;
        }

        zbuf[pidx] = z;

        let nx = (q0 * tri.n0.x + q1 * tri.n1.x + q2 * tri.n2.x) * invQ;
        let ny = (q0 * tri.n0.y + q1 * tri.n1.y + q2 * tri.n2.y) * invQ;
        let nz = (q0 * tri.n0.z + q1 * tri.n1.z + q2 * tri.n2.z) * invQ;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen; ny /= nLen; nz /= nLen;
        if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }

        const nDotKey = Math.max(0, nx * keyDir.x + ny * keyDir.y + nz * keyDir.z);
        const nDotFill = Math.max(0, nx * fillDir.x + ny * fillDir.y + nz * fillDir.z);
        const nDotRim = Math.max(0, nx * rimDir.x + ny * rimDir.y + nz * rimDir.z);
        const fresnel = Math.pow(1 - Math.max(0, nz), 2.5);

        const hemiT = ny * 0.5 + 0.5;
        const ambR = 0.24 + hemiT * 0.17;
        const ambG = 0.26 + hemiT * 0.16;
        const ambB = 0.30 + hemiT * 0.15;

        const diffScale = 1 - metal * 0.42;
        let r = cr * diffScale * (ambR + nDotKey * 1.42 * 1.03 + nDotFill * 0.52 * 0.88);
        let g = cg * diffScale * (ambG + nDotKey * 1.42 * 0.99 + nDotFill * 0.52 * 0.94);
        let b = cb * diffScale * (ambB + nDotKey * 1.42 * 0.92 + nDotFill * 0.52 * 1.08);

        const specKey = Math.pow(Math.max(0, nx * keyHalf.x + ny * keyHalf.y + nz * keyHalf.z), shininess) * specStrength * 1.05;
        const specFill = Math.pow(Math.max(0, nx * fillHalf.x + ny * fillHalf.y + nz * fillHalf.z), shininess * 0.5) * specStrength * 0.3;
        const specTintR = 1 - metal + metal * cr;
        const specTintG = 1 - metal + metal * cg;
        const specTintB = 1 - metal + metal * cb;

        r += (specKey * 1.04 + specFill * 0.84) * specTintR;
        g += (specKey * 0.98 + specFill * 0.92) * specTintG;
        b += (specKey * 0.90 + specFill * 1.06) * specTintB;

        const rimBoost = nDotRim * 0.26 + fresnel * (0.28 + metal * 0.22);
        r += rimBoost * (0.45 + cr * 0.55);
        g += rimBoost * (0.50 + cg * 0.50);
        b += rimBoost * (0.62 + cb * 0.45);

        if (mat.emissive[0] > 0 || mat.emissive[1] > 0 || mat.emissive[2] > 0) {
          if (mat.emissiveTex) {
            const u = (q0 * tri.uv0[0] + q1 * tri.uv1[0] + q2 * tri.uv2[0]) * invQ;
            const v = (q0 * tri.uv0[1] + q1 * tri.uv1[1] + q2 * tri.uv2[1]) * invQ;
            const emCol = sampleTexture(mat.emissiveTex, u, v, mat.flipY);
            r += mat.emissive[0] * emCol[0] * 1.1;
            g += mat.emissive[1] * emCol[1] * 1.1;
            b += mat.emissive[2] * emCol[2] * 1.1;
          } else {
            r += mat.emissive[0] * 1.15;
            g += mat.emissive[1] * 1.15;
            b += mat.emissive[2] * 1.15;
          }
        }

        const outIdx = pidx * 4;
        const sr = linearToSrgb(acesToneMap(r)) * 255;
        const sg = linearToSrgb(acesToneMap(g)) * 255;
        const sb = linearToSrgb(acesToneMap(b)) * 255;
        if (alpha < 0.98) {
          rgba[outIdx] = Math.round(rgba[outIdx] * (1 - alpha) + sr * alpha);
          rgba[outIdx + 1] = Math.round(rgba[outIdx + 1] * (1 - alpha) + sg * alpha);
          rgba[outIdx + 2] = Math.round(rgba[outIdx + 2] * (1 - alpha) + sb * alpha);
        } else {
          rgba[outIdx] = Math.round(sr);
          rgba[outIdx + 1] = Math.round(sg);
          rgba[outIdx + 2] = Math.round(sb);
        }
        rgba[outIdx + 3] = 255;
      }
    }
  }

  return rgba;
}

function buildButterfliesPreviewScene(flowersObj) {
  const root = new THREE.Group();
  root.add(flowersObj);
  const colors = [0xfbbf24, 0x38bdf8, 0xf472b6, 0x34d399];
  const wingGeo = new THREE.BoxGeometry(0.28, 0.02, 0.21);
  const bodyGeo = new THREE.BoxGeometry(0.045, 0.045, 0.18);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.7 });
  const positions = [
    [-0.32, 0.72, 0.2, 0.4],
    [0.28, 0.95, -0.08, -0.5],
    [0.02, 1.12, 0.24, 0.2],
    [-0.22, 1.0, -0.18, -0.3],
  ];
  positions.forEach(([x, y, z, ry], i) => {
    const bf = new THREE.Group();
    const wMat = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      emissive: colors[i % colors.length],
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    const wL = new THREE.Mesh(wingGeo, wMat);
    wL.position.set(-0.14, 0.05, 0);
    wL.rotation.z = -0.45;
    const wR = new THREE.Mesh(wingGeo, wMat);
    wR.position.set(0.14, 0.05, 0);
    wR.rotation.z = 0.45;
    bf.add(body, wL, wR);
    bf.position.set(x, y, z);
    bf.rotation.y = ry;
    bf.rotation.x = -0.18;
    root.add(bf);
  });
  return root;
}

async function buildSceneForItem(item) {
  if (item.id === 'ambient-birds') {
    const wModels = wildlifeModels();
    const bird = wModels.bird(0);
    bird.wingL.rotation.z = -0.35;
    bird.wingR.rotation.z = 0.35;
    const group = new THREE.Group();
    group.add(bird.group);
    return group;
  }
  if (item.id === 'ambient-butterflies') {
    const flowers = await loadGltfScene(item.url);
    return buildButterfliesPreviewScene(flowers);
  }
  if (item.format === 'builtin' && item.url.startsWith('proc:')) {
    const kind = item.url.slice(5);
    const built = createTerrainProp(kind, PROC_TEXTURES);
    return built.group;
  }
  if (item.id === 'q-item-armor-ranger' && item.pickupItem?.armorPatch) {
    const cfg = {
      race: 'human_male',
      hair: 'none',
      ...item.pickupItem.armorPatch,
      rightHandWeapon: 'none',
      leftHandWeapon: 'none',
    };
    const raceUrl = getRaceUrl(cfg.race);
    const base = await loadGltfScene(raceUrl);
    const assembled = await assembleQuaterniusCharacter(base, cfg, raceUrl, loadGltfScene);
    applyNaturalIdlePose(assembled);
    return assembled;
  }
  if (item.modularEquipment) {
    const raceUrl = getRaceUrl(item.modularEquipment.race);
    const base = await loadGltfScene(raceUrl);
    const assembled = await assembleQuaterniusCharacter(
      base,
      item.modularEquipment,
      raceUrl,
      loadGltfScene,
      true
    );
    applyNaturalIdlePose(assembled);
    return assembled;
  }

  const scene = await loadGltfScene(item.url);
  applyNaturalIdlePose(scene);
  return scene;
}

const weaponIconMap = new Map(
  [...QUATERNIUS_WEAPONS, ...RELIC_WEAPONS].map((w) => [w.id, w.icon])
);

function needsCatalogRender(item) {
  if (item.previewUrl && fs.existsSync(path.join(PUBLIC_DIR, item.previewUrl))) return false;
  if (item.category === 'character' && item.modularEquipment) return false;
  if (item.pickupItem?.armorPatch?.regalia) return false;
  if (item.pickupItem?.weaponId && weaponIconMap.has(item.pickupItem.weaponId)) return false;
  if (item.id === 'q-item-arrow-skull') return false;
  return true;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const targets = CURATED_3D_CATALOG.filter(needsCatalogRender);
  console.log(`Rendering ${targets.length} catalog previews into ${OUT_DIR}...`);

  const renderedTiles = [];
  let done = 0;

  for (const item of targets) {
    const outPath = path.join(OUT_DIR, `${item.id}.webp`);
    const root = await buildSceneForItem(item);
    const tris = extractTrianglesFromObject(root);
    if (tris.length === 0) {
      throw new Error(`Zero triangles extracted for ${item.id} (${item.url})`);
    }
    const pixels = renderObjectPixels(tris, item);
    const webpBuf = await sharp(pixels, { raw: { width: W, height: H, channels: 4 } })
      .resize(OUT_SIZE, OUT_SIZE, { kernel: 'lanczos3' })
      .webp({ quality: 86 })
      .toBuffer();
    fs.writeFileSync(outPath, webpBuf);
    renderedTiles.push({ id: item.id, buf: webpBuf });
    done += 1;
    if (done % 15 === 0 || done === targets.length) {
      console.log(`  [${done}/${targets.length}] ${item.id}.webp (${tris.length} tris, ${webpBuf.length} B)`);
    }
  }

  const sheetPath = process.env.CONTACT_SHEET;
  if (sheetPath && renderedTiles.length > 0) {
    const cols = 10;
    const rows = Math.ceil(renderedTiles.length / cols);
    const cell = 128;
    const composites = [];
    for (let i = 0; i < renderedTiles.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const resized = await sharp(renderedTiles[i].buf).resize(cell - 4, cell - 4).toBuffer();
      composites.push({ input: resized, left: col * cell + 2, top: row * cell + 2 });
    }
    fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
    await sharp({
      create: {
        width: cols * cell,
        height: rows * cell,
        channels: 4,
        background: { r: 8, g: 12, b: 16, alpha: 1 },
      },
    })
      .composite(composites)
      .png()
      .toFile(sheetPath);
    console.log(`Wrote contact sheet: ${sheetPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
