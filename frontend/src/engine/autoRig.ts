import * as THREE from 'three';
import type { RigConfig, RigPoint } from '../types/vtt';
import type { MiniAnimationControl } from './modelNormalizer';

/**
 * Auto-rig humanoide estilo Mixamo/Meshy para modelos 3D sem esqueleto (STL/OBJ/GLB).
 *
 * - Suporta estimativa automatica dos pontos (`estimateRigConfig`) E mapeamento
 *   manual pelo usuario (`rigConfig`), posicionando exatamente cada junta no modelo.
 * - Aplica skinning com separacao anatomica (perna esquerda nao puxa perna direita,
 *   bracos nao rasgam o tronco, cabeca fica firme acima do pescoco).
 * - Gera 24 ossos, incluindo palmas, dedos e capa segmentada, com animacoes suaves: idle, andar, correr, alerta,
 *   conversa, ataque, dano e morte.
 */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const damp = (cur: number, target: number, rate: number, dt: number) =>
  target + (cur - target) * Math.exp(-rate * dt);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const MAX_VERTICES = 2_500_000;

export type RigLandmarkKey =
  | 'chin'
  | 'chest'
  | 'groin'
  | 'shoulderL'
  | 'elbowL'
  | 'wristL'
  | 'handL'
  | 'fingerL'
  | 'shoulderR'
  | 'elbowR'
  | 'wristR'
  | 'handR'
  | 'fingerR'
  | 'kneeL'
  | 'ankleL'
  | 'toeL'
  | 'kneeR'
  | 'ankleR'
  | 'toeR';

export const RIG_LANDMARK_KEYS: RigLandmarkKey[] = [
  'chin',
  'chest',
  'groin',
  'shoulderL',
  'elbowL',
  'wristL',
  'handL',
  'fingerL',
  'shoulderR',
  'elbowR',
  'wristR',
  'handR',
  'fingerR',
  'kneeL',
  'ankleL',
  'toeL',
  'kneeR',
  'ankleR',
  'toeR',
];

export const RIG_MIRROR_PAIRS: Partial<Record<RigLandmarkKey, RigLandmarkKey>> = {
  shoulderL: 'shoulderR',
  shoulderR: 'shoulderL',
  elbowL: 'elbowR',
  elbowR: 'elbowL',
  wristL: 'wristR',
  wristR: 'wristL',
  handL: 'handR',
  handR: 'handL',
  fingerL: 'fingerR',
  fingerR: 'fingerL',
  kneeL: 'kneeR',
  kneeR: 'kneeL',
  ankleL: 'ankleR',
  ankleR: 'ankleL',
  toeL: 'toeR',
  toeR: 'toeL',
};

// Indices dos 24 ossos (maos/dedos independentes + capa em tres segmentos).
const B = {
  pelvis: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  uarmL: 5,
  foreL: 6,
  handL: 7,
  palmL: 8,
  fingersL: 9,
  uarmR: 10,
  foreR: 11,
  handR: 12,
  palmR: 13,
  fingersR: 14,
  thighL: 15,
  shinL: 16,
  footL: 17,
  thighR: 18,
  shinR: 19,
  footR: 20,
  capeTop: 21,
  capeMid: 22,
  capeTip: 23,
} as const;
const BONE_COUNT = 24;
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 8, 2, 10, 11, 12, 13, 0, 15, 16, 0, 18, 19, 2, 21, 22];

interface Segment {
  bone: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  region: 'torso' | 'head' | 'armL' | 'armR' | 'legL' | 'legR';
}

export interface ModelBodyFrame {
  L: THREE.Vector3;
  U: THREE.Vector3;
  F: THREE.Vector3;
  hMin: number;
  hMax: number;
  H: number;
  ac: number;
  cc: number;
}

function distToSegmentSq(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  const t = lenSq > 1e-12 ? clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1) : 0;
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  const dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[clamp(Math.floor(p * (sorted.length - 1)), 0, sorted.length - 1)];
}

/** Converte um ponto normalizado RigPoint para o espaco local do `inner`. */
export function rigPointToLocal(frame: ModelBodyFrame, rp: RigPoint): THREE.Vector3 {
  return new THREE.Vector3()
    .addScaledVector(frame.L, frame.ac + rp.x * frame.H)
    .addScaledVector(frame.U, frame.hMin + rp.y * frame.H)
    .addScaledVector(frame.F, frame.cc + rp.z * frame.H);
}

/** Converte uma posicao no espaco local do `inner` para RigPoint normalizado. */
export function localToRigPoint(frame: ModelBodyFrame, pt: THREE.Vector3): RigPoint {
  return {
    x: Number(((pt.dot(frame.L) - frame.ac) / frame.H).toFixed(4)),
    y: Number(clamp((pt.dot(frame.U) - frame.hMin) / frame.H, 0.01, 0.99).toFixed(4)),
    z: Number(((pt.dot(frame.F) - frame.cc) / frame.H).toFixed(4)),
  };
}

function collectMeshData(
  inner: THREE.Object3D,
  upIn: THREE.Vector3,
  forwardIn: THREE.Vector3
) {
  inner.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  inner.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry?.attributes?.position) {
      meshes.push(o as THREE.Mesh);
    }
  });
  if (meshes.length === 0) return null;
  const totalVerts = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  if (totalVerts < 12 || totalVerts > MAX_VERTICES) return null;

  const U = upIn.clone().normalize();
  const F = forwardIn.clone().sub(U.clone().multiplyScalar(forwardIn.dot(U)));
  if (F.lengthSq() < 1e-6) F.set(1, 0, 0).sub(U.clone().multiplyScalar(U.x));
  F.normalize();
  const L = U.clone().cross(F).normalize();

  const invInner = inner.matrixWorld.clone().invert();
  const positions: Float32Array[] = [];
  const bakes: THREE.Matrix4[] = [];
  const hs: number[] = [];
  const as: number[] = [];
  const cs: number[] = [];
  const v = new THREE.Vector3();
  // Subamostra para analise rapida mesmo em modelos high-poly (>100k vertices)
  const sampleStride = Math.max(1, Math.floor(totalVerts / 60_000));

  for (const mesh of meshes) {
    const bake = invInner.clone().multiply(mesh.matrixWorld);
    bakes.push(bake);
    const pos = mesh.geometry.attributes.position;
    const arr = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(bake);
      arr[i * 3] = v.x;
      arr[i * 3 + 1] = v.y;
      arr[i * 3 + 2] = v.z;
      if (i % sampleStride === 0) {
        hs.push(v.dot(U));
        as.push(v.dot(L));
        cs.push(v.dot(F));
      }
    }
    positions.push(arr);
  }

  let hMin = Infinity;
  let hMax = -Infinity;
  for (const h of hs) {
    if (h < hMin) hMin = h;
    if (h > hMax) hMax = h;
  }
  const H = hMax - hMin;
  if (!(H > 1e-6)) return null;

  const lowerBody: number[] = [];
  const lowerBodyC: number[] = [];
  for (let i = 0; i < hs.length; i += 1) {
    if (hs[i] < hMin + 0.6 * H && hs[i] > hMin + 0.1 * H) {
      lowerBody.push(as[i]);
      lowerBodyC.push(cs[i]);
    }
  }
  const ac = percentile(lowerBody.length ? lowerBody : as, 0.5);
  const cc = percentile(lowerBodyC.length ? lowerBodyC : cs, 0.5);

  const frame: ModelBodyFrame = { L, U, F, hMin, hMax, H, ac, cc };
  return { meshes, positions, bakes, hs, as, cs, frame };
}

