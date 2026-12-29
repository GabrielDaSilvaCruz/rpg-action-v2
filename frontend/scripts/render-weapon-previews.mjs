import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as THREE from 'three';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '..');
const WEAPONS_GLB_DIR = path.join(FRONTEND_DIR, 'public/models/quaternius/weapons');
const OUT_DIR = path.join(FRONTEND_DIR, 'public/ui/weapons');

const TARGET_WEAPONS = [
  { id: 'staff_astral', kind: 'staff' },
  { id: 'staff_ruby', kind: 'staff' },
  { id: 'sword_iron', kind: 'sword' },
  { id: 'sword_broad', kind: 'sword' },
  { id: 'sword_great', kind: 'sword' },
  { id: 'claymore', kind: 'sword' },
  { id: 'sword_golden', kind: 'sword' },
  { id: 'sword_bronze', kind: 'sword' },
  { id: 'dagger', kind: 'dagger' },
  { id: 'dagger_curved', kind: 'dagger' },
  { id: 'axe_battle', kind: 'axe' },
  { id: 'axe_double', kind: 'axe' },
  { id: 'axe_hand', kind: 'axe' },
  { id: 'axe_bronze', kind: 'axe' },
  { id: 'hammer_war', kind: 'hammer' },
  { id: 'hammer_short', kind: 'hammer' },
  { id: 'spear', kind: 'spear' },
  { id: 'scythe', kind: 'spear' },
  { id: 'pickaxe_bronze', kind: 'axe' },
  { id: 'bow_wooden', kind: 'bow' },
  { id: 'bow_recurve', kind: 'bow' },
  { id: 'bow_golden', kind: 'bow' },
  { id: 'bow_dark', kind: 'bow' },
  { id: 'shield_heater', kind: 'shield' },
  { id: 'shield_heater_2', kind: 'shield' },
  { id: 'shield_round', kind: 'shield' },
  { id: 'shield_round_2', kind: 'shield' },
  { id: 'shield_celtic', kind: 'shield' },
  { id: 'shield_wooden', kind: 'shield' },
  { id: 'torch', kind: 'torch' },
];

const OUT_SIZE = 192;
const SS = 3;
const W = OUT_SIZE * SS;
const H = OUT_SIZE * SS;

const COMPONENT_SIZES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const TYPE_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readAccessor(gltf, binBuf, accIndex) {
  const acc = gltf.accessors[accIndex];
  const bv = gltf.bufferViews[acc.bufferView];
  const compCount = TYPE_COUNTS[acc.type];
  const compSize = COMPONENT_SIZES[acc.componentType];
  const stride = bv.byteStride || compCount * compSize;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const out = new Float32Array(acc.count * compCount);
  const dv = new DataView(binBuf.buffer, binBuf.byteOffset, binBuf.byteLength);

  for (let i = 0; i < acc.count; i++) {
    const off = base + i * stride;
    for (let c = 0; c < compCount; c++) {
      const p = off + c * compSize;
      let v = 0;
      switch (acc.componentType) {
        case 5126: v = dv.getFloat32(p, true); break;
        case 5125: v = dv.getUint32(p, true); break;
        case 5123: v = dv.getUint16(p, true); break;
        case 5122: v = dv.getInt16(p, true); break;
        case 5121: v = dv.getUint8(p); break;
        case 5120: v = dv.getInt8(p); break;
        default: v = 0;
      }
      if (acc.normalized) {
        if (acc.componentType === 5121) v /= 255;
        else if (acc.componentType === 5123) v /= 65535;
        else if (acc.componentType === 5120) v = Math.max(v / 127, -1);
        else if (acc.componentType === 5122) v = Math.max(v / 32767, -1);
      }
      out[i * compCount + c] = v;
    }
  }
  return { data: out, count: acc.count, compCount };
}

