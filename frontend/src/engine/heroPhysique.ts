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

function shape(p: THREE.Vector3, female: boolean, strength: number) {
  const { x, y, z } = p;
  const side = Math.abs(x);
  const smooth = THREE.MathUtils.smoothstep;

  if (female) {
    const waist = falloff(y, 1.146, 0.124);
    const hip = falloff(y, 0.949, 0.208);
    const thigh = falloff(y, 0.802, 0.239);
    const seat = falloff(y, 0.924, 0.198) * smooth(-z, 0.005, 0.137);
    const bust = falloff(y, 1.301, 0.144) * smooth(z, -0.024, 0.068)
      * falloff(side, 0.061, 0.153);
    p.x += strength * x * (0.128 * hip + 0.074 * thigh - 0.077 * waist + 0.125 * bust);
    p.z += strength * (0.054 * bust - 0.05 * seat * (0.82 + 0.18 * falloff(side, 0.085, 0.1))
      + (z + 0.025) * (0.14 * thigh - 0.055 * waist));
    p.y += strength * (0.007 * bust + 0.008 * seat);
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

function buildFit(source: THREE.BufferGeometry, female: boolean, strength: number) {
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
    shape(u.multiplyScalar(0.001).add(p), female, strength);
    shape(v.multiplyScalar(0.001).add(p), female, strength);
    shape(p, female, strength);
    n.crossVectors(u.sub(p), v.sub(p)).normalize();
    position.setXYZ(i, p.x, p.y, p.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

export function physiqueStrength(physique: ModularEquipmentConfig['physique']) {
  return physique === 'original' ? 0 : physique === 'bold' ? 1.4 : 1;
}

export function fitPhysique(root: THREE.Object3D, gender: 'male' | 'female', physique: ModularEquipmentConfig['physique']) {
  const strength = physiqueStrength(physique);
  if (!strength) return;
  const key = gender + strength;
  root.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh) || !parts.test(node.name)) return;
    const source = node.geometry;
    let variants = fitted.get(source);
    if (!variants) fitted.set(source, variants = new Map());
    let geometry = variants.get(key);
    if (!geometry) {
      geometry = buildFit(source, gender === 'female', strength);
      variants.set(key, geometry);
    }
    node.geometry = geometry;
    node.boundingBox = node.boundingSphere = null;
  });
}