/**
 * Calcula o frame corporal do modelo e estima automaticamente os pontos iniciais
 * do esqueleto (estilo Mixamo/Meshy) para exibicao e ajuste no editor visual.
 */
/**
 * Detecta se um modelo humanoide foi exportado "de lado" (+X / -X) ou de costas (-Z)
 * analisando a separacao das duas pernas, largura dos ombros e ponta dos pes.
 * Retorna o ajuste de rotacao Y em radianos (0, +PI/2, -PI/2 ou PI) para que o
 * personagem olhe para +Z e ande sempre para frente como humano.
 */
export function detectHumanoidForwardYaw(
  inner: THREE.Object3D,
  rotXRad: number,
  rotZRad: number
): number {
  inner.updateMatrixWorld(true);
  const invInner = inner.matrixWorld.clone().invert();
  const orient = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(rotXRad, 0, rotZRad, 'XYZ')
  );
  const meshes: THREE.Mesh[] = [];
  inner.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry?.attributes?.position) {
      meshes.push(o as THREE.Mesh);
    }
  });
  if (meshes.length === 0) return 0;
  const totalVerts = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
  if (totalVerts < 30 || totalVerts > MAX_VERTICES) return 0;

  const stride = Math.max(1, Math.floor(totalVerts / 40_000));
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const m = orient.clone().multiply(invInner.clone().multiply(mesh.matrixWorld));
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      xs.push(v.x);
      ys.push(v.y);
      zs.push(v.z);
    }
  }
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const y of ys) {
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const H = yMax - yMin;
  if (!(H > 1e-5)) return 0;

  // Centros de massa no tronco/pernas
  const midX: number[] = [];
  const midZ: number[] = [];
  const shX: number[] = [];
  const shZ: number[] = [];
  for (let i = 0; i < ys.length; i += 1) {
    const yn = (ys[i] - yMin) / H;
    if (yn >= 0.08 && yn <= 0.42) {
      midX.push(xs[i]);
      midZ.push(zs[i]);
    } else if (yn >= 0.62 && yn <= 0.82) {
      shX.push(xs[i]);
      shZ.push(zs[i]);
    }
  }
  if (midX.length < 20 || shX.length < 20) return 0;
  const cx = percentile(midX, 0.5);
  const cz = percentile(midZ, 0.5);

  // Mede separacao das pernas (bimodalidade = vazio no meio, massa nos dois lados)
  const band = 0.035 * H;
  const legScore = (vals: number[], center: number) => {
    let mid = 0;
    let pos = 0;
    let neg = 0;
    for (const val of vals) {
      const d = val - center;
      if (Math.abs(d) < band) mid += 1;
      else if (d > 0) pos += 1;
      else neg += 1;
    }
    const n = vals.length || 1;
    const balance = Math.min(pos, neg) / n;
    const hollow = 1 - mid / n;
    return balance * hollow;
  };
  const legScoreX = legScore(midX, cx);
  const legScoreZ = legScore(midZ, cz);

  // Largura dos ombros (percentil 15..85 ignora pontas de armas/capas)
  const spanX = percentile(shX, 0.85) - percentile(shX, 0.15);
  const spanZ = percentile(shZ, 0.85) - percentile(shZ, 0.15);

  // Protrusao dos pes (sola y=0..0.09 vs canela y=0.14..0.28) indica para onde o pe aponta
  let footX = 0;
  let footZ = 0;
  let footN = 0;
  let shinX = 0;
  let shinZ = 0;
  let shinN = 0;
  for (let i = 0; i < ys.length; i += 1) {
    const yn = (ys[i] - yMin) / H;
    if (yn >= 0.0 && yn <= 0.09) {
      footX += xs[i];
      footZ += zs[i];
      footN += 1;
    } else if (yn >= 0.14 && yn <= 0.28) {
      shinX += xs[i];
      shinZ += zs[i];
      shinN += 1;
    }
  }
  const footShiftX = footN && shinN ? footX / footN - shinX / shinN : 0;
  const footShiftZ = footN && shinN ? footZ / footN - shinZ / shinN : 0;

  // Caso 1: Modelo exportado DE LADO (pernas separadas em Z e ombros mais largos em Z que X)
  if (legScoreZ > legScoreX * 1.2 && spanZ > spanX * 1.12) {
    // Se os pes apontam para +X, gira -90° (-PI/2) para apontar para +Z; se -X, gira +90° (+PI/2)
    return footShiftX >= 0 ? -Math.PI / 2 : Math.PI / 2;
  }

  // Caso 2: Modelo exportado DE COSTAS (pes apontam claramente para -Z)
  if (footShiftZ < -0.025 * H && spanX >= spanZ * 0.9) {
    return Math.PI;
  }

  return 0;
}

