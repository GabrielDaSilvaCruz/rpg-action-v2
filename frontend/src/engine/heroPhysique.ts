import * as THREE from 'three';
import type { ModularEquipmentConfig } from '../types/vtt';

// All Quaternius outfits use the same rest coordinates as the body, in metres.
// A single continuous displacement keeps seams aligned across separate meshes.
const fitted = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
const parts = /^(Base_(Torso|Arms|Legs)|Part_(Body|Arms|Legs|Belts|Bracer|Pauldrons))$/;

function falloff(value: number, center: number, radius: number) {
  const d = (value - center) / radius;
  return Math.max(0, 1 - d * d) ** 2;
}

export type PhysiqueBase = 'human' | 'elf' | 'orc';

// The elf/orc female body is slimmer than the human one (narrower hips, flatter
// chest, thinner arms). Each factor tops the same silhouette up to a similar
// hourglass so every lineage reads as equally curvy.
const FEMALE_BODY: Record<PhysiqueBase, { waist: number; hip: number; bust: number; thigh: number; arm: number }> = {
  human: { waist: 1, hip: 1, bust: 1, thigh: 1, arm: 1 },
  elf: { waist: 0.6, hip: 1.3, bust: 1.3, thigh: 1.3, arm: 0.6 },
  orc: { waist: 0.6, hip: 1.3, bust: 1.3, thigh: 1.3, arm: 0.6 },
};

function shape(p: THREE.Vector3, female: boolean, strength: number, base: PhysiqueBase) {
  const { x, y, z } = p;
  const side = Math.abs(x);
  const smooth = THREE.MathUtils.smoothstep;

  if (female) {
    const f = FEMALE_BODY[base];
    const waist = falloff(y, 1.165, 0.125);
    const hip = falloff(y, 0.945, 0.21);
    const thigh = falloff(y, 0.77, 0.21);
    const seat = falloff(y, 0.93, 0.2) * smooth(-z, 0, 0.14);
    const bust = falloff(y, 1.3, 0.135) * smooth(z, -0.02, 0.07) * falloff(side, 0.065, 0.16);
    // Slender arms (the bind pose extends them along X); fades out before the
    // wrist so hand grips, weapons and bracers stay attached to the same place.
    const arm = smooth(side, 0.14, 0.22) * (1 - smooth(side, 0.46, 0.6)) * falloff(y, 1.41, 0.17);
    p.x += strength * x * (
      0.15 * f.hip * hip + 0.085 * f.thigh * thigh - 0.065 * f.waist * waist + 0.17 * f.bust * bust
    );
    p.z += strength * (
      0.045 * f.bust * bust
      - 0.042 * f.hip * seat * (0.82 + 0.18 * falloff(side, 0.085, 0.1))
      + (z + 0.025) * (0.13 * f.thigh * thigh - 0.06 * f.waist * waist)
    );
    p.y += strength * (0.012 * f.bust * bust + 0.01 * f.hip * seat);
    const slim = 1 - 0.12 * f.arm * strength * arm;
    p.y = 1.405 + (p.y - 1.405) * slim;
    p.z = -0.062 + (p.z + 0.062) * slim;
  } else {
    // The arms extend along X in the bind pose. Increase their cross section,
    // fading out at the wrists so the grips and hand tools stay in place.
    const trunk = 1 - smooth(side, 0.14, 0.31);
    const chest = falloff(y, 1.389, 0.192) * trunk;
    const shoulder = falloff(side, 0.238, 0.16);
    const bicep = falloff(side, 0.369, 0.139);
    const forearm = falloff(side, 0.562, 0.15);
    const arm = (0.31 * shoulder + 0.275 * bicep + 0.209 * forearm) * smooth(y, 1.26, 1.35);
    const thigh = falloff(y, 0.804, 0.269);
    const taper = falloff(y, 1.379, 0.25) * (1 - smooth(side, 0.166, 0.32));
    p.x += strength * x * (0.164 * taper + 0.124 * thigh - 0.04 * falloff(y, 1.17, 0.105));
    p.y += strength * (y - 1.436) * arm;
    p.z += strength * ((z + 0.065) * arm + (z + 0.019) * (0.146 * thigh + 0.174 * chest)
      + 0.017 * chest * smooth(z, -0.015, 0.08));
  }
  return p;
}

function buildFit(source: THREE.BufferGeometry, female: boolean, strength: number, base: PhysiqueBase) {
  const result = source.clone();
  const { position, normal } = result.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    if (p.y < 0.53 || p.y > 1.62) continue;
    // Transform two tangents of the original smooth normal. Re-averaging face
    // normals would create sharp edges at texture seams and sleeve boundaries.
    n.fromBufferAttribute(normal, i);
    if (Math.abs(n.y) < 0.9) u.set(0, 1, 0);
    else u.set(1, 0, 0);
    u.cross(n).normalize();
    v.crossVectors(n, u);
    shape(u.multiplyScalar(0.001).add(p), female, strength, base);
    shape(v.multiplyScalar(0.001).add(p), female, strength, base);
    shape(p, female, strength, base);
    n.crossVectors(u.sub(p), v.sub(p)).normalize();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

export function physiqueStrength(
  physique: ModularEquipmentConfig['physique'],
  gender: 'male' | 'female' = 'male'
) {
  if (physique === 'original') return 0;
  if (physique === 'athletic') return gender === 'female' ? 0.87 : 0.76;
  // Women get a more defined hourglass by default (Curvilínea) and an even
  // fuller stylised figure on Voluptuosa.
  if (gender === 'female') return physique === 'bold' ? 1.8 : 1.3;
  return physique === 'bold' ? 1.4 : 1;
}

export function fitPhysique(
  root: THREE.Object3D,
  gender: 'male' | 'female',
  physique: ModularEquipmentConfig['physique'],
  base: PhysiqueBase = 'human'
) {
  const strength = physiqueStrength(physique, gender);
  if (!strength) return;
  const key = `${gender}:${base}:${strength}`;
  root.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh) || !parts.test(node.name)) return;
    const source = node.geometry;
    let variants = fitted.get(source);
    if (!variants) fitted.set(source, variants = new Map());
    let geometry = variants.get(key);
    if (!geometry) {
      geometry = buildFit(source, gender === 'female', strength, base);
      variants.set(key, geometry);
    }
    node.geometry = geometry;
    node.boundingBox = node.boundingSphere = null;
  });
}