async function decodeImage(gltf, binBuf, imageIndex) {
  const img = gltf.images?.[imageIndex];
  if (!img || img.bufferView === undefined) return null;
  const bv = gltf.bufferViews[img.bufferView];
  const start = bv.byteOffset || 0;
  const slice = binBuf.subarray(start, start + bv.byteLength);
  const { data, info } = await sharp(slice).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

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

function sampleTexture(tex, u, v) {
  const uu = ((u % 1) + 1) % 1;
  const vv = ((v % 1) + 1) % 1;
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

async function parseGlbMeshes(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binChunkStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binChunkStart);
  const binBuf = buf.subarray(binChunkStart + 8, binChunkStart + 8 + binLen);

  // Decode materials + baseColor textures
  const decodedTextures = new Map();
  const materials = [];
  for (let i = 0; i < (gltf.materials || []).length; i++) {
    const m = gltf.materials[i];
    const pbr = m.pbrMetallicRoughness || {};
    const baseColor = pbr.baseColorFactor ? [...pbr.baseColorFactor] : [0.8, 0.8, 0.8, 1];
    const metallic = pbr.metallicFactor !== undefined ? pbr.metallicFactor : 0.1;
    const roughness = pbr.roughnessFactor !== undefined ? pbr.roughnessFactor : 0.6;
    const emissive = m.emissiveFactor ? [...m.emissiveFactor] : [0, 0, 0];
    let baseTex = null;
    if (pbr.baseColorTexture !== undefined) {
      const texObj = gltf.textures?.[pbr.baseColorTexture.index];
      const imgIdx = texObj?.source;
      if (imgIdx !== undefined) {
        if (!decodedTextures.has(imgIdx)) {
          decodedTextures.set(imgIdx, await decodeImage(gltf, binBuf, imgIdx));
        }
        baseTex = decodedTextures.get(imgIdx);
      }
    }
    materials.push({
      name: m.name || '',
      baseColor,
      metallic,
      roughness,
      emissive,
      baseTex,
      doubleSided: Boolean(m.doubleSided),
    });
  }
  const defaultMat = {
    name: 'default',
    baseColor: [0.75, 0.75, 0.78, 1],
    metallic: 0.2,
    roughness: 0.5,
    emissive: [0, 0, 0],
    baseTex: null,
    doubleSided: true,
  };

  // Traverse scene graph to compute world matrices
  const nodeMatrices = new Array((gltf.nodes || []).length);
  function computeNode(nodeIdx, parentMat) {
    const node = gltf.nodes[nodeIdx];
    const local = new THREE.Matrix4();
    if (node.matrix) {
      local.fromArray(node.matrix);
    } else {
      const t = node.translation ? new THREE.Vector3(...node.translation) : new THREE.Vector3();
      const q = node.rotation ? new THREE.Quaternion(...node.rotation) : new THREE.Quaternion();
      const s = node.scale ? new THREE.Vector3(...node.scale) : new THREE.Vector3(1, 1, 1);
      local.compose(t, q, s);
    }
    const world = parentMat ? parentMat.clone().multiply(local) : local;
    nodeMatrices[nodeIdx] = world;
    for (const child of node.children || []) {
      computeNode(child, world);
    }
  }

  const sceneObj = (gltf.scenes || [])[gltf.scene ?? 0];
  if (sceneObj?.nodes) {
    for (const rootIdx of sceneObj.nodes) computeNode(rootIdx, null);
  } else {
    for (let i = 0; i < (gltf.nodes || []).length; i++) {
      if (!nodeMatrices[i]) computeNode(i, null);
    }
  }

  // Extract world-space triangles
  const triangles = [];
  for (let nIdx = 0; nIdx < (gltf.nodes || []).length; nIdx++) {
    const node = gltf.nodes[nIdx];
    if (node.mesh === undefined) continue;
    const mat4 = nodeMatrices[nIdx] || new THREE.Matrix4();
    const normMat = new THREE.Matrix3().getNormalMatrix(mat4);
    const mesh = gltf.meshes[node.mesh];

    for (const prim of mesh.primitives || []) {
      if (prim.mode !== undefined && prim.mode !== 4) continue; // TRIANGLES only
      const posAcc = readAccessor(gltf, binBuf, prim.attributes.POSITION);
      const normAcc = prim.attributes.NORMAL !== undefined ? readAccessor(gltf, binBuf, prim.attributes.NORMAL) : null;
      const uvAcc = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(gltf, binBuf, prim.attributes.TEXCOORD_0) : null;
      const colAcc = prim.attributes.COLOR_0 !== undefined ? readAccessor(gltf, binBuf, prim.attributes.COLOR_0) : null;
      const idxAcc = prim.indices !== undefined ? readAccessor(gltf, binBuf, prim.indices) : null;
      const mat = prim.material !== undefined ? (materials[prim.material] || defaultMat) : defaultMat;

      const verts = [];
      for (let i = 0; i < posAcc.count; i++) {
        const p = new THREE.Vector3(
          posAcc.data[i * 3],
          posAcc.data[i * 3 + 1],
          posAcc.data[i * 3 + 2]
        ).applyMatrix4(mat4);
        const n = normAcc
          ? new THREE.Vector3(
              normAcc.data[i * 3],
              normAcc.data[i * 3 + 1],
              normAcc.data[i * 3 + 2]
            ).applyMatrix3(normMat).normalize()
          : null;
        const uv = uvAcc ? [uvAcc.data[i * 2], uvAcc.data[i * 2 + 1]] : [0, 0];
        const col = colAcc
          ? [colAcc.data[i * colAcc.compCount], colAcc.data[i * colAcc.compCount + 1], colAcc.data[i * colAcc.compCount + 2]]
          : null;
        verts.push({ p, n, uv, col });
      }

      const triCount = idxAcc ? Math.floor(idxAcc.count / 3) : Math.floor(posAcc.count / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = idxAcc ? idxAcc.data[t * 3] : t * 3;
        const i1 = idxAcc ? idxAcc.data[t * 3 + 1] : t * 3 + 1;
        const i2 = idxAcc ? idxAcc.data[t * 3 + 2] : t * 3 + 2;
        const v0 = verts[i0], v1 = verts[i1], v2 = verts[i2];
        if (!v0 || !v1 || !v2) continue;

        let n0 = v0.n, n1 = v1.n, n2 = v2.n;
        if (!n0 || !n1 || !n2) {
          const e1 = v1.p.clone().sub(v0.p);
          const e2 = v2.p.clone().sub(v0.p);
          const fn = e1.cross(e2).normalize();
          n0 = n0 || fn;
          n1 = n1 || fn;
          n2 = n2 || fn;
        }
        triangles.push({
          p0: v0.p, p1: v1.p, p2: v2.p,
          n0, n1, n2,
          uv0: v0.uv, uv1: v1.uv, uv2: v2.uv,
          c0: v0.col, c1: v1.col, c2: v2.col,
          mat,
        });
      }
    }
  }
  return triangles;
}

// Per-weapon angle overrides if a specific GLB is oriented non-standardly
const WEAPON_OVERRIDES = {
  shield_wooden: { yaw: -0.34, pitch: 0.12 },
  shield_round: { yaw: -0.34, pitch: 0.12 },
  shield_round_2: { yaw: -0.34, pitch: 0.12 },
  shield_heater: { yaw: -0.32, pitch: 0.1 },
  shield_heater_2: { yaw: -0.32, pitch: 0.1 },
  shield_celtic: { yaw: -0.32, pitch: 0.1 },
  torch: { roll: -0.35, yaw: -0.62, pitch: 0.14 },
};

function renderWeaponPixels(triangles, weapon) {
  // Compute initial bounding box
  const box = new THREE.Box3();
  for (const t of triangles) {
    box.expandByPoint(t.p0);
    box.expandByPoint(t.p1);
    box.expandByPoint(t.p2);
  }
  const center = box.getCenter(new THREE.Vector3());
  const rawSize = box.getSize(new THREE.Vector3());

  // Build hero pose matrix
  const ov = WEAPON_OVERRIDES[weapon.id] || {};
  const pose = new THREE.Matrix4();

  const preRotZ = ov.preRotZ !== undefined ? ov.preRotZ : 0;

  let roll = ov.roll;
  let yaw = ov.yaw;
  let pitch = ov.pitch;

  if (weapon.kind === 'shield') {
    roll = roll ?? 0.04;
    yaw = yaw ?? -0.32;
    pitch = pitch ?? 0.10;
  } else if (weapon.kind === 'bow') {
    roll = roll ?? -0.68;
    yaw = yaw ?? 0.22;
    pitch = pitch ?? 0.08;
  } else {
    // Swords, daggers, staves, axes, hammers, spears, scythe, pickaxe, torch
    roll = roll ?? -0.74;
    yaw = yaw ?? 0.24;
    pitch = pitch ?? 0.12;
  }

  const mCenter = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
  const mPre = new THREE.Matrix4().makeRotationZ(preRotZ);
  const mYaw = new THREE.Matrix4().makeRotationY(yaw);
  const mPitch = new THREE.Matrix4().makeRotationX(pitch);
  const mRoll = new THREE.Matrix4().makeRotationZ(roll);

  pose.multiply(mRoll).multiply(mPitch).multiply(mYaw).multiply(mPre).multiply(mCenter);
  const poseNorm = new THREE.Matrix3().getNormalMatrix(pose);

  // Transform triangles & compute rotated bounds for tight framing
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

  // Re-center after rotation so object sits dead-center in the 192x192 icon
  for (const tri of xformed) {
    tri.p0.sub(tCenter);
    tri.p1.sub(tCenter);
    tri.p2.sub(tCenter);
  }

  // Perspective camera fitted snugly to rotated bounds (leaving ~11% margin)
  const fovDeg = 28;
  const halfTan = Math.tan((fovDeg * Math.PI) / 360);
  const maxSpan = Math.max(tSize.x, tSize.y, 0.001);
  const camDist = (maxSpan * 0.56) / halfTan + tSize.z * 0.55;
  const f = (H * 0.5) / halfTan;

  // Background buffer (#151a28 with subtle dark vignette matching relics)
  const rgba = new Uint8Array(W * H * 4);
  const zbuf = new Float32Array(W * H);
  zbuf.fill(Infinity);

  for (let y = 0; y < H; y++) {
    const dy = (y / H - 0.5) * 2;
    for (let x = 0; x < W; x++) {
      const dx = (x / W - 0.5) * 2;
      const r2 = Math.min(1.5, dx * dx + dy * dy);
      const lift = Math.max(0, 1 - r2 * 0.55);
      const idx = (y * W + x) * 4;
      rgba[idx] = Math.round(17 + lift * 9);
      rgba[idx + 1] = Math.round(21 + lift * 10);
      rgba[idx + 2] = Math.round(33 + lift * 14);
      rgba[idx + 3] = 255;
    }
  }

  // Studio 3-point lighting (matching crisp warm-key + cool-rim Dragonwilds/relic look)
  const keyDir = new THREE.Vector3(0.55, 0.72, 0.85).normalize();
  const fillDir = new THREE.Vector3(-0.75, 0.25, 0.55).normalize();
  const rimDir = new THREE.Vector3(-0.35, 0.55, -0.78).normalize();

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
    const rough = Math.max(0.14, Math.min(1, mat.roughness));
    const shininess = Math.pow(2, (1 - rough) * 7 + 1.5);
    const specStrength = 0.15 + metal * 0.85;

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

        // Perspective-correct UV / normal interpolation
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
          const texCol = sampleTexture(mat.baseTex, u, v);
          cr *= texCol[0];
          cg *= texCol[1];
          cb *= texCol[2];
          alpha *= texCol[3];
        }
        if (alpha < 0.25) continue;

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

        // Flip normal for double-sided backfaces
        if (nz < 0) {
          nx = -nx; ny = -ny; nz = -nz;
        }

        const nDotKey = Math.max(0, nx * keyDir.x + ny * keyDir.y + nz * keyDir.z);
        const nDotFill = Math.max(0, nx * fillDir.x + ny * fillDir.y + nz * fillDir.z);
        const nDotRim = Math.max(0, nx * rimDir.x + ny * rimDir.y + nz * rimDir.z);
        const fresnel = Math.pow(1 - Math.max(0, nz), 2.6);

        const hemiT = ny * 0.5 + 0.5;
        const ambR = 0.22 + hemiT * 0.16;
        const ambG = 0.24 + hemiT * 0.16;
        const ambB = 0.30 + hemiT * 0.15;

        const diffScale = 1 - metal * 0.45;
        let r = cr * diffScale * (ambR + nDotKey * 1.45 * 1.02 + nDotFill * 0.55 * 0.85);
        let g = cg * diffScale * (ambG + nDotKey * 1.45 * 0.98 + nDotFill * 0.55 * 0.92);
        let b = cb * diffScale * (ambB + nDotKey * 1.45 * 0.90 + nDotFill * 0.55 * 1.08);

        // Metallic specular + studio reflections
        const specKey = Math.pow(Math.max(0, nx * keyHalf.x + ny * keyHalf.y + nz * keyHalf.z), shininess) * specStrength * 1.15;
        const specFill = Math.pow(Math.max(0, nx * fillHalf.x + ny * fillHalf.y + nz * fillHalf.z), shininess * 0.5) * specStrength * 0.35;
        const specTintR = 1 - metal + metal * cr;
        const specTintG = 1 - metal + metal * cg;
        const specTintB = 1 - metal + metal * cb;

        r += (specKey * 1.05 + specFill * 0.82) * specTintR;
        g += (specKey * 0.98 + specFill * 0.90) * specTintG;
        b += (specKey * 0.88 + specFill * 1.08) * specTintB;

        // Subtle rim glow so dark weapons pop cleanly off the dark background
        const rimBoost = (nDotRim * 0.32 + fresnel * (0.34 + metal * 0.28));
        r += rimBoost * (0.45 + cr * 0.55);
        g += rimBoost * (0.50 + cg * 0.50);
        b += rimBoost * (0.64 + cb * 0.45);

        // Emissive
        r += mat.emissive[0] * 1.35;
        g += mat.emissive[1] * 1.35;
        b += mat.emissive[2] * 1.35;

        const outIdx = pidx * 4;
        rgba[outIdx] = Math.round(linearToSrgb(acesToneMap(r)) * 255);
        rgba[outIdx + 1] = Math.round(linearToSrgb(acesToneMap(g)) * 255);
        rgba[outIdx + 2] = Math.round(linearToSrgb(acesToneMap(b)) * 255);
        rgba[outIdx + 3] = 255;
      }
    }
  }

  return rgba;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tiles = [];

  for (const weapon of TARGET_WEAPONS) {
    const glbPath = path.join(WEAPONS_GLB_DIR, `${weapon.id}.glb`);
    const outPath = path.join(OUT_DIR, `${weapon.id}.webp`);
    const tris = await parseGlbMeshes(glbPath);
    const pixels = renderWeaponPixels(tris, weapon);
    const webpBuf = await sharp(pixels, { raw: { width: W, height: H, channels: 4 } })
      .resize(OUT_SIZE, OUT_SIZE, { kernel: 'lanczos3' })
      .webp({ quality: 90 })
      .toBuffer();
    fs.writeFileSync(outPath, webpBuf);
    tiles.push({ id: weapon.id, buf: webpBuf });
    console.log(`Rendered ${weapon.id}.webp (${tris.length} tris, ${webpBuf.length} bytes)`);
  }

  // Optional contact sheet when CONTACT_SHEET env var is set
  const sheetPath = process.env.CONTACT_SHEET;
  if (sheetPath) {
    const cols = 6;
    const rows = Math.ceil(tiles.length / cols);
    const cell = 160;
    const composites = [];
    for (let i = 0; i < tiles.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const resized = await sharp(tiles[i].buf).resize(cell - 8, cell - 8).toBuffer();
      composites.push({ input: resized, left: col * cell + 4, top: row * cell + 4 });
    }
    fs.mkdirSync(path.dirname(sheetPath), { recursive: true });
    await sharp({
      create: { width: cols * cell, height: rows * cell, channels: 4, background: { r: 10, g: 12, b: 18, alpha: 1 } },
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