export function analyzeModelForRig(
  inner: THREE.Object3D,
  upIn: THREE.Vector3,
  forwardIn: THREE.Vector3
): { frame: ModelBodyFrame; config: RigConfig } | null {
  const data = collectMeshData(inner, upIn, forwardIn);
  if (!data) return null;
  const { hs, as, cs, frame } = data;
  const { L, U, F, hMin, H, ac, cc } = frame;

  // Ignora vertices muito atras das costas (capa / asas) ao estimar tronco, pernas e bracos.
  const frontLimit = cc - 0.1 * H;
  const SLICES = 48;
  const sliceTotal = new Array<number>(SLICES).fill(0);
  const sliceCenter = new Array<number>(SLICES).fill(0);
  const sliceLeft = new Array<number>(SLICES).fill(0);
  const sliceRight = new Array<number>(SLICES).fill(0);
  const band = 0.035 * H;
  for (let i = 0; i < hs.length; i += 1) {
    if (cs[i] < frontLimit) continue;
    const s = clamp(Math.floor(((hs[i] - hMin) / H) * SLICES), 0, SLICES - 1);
    sliceTotal[s] += 1;
    const da = as[i] - ac;
    if (Math.abs(da) < band) sliceCenter[s] += 1;
    else if (da > 0) sliceLeft[s] += 1;
    else sliceRight[s] += 1;
  }
  let lastBimodal = -1;
  let misses = 0;
  for (let s = 0; s < Math.floor(SLICES * 0.7); s += 1) {
    const n = sliceTotal[s];
    const bimodal =
      n > 0 &&
      sliceCenter[s] / n < 0.12 &&
      sliceLeft[s] / n > 0.15 &&
      sliceRight[s] / n > 0.15;
    if (bimodal) {
      lastBimodal = s;
      misses = 0;
    } else if (lastBimodal >= 0) {
      misses += 1;
      if (misses >= 3) break;
    }
  }
  let hipH = hMin + (lastBimodal >= 0 ? ((lastBimodal + 1.5) / SLICES) * H : 0.46 * H);
  hipH = clamp(hipH, hMin + 0.4 * H, hMin + 0.56 * H);

  const neckH = hMin + 0.78 * H;
  const shoulderH = hipH + 0.87 * (neckH - hipH);

  // Mede a largura real do torax abaixo da linha dos bracos (evita cintura fina e bracos abertos)
  // usando percentil 92 para posicionar a junta do ombro na borda externa do deltoide, nao na clavicula.
  const torsoLo = hipH + 0.35 * (neckH - hipH);
  const torsoHi = hipH + 0.65 * (neckH - hipH);
  const torsoAbs: number[] = [];
  for (let i = 0; i < hs.length; i += 1) {
    if (cs[i] >= frontLimit && hs[i] >= torsoLo && hs[i] <= torsoHi) {
      torsoAbs.push(Math.abs(as[i] - ac));
    }
  }
  const tw = clamp(percentile(torsoAbs, 0.92), 0.125 * H, 0.19 * H);

  const pt = (a: number, h: number, c: number) =>
    new THREE.Vector3().addScaledVector(L, a).addScaledVector(U, h).addScaledVector(F, c);

  const legLat = { 1: ac + 0.1 * H, [-1]: ac - 0.1 * H } as Record<number, number>;
  const legFwd = { 1: cc, [-1]: cc } as Record<number, number>;
  for (const sgn of [1, -1]) {
    let sumA = 0;
    let sumC = 0;
    let n = 0;
    for (let i = 0; i < hs.length; i += 1) {
      if (
        cs[i] >= frontLimit &&
        hs[i] < hipH &&
        Math.sign(as[i] - ac) === sgn &&
        Math.abs(as[i] - ac) > band * 0.5 &&
        Math.abs(as[i] - ac) < 0.22 * H
      ) {
        sumA += as[i];
        sumC += cs[i];
        n += 1;
      }
    }
    if (n >= 10) {
      legLat[sgn] = sumA / n;
      legFwd[sgn] = sumC / n;
    }
  }
  const legSpan = hipH - hMin;
  const kneeH = hMin + 0.5 * legSpan;
  const ankleH = hMin + 0.08 * legSpan + 0.005 * H;

  // Limita o alcance do braco (<= 0.48*H) para nao confundir ponta de espada longa ou cajado
  // com a mao, sem cortar maos de personagens largos em T-pose (ex.: barbaro, orc, minotauro).
  // Em T-pose/A-pose aberta, prioriza o vertice mais lateral (evita confundir saia/quadril abaixo do ombro com a mao!).
  const maxArmReachSq = (0.48 * H) * (0.48 * H);
  const armInfo: Record<number, { S: THREE.Vector3; T: THREE.Vector3 }> = {};
  for (const sgn of [1, -1]) {
    const S = pt(ac + sgn * tw, shoulderH, cc);
    let bestWide: THREE.Vector3 | null = null;
    let bestWideLat = tw + 0.12 * H;
    let best: THREE.Vector3 | null = null;
    let bestD = 0;
    const q = new THREE.Vector3();
    for (let i = 0; i < hs.length; i += 1) {
      if (cs[i] < frontLimit) continue;
      if (Math.sign(as[i] - ac) !== sgn) continue;
      const lat = Math.abs(as[i] - ac);
      if (lat < tw * 0.9 || lat > tw + 0.48 * H) continue;
      if (hs[i] < hipH - 0.06 * H || hs[i] > shoulderH + 0.14 * H) continue;
      q.set(0, 0, 0).addScaledVector(L, as[i]).addScaledVector(U, hs[i]).addScaledVector(F, cs[i]);
      const d = q.distanceToSquared(S);
      if (d <= maxArmReachSq) {
        if (hs[i] >= hipH + 0.15 * (neckH - hipH) && lat > bestWideLat) {
          bestWideLat = lat;
          bestWide = q.clone();
        }
        if (d > bestD) {
          bestD = d;
          best = q.clone();
        }
      }
    }
    const T = bestWide || best || pt(ac + sgn * (tw + 0.28 * H), shoulderH - 0.18 * H, cc);
    armInfo[sgn] = { S, T };
  }

  const config: RigConfig = {
    enabled: true,
    chin: localToRigPoint(frame, pt(ac, neckH, cc)),
    chest: localToRigPoint(frame, pt(ac, shoulderH, cc)),
    groin: localToRigPoint(frame, pt(ac, hipH, cc)),
    shoulderL: localToRigPoint(frame, armInfo[1].S),
    elbowL: localToRigPoint(frame, armInfo[1].S.clone().lerp(armInfo[1].T, 0.48)),
    wristL: localToRigPoint(frame, armInfo[1].S.clone().lerp(armInfo[1].T, 0.85)),
    handL: localToRigPoint(frame, armInfo[1].S.clone().lerp(armInfo[1].T, 0.93)),
    fingerL: localToRigPoint(frame, armInfo[1].T),
    shoulderR: localToRigPoint(frame, armInfo[-1].S),
    elbowR: localToRigPoint(frame, armInfo[-1].S.clone().lerp(armInfo[-1].T, 0.48)),
    wristR: localToRigPoint(frame, armInfo[-1].S.clone().lerp(armInfo[-1].T, 0.85)),
    handR: localToRigPoint(frame, armInfo[-1].S.clone().lerp(armInfo[-1].T, 0.93)),
    fingerR: localToRigPoint(frame, armInfo[-1].T),
    kneeL: localToRigPoint(frame, pt(legLat[1], kneeH, legFwd[1])),
    ankleL: localToRigPoint(frame, pt(legLat[1], ankleH, legFwd[1])),
    toeL: localToRigPoint(frame, pt(legLat[1], hMin + 0.02 * H, legFwd[1] + 0.09 * H)),
    kneeR: localToRigPoint(frame, pt(legLat[-1], kneeH, legFwd[-1])),
    ankleR: localToRigPoint(frame, pt(legLat[-1], ankleH, legFwd[-1])),
    toeR: localToRigPoint(frame, pt(legLat[-1], hMin + 0.02 * H, legFwd[-1] + 0.09 * H)),
  };

  return { frame, config };
}

