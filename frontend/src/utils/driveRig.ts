import type { RigConfig, RigPoint } from '../types/vtt';

type Vec3Tuple = [number, number, number];

export interface DriveAnchorsJson {
  meta?: {
    altura_m?: number;
  };
  pe_esq?: Vec3Tuple;
  pe_dir?: Vec3Tuple;
  quadril?: Vec3Tuple;
  cintura?: Vec3Tuple;
  ombro_esq?: Vec3Tuple;
  ombro_dir?: Vec3Tuple;
  pescoco?: Vec3Tuple;
  topo_cabeca?: Vec3Tuple;
  mao_esq?: Vec3Tuple;
  mao_dir?: Vec3Tuple;
}

export interface DriveRigJson {
  bones?: Array<{
    name?: string;
    parent?: string | null;
    position?: Vec3Tuple;
  }>;
}

function asVec(v: unknown): Vec3Tuple | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const x = Number(v[0]);
  const y = Number(v[1]);
  const z = Number(v[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

function lerpVec(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/**
 * Converte os arquivos `*_anchors.json` / `*_rig.json` do Google Drive para o
 * formato `RigConfig` normalizado usado pelo `createAutoRig`.
 */
export function driveAnchorsToRigConfig(
  anchors?: DriveAnchorsJson | null,
  rig?: DriveRigJson | null
): RigConfig | null {
  const byBone = new Map<string, Vec3Tuple>();
  for (const b of rig?.bones || []) {
    const pos = asVec(b?.position);
    if (b?.name && pos) byBone.set(b.name, pos);
  }

  const headTop = asVec(anchors?.topo_cabeca) || byBone.get('Head');
  const footA = asVec(anchors?.pe_esq) || byBone.get('Foot_L');
  const footB = asVec(anchors?.pe_dir) || byBone.get('Foot_R');
  const hip = asVec(anchors?.quadril) || byBone.get('Hips');
  const waist = asVec(anchors?.cintura) || byBone.get('Spine');
  const neck = asVec(anchors?.pescoco) || byBone.get('Neck');
  const shA = asVec(anchors?.ombro_esq) || byBone.get('Shoulder_L');
  const shB = asVec(anchors?.ombro_dir) || byBone.get('Shoulder_R');
  const handA = asVec(anchors?.mao_esq) || byBone.get('Hand_L');
  const handB = asVec(anchors?.mao_dir) || byBone.get('Hand_R');

  if (!hip || !neck || !shA || !shB || !handA || !handB || !footA || !footB) {
    return null;
  }

  const yMin = Math.min(footA[1], footB[1]);
  const yMax = headTop ? headTop[1] : yMin + (Number(anchors?.meta?.altura_m) || 0);
  const H = Number(anchors?.meta?.altura_m) || yMax - yMin;
  if (!(H > 0.1)) return null;

  const centerX = 0.5 * (footA[0] + footB[0]);
  const centerZ = hip[2];
  const norm = (v: Vec3Tuple): RigPoint => ({
    x: Number(((v[0] - centerX) / H).toFixed(4)),
    y: Number(((v[1] - yMin) / H).toFixed(4)),
    z: Number(((v[2] - centerZ) / H).toFixed(4)),
  });

  // Em `autoRig.ts`, +L fica em +X e -L fica em -X quando o personagem olha para +Z.
  const shL = shA[0] >= shB[0] ? shA : shB;
  const shR = shA[0] >= shB[0] ? shB : shA;
  const hdL = handA[0] >= handB[0] ? handA : handB;
  const hdR = handA[0] >= handB[0] ? handB : handA;
  const ftL = footA[0] >= footB[0] ? footA : footB;
  const ftR = footA[0] >= footB[0] ? footB : footA;

  const chestRaw: Vec3Tuple = waist
    ? lerpVec(waist, neck, 0.72)
    : [0.5 * (shL[0] + shR[0]), 0.5 * (shL[1] + shR[1]), hip[2]];

  const kneeLRaw = lerpVec(hip, ftL, 0.52);
  kneeLRaw[0] = ftL[0] * 0.92;
  const kneeRRaw = lerpVec(hip, ftR, 0.52);
  kneeRRaw[0] = ftR[0] * 0.92;

  const ankleLRaw: Vec3Tuple = [ftL[0], yMin + 0.04 * H, ftL[2]];
  const ankleRRaw: Vec3Tuple = [ftR[0], yMin + 0.04 * H, ftR[2]];
  const toeLRaw: Vec3Tuple = [ftL[0], yMin + 0.015 * H, ftL[2] + 0.08 * H];
  const toeRRaw: Vec3Tuple = [ftR[0], yMin + 0.015 * H, ftR[2] + 0.08 * H];

  return {
    enabled: true,
    chin: norm(neck),
    chest: norm(chestRaw),
    groin: norm(hip),
    shoulderL: norm(shL),
    elbowL: norm(lerpVec(shL, hdL, 0.48)),
    wristL: norm(lerpVec(shL, hdL, 0.85)),
    handL: norm(lerpVec(shL, hdL, 0.93)),
    fingerL: norm(hdL),
    shoulderR: norm(shR),
    elbowR: norm(lerpVec(shR, hdR, 0.48)),
    wristR: norm(lerpVec(shR, hdR, 0.85)),
    handR: norm(lerpVec(shR, hdR, 0.93)),
    fingerR: norm(hdR),
    kneeL: norm(kneeLRaw),
    ankleL: norm(ankleLRaw),
    toeL: norm(toeLRaw),
    kneeR: norm(kneeRRaw),
    ankleR: norm(ankleRRaw),
    toeR: norm(toeRRaw),
  };
}