export function createAutoRig(
  inner: THREE.Object3D,
  upIn: THREE.Vector3,
  forwardIn: THREE.Vector3,
  customRig?: RigConfig | null
): MiniAnimationControl | null {
  const data = collectMeshData(inner, upIn, forwardIn);
  if (!data) return null;
  const { meshes, positions, bakes, frame } = data;
  const { L, U, F, hMin, hMax, H, ac, cc } = frame;

  let cfg: RigConfig | undefined = customRig || undefined;
  const customTipL = customRig?.fingerL || customRig?.wristL;
  const customTipR = customRig?.fingerR || customRig?.wristR;
  const customArmsLookDown = Boolean(
    customRig &&
      customTipL &&
      customTipR &&
      customRig.shoulderL.y - customTipL.y > 0.18 &&
      Math.abs(customTipL.x - customRig.shoulderL.x) < 0.22 &&
      customRig.shoulderR.y - customTipR.y > 0.18 &&
      Math.abs(customTipR.x - customRig.shoulderR.x) < 0.22
  );
  if (!cfg || customArmsLookDown) {
    const estimated = analyzeModelForRig(inner, upIn, forwardIn);
    if (!cfg) {
      cfg = estimated?.config;
    } else if (estimated?.config) {
      const est = estimated.config;
      const estTipL = est.fingerL || est.wristL;
      const estTipR = est.fingerR || est.wristR;
      const meshHasOpenArms =
        Math.abs(estTipL.x - est.shoulderL.x) > 0.24 ||
        Math.abs(estTipR.x - est.shoulderR.x) > 0.24;
      if (meshHasOpenArms) {
        cfg = {
          ...cfg,
          shoulderL: est.shoulderL,
          elbowL: est.elbowL,
          wristL: est.wristL,
          handL: est.handL,
          fingerL: est.fingerL,
          shoulderR: est.shoulderR,
          elbowR: est.elbowR,
          wristR: est.wristR,
          handR: est.handR,
          fingerR: est.fingerR,
        };
      }
    }
  }
  if (!cfg) return null;

  const pt = (rp: RigPoint) => rigPointToLocal(frame, rp);

  const pChin = pt(cfg.chin);
  const pChest = pt(cfg.chest);
  const pGroin = pt(cfg.groin);
  const pShoulderL = pt(cfg.shoulderL);
  const pElbowL = pt(cfg.elbowL);
  const pWristL = pt(cfg.wristL);
  const pHandL = cfg.handL
    ? pt(cfg.handL)
    : pWristL.clone().add(pWristL.clone().sub(pElbowL).multiplyScalar(0.22));
  const pFingerL = cfg.fingerL
    ? pt(cfg.fingerL)
    : pWristL.clone().add(pWristL.clone().sub(pElbowL).multiplyScalar(0.42));
  const pShoulderR = pt(cfg.shoulderR);
  const pElbowR = pt(cfg.elbowR);
  const pWristR = pt(cfg.wristR);
  const pHandR = cfg.handR
    ? pt(cfg.handR)
    : pWristR.clone().add(pWristR.clone().sub(pElbowR).multiplyScalar(0.22));
  const pFingerR = cfg.fingerR
    ? pt(cfg.fingerR)
    : pWristR.clone().add(pWristR.clone().sub(pElbowR).multiplyScalar(0.42));
  const pKneeL = pt(cfg.kneeL);
  const pAnkleL = pt(cfg.ankleL);
  const pToeL = cfg.toeL
    ? pt(cfg.toeL)
    : pAnkleL.clone().addScaledVector(F, 0.09 * H).addScaledVector(U, -0.02 * H);
  const pKneeR = pt(cfg.kneeR);
  const pAnkleR = pt(cfg.ankleR);
  const pToeR = cfg.toeR
    ? pt(cfg.toeR)
    : pAnkleR.clone().addScaledVector(F, 0.09 * H).addScaledVector(U, -0.02 * H);

  // Acessorios opcionais mapeados pelo usuario (espada/cajado, escudo, capa)
  const weaponRSeg = cfg.weaponR?.enabled
    ? {
        a: pt(cfg.weaponR.base),
        b: pt(cfg.weaponR.tip),
        r: (cfg.weaponR.radius ?? 0.075) * H,
      }
    : null;
  const weaponLSeg = cfg.weaponL?.enabled
    ? {
        a: pt(cfg.weaponL.base),
        b: pt(cfg.weaponL.tip),
        r: (cfg.weaponL.radius ?? 0.085) * H,
      }
    : null;
  const capeSeg = cfg.cape?.enabled
    ? {
        a: pt(cfg.cape.base),
        b: pt(cfg.cape.tip),
        r: (cfg.cape.radius ?? 0.15) * H,
      }
    : null;

  const fingerTipL = pFingerL
    .clone()
    .add(pFingerL.clone().sub(pHandL).multiplyScalar(0.15));
  const fingerTipR = pFingerR
    .clone()
    .add(pFingerR.clone().sub(pHandR).multiplyScalar(0.15));

  // Quadril esquerdo e direito derivados da virilha + joelhos
  const hipL = pGroin.clone().lerp(
    new THREE.Vector3()
      .addScaledVector(L, pKneeL.dot(L))
      .addScaledVector(U, pGroin.dot(U))
      .addScaledVector(F, pKneeL.dot(F)),
    0.85
  );
  const hipR = pGroin.clone().lerp(
    new THREE.Vector3()
      .addScaledVector(L, pKneeR.dot(L))
      .addScaledVector(U, pGroin.dot(U))
      .addScaledVector(F, pKneeR.dot(F)),
    0.85
  );

  // ---- Juntas (espaco local do modelo) ----
  const J: THREE.Vector3[] = new Array(BONE_COUNT);
  J[B.pelvis] = pGroin.clone();
  J[B.spine] = pGroin.clone().lerp(pChest, 0.5);
  J[B.chest] = pChest.clone();
  J[B.neck] = pChin.clone();
  J[B.head] = pChin.clone().addScaledVector(U, 0.025 * H);

  J[B.uarmL] = pShoulderL.clone();
  J[B.foreL] = pElbowL.clone();
  J[B.handL] = pWristL.clone();
  J[B.palmL] = pHandL.clone();
  J[B.fingersL] = pFingerL.clone();

  J[B.uarmR] = pShoulderR.clone();
  J[B.foreR] = pElbowR.clone();
  J[B.handR] = pWristR.clone();
  J[B.palmR] = pHandR.clone();
  J[B.fingersR] = pFingerR.clone();

  J[B.thighL] = hipL;
  J[B.shinL] = pKneeL.clone();
  J[B.footL] = pAnkleL.clone();

  J[B.thighR] = hipR;
  J[B.shinR] = pKneeR.clone();
  J[B.footR] = pAnkleR.clone();

  const capeTop = capeSeg
    ? capeSeg.a.clone()
    : pChest.clone().addScaledVector(F, -0.09 * H);
  const capeBottom = capeSeg
    ? capeSeg.b.clone()
    : new THREE.Vector3()
        .addScaledVector(L, ac)
        .addScaledVector(U, hMin + 0.12 * H)
        .addScaledVector(F, Math.min(pGroin.dot(F), pAnkleL.dot(F), pAnkleR.dot(F)) - 0.11 * H);
  J[B.capeTop] = capeTop;
  J[B.capeMid] = capeTop.clone().lerp(capeBottom, 0.5);
  J[B.capeTip] = capeBottom;

  const sides = [
    {
      sgn: 1,
      u: B.uarmL,
      f: B.foreL,
      h: B.handL,
      p: B.palmL,
      fg: B.fingersL,
      t: B.thighL,
      s: B.shinL,
      ft: B.footL,
      tip: fingerTipL,
      armRegion: 'armL' as const,
      legRegion: 'legL' as const,
    },
    {
      sgn: -1,
      u: B.uarmR,
      f: B.foreR,
      h: B.handR,
      p: B.palmR,
      fg: B.fingersR,
      t: B.thighR,
      s: B.shinR,
      ft: B.footR,
      tip: fingerTipR,
      armRegion: 'armR' as const,
      legRegion: 'legR' as const,
    },
  ];

  const armDirs: Record<number, THREE.Vector3> = {};
  for (const sd of sides) {
    const dir = sd.tip.clone().sub(J[sd.u]);
    armDirs[sd.sgn] =
      dir.lengthSq() > 1e-6
        ? dir.normalize()
        : L.clone().multiplyScalar(sd.sgn).addScaledVector(U, -0.5).normalize();
  }

  // ---- Segmentos com separacao anatomica ----
  const headTop = new THREE.Vector3()
    .addScaledVector(L, ac)
    .addScaledVector(U, hMax)
    .addScaledVector(F, cc);
  const segs: Segment[] = [
    {
      bone: B.pelvis,
      a: pGroin.clone().addScaledVector(U, -0.04 * H),
      b: J[B.spine],
      region: 'torso',
    },
    { bone: B.spine, a: J[B.spine], b: J[B.chest], region: 'torso' },
    { bone: B.chest, a: J[B.chest], b: pChin.clone().addScaledVector(U, -0.02 * H), region: 'torso' },
    { bone: B.neck, a: pChin.clone().addScaledVector(U, -0.02 * H), b: J[B.head], region: 'head' },
    { bone: B.head, a: J[B.head], b: headTop, region: 'head' },
  ];
  for (const sd of sides) {
    segs.push(
      { bone: sd.u, a: J[sd.u], b: J[sd.f], region: sd.armRegion },
      { bone: sd.f, a: J[sd.f], b: J[sd.h], region: sd.armRegion },
      { bone: sd.h, a: J[sd.h], b: J[sd.p], region: sd.armRegion },
      { bone: sd.p, a: J[sd.p], b: J[sd.fg], region: sd.armRegion },
      { bone: sd.fg, a: J[sd.fg], b: sd.tip, region: sd.armRegion },
      { bone: sd.t, a: J[sd.t], b: J[sd.s], region: sd.legRegion },
      { bone: sd.s, a: J[sd.s], b: J[sd.ft], region: sd.legRegion },
      {
        bone: sd.ft,
        a: J[sd.ft],
        b: sd.sgn === 1 ? pToeL : pToeR,
        region: sd.legRegion,
      }
    );
  }

  // ---- Esqueleto ----
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < BONE_COUNT; i += 1) {
    const bone = new THREE.Bone();
    bone.name = `rig_${i}`;
    bones.push(bone);
  }
  for (let i = 0; i < BONE_COUNT; i += 1) {
    const parent = PARENT[i];
    if (parent < 0) {
      bones[i].position.copy(J[i]);
    } else {
      bones[i].position.copy(J[i]).sub(J[parent]);
      bones[parent].add(bones[i]);
    }
  }
  inner.add(bones[0]);

  // ---- Skinning com separacao anatomica + protecao de cajado/espada e capa ----
  const groinH = pGroin.dot(U);
  const chinH = pChin.dot(U);
  const shoulderLatL = pShoulderL.dot(L);
  const shoulderLatR = pShoulderR.dot(L);
  const wristLatL = pWristL.dot(L);
  const wristFwdL = pWristL.dot(F);
  const wristHL = pWristL.dot(U);
  const wristLatR = pWristR.dot(L);
  const wristFwdR = pWristR.dot(F);
  const wristHR = pWristR.dot(U);
  const legLatL = pKneeL.dot(L);
  const legFwdL = pKneeL.dot(F);
  const legLatR = pKneeR.dot(L);
  const legFwdR = pKneeR.dot(F);
  const ankleFwdMin = Math.min(pAnkleL.dot(F), pAnkleR.dot(F));
  const capeBackLimit = Math.min(pGroin.dot(F), legFwdL, legFwdR, ankleFwdMin) - 0.078 * H;
  const eps = 0.012 * H;
  const hasCustomRig = Boolean(customRig?.enabled);
  const idx = new Uint16Array(4);
  const wgt = new Float32Array(4);
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const p = new THREE.Vector3();
  let heldVertsL = 0;
  let heldVertsR = 0;

  meshes.forEach((mesh, mi) => {
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(bakes[mi]);
    const count = geo.attributes.position.count;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    const arr = positions[mi];

    for (let i = 0; i < count; i += 1) {
      p.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
      const pH = p.dot(U);
      const pA = p.dot(L);
      const pF = p.dot(F);
      const isLeft = pA >= ac;

      // Distancia real aos segmentos das pernas e pes: protege botas, joelhos e canelas
      // de serem puxados por capa ou ponta de espada proxima.
      const dLegSegL = Math.sqrt(
        Math.min(
          distToSegmentSq(p, hipL, pKneeL),
          distToSegmentSq(p, pKneeL, pAnkleL),
          distToSegmentSq(p, pAnkleL, pToeL)
        )
      );
      const dLegSegR = Math.sqrt(
        Math.min(
          distToSegmentSq(p, hipR, pKneeR),
          distToSegmentSq(p, pKneeR, pAnkleR),
          distToSegmentSq(p, pAnkleR, pToeR)
        )
      );
      const minLegSegDist = Math.min(dLegSegL, dLegSegR);
      const inProtectedLegCore = pH < groinH + 0.02 * H && minLegSegDist < 0.088 * H;

      // 0. Acessorios mapeados manualmente tem prioridade, mas NUNCA roubam vertices da bota/perna!
      if (weaponRSeg && !inProtectedLegCore) {
        const dW = Math.sqrt(distToSegmentSq(p, weaponRSeg.a, weaponRSeg.b));
        if (dW <= weaponRSeg.r && (pH >= groinH || dW < minLegSegDist * 0.72)) {
          heldVertsR += 1;
          skinIndex[i * 4] = B.palmR;
          skinWeight[i * 4] = 1;
          continue;
        }
      }
      if (weaponLSeg && !inProtectedLegCore) {
        const dW = Math.sqrt(distToSegmentSq(p, weaponLSeg.a, weaponLSeg.b));
        if (dW <= weaponLSeg.r && (pH >= groinH || dW < minLegSegDist * 0.72)) {
          heldVertsL += 1;
          skinIndex[i * 4] = B.palmL;
          skinWeight[i * 4] = 1;
          continue;
        }
      }
      if (
        capeSeg &&
        !inProtectedLegCore &&
        pF < capeBackLimit &&
        distToSegmentSq(p, capeSeg.a, capeSeg.b) <= capeSeg.r * capeSeg.r
      ) {
        // Capa mapeada: distribui o tecido em tres segmentos flexiveis,
        // bem atras dos calcanhares para nunca puxar botas/pes.
        const capeTopH = capeSeg.a.dot(U);
        const capeBotH = capeSeg.b.dot(U);
        const span = Math.max(0.05 * H, capeTopH - capeBotH);
        const frac = clamp((capeTopH - pH) / span, 0, 1);
        if (frac < 1 / 3) {
          const blend = frac * 3;
          skinIndex[i * 4] = B.chest;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeTop;
          skinWeight[i * 4 + 1] = blend;
        } else if (frac < 2 / 3) {
          const blend = (frac - 1 / 3) * 3;
          skinIndex[i * 4] = B.capeTop;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeMid;
          skinWeight[i * 4 + 1] = blend;
        } else {
          const blend = (frac - 2 / 3) * 3;
          skinIndex[i * 4] = B.capeMid;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeTip;
          skinWeight[i * 4 + 1] = blend;
        }
        continue;
      }

      // 1. Arma / cajado / espada rigida na mao (somente quando NAO ha rig manual mapeado):
      // exige distancia segura das pernas/botas para nunca puxar vertices dos pes!
      if (!hasCustomRig && !inProtectedLegCore) {
        const dLegL = Math.hypot(pA - legLatL, pF - legFwdL);
        const dLegR = Math.hypot(pA - legLatR, pF - legFwdR);
        const fingerTipLatL = fingerTipL.dot(L);
        const fingerTipLatR = fingerTipR.dot(L);
        const outsideHandL =
          Math.abs(pH - wristHL) > 0.08 * H ||
          Math.abs(pF - wristFwdL) > 0.08 * H ||
          pA > fingerTipLatL + 0.02 * H;
        const outsideHandR =
          Math.abs(pH - wristHR) > 0.08 * H ||
          Math.abs(pF - wristFwdR) > 0.08 * H ||
          pA < fingerTipLatR - 0.02 * H;
        const isHeldItemL =
          !weaponLSeg &&
          isLeft &&
          outsideHandL &&
          dLegL > 0.17 * H &&
          pA > Math.max(shoulderLatL, legLatL) + 0.09 * H &&
          pA >= wristLatL - 0.06 * H &&
          Math.abs(pF - wristFwdL) < 0.22 * H;
        const isHeldItemR =
          !weaponRSeg &&
          !isLeft &&
          outsideHandR &&
          dLegR > 0.17 * H &&
          pA < Math.min(shoulderLatR, legLatR) - 0.09 * H &&
          pA <= wristLatR + 0.06 * H &&
          Math.abs(pF - wristFwdR) < 0.22 * H;

        if (isHeldItemL) {
          heldVertsL += 1;
          skinIndex[i * 4] = B.palmL;
          skinWeight[i * 4] = 1;
          continue;
        }
        if (isHeldItemR) {
          heldVertsR += 1;
          skinIndex[i * 4] = B.palmR;
          skinWeight[i * 4] = 1;
          continue;
        }
      }

  // 2. Asas / halo atras das costas e capa atras das pernas:
      const chestFwd = pChest.dot(F);
      const maxShoulderSpan = Math.max(Math.abs(shoulderLatL - ac), Math.abs(shoulderLatR - ac));
      const inBackWingZone =
        pF < chestFwd - 0.08 * H &&
        pH >= groinH - 0.02 * H &&
        Math.abs(pA - ac) > maxShoulderSpan + 0.03 * H;
      if (inBackWingZone) {
        // Asas/auras nas costas acompanham o peito (sem serem rasgadas por bracos/pernas).
        const outerFrac = clamp((Math.abs(pA - ac) - maxShoulderSpan) / (0.35 * H), 0, 1);
        skinIndex[i * 4] = B.chest;
        skinWeight[i * 4] = 1 - outerFrac * 0.22;
        skinIndex[i * 4 + 1] = B.capeTop;
        skinWeight[i * 4 + 1] = outerFrac * 0.22;
        continue;
      }

      // Capa atras das costas/pernas: acompanha o tronco (peito/coluna/pelvis)
      // para nao rasgar nem esticar entre as duas pernas ao caminhar.
      const inCapeZone = !inProtectedLegCore && pF < capeBackLimit && pH < chinH;
      const inLowerLegs = !inCapeZone && pH < groinH - 0.02 * H;
      const inHeadZone = pH > chinH + 0.03 * H;
      const outsideArmL = !inCapeZone && pA > shoulderLatL + 0.01 * H && pH >= groinH - 0.06 * H;
      const outsideArmR = !inCapeZone && pA < shoulderLatR - 0.01 * H && pH >= groinH - 0.06 * H;
      const insideTorso =
        !inLowerLegs &&
        pA < shoulderLatL - 0.01 * H &&
        pA > shoulderLatR + 0.01 * H;

      // Mesmo sem mapeamento manual, a parte realmente traseira do manto usa a
      // cadeia da capa em vez de ser puxada pelas duas pernas ao caminhar.
      if (!capeSeg && inCapeZone) {
        const frac = clamp((chinH - pH) / Math.max(0.1 * H, chinH - hMin), 0, 1);
        if (frac < 1 / 3) {
          const blend = frac * 3;
          skinIndex[i * 4] = B.chest;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeTop;
          skinWeight[i * 4 + 1] = blend;
        } else if (frac < 2 / 3) {
          const blend = (frac - 1 / 3) * 3;
          skinIndex[i * 4] = B.capeTop;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeMid;
          skinWeight[i * 4 + 1] = blend;
        } else {
          const blend = (frac - 2 / 3) * 3;
          skinIndex[i * 4] = B.capeMid;
          skinWeight[i * 4] = 1 - blend;
          skinIndex[i * 4 + 1] = B.capeTip;
          skinWeight[i * 4 + 1] = blend;
        }
        continue;
      }

      const best: Array<{ bone: number; w: number }> = [];
      for (const seg of segs) {
        if (inCapeZone) {
          if (seg.region !== 'torso') continue;
        }
        // Evita que a perna esquerda puxe vertices da direita (e vice-versa)
        if (inLowerLegs) {
          if (isLeft && seg.region === 'legR') continue;
          if (!isLeft && seg.region === 'legL') continue;
          if (seg.region === 'armL' || seg.region === 'armR' || seg.region === 'head') continue;
        }
        // Evita que bracos puxem o outro lado, a cabeca ou a clavicula/peito interno
        if (insideTorso && (seg.region === 'armL' || seg.region === 'armR')) continue;
        if (outsideArmL && (seg.region === 'armR' || seg.region === 'legR')) continue;
        if (outsideArmR && (seg.region === 'armL' || seg.region === 'legL')) continue;
        if (inHeadZone && (seg.region === 'legL' || seg.region === 'legR')) continue;

        let d = Math.sqrt(distToSegmentSq(p, seg.a, seg.b)) + eps;
        // Pequeno bonus para a regiao anatomica correta
        if (inHeadZone && seg.region === 'head') d *= 0.72;
        if (outsideArmL && seg.region === 'armL') d *= 0.75;
        if (outsideArmR && seg.region === 'armR') d *= 0.75;

        const w = 1 / (d * d * d * d);
        const existing = best.find((e) => e.bone === seg.bone);
        if (existing) existing.w = Math.max(existing.w, w);
        else best.push({ bone: seg.bone, w });
      }
      best.sort((x, y) => y.w - x.w);
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        idx[k] = best[k]?.bone ?? 0;
        wgt[k] = best[k]?.w ?? 0;
        sum += wgt[k];
      }
      for (let k = 0; k < 4; k += 1) {
        skinIndex[i * 4 + k] = idx[k];
        skinWeight[i * 4 + k] = sum > 0 ? wgt[k] / sum : k === 0 ? 1 : 0;
      }
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    const skinned = new THREE.SkinnedMesh(geo, mesh.material);
    skinned.name = mesh.name;
    skinned.castShadow = false;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    skinnedMeshes.push(skinned);
  });
  meshes.forEach((mesh) => mesh.parent?.remove(mesh));
  for (const sk of skinnedMeshes) inner.add(sk);
  inner.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const sk of skinnedMeshes) sk.bind(skeleton);
  inner.userData.autoRigSkeleton = skeleton;
  inner.userData.autoRigRootBone = bones[0];

  // ---- Animacao procedural humanoide ----
  const q = (axis: THREE.Vector3, angle: number) =>
    new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const localFrom = (pw: THREE.Quaternion, G: THREE.Quaternion) =>
    pw.clone().invert().multiply(G).multiply(pw);

  // So abaixa o braco se ele estiver em pose T/A aberta sem arma mapeada.
  // Em malhas high-poly (400k+ vertices), um bracelete ou polegar pode ter >40 vertices,
  // entao o limiar escala com o total de vertices (0.8%) e nunca bloqueia T-pose horizontal (>0.72).
  const totalSkinVerts = positions.reduce((acc, a) => acc + a.length / 3, 0);
  const heldMinVerts = Math.max(80, Math.round(totalSkinVerts * 0.008));
  const hasHeldItem: Record<number, boolean> = {
    1: Boolean(weaponLSeg) || heldVertsL > heldMinVerts,
    [-1]: Boolean(weaponRSeg) || heldVertsR > heldMinVerts,
  };
  const armFlexAxis = L.clone().negate().normalize();
  const armSetup: Record<
    number,
    { drop: THREE.Quaternion; swingAxis: THREE.Vector3; dir: THREE.Vector3; poseScale: number }
  > = {};
  for (const sd of sides) {
    const dir = armDirs[sd.sgn];
    const down = U.clone().negate();
    const lateralAlign = Math.abs(dir.dot(L));
    const upAlign = dir.dot(U);
    const fwdAlign = dir.dot(F);
    const elevation = Math.acos(clamp(dir.dot(down), -1, 1));
    const dropAxis = dir.clone().cross(down);
    const ARM_REST_ANGLE = 0.28; // ~16° ao lado do corpo (igual ao animador nativo)
    const explicitWeapon = sd.sgn === 1 ? Boolean(weaponLSeg) : Boolean(weaponRSeg);
    const isHorizontalTPose =
      !explicitWeapon &&
      (!hasHeldItem[sd.sgn] || lateralAlign > 0.72) &&
      lateralAlign > 0.5 &&
      elevation > ARM_REST_ANGLE + 0.08 &&
      upAlign < 0.45 &&
      Math.abs(fwdAlign) < 0.45 &&
      dropAxis.lengthSq() > 1e-6;
    const dropAngle = isHorizontalTPose
      ? Math.min(elevation - 0.12, elevation - ARM_REST_ANGLE)
      : 0;
    const dropQ = isHorizontalTPose
      ? q(dropAxis.normalize(), dropAngle)
      : new THREE.Quaternion();
    // Se o braco ja esta em pose especifica (levantado ou projetado a frente),
    // reduz o balanco para nao deslocar a mao da arma ou do corpo.
    const isPosedHighOrFwd = !isHorizontalTPose && (upAlign > -0.15 || fwdAlign > 0.35);
    const poseScale = isPosedHighOrFwd ? 0.2 : 1;
    armSetup[sd.sgn] = { drop: dropQ, swingAxis: armFlexAxis, dir, poseScale };
  }

  let t = 0;
  let phase = 0;
  let walking = false;
  let running = false;
  let alert = false;
  let talking = false;
  let dead = false;
  let speedCps = 2.3;
  let walkB = 0;
  let runB = 0;
  let alertB = 0;
  let talkB = 0;
  let deadK = 0;
  let oneShot: { kind: 'attack' | 'hit'; t: number; dur: number } | null = null;

  const pelvisRest = J[B.pelvis].clone();
  const hipRel = groinH - hMin;

  const update = (dt: number) => {
    const step = Math.min(dt, 0.1);
    t += step;
    walkB = damp(walkB, walking && !dead ? 1 : 0, 10, step);
    runB = damp(runB, walking && running && !dead ? 1 : 0, 8, step);
    alertB = damp(alertB, alert && !dead ? 1 : 0, 6, step);
    talkB = damp(talkB, talking && !dead ? 1 : 0, 5, step);
    deadK = damp(deadK, dead ? 1 : 0, dead ? 4.2 : 3, step);
    if (walkB > 0.02) {
      const cyclesPerSec = clamp(speedCps / 1.75, 0.65, 2.8);
      phase += step * cyclesPerSec * Math.PI * 2;
    }
    let atkW = 0;
    let atkP = 0;
    let hitW = 0;
    if (oneShot) {
      oneShot.t += step;
      const p01 = oneShot.t / oneShot.dur;
      if (p01 >= 1) {
        oneShot = null;
      } else if (oneShot.kind === 'attack') {
        atkP = p01;
        atkW = Math.min(1, p01 / 0.08, (1 - p01) / 0.15);
      } else {
        hitW = Math.sin(p01 * Math.PI);
      }
    }
    atkW = clamp(atkW, 0, 1);

    const idle = Math.max(0, 1 - walkB);
    const fall = smooth(deadK);
    const run = runB;

    const sinL = Math.sin(phase);
    const sinR = Math.sin(phase + Math.PI);
    const cosL = Math.cos(phase);
    const cosR = Math.cos(phase + Math.PI);

    // Passada humana natural (evita abertura exagerada / "espacate" ao andar)
    const legSwing = lerp(0.36, 0.56, run) * walkB * (capeSeg ? 0.85 : 1);
    const kneeFlexAmp = lerp(0.55, 0.82, run) * walkB * (capeSeg ? 0.88 : 1);
    const armSwingAmp = lerp(0.26, 0.46, run) * walkB;
    const bobAmp = (0.014 + 0.016 * run) * H * walkB;
    const crouch = alertB * 0.85;
    const lean =
      run * 0.22 +
      alertB * 0.15 +
      atkW *
        (atkP < 0.35
          ? -0.12 * smooth(atkP / 0.35)
          : 0.32 * smooth((atkP - 0.35) / 0.25)) -
      hitW * 0.45;
    const breath = Math.sin(t * 1.8) * 0.018 * idle;
    const idleLook = Math.sin(t * 0.65) * 0.08 * idle * (1 - alertB);

    // ---- Pelvis ----
    const pelvisTwist = Math.sin(phase) * 0.12 * walkB * (1 + run * 0.5);
    const pelvisSway = Math.cos(phase) * 0.012 * H * walkB;
    const attackTwist =
      atkW *
      (atkP < 0.35
        ? lerp(0, -0.55, smooth(atkP / 0.35))
        : atkP < 0.6
          ? lerp(-0.55, 0.65, smooth((atkP - 0.35) / 0.25))
          : lerp(0.65, 0, smooth((atkP - 0.6) / 0.4)));
    const WP = q(L, -Math.PI * 0.5 * fall).multiply(q(U, pelvisTwist + attackTwist * 0.4));
    bones[B.pelvis].quaternion.copy(WP);
    const bob = bobAmp * 0.5 * (1 + Math.cos(2 * phase));
    const lunge =
      atkW *
      (atkP > 0.3 && atkP < 0.7
        ? 0.12 * H * Math.sin(((atkP - 0.3) / 0.4) * Math.PI)
        : 0);
    const dropDown = crouch * 0.07 * hipRel + fall * Math.max(0, hipRel - 0.08 * H);
    bones[B.pelvis].position
      .copy(pelvisRest)
      .addScaledVector(L, pelvisSway)
      .addScaledVector(U, bob - dropDown)
      .addScaledVector(F, lunge - hitW * 0.05 * H);

    // ---- Coluna / peito / cabeca ----
    const Gspine = q(L, lean * 0.55);
    bones[B.spine].quaternion.copy(localFrom(WP, Gspine));
    const Wsp = Gspine.clone().multiply(WP);
    const chestTwist = -Math.sin(phase) * 0.14 * walkB + attackTwist * 0.6;
    const Gchest = q(U, chestTwist).multiply(q(L, lean * 0.45 + breath));
    bones[B.chest].quaternion.copy(localFrom(Wsp, Gchest));
    const Wch = Gchest.clone().multiply(Wsp);
    bones[B.neck].quaternion.identity();
    const nod = Math.sin(t * 2.4) * 0.07 * talkB;
    const Ghead = q(L, -lean * 0.7 + nod - hitW * 0.3).multiply(
      q(U, -chestTwist * 0.5 + idleLook)
    );
    bones[B.head].quaternion.copy(localFrom(Wch, Ghead));

    // ---- Capa dinamica: tres segmentos, com atraso progressivo ate a barra ----
    const capeLift =
      (0.1 + 0.24 * run) * walkB +
      Math.sin(phase * 2) * 0.055 * walkB +
      Math.sin(t * 1.4) * 0.025 * idle;
    const capeWave = Math.sin(phase * 2 - 0.7) * 0.045 * walkB + Math.sin(t * 1.7) * 0.018;
    const GcapeTop = q(L, -capeLift * 0.38);
    bones[B.capeTop].quaternion.copy(localFrom(Wch, GcapeTop));
    const WcapeTop = GcapeTop.clone().multiply(Wch);
    const GcapeMid = q(L, -capeLift * 0.76 + capeWave);
    bones[B.capeMid].quaternion.copy(localFrom(WcapeTop, GcapeMid));
    const WcapeMid = GcapeMid.clone().multiply(WcapeTop);
    const GcapeTip = q(L, -capeLift - capeWave * 1.35);
    bones[B.capeTip].quaternion.copy(localFrom(WcapeMid, GcapeTip));

    // ---- Bracos ----
    const hasLongDownWeapon: Record<number, boolean> = {
      1: Boolean(weaponLSeg && Math.min(weaponLSeg.a.dot(U), weaponLSeg.b.dot(U)) < hMin + 0.28 * H),
      [-1]: Boolean(weaponRSeg && Math.min(weaponRSeg.a.dot(U), weaponRSeg.b.dot(U)) < hMin + 0.28 * H),
    };
    for (const sd of sides) {
      const isRight = sd.sgn === -1;
      const setup = armSetup[sd.sgn];
      const carrying = hasHeldItem[sd.sgn];
      const carryScale = (hasLongDownWeapon[sd.sgn] ? 0.1 : carrying ? 0.32 : 1) * setup.poseScale;
      const armPhaseSin = sd.sgn === 1 ? sinR : sinL;
      let swing = armSwingAmp * armPhaseSin * carryScale;
      let elbow = (lerp(0.20, 0.48, run) * walkB + 0.22 * idle) * carryScale;
      swing += alertB * 0.5 * carryScale;
      elbow += alertB * 0.85 * carryScale;
      if (isRight) {
        swing += talkB * (0.45 + 0.2 * Math.sin(t * 2.6)) * setup.poseScale;
        elbow += talkB * (0.7 + 0.3 * Math.sin(t * 3.4 + 1)) * setup.poseScale;
      }
      if (atkW > 0) {
        if (isRight) {
          const sw =
            atkP < 0.35
              ? lerp(0, -1.05, smooth(atkP / 0.35))
              : atkP < 0.6
                ? lerp(-1.05, 1.55, smooth((atkP - 0.35) / 0.25))
                : lerp(1.55, 0, smooth((atkP - 0.6) / 0.4));
          const el =
            atkP < 0.35
              ? lerp(0, 1.15, smooth(atkP / 0.35))
              : atkP < 0.6
                ? lerp(1.15, 0.2, smooth((atkP - 0.35) / 0.25))
                : lerp(0.2, 0, smooth((atkP - 0.6) / 0.4));
          swing = lerp(swing, sw * Math.max(0.45, setup.poseScale), atkW);
          elbow = lerp(elbow, el * Math.max(0.45, setup.poseScale), atkW);
        } else {
          swing = lerp(swing, 0.45 * setup.poseScale, atkW);
          elbow = lerp(elbow, 0.85 * setup.poseScale, atkW);
        }
      }
      swing -= hitW * 0.55 * setup.poseScale;
      swing = lerp(swing, -0.45 * setup.poseScale, fall);
      elbow = lerp(elbow, 0.15 * setup.poseScale, fall);

      const Gs = q(setup.swingAxis, swing).multiply(setup.drop);
      bones[sd.u].quaternion.copy(localFrom(Wch, Gs));
      const Wu = Gs.clone().multiply(Wch);
      const Gf = q(armFlexAxis, elbow);
      bones[sd.f].quaternion.copy(localFrom(Wu, Gf));
      const wristMotion = carrying
        ? 0
        : Math.sin(t * 1.8 + (isRight ? 0.8 : 0)) * 0.035 * idle + talkB * (isRight ? 0.12 : 0.03);
      bones[sd.h].quaternion.copy(q(F, wristMotion));
      bones[sd.p].quaternion.identity();
      // Dedos fecham ao segurar arma/escudo e relaxam levemente no restante.
      const fingerCurl = carrying ? 0.55 : 0.1 + 0.04 * Math.sin(t * 1.6 + sd.sgn);
      bones[sd.fg].quaternion.copy(q(L, fingerCurl));
    }

    // ---- Pernas (biomecanica humana: joelho dobra na passagem e no impulso, pe fica plano no chao) ----
    for (const sd of sides) {
      const s = sd.sgn === 1 ? sinL : sinR;
      const c = sd.sgn === 1 ? cosL : cosR;
      let thigh = legSwing * s;
      // Joelho dobra durante a passagem para frente (c > 0) e levemente no impulso atras (s < 0)
      const swingKnee = kneeFlexAmp * Math.max(0, c);
      const pushOffKnee = kneeFlexAmp * 0.28 * Math.max(0, -s);
      let knee = swingKnee + pushOffKnee;
      thigh += crouch * 0.35;
      knee += crouch * 0.7;
      thigh = lerp(thigh, 0.1, fall);
      knee = lerp(knee, 0.25, fall);
      const Gt = q(L, -thigh);
      bones[sd.t].quaternion.copy(localFrom(WP, Gt));
      const Wt = Gt.clone().multiply(WP);
      const Gk = q(L, knee);
      bones[sd.s].quaternion.copy(localFrom(Wt, Gk));
      const Wk = Gk.clone().multiply(Wt);
      // No apoio (c <= 0) mantem a sola do pe nivelada no chao; no ar (c > 0) relaxa o tornozelo
      const footLevel = c <= 0 ? 0.92 : 0.55;
      const Gfoot = q(L, (thigh - knee) * footLevel);
      bones[sd.ft].quaternion.copy(localFrom(Wk, Gfoot));
    }
  };

  const control: MiniAnimationControl = {
    // Mantem a mesma superficie minima do AnimationMixer nativo para que o
    // ciclo de vida da viewport possa interromper e remover qualquer rig.
    mixer: {
      update,
      stopAllAction: () => {
        walking = false;
        running = false;
        alert = false;
        talking = false;
        oneShot = null;
      },
    } as unknown as THREE.AnimationMixer,
    hasWalkClip: true,
    hasRunClip: true,
    hasTalkClip: true,
    hasAlertClip: true,
    hasAttackClip: true,
    hasHitClip: true,
    hasDeathClip: true,
    get isWalking() {
      return walking;
    },
    get isTalking() {
      return talking;
    },
    setWalking(value: boolean) {
      walking = value;
    },
    setRunning(value: boolean) {
      running = value;
    },
    setLocomotionSpeed(cellsPerSec: number) {
      if (cellsPerSec > 0.3) speedCps = cellsPerSec;
    },
    setAlert(value: boolean) {
      alert = value;
    },
    setTalking(value: boolean) {
      talking = value;
    },
    playAttack() {
      if (dead) return false;
      oneShot = { kind: 'attack', t: 0, dur: 0.75 };
      return true;
    },
    playHit() {
      if (dead || (oneShot && oneShot.kind === 'attack')) return false;
      oneShot = { kind: 'hit', t: 0, dur: 0.45 };
      return true;
    },
    setDead(value: boolean) {
      dead = value;
      if (value) oneShot = null;
    },
  };
  update(0);
  return control;
}
